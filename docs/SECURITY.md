# Perch — Security Model

Authentication, authorization, RBAC, Row Level Security, privacy and compliance.

---

## 1. Principles

1. **The database is the authorization boundary.** RLS is the enforcement layer. Middleware and UI guards are UX, not security. If an RLS policy is removed, the application must become *unusable*, not *insecure*.
2. **Deny by default.** `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` on every table, with no permissive catch-all. A new table with no policy is unreadable — that is the intended failure mode.
3. **The service role key is a last resort**, never in a browser bundle, used only in Supabase Edge Functions and a short explicit allowlist of Node-runtime route handlers. Every service-role write is audited.
4. **Roles are not user-editable data.** `user_roles` is separate from `profiles`, and no policy anywhere grants a user `INSERT`/`UPDATE` on their own roles.
5. **Least data exposure.** Public reads go through projection views, never base tables. Exact addresses, guest contact details and host financials are gated by booking state.
6. **Everything privileged is audited**, and the audit log cannot be modified by anyone.

---

## 2. Authentication

### Methods
| Method | Notes |
|---|---|
| Email + password | Min 12 chars, zxcvbn strength ≥ 3, checked against HaveIBeenPwned k-anonymity range API |
| Magic link | Default for returning guests; 15-min expiry, single use |
| OAuth — Google, Apple | Apple required for iOS app parity later |
| TOTP MFA | Optional for guests/hosts; **mandatory for all admin roles and for hosts with payouts enabled** |

### Session handling
- Supabase Auth issues a short-lived (1h) access JWT and a rotating refresh token.
- Tokens live in **`httpOnly`, `Secure`, `SameSite=Lax` cookies** set by `@supabase/ssr`. No token is ever placed in `localStorage` — that is the difference between a contained XSS and a full account takeover.
- `middleware.ts` refreshes the session on every request and writes the rotated cookie.
- Refresh-token reuse detection revokes the whole session family.
- Sessions are listed in `user_sessions_meta` with device/IP, and individually revocable from `/account/security`.
- Step-up re-authentication (password or MFA re-entry) is required for: changing email, changing password, disabling MFA, adding a payout account, requesting data export, deleting the account, and every admin write.

### Custom claims
A Supabase **custom access token hook** injects into the JWT:

```json
{ "app_roles": ["guest","host"], "account_status": "active", "mfa": true }
```

This lets RLS read roles from the token instead of subquerying `user_roles` on every row — the single most important RLS performance decision in the system. Because JWTs live up to an hour, role *revocation* additionally requires a `user_roles` check on sensitive write paths; this is explicit in the policies below where it matters.

### Account lifecycle
Signup → email verification → profile completion → (optional) identity verification → (optional) host application. Email verification gates booking; identity verification gates hosting and may gate instant-book for certain properties.

### Abuse controls
Rate limits (Upstash sliding window, enforced at the edge) on: sign-in (5/15min/IP + 10/hour/account), signup (3/hour/IP), password reset (3/hour/account), magic link (5/hour), quote creation (30/min/user), messaging (20/min/user), search (120/min/IP). Progressive delays and Turnstile challenge after repeated failures. Generic responses on auth failure — never reveal whether an email exists.

---

## 3. RBAC

### Role matrix

| Capability | guest | host | admin_support | admin_moderator | admin_finance | admin_super |
|---|:--:|:--:|:--:|:--:|:--:|:--:|
| Search & view published listings | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Create booking / pay | ✅ | ✅ | — | — | — | — |
| View own bookings | ✅ | ✅ | — | — | — | — |
| Create/edit own properties | — | ✅ | — | — | — | — |
| Submit listing for review | — | ✅ | — | — | — | — |
| Approve/reject listing | — | — | — | ✅ | — | ✅ |
| Manage own calendar & pricing | — | ✅ | — | — | — | — |
| View own earnings/payouts | — | ✅ | — | — | — | — |
| View any user profile (full) | — | — | ✅ | ✅ | ✅ | ✅ |
| Suspend / reinstate user | — | — | — | ✅ | — | ✅ |
| Moderate reviews & messages | — | — | — | ✅ | — | ✅ |
| Review identity verifications | — | — | — | ✅ | — | ✅ |
| View any booking | — | — | ✅ | ✅ | ✅ | ✅ |
| Cancel/modify any booking | — | — | ✅ | — | — | ✅ |
| Issue refund ≤ threshold | — | — | ✅ | — | ✅ | ✅ |
| Issue refund > threshold | — | — | — | — | ✅* | ✅* |
| Release / hold payout | — | — | — | — | ✅ | ✅ |
| View ledger | — | — | — | — | ✅ | ✅ |
| Resolve disputes | — | — | ✅ | — | ✅ | ✅ |
| Edit taxonomy / markets / fees | — | — | — | — | — | ✅ |
| Grant / revoke roles | — | — | — | — | — | ✅ |
| Feature flags | — | — | — | — | — | ✅ |
| Read audit log | — | — | — | ✅ | ✅ | ✅ |
| Impersonate (read-only) | — | — | ✅ | ✅ | — | ✅ |

