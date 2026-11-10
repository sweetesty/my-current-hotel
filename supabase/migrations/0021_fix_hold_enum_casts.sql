-- =============================================================================
-- 0021 — Fix enum casts in create_booking_hold
--
-- BLOCKING DEFECT. Every booking attempt failed with:
--
--   42804: column "status" is of type public.booking_status but expression
--          is of type text
--
-- The function pins search_path = '' — correct, it is the standard hardening
-- against search-path hijack — and under an empty search path a bare string
-- literal cannot be implicitly resolved to an enum type. The INSERT supplied
-- 'hold' / 'pending_host' / 'requires_payment' as plain text.
--
-- Same search_path class as the unqualified table references fixed in 0002,
-- but in a CASE expression over an ENUM, which scripts/audit-search-path.mjs
-- does not catch because it only inspects table references. That checker
-- should be widened.
--
-- The body is otherwise unchanged from 0004. Only the three literals in the
-- INSERT's VALUES list are cast. Comparisons elsewhere (= 'request',
-- <> 'published') need no cast: those infer their type from the column being
-- compared against.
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
    case when prop.booking_mode = 'request'
           then 'pending_host'::public.booking_status
           else 'hold'::public.booking_status end,
    'requires_payment'::public.payment_status,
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
