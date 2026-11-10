# Perch — Technical Architecture

**Status:** Draft v1.0 — for review. No implementation has started.
**Date:** 2026-11-02

---

## Document map

| Document | Contents |
|---|---|
| `ARCHITECTURE.md` (this file) | Product identity, stack decisions, frontend routing, dashboard architecture, i18n/multi-currency, error handling, observability, deployment, delivery phases |
| [docs/DATA-MODEL.md](docs/DATA-MODEL.md) | Full PostgreSQL schema, relationships, enums, indexes, ERD |
| [docs/SECURITY.md](docs/SECURITY.md) | Authentication, authorization, RBAC, Row Level Security, privacy, compliance |
| [docs/DOMAIN-WORKFLOWS.md](docs/DOMAIN-WORKFLOWS.md) | Listing approval, search, availability & booking engine, payments & payouts, reviews, messaging, notifications |

---

## 1. Product identity

The product is **Perch**.

- **Name:** Perch — a short, ownable noun meaning *a place to settle, rest, and look out from*. Works across accommodation types (apartment, cabin, hotel room, riad, treehouse) without being tied to any one.
- **Wordmark:** `perch` set lowercase in a geometric sans (Inter Tight / General Sans), with the dot of a bird-perch mark replacing nothing — the mark is a separate glyph, not a letter substitution.
- **Mark:** A simple horizontal bar with a small rounded form resting on it — abstract enough to read as a bird on a branch, a pillow on a bed, or a pin on a horizon. Single-path SVG, legible at 16px.
- **Palette (brand-neutral, accessible in both themes):**
  - Primary `#1F5E4B` (deep green — trust, travel, not Booking-blue or Airbnb-coral)
  - Accent `#E8A33D` (warm amber — CTAs, ratings)
  - Neutral ramp from `#0C0F0E` to `#F7F8F7`
  - Semantic: success `#2E7D52`, warning `#B8720E`, danger `#B3261E`, info `#2B5C8A`
- **Voice:** Plain, specific, non-hyped. "3 nights in Lisbon" not "Unlock your dream escape."
- **Tagline:** *Somewhere to land.*

**Explicit non-goals:** no Booking.com blue/white chrome, no "Genius"-style loyalty naming, no Airbnb coral or Cereal typeface, no scraped imagery, no copied copy. All product copy, iconography and photography are original or properly licensed. Trademark clearance for "Perch" in classes 39/43 is an open action item before public launch (see §13).

**Domain codename used throughout:** `perch`. Database schema objects are unprefixed (`public.*`); edge functions are prefixed `perch-`.

---

## 2. Scope and operating model

Perch is a **two-sided marketplace with managed payments**:

- **Guests** discover, book and pay for stays.
- **Hosts** list properties and units, manage calendars and pricing, and receive payouts.
- **Admins** approve listings, moderate content, resolve disputes, manage taxonomy and payouts, and operate the platform.

Perch is **merchant of record for the booking transaction**: the platform collects the full guest payment, holds funds, deducts commission, and remits the host payout on a policy-driven schedule. This is the Airbnb model rather than the Booking.com pay-at-property model — it is a deliberate choice because it makes cancellation policy, refunds, damage deposits and trust-and-safety enforceable. A **pay-at-property** mode is modelled in the schema as a per-property setting for later activation, but is out of scope for v1.

**Accommodation types supported from day one** (taxonomy is data-driven, not hardcoded): entire home, private room, shared room, hotel room, serviced apartment, boutique guesthouse, hostel bed, villa, cabin, glamping unit, boat, unique stay.

The critical modelling consequence: **a property has many units, and a unit has many identical bookable instances.** A whole-home rental is one property → one unit → one instance. A 40-room hotel is one property → 4 room types (units) → 10 instances each. A hostel dorm is one property → one unit ("6-bed mixed dorm") → 6 instances (beds). This single abstraction lets one booking engine serve home-sharing and hotels without branching.

---

## 3. Stack decisions

| Layer | Choice | Rationale |
|---|---|---|
| App framework | **Next.js 15, App Router, TypeScript strict** | Server Components keep secrets and heavy queries server-side; SSR/ISR is non-negotiable for SEO on search and listing pages; Route Handlers + Server Actions remove the need for a separate API tier early on. |
| Routing | **Next.js App Router (file-system routing)** | **Supersedes React Router.** See ADR-001 below. |
| Styling | **Tailwind CSS v4** + headless primitives (Radix UI) | Design tokens as CSS variables so light/dark and white-label theming are a token swap, not a rewrite. |
| Server state | **TanStack Query v5** | Client-side cache, optimistic mutations, infinite search results, background refetch. Hydrated from RSC-prefetched state where useful. |
| Client state | **Zustand** (small, scoped stores only) | Search draft, booking wizard, map viewport. Everything server-owned stays in TanStack Query. |
| Validation | **Zod** | One schema per boundary, shared between client form, server action and edge function. Types derived via `z.infer`, never hand-written twice. |
| Forms | **React Hook Form** + `@hookform/resolvers/zod` | |
| Auth | **Supabase Auth** (email+password, magic link, Google, Apple; TOTP MFA) | |
| Database | **Supabase PostgreSQL 15+** with RLS enforced on every table | Extensions: `postgis`, `pg_trgm`, `btree_gist`, `uuid-ossp`/`pgcrypto`, `pg_cron`, `unaccent`. |
| Storage | **Supabase Storage** with image transformation | Buckets per sensitivity class; signed URLs for private objects. |
| Server logic | **Next.js Route Handlers / Server Actions** for request-scoped work; **Supabase Edge Functions (Deno)** for webhooks, scheduled jobs and provider callbacks | ADR-002 below. |
| Payments | **Paystack** — hosted checkout + Transfers for host payouts | Nigeria-first. See ADR-004 and [docs/PAYMENTS.md](docs/PAYMENTS.md). |
| Email | **Resend** (transactional) with React Email templates | |
| Realtime | **Supabase Realtime** (Postgres changes + broadcast) for messaging and notification badges | |
| Search | **PostgreSQL-first** (PostGIS + trigram + denormalised search table), with a documented migration path to Typesense | ADR-003 below. |
| Maps | **MapLibre GL** + MapTiler/Protomaps tiles | Avoids Google Maps licensing lock-in; self-hostable tiles. |
| Observability | **Sentry** (errors + tracing), **PostHog** (product analytics, feature flags), Supabase logs, **Checkly** (synthetic uptime) | |
| Hosting | **Vercel** (app) + **Supabase Cloud** (data/auth/storage/functions) | |
| CI/CD | **GitHub Actions** + Supabase CLI migrations | |

