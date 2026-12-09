# Perch

**A two-sided accommodation marketplace, built Nigeria-first.** Guests discover, book
and pay for stays; hosts list properties and receive scheduled payouts; admins approve
listings, moderate content and resolve disputes.

> *Somewhere to land.*

Next.js 16 (App Router, TypeScript strict) · React 19 · Supabase / PostgreSQL 15 ·
Paystack · Tailwind v4 · Sentry

---

## Why this repository is worth a look

It is a payments system with a marketplace on top, and the interesting parts are the
constraints rather than the screens:

- **The browser is never believed about money.** A booking becomes paid in exactly one
  place — `settle_booking_payment()`, called from the Paystack webhook after an HMAC
  signature check *and* a server-side re-verification against Paystack's API. No client
  response can mark a booking paid.
- **Money is stored as `amount_minor BIGINT` + `currency CHAR(3)`.** No `NUMERIC`, no
  floats, anywhere.
- **Double-entry ledger.** Bookings and ledger rows are never deleted; a correction is
  another entry, never an edit.
- **Row Level Security enabled and forced on every table**, default deny.
- **108 forward-only migrations**, which are the authority on the schema — not an ORM
  model and not a document.
- **Fee rates are data, not code** — `fee_rules`, resolved most-specific-first
  (`property > property_type > country > global`), editable from the admin console
  without a deploy.

### The modelling decision everything rests on

**A property has many units; a unit has many identical bookable instances.**

| Real thing | Property | Units | Instances |
|---|---|---|---|
| Whole-home rental | 1 | 1 | 1 |
| 40-room hotel | 1 | 4 room types | 10 each |
| Hostel dorm | 1 | 1 ("6-bed mixed dorm") | 6 beds |

One abstraction, so a single booking engine serves home-sharing and hotels without
branching on accommodation type.

---

## Documentation

These were written before the code and kept current with it. A stranger should be able
to follow them.

| Document | Contents |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | Product identity, stack decisions and rationale, routing, i18n and multi-currency, observability, delivery phases |
| [docs/DATA-MODEL.md](docs/DATA-MODEL.md) | Full PostgreSQL schema — enums, tables, relationships, indexes, conventions |
| [docs/PAYMENTS.md](docs/PAYMENTS.md) | Payment and payout model, state machine, Paystack vs Flutterwave decision, refunds |
| [docs/SECURITY.md](docs/SECURITY.md) | Auth, RBAC, Row Level Security, privacy |
| [docs/SECURITY-AUDIT.md](docs/SECURITY-AUDIT.md) | Findings and what was done about them |
| [docs/PRODUCTION-READINESS.md](docs/PRODUCTION-READINESS.md) | What is done, what is not, what would block a launch |
| [docs/ROLE-TESTING.md](docs/ROLE-TESTING.md) | How to test as each role |
| [docs/DESIGN-SYSTEM.md](docs/DESIGN-SYSTEM.md) | Tokens, components, both themes |
| [CLAUDE.md](CLAUDE.md) | Working rules, the traps this project has actually hit, and what to verify |

---

## Payment and payout model

Platform-collected with scheduled payouts — we are merchant of record for the booking.

| | |
|---|---|
| Guest pays | The platform, not the host |
| Host receives | Nightly rate minus commission, as a Paystack Transfer |
| Release timing | 24 hours after check-in |
| Guest service fee | 7% of accommodation, added on top |
| Host commission | 12% of accommodation, deducted |
| Channels | Card, bank transfer, **USSD**, mobile money |

USSD matters: it works without internet, on a feature phone.

Holding the funds is what makes the guest guarantee real — if a property is materially
not as described, a refund does not depend on the host's cooperation. The alternative
(guest pays the property, we invoice commission monthly) only works when your supply is
chain hotels with contracts, and it makes refunds unenforceable.

---

## Running it

```bash
npm install
cp .env.example .env.local     # fill in Supabase + Paystack keys
npm run db:start               # local Supabase
npm run db:reset               # apply all migrations
npm run seed                   # seed data
npm run dev                    # http://localhost:3000
```

### Checks

```bash
npm run check              # tsc --noEmit
npm run lint
npm run security           # secret scan + dependency audit
npm run db:test            # pgTAP
npm run test:concurrency   # concurrent booking load test — the double-book check
npm run verify:queries     # every query against the real schema
npm run verify:routes      # probe routes for 500s
npm run db:audit           # function search_path audit
```

CI (`.github/workflows/security.yml`) gates every push and PR on three things: a secret
scan, a dependency audit at high/critical, and a typecheck. A full `next build` is
deliberately excluded — it needs real environment variables, and putting production
secrets into CI to prove the site compiles is a worse trade than not proving it.

`npm run test:concurrency` is the one not to skip when touching the booking engine. Two
guests booking the last instance at the same moment is the failure that costs a real
booking, and it does not reproduce by clicking.

---

## Status

Actively built. The schema, auth and RBAC, listing and approval flow, search, the
booking engine, payments and settlement, payouts, messaging, reviews and the admin
console are implemented across 108 migrations and ~360 TypeScript modules.

`ARCHITECTURE.md` still opens with a draft status line from the planning phase; the
implementation has since overtaken it. See
[docs/PRODUCTION-READINESS.md](docs/PRODUCTION-READINESS.md) for an honest account of
what is finished and what is not.

---

## Author

**Ajanaku Queen Esther Kikelomo** — sole author.
[Portfolio](https://my-portfolio-website-taupe-mu.vercel.app) · [GitHub](https://github.com/sweetesty)
