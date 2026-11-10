# Perch — Data Model

PostgreSQL 15+ on Supabase. Extensions: `pgcrypto`, `postgis`, `pg_trgm`, `btree_gist`, `unaccent`, `pg_cron`.

**Global conventions**

- Primary keys: `UUID DEFAULT gen_random_uuid()`.
- Every table: `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()` (maintained by a shared `set_updated_at()` trigger).
- Money: **always** `amount_minor BIGINT` + `currency CHAR(3)`. Never `NUMERIC`, never floats.
- Stay dates: `DATE` (a night is a local calendar fact). Events: `timestamptz`.
- Soft deletion only where legally/operationally required (`deleted_at timestamptz`); bookings and ledger rows are never deleted.
- Every table has RLS **enabled and forced**; default posture is deny.
- Enums are native PG enums where the set is closed and code-coupled; lookup tables where admins must manage the set.

---

## 1. Enums

```sql
create type user_role            as enum ('guest','host','admin_support','admin_moderator','admin_finance','admin_super');
create type account_status       as enum ('active','suspended','pending_deletion','deleted');
create type verification_status  as enum ('unverified','pending','verified','rejected','expired');
create type property_status      as enum ('draft','pending_review','changes_requested','approved','published','unpublished','suspended','archived');
create type booking_mode         as enum ('instant','request');
create type booking_status       as enum ('hold','pending_host','pending_payment','confirmed','in_stay','completed','cancelled_guest','cancelled_host','cancelled_admin','expired','declined','no_show');
create type payment_status       as enum ('requires_payment','requires_action','processing','succeeded','partially_refunded','refunded','failed','disputed');
create type payout_status        as enum ('scheduled','on_hold','processing','paid','failed','reversed');
create type review_type          as enum ('guest_to_host','host_to_guest');
create type review_status        as enum ('pending','published','hidden','removed');
create type thread_context       as enum ('inquiry','booking','support','dispute');
create type notification_channel as enum ('in_app','email','push','sms');
create type ledger_direction     as enum ('debit','credit');
create type moderation_decision  as enum ('approved','changes_requested','rejected');
create type dispute_status       as enum ('open','under_review','resolved_guest','resolved_host','split','escalated','closed');
create type cancellation_tier    as enum ('flexible','moderate','firm','strict','non_refundable','custom');
```

---

## 2. Identity and access

### `profiles`
One row per `auth.users` row, created by an `on_auth_user_created` trigger. Holds **no** role column — roles are separate and non-self-editable.

```sql
create table profiles (
  id                  uuid primary key references auth.users(id) on delete cascade,
  display_name        text not null,
  given_name          text,
  family_name         text,
  avatar_path         text,                     -- Storage object path, not URL
  bio                 text,
  date_of_birth       date,                     -- for 18+ gating; never exposed publicly
  phone_e164          text,
  phone_verified_at   timestamptz,
  email_verified_at   timestamptz,
  preferred_locale    text not null default 'en',
  preferred_currency  char(3) not null default 'EUR',
  timezone            text not null default 'UTC',
  country_code        char(2) references countries(code),
  identity_status     verification_status not null default 'unverified',
  account_status      account_status not null default 'active',
  is_superhost        boolean not null default false,
  response_rate_pct   smallint,                 -- host metric, rollup-maintained
  response_time_mins  integer,
  member_since        date not null default current_date,
  marketing_opt_in    boolean not null default false,
  deleted_at          timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
```

A **public projection view** `public_profiles` exposes only `id, display_name, avatar_path, bio, is_superhost, member_since, country_code` — this is what listing pages and reviews join to. Raw `profiles` is never readable by other users.

### `user_roles`
Many-to-many. A user may be guest *and* host simultaneously; admin roles are additive.

```sql
create table user_roles (
  user_id    uuid not null references profiles(id) on delete cascade,
  role       user_role not null,
  granted_by uuid references profiles(id),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (user_id, role)
);
```

Roles are mirrored into the JWT by a Supabase **custom access token hook**, so RLS reads them from the token (`auth.jwt() -> 'app_roles'`) without a subquery per row. Token lifetime is 1 hour; revocation also writes to `user_roles` so a session-level check can catch the gap for sensitive operations.

