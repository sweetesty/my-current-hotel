# Payments & payouts

Nigeria-first, built on **Paystack**. Supersedes the Stripe/Connect design in
earlier drafts of `ARCHITECTURE.md`.

---

## 1. The one rule

**The browser is never believed about money.**

A client saying "payment succeeded" is a claim, not a fact. A booking becomes
paid in exactly one place: `settle_booking_payment()`, called from the webhook
handler, after an HMAC signature check and a server-side re-verification against
Paystack's API.

Everything below follows from that.

---

## 2. Model: platform-collected, scheduled payouts

| | |
|---|---|
| Merchant of record | **Us.** The guest pays the platform, not the host. |
| Host receives | Nightly rate minus commission, as a Paystack Transfer |
| Release timing | 24 hours after check-in |
| Guest service fee | 7% of accommodation, added on top |
| Host commission | 12% of accommodation, deducted |

Both rates live in `fee_rules`, resolved most-specific-first
(`property > property_type > country > global`), and are editable from the admin
console without a deploy.

**Why not the Booking.com model** (guest pays the hotel; we invoice commission
monthly)? Without a card on file, commission collection depends on hosts
choosing to pay an invoice. That works when your supply is chain hotels with
contracts. It does not work for individual hosts, and it makes refunds
unenforceable — we would be promising guests money we do not hold.

Holding the funds is also what makes the guest guarantee real: if a property is
materially not as described, we can refund without needing the host's
cooperation.

---

## 3. Why Paystack

| | Paystack | Flutterwave |
|---|---|---|
| Nigerian coverage | Excellent | Excellent |
| Pan-African reach | NG, GH, ZA, KE | Wider |
| Transfers (payouts) | Mature, simple recipient model | Mature |
| Developer experience | Better docs, cleaner API | More surface area |
| Local payment methods | Card, bank transfer, USSD, QR, mobile money | Similar + more |

Paystack for v1 on DX and the Transfers API. The adapter in
`src/server/payments/paystack.ts` is deliberately narrow, so adding Flutterwave
for a market Paystack does not serve means implementing one interface, not
touching booking code.

**Channels enabled:** `card`, `bank_transfer`, `ussd`, `mobile_money`.
USSD matters — it works without internet, on a feature phone.

---

## 4. Payment states

Stored on `payments.status`, mirrored to `bookings.payment_status`.

```
requires_payment ──▶ processing ──▶ succeeded
       │                  │             │
       │                  ▼             ├──▶ partially_refunded
       │               failed           ├──▶ refunded
       │                  │             └──▶ disputed
       └──────── (hold expires) ────────────▶ booking: expired
```

| State | Meaning | Booking is |
|---|---|---|
| `requires_payment` | Transaction initialised, guest not yet paid | `hold` — inventory reserved, expiring |
| `processing` | Guest left for Paystack; outcome unknown | `hold` |
| `succeeded` | Verified by webhook **and** API | `confirmed` |
| `failed` | Declined or abandoned | `hold`, left to expire naturally |
| `partially_refunded` | Cancellation refunded part | `cancelled_*` |
| `refunded` | Full refund issued | `cancelled_*` |
| `disputed` | Chargeback, or an amount mismatch we refused to settle | unchanged, flagged |

**A failed payment does not cancel the booking.** A declined card is very often
retried successfully within a minute; tearing the reservation down immediately
loses the sale. The hold expires on its own schedule instead.

---

## 5. The happy path

```
 1. Guest picks dates           → server computes a quote (booking_quotes)
 2. Guest clicks Reserve        → create_booking_hold() RPC
                                  · re-reads the quote server-side
                                  · picks a free instance: FOR UPDATE SKIP LOCKED
                                  · INSERT, exclusion constraint has final say
                                  → booking = hold, 15-minute timer starts
 3. Guest clicks Pay            → POST /api/payments/initialize
                                  · amount read from the BOOKING ROW
                                  · never from the request body
                                  → Paystack authorization_url
 4. Guest pays on Paystack      → redirected to /bookings/[ref]/processing
 5. Paystack POSTs the webhook  → /api/webhooks/paystack
                                  · verify HMAC-SHA512 over the RAW body
                                  · claim event id (dedupe)
                                  · re-verify via GET /transaction/verify
                                  · compare amount AND currency
                                  → settle_booking_payment()
 6. One transaction:              payment → succeeded
                                  booking → confirmed
                                  ledger  → balanced entries
                                  payout  → scheduled for check-in + 24h
                                  outbox  → notifications queued
```

Steps 5–6 are the only path to `confirmed`. The callback page in step 4 may
*also* call verify to answer the guest faster, but it reaches the same RPC, which
is idempotent.

---

## 6. Webhook security

Four defences, each catching what the previous one cannot.

**1. Signature.** HMAC-SHA512 of the raw body against the secret key.