### ADR-001 — App Router replaces React Router

**Context.** The brief lists both Next.js and React Router. They cannot coexist as the application router: Next.js owns URL→component mapping, and nesting React Router inside it produces two competing histories, breaks RSC streaming, and forfeits SSR for every route under it.

**Decision.** Use the Next.js App Router exclusively.

**Consequences.** Nested layouts, loading/error boundaries, parallel and intercepting routes (used for the photo lightbox and auth modal) come free. Route-level code splitting is automatic. If the project ever needs a non-SEO internal SPA (e.g. a heavy admin console shipped separately), that app can be a Vite + React Router bundle deployed at `admin.perch.app` — React Router is then appropriate, because no admin page needs indexing. This is the only sanctioned use.

**Alternative, if SSR is genuinely not wanted:** Vite + React Router v7 (framework mode) + a dedicated Fastify/Hono API. This loses organic search traffic, which for an accommodation marketplace is the primary acquisition channel. Not recommended.

### ADR-002 — Where server logic lives

Three execution contexts, with a hard rule for each:

1. **React Server Components** — read-only data fetching for rendering. Uses a request-scoped Supabase client carrying the user's JWT, so **RLS is the authorization layer**. Never uses the service role key.
2. **Server Actions / Route Handlers** (`/api/*`) — user-initiated mutations and anything needing a secret. Validates input with Zod, re-checks authorization explicitly, then writes via the user-scoped client (RLS still enforced) or, for genuinely privileged operations, via an audited service-role path.
3. **Supabase Edge Functions** — anything not tied to a browser request: Paystack webhook receivers, `pg_cron`-triggered jobs (hold expiry, payout release, search index refresh, review window close, digest emails), and provider callbacks (ID verification, tax services). These may use the service role key, and every service-role write is recorded in `audit_log`.

**Rule:** the service role key never reaches a Vercel edge/client bundle. It exists only in Supabase Edge Function secrets and in a narrow, explicitly-listed set of Node-runtime Route Handlers. `src/lib/supabase/server.ts` imports `server-only`, so importing it from a Client Component is a build error rather than a silent key leak.

### ADR-004 — No separate Express service

**Context.** An Express API tier was considered, with the Next.js app as a pure client.

**Decision.** Rejected. Request-scoped logic lives in Route Handlers and Server Actions; transactions live in PostgreSQL functions; background work lives in Edge Functions.

**Reasoning.** The thing Express is normally *for* — a trusted environment that holds secrets and validates authorization — already exists in Route Handlers. Adding Express means a second auth middleware, a second validation layer, a second error taxonomy, CORS, and token relay between two origins, for no capability we lack.

The usual argument for Express here is the transactional booking confirm, which the Supabase JS client cannot wrap in a transaction. But the right answer there is not Express either: it is a **Postgres function called via RPC**, so the transaction runs *inside* the database, next to the exclusion constraint that actually prevents double-booking. Express would just be a network hop in front of that same function. See `create_booking_hold()` in `0004_booking_engine.sql`.

**When to revisit.** Multiple independent clients needing a versioned public API; long-running background workers; or a backend team that should not touch the frontend repo. A future mobile app is *not* a trigger — it can call Route Handlers perfectly well.

**Consequence.** If Express is ever added, it must create a per-request Supabase client carrying the caller's JWT so RLS remains the boundary. Connecting as service-role or with a direct database password would make Express the boundary and bypass every policy in `0007_rls.sql`.

### ADR-005 — Paystack, platform-collected payments

**Context.** Nigeria-first launch. Stripe Connect is unavailable to Nigerian merchants.

**Decision.** Paystack, with the platform as merchant of record: we collect the full guest payment, hold it, deduct commission, and transfer the host's share 24 hours after check-in.

**Alternatives.** Flutterwave has wider pan-African coverage; Paystack has better documentation and a cleaner Transfers API. The adapter is narrow enough that adding Flutterwave for an unsupported market means implementing one interface.

**Why not the Booking.com agency model** (guest pays the property; we invoice commission monthly)? Without a card on file, commission collection depends on hosts choosing to pay an invoice — workable with contracted chain hotels, not with individual hosts. It also makes the guest refund guarantee unenforceable, because we would be promising money we do not hold.

**Consequences.** We carry regulatory weight as merchant of record, and we hold guest funds in transit, which is exactly what makes the refund guarantee real. Full design in [docs/PAYMENTS.md](docs/PAYMENTS.md).

### ADR-003 — Postgres-first search

Full-text + geospatial + availability + facets can all be served by PostgreSQL to roughly the low hundreds of thousands of listings with correct indexing and a denormalised `listing_search_doc` table. Introducing Typesense/Elasticsearch on day one adds a sync pipeline, a consistency class of bugs, and an ops surface for no user-visible gain. The architecture isolates all search behind a single `searchListings()` server module and a stable `SearchQuery` Zod schema, so swapping the backing store later touches one file. Trigger conditions for the migration are specified in [docs/DOMAIN-WORKFLOWS.md §2.6](docs/DOMAIN-WORKFLOWS.md).

---

## 4. Repository structure