### `property_members` — co-hosts
```sql
create table property_members (
  property_id uuid not null references properties(id) on delete cascade,
  user_id     uuid not null references profiles(id) on delete cascade,
  permissions text[] not null default '{}',   -- manage_calendar, manage_pricing, respond_messages, manage_listings, view_financials
  invited_by  uuid references profiles(id),
  accepted_at timestamptz,
  primary key (property_id, user_id)
);
```

### Supporting
```sql
create table user_sessions_meta (id uuid pk, user_id uuid, ip inet, user_agent text, last_seen_at timestamptz, revoked_at timestamptz);
create table identity_verifications (id uuid pk, user_id uuid, provider text, provider_ref text, status verification_status, document_country char(2), reviewed_by uuid, reviewed_at timestamptz, failure_reason text);
create table consent_records (id uuid pk, user_id uuid, consent_type text, granted boolean, policy_version text, ip inet, created_at timestamptz);
create table audit_log (id bigserial pk, actor_id uuid, actor_role user_role, action text, entity_type text, entity_id uuid, before jsonb, after jsonb, ip inet, trace_id text, created_at timestamptz);
```

`audit_log` is append-only: no `UPDATE`/`DELETE` policy exists for any role, including `admin_super`.

---

## 3. Geography and taxonomy

```sql
create table countries (
  code char(2) primary key,                 -- ISO 3166-1 alpha-2
  name_key text not null,                   -- i18n key
  default_currency char(3) not null,
  default_locale text not null,
  guests_enabled boolean not null default false,
  hosts_enabled  boolean not null default false,
  supported_payment_methods text[] not null default '{card}',
  requires_registration_number boolean not null default false,
  registration_number_label_key text,
  host_tax_id_required boolean not null default false,
  address_format text not null,             -- template, e.g. '{line1}\n{postal} {city}\n{country}'
  phone_prefix text
);

create table currencies (
  code char(3) primary key,
  symbol text not null,
  minor_unit smallint not null,             -- 0 for JPY, 2 for EUR, 3 for KWD
  display_name_key text not null,
  is_active boolean not null default true
);

create table fx_rates (
  id bigserial primary key,
  base char(3) not null,
  quote char(3) not null,
  rate numeric(20,10) not null,
  spread_bps smallint not null default 0,
  source text not null,
  effective_at timestamptz not null,
  unique (base, quote, effective_at)
);

create table regions (
  id uuid primary key,
  country_code char(2) references countries(code),
  parent_id uuid references regions(id),
  level smallint not null,                  -- 1 region, 2 city, 3 neighbourhood
  name_key text,
  slug text not null,
  centroid geography(point,4326),
  bbox geography(polygon,4326),
  unique (country_code, slug)
);

create table property_types (
  id uuid primary key, key text unique not null,     -- apartment, villa, hotel_room, dorm_bed…
  category text not null,                            -- entire_place, private_room, shared_room, hotel
  name_key text not null, icon text, sort_order int, is_active boolean default true
);

create table amenities (
  id uuid primary key, key text unique not null,
  group_key text not null,                           -- bathroom, kitchen, outdoor, safety, accessibility
  name_key text not null, icon text,
  is_filterable boolean default true, is_highlight boolean default false,
  sort_order int, is_active boolean default true
);

create table cancellation_policies (
  id uuid primary key, tier cancellation_tier not null, name_key text not null,
  rules jsonb not null,  -- [{cutoff_hours_before:168, refund_pct:100},{cutoff_hours_before:48, refund_pct:50},{cutoff_hours_before:0, refund_pct:0}]
  is_system boolean default true
);
```

---

## 4. Supply: properties, units, instances

This three-level model is the core abstraction that lets one engine serve whole-home rentals and hotels.

