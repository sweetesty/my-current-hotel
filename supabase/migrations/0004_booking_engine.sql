-- =============================================================================
-- 0004 — The booking engine
--
-- This is the file that matters most. Everything else in the schema can be
-- wrong and be fixed later; a double-booking is a guest standing outside a
-- locked door in a foreign country at midnight.
--
-- The guarantee is NOT in application code. It is a PostgreSQL exclusion
-- constraint, enforced by the database under full concurrency regardless of how
-- many app servers are running or how badly a request handler is written.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Quotes — an immutable priced snapshot. Checkout operates on one of these,
-- never on live prices, so a host changing their rate mid-checkout cannot
-- change what the guest was shown.
-- -----------------------------------------------------------------------------

create table if not exists booking_quotes (
  id                   uuid primary key default gen_random_uuid(),
  property_id          uuid not null references properties(id),
  unit_id              uuid not null references units(id),
  guest_id             uuid references profiles(id),      -- null for anonymous quotes
  check_in             date not null,
  check_out            date not null,
  adults               smallint not null check (adults >= 1),
  children             smallint not null default 0 check (children >= 0),
  infants              smallint not null default 0 check (infants >= 0),
  rooms                smallint not null default 1 check (rooms >= 1),

  listing_currency     char(3) not null,
  charge_currency      char(3) not null,
  fx_rate_id           bigint,

  nightly_breakdown    jsonb  not null,
  subtotal_minor       bigint not null check (subtotal_minor >= 0),
  discounts_minor      bigint not null default 0 check (discounts_minor >= 0),
  cleaning_fee_minor   bigint not null default 0 check (cleaning_fee_minor >= 0),
  extra_guest_fee_minor bigint not null default 0 check (extra_guest_fee_minor >= 0),
  service_fee_minor    bigint not null default 0 check (service_fee_minor >= 0),
  taxes_minor          bigint not null default 0 check (taxes_minor >= 0),
  taxes_breakdown      jsonb  not null default '[]',
  total_minor          bigint not null check (total_minor >= 0),
  host_payout_minor    bigint not null check (host_payout_minor >= 0),
  platform_revenue_minor bigint not null check (platform_revenue_minor >= 0),

  cancellation_policy_snapshot jsonb not null,
  expires_at           timestamptz not null,
  created_at           timestamptz not null default now(),

  constraint quote_valid_stay check (check_out > check_in)
);

create index if not exists booking_quotes_guest_idx on booking_quotes (guest_id, created_at desc);

-- -----------------------------------------------------------------------------
-- Bookings
-- -----------------------------------------------------------------------------

create table if not exists bookings (
  id             uuid primary key default gen_random_uuid(),
  booking_ref    text unique not null,
  quote_id       uuid references booking_quotes(id),
  property_id    uuid not null references properties(id),
  unit_id        uuid not null references units(id),
  instance_id    uuid references unit_instances(id),     -- assigned at confirm
  guest_id       uuid not null references profiles(id),
  host_id        uuid not null references profiles(id),

  status         booking_status not null default 'hold',
  payment_status payment_status not null default 'requires_payment',

  -- Stored as BOTH a daterange (for the constraint) and plain dates (for
  -- queries and display). A trigger keeps them in lockstep so they cannot drift.
  stay_range     daterange not null,
  check_in       date not null,
  check_out      date not null,
  nights         smallint generated always as (check_out - check_in) stored,

  adults         smallint not null check (adults >= 1),
  children       smallint not null default 0,
  infants        smallint not null default 0,
  rooms          smallint not null default 1 check (rooms >= 1),

  -- Immutable financial snapshot, copied from the quote at creation.
  listing_currency char(3) not null,
  charge_currency  char(3) not null,
  fx_rate_id       bigint,
  price_breakdown  jsonb  not null,
  total_minor      bigint not null check (total_minor >= 0),
  host_payout_minor bigint not null check (host_payout_minor >= 0),
  platform_revenue_minor bigint not null check (platform_revenue_minor >= 0),
  cancellation_policy_snapshot jsonb not null,

  guest_message     text,
  special_requests  text,
  arrival_time      time,

  hold_expires_at   timestamptz,
  host_respond_by   timestamptz,
  confirmed_at      timestamptz,
  checked_in_at     timestamptz,
  checked_out_at    timestamptz,
  cancelled_at      timestamptz,
  cancelled_by      uuid references profiles(id),
  cancellation_reason text,
  refund_minor      bigint check (refund_minor is null or refund_minor >= 0),

  idempotency_key   text unique,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint booking_valid_stay check (check_out > check_in),
  constraint booking_range_matches_dates
    check (stay_range = daterange(check_in, check_out, '[)'))
);