A single Next.js application with a pnpm workspace for shared packages. Not a microservice split — premature for this stage and expensive in a marketplace where most reads join across guest, host and listing data.

```
perch/
├─ apps/
│  └─ web/                          # Next.js 15 App Router application
│     ├─ app/                       # routes (see §5)
│     ├─ components/
│     │  ├─ ui/                     # design-system primitives (Button, Field, Sheet…)
│     │  ├─ search/                 # SearchBar, FilterPanel, ResultCard, MapPane
│     │  ├─ booking/                # DateRangePicker, GuestPicker, PriceBreakdown, Checkout
│     │  ├─ listing/                # Gallery, AmenityGrid, HostCard, ReviewList
│     │  ├─ messaging/              # ThreadList, MessageComposer
│     │  └─ charts/                 # host/admin analytics
│     ├─ lib/
│     │  ├─ supabase/               # server.ts, client.ts, service.ts, middleware.ts
│     │  ├─ auth/                   # session, role guards, permission matrix
│     │  ├─ query/                  # TanStack Query keys + hooks
│     │  ├─ i18n/                   # locale negotiation, formatters
│     │  ├─ money/                  # Money type, FX, minor-unit arithmetic
│     │  └─ errors/                 # AppError taxonomy, result types
│     ├─ server/                    # server-only domain modules
│     │  ├─ search/                 # searchListings(), facets, suggest
│     │  ├─ booking/                # quote, hold, confirm, cancel, modify
│     │  ├─ pricing/                # rate resolution, fees, taxes
│     │  ├─ payments/               # Paystack adapter, ledger writes
│     │  ├─ listings/               # draft, submit, moderate, publish
│     │  ├─ reviews/                # double-blind window logic
│     │  └─ notifications/          # outbox dispatch
│     └─ messages/                  # i18n catalogues (en, es, fr, de, pt, it, ar, ja)
├─ packages/
│  ├─ schemas/                      # Zod schemas shared by web + edge functions
│  ├─ types/                        # generated Supabase types + domain types
│  └─ config/                       # eslint, tsconfig, tailwind preset
├─ supabase/
│  ├─ migrations/                   # timestamped, forward-only SQL
│  ├─ functions/                    # Deno edge functions
│  │  ├─ perch-stripe-webhook/
│  │  ├─ perch-connect-webhook/
│  │  ├─ perch-expire-holds/
│  │  ├─ perch-release-payouts/
│  │  ├─ perch-close-review-window/
│  │  ├─ perch-refresh-search/
│  │  ├─ perch-sync-fx-rates/
│  │  └─ perch-dispatch-notifications/
│  └─ seed/                         # taxonomy, countries, currencies, amenities
├─ e2e/                             # Playwright
└─ docs/
```

`packages/schemas` is the keystone: a Zod schema defined once is used by the client form, the server action, the edge function and the generated OpenAPI description. There is no second source of truth for any payload shape.

---

## 5. Frontend page structure and routing

### 5.1 Route group strategy

Four top-level route groups with distinct layouts, auth posture and caching:

| Group | Auth | Rendering | Purpose |
|---|---|---|---|
| `(marketing)` | public | Static / ISR | Home, landing pages, SEO content, legal |
| `(guest)` | mixed | SSR + ISR for listings; CSR for account | Search, listing detail, checkout, trips |
| `(host)` | host role | SSR shell + client dashboards | Listing management, calendar, reservations, earnings |
| `(admin)` | admin role | SSR, `no-store` | Moderation, users, finance, config |

Locale is a **path prefix** (`/[locale]/…`) — see §9.

### 5.2 Full route tree