```sql
create table properties (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references profiles(id),
  property_type_id uuid not null references property_types(id),
  slug text unique,                          -- generated on first publish
  status property_status not null default 'draft',
  booking_mode booking_mode not null default 'instant',

  -- location
  country_code char(2) not null references countries(code),
  region_id uuid references regions(id),
  address_line1 text, address_line2 text, city text, state text, postal_code text,
  location geography(point,4326) not null,          -- exact; private
  approx_location geography(point,4326) not null,   -- jittered ~300m; public pre-booking
  timezone text not null,
  registration_number text,                          -- where legally required

  -- commercial
  currency char(3) not null references currencies(code),
  cancellation_policy_id uuid not null references cancellation_policies(id),
  commission_rate_bps smallint,                      -- null → platform default
  check_in_from time, check_in_until time, check_out_by time,
  min_nights smallint not null default 1,
  max_nights smallint not null default 365,
  advance_notice_hours smallint not null default 0,
  booking_window_days smallint not null default 365,
  instant_book_requires_verified_id boolean not null default false,

  -- content
  default_locale text not null default 'en',
  house_rules jsonb not null default '{}',           -- {pets:false, smoking:false, parties:false, quiet_hours:{...}}
  quiet_hours tstzrange,

  -- moderation
  submitted_at timestamptz, reviewed_at timestamptz,
  reviewed_by uuid references profiles(id),
  published_at timestamptz, unpublished_at timestamptz,

  -- denormalised rollups (trigger/job maintained)
  rating_avg numeric(3,2), rating_count integer not null default 0,
  min_nightly_minor bigint, max_occupancy smallint, instance_count smallint,

  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table property_translations (
  property_id uuid references properties(id) on delete cascade,
  locale text not null,
  title text not null,
  summary text,
  description text,
  neighbourhood_description text,
  getting_around text,
  is_machine_translated boolean not null default false,
  primary key (property_id, locale)
);

create table property_amenities (
  property_id uuid references properties(id) on delete cascade,
  amenity_id uuid references amenities(id),
  note text,
  primary key (property_id, amenity_id)
);

create table property_photos (
  id uuid primary key,
  property_id uuid not null references properties(id) on delete cascade,
  unit_id uuid references units(id) on delete set null,
  storage_path text not null,
  width int, height int, blurhash text,
  alt_text jsonb not null default '{}',      -- {en:"…", es:"…"} — accessibility, per locale
  sort_order int not null default 0,
  is_cover boolean not null default false,
  moderation_status text not null default 'pending',
  created_at timestamptz not null default now()
);

create table units (
  id uuid primary key,
  property_id uuid not null references properties(id) on delete cascade,
  name_key text,                               -- 'Deluxe Double' / 'Entire place' / '6-bed mixed dorm'
  unit_type text not null,                     -- entire_place, private_room, shared_bed
  max_adults smallint not null,
  max_children smallint not null default 0,
  max_infants smallint not null default 0,
  max_occupancy smallint not null,
  bedrooms smallint not null default 0,
  beds smallint not null default 1,
  bathrooms numeric(3,1) not null default 1,
  size_sqm numeric(6,1),
  bed_configuration jsonb not null default '[]',   -- [{room:"Bedroom 1", beds:[{type:"king",count:1}]}]
  base_nightly_minor bigint not null,
  weekend_nightly_minor bigint,
  extra_guest_fee_minor bigint, extra_guest_after smallint,
  cleaning_fee_minor bigint not null default 0,
  security_deposit_minor bigint not null default 0,
  is_active boolean not null default true,
  sort_order int not null default 0
);

-- Individually bookable physical instances of a unit.
create table unit_instances (
  id uuid primary key,
  unit_id uuid not null references units(id) on delete cascade,
  label text,                                  -- 'Room 204', 'Bed A'
  is_active boolean not null default true
);
```

### Calendar and pricing

```sql
create table unit_calendar (
  unit_id uuid not null references units(id) on delete cascade,
  date date not null,
  is_available boolean not null default true,
  nightly_minor bigint,              -- null → fall back to base/weekend rate
  min_nights smallint,
  closed_to_arrival boolean not null default false,
  closed_to_departure boolean not null default false,
  instances_available smallint,      -- null → all active instances
  note text,
  primary key (unit_id, date)
);

create table unit_blocks (            -- host/owner blocks and external-calendar blocks
  id uuid primary key,
  unit_id uuid not null references units(id) on delete cascade,
  instance_id uuid references unit_instances(id),
  stay_range daterange not null,
  reason text not null,              -- host_block, maintenance, ical_import, admin
  external_uid text,
  source_feed_id uuid references ical_feeds(id),
  created_at timestamptz not null default now()
);

create table rate_plans (             -- seasonal / LOS / early-bird rules
  id uuid primary key,
  unit_id uuid not null references units(id) on delete cascade,
  name text not null,
  priority smallint not null default 0,
  active_range daterange,
  dow_mask smallint[] ,               -- [1..7]
  adjustment_type text not null,      -- percent | fixed | absolute
  adjustment_value integer not null,
  min_nights smallint, max_nights smallint,
  min_days_before smallint, max_days_before smallint,
  is_active boolean not null default true
);

create table ical_feeds (
  id uuid primary key, unit_id uuid references units(id) on delete cascade,
  direction text not null,            -- import | export
  url text, export_token text,
  last_synced_at timestamptz, last_error text, is_active boolean default true
);
```

