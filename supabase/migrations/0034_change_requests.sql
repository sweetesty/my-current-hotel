-- =============================================================================
-- 0034 — Booking change requests
--
-- The form said "The host has been notified. Your current dates stay held
-- until they respond." Nothing was stored and nobody was notified. A guest
-- whose flight moved believed their host was dealing with it.
--
-- There was no table, so this is the feature rather than a wiring job. The
-- parts that make it honest:
--
--   THE PRICE IS RE-QUOTED, not adjusted. Moving from midweek to a weekend,
--   or across a length-of-stay discount boundary, changes the total by more
--   than a per-night multiple. create_quote already knows all of that, so it
--   is the only thing that computes money here — the same engine that priced
--   the original booking.
--
--   THE MONEY IS NEVER MOVED SILENTLY. An accepted change that costs more
--   leaves the booking owing a balance, and one that costs less writes a
--   refund row. Neither pretends a card was charged.
--
--   AVAILABILITY IS ENFORCED BY THE CONSTRAINT, not by a check. Moving the
--   dates is an UPDATE against the same GiST exclusion constraint that stops
--   double-booking, so a clash raises 23P01 inside the transaction. A
--   SELECT-then-UPDATE would have a race between the two statements.
-- =============================================================================

create table if not exists public.booking_change_requests (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  requested_by uuid not null references public.profiles(id),

  check_in date not null,
  check_out date not null,
  adults smallint not null,
  children smallint not null default 0,
  message text,

  -- What the new dates would cost, priced when the request was made.
  quoted_total_minor bigint not null,
  quoted_payout_minor bigint not null,
  quoted_revenue_minor bigint not null,
  -- Positive: the guest owes more. Negative: they are owed a refund.
  delta_minor bigint not null,

  status text not null default 'pending'
    check (status in ('pending','accepted','declined','withdrawn','expired')),
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  decision_note text,

  created_at timestamptz not null default now(),

  constraint change_request_dates check (check_out > check_in)
);

-- One open request per booking. Two pending requests means a host accepting
-- one leaves the other pointing at dates that are no longer what was asked.
create unique index if not exists change_requests_one_open
  on public.booking_change_requests (booking_id) where status = 'pending';

create index if not exists change_requests_booking_idx
  on public.booking_change_requests (booking_id, created_at desc);

alter table public.booking_change_requests enable row level security;
alter table public.booking_change_requests force row level security;

-- Both parties to the booking can read it; nobody else has any business
-- knowing when somebody is trying to move their trip.
drop policy if exists change_requests_select on public.booking_change_requests;
create policy change_requests_select on public.booking_change_requests
  for select using (
    exists (
      select 1 from public.bookings b
      where b.id = booking_id
        and (b.guest_id = (select auth.uid()) or b.host_id = (select auth.uid()))
    )
    or app.is_admin()
  );

-- Writes go through the functions below. There is no INSERT or UPDATE policy
-- deliberately: a request carries a PRICE, and a client that can insert one
-- can name its own.
grant select on public.booking_change_requests to authenticated;

comment on table public.booking_change_requests is
  'A guest asking to move their dates. The quoted price is written by '
  'request_booking_change using create_quote — never supplied by a client.';

-- =============================================================================
-- Asking
-- =============================================================================

create or replace function public.request_booking_change(
  p_booking_ref text,
  p_check_in date,
  p_check_out date,
  p_adults smallint,
  p_children smallint default 0,
  p_message text default null
)
returns public.booking_change_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  bk      public.bookings;
  v_quote public.booking_quotes;
  v_req   public.booking_change_requests;
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into bk from public.bookings b where b.booking_ref = p_booking_ref;
  if not found or bk.guest_id <> auth.uid() then
    -- "Not yours" and "does not exist" are deliberately the same answer.
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if bk.status not in ('confirmed','pending_host') then
    raise exception 'booking_not_changeable' using errcode = 'P0001';
  end if;

  if p_check_out <= p_check_in then
    raise exception 'check_out_must_follow_check_in' using errcode = '22023';
  end if;

  if p_check_in < current_date then
    raise exception 'cannot_move_into_the_past' using errcode = '22023';
  end if;

  /**
   * Re-quote through the ordinary pricing path.
   *
   * Not a per-night adjustment of the existing total: moving midweek dates to
   * a weekend, or past a length-of-stay discount boundary, changes the price
   * by more than arithmetic on the old one. Anything that prices a stay has
   * to be create_quote, or there are two pricing engines.
   */
  v_quote := public.create_quote(
    bk.unit_id, p_check_in, p_check_out, p_adults, p_children, 0::smallint, 1::smallint
  );

  insert into public.booking_change_requests (
    booking_id, requested_by, check_in, check_out, adults, children, message,
    quoted_total_minor, quoted_payout_minor, quoted_revenue_minor, delta_minor
  )
  values (
    bk.id, auth.uid(), p_check_in, p_check_out, p_adults, coalesce(p_children, 0), p_message,
    v_quote.total_minor, v_quote.host_payout_minor, v_quote.platform_revenue_minor,
    v_quote.total_minor - bk.total_minor
  )
  returning * into v_req;

  perform app.enqueue_notification(
    bk.host_id, 'change_requested',
    jsonb_build_object(
      'title', 'A guest asked to change their dates',
      'body', format('Booking %s: %s to %s.', bk.booking_ref, p_check_in, p_check_out),
      'link', format('/host/reservations/%s', bk.booking_ref),
      'booking_ref', bk.booking_ref
    )
  );

  return v_req;