```
app/
├─ [locale]/
│  ├─ layout.tsx                              # html/body, locale, theme, providers
│  ├─ (marketing)/
│  │  ├─ page.tsx                             # Home — search hero, inspiration rails
│  │  ├─ d/[country]/page.tsx                 # Destination hub (SEO, ISR 24h)
│  │  ├─ d/[country]/[region]/page.tsx
│  │  ├─ d/[country]/[region]/[city]/page.tsx
│  │  ├─ stays/[type]/[city]/page.tsx         # "Cabins in Asheville" (SEO landing)
│  │  ├─ host/page.tsx                        # Become a host
│  │  ├─ host/calculator/page.tsx             # Earnings estimator
│  │  ├─ trust/page.tsx                       # Trust & safety
│  │  ├─ help/[[...slug]]/page.tsx            # Help centre
│  │  ├─ legal/(terms|privacy|cookies|host-terms|guest-refund-policy)/page.tsx
│  │  └─ sitemap.ts, robots.ts, opensearch.xml
│  │
│  ├─ (auth)/
│  │  ├─ sign-in/page.tsx
│  │  ├─ sign-up/page.tsx
│  │  ├─ forgot-password/page.tsx
│  │  ├─ reset-password/page.tsx
│  │  ├─ verify-email/page.tsx
│  │  ├─ mfa/page.tsx                         # TOTP challenge/enrolment
│  │  └─ callback/route.ts                    # OAuth + magic-link code exchange
│  │
│  ├─ (guest)/
│  │  ├─ search/page.tsx                      # Results + map; URL is the state
│  │  ├─ rooms/[listingSlug]/
│  │  │  ├─ page.tsx                          # Listing detail (ISR, revalidate-on-write)
│  │  │  ├─ photos/page.tsx                   # Full gallery (intercepted → modal)
│  │  │  ├─ reviews/page.tsx
│  │  │  └─ availability/page.tsx
│  │  ├─ @modal/(.)rooms/[listingSlug]/photos/page.tsx    # intercepting route
│  │  ├─ book/
│  │  │  ├─ [quoteId]/page.tsx                # Checkout — guest details, payment
│  │  │  ├─ [quoteId]/confirm/page.tsx        # 3DS return / processing
│  │  │  └─ [bookingRef]/success/page.tsx
│  │  ├─ trips/
│  │  │  ├─ page.tsx                          # Upcoming / past / cancelled
│  │  │  ├─ [bookingRef]/page.tsx             # Itinerary, directions, check-in info
│  │  │  ├─ [bookingRef]/change/page.tsx      # Modify dates/guests
│  │  │  ├─ [bookingRef]/cancel/page.tsx      # Policy-aware refund preview
│  │  │  └─ [bookingRef]/review/page.tsx
│  │  ├─ wishlists/
│  │  │  ├─ page.tsx
│  │  │  └─ [wishlistId]/page.tsx
│  │  ├─ messages/
│  │  │  ├─ page.tsx                          # Thread list (split pane ≥ lg)
│  │  │  └─ [threadId]/page.tsx
│  │  ├─ notifications/page.tsx
│  │  └─ account/
│  │     ├─ page.tsx                          # Profile, photo, about
│  │     ├─ security/page.tsx                 # Password, MFA, sessions, devices
│  │     ├─ identity/page.tsx                 # ID verification status
│  │     ├─ payments/page.tsx                 # Saved cards, billing history
│  │     ├─ preferences/page.tsx              # Language, currency, accessibility
│  │     ├─ notifications/page.tsx            # Per-channel, per-event matrix
│  │     └─ privacy/page.tsx                  # Data export, deletion, consent log
│  │
│  ├─ (host)/host/
│  │  ├─ layout.tsx                           # Host shell: sidebar, property switcher
│  │  ├─ page.tsx                             # Today: arrivals, departures, alerts
│  │  ├─ onboarding/[step]/page.tsx           # Host application wizard
│  │  ├─ listings/
│  │  │  ├─ page.tsx                          # All listings + status chips
│  │  │  ├─ new/page.tsx                      # Creates draft, redirects to editor
│  │  │  └─ [propertyId]/
│  │  │     ├─ layout.tsx                     # Property-scoped nav + completeness meter
│  │  │     ├─ page.tsx                       # Overview + publish readiness
│  │  │     ├─ basics/page.tsx                # Type, capacity, bedrooms, beds
│  │  │     ├─ location/page.tsx              # Address, map pin, privacy radius
│  │  │     ├─ amenities/page.tsx
│  │  │     ├─ photos/page.tsx                # Upload, reorder, cover, alt text
│  │  │     ├─ description/page.tsx           # Multi-locale content editor
│  │  │     ├─ units/page.tsx                 # Room types / unit inventory
│  │  │     ├─ units/[unitId]/page.tsx
│  │  │     ├─ pricing/page.tsx               # Base, weekend, LOS, seasonal rules
│  │  │     ├─ availability/page.tsx          # Calendar, min/max stay, lead time
│  │  │     ├─ policies/page.tsx              # Cancellation, house rules, check-in
│  │  │     ├─ taxes/page.tsx                 # Local tax registration & rates
│  │  │     ├─ channels/page.tsx              # iCal import/export
│  │  │     └─ moderation/page.tsx            # Review feedback & resubmit
│  │  ├─ calendar/page.tsx                    # Multi-property timeline
│  │  ├─ reservations/
│  │  │  ├─ page.tsx                          # Filterable table
│  │  │  └─ [bookingRef]/page.tsx             # Detail, guest contact, actions
│  │  ├─ inbox/[[...threadId]]/page.tsx
│  │  ├─ earnings/
│  │  │  ├─ page.tsx                          # Charts, upcoming payouts
│  │  │  ├─ payouts/page.tsx
│  │  │  ├─ transactions/page.tsx
│  │  │  └─ statements/page.tsx               # Monthly/annual tax statements
│  │  ├─ reviews/page.tsx                     # Received + write guest reviews
│  │  ├─ insights/page.tsx                    # Occupancy, ADR, RevPAR, conversion
│  │  ├─ team/page.tsx                        # Co-hosts & permissions
│  │  └─ settings/
│  │     ├─ payout/page.tsx                   # Paystack recipient setup / status
│  │     ├─ business/page.tsx                 # Legal entity, VAT, address
│  │     └─ notifications/page.tsx
│  │
│  └─ (admin)/admin/
│     ├─ layout.tsx                           # Admin shell; requires MFA
│     ├─ page.tsx                             # Ops dashboard + queue depths
│     ├─ moderation/
│     │  ├─ listings/page.tsx                 # Approval queue
│     │  ├─ listings/[propertyId]/page.tsx    # Side-by-side review + decision
│     │  ├─ reviews/page.tsx                  # Flagged reviews
│     │  ├─ messages/page.tsx                 # Flagged threads
│     │  └─ photos/page.tsx                   # Image moderation queue
│     ├─ users/
│     │  ├─ page.tsx
│     │  ├─ [userId]/page.tsx                 # Profile, roles, bookings, risk
│     │  └─ verification/page.tsx             # ID verification review
│     ├─ properties/[[...propertyId]]/page.tsx
│     ├─ bookings/
│     │  ├─ page.tsx
│     │  └─ [bookingRef]/page.tsx             # Full timeline + intervention tools
│     ├─ finance/
│     │  ├─ page.tsx                          # GMV, take rate, liabilities
│     │  ├─ payouts/page.tsx                  # Release, hold, investigate
│     │  ├─ refunds/page.tsx
│     │  ├─ disputes/page.tsx                 # Chargebacks & damage claims
│     │  └─ ledger/page.tsx                   # Double-entry explorer
│     ├─ support/
│     │  ├─ tickets/page.tsx
│     │  └─ tickets/[ticketId]/page.tsx
│     ├─ config/
│     │  ├─ countries/page.tsx                # Market enablement
│     │  ├─ currencies/page.tsx
│     │  ├─ amenities/page.tsx                # Taxonomy CRUD
│     │  ├─ property-types/page.tsx
│     │  ├─ cancellation-policies/page.tsx
│     │  ├─ fees/page.tsx                     # Commission & service fee rules
│     │  ├─ taxes/page.tsx
│     │  ├─ translations/page.tsx
│     │  └─ feature-flags/page.tsx
│     ├─ cms/
│     │  ├─ pages/page.tsx
│     │  └─ destinations/page.tsx
│     ├─ analytics/page.tsx
│     └─ audit/page.tsx                       # Immutable audit log viewer
│
├─ api/
│  ├─ search/suggest/route.ts                 # Typeahead (edge runtime, cached)
│  ├─ booking/quote/route.ts
│  ├─ booking/hold/route.ts
│  ├─ booking/confirm/route.ts
│  ├─ stripe/create-intent/route.ts
│  ├─ stripe/connect-link/route.ts
│  ├─ upload/sign/route.ts                    # Signed Storage upload URLs
│  ├─ ical/[unitId]/route.ts                  # Public iCal export (token-gated)
│  └─ health/route.ts
├─ middleware.ts                              # Session refresh, locale, route guards
├─ global-error.tsx
└─ not-found.tsx
```