---

## 5. Search

A denormalised, query-optimised projection. Maintained by triggers on `properties`, `units`, `property_amenities`, `property_translations` and by `perch-refresh-search` for rollups.

```sql
create table listing_search_doc (
  property_id uuid primary key references properties(id) on delete cascade,
  is_searchable boolean not null,                 -- status='published' and host active
  country_code char(2) not null,
  region_ids uuid[] not null default '{}',
  city text, slug text not null,
  property_type_key text not null,
  category text not null,
  location geography(point,4326) not null,        -- approximate
  currency char(3) not null,
  min_nightly_minor bigint not null,
  min_nightly_eur bigint not null,                -- normalised for cross-currency price filtering
  max_occupancy smallint not null,
  bedrooms smallint, beds smallint, bathrooms numeric(3,1),
  amenity_keys text[] not null default '{}',
  instant_book boolean not null,
  rating_avg numeric(3,2), rating_count integer not null default 0,
  is_superhost boolean not null default false,
  cover_photo_path text, photo_count smallint,
  title_by_locale jsonb not null default '{}',
  search_tsv tsvector not null,
  quality_score numeric(6,3) not null default 0,  -- ranking input
  updated_at timestamptz not null default now()
);

create index on listing_search_doc using gist (location)          where is_searchable;
create index on listing_search_doc using gin  (search_tsv)        where is_searchable;
create index on listing_search_doc using gin  (amenity_keys)      where is_searchable;
create index on listing_search_doc (min_nightly_eur)              where is_searchable;
create index on listing_search_doc (country_code, property_type_key, min_nightly_eur) where is_searchable;
create index on listing_search_doc using gin (city gin_trgm_ops);
```

---

## 6. Booking engine

### `booking_quotes`
A priced, immutable snapshot. Checkout operates on a quote, never on live prices.

```sql
create table booking_quotes (
  id uuid primary key,
  property_id uuid not null references properties(id),
  unit_id uuid not null references units(id),
  guest_id uuid references profiles(id),           -- null for anonymous quotes
  check_in date not null, check_out date not null,
  adults smallint not null, children smallint not null default 0, infants smallint not null default 0,
  rooms smallint not null default 1,
  listing_currency char(3) not null,
  charge_currency char(3) not null,
  fx_rate_id bigint references fx_rates(id),
  nightly_breakdown jsonb not null,                -- [{date, minor, rate_plan_id}]
  subtotal_minor bigint not null,
  discounts_minor bigint not null default 0,
  cleaning_fee_minor bigint not null default 0,
  extra_guest_fee_minor bigint not null default 0,
  service_fee_minor bigint not null default 0,     -- guest-side platform fee
  taxes_minor bigint not null default 0,
  taxes_breakdown jsonb not null default '[]',
  total_minor bigint not null,
  host_payout_minor bigint not null,
  platform_revenue_minor bigint not null,
  cancellation_policy_snapshot jsonb not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
```

### `bookings`
```sql
create table bookings (
  id uuid primary key default gen_random_uuid(),
  booking_ref text unique not null,                -- 'PCH-4K9-2JX7'
  quote_id uuid references booking_quotes(id),
  property_id uuid not null references properties(id),
  unit_id uuid not null references units(id),
  instance_id uuid references unit_instances(id),  -- assigned at confirm
  guest_id uuid not null references profiles(id),
  host_id uuid not null references profiles(id),

  status booking_status not null default 'hold',
  stay_range daterange not null,                   -- '[check_in, check_out)'
  check_in date not null, check_out date not null,
  nights smallint generated always as (check_out - check_in) stored,
  adults smallint not null, children smallint not null default 0, infants smallint not null default 0,

  -- immutable financial snapshot copied from the quote
  listing_currency char(3) not null, charge_currency char(3) not null,
  fx_rate_id bigint references fx_rates(id),
  price_breakdown jsonb not null,
  total_minor bigint not null,
  host_payout_minor bigint not null,
  platform_revenue_minor bigint not null,
  cancellation_policy_snapshot jsonb not null,

  guest_message text,
  hold_expires_at timestamptz,
  host_respond_by timestamptz,                     -- request-to-book deadline
  confirmed_at timestamptz,
  cancelled_at timestamptz, cancelled_by uuid references profiles(id), cancellation_reason text,
  refund_minor bigint,
  idempotency_key text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint valid_stay check (check_out > check_in)
);
```