`*` Above the configured threshold, a second distinct `admin_finance`/`admin_super` must approve (four-eyes), recorded as two `audit_log` entries against one `approval_request`.

**Co-host permissions** are a separate, finer-grained layer inside the host role, stored as a text array on `property_members`: `manage_calendar`, `manage_pricing`, `respond_messages`, `manage_listings`, `view_financials`. A co-host is never able to change payout destinations — that stays with the owning host.

### Three enforcement points
1. **Middleware** — coarse redirect (unauthenticated → sign-in; non-host → `/host/onboarding`; non-admin → 404 on `/admin/*`). UX only.
2. **Server module guards** — `requireRole()`, `requirePropertyPermission()` called at the top of every server action. Returns typed `AppError`, never throws raw.
3. **RLS** — the actual boundary. Even a bug in (1) and (2) cannot produce a cross-tenant read or write.

---

## 4. Row Level Security

### Helper functions

All are `SECURITY DEFINER`, `STABLE`, with a pinned `search_path` — the standard mitigation against search-path hijacking in definer functions. They are owned by a dedicated role with no table-write grants beyond what they need.

```sql
create schema if not exists app;

-- Roles from the JWT: no table hit, no recursion risk.
create or replace function app.roles() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(
    array(select jsonb_array_elements_text(auth.jwt() -> 'app_roles')),
    '{}'::text[]
  );
$$;

create or replace function app.has_role(r text) returns boolean
language sql stable security definer set search_path = '' as $$
  select r = any(app.roles());
$$;

create or replace function app.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from unnest(app.roles()) x
                 where x in ('admin_support','admin_moderator','admin_finance','admin_super'));
$$;

create or replace function app.is_active() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'account_status', '') = 'active';
$$;

-- Owns or co-hosts the property. Table-backed because co-host grants change often.
create or replace function app.can_manage_property(p uuid, perm text default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.properties pr
                 where pr.id = p and pr.host_id = auth.uid())
      or exists (select 1 from public.property_members pm
                 where pm.property_id = p and pm.user_id = auth.uid()
                   and pm.accepted_at is not null
                   and (perm is null or perm = any(pm.permissions)));
$$;

create or replace function app.is_booking_party(b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.bookings bk
                 where bk.id = b and (bk.guest_id = auth.uid() or bk.host_id = auth.uid()));
$$;

create or replace function app.in_thread(t uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.thread_participants tp
                 where tp.thread_id = t and tp.user_id = auth.uid());
$$;

-- Has this user ever had a confirmed stay at this property? Gates exact-address access.
create or replace function app.has_active_stay(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.bookings bk
                 where bk.property_id = p and bk.guest_id = auth.uid()
                   and bk.status in ('confirmed','in_stay','completed'));
$$;
```

**Why `app.in_thread` and `app.can_manage_property` are SECURITY DEFINER:** without it, the subquery inside the policy would itself be RLS-filtered, producing infinite recursion (`42P17`). This is the single most common way RLS implementations break, and the definer-function pattern is the fix.

### Baseline applied to every table

```sql
alter table <t> enable row level security;
alter table <t> force row level security;
revoke all on <t> from anon, authenticated;
grant select            on <t> to authenticated;   -- per-table, only as needed
grant insert,update     on <t> to authenticated;   -- per-table, only as needed
```

### Representative policies

**`profiles` — your own row only; public data comes from a view.**
```sql
create policy profiles_select_self on profiles for select to authenticated
  using (id = auth.uid() or app.is_admin());

create policy profiles_update_self on profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- No INSERT policy: rows are created exclusively by the on_auth_user_created trigger.
-- No DELETE policy: deletion is a workflow (anonymisation), not a row delete.

create view public_profiles with (security_invoker = off) as
  select id, display_name, avatar_path, bio, is_superhost, member_since, country_code
  from profiles where account_status = 'active' and deleted_at is null;
grant select on public_profiles to anon, authenticated;
```

**`user_roles` — read your own, write never.**
```sql
create policy roles_select on user_roles for select to authenticated
  using (user_id = auth.uid() or app.is_admin());
-- No INSERT/UPDATE/DELETE policy at all. Role changes go through a
-- SECURITY DEFINER RPC that asserts app.has_role('admin_super') and writes audit_log.
```