drop trigger if exists bookings_updated_at on bookings;
create trigger bookings_updated_at
  before update on bookings
  for each row execute function app.set_updated_at();

-- =============================================================================
-- THE CONSTRAINT
--
-- Two bookings may not hold the same physical unit instance over overlapping
-- nights, while either is in a status that occupies inventory.
--
-- `[)` half-open ranges mean a stay ending on the 10th does NOT conflict with
-- one starting on the 10th — correct for hotel nights, and a classic source of
-- off-by-one bugs when done by hand in application code.
--
-- A violation raises SQLSTATE 23P01, which the API layer maps to a friendly
-- DATES_UNAVAILABLE rather than a 500.
-- =============================================================================

alter table bookings drop constraint if exists bookings_no_overlap;
alter table bookings
  add constraint bookings_no_overlap
  exclude using gist (
    instance_id with =,
    stay_range  with &&
  )
  where (
    instance_id is not null
    and status in ('hold','pending_host','pending_payment','confirmed','in_stay')
  );

create index if not exists bookings_guest_idx    on bookings (guest_id, check_in desc);
create index if not exists bookings_host_idx     on bookings (host_id, status, check_in);
create index if not exists bookings_property_idx on bookings (property_id, check_in);
create index if not exists bookings_hold_sweep_idx on bookings (hold_expires_at)
  where status = 'hold';
create index if not exists bookings_payout_due_idx on bookings (check_in)
  where status in ('confirmed','in_stay');

-- -----------------------------------------------------------------------------
-- Host blocks — owner stays, maintenance, imported calendars
-- -----------------------------------------------------------------------------

create table if not exists unit_blocks (
  id          uuid primary key default gen_random_uuid(),
  unit_id     uuid not null references units(id) on delete cascade,
  instance_id uuid references unit_instances(id) on delete cascade,
  stay_range  daterange not null,
  reason      text not null default 'host_block',
  note        text,
  external_uid text,
  created_by  uuid references profiles(id),
  created_at  timestamptz not null default now()
);

alter table unit_blocks drop constraint if exists unit_blocks_no_overlap;
alter table unit_blocks
  add constraint unit_blocks_no_overlap
  exclude using gist (instance_id with =, stay_range with &&)
  where (instance_id is not null);

create index if not exists unit_blocks_unit_idx on unit_blocks using gist (unit_id, stay_range);

-- -----------------------------------------------------------------------------
-- Status transition guard
--
-- RLS decides WHO may update a booking. This trigger decides WHICH transitions
-- are legal, and freezes the money columns outside the privileged path.
-- -----------------------------------------------------------------------------

create or replace function app.enforce_booking_transition()
returns trigger
language plpgsql
as $$
declare
  privileged boolean := coalesce(current_setting('app.privileged', true), 'off') = 'on';
  legal boolean;