### The anti-double-booking constraint

```sql
create extension if not exists btree_gist;

alter table bookings add constraint bookings_no_overlap
  exclude using gist (
    instance_id with =,
    stay_range  with &&
  ) where (status in ('hold','pending_host','pending_payment','confirmed','in_stay'));

alter table unit_blocks add constraint blocks_no_overlap
  exclude using gist (instance_id with =, stay_range with &&)
  where (instance_id is not null);
```

This is the single authoritative guarantee. Application code cannot double-book even under race conditions; a violation surfaces as SQLSTATE `23P01`, which the boundary maps to `DATES_UNAVAILABLE`. **Expired holds are swept to `expired` every minute** by `perch-expire-holds` so they stop participating in the predicate; the confirm path additionally sweeps the specific unit before retrying once on conflict.

Instance assignment at confirm time uses `SELECT … FOR UPDATE SKIP LOCKED` over active instances to pick the first free one — this is what makes a 40-room hotel work.

### Supporting booking tables
```sql
create table booking_events   (id bigserial pk, booking_id uuid, from_status booking_status, to_status booking_status, actor_id uuid, actor_role user_role, reason text, metadata jsonb, created_at timestamptz);
create table booking_guests   (booking_id uuid, full_name text, age_band text, is_lead boolean);  -- where law requires guest registration
create table idempotency_keys (key text pk, user_id uuid, endpoint text, request_hash text, response jsonb, status_code int, created_at timestamptz, expires_at timestamptz);
```

---

## 7. Money: payments, ledger, payouts

### Double-entry ledger
Every monetary movement writes **balanced pairs**. This is the only source of truth for financial reporting; Stripe is the settlement rail, not the book of record.

```sql
create table ledger_accounts (
  id uuid primary key,
  owner_type text not null,          -- platform | host | guest | tax_authority | psp
  owner_id uuid,
  account_type text not null,        -- host_payable, platform_revenue, guest_receivable, tax_payable, psp_clearing, refunds
  currency char(3) not null,
  unique (owner_type, owner_id, account_type, currency)
);

create table ledger_entries (
  id bigserial primary key,
  transaction_id uuid not null,      -- groups the balanced set
  account_id uuid not null references ledger_accounts(id),
  direction ledger_direction not null,
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null,
  booking_id uuid references bookings(id),
  payment_id uuid references payments(id),
  payout_id uuid references payouts(id),
  description text not null,
  created_at timestamptz not null default now()
);
```

A deferred constraint trigger asserts each `transaction_id` sums debits = credits per currency. A nightly job reconciles ledger balances against Stripe balance transactions and alerts on drift.

### Payments and payouts
```sql
create table payments (
  id uuid primary key,
  booking_id uuid not null references bookings(id),
  provider text not null default 'stripe',
  provider_payment_intent_id text unique,
  provider_charge_id text,
  status payment_status not null,
  amount_minor bigint not null, currency char(3) not null,
  captured_at timestamptz, failure_code text, failure_message text,
  payment_method_type text, card_brand text, card_last4 char(4), card_country char(2),
  risk_score smallint, three_ds_status text,
  created_at timestamptz not null default now()
);

create table refunds (
  id uuid primary key, payment_id uuid references payments(id), booking_id uuid references bookings(id),
  provider_refund_id text unique, amount_minor bigint not null, currency char(3) not null,
  reason text not null, policy_applied jsonb, initiated_by uuid, status text not null, created_at timestamptz
);

create table payout_accounts (
  id uuid primary key, host_id uuid not null references profiles(id),
  provider text not null default 'stripe_connect', provider_account_id text unique,
  currency char(3) not null, country_code char(2) not null,
  charges_enabled boolean default false, payouts_enabled boolean default false,
  requirements_due jsonb, verification_status verification_status not null default 'pending',
  is_default boolean default false
);

create table payouts (
  id uuid primary key, host_id uuid not null references profiles(id),
  payout_account_id uuid references payout_accounts(id),
  status payout_status not null default 'scheduled',
  amount_minor bigint not null, currency char(3) not null,
  scheduled_for timestamptz not null, released_at timestamptz, paid_at timestamptz,
  provider_transfer_id text, hold_reason text, failure_message text,
  period_start date, period_end date
);

create table payout_items (payout_id uuid, booking_id uuid, amount_minor bigint, currency char(3), primary key (payout_id, booking_id));

create table disputes (
  id uuid primary key, booking_id uuid references bookings(id), opened_by uuid, against uuid,
  category text not null,              -- damage, misrepresentation, cleanliness, no_access, chargeback
  status dispute_status not null default 'open',
  claim_minor bigint, currency char(3), evidence jsonb not null default '[]',
  assigned_admin uuid, resolution text, resolved_minor bigint, resolved_at timestamptz,
  provider_dispute_id text
);

create table webhook_events (
  id text primary key,                 -- provider event id — the idempotency guard
  provider text not null, event_type text not null, payload jsonb not null,
  processed_at timestamptz, attempts smallint not null default 0, last_error text,
  created_at timestamptz not null default now()
);

create table taxes (
  id uuid primary key, country_code char(2), region_id uuid references regions(id),
  tax_type text not null,              -- vat, city_tax, tourist_tax, occupancy
  name_key text not null,
  calculation text not null,           -- percent_of_subtotal | per_person_per_night | flat_per_night
  value_bps integer, amount_minor bigint, currency char(3),
  applies_from date, applies_to date,
  max_nights smallint, exempt_age_under smallint,
  remitted_by text not null default 'platform'   -- platform | host
);
```