Two details that are fatal if missed:

- **Hash the raw body string.** `JSON.parse` then re-stringify reorders keys and
  normalises whitespace — the signature will never match.
- **Compare in constant time** (`timingSafeEqual`). A plain `===` leaks, through
  timing, how much of a forged signature was correct, which is enough to forge
  one byte at a time.

**2. Deduplication.** The event id is inserted into `webhook_events` as a
primary key before any processing. A concurrent duplicate delivery hits a unique
violation and stops. Paystack retries aggressively on any non-2xx and will
redeliver even after success; processing `charge.success` twice would
double-credit the ledger.

**3. Re-verification.** The signature proves the message came from Paystack. It
does not prove the message is *current* — a delayed or replayed delivery can
carry stale state. We call `GET /transaction/verify/:ref` and use that.

**4. Amount check.** If the charged amount or currency differs from the payment
row, we **refuse to confirm**, mark the payment `disputed` and raise. This
catches tampering, and far more often, our own currency bugs.

**Response codes matter.** 2xx stops retries. Anything else asks Paystack to
retry with backoff. We return 500 on a processing failure deliberately — we
would rather reprocess than lose an event.

---

## 7. Idempotency

| Layer | Key | Protects against |
|---|---|---|
| Booking hold | `bookings.idempotency_key` (unique) | Double-tap on Reserve |
| Paystack init | `Idempotency-Key: MCH-PAY-<ref>-<attempt>` | Duplicate transactions |
| Webhook | `webhook_events.id` (primary key) | Replay / redelivery |
| Settlement RPC | Early return if already `succeeded` | Anything that slips through |
| Transfers | `reference` unique per payout | Paying a host twice |

`create_booking_hold()` returns the **existing** booking when the key repeats,
rather than erroring. Networks retry; money must not.

---

## 8. The ledger

Paystack is the settlement rail. The ledger is the book of record. If they
disagree, the ledger is what we reconcile against and what an auditor reads.

Every movement writes balanced pairs, enforced by a **deferred constraint
trigger** that checks debits = credits per currency at `COMMIT`:

```
Guest pays ₦220,000 for a ₦200,000 stay (12% commission, 7% service fee, ₦15,000 tax):

  DEBIT   psp_clearing              220,000
  CREDIT  host_payable              176,000   (200,000 − 24,000 commission)
  CREDIT  platform_revenue           38,000   (24,000 commission + 14,000 service fee)
  CREDIT  tax_payable                15,000
                                   ─────────
                           debits = credits ✓
```

Deferred matters: without it the first `INSERT` of a pair always fails, because
the transaction is momentarily unbalanced.

"How much do we owe hosts?" is then `sum(host_payable)`, not a figure assembled
by walking booking rows and hoping nothing was missed.

---

## 9. Payouts

**Scheduled at settlement, released after arrival.**

A payout row is created the moment a booking is paid, with
`scheduled_for = check_in + 24h`. `release_due_payouts()` runs hourly and moves
it to `processing` only when **all** of these hold:

- `scheduled_for` has passed
- the payout account is `payouts_enabled` **and** `name_verified`
- the guest actually checked in (`booking.status in ('in_stay','completed')`)
- **no open dispute** on any booking in the payout

That delay is the entire guest guarantee. Releasing money we may have to claw
back is the expensive mistake.

**Name verification.** Before a first payout we call Paystack's
`/bank/resolve` and check the returned account name against the host's verified
identity. Paying into a third party's account is the most common host-side fraud
pattern and the easiest to prevent.

**Automatic holds.** Opening a dispute fires a trigger that sets any covering
payout to `on_hold` with a reason the host can read on their own payouts page.
The money is visibly held, not silently missing.

**New hosts** are held 7 days on their first payout.

---

## 10. Refunds

Computed server-side from the **policy snapshot stored on the booking**, never
from the property's current policy — a host changing terms cannot alter a
reservation already sold.

```
refundPreview(breakdown, tier, checkIn, now)
  → { refundMinor, refundPct, forfeitMinor, label, nextTierAt }
```

**Service fees are returned only on a 100% refund.** Stated plainly in the
cancellation UI, before the guest commits, not discovered afterwards.

| Trigger | Refund |
|---|---|
| Guest cancels | Per policy ladder |
| Host cancels | **Always 100%**, plus a penalty against the host |
| Listing materially misrepresented | 100%, at admin discretion |
| Platform error | 100% |
| No-show | Per policy, usually nothing |

Refund flow: `POST /refund` to Paystack → row written `processing` →
`refund.processed` webhook flips it to `succeeded` and updates the payment to
`refunded` or `partially_refunded`. Never marked complete optimistically.

---

## 11. Failure handling

