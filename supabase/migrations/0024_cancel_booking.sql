-- =============================================================================
-- 0024 — cancel_booking()
--
-- There was no cancellation path in the database at all. Both cancel forms
-- (guest and host) called a setTimeout, and the refund calculation existed
-- only in TypeScript — so no booking had ever been cancelled and no refund
-- had ever been recorded.
--
-- Refund maths belongs HERE for the same reason pricing does. A refund is
-- money owed; computing it in the browser, or even in a server action that
-- could be changed independently, puts the amount somewhere other than where
-- the money lives. docs/PAYMENTS.md commits to the ledger being the book of
-- record, and a refund the ledger never saw is not a refund.
--
-- ALSO FIXED HERE: the policy snapshot.
--
-- create_booking_hold stored `{"tier": "moderate"}` — a POINTER to a policy,
-- not a copy of it. A host editing their cancellation terms would then
-- retroactively change what every existing guest had agreed to, which is
-- exactly what a snapshot exists to prevent. It now stores the rules.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- The refund calculation, isolated so it can be tested and reasoned about on
-- its own. Returns the refundable amount in minor units.
--
-- Rules are [{cutoffHoursBefore, refundPct}, …] ordered widest-cutoff first.
-- The FIRST rule whose cutoff the guest still meets applies; if they meet
-- none, the last rule does — which is how "nothing after that" is expressed.
-- -----------------------------------------------------------------------------
create or replace function app.refund_for_cancellation(
  p_rules jsonb,
  p_total_minor bigint,
  p_check_in date,
  p_now timestamptz default now()
) returns bigint
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_hours numeric;
  v_rule  jsonb;
  v_pct   numeric := 0;
begin
  if p_rules is null or jsonb_array_length(p_rules) = 0 then
    return 0;
  end if;

  v_hours := extract(epoch from (p_check_in::timestamptz - p_now)) / 3600;

  for v_rule in select * from jsonb_array_elements(p_rules)
  loop
    if v_hours >= (v_rule ->> 'cutoffHoursBefore')::numeric then
      v_pct := (v_rule ->> 'refundPct')::numeric;
      exit;
    end if;
    -- Carry the last rule forward, so falling through every cutoff lands on
    -- the strictest one rather than on zero by accident.
    v_pct := (v_rule ->> 'refundPct')::numeric;
  end loop;

  -- round(), not floor: systematically rounding against the guest is a
  -- rounding policy nobody agreed to.
  return round(p_total_minor * v_pct / 100.0);
end;
$$;

-- =============================================================================
-- cancel_booking
-- =============================================================================