---

## 8. Reviews

Double-blind: neither side sees the other's review until both are submitted or the 14-day window closes.

```sql
create table reviews (
  id uuid primary key,
  booking_id uuid not null references bookings(id),
  property_id uuid references properties(id),
  author_id uuid not null references profiles(id),
  subject_id uuid not null references profiles(id),
  review_type review_type not null,
  status review_status not null default 'pending',
  rating_overall smallint not null check (rating_overall between 1 and 5),
  rating_cleanliness smallint, rating_accuracy smallint, rating_checkin smallint,
  rating_communication smallint, rating_location smallint, rating_value smallint,
  body text not null,
  private_note text,                    -- to the other party only, never public
  locale text not null default 'en',
  submitted_at timestamptz not null default now(),
  published_at timestamptz,
  flagged_count smallint not null default 0,
  moderation_note text,
  unique (booking_id, review_type)
);

create table review_responses (
  review_id uuid primary key references reviews(id) on delete cascade,
  author_id uuid not null references profiles(id),
  body text not null, created_at timestamptz not null default now()
);

create table content_flags (
  id uuid primary key, entity_type text not null, entity_id uuid not null,
  reporter_id uuid, reason text not null, detail text,
  status text not null default 'open', reviewed_by uuid, reviewed_at timestamptz, outcome text
);
```

Only a booking in `completed` status can be reviewed, enforced by trigger — this is what makes ratings trustworthy and is the key structural difference from an open review site.

---

## 9. Messaging

```sql
create table threads (
  id uuid primary key,
  context thread_context not null,
  booking_id uuid references bookings(id),
  property_id uuid references properties(id),
  subject text,
  last_message_at timestamptz,
  is_locked boolean not null default false,
  created_at timestamptz not null default now()
);

create table thread_participants (
  thread_id uuid references threads(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  role text not null,                  -- guest | host | cohost | admin
  last_read_at timestamptz,
  is_muted boolean not null default false,
  primary key (thread_id, user_id)
);

create table messages (
  id uuid primary key,
  thread_id uuid not null references threads(id) on delete cascade,
  sender_id uuid not null references profiles(id),
  body text not null,
  body_redacted text,                  -- contact details masked pre-booking
  attachments jsonb not null default '[]',
  is_system boolean not null default false,
  system_event text,
  flagged boolean not null default false,
  edited_at timestamptz, deleted_at timestamptz,
  created_at timestamptz not null default now()
);
create index on messages (thread_id, created_at desc);
```

Pre-confirmation messages are passed through a redaction function stripping emails, phone numbers and external URLs; the unredacted body is retained for trust-and-safety review but is readable only by `admin_moderator`+.

---

## 10. Notifications, wishlists, support

