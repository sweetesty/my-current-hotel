-- =============================================================================
-- 0009 — SECURITY FIX: quote forgery
--
-- CRITICAL. Found during the audit in docs/SECURITY-AUDIT.md (finding C-1).
--
-- The flaw
-- --------
-- 0007 granted INSERT on `booking_quotes` to `authenticated`:
--
--     create policy quotes_insert on booking_quotes for insert to authenticated
--       with check (guest_id = auth.uid() or guest_id is null);
--
-- and `create_booking_hold()` copies its financial columns straight onto the
-- booking:
--
--     q.total_minor, q.host_payout_minor, q.platform_revenue_minor
--
-- So any signed-in user could INSERT a quote for a real property with
-- total_minor = 1, call create_booking_hold() with it, and receive a genuine
-- confirmed reservation for one kobo. Every downstream control held — the
-- payment matched the booking, the webhook signature verified, the ledger
-- balanced — because all of them trusted an amount the attacker chose.
--
-- "Never trust the client about money" has to include the row the client wrote.
--
-- The fix
-- -------
--   1. Revoke INSERT on booking_quotes from every user role.
--   2. Add `create_quote()`, a SECURITY DEFINER function that computes the
--      price from `units`, `unit_calendar` and `fee_rules` server-side. The
--      caller supplies dates and guest counts. Nothing else.
-- =============================================================================

drop policy if exists quotes_insert on booking_quotes;
revoke insert on booking_quotes from authenticated, anon;

-- Anonymous quotes were readable by ANY authenticated user (finding M-2): the
-- `guest_id is null` branch had no ownership test at all. Quotes now belong to
-- somebody or are unreadable.
drop policy if exists quotes_select on booking_quotes;

drop policy if exists quotes_select on booking_quotes;
create policy quotes_select on booking_quotes for select to authenticated
  using (guest_id = auth.uid() or app.is_admin());

revoke select on booking_quotes from anon;

-- =============================================================================
-- create_quote — the only way a quote comes into existence
-- =============================================================================

create or replace function public.create_quote(
  p_unit_id uuid,
  p_check_in date,
  p_check_out date,
  p_adults smallint,
  p_children smallint default 0,
  p_infants smallint default 0,
  p_rooms smallint default 1
) returns booking_quotes
language plpgsql
security definer
set search_path = ''
as $$
declare
  u             public.units;
  prop          public.properties;
  nights        integer;
  d             date;
  night_rate    bigint;
  room_subtotal bigint := 0;
  discount      bigint := 0;
  extra_guest   bigint := 0;
  cleaning      bigint := 0;
  accommodation bigint;
  service_fee   bigint;
  taxes         bigint := 0;
  tax_rows      jsonb := '[]'::jsonb;
  nightly       jsonb := '[]'::jsonb;
  commission    bigint;
  commission_bps smallint;
  service_bps   smallint;
  guests        smallint;
  tax           record;
  tax_amount    bigint;
  result        public.booking_quotes;
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  if p_check_out <= p_check_in then
    raise exception 'invalid_date_range' using errcode = '22007';
  end if;

  if p_check_in < current_date then
    raise exception 'check_in_in_past' using errcode = '22007';
  end if;

  if p_adults < 1 or p_rooms < 1 then
    raise exception 'invalid_party_size' using errcode = '23514';
  end if;

  select * into u from public.units where id = p_unit_id and is_active;
  if not found then
    raise exception 'unit_not_found' using errcode = 'P0002';
  end if;

  select * into prop from public.properties where id = u.property_id;

  -- Quotes exist only for listings that can actually be booked.
  if prop.status <> 'published' then
    raise exception 'listing_not_bookable' using errcode = 'P0004';
  end if;

  nights := p_check_out - p_check_in;
  guests := p_adults + p_children;

  if nights < prop.min_nights then
    raise exception 'stay_too_short' using errcode = '23514';
  end if;
  if nights > prop.max_nights then
    raise exception 'stay_too_long' using errcode = '23514';
  end if;
  if guests > u.max_occupancy * p_rooms then
    raise exception 'over_capacity' using errcode = '23514';
  end if;

  -- ------------------------------------------------------------- nightly
  -- Calendar override wins, then the weekend rate, then the base rate.
  for d in select generate_series(p_check_in, p_check_out - 1, interval '1 day')::date loop
    select coalesce(
             (select uc.nightly_minor from public.unit_calendar uc
               where uc.unit_id = u.id and uc.date = d and uc.nightly_minor is not null),
             case when extract(isodow from d) in (5, 6)
                  then u.weekend_nightly_minor else null end,
             u.base_nightly_minor
           )
      into night_rate;

    room_subtotal := room_subtotal + (night_rate * p_rooms);
    nightly := nightly || jsonb_build_object('date', d, 'minor', night_rate);
  end loop;

  -- ------------------------------------------------------------ discount
  if nights >= 28 then
    discount := round(room_subtotal * 0.18);
  elsif nights >= 7 then
    discount := round(room_subtotal * 0.08);
  end if;

  -- --------------------------------------------------------- extra guest
  if u.extra_guest_fee_minor is not null
     and u.extra_guest_after is not null
     and guests > u.extra_guest_after then
    extra_guest := u.extra_guest_fee_minor * (guests - u.extra_guest_after) * nights;
  end if;

  cleaning := coalesce(u.cleaning_fee_minor, 0) * p_rooms;
  accommodation := room_subtotal - discount + extra_guest + cleaning;

  -- ---------------------------------------------------------------- fees
  -- Most specific matching scope wins.
  select f.host_commission_bps, f.guest_service_fee_bps
    into commission_bps, service_bps
  from public.fee_rules f
  where f.effective_from <= current_date
    and (f.effective_to is null or f.effective_to >= current_date)
    and (
      (f.scope = 'property' and f.scope_ref = prop.id::text)
      or (f.scope = 'country' and f.scope_ref = prop.country_code)
      or f.scope = 'global'
    )
  order by case f.scope when 'property' then 1 when 'country' then 2 else 3 end
  limit 1;

  commission_bps := coalesce(prop.commission_rate_bps, commission_bps, 1200);
  service_bps := coalesce(service_bps, 700);

  service_fee := round(accommodation * service_bps / 10000.0);
  commission := round(accommodation * commission_bps / 10000.0);

  -- ---------------------------------------------------------------- tax
  for tax in
    select * from public.taxes
    where is_active
      and country_code = prop.country_code
      and (applies_from is null or applies_from <= p_check_in)
      and (applies_to is null or applies_to >= p_check_out)
  loop
    tax_amount := case tax.calculation
      when 'percent_of_accommodation' then round(accommodation * tax.value_bps / 10000.0)
      when 'per_person_per_night'     then coalesce(tax.amount_minor, 0) * guests * nights
      when 'flat_per_night'           then coalesce(tax.amount_minor, 0) * nights
      else 0
    end;

    if tax_amount > 0 then
      taxes := taxes + tax_amount;
      tax_rows := tax_rows || jsonb_build_object('name', tax.name, 'minor', tax_amount);
    end if;
  end loop;

  -- -------------------------------------------------------------- insert
  insert into public.booking_quotes (
    property_id, unit_id, guest_id,
    check_in, check_out, adults, children, infants, rooms,
    listing_currency, charge_currency,
    nightly_breakdown, subtotal_minor, discounts_minor,
    cleaning_fee_minor, extra_guest_fee_minor, service_fee_minor,
    taxes_minor, taxes_breakdown, total_minor,
    host_payout_minor, platform_revenue_minor,
    cancellation_policy_snapshot, expires_at
  ) values (
    prop.id, u.id, auth.uid(),
    p_check_in, p_check_out, p_adults, p_children, p_infants, p_rooms,
    prop.currency, prop.currency,
    nightly, room_subtotal, discount,
    cleaning, extra_guest, service_fee,
    taxes, tax_rows, accommodation + service_fee + taxes,
    accommodation - commission, commission + service_fee,
    (select to_jsonb(cp) from public.cancellation_policies cp
      where cp.id = prop.cancellation_policy_id),
    now() + interval '30 minutes'
  )
  returning * into result;

  return result;
