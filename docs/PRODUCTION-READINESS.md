# Production readiness

**Status: NOT production ready.** This document says exactly why, so nobody
discovers it after a launch date is announced.

Legend: ✅ done and verified · 🟡 built but unverified · ❌ not started

---

## 0. The blockers

Five things stand between this and real money. Nothing else on this page
matters until they are cleared.

| # | Blocker | Why it blocks |
|---|---|---|
| 1 | **No Supabase project linked.** Migrations have never run. | Nothing persists. The entire UI reads sample data. |
| 2 | **UI not connected to the database.** | Every page imports from `src/lib/data/*`. Zero queries exist. |
| 3 | **Paystack never called against a real account.** | The adapter matches the docs but is unverified end to end. |
| 4 | **`supabase test db` has never run.** | 34 RLS assertions are written and unproven. |
| 5 | **No error tracking.** | A production failure would be invisible. |

---

## 1. Security

| Item | Status | Notes |
|---|---|---|
| RLS enabled + forced on every table | 🟡 | `0007_rls.sql`, with a build-time guard for tables that have RLS but no policy. Unverified. |
| RLS tested allow **and** deny | 🟡 | 34 pgTAP assertions written. Never executed. |
| Roles not user-editable | 🟡 | `user_roles` has no write policy; `app.grant_role()` is the only path and refuses self-granted admin. |
| Financial columns immutable | 🟡 | Trigger blocks writes outside the privileged settlement path. |
| Audit log append-only | 🟡 | No UPDATE/DELETE policy for any role, `admin_super` included. |
| Service-role key quarantined | ✅ | `server-only` makes a client import a build error. Throws rather than falling back to anon. |
| Webhook signature verified | ✅ | HMAC-SHA512 over the **raw** body, `timingSafeEqual` comparison. |
| Webhook replay protection | ✅ | Event id is a primary key; duplicates short-circuit. |
| Amount tampering rejected | ✅ | Charged amount and currency compared against the payment row; mismatch marks `disputed` and refuses to confirm. |
| Rate limiting | 🟡 | Per-route rules, Redis-backed, **fails closed** in production on auth and payment routes. Upstash not provisioned. |
| CSP | 🟡 | Set in middleware. Contains `'unsafe-inline'` on `script-src` — see §7. |
| HSTS, nosniff, frame-ancestors | ✅ | Middleware + `next.config.ts` + `vercel.json`. |
| Secrets out of the repo | ✅ | `.env.example` committed, `.env.local` gitignored. |
| Exact address gated | 🟡 | `get_exact_location()` requires a confirmed stay within 48h. UI mirrors it. |
| Contact redaction pre-booking | 🟡 | Trigger masks email/phone/URL; raw body revoked from `authenticated`. |
| 404 not 403 on guessable ids | ✅ | Consistent across trips, bookings, listings, admin routes. |
| MFA for admin | 🟡 | `requireAdmin()` enforces it in production. Enrolment flow is UI-only. |
| Dependency scanning | ❌ | No Dependabot, no `npm audit` gate. |
| Secret scanning | ❌ | No gitleaks hook. |
| Penetration test | ❌ | |

---

## 2. Data

| Item | Status | Notes |
|---|---|---|
| Schema | 🟡 | 8 migrations, forward-only. Never run. |
| Double-booking prevention | 🟡 | GiST exclusion constraint + `FOR UPDATE SKIP LOCKED`. **Must be load-tested before launch.** |
| Transactional booking | 🟡 | `create_booking_hold()` RPC — one transaction, idempotent on replay. |
| Ledger balances | 🟡 | Deferred constraint trigger asserts debits = credits per currency at COMMIT. |
| Indexes | 🟡 | Written for every known access path, incl. partial indexes on hot predicates. Never EXPLAINed. |
| Backups + PITR | ❌ | Supabase provides it; needs enabling and a **restore drill**. A backup never restored is not a backup. |
| Migration rollback notes | ❌ | |
| Seed script | ✅ | Three demo accounts, refuses to run against a non-local project. |

---

## 3. Performance

| Item | Status | Notes |
|---|---|---|
| Images optimised | ✅ | AVIF/WebP, device sizes matched to breakpoints, 30-day TTL, SVG blocked. |
| Static generation where possible | ✅ | Listing pages are SSG; marketing is static. |
| Fingerprinted assets cached forever | ✅ | `immutable` on `/_next/static`. |
| API responses never cached | ✅ | `no-store` on `/api/*`. |
| Font loading | ✅ | `next/font`, self-hosted, `display: swap`. |
| Animations composite-only | ✅ | Transform/opacity/shadow only — nothing layout-triggering. |
| Bundle analysed | ❌ | |
| Lighthouse / Core Web Vitals measured | ❌ | **No performance number in this project has been measured.** |
| Load test on booking confirm | ❌ | The one test that matters most. |

---

## 4. Accessibility