**`properties` — public sees published; hosts see their own; admins see all.**
```sql
create policy properties_select_public on properties for select to anon, authenticated
  using (status = 'published' and deleted_at is null);

create policy properties_select_own on properties for select to authenticated
  using (app.can_manage_property(id));

create policy properties_select_admin on properties for select to authenticated
  using (app.is_admin());

create policy properties_insert_host on properties for insert to authenticated
  with check (host_id = auth.uid() and app.has_role('host') and app.is_active());

-- Hosts may edit only in editable states, and may NOT self-transition into approved/published.
create policy properties_update_host on properties for update to authenticated
  using (app.can_manage_property(id, 'manage_listings')
         and status in ('draft','changes_requested','approved','published','unpublished'))
  with check (app.can_manage_property(id, 'manage_listings')
         and status in ('draft','pending_review','unpublished','published'));

create policy properties_update_admin on properties for update to authenticated
  using (app.has_role('admin_moderator') or app.has_role('admin_super'));
```

A `BEFORE UPDATE` trigger (`enforce_property_status_transition`) validates the state machine itself — RLS controls *who*, the trigger controls *which transition*. A host moving `draft → published` directly is rejected by the trigger even though both states appear in the policy.

**Exact location is gated.** `properties.location` (precise) is excluded from the `anon` grant; the public search and listing surfaces read `approx_location`. A `SECURITY DEFINER` RPC `get_exact_location(property_id)` returns the precise point only when `app.has_active_stay()` or `app.can_manage_property()` is true, and only within T-48h of check-in. Combined with EXIF-stripping on upload, this prevents de-anonymising a host's home from a listing page.

**`bookings` — parties and admins only.**
```sql
create policy bookings_select_party on bookings for select to authenticated
  using (guest_id = auth.uid() or host_id = auth.uid()
         or app.can_manage_property(property_id) or app.is_admin());

-- Guests create only holds, only for themselves, only on published properties.
create policy bookings_insert_guest on bookings for insert to authenticated
  with check (guest_id = auth.uid() and status = 'hold' and app.is_active()
              and exists (select 1 from properties p
                          where p.id = property_id and p.status = 'published'));

-- Guests may only cancel; they can never confirm, reprice, or alter money columns.
create policy bookings_update_guest on bookings for update to authenticated
  using (guest_id = auth.uid() and status in ('hold','pending_host','confirmed'))
  with check (guest_id = auth.uid() and status in ('cancelled_guest','hold'));

create policy bookings_update_host on bookings for update to authenticated
  using (app.can_manage_property(property_id) and status in ('pending_host','confirmed'))
  with check (status in ('confirmed','declined','cancelled_host','no_show'));
```

Financial columns (`total_minor`, `host_payout_minor`, `platform_revenue_minor`, `price_breakdown`, `status → confirmed`) are additionally protected by a `BEFORE UPDATE` trigger that rejects any change to them unless `current_setting('app.privileged', true) = 'on'` — a flag only the service-role booking-confirm path sets. RLS alone cannot do column-level write control, so this trigger is required, not optional.

**Money tables are read-only to their owners and writable only by the service role.**
```sql
create policy payments_select on payments for select to authenticated
  using (app.is_booking_party(booking_id) or app.has_role('admin_finance') or app.has_role('admin_super'));
-- No INSERT/UPDATE/DELETE policies: all writes come from edge functions using the service role.

create policy payouts_select_host on payouts for select to authenticated
  using (host_id = auth.uid() or app.has_role('admin_finance') or app.has_role('admin_super'));

create policy ledger_select_admin on ledger_entries for select to authenticated
  using (app.has_role('admin_finance') or app.has_role('admin_super'));
```

This is deliberate: **no user-facing code path can write a monetary row.** A compromised host session cannot invent a payout.

**Messaging — participation-based.**
```sql
create policy threads_select on threads for select to authenticated
  using (app.in_thread(id) or app.has_role('admin_moderator') or app.has_role('admin_super'));

create policy messages_select on messages for select to authenticated
  using (app.in_thread(thread_id) or app.has_role('admin_moderator') or app.has_role('admin_super'));

create policy messages_insert on messages for insert to authenticated
  using (true)
  with check (sender_id = auth.uid() and app.in_thread(thread_id) and app.is_active()
              and exists (select 1 from threads t where t.id = thread_id and not t.is_locked));
```
`body_redacted` is what the UI renders pre-booking; the raw `body` column is revoked from `authenticated` entirely and exposed only through a moderator RPC.

