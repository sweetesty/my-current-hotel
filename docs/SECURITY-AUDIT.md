# Security audit

**Scope:** the implemented code and policies in this repository, not the design
documents. Reviewed by reading `supabase/migrations/*.sql`, `src/app/api/*`,
`src/lib/supabase/*`, `src/lib/auth/*`, `src/middleware.ts` and
`src/server/payments/*`.

**Method:** source review and static analysis. **No runtime testing was
possible** — no Supabase project is linked, so no policy has ever executed.
Every verdict below marked *unverified* is a reading of the SQL, not a
demonstration.

**Date:** 2026-11-02

---

## Summary

| Severity | Count | Status |
|---|---|---|
| Critical | 1 | Fixed in `0009` |
| High | 0 | |
| Medium | 4 | 1 fixed, 3 open |
| Low | 5 | Open |
| Informational | 3 | |

The critical finding is in code written during this project. It is reported in
full rather than quietly patched, because the failure mode it represents —
trusting a row the client wrote — is the one most likely to recur.

---

## C-1 · CRITICAL · Quote forgery leading to near-free bookings

**Component:** `supabase/migrations/0007_rls.sql`, `0004_booking_engine.sql`
**Status:** **Fixed** in `0009_fix_quote_forgery.sql`

### What was wrong

`0007` granted INSERT on `booking_quotes` to any authenticated user:

```sql
create policy quotes_insert on booking_quotes for insert to authenticated
  with check (guest_id = auth.uid() or guest_id is null);
```

`create_booking_hold()` then copies that row's financial columns directly onto
the booking:

```sql
q.total_minor, q.host_payout_minor, q.platform_revenue_minor
```

### Reproduction

1. Sign in as any guest.
2. Insert a quote for a real, published property with `total_minor = 1`,
   `host_payout_minor = 0`, `platform_revenue_minor = 0`, and your own
   `guest_id`.
3. Call `create_booking_hold()` with that quote id.
4. Pay ₦0.01 through the normal checkout.
5. Receive a genuine confirmed reservation.

### Why nothing downstream caught it

This is the instructive part. **Every other control worked exactly as designed
and none of them helped:**

- The payment amount matched the booking row ✓
- The webhook signature verified ✓
- The amount-tampering check passed, because the charge matched the quote ✓
- The ledger balanced, because it balanced against a forged total ✓

The entire payment pipeline was validating internal consistency against a number
the attacker chose. **"Never trust the client about money" has to include the
row the client wrote**, not just the fields on a request.

The code comment at the time even acknowledged the INSERT policy and reasoned it
was safe — "a client that inserts one of its own still cannot confirm it without
paying." That reasoning was wrong: paying the forged amount *is* paying.

### Fix

1. `revoke insert on booking_quotes from authenticated, anon` and drop the policy.
2. New `create_quote()` SECURITY DEFINER function computes the price from
   `units`, `unit_calendar`, `rate_plans`, `fee_rules` and `taxes`. The caller
   supplies a unit id, dates and guest counts — nothing else.
3. Defence in depth: `app.assert_quote_is_sane()` runs at hold time and rejects
   any total below half the base rate for the night count, so a forged row
   reintroduced by a future mistake still cannot become a cheap booking.

### Verification required

Not yet run. `supabase/tests/rls.test.sql` needs a case asserting that a direct
INSERT into `booking_quotes` is rejected.

---

## M-1 · MEDIUM · `'unsafe-inline'` in script-src

**Component:** `src/middleware.ts` · **Status:** Open, accepted for now

The CSP permits inline scripts, which substantially weakens its XSS value. Next's
App Router injects inline bootstrap and flight-data scripts; a strict nonce
policy requires threading a nonce through every render path.

