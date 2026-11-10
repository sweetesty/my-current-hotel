-- =============================================================================
-- 0003 — Catalog: markets, taxonomy, properties, units, instances, calendar
--
-- The three-level supply model is the core abstraction:
--
--   property  — the address and the brand ("The Ikoyi House")
--   unit      — a bookable ROOM TYPE ("Deluxe King") with one rate and capacity
--   instance  — one physical room ("Room 204"), the thing a booking occupies
--
-- A whole-home rental is 1 property → 1 unit → 1 instance.
-- A 24-room hotel is 1 property → 3 units → 24 instances.
-- A 6-bed dorm is 1 property → 1 unit → 6 instances (each bed sold separately).
--
-- One model, one booking engine, no branching on "is this a hotel?".
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Markets — admin-managed, so launching a country is configuration, not a deploy
-- -----------------------------------------------------------------------------

create table if not exists countries (
  code                         char(2) primary key,
  name                         text not null,
  default_currency             char(3) not null,
  default_locale               text not null default 'en',
  guests_enabled               boolean not null default false,
  hosts_enabled                boolean not null default false,
  supported_payment_methods    text[] not null default '{card}',
  requires_registration_number boolean not null default false,
  registration_number_label    text,
  host_tax_id_required         boolean not null default false,
  address_format               text not null default '{line1}\n{city} {postal}\n{country}',
  phone_prefix                 text,
  created_at                   timestamptz not null default now()
);

create table if not exists currencies (
  code         char(3) primary key,
  symbol       text not null,
  -- 0 for JPY, 2 for NGN/EUR, 3 for KWD. Assuming 2 is a classic money bug.
  minor_unit   smallint not null default 2 check (minor_unit between 0 and 4),
  display_name text not null,
  is_active    boolean not null default true
);

create table if not exists fx_rates (
  id           bigserial primary key,
  base         char(3) not null references currencies(code),
  quote        char(3) not null references currencies(code),
  rate         numeric(20,10) not null check (rate > 0),
  spread_bps   smallint not null default 0,
  source       text not null,
  effective_at timestamptz not null default now(),
  unique (base, quote, effective_at)
);

-- Rates are append-only. A quote references a specific row, so a later FX move
-- can never retroactively change what a guest was charged.
create index if not exists fx_rates_lookup_idx on fx_rates (base, quote, effective_at desc);

create table if not exists regions (
  id           uuid primary key default gen_random_uuid(),
  country_code char(2) not null references countries(code),
  parent_id    uuid references regions(id),
  level        smallint not null check (level between 1 and 3), -- 1 region, 2 city, 3 area
  name         text not null,
  slug         text not null,
  centroid     geography(point, 4326),
  unique (country_code, slug)
);

-- -----------------------------------------------------------------------------
-- Taxonomy — lookup TABLES, not enums, because admins manage these at runtime
-- -----------------------------------------------------------------------------

create table if not exists property_types (
  id         uuid primary key default gen_random_uuid(),
  key        text unique not null,
  category   text not null check (category in ('entire_place','private_room','shared_room','hotel')),
  name       text not null,
  description text,
  icon       text,
  sort_order smallint not null default 0,
  is_active  boolean not null default true
);

create table if not exists amenities (
  id           uuid primary key default gen_random_uuid(),
  key          text unique not null,
  group_key    text not null,
  name         text not null,
  icon         text,
  is_filterable boolean not null default true,
  is_highlight boolean not null default false,
  sort_order   smallint not null default 0,
  is_active    boolean not null default true
);

create table if not exists cancellation_policies (
  id        uuid primary key default gen_random_uuid(),
  tier      cancellation_tier not null,
  name      text not null,
  summary   text not null,
  -- [{"cutoff_hours_before":120,"refund_pct":100}, …] evaluated longest-cutoff first
  rules     jsonb not null,
  is_system boolean not null default true
);

create table if not exists taxes (
  id            uuid primary key default gen_random_uuid(),
  country_code  char(2) references countries(code),
  region_id     uuid references regions(id),
  tax_type      text not null,
  name          text not null,
  calculation   text not null check (calculation in ('percent_of_accommodation','per_person_per_night','flat_per_night')),
  value_bps     integer,
  amount_minor  bigint,
  currency      char(3) references currencies(code),
  applies_from  date,
  applies_to    date,
  max_nights    smallint,
  exempt_age_under smallint,
  remitted_by   text not null default 'platform' check (remitted_by in ('platform','host')),
  is_active     boolean not null default true
);