**Reviews — published are public; drafts are private until the double-blind window resolves.**
```sql
create policy reviews_select_published on reviews for select to anon, authenticated
  using (status = 'published');

create policy reviews_select_own on reviews for select to authenticated
  using (author_id = auth.uid() or subject_id = auth.uid() and status = 'published'
         or app.is_admin());

create policy reviews_insert on reviews for insert to authenticated
  with check (author_id = auth.uid()
    and exists (select 1 from bookings b where b.id = booking_id
                and b.status = 'completed'
                and ((review_type = 'guest_to_host' and b.guest_id = auth.uid())
                  or (review_type = 'host_to_guest' and b.host_id  = auth.uid()))
                and now() <= b.check_out + interval '14 days'));
```
Publication is performed by `perch-close-review-window`, never by the author.

**`audit_log` — append-only.**
```sql
create policy audit_select on audit_log for select to authenticated using (app.is_admin());
-- No INSERT policy for authenticated (writes come from SECURITY DEFINER functions).
-- No UPDATE policy. No DELETE policy. For anyone. Including admin_super.
```

### Storage policies

| Bucket | Public | Policy |
|---|---|---|
| `property-photos` | ✅ (derivatives) | Insert/update/delete only by `app.can_manage_property()` on the path's property segment; originals private, derivatives CDN-public |
| `avatars` | ✅ | Owner-only write, keyed by `auth.uid()` as the first path segment |
| `message-attachments` | ❌ | Read via signed URL only, gated by `app.in_thread()` |
| `verification-docs` | ❌ | Write-only from the verification edge function; read only by `admin_moderator`; 90-day lifecycle delete |
| `payout-statements` | ❌ | Signed URL to the owning host only |

```sql
create policy avatars_write on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
```

Upload enforcement: signed upload URLs issued by a route handler that validates declared MIME and size *before* issuing; the post-upload edge function re-validates by magic bytes, strips EXIF (including GPS), rejects anything that is not a real JPEG/PNG/WebP/AVIF, and generates derivatives. The original is never served directly.

### Testing RLS

Every policy has a pgTAP test asserting **both** directions:

```sql
-- deny
set local role authenticated;
set local request.jwt.claims = '{"sub":"<user-b>","app_roles":["guest"]}';
select is_empty($$ select 1 from bookings where guest_id = '<user-a>' $$,
                'guest B cannot read guest A bookings');
-- allow
set local request.jwt.claims = '{"sub":"<user-a>","app_roles":["guest"]}';
select isnt_empty($$ select 1 from bookings where guest_id = '<user-a>' $$,
                  'guest A can read own bookings');
```

CI fails the build on any table that has RLS disabled or zero policies. This check runs on every PR.

---

## 5. Application security

| Threat | Control |
|---|---|
| XSS | React escaping by default; no `dangerouslySetInnerHTML` outside a sanitised-markdown component using `rehype-sanitize` with an allowlist; strict CSP with nonces, `script-src 'self' 'nonce-…'`, no `unsafe-inline`/`unsafe-eval` |
| CSRF | SameSite=Lax cookies; Server Actions carry framework-level origin binding; explicit `Origin` check on all `/api/*` mutations |
| SQL injection | No string-built SQL; parameterised Supabase client calls and RPCs only; dynamic SQL in functions uses `format(%I/%L)` |
| SSRF | iCal import, image fetch and webhook callbacks go through an allowlist + private-IP-range blocklist resolver, with redirect-following disabled |
| IDOR | RLS makes enumeration inert; public URLs use slugs and refs, not UUIDs; 404-not-403 on unauthorised reads of guessable identifiers |
| Mass assignment | Zod `.strict()` on every input schema; server constructs the DB payload field-by-field — the client object is never spread into an update |
| Clickjacking | `frame-ancestors 'none'`, `X-Frame-Options: DENY` |
| Dependency risk | Dependabot, `pnpm audit` in CI, lockfile integrity, Semgrep SAST |
| Secrets | Vercel/Supabase secret stores; `gitleaks` pre-commit + CI; quarterly rotation; service role key rotatable without downtime |
| Enumeration | Generic auth responses; rate limits; no "email already registered" on signup (send a "you already have an account" email instead) |