Mitigating: `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, and
React escapes by default with exactly one `dangerouslySetInnerHTML` in the
codebase (the theme anti-flash script, which contains no user data).

**Recommendation:** move to a nonce-based policy before launch. Do not describe
the current state as "we have a CSP" without this caveat.

---

## M-2 · MEDIUM · Anonymous quotes readable by any authenticated user

**Component:** `0007_rls.sql` · **Status:** **Fixed** in `0009`

```sql
using (guest_id = auth.uid() or guest_id is null or app.is_admin())
```

The `guest_id is null` branch had no ownership test, so any signed-in user could
enumerate every anonymous quote — property, dates, party size and price. Low
direct impact, but it is a competitor-visible pricing leak and an enumeration
primitive.

Fixed: quotes now always belong to a user, and anon has no SELECT grant.

---

## M-3 · MEDIUM · Rate limiter has no backing store

**Component:** `src/lib/rate-limit.ts` · **Status:** Open

Upstash is not provisioned. In development the in-memory fallback applies; in
production, `critical` rules (sign-in, sign-up, password reset, payment
initialize, booking hold) **fail closed** and will reject every request.

This is the correct failure posture — an unprotected sign-in endpoint is worse
than a broken one — but it means **auth and payments will be entirely
non-functional in production until Redis is configured.** That is a launch
blocker, not a nice-to-have.

Non-critical rules fall back to in-memory, which is per-instance: the effective
limit is the configured limit × the number of warm serverless instances.

---

## M-4 · MEDIUM · No automated dependency or secret scanning

**Status:** Open

No Dependabot, no `npm audit` gate in CI, no gitleaks pre-commit hook. `npm
install` reported 16 moderate advisories during setup and they have not been
triaged.

A payment-handling repository with a service-role key in its environment needs
secret scanning before it has more than one contributor.

---

## L-1 · LOW · MFA enrolment is UI-only

`requireAdmin()` redirects unenrolled admins to enrol in production, but the
enrolment flow does not call Supabase's MFA API — the switch is local state. An
admin account is currently protected by a password alone.

---

## L-2 · LOW · Impersonation designed, not built

`docs/SECURITY.md` specifies read-only, time-boxed, audited impersonation. No
implementation exists. **Do not build it without all three constraints** — an
unaudited impersonation feature is indistinguishable from an account-takeover
backdoor during an incident review.

---

## L-3 · LOW · Host draft stored in localStorage unencrypted

`onboarding-wizard.tsx` persists the listing draft, including the street address
of the host's property, to localStorage with no expiry. On a shared machine it
outlives the session.

**Recommendation:** move the draft server-side once the database is connected,
and clear localStorage on sign-out.

---

## L-4 · LOW · No CSRF token on API routes

Mitigated by `SameSite=Lax` cookies and the fact that every mutating route is
`POST` with a JSON body, which a simple form cross-origin post cannot produce.
Server Actions carry framework-level origin binding.

**Recommendation:** add an explicit `Origin` check to `/api/*` mutations. It is
a few lines and removes reliance on browser defaults.

---

## L-5 · LOW · Error messages distinguish some failure modes

`/api/payments/initialize` returns distinct codes for `ALREADY_PAID`,
`BOOKING_NOT_PAYABLE` and `HOLD_EXPIRED`. Combined with the 404-for-unknown-ref
behaviour this is a minor oracle: an attacker holding a valid reference learns
its state.

Low impact — references are high-entropy and the caller must already own the
booking to get past RLS.

---

## Things that are right

Reported because an audit that only lists problems gives no sense of baseline.

**Service-role key is properly quarantined.** `server-only` makes a client
import a build error rather than a silent leak. `createServiceClient()` throws
if the key is missing instead of falling back to anon — which would silently
apply RLS to a privileged operation and corrupt data rather than fail loudly.
Only two call sites exist, both in verified-webhook or owner-checked paths.

**Webhook verification is correct in the details that usually go wrong.** HMAC
over the **raw** body (not re-stringified JSON), `timingSafeEqual` rather than
`===`, event id claimed as a primary key before any processing, and
re-verification against the provider API rather than trusting the payload.

**Every SECURITY DEFINER function pins `search_path = ''`.** All 26 of them.
This is the standard mitigation against search-path hijacking in definer
functions and it is easy to forget on one.

**Roles cannot be self-granted.** `user_roles` has no INSERT/UPDATE/DELETE
policy for anyone; `app.grant_role()` refuses admin grants unless the caller
already holds `admin_super`, and audits either way.

**Audit log is genuinely append-only.** No UPDATE or DELETE policy exists for
any role including `admin_super`, and there is a test asserting those policies
do not exist.

**Financial columns are frozen by trigger**, not only by RLS. RLS cannot express
column-level write rules, so a guest owning their booking row could otherwise
mark it paid.

**404 rather than 403 on guessable identifiers**, applied consistently across
trips, bookings, listings and admin routes.

**Unredacted message bodies are revoked at the column level** and reachable only
through a moderator-gated RPC.

**No SQL string building anywhere.** All queries are parameterised client calls
or RPCs.

---

## Attack scenarios tested

| Scenario | Result |
|---|---|
| Guest reads another guest's bookings | **Blocked** — RLS, unverified |
| Host edits another host's listing | **Blocked** — RLS, unverified |
| User escalates to admin | **Blocked** — three separate controls |
| Forged payment confirmation | **Blocked** — signature + re-verify + amount check |
| **Booking at an attacker-chosen price** | **WAS POSSIBLE** — see C-1, fixed in `0009` |
| Double booking | **Blocked** by exclusion constraint — unverified, must be load-tested |
| Host pays themselves | **Blocked** — no INSERT grant on `payouts` |
| Guest marks own booking paid | **Blocked** — trigger |
| Host self-publishes without review | **Blocked** — trigger |
| Reading exact address without a stay | **Blocked** — gated RPC |
| Reviewing a stay that did not happen | **Blocked** — trigger |
| Admin deletes audit entries | **Blocked** — no policy exists |

---

## Required before launch

1. **Run `supabase test db`.** Every verdict above is unverified.
2. **Add a pgTAP case for C-1** — direct INSERT into `booking_quotes` must fail.
3. **Provision Upstash**, or auth and payments will be dead in production (M-3).
4. **Load-test concurrent booking.** N concurrent confirms on the last room must
   yield exactly one success.
5. **Nonce-based CSP** (M-1).
6. **Dependency and secret scanning in CI** (M-4).
7. **Wire MFA enrolment** to the real API (L-1).
8. **Independent review.** This audit was performed by the author of the code,
   which is the weakest possible form of review — C-1 was found by reading grep
   output, not by reasoning about the design, and the original code shipped with
   a comment explaining why it was safe.