begin
  if new.status <> old.status then
    legal := case old.status
      when 'hold'            then new.status in ('pending_payment','pending_host','confirmed','expired','cancelled_guest')
      when 'pending_host'    then new.status in ('pending_payment','confirmed','declined','expired','cancelled_guest')
      when 'pending_payment' then new.status in ('confirmed','expired','cancelled_guest','cancelled_admin')
      when 'confirmed'       then new.status in ('in_stay','cancelled_guest','cancelled_host','cancelled_admin','no_show')
      when 'in_stay'         then new.status in ('completed','cancelled_admin')
      when 'completed'       then false
      else false
    end;

    if not legal then
      raise exception 'illegal_booking_transition: % -> %', old.status, new.status
        using errcode = '23514';
    end if;
  end if;

  -- Money is immutable once written, except on the explicitly privileged path
  -- used by the payment and refund handlers.
  if not privileged then
    if new.total_minor is distinct from old.total_minor
       or new.host_payout_minor is distinct from old.host_payout_minor
       or new.platform_revenue_minor is distinct from old.platform_revenue_minor
       or new.price_breakdown is distinct from old.price_breakdown
       or new.refund_minor is distinct from old.refund_minor
       or new.payment_status is distinct from old.payment_status then
      raise exception 'financial_columns_are_immutable' using errcode = '42501';
    end if;

    -- A guest cannot promote their own hold to confirmed without paying.
    if new.status = 'confirmed' and old.status in ('hold','pending_payment')
       and new.payment_status <> 'succeeded' then
      raise exception 'cannot_confirm_without_payment' using errcode = '42501';
    end if;
  end if;

  -- Dates and range must stay consistent if either is touched.
  new.stay_range := daterange(new.check_in, new.check_out, '[)');

  return new;
end;
$$;

drop trigger if exists bookings_transition_guard on bookings;
create trigger bookings_transition_guard
  before update on bookings
  for each row execute function app.enforce_booking_transition();

-- -----------------------------------------------------------------------------
-- Booking reference: MCH-XXX-XXXX, human-quotable, no ambiguous characters
-- -----------------------------------------------------------------------------

create or replace function app.generate_booking_ref()
returns text
language plpgsql
as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';  -- no 0/O/1/I
  candidate text;
  i int;
begin
  loop
    candidate := 'MCH-';
    for i in 1..3 loop
      candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    candidate := candidate || '-';
    for i in 1..4 loop
      candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;

    exit when not exists (select 1 from public.bookings where booking_ref = candidate);
  end loop;
  return candidate;
end;
$$;

-- =============================================================================
-- create_booking_hold — the transactional entry point
--
-- Everything happens in ONE statement's transaction:
--   1. re-reads the quote (the client never supplies an amount)
--   2. verifies the quote has not expired and belongs to the caller
--   3. picks a free physical instance with FOR UPDATE SKIP LOCKED
--   4. inserts the hold, where the exclusion constraint has the final say
--
-- SKIP LOCKED is what makes a 40-room hotel work: concurrent requests each grab
-- a different free room instead of queueing on the same one.
-- =============================================================================

