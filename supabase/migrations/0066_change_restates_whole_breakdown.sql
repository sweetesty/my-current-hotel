-- =============================================================================
-- 0066 — The itemised price did not add up after a date change
--
-- On a changed booking the trip page showed this:
--
--     Room rate   3 nights     ₦1,320,000
--     Cleaning fee                ₦60,000
--     Service fee                 ₦96,600
--     Taxes                      ₦180,000
--     ─────────────────────────────────────
--     Total                    ₦1,720,800     ← does not follow
--
-- The lines sum to ₦1,656,600. The total is ₦64,200 higher, and the footnote
-- underneath says "nothing is added at checkout or on arrival" — so the page
-- is asking a guest to believe a number its own arithmetic contradicts. That
-- is the worst kind of bug on a money screen: nothing errors, and the guest
-- simply cannot trust the page.
--
-- WHY. 0063 restated the booking's total, payout, revenue and the TAX line of
-- price_breakdown, and left every other line alone. I reasoned at the time
-- that "the rest of the breakdown still describes this booking". It does not.
-- The nightly rows, the subtotal and the service fee all describe the ORIGINAL
-- dates:
--
--     stored nightly rows   2, 3, 4 Dec     ← the dates before the change
--     booking now runs      3 – 6 Dec
--     stored subtotal       1,320,000       ← three old nights
--     true new subtotal     1,380,000       ← three new nights, one dearer
--     stored service fee       96,600       ← 7% of the old subtotal
--     true new service fee    100,800       ← 7% of the new one
--
-- Everything the guest could check was stale, and only the figure they could
-- not check had been corrected.
--
-- THE FIX, in two parts.
--
-- 1. Keep the quote's FULL breakdown on the request when it is raised.
--    create_quote already computed the nightly rows, subtotal, fees and taxes
--    for the requested dates; the request threw all but three totals away.
--    Storing it means acceptance restates the breakdown from the same quote
--    the guest was shown — not from a re-price at decision time, which could
--    silently differ if a host edited their rates while the request sat.
--
-- 2. Accepting REPLACES price_breakdown instead of patching one key of it.
--    A breakdown is a description of one set of dates; half of one set and
--    half of another is not a smaller error than a wrong number, it is an
--    incoherent document.
--
-- Requests raised before this migration have no stored breakdown, so
-- acceptance falls back to 0063's tax patch for those — wrong in the same way,
-- but no worse, and there is exactly one such row.
-- =============================================================================

alter table public.booking_change_requests
  add column if not exists quoted_breakdown jsonb;

comment on column public.booking_change_requests.quoted_breakdown is
  'The full itemised price for the REQUESTED dates, as create_quote computed '
  'it. Copied onto the booking when the host accepts, so every line on the '
  'trip page describes the dates the guest is actually staying.';