| Failure | Behaviour |
|---|---|
| Paystack unreachable at init | 502 `PROVIDER_UNAVAILABLE`, payment row `failed`, hold intact, guest can retry |
| Guest abandons checkout | Hold expires after 15 min, `expire_stale_holds()` releases inventory |
| Webhook never arrives | Callback page calls verify directly; reaches the same idempotent RPC |
| Webhook arrives twice | Dedupe on event id |
| Webhook out of order | Re-verify against the API; current state wins |
| Amount mismatch | Refuse to confirm, mark `disputed`, alert |
| Settlement RPC throws | Whole transaction rolls back; 500 asks Paystack to retry |
| Transfer fails | `transfer.failed` → payout `failed`, host notified, retried next run |
| Chargeback | `disputes` row, covering payout held automatically |

**Concurrent booking attempts** are handled below the payment layer entirely: the
GiST exclusion constraint on `bookings` means exactly one of N concurrent
confirms succeeds and the rest get `dates_unavailable`. No payment is ever taken
for a room someone else already has.

---

## 12. Reconciliation

Nightly job:

1. Pull Paystack settlements for the period
2. Compare against `sum(psp_clearing)` per currency
3. Compare transfers against `payouts` marked `paid`
4. Alert on **any** drift, however small

Drift is never rounded away or auto-corrected. A ₦1 discrepancy is usually a
minor-unit bug that is about to become a ₦1,000,000 one.

Provider fees post to a separate `provider_fees` account so gross booking value
and net margin stay distinguishable.

---

## 13. Multi-currency

Three currencies, never conflated:

| | Stored on | Meaning |
|---|---|---|
| Listing | `properties.currency` | What the host prices in |
| Charge | `bookings.charge_currency` | What the guest is actually charged |
| Payout | `payout_accounts.currency` | What the host is paid in |

All amounts are `BIGINT` **minor units** plus an ISO-4217 code. No floats, ever.
Zero-decimal (JPY) and three-decimal (KWD) currencies come from
`currencies.minor_unit` — assuming 2 is a classic money bug.

Display currency is a guest preference and **indicative only**. The quote locks
an FX rate (`fx_rates.id`) for the hold duration, and the authoritative charge is
shown unambiguously before payment. `fx_rates` is append-only, so a later rate
move cannot retroactively change what someone was charged.

Paystack settles in the merchant account's currency. `isSupportedCurrency()`
checks before initialising so the guest gets a clear message rather than a
gateway error.

---

## 14. PCI scope

**SAQ-A.** Card data is entered on Paystack's hosted page. No PAN, CVV or expiry
ever reaches our servers, logs or database. We store an authorization code
(a token for repeat charges), the last four digits and the brand, for display.

3-D Secure is handled entirely by Paystack in an iframe, allowed by
`frame-src https://checkout.paystack.com` in the CSP.

---

## 15. Environment

```bash
NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY=pk_test_…   # public by design
PAYSTACK_SECRET_KEY=sk_test_…               # server only, never bundled
PAYSTACK_WEBHOOK_SECRET=…                   # verifies x-paystack-signature
PLATFORM_HOST_COMMISSION_BPS=1200
PLATFORM_GUEST_SERVICE_FEE_BPS=700
PLATFORM_HOLD_MINUTES=15
PLATFORM_PAYOUT_DELAY_HOURS=24
```

`src/server/payments/paystack.ts` imports `server-only`, so importing it from a
Client Component is a **build error** rather than a silent secret leak.

---

## 16. Testing

```bash
# Local webhook delivery
stripe-cli equivalent: use ngrok + Paystack dashboard test webhook

# Paystack test cards
Success          4084 0840 8408 4081   CVV 408  PIN 0000  OTP 123456
Insufficient     5060 6666 6666 6666 666
Declined         5060 6666 6666 6666 667
```

Must pass before launch:

- [ ] Successful charge confirms the booking and balances the ledger
- [ ] Declined card leaves the hold intact and retryable
- [ ] Replayed webhook is deduped — ledger unchanged
- [ ] Tampered amount is refused and marked `disputed`
- [ ] Forged signature returns 401 with no side effects
- [ ] Hold expiry releases inventory
- [ ] N concurrent confirms on the last room → exactly one success
- [ ] Refund produces a balanced ledger
- [ ] Payout held while a dispute is open
- [ ] Transfer to an unverified account name is blocked

---

## 17. Known gaps

Honest list of what is **not** done:

- **Nothing has been run against a real Paystack account.** The adapter matches
  the documented API but is unverified end to end.
- **Transfers require Paystack approval** on live accounts, and a funded
  balance. Payout release will fail until that is in place.
- **No settlement-report ingestion yet** — reconciliation is designed, not built.
- **DAC7 / tax reporting** is modelled in the schema but not implemented.
- **Split payments** (Paystack Subaccounts) are not used. We take the full
  amount and transfer separately, which costs an extra API call but keeps the
  ledger authoritative and makes refunds far simpler.