-- =============================================================================
-- Properties
-- =============================================================================

create table if not exists properties (
  id               uuid primary key default gen_random_uuid(),
  host_id          uuid not null references profiles(id),
  property_type_id uuid not null references property_types(id),
  slug             text unique,
  status           property_status not null default 'draft',
  booking_mode     booking_mode not null default 'instant',

  -- location -----------------------------------------------------------------
  country_code  char(2) not null references countries(code),
  region_id     uuid references regions(id),
  address_line1 text,
  address_line2 text,
  city          text,
  state         text,
  postal_code   text,

  -- The exact point is PRIVATE. `approx_location` is jittered ~300m and is what
  -- search and the public listing page read. Exposing `location` to anonymous
  -- readers would let anyone de-anonymise a host's home address.
  location        geography(point, 4326),
  approx_location geography(point, 4326),

  timezone            text not null default 'Africa/Lagos',
  registration_number text,

  -- commercial ---------------------------------------------------------------
  currency               char(3) not null references currencies(code),
  cancellation_policy_id uuid not null references cancellation_policies(id),
  commission_rate_bps    smallint check (commission_rate_bps between 0 and 5000),
  check_in_from          time not null default '15:00',
  check_in_until         time,
  check_out_by           time not null default '11:00',
  min_nights             smallint not null default 1 check (min_nights >= 1),
  max_nights             smallint not null default 365,
  advance_notice_hours   smallint not null default 0,
  booking_window_days    smallint not null default 365,
  instant_book_requires_verified_id boolean not null default false,

  -- content ------------------------------------------------------------------
  default_locale text not null default 'en',
  house_rules    jsonb not null default '{}',

  -- moderation ---------------------------------------------------------------
  submitted_at  timestamptz,
  reviewed_at   timestamptz,
  reviewed_by   uuid references profiles(id),
  published_at  timestamptz,
  unpublished_at timestamptz,
  moderation_notes jsonb,

  -- denormalised rollups, maintained by trigger/job — never written by hand ---
  rating_avg         numeric(3,2) check (rating_avg is null or rating_avg between 0 and 5),
  rating_count       integer not null default 0,
  min_nightly_minor  bigint,
  max_occupancy      smallint,
  instance_count     smallint not null default 0,
  photo_count        smallint not null default 0,
  popularity_score   numeric(6,2) not null default 0,

  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists properties_updated_at on properties;
create trigger properties_updated_at
  before update on properties
  for each row execute function app.set_updated_at();

create index if not exists properties_host_idx      on properties (host_id, status);
create index if not exists properties_published_idx on properties (status, published_at desc) where status = 'published';
create index if not exists properties_queue_idx     on properties (submitted_at) where status = 'pending_review';
create index if not exists properties_geo_idx       on properties using gist (approx_location) where status = 'published';
create index if not exists properties_city_trgm_idx on properties using gin (city gin_trgm_ops);

-- Localised content, one row per language. The host's own language is the source.
create table if not exists property_translations (
  property_id uuid not null references properties(id) on delete cascade,
  locale      text not null,
  title       text not null,
  summary     text,
  description text,
  neighbourhood_description text,
  getting_around text,
  is_machine_translated boolean not null default false,
  primary key (property_id, locale)
);

create table if not exists property_amenities (
  property_id uuid not null references properties(id) on delete cascade,
  amenity_id  uuid not null references amenities(id) on delete cascade,
  note        text,
  primary key (property_id, amenity_id)
);

create table if not exists property_photos (
  id          uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  unit_id     uuid,
  storage_path text not null,
  width       integer,
  height      integer,
  blurhash    text,
  -- Per-locale alt text: accessibility is not an English-only concern.
  alt_text    jsonb not null default '{}',
  sort_order  smallint not null default 0,
  is_cover    boolean not null default false,
  moderation_status text not null default 'pending'
    check (moderation_status in ('pending','approved','rejected')),
  created_at  timestamptz not null default now()
);

create index if not exists property_photos_order_idx on property_photos (property_id, sort_order);

-- Only one cover photo per property.
create unique index if not exists property_photos_single_cover_idx
  on property_photos (property_id) where is_cover;

-- =============================================================================
-- Units (room types)
-- =============================================================================

create table if not exists units (
  id           uuid primary key default gen_random_uuid(),
  property_id  uuid not null references properties(id) on delete cascade,
  name         text not null,
  unit_type    text not null check (unit_type in ('entire_place','private_room','shared_bed')),
  max_adults   smallint not null check (max_adults >= 1),
  max_children smallint not null default 0,
  max_infants  smallint not null default 0,
  max_occupancy smallint not null check (max_occupancy >= 1),
  bedrooms     smallint not null default 0,
  beds         smallint not null default 1,
  bathrooms    numeric(3,1) not null default 1,
  size_sqm     numeric(6,1),
  bed_configuration jsonb not null default '[]',

  base_nightly_minor    bigint not null check (base_nightly_minor > 0),
  weekend_nightly_minor bigint check (weekend_nightly_minor is null or weekend_nightly_minor > 0),
  extra_guest_fee_minor bigint check (extra_guest_fee_minor is null or extra_guest_fee_minor >= 0),
  extra_guest_after     smallint,
  cleaning_fee_minor    bigint not null default 0 check (cleaning_fee_minor >= 0),
  security_deposit_minor bigint not null default 0 check (security_deposit_minor >= 0),

  is_active   boolean not null default true,
  sort_order  smallint not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

drop trigger if exists units_updated_at on units;
create trigger units_updated_at
  before update on units
  for each row execute function app.set_updated_at();

create index if not exists units_property_idx on units (property_id) where is_active;

alter table property_photos drop constraint if exists property_photos_unit_fk;
alter table property_photos
  add constraint property_photos_unit_fk
  foreign key (unit_id) references units(id) on delete set null;

-- -----------------------------------------------------------------------------
-- Instances — the individually bookable physical thing
-- -----------------------------------------------------------------------------

create table if not exists unit_instances (
  id        uuid primary key default gen_random_uuid(),
  unit_id   uuid not null references units(id) on delete cascade,
  label     text,                                 -- 'Room 204', 'Bed A'
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists unit_instances_unit_idx on unit_instances (unit_id) where is_active;

-- Keeps properties.instance_count honest without anyone remembering to.
create or replace function app.sync_instance_count()
returns trigger
language plpgsql
as $$
declare
  target_unit uuid := coalesce(new.unit_id, old.unit_id);
  target_property uuid;
begin
  select property_id into target_property from public.units where id = target_unit;

  update public.properties p
  set instance_count = (
    select count(*)
    from public.unit_instances ui
    join public.units u on u.id = ui.unit_id
    where u.property_id = p.id and ui.is_active and u.is_active
  )
  where p.id = target_property;

  return coalesce(new, old);
end;
$$;

drop trigger if exists unit_instances_count on unit_instances;
create trigger unit_instances_count
  after insert or update or delete on unit_instances
  for each row execute function app.sync_instance_count();

-- -----------------------------------------------------------------------------
-- Per-night calendar: price overrides, stay rules, manual closures
-- -----------------------------------------------------------------------------

create table if not exists unit_calendar (
  unit_id             uuid not null references units(id) on delete cascade,
  date                date not null,
  is_available        boolean not null default true,
  nightly_minor       bigint check (nightly_minor is null or nightly_minor > 0),
  min_nights          smallint,
  closed_to_arrival   boolean not null default false,
  closed_to_departure boolean not null default false,
  note                text,
  primary key (unit_id, date)
);

create index if not exists unit_calendar_lookup_idx on unit_calendar (unit_id, date)
  include (is_available, nightly_minor);

create table if not exists rate_plans (
  id              uuid primary key default gen_random_uuid(),
  unit_id         uuid not null references units(id) on delete cascade,
  name            text not null,
  priority        smallint not null default 0,
  active_range    daterange,
  dow_mask        smallint[],
  adjustment_type text not null check (adjustment_type in ('percent','fixed','absolute')),
  adjustment_value integer not null,
  min_nights      smallint,
  max_nights      smallint,
  min_days_before smallint,
  max_days_before smallint,
  is_active       boolean not null default true
);

create table if not exists ical_feeds (
  id             uuid primary key default gen_random_uuid(),
  unit_id        uuid not null references units(id) on delete cascade,
  direction      text not null check (direction in ('import','export')),
  url            text,
  export_token   text unique,
  last_synced_at timestamptz,
  last_error     text,
  is_active      boolean not null default true
);

-- =============================================================================
-- Rollups
--
-- min_nightly_minor and max_occupancy are read on every search result. Deriving
-- them per query means joining units on every row; a trigger keeps them current
-- at write time instead, which is thousands of times cheaper overall.
-- =============================================================================

create or replace function app.sync_property_rollups()
returns trigger
language plpgsql
as $$
declare
  target uuid := coalesce(new.property_id, old.property_id);
begin
  update public.properties p
  set min_nightly_minor = (
        select min(u.base_nightly_minor) from public.units u
        where u.property_id = p.id and u.is_active
      ),
      max_occupancy = (
        select max(u.max_occupancy) from public.units u
        where u.property_id = p.id and u.is_active
      )
  where p.id = target;
  return coalesce(new, old);
end;
$$;

drop trigger if exists units_rollup on units;
create trigger units_rollup
  after insert or update or delete on units
  for each row execute function app.sync_property_rollups();

create or replace function app.sync_photo_count()
returns trigger
language plpgsql
as $$
declare
  target uuid := coalesce(new.property_id, old.property_id);
begin
  update public.properties
  set photo_count = (
    select count(*) from public.property_photos
    where property_id = target and moderation_status <> 'rejected'
  )
  where id = target;
  return coalesce(new, old);
end;
$$;

drop trigger if exists property_photos_count on property_photos;
create trigger property_photos_count
  after insert or update or delete on property_photos
  for each row execute function app.sync_photo_count();

-- =============================================================================
-- Listing status machine
--
-- RLS says who may touch a property. This trigger says which transitions exist,
-- and crucially stops a host self-publishing without review.
-- =============================================================================

create or replace function app.enforce_property_transition()
returns trigger
language plpgsql
as $$
declare
  is_moderator boolean := app.has_role('admin_moderator') or app.has_role('admin_super');
  legal boolean;
begin
  if new.status = old.status then
    return new;
  end if;

  legal := case old.status
    when 'draft'             then new.status in ('pending_review','archived')
    when 'pending_review'    then new.status in ('approved','changes_requested','draft')
    when 'changes_requested' then new.status in ('pending_review','draft','archived')
    when 'approved'          then new.status in ('published','unpublished','archived')
    when 'published'         then new.status in ('unpublished','suspended','archived')
    when 'unpublished'       then new.status in ('published','archived')
    when 'suspended'         then new.status in ('published','archived')
    when 'archived'          then false
    else false
  end;

  if not legal then
    raise exception 'illegal_property_transition: % -> %', old.status, new.status
      using errcode = '23514';
  end if;

  -- Only a moderator may approve, reject, or suspend. A host cannot shortcut
  -- review by writing 'approved' or 'published' straight onto their own row.
  if new.status in ('approved','changes_requested','suspended') and not is_moderator then
    raise exception 'moderation_requires_admin' using errcode = '42501';
  end if;

  if new.status = 'published' and old.status not in ('approved','unpublished','suspended') then
    raise exception 'listing_must_be_approved_before_publishing' using errcode = '42501';
  end if;

  if new.status = 'pending_review' then
    new.submitted_at := now();
  end if;

  if new.status in ('approved','changes_requested') then
    new.reviewed_at := now();
    new.reviewed_by := auth.uid();
  end if;

  if new.status = 'published' and old.published_at is null then
    new.published_at := now();
  end if;

  return new;
end;
$$;

drop trigger if exists properties_transition_guard on properties;
create trigger properties_transition_guard
  before update on properties
  for each row execute function app.enforce_property_transition();

-- =============================================================================
-- Exact location is gated
--
-- `properties.location` is revoked from anonymous and ordinary authenticated
-- readers at the column level in 0007. This function is the only way to get it,
-- and only for someone with a confirmed stay (within 48h of arrival) or who
-- manages the property.
-- =============================================================================

create or replace function public.get_exact_location(p_property uuid)
returns table (lat double precision, lng double precision, address text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.bookings b
    where b.property_id = p_property
      and b.guest_id = auth.uid()
      and b.status in ('confirmed','in_stay','completed')
      and b.check_in - current_date <= 2
  ) and not exists (
    select 1 from public.properties p
    where p.id = p_property and p.host_id = auth.uid()
  ) and not app.is_admin() then
    raise exception 'exact_location_not_available' using errcode = '42501';
  end if;

  return query
  select st_y(p.location::geometry), st_x(p.location::geometry),
         concat_ws(', ', p.address_line1, p.address_line2, p.city, p.postal_code)
  from public.properties p
  where p.id = p_property;
end;
$$;

revoke all on function public.get_exact_location(uuid) from public, anon;
grant execute on function public.get_exact_location(uuid) to authenticated;
