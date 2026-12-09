# Perch — working notes

Two-sided accommodation marketplace, Nigeria-first. Guests book stays; hosts list
properties and get paid; admins approve, moderate and resolve disputes.

Next.js 16 (App Router, TypeScript strict) · React 19 · Supabase (PostgreSQL 15) ·
Paystack · Tailwind v4 · Sentry.

| Where | What it owns |
|---|---|
| `supabase/migrations/` | The schema, the RLS policies, and every money function. **The authority.** |
| `src/server/` | Server actions, the Paystack adapter, settlement. Secrets live here and nowhere else. |
| `src/app/` | Routes. Server Components by default. |
| `scripts/` | Audits and checks that run against a real database. |
| `docs/` | The design documents these rules come from. |

## Iron rules

1. **The browser is never believed about money.** A client saying "payment
   succeeded" is a claim, not a fact. A booking becomes paid in exactly one place —
   `settle_booking_payment()`, called from the webhook handler, after an HMAC
   signature check *and* a server-side re-verification against Paystack's API.
   Nothing else may set a booking to paid.
2. **Money is `amount_minor BIGINT` + `currency CHAR(3)`.** Never `NUMERIC`, never a
   float, never a bare number. A rounding error introduced by a helper is
   indistinguishable from theft, and it will be found by a host whose payout is
   short, not by a test.
3. **RLS is enabled and forced on every table, default deny.** A query that works
   because the service-role key was used is not a query that works. Check it as the
   role that will actually run it.
4. **Bookings and ledger rows are never deleted.** Soft-delete only where it is
   legally required. Correct a ledger with another entry, never by editing one.
5. **The database enforces, the application requests.** If an invariant can be a
   constraint, a trigger, or a `security definer` function, it belongs there — not in
   a route handler that the next route handler will forget to copy.

## Before you touch money or auth

Read `docs/PAYMENTS.md` and `docs/SECURITY.md` first. They carry the reasoning, not
just the shape — why we are merchant of record rather than invoicing commission, why
Paystack over Flutterwave, why the payout is held until 24 hours after check-in.

Fee rates are **data, not code**: `fee_rules`, resolved most-specific-first
(`property > property_type > country > global`), editable from the admin console
without a deploy. Do not hardcode 12% or 7% anywhere.

The Paystack adapter (`src/server/payments/paystack.ts`) is deliberately narrow. Adding
a second provider should mean implementing one interface, not touching booking code.
Keep it that way.

## The modelling decision everything rests on

**A property has many units; a unit has many identical bookable instances.**

A whole-home rental is one property → one unit → one instance. A 40-room hotel is one
property → 4 room types → 10 instances each. A hostel dorm is one property → one unit
("6-bed mixed dorm") → 6 instances (beds).

One abstraction, so one booking engine serves home-sharing and hotels without
branching. If a feature makes you want to special-case "is this a hotel?", the feature
is wrong, not the model.

## Verifying

```bash
npm run check              # tsc --noEmit — a type error here is a correctness bug
npm run lint
npm run security           # secret scan + npm audit (high/critical)
npm run db:test            # pgTAP against the local database
npm run test:concurrency   # concurrent booking load test — the double-book check
npm run verify:queries     # every query against the real schema
npm run verify:routes      # probes routes for 500s
npm run db:audit           # function search_path audit
```

CI (`.github/workflows/security.yml`) runs three gates on every push and PR: secret
scan (blocks a credential reaching the repo), dependency audit (high/critical only —
moderates in dev tooling are noise that trains people to ignore the job), and
typecheck. A full `next build` is deliberately **not** in CI: it needs real environment
variables, and putting production secrets into CI to prove the site compiles is a worse
trade than not proving it.

`scripts/` holds the audits worth knowing about: `audit-payments.sql`,
`audit-dead-buttons.mjs`, `audit-fake-handlers.mjs` (a handler that looks wired and
does nothing), `audit-my-scoping.mjs`, `audit-search-path.mjs`.

**`test:concurrency` is the one not to skip when touching the booking engine.** Two
guests booking the last instance at the same moment is the failure that costs a real
booking, and it does not reproduce by clicking.

## Traps this project has actually hit

Each of these is a real commit, not a hypothetical:

- **A step counts as done only if it was *visited*.** Onboarding progress inferred from
  whether data happened to exist marked steps complete that the host never saw.
- **The stale token claim beat the table.** A role read from a JWT claim rather than the
  database stayed true after the database said otherwise. If a decision depends on a
  role, read the role.
- **A submitted identity reached nobody.** The submission succeeded and no reviewer was
  notified. A write that nothing consumes is not a feature.
- **The pricing step collected numbers nothing read.** A form can be complete, valid,
  and wired to nothing.
- **Approved, and the button bounced them straight back.** State changed in one place
  and the redirect logic read another.
- **Notifications stopped at 01:00 for two reasons at once.** The first cause found was
  real and was not the only one. When a symptom has an obvious explanation, confirm it
  accounts for *all* of the symptom.

The pattern across most of them: **something looked done and was not connected.** When
adding a flow, check the consumer exists, not just the writer.

## Conventions

- Server Components by default. A component becomes a Client Component when it needs
  interactivity, not when it is convenient.
- Validate at the boundary with `zod`, including things the UI "cannot" send.
- A migration is forward-only and named for what it does. A fix migration says what it
  fixes (`0009_fix_quote_forgery.sql`).
- Commit messages describe the **symptom a user would report**, not the diff. "A
  verified host, sent back to 'a bit about you' every time" is findable in a year;
  "fix onboarding bug" is not.
- Claim only what was checked. "Types pass" is not "it works" — say which you ran.