end;
$$;

revoke all on function public.create_quote(uuid, date, date, smallint, smallint, smallint, smallint)
  from public, anon;
grant execute on function public.create_quote(uuid, date, date, smallint, smallint, smallint, smallint)
  to authenticated;

comment on function public.create_quote is
  'The ONLY way to create a quote. Prices are computed from units, unit_calendar, fee_rules and taxes — the caller supplies dates and guest counts and nothing else. See migration 0009 for why.';

-- =============================================================================
-- Defence in depth: re-verify the quote at hold time
--
-- Even with INSERT revoked, create_booking_hold() should not blindly trust a
-- quote row. A future migration, a mistaken grant, or a service-role bug could
-- reintroduce a forged quote; this check means it still cannot become a cheap
-- booking.
-- =============================================================================

create or replace function app.assert_quote_is_sane(q public.booking_quotes)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  min_plausible bigint;
begin
  -- A stay can be discounted, but it can never cost less than half the base
  -- rate for its shortest possible night count.
  select (u.base_nightly_minor * (q.check_out - q.check_in) * q.rooms) / 2
    into min_plausible
  from public.units u where u.id = q.unit_id;

  if q.total_minor < min_plausible then
    raise exception
      'quote_failed_sanity_check: total % is implausible for % nights (floor %)',
      q.total_minor, q.check_out - q.check_in, min_plausible
      using errcode = '23514';
  end if;

  if q.host_payout_minor + q.platform_revenue_minor > q.total_minor then
    raise exception 'quote_failed_sanity_check: payout plus revenue exceeds total'
      using errcode = '23514';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Wire the sanity check into the hold path.
-- -----------------------------------------------------------------------------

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

  -- Quotes are per-guest since 0009; an unowned quote is a forgery attempt.
  if q.guest_id is null or q.guest_id <> auth.uid() then
    raise exception 'quote_belongs_to_another_user' using errcode = '42501';
  end if;

  -- Defence in depth against a forged or corrupted quote row.
  perform app.assert_quote_is_sane(q);

  select * into prop from public.properties where id = q.property_id;
  if prop.status <> 'published' then
    raise exception 'listing_not_bookable' using errcode = 'P0004';
  end if;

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
  when exclusion_violation then
    raise exception 'dates_unavailable' using errcode = 'P0001';
end;
$$;

revoke all on function public.create_booking_hold(uuid, text, text, text) from public, anon;
grant execute on function public.create_booking_hold(uuid, text, text, text) to authenticated;