create or replace function public.cancel_booking(
  p_booking_ref text,
  p_reason text default null
)
returns table (
  booking_ref text,
  refund_minor bigint,
  currency char(3),
  cancelled_by_side text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := auth.uid();
  bk       public.bookings;
  v_rules  jsonb;
  v_refund bigint;
  v_side   text;
  v_status public.booking_status;
begin
  if v_caller is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into bk from public.bookings b
   where b.booking_ref = p_booking_ref
   for update;

  if not found then
    raise exception 'booking_not_found' using errcode = 'P0002';
  end if;

  /**
   * Who is cancelling decides BOTH the resulting status and the refund.
   *
   * A host cancellation refunds the guest in full regardless of the policy —
   * the policy governs a guest changing their mind, not a host failing to
   * honour a booking. Applying it to a host cancellation would let a host
   * keep money for a stay they cancelled.
   */
  if v_caller = bk.guest_id then
    v_side := 'guest';
    v_status := 'cancelled_guest';
  elsif v_caller = bk.host_id then
    v_side := 'host';
    v_status := 'cancelled_host';
  elsif app.is_admin() then
    v_side := 'admin';
    v_status := 'cancelled_admin';
  else
    -- Not a party to this booking. RLS would already have hidden the row from
    -- a SELECT, but this function is SECURITY DEFINER and bypasses that, so
    -- the check has to be explicit here.
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if bk.status in ('cancelled_guest','cancelled_host','cancelled_admin','completed','expired','declined') then
    raise exception 'booking_not_cancellable' using errcode = 'P0001';
  end if;

  -- Prefer the snapshot taken at booking time; fall back to the live policy
  -- for rows written before snapshots carried rules.
  v_rules := bk.cancellation_policy_snapshot -> 'rules';

  if v_rules is null then
    select cp.rules into v_rules
    from public.cancellation_policies cp
    where cp.tier = (bk.cancellation_policy_snapshot ->> 'tier')::public.cancellation_tier
      and cp.is_system
    limit 1;
  end if;

  if v_side = 'host' or v_side = 'admin' then
    v_refund := bk.total_minor;
  elsif bk.payment_status = 'succeeded' then
    v_refund := app.refund_for_cancellation(v_rules, bk.total_minor, bk.check_in);
  else
    -- Never paid, nothing to refund. An unpaid hold simply releases.
    v_refund := 0;
  end if;

  perform set_config('app.privileged', 'on', true);

  update public.bookings
     set status = v_status,
         cancelled_at = now(),
         cancelled_by = v_caller,
         cancellation_reason = p_reason,
         refund_minor = v_refund,
         -- Releasing the instance is what makes the dates bookable again. The
         -- exclusion constraint only counts live statuses, so the status
         -- change above already does it — this makes the intent explicit.
         hold_expires_at = null
   where id = bk.id;

  perform set_config('app.privileged', 'off', true);

  if v_refund > 0 then
    insert into public.refunds (payment_id, booking_id, amount_minor, currency, reason, policy_applied, initiated_by, status)
    select p.id, bk.id, v_refund, bk.listing_currency,
           coalesce(p_reason, 'Cancelled by ' || v_side),
           jsonb_build_object('side', v_side, 'rules', v_rules),
           v_caller,
           -- 'pending': the money has not moved yet. A refund marked
           -- succeeded before the provider confirms is a lie to the guest.
           'pending'
    from public.payments p
    where p.booking_id = bk.id and p.status = 'succeeded'
    limit 1;
  end if;

  /**
   * Stop any payout covering this booking.
   *
   * Releasing money for a cancelled stay is the expensive mistake, and it is
   * far easier to prevent than to claw back.
   */
  update public.payouts p
     set status = 'on_hold',
         hold_reason = 'Booking ' || bk.booking_ref || ' was cancelled.'
    from public.payout_items pi
   where pi.payout_id = p.id
     and pi.booking_id = bk.id
     and p.status in ('scheduled','processing');

  insert into public.booking_events (booking_id, from_status, to_status, actor_id, reason)
  values (bk.id, bk.status, v_status, v_caller, p_reason)
  on conflict do nothing;

  perform app.enqueue_notification(
    bk.guest_id, 'booking_cancelled',
    jsonb_build_object(
      'title', 'Booking cancelled',
      'body', format('Booking %s has been cancelled.', bk.booking_ref),
      'link', format('/trips/%s', bk.booking_ref),
      'booking_ref', bk.booking_ref
    )
  );

  perform app.enqueue_notification(
    bk.host_id, 'booking_cancelled',
    jsonb_build_object(
      'title', 'Booking cancelled',
      'body', format('Booking %s has been cancelled.', bk.booking_ref),
      'link', format('/host/reservations/%s', bk.booking_ref),
      'booking_ref', bk.booking_ref
    )
  );

  return query select bk.booking_ref, v_refund, bk.listing_currency, v_side;
end;
$$;

revoke all on function public.cancel_booking(text, text) from public, anon;
grant execute on function public.cancel_booking(text, text) to authenticated;

comment on function public.cancel_booking is
  'Cancels a booking and records the refund owed. The refund is computed from '
  'the policy SNAPSHOT taken at booking time, so a later policy change cannot '
  'alter what a guest already agreed to. Host and admin cancellations always '
  'refund in full.';

-- -----------------------------------------------------------------------------
-- Preview, for the cancel screen.
--
-- Same function as the real calculation, so what a guest is shown and what
-- they receive cannot disagree. A separate "preview" implementation is how
-- those two drift.
-- -----------------------------------------------------------------------------
create or replace function public.preview_cancellation(p_booking_ref text)
returns table (refund_minor bigint, currency char(3), total_minor bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  bk      public.bookings;
  v_rules jsonb;
begin
  select * into bk from public.bookings b where b.booking_ref = p_booking_ref;
  if not found then
    raise exception 'booking_not_found' using errcode = 'P0002';
  end if;

  if auth.uid() not in (bk.guest_id, bk.host_id) and not app.is_admin() then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  v_rules := bk.cancellation_policy_snapshot -> 'rules';
  if v_rules is null then
    select cp.rules into v_rules from public.cancellation_policies cp
     where cp.tier = (bk.cancellation_policy_snapshot ->> 'tier')::public.cancellation_tier
       and cp.is_system limit 1;
  end if;

  return query select
    case when bk.payment_status = 'succeeded'
         then app.refund_for_cancellation(v_rules, bk.total_minor, bk.check_in)
         else 0::bigint end,
    bk.listing_currency,
    bk.total_minor;
end;
$$;

revoke all on function public.preview_cancellation(text) from public, anon;
grant execute on function public.preview_cancellation(text) to authenticated;