### 5.3 Routing conventions

- **URL is the source of truth for search.** `/search?place=lisbon&lat=…&lng=…&zoom=12&from=2026-06-10&to=2026-06-14&adults=2&children=1&rooms=1&price=80-240&type=apartment&amenities=wifi,kitchen&sort=recommended&page=2`. Parsed and validated by a `SearchParams` Zod schema at the top of the server component; invalid params are coerced to defaults rather than throwing. Shareable, back-button-correct, indexable.
- **Stable public identifiers.** Listings use `slug-shortid` (`sunlit-alfama-loft-7f3k2m`); bookings use a human-quotable `bookingRef` (`PCH-4K9-2JX7`), never a raw UUID. Internal UUIDs stay out of URLs.
- **Every route group has `loading.tsx` and `error.tsx`.** Skeletons mirror final layout to avoid CLS.
- **Parallel + intercepting routes** power the photo lightbox and the sign-in modal — deep-linkable, back-button-dismissible, SSR-able on direct navigation.
- **`middleware.ts` does three things only:** refresh the Supabase session cookie, negotiate locale, and perform a *coarse* role gate (redirect unauthenticated users away from `/host/*` and `/admin/*`). Middleware is **never** the authorization boundary — RLS is. See [docs/SECURITY.md §4](docs/SECURITY.md).

### 5.4 Rendering and caching

| Route | Strategy | Revalidation |
|---|---|---|
| Home, destination hubs, SEO landings | ISR | 1–24h + on-demand tag invalidation |
| Listing detail | ISR, `revalidateTag('listing:<id>')` | On publish/edit/price change |
| Search results | SSR, `no-store` | Per request (availability must be fresh) |
| Guest/host/admin dashboards | SSR with `no-store`, TanStack Query for interaction | — |
| Checkout | SSR, `no-store`, `noindex` | — |

Listing pages prefetch a serialized TanStack Query cache for reviews and availability so the client hydrates without a second round trip.

---

## 6. Dashboard architecture

A shared `DashboardShell` primitive (sidebar + topbar + content + contextual right rail) is themed and populated per role. One layout engine, three navigation manifests, three permission sets.

### 6.1 Guest dashboard

**Purpose:** manage *my* stays. Low information density, task-oriented, mobile-first — most guest sessions are on a phone, often in transit.

- **Trips** is the home. Three tabs (Upcoming / Past / Cancelled). Upcoming trips are cards with a live countdown, check-in instructions unlocking at T-48h, a map link, host contact, and a cancel/modify affordance that *shows the refund consequence before* opening the flow.
- **Messages** — threads scoped to a booking or a pre-booking inquiry, realtime via Supabase Realtime.
- **Wishlists** — collections, shareable via tokenised public link, collaborator support.
- **Account** — profile, security (MFA, active sessions with revoke), payment methods (Paystack-hosted, no PAN ever touches our servers), identity verification status, preferences (locale, currency, accessibility, units), notification matrix, and a privacy page with self-service data export and deletion request.
- **Data access:** entirely RLS-scoped to `auth.uid()`. The guest dashboard requires no privileged server code at all — a useful proof that the RLS model is correct.

### 6.2 Host dashboard

**Purpose:** operate a lodging business. Higher density, keyboard-friendly, desktop-primary with a functional mobile subset (today view, inbox, calendar block).

Architecture notes:

- **Property switcher in the shell.** Selected property is a URL segment, not client state, so every view is linkable and the server can scope queries. A "All properties" aggregate mode exists for calendar, reservations and earnings.
- **Today view** is the operational home: arrivals, departures, in-house guests, unanswered messages (with response-time SLA), expiring holds, pending moderation items, payout status, and calendar gaps in the next 14 days.
- **Listing editor** is a wizard for first creation and a tabbed editor thereafter, sharing the same section components. A persistent **completeness meter** computes publish-readiness from a declarative rule set (`publishRequirements`), surfacing exactly what is blocking submission. Every section autosaves a draft; a listing in `draft` state is invisible to RLS-scoped public reads.
- **Calendar** is the highest-complexity client surface: a virtualised timeline (units × days) rendering availability, bookings, blocks, per-night prices and minimum-stay restrictions. Edits are optimistic through TanStack Query with server reconciliation; multi-select drag applies bulk price/availability/restriction changes in a single transactional RPC.
- **Pricing** — base rate, weekend rate, per-date overrides, length-of-stay discounts, early-bird/last-minute rules, seasonal rate plans, and an optional occupancy-based suggestion engine (advisory only in v1).
- **Earnings** — upcoming payouts, transaction ledger, downloadable statements, and tax-year summaries. Figures are read from the canonical ledger, never recomputed in the UI.
- **Insights** — occupancy, ADR, RevPAR, lead time, conversion, search impressions-to-booking. Computed by nightly materialised rollups, not live aggregate queries.
- **Team** — co-hosts with scoped permissions (`manage_calendar`, `manage_pricing`, `respond_messages`, `manage_listings`, `view_financials`), enforced by RLS via `property_members`.