**Security headers** (set in `next.config.ts`): `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`, `Content-Security-Policy` (nonce-based, `connect-src` limited to Supabase + Stripe + Sentry + tile host), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` denying camera/microphone/payment except where Stripe requires it, `Cross-Origin-Opener-Policy: same-origin`.

**Payments:** Perch is **SAQ-A**. Card data is collected exclusively by Stripe Elements / Payment Element in a Stripe-hosted iframe. No PAN, CVV or expiry ever touches Perch servers, logs or database — only Stripe tokens and the last 4 digits plus brand for display. 3DS/SCA is delegated to Stripe with automatic mandate handling for EEA/UK. Webhook signatures are verified with the endpoint secret before any parsing; unsigned or replayed events are rejected and logged.

---

## 6. Privacy and compliance

### Data classification

| Class | Examples | Handling |
|---|---|---|
| Public | Listing title, photos, approximate location, published reviews, host display name | CDN-cacheable |
| Internal | Search events, aggregate metrics | Pseudonymised after 90 days |
| Personal | Email, phone, DOB, exact address, IP, messages | RLS-gated, encrypted at rest, redacted from logs |
| Sensitive | ID documents, payout/bank details, dispute evidence | Not stored by Perch where avoidable (ID docs at provider, bank details at Stripe); references only |

### GDPR / UK GDPR

| Right | Implementation |
|---|---|
| Access & portability | `/account/privacy` → self-service export; an edge function assembles a JSON + CSV archive of all rows keyed to the user and delivers a 24h signed link. SLA 30 days, typically minutes. |
| Rectification | Profile editing; rectification requests on immutable records (bookings, reviews) go to support and are appended, not overwritten. |
| Erasure | Request → 14-day grace (cancellable) → anonymisation job: PII columns nulled/hashed, `profiles.display_name` → "Former member", avatars deleted, messages tombstoned. Bookings, payments and ledger rows are **retained** under the legal-obligation and legitimate-interest bases, with the subject replaced by an opaque ID. The retention basis is stated in the privacy policy, and the user is told exactly what is kept and why. |
| Restriction & objection | `account_status = 'suspended'` + processing flags; marketing objection honoured immediately. |
| Consent | `consent_records` stores each grant/withdrawal with policy version, timestamp and IP. Cookie banner is **reject-all-equal-prominence**; analytics and marketing scripts do not load before consent. Transactional email needs no consent; marketing is opt-in only. |
| Breach notification | Documented runbook: detect → contain → assess → notify supervisory authority within 72h → notify data subjects where high risk. |

**Lawful bases:** contract (booking, payment, messaging), legal obligation (tax, AML, guest registration), legitimate interest (fraud prevention, security, service improvement — with a documented balancing test), consent (marketing, non-essential cookies, precise geolocation).

**Data processing agreements** required with: Supabase, Vercel, Stripe, Resend, Sentry, PostHog, MapTiler, the ID-verification provider, and the translation provider. A public sub-processor list is maintained. EU data stays in an EU Supabase region; transfers to US processors rely on SCCs plus the EU-US Data Privacy Framework where the processor is certified.

**DAC7** (EU platform seller reporting) and equivalent regimes require collecting host tax identifiers and reporting annual gross consideration per seller. The schema supports this (`payout_accounts`, `payouts`, `properties.country_code`); activating it is a market-launch checklist item, not an afterthought.

**Minors:** 18+ required to create an account; DOB collected at signup for age gating and never displayed. Children and infants on a booking are counted, not identified, except where a country legally requires guest registration — in which case `booking_guests` collects the legal minimum and purges it on the retention schedule.

### Trust and safety

- Host ID verification before first publication; guest ID verification optional but required for properties with `instant_book_requires_verified_id`.
- Contact-detail redaction in pre-booking messages, with the unredacted copy available only to moderators — this prevents off-platform payment circumvention, which is simultaneously the main fraud vector and the main guest-harm vector.
- Automated image moderation on upload; flagged images held in `moderation_status = 'pending'` and never served.
- Risk scoring at booking: new account + high value + short lead time + mismatched card country raises a review flag and can force manual approval or payout hold.
- Reporting flows on listings, reviews, messages and profiles, feeding the moderation queue with SLA tracking.
- Payout holds on first booking for a new host, and on any booking with an open dispute.

### Incident response

Severity ladder (SEV1 data breach / payment outage / booking engine down → SEV4 cosmetic), on-call rotation, declared incident channel, 24h internal postmortem, blameless write-up within 5 working days. Security contact published at `/.well-known/security.txt`; a coordinated-disclosure policy with a 90-day window and a safe-harbour statement for good-faith researchers.

---

## 7. What is explicitly *not* relied upon for security

- Client-side route guards
- Hidden UI elements
- Obscure URLs or unguessable UUIDs alone
- `middleware.ts` role checks
- The correctness of any single server action

Each of these improves UX or defence in depth. None of them is the boundary. The boundary is RLS plus the column-level triggers described in §4.