```sql
create table notification_preferences (
  user_id uuid references profiles(id) on delete cascade,
  event_key text not null,             -- booking_confirmed, new_message, payout_sent…
  channel notification_channel not null,
  enabled boolean not null default true,
  primary key (user_id, event_key, channel)
);

create table notifications (           -- in-app feed
  id uuid primary key, user_id uuid not null references profiles(id) on delete cascade,
  event_key text not null, title_key text not null, body_key text,
  params jsonb not null default '{}', link_path text,
  read_at timestamptz, created_at timestamptz not null default now()
);
create index on notifications (user_id, created_at desc) where read_at is null;

create table notification_outbox (     -- transactional outbox; dispatcher drains it
  id bigserial primary key, user_id uuid not null, channel notification_channel not null,
  event_key text not null, payload jsonb not null,
  scheduled_for timestamptz not null default now(),
  attempts smallint not null default 0, sent_at timestamptz, failed_at timestamptz, last_error text,
  dedupe_key text, unique (dedupe_key)
);

create table wishlists (id uuid pk, user_id uuid, name text, is_public boolean default false, share_token text unique, created_at timestamptz);
create table wishlist_items (wishlist_id uuid, property_id uuid, note text, added_at timestamptz, primary key (wishlist_id, property_id));

create table support_tickets (id uuid pk, user_id uuid, booking_id uuid, category text, priority text, status text, assigned_to uuid, subject text, sla_due_at timestamptz, resolved_at timestamptz);
create table saved_searches (id uuid pk, user_id uuid, query jsonb, alert_frequency text, last_alerted_at timestamptz);
create table search_events (id bigserial pk, session_id uuid, user_id uuid, query jsonb, result_count int, clicked_property_id uuid, created_at timestamptz);
```

`notification_outbox` is written **in the same transaction** as the state change that caused it. Dispatch is a separate job. This is why a confirmed booking can never silently fail to notify.

---

## 11. Entity relationships

```mermaid
erDiagram
    profiles ||--o{ user_roles : has
    profiles ||--o{ properties : hosts
    profiles ||--o{ bookings : "books (guest)"
    profiles ||--o{ payout_accounts : owns
    profiles ||--o{ property_members : "co-hosts"

    properties ||--o{ units : contains
    properties ||--o{ property_photos : has
    properties ||--o{ property_translations : localised
    properties ||--o{ property_amenities : offers
    properties ||--|| listing_search_doc : projects
    properties }o--|| property_types : "is a"
    properties }o--|| cancellation_policies : uses
    properties }o--|| countries : "located in"

    units ||--o{ unit_instances : "physical copies"
    units ||--o{ unit_calendar : "priced per night"
    units ||--o{ unit_blocks : blocked
    units ||--o{ rate_plans : adjusted

    booking_quotes ||--o| bookings : becomes
    bookings }o--|| unit_instances : "assigned to"
    bookings ||--o{ payments : "paid by"
    bookings ||--o{ refunds : refunded
    bookings ||--o{ reviews : generates
    bookings ||--o| threads : "discussed in"
    bookings ||--o{ booking_events : "audited by"
    bookings ||--o{ disputes : "may raise"

    payments ||--o{ ledger_entries : records
    payouts  ||--o{ payout_items : groups
    payouts  ||--o{ ledger_entries : records
    ledger_accounts ||--o{ ledger_entries : holds

    threads ||--o{ messages : contains
    threads ||--o{ thread_participants : includes
```

---

## 12. Key indexes

```sql
create index on bookings using gist (instance_id, stay_range);
create index on bookings (guest_id, check_in desc);
create index on bookings (host_id, status, check_in);
create index on bookings (status, hold_expires_at) where status = 'hold';
create index on bookings (status, check_out) where status = 'confirmed';
create index on unit_calendar (unit_id, date) include (is_available, nightly_minor);
create index on properties (host_id, status);
create index on properties (status, submitted_at) where status = 'pending_review';
create index on reviews (property_id, status, published_at desc) where status = 'published';
create index on messages (thread_id, created_at desc);
create index on notification_outbox (scheduled_for) where sent_at is null and failed_at is null;
create index on ledger_entries (booking_id);
create index on ledger_entries (account_id, created_at desc);
create index on audit_log (entity_type, entity_id, created_at desc);
```

---

## 13. Data retention

| Data | Retention |
|---|---|
| Booking + ledger records | 7–10 years (tax/accounting obligation) |
| Messages | 5 years after stay, then purged |
| ID verification documents | Not stored by Perch — provider holds them; only status + reference retained |
| Search/analytics events | 14 months, pseudonymised after 90 days |
| Deleted accounts | PII anonymised within 30 days; financial records retained with the person replaced by an opaque ID |
| Audit log | 7 years, immutable |

---

*Continue to [SECURITY.md](SECURITY.md).*