-- -----------------------------------------------------------------------------
-- Raising a request now keeps the whole quote, not just its totals.
-- -----------------------------------------------------------------------------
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
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into bk from public.bookings b where b.booking_ref = p_booking_ref;
  if not found or bk.guest_id <> (select auth.uid()) then
    -- "Not yours" and "does not exist" are deliberately the same answer.
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if bk.status not in ('confirmed', 'pending_host') then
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
   * by more than arithmetic on the old one.
   */
  v_quote := public.create_quote(
    bk.unit_id, p_check_in, p_check_out, p_adults, p_children, 0::smallint, 1::smallint
  );

  insert into public.booking_change_requests (
    booking_id, requested_by, check_in, check_out, adults, children, message,
    quoted_total_minor, quoted_payout_minor, quoted_revenue_minor, delta_minor,
    quoted_breakdown
  )
  values (
    bk.id, (select auth.uid()), p_check_in, p_check_out, p_adults, coalesce(p_children, 0), p_message,
    v_quote.total_minor, v_quote.host_payout_minor, v_quote.platform_revenue_minor,
    v_quote.total_minor - bk.total_minor,
    -- Same shape and same keys as create_booking writes, so the trip page
    -- renders a changed booking exactly as it renders a new one.
    jsonb_build_object(
      'subtotal', v_quote.subtotal_minor,
      'discounts', v_quote.discounts_minor,
      'cleaning', v_quote.cleaning_fee_minor,
      'extra_guest', v_quote.extra_guest_fee_minor,
      'service_fee', v_quote.service_fee_minor,
      'taxes', v_quote.taxes_minor,
      'taxes_breakdown', v_quote.taxes_breakdown,
      'nightly', v_quote.nightly_breakdown
    )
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

-- -----------------------------------------------------------------------------
-- Accepting replaces the breakdown wholesale.
-- -----------------------------------------------------------------------------
create or replace function public.decide_booking_change(
  p_request_id uuid,
  p_accept boolean,
  p_note text default null
)
returns public.booking_change_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  req public.booking_change_requests%rowtype;
  bk  public.bookings%rowtype;
  v_caller uuid;
  v_taxes bigint;
  v_breakdown jsonb;
  v_old_in date;
  v_old_out date;
begin
  v_caller := (select auth.uid());
  if v_caller is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into req from public.booking_change_requests
   where id = p_request_id for update;
  if not found then
    raise exception 'request_not_found' using errcode = 'P0002';
  end if;

  select * into bk from public.bookings where id = req.booking_id for update;

  if bk.host_id <> v_caller and not app.is_admin() then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if req.status <> 'pending' then
    raise exception 'request_already_decided' using errcode = 'P0001';
  end if;

  v_old_in  := bk.check_in;
  v_old_out := bk.check_out;

  /* ------------------------------------------------------------ declined -- */
  if not p_accept then
    update public.booking_change_requests
       set status = 'declined', decided_by = v_caller, decided_at = now(), decision_note = p_note
     where id = p_request_id
     returning * into req;

    perform app.enqueue_notification(
      bk.guest_id, 'change_declined',
      jsonb_build_object(
        'title', 'Your date change was declined',
        'body', format(
          'Booking %s keeps its original dates, %s to %s. Nothing has been charged.',
          bk.booking_ref, v_old_in, v_old_out
        ),
        'link', format('/trips/%s', bk.booking_ref),
        'booking_ref', bk.booking_ref,
        'decision', 'declined',
        'old_check_in', v_old_in,
        'old_check_out', v_old_out,
        'decision_note', p_note
      )
    );

    return req;
  end if;

  /* ------------------------------------------------------------ accepted -- */

  -- The tax on the new dates, as the remainder of the quoted split. See 0063.
  v_taxes := req.quoted_total_minor - req.quoted_payout_minor - req.quoted_revenue_minor;

  if v_taxes < 0 then
    raise exception 'quoted split is inconsistent: total % is less than payout % plus revenue %',
      req.quoted_total_minor, req.quoted_payout_minor, req.quoted_revenue_minor
      using errcode = 'check_violation';
  end if;

  /**
   * The new breakdown.
   *
   * The stored quote when there is one — every line then describes the dates
   * being stayed. Otherwise 0063's tax patch, for the handful of requests
   * raised before this migration added the column.
   */
  if req.quoted_breakdown is not null then
    v_breakdown := req.quoted_breakdown;
  else
    v_breakdown := jsonb_set(
      coalesce(bk.price_breakdown, '{}'::jsonb), '{taxes}', to_jsonb(v_taxes), true
    );
  end if;

  /**
   * The identity the trip page shows must hold BEFORE it is written.
   *
   * subtotal − discounts + cleaning + extra guest + service fee + taxes
   * is exactly what the guest sees summed on screen, so if it does not equal
   * the total they are charged, the page lies. Refusing here turns an
   * untrustworthy receipt into a failed decision, which is recoverable.
   */
  if (coalesce((v_breakdown ->> 'subtotal')::bigint, 0)
      - coalesce((v_breakdown ->> 'discounts')::bigint, 0)
      + coalesce((v_breakdown ->> 'cleaning')::bigint, 0)
      + coalesce((v_breakdown ->> 'extra_guest')::bigint, 0)
      + coalesce((v_breakdown ->> 'service_fee')::bigint, 0)
      + coalesce((v_breakdown ->> 'taxes')::bigint, 0)) <> req.quoted_total_minor
     and req.quoted_breakdown is not null then
    raise exception 'the itemised price does not sum to the quoted total (%)', req.quoted_total_minor
      using errcode = 'check_violation';
  end if;

  perform set_config('app.privileged', 'on', true);

  update public.bookings set
    stay_range = daterange(req.check_in, req.check_out, '[)'),
    check_in = req.check_in,
    check_out = req.check_out,
    adults = req.adults,
    children = req.children,
    total_minor = req.quoted_total_minor,
    host_payout_minor = req.quoted_payout_minor,
    platform_revenue_minor = req.quoted_revenue_minor,
    price_breakdown = v_breakdown,
    payment_status = case
      when req.delta_minor > 0 then 'requires_payment'::public.payment_status
      else bk.payment_status
    end
  where id = bk.id
  returning * into bk;

  perform set_config('app.privileged', 'off', true);

  if req.delta_minor < 0 and bk.payment_status in ('succeeded', 'partially_refunded') then
    insert into public.refunds (
      payment_id, booking_id, amount_minor, currency, reason,
      policy_applied, initiated_by, status
    )
    select p.id, bk.id, -req.delta_minor, bk.listing_currency,
           'Date change reduced the total',
           jsonb_build_object('change_request', req.id),
           v_caller,
           'pending'
      from public.payments p
     where p.booking_id = bk.id and p.status = 'succeeded'
     limit 1;
  end if;

  update public.booking_change_requests
     set status = 'accepted', decided_by = v_caller, decided_at = now(), decision_note = p_note
   where id = p_request_id
   returning * into req;

  insert into public.booking_events (booking_id, from_status, to_status, actor_id, reason)
  values (bk.id, bk.status, bk.status, v_caller, 'Dates changed by agreement')
  on conflict do nothing;

  perform app.enqueue_notification(
    bk.guest_id, 'change_accepted',
    jsonb_build_object(
      'title', 'Your date change was accepted',
      'body', case
        when req.delta_minor > 0 then format(
          'Booking %s now runs %s to %s. There is a balance of %s %s to pay on your trip page.',
          bk.booking_ref, req.check_in, req.check_out,
          bk.charge_currency, round(req.delta_minor / 100.0, 2)
        )
        when req.delta_minor < 0 then format(
          'Booking %s now runs %s to %s. %s %s goes back to your original payment method.',
          bk.booking_ref, req.check_in, req.check_out,
          bk.charge_currency, round((-req.delta_minor) / 100.0, 2)
        )
        else format(
          'Booking %s now runs %s to %s. There is nothing more to pay.',
          bk.booking_ref, req.check_in, req.check_out
        )
      end,
      'link', format('/trips/%s', bk.booking_ref),
      'booking_ref', bk.booking_ref,
      'decision', 'accepted',
      'old_check_in', v_old_in,
      'old_check_out', v_old_out,
      'new_check_in', req.check_in,
      'new_check_out', req.check_out,
      'delta_minor', req.delta_minor,
      'new_total_minor', req.quoted_total_minor,
      'old_total_minor', req.quoted_total_minor - req.delta_minor,
      'currency', bk.charge_currency,
      'decision_note', p_note
    )
  );

  return req;
end;
$$;

comment on function public.decide_booking_change is
  'Host decision on a date change. Moves the dates against the exclusion '
  'constraint, REPLACES the itemised price with the quote for the new dates '
  '(patching only the tax line left every other line describing the old '
  'ones), writes a refund when the change costs less, audits the move, and '
  'notifies the guest in-app and by email with the numbers behind it.';

revoke all on function public.decide_booking_change(uuid, boolean, text) from public;
grant execute on function public.decide_booking_change(uuid, boolean, text) to authenticated;