| Item | Status | Notes |
|---|---|---|
| Semantic landmarks, skip link | ✅ | |
| Visible focus ring everywhere | ✅ | Single token-driven treatment, never removed. |
| Form errors wired to inputs | ✅ | `Field` wires `aria-describedby` + `aria-invalid` automatically. |
| Status never colour-only | ✅ | Every badge pairs colour + icon + text. |
| Keyboard-operable date picker | ✅ | Arrows, PageUp/Down, Enter; real `<table>` with weekday headers. |
| Touch targets ≥ 44px | ✅ | Audited; small controls extended with inset pseudo-elements. |
| Safe-area insets | ✅ | Tab bar, booking bar, filter sheet, drawers. |
| `prefers-reduced-motion` | ✅ | Global rule; all animation collapses to an opacity change. |
| Live regions | ✅ | Toasts, result counts, loading states, rating changes. |
| Automated axe run | ❌ | |
| Screen reader pass | ❌ | Not tested with NVDA/VoiceOver. |

---

## 5. SEO

| Item | Status | Notes |
|---|---|---|
| Per-page metadata | ✅ | Titles, descriptions, OG tags. |
| Private pages noindexed | ✅ | Dashboards, checkout, search results. |
| Search results noindexed | ✅ | Deliberate — filtered, paginated, date-dependent pages are thin duplicates. |
| Canonical URLs, no trailing-slash split | ✅ | |
| Legacy redirects | ✅ | `/login`, `/register`, `/listings/*`. |
| `sitemap.xml` | ❌ | |
| `robots.txt` | ❌ | |
| JSON-LD structured data | ❌ | `Hotel` / `LodgingBusiness` / `AggregateRating` would earn rich results. |
| Destination hub pages | ❌ | Designed in the architecture; not built. These carry the organic traffic. |

---

## 6. Operations

| Item | Status | Notes |
|---|---|---|
| Error taxonomy | ✅ | Stable codes, user-safe messages, Postgres + Paystack translation. |
| Scheduled jobs | 🟡 | pg_cron in `0008` is authoritative; Vercel crons are belt-and-braces. Unverified. |
| Notification outbox | 🟡 | Written in the same transaction as the state change, so a confirmed booking cannot silently fail to notify. |
| Kill switches | 🟡 | Admin UI exists for new-bookings and payout-release. Not wired to anything. |
| Sentry | ❌ | |
| Uptime monitoring | ❌ | |
| Business-level alerting | ❌ | Conversion drop, payment failure spike, webhook backlog, queue SLA breach. |
| Reconciliation | ❌ | Designed in `docs/PAYMENTS.md §12`, not built. |
| Runbooks | ❌ | |
| Staging environment | ❌ | |

---

## 7. Known weaknesses

Stated plainly rather than omitted.

**CSP contains `'unsafe-inline'` on `script-src`.** Next's App Router injects
inline bootstrap and flight-data scripts. A strict nonce policy needs the nonce
threaded through every render path. `frame-ancestors 'none'` and
`object-src 'none'` are strict, which covers clickjacking and plugin injection,
but this is a real gap and should not be described as "we have a CSP".

**No test suite beyond the RLS assertions.** No unit tests on the pricing engine
— which is the code most likely to lose money quietly — and no E2E coverage of
the booking funnel.

**Sample data is load-bearing.** 60+ routes import from `src/lib/data/*`. The
swap to real queries is mechanical but large, and every page needs re-testing
against RLS, where a missing policy shows up as an empty page rather than an
error.

**Paystack Transfers need approval** on a live account, plus a funded balance.
Payout release will fail until that is in place.

**Timezones are modelled but not exercised.** Every property stores an IANA
zone and dates are stored as `DATE` deliberately, but no test covers a booking
that crosses a DST boundary.

---

## 8. Order of work to launch

1. Link a Supabase project. Run migrations. Run `supabase test db`. **Fix what breaks.**
2. Connect one page end to end — search → listing → book — and verify RLS does not silently empty it.
3. Convert the remaining pages.
4. Paystack test mode: full charge → webhook → settlement → ledger → payout.
5. Load-test concurrent booking on one room. **Exactly one success, N−1 `dates_unavailable`.**
6. Sentry, uptime checks, business alerts.
7. Lighthouse and axe. Fix what they find.
8. `robots.txt`, `sitemap.xml`, JSON-LD, destination hubs.
9. Backup restore drill.
10. Security review against `docs/SECURITY-AUDIT.md`.

Steps 1–5 are the critical path. Everything after is quality, not correctness.

---

## 9. Environment

```bash
NEXT_PUBLIC_SITE_URL            # canonical origin, used in OG tags and callbacks
NEXT_PUBLIC_SUPABASE_URL        # public
NEXT_PUBLIC_SUPABASE_ANON_KEY   # public — safe ONLY because RLS is forced
SUPABASE_SERVICE_ROLE_KEY       # BYPASSES RLS. Edge functions and cron only.
NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY # public
PAYSTACK_SECRET_KEY             # server only
PAYSTACK_WEBHOOK_SECRET         # verifies x-paystack-signature
UPSTASH_REDIS_REST_URL          # rate limiting; fails CLOSED without it
UPSTASH_REDIS_REST_TOKEN
RESEND_API_KEY                  # transactional email
NEXT_PUBLIC_SENTRY_DSN          # not yet wired
```

Full template with inline notes: `.env.example`.

---

## 10. Deploy

```bash
npm ci
npm run db:reset          # local only
npm run db:test           # BLOCKING — must pass
npm run typecheck
npm run lint
npm run build
```

Vercel region is `fra1` — the closest region to Nigeria that also has a Supabase
EU region alongside it. **Keeping compute and database in the same region
matters far more than either one's distance to the user**, because a single page
render makes several round trips to Postgres; splitting them turns a 30ms render
into a 300ms one.