### 6.3 Admin dashboard

**Purpose:** operate the marketplace. Maximum density, queue-driven, audited.

- **Queue-first design.** The ops home shows queue depth and age for each work type (listing approvals, flagged reviews, ID verifications, disputes, support tickets, payout holds), with SLA breach highlighting. Items are *claimed* (`claimed_by`, `claimed_at`) to prevent two admins working the same item.
- **Moderation workspace.** Split view: submitted content on the left, decision panel on the right. Decisions are structured (`approve` / `request_changes` with a checklist of reasons + free text / `reject` with reason code), never a free-text-only action — this feeds host-facing guidance and moderation analytics.
- **Impersonation ("view as")** is read-only, time-boxed to 30 minutes, requires a written reason, is impossible for the `admin` role itself, and writes an `audit_log` entry on entry and exit. A persistent banner is shown. No write action is permitted while impersonating.
- **Finance** reads the double-entry ledger. Payout release, hold and reversal are privileged edge-function operations with four-eyes approval above a configurable threshold.
- **Config** manages taxonomy, markets, currencies, fee rules, cancellation policy templates, translations and feature flags — all data-driven so launching a new country or accommodation type is a configuration change, not a deploy.
- **Audit** is an append-only, read-only viewer over `audit_log`. Admins cannot delete audit entries; RLS grants `SELECT` only, and there is no `UPDATE`/`DELETE` policy for anyone.
- **Admin roles are sub-divided** (`admin_support`, `admin_moderator`, `admin_finance`, `admin_super`) — see [docs/SECURITY.md §3](docs/SECURITY.md).

---

## 7. Internationalisation, multi-currency and multi-market

### 7.1 Languages

- **Locale in the path:** `/en/…`, `/es/…`, `/ar/…`. Indexable per language, with `hreflang` alternates and a canonical per locale. Negotiation order: explicit path → user preference → `Accept-Language` → geo-IP hint → `en`.
- **Library:** `next-intl` with message catalogues in `apps/web/messages/<locale>.json`, ICU MessageFormat for plurals/gender/ordinals.
- **Two content classes.** *UI chrome* is translated by catalogue. *User-generated content* (listing titles, descriptions, house rules, reviews) lives in `*_translations` tables keyed by `(entity_id, locale)`, with the host-authored locale flagged as the source. Missing translations fall back to source language, labelled, with an optional machine-translation path (DeepL) that is **always** marked as automatically translated and never overwrites host-authored text.
- **RTL** (Arabic, Hebrew) via `dir` on `<html>` and Tailwind logical properties (`ps-*`/`pe-*`/`ms-*`/`me-*`). No physical `left`/`right` in component CSS — enforced by an ESLint rule.
- Launch set: en, es, fr, de, pt, it, ar, ja. Catalogue completeness gates locale activation.

### 7.2 Currency

Three distinct currencies, never conflated:

| Currency | Meaning | Stored on |
|---|---|---|
| **Listing currency** | What the host prices in | `properties.currency` |
| **Charge currency** | What the guest is actually charged | `bookings.charge_currency` |
| **Payout currency** | What the host is paid in | `payout_accounts.currency` |

- **All monetary values are `BIGINT` minor units + an ISO-4217 code.** No floats anywhere, ever. A `Money` type (`{ amount: bigint, currency: CurrencyCode }`) is the only representation crossing a boundary; arithmetic lives in `lib/money`.
- **Display currency** is a guest preference and is *indicative* until checkout. The quote locks the FX rate (`fx_rate_snapshot`) for the hold duration; the authoritative charge is in the charge currency and is shown unambiguously before payment.
- FX rates are pulled daily into `fx_rates` by `perch-sync-fx-rates` from a primary provider with a fallback, with a configurable spread for currency-conversion margin. Rates are versioned and never updated in place — a quote references a specific `fx_rates.id`.
- Formatting via `Intl.NumberFormat` with the user's locale and the target currency; zero-decimal (JPY, KRW) and three-decimal (BHD, KWD, TND) currencies handled by a currency metadata table, not by assuming 2.

### 7.3 Markets