end;
$$;

revoke all on function public.request_booking_change(text, date, date, smallint, smallint, text) from public, anon;
grant execute on function public.request_booking_change(text, date, date, smallint, smallint, text) to authenticated;

-- =============================================================================
-- Deciding
-- =============================================================================

create or replace function public.decide_booking_change(
  p_request_id uuid,
  p_accept boolean,
  p_note text default null
)
returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  req public.booking_change_requests;
  bk  public.bookings;
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into req from public.booking_change_requests r
   where r.id = p_request_id for update;
  if not found then
    raise exception 'request_not_found' using errcode = 'P0002';
  end if;

  select * into bk from public.bookings b where b.id = req.booking_id for update;

  -- The HOST decides. A guest cannot approve their own request, and a
  -- stranger cannot touch it at all.
  if bk.host_id <> auth.uid() and not app.is_admin() then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if req.status <> 'pending' then
    raise exception 'request_already_decided' using errcode = 'P0001';
  end if;

  if not p_accept then
    update public.booking_change_requests
       set status = 'declined', decided_by = auth.uid(), decided_at = now(), decision_note = p_note
     where id = req.id;

    perform app.enqueue_notification(
      bk.guest_id, 'change_declined',
      jsonb_build_object(
        'title', 'Your date change was declined',
        'body', format('Booking %s keeps its original dates.', bk.booking_ref),
        'link', format('/trips/%s', bk.booking_ref),
        'booking_ref', bk.booking_ref
      )
    );

    return bk;
  end if;

  perform set_config('app.privileged', 'on', true);

  /**
   * Moving the dates.
   *
   * The GiST exclusion constraint on (instance_id, stay_range) is the
   * availability check. If the new range collides with another live booking
   * this UPDATE raises 23P01 and the whole decision rolls back — no window
   * between checking and writing, which a SELECT-then-UPDATE would have.
   */
  update public.bookings set
    stay_range = daterange(req.check_in, req.check_out, '[)'),
    check_in = req.check_in,
    check_out = req.check_out,
    adults = req.adults,
    children = req.children,
    total_minor = req.quoted_total_minor,
    host_payout_minor = req.quoted_payout_minor,
    platform_revenue_minor = req.quoted_revenue_minor,

    /**
     * The money consequence, recorded rather than moved.
     *
     * Owing more leaves the booking requiring payment — the existing payment
     * flow collects it. Owing less writes a refund the ordinary refund path
     * settles. Marking either as already handled would be a lie about the
     * guest's card.
     */
    payment_status = case
      when req.delta_minor > 0 then 'requires_payment'::public.payment_status
      else bk.payment_status
    end
  where id = bk.id
  returning * into bk;

  perform set_config('app.privileged', 'off', true);

  if req.delta_minor < 0 and bk.payment_status in ('succeeded','partially_refunded') then
    insert into public.refunds (payment_id, booking_id, amount_minor, currency, reason, policy_applied, initiated_by, status)
    select p.id, bk.id, -req.delta_minor, bk.listing_currency,
           'Date change reduced the total',
           jsonb_build_object('change_request', req.id),
           auth.uid(),
           'pending'
    from public.payments p
    where p.booking_id = bk.id and p.status = 'succeeded'
    limit 1;
  end if;

  update public.booking_change_requests
     set status = 'accepted', decided_by = auth.uid(), decided_at = now(), decision_note = p_note
   where id = req.id;

  insert into public.booking_events (booking_id, from_status, to_status, actor_id, reason)
  values (bk.id, bk.status, bk.status, auth.uid(), 'Dates changed by agreement')
  on conflict do nothing;

  perform app.enqueue_notification(
    bk.guest_id, 'change_accepted',
    jsonb_build_object(
      'title', 'Your date change was accepted',
      'body', case
        when req.delta_minor > 0 then format('Booking %s moved. There is a balance to pay.', bk.booking_ref)
        when req.delta_minor < 0 then format('Booking %s moved. A refund is on its way.', bk.booking_ref)
        else format('Booking %s moved to your new dates.', bk.booking_ref)
      end,
      'link', format('/trips/%s', bk.booking_ref),
      'booking_ref', bk.booking_ref
    )
  );

  return bk;
end;
$$;

revoke all on function public.decide_booking_change(uuid, boolean, text) from public, anon;
grant execute on function public.decide_booking_change(uuid, boolean, text) to authenticated;

comment on function public.decide_booking_change is
  'Host accepts or declines a date change. Acceptance moves the dates against '
  'the exclusion constraint, so a clash rolls the whole decision back, and '
  'records the price difference as owed or refundable rather than moving '
  'money silently.';