create or replace function public.create_booking_hold(
  p_quote_id uuid,
  p_idempotency_key text,
  p_guest_message text default null,
  p_special_requests text default null
)
returns bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  q           public.booking_quotes;
  prop        public.properties;
  chosen      uuid;
  existing    public.bookings;
  new_booking public.bookings;
  hold_minutes int := 15;
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  if not app.is_active() then
    raise exception 'account_not_active' using errcode = '42501';
  end if;

  -- Replaying the same key returns the original booking rather than creating a
  -- second one. Networks retry; money must not.
  select * into existing from public.bookings where idempotency_key = p_idempotency_key;
  if found then
    return existing;
  end if;

  select * into q from public.booking_quotes where id = p_quote_id;
  if not found then
    raise exception 'quote_not_found' using errcode = 'P0002';
  end if;

  if q.expires_at < now() then
    raise exception 'quote_expired' using errcode = 'P0003';
  end if;

  if q.guest_id is not null and q.guest_id <> auth.uid() then
    raise exception 'quote_belongs_to_another_user' using errcode = '42501';
  end if;

  select * into prop from public.properties where id = q.property_id;
  if prop.status <> 'published' then
    raise exception 'listing_not_bookable' using errcode = 'P0004';
  end if;

  -- Find one physical instance of this unit that is free for the whole range.
  -- SKIP LOCKED lets concurrent callers take different rooms rather than block.
  select ui.id into chosen
  from public.unit_instances ui
  where ui.unit_id = q.unit_id
    and ui.is_active
    and not exists (
      select 1 from public.bookings b
      where b.instance_id = ui.id
        and b.status in ('hold','pending_host','pending_payment','confirmed','in_stay')
        and b.stay_range && daterange(q.check_in, q.check_out, '[)')
    )
    and not exists (
      select 1 from public.unit_blocks ub
      where ub.instance_id = ui.id
        and ub.stay_range && daterange(q.check_in, q.check_out, '[)')
    )
  order by ui.created_at
  for update of ui skip locked
  limit 1;

  if chosen is null then
    raise exception 'dates_unavailable' using errcode = 'P0001';
  end if;

  insert into public.bookings (
    booking_ref, quote_id, property_id, unit_id, instance_id,
    guest_id, host_id, status, payment_status,
    stay_range, check_in, check_out,
    adults, children, infants, rooms,
    listing_currency, charge_currency, fx_rate_id,
    price_breakdown, total_minor, host_payout_minor, platform_revenue_minor,
    cancellation_policy_snapshot,
    guest_message, special_requests,
    hold_expires_at, host_respond_by, idempotency_key
  ) values (
    app.generate_booking_ref(), q.id, q.property_id, q.unit_id, chosen,
    auth.uid(), prop.host_id,
    case when prop.booking_mode = 'request' then 'pending_host' else 'hold' end,
    'requires_payment',
    daterange(q.check_in, q.check_out, '[)'), q.check_in, q.check_out,
    q.adults, q.children, q.infants, q.rooms,
    q.listing_currency, q.charge_currency, q.fx_rate_id,
    jsonb_build_object(
      'subtotal', q.subtotal_minor, 'discounts', q.discounts_minor,
      'cleaning', q.cleaning_fee_minor, 'extra_guest', q.extra_guest_fee_minor,
      'service_fee', q.service_fee_minor, 'taxes', q.taxes_minor,
      'taxes_breakdown', q.taxes_breakdown, 'nightly', q.nightly_breakdown
    ),
    q.total_minor, q.host_payout_minor, q.platform_revenue_minor,
    q.cancellation_policy_snapshot,
    p_guest_message, p_special_requests,
    case when prop.booking_mode = 'request' then null
         else now() + make_interval(mins => hold_minutes) end,
    case when prop.booking_mode = 'request' then now() + interval '24 hours' else null end,
    p_idempotency_key
  )
  returning * into new_booking;

  return new_booking;

exception
  -- The exclusion constraint fired: someone else took the room between our
  -- SELECT and our INSERT. This is the race the constraint exists to lose
  -- safely, and the caller gets a clean, retryable error.
  when exclusion_violation then
    raise exception 'dates_unavailable' using errcode = 'P0001';
end;
$$;

revoke all on function public.create_booking_hold(uuid, text, text, text) from public, anon;
grant execute on function public.create_booking_hold(uuid, text, text, text) to authenticated;

-- =============================================================================
-- expire_stale_holds — runs every minute via pg_cron
--
-- Expired holds must leave the exclusion constraint's predicate or they keep
-- blocking inventory they no longer have a claim to.
-- =============================================================================

create or replace function public.expire_stale_holds()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected integer;
begin
  with expired as (
    update public.bookings
    set status = 'expired',
        cancellation_reason = 'Payment not completed before the hold expired'
    where status = 'hold'
      and hold_expires_at is not null
      and hold_expires_at < now()
    returning 1
  )
  select count(*) into affected from expired;

  -- Request-to-book that the host never answered.
  update public.bookings
  set status = 'expired',
      cancellation_reason = 'The host did not respond within 24 hours'
  where status = 'pending_host'
    and host_respond_by is not null
    and host_respond_by < now();

  return affected;
end;
$$;

comment on function public.expire_stale_holds is
  'Scheduled every minute. Also called inline by the confirm path before a retry.';