A `countries` table drives market enablement: whether guests can book there, whether hosts can list there, supported payment methods, required host tax identifiers, legal registration-number requirements (e.g. Portugal's AL number, Paris registration), guest-tax rules, default cancellation policy, and locale/currency defaults. Launching a market is an admin config action plus a payments-capability check, not a code change.

Other market-sensitive behaviour:
- **Timezones:** every property stores an IANA timezone. Check-in/out, cancellation deadlines, review windows and payout timing are computed in **property-local time**, stored as `timestamptz`. Dates of stay are stored as `DATE` because "the night of 10 June" is a local calendar fact, not an instant.
- **Address formats** are rendered per country from a format table rather than a fixed field order.
- **Measurement units** (m²/ft², °C/°F, km/mi) follow locale with a user override.

---

## 8. Error handling

### 8.1 Error taxonomy

A single discriminated `AppError` union, defined in `lib/errors`, carrying a stable machine code, an HTTP status, a user-facing i18n key, and a `retryable` flag:

| Class | Codes (examples) | HTTP | UX |
|---|---|---|---|
| `VALIDATION` | `INVALID_DATE_RANGE`, `GUESTS_EXCEED_CAPACITY` | 400 | Inline field errors from Zod issue paths |
| `AUTHN` | `SESSION_EXPIRED`, `MFA_REQUIRED` | 401 | Re-auth modal preserving intent |
| `AUTHZ` | `FORBIDDEN_ROLE`, `NOT_PROPERTY_MEMBER` | 403 | Explanatory page, no detail leakage |
| `NOT_FOUND` | `LISTING_NOT_FOUND` | 404 | Branded 404 with search fallback |
| `CONFLICT` | `DATES_UNAVAILABLE`, `HOLD_EXPIRED`, `RATE_CHANGED` | 409 | Recovery-first UI (re-quote, alternative dates) |
| `RATE_LIMIT` | `TOO_MANY_REQUESTS` | 429 | Backoff with countdown |
| `PAYMENT` | `CARD_DECLINED`, `HOLD_EXPIRED`, `PAYOUT_BLOCKED` | 402 | Paystack gateway-response mapping to actionable copy |
| `PROVIDER` | `STRIPE_UNAVAILABLE`, `GEOCODER_DOWN` | 502 | Degrade gracefully; queue and retry |
| `INTERNAL` | `UNEXPECTED` | 500 | Generic message + support reference ID |

Every error response carries a `traceId` (propagated from the Sentry trace) that is shown to the user in the generic case and is searchable by support.

### 8.2 Principles

- **Server returns `Result<T, AppError>`, not thrown exceptions, for expected domain failures.** Exceptions are reserved for genuine bugs. Booking conflicts, declined cards and expired holds are *expected* and must be first-class return values with designed UX, not 500s.
- **PostgreSQL errors are translated at the boundary.** `23P01` (exclusion violation) → `DATES_UNAVAILABLE`. `23505` on `bookings_idempotency_key_key` → return the existing booking, not an error. Raw `PGRST`/SQLSTATE codes never reach the client.
- **Never leak existence through errors.** An unauthorized read of another user's booking returns 404, not 403, when the identifier is guessable.
- **Error boundaries nest per route group**, so a failing reviews panel does not blank the listing page. Suspense boundaries wrap each independently-fetched region.
- **Mutation failures roll back optimistic updates** via TanStack Query `onError` with the captured previous cache state, and surface a toast with a retry action where retry is safe.
- **Idempotency everywhere money is involved.** Client-generated `Idempotency-Key` on quote/hold/confirm/refund; stored in `idempotency_keys` with the response payload so a replay returns the original result.
- **Webhooks are idempotent and ordered-tolerant.** Every Paystack event ID is recorded in `webhook_events` before processing; duplicates short-circuit. Out-of-order events are reconciled against the transaction's current state fetched from `GET /transaction/verify`, not assumed from the event payload.
- **Circuit breakers** on third-party calls (geocoder, FX, translation, email) with cached-last-good fallbacks. A geocoder outage must not block listing creation — it degrades to manual pin placement.

### 8.3 Observability

- **Sentry** on client, server and edge functions, with release tracking, source maps, user context (ID only, never email/name in the payload), and performance tracing on the booking funnel.
- **Structured JSON logs** with `traceId`, `userId`, `route`, `durationMs`. PII redaction middleware strips emails, phone numbers, addresses and tokens before emission.
- **Business-level alerts**, not just technical: booking conversion drop, payment failure rate spike, hold-expiry rate anomaly, approval queue age > SLA, payout job failure, webhook backlog depth, search p95 latency.
- **Golden-path synthetic monitors** (Checkly) every 5 minutes: search → listing → quote → hold, against a seeded test property in production.

---

## 9. Deployment architecture

### 9.1 Environments

| Env | App | Supabase | Paystack | Data |
|---|---|---|---|---|
| Local | `next dev` | Supabase CLI (Docker) | Test + `stripe listen` | Seeded |
| Preview | Vercel preview per PR | Supabase **branch** DB | Test | Seeded + anonymised sample |
| Staging | `staging.perch.app` | Dedicated project | Test | Anonymised production clone |
| Production | `perch.app` | Dedicated project, PITR enabled | Live | Live |

Preview deployments use Supabase branching so each PR gets an isolated database with migrations applied — schema changes are reviewed with a working environment attached.

### 9.2 Topology

```
                      ┌──────────────────────────┐
   Browser ──────────▶│  Vercel Edge Network     │
                      │  • middleware (session,  │
                      │    locale, coarse guard) │
                      │  • static/ISR cache      │
                      └────────────┬─────────────┘
                                   │
                      ┌────────────▼─────────────┐
                      │  Next.js (Node runtime)  │
                      │  RSC · Server Actions    │
                      │  Route Handlers          │
                      └──┬───────────────────┬───┘
                         │ user JWT (RLS)    │ secrets
          ┌──────────────▼────────┐   ┌──────▼──────────────┐
          │ Supabase Postgres     │   │ Paystack · Resend · │
          │ • RLS on every table  │   │ MapTiler · DeepL ·  │
          │ • PostGIS, pg_trgm    │   │ ID verification     │
          │ • pg_cron             │   └──────┬──────────────┘
          └──┬─────────┬──────────┘          │ webhooks
             │         │                     │
   ┌─────────▼──┐  ┌───▼────────────────┐ ◀──┘
   │  Storage   │  │ Edge Functions     │
   │  (buckets) │  │ (service role,     │
   │            │  │  audited)          │
   └────────────┘  └────────────────────┘
```

### 9.3 CI/CD

GitHub Actions pipeline, gated in order:

1. `typecheck` (tsc strict) · `lint` (ESLint + Tailwind plugin + RTL rule) · `format:check`
2. `test:unit` (Vitest — pricing, cancellation-refund, availability, money arithmetic)
3. `test:db` (pgTAP — **every RLS policy has a test asserting both allow and deny**; this is a blocking gate)
4. `build`
5. `test:e2e` (Playwright against a preview deployment — guest booking, host listing submission, admin approval, cancellation refund)
6. `security` (`pnpm audit`, Semgrep, secret scanning, `supabase db lint` for tables missing RLS)
7. Migration apply → staging → smoke → production (manual approval)

**Migration rules:** forward-only, timestamped, reviewed. Destructive changes are two-phase (add nullable → backfill → switch reads → drop in a later release). No migration is merged without a tested rollback note. `supabase db diff` output is committed, never hand-edited after generation without review.

### 9.4 Operational

- **Backups:** Supabase daily backups + point-in-time recovery (7–30 days by plan). Quarterly restore drill into a scratch project — a backup not restored is not a backup.
- **Scheduled jobs** (`pg_cron` → edge function): hold expiry (every minute), payout release (hourly), review-window close (hourly), search doc refresh (every 5 min + trigger-driven), FX sync (daily), notification digests (hourly), iCal sync (every 2h), rollup aggregation (nightly), data-retention purge (nightly).
- **Feature flags** via PostHog for progressive rollout of booking-engine and pricing changes; kill switches for new-booking acceptance and payout release.
- **Rate limiting** at the edge (Upstash Redis sliding window): auth endpoints, search, quote creation, messaging, and all write endpoints, keyed by user ID where authenticated and IP otherwise.
- **Image delivery:** uploads go directly to Supabase Storage via short-lived signed URLs; an edge function generates derivatives (thumb/card/hero/og) and strips EXIF — including GPS, which would otherwise leak exact property locations. Served through the CDN with long cache lifetimes and content-hashed paths.
- **Zero-downtime deploys** via Vercel atomic swaps; database changes are always backward-compatible with the previous app version for one release.

---

## 10. Testing strategy

| Layer | Tool | Non-negotiable coverage |
|---|---|---|
| Unit | Vitest | Pricing resolution, fee/tax computation, cancellation refund matrix, FX conversion, date/timezone boundaries, money arithmetic |
| Schema/contract | Vitest + Zod | Every boundary schema round-trips; no `any` escapes |
| Database | pgTAP | Every RLS policy — allow case *and* deny case; exclusion constraint prevents double-booking; triggers fire correctly |
| Integration | Vitest + local Supabase | Booking lifecycle, webhook idempotency, ledger balance invariants |
| E2E | Playwright | Guest books and pays (Paystack test cards incl. 3DS and decline); host creates, submits, is rejected, resubmits, is approved; admin approves and releases payout; concurrent double-booking attempt |
| Load | k6 | Search p95 under realistic facet load; booking confirm under contention on a single unit |
| Accessibility | axe-core in Playwright | WCAG 2.2 AA on search, listing, checkout, host calendar |

**The double-booking test is the single most important test in the suite:** N concurrent confirms on the last remaining instance must yield exactly one success and N-1 `DATES_UNAVAILABLE`.

---

## 11. Non-functional targets

| Metric | Target |
|---|---|
| LCP (search, listing, mobile p75) | < 2.5s |
| INP | < 200ms |
| CLS | < 0.1 |
| Search API p95 | < 400ms |
| Quote generation p95 | < 300ms |
| Booking confirm p99 | < 2s |
| Availability correctness | 100% — zero double-bookings, enforced at the database |
| Uptime (booking path) | 99.9% |
| Accessibility | WCAG 2.2 AA |

---

## 12. Delivery phases

| Phase | Scope | Exit criterion |
|---|---|---|
| **0 — Foundation** | Repo, CI, design tokens, Supabase projects, auth, profiles, roles, RLS skeleton + pgTAP harness, i18n scaffold | A user can sign up, pick a role, and every table denies by default with a passing policy test |
| **1 — Supply** | Property/unit model, listing editor, photo pipeline, amenities taxonomy, draft→submit→approve workflow, admin moderation queue | A host can publish a listing only after admin approval |
| **2 — Discovery** | Search schema + denormalised doc, filters, facets, map, listing detail, SEO/ISR, destination hubs | A guest can find a real listing from the home page in three clicks |
| **3 — Transaction** | Pricing engine, quote, hold with exclusion constraint, Paystack checkout, booking confirm, cancellation + refund engine, ledger | The concurrent double-booking test passes; a refund produces a balanced ledger |
| **4 — Trust** | Messaging, double-blind reviews, notifications (email + in-app), ID verification, reporting/flagging | A full guest↔host round trip including review publication |
| **5 — Payouts** | Paystack transfer recipients, payout scheduling and release, statements, host earnings, admin finance tools | A host onboards and receives a real test payout; ledger reconciles to Paystack |
| **6 — Scale** | Multi-currency checkout, additional locales, iCal channel sync, co-hosts, insights rollups, advanced pricing rules | Second market launched purely via admin configuration |

---

## 13. Open decisions requiring your input

These change the design materially and I'd like answers before implementation:

1. **Payment model.** I've designed platform-collected payments with scheduled host payouts (Airbnb model). Confirm — the pay-at-property model changes the entire money layer.
2. **Launch markets and currencies.** Which countries first? This determines Paystack account capabilities, tax handling and KYC obligations, and whether EU VAT/DAC7 reporting is in scope for v1.
3. **Instant Book vs request-to-book.** I've modelled both (`properties.booking_mode`), defaulting to instant. Request-to-book adds a 24h host-response state machine and pre-authorisation handling.
4. **Commission structure.** Split fee (host % + guest %) or host-only? Affects the quote breakdown, ledger and tax treatment.
5. **Hotel supply.** Will you onboard multi-room hotels in v1? The unit/instance model supports it, but channel-manager integration (Booking.com/Expedia connectivity) is a significant separate workstream.
6. **Identity verification provider.** Smile Identity or Dojah (both strong on Nigerian NIN/BVN) vs Persona/Veriff. Required for trust features in Phase 4.
7. **Trademark clearance for "Perch"** in travel/accommodation classes, plus domain availability. I can propose alternates (`Lodgely`, `Nestora`, `Soray`) if clearance fails.
8. **Data residency.** EU-only Supabase region, or multi-region? GDPR is manageable in a single EU region; adding US residency requirements later is expensive.

---

*Continue to [docs/DATA-MODEL.md](docs/DATA-MODEL.md) for the schema.*
