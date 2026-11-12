-- =============================================================================
-- 0065 — The guest was never told their date change was accepted
--
-- My fault, and worth naming precisely. 0034 wrote decide_booking_change with
-- five things in it:
--
--     1. FOR UPDATE locks on the request and the booking
--     2. the date move
--     3. a refunds row when the change costs LESS
--     4. a booking_events audit row
--     5. app.enqueue_notification() to the guest — in-app AND email
--
-- 0063 dropped the function to fix the tax and rewrote it from the shape of
-- the problem I was looking at, which was items 1 and 2. Items 3, 4 and 5 did
-- not come back. So a host accepted a change, the dates moved, a balance
-- became payable — and the guest was told nothing at all, in-app or by email.
--
-- `create or replace` would have been impossible to get wrong this way; a
-- `drop` + rewrite silently discards everything you do not retype. The lesson
-- is the one 0064 already taught at a smaller scale: when replacing a function
-- wholesale, diff it against what it replaces instead of writing from memory.
--
-- This restores all five, keeps 0063's tax restatement and 0064's 'accepted'
-- literal, and widens the notification payload so the email can say WHAT the
-- guest owes and WHY rather than "there is a balance to pay".
-- =============================================================================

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
  v_old_in date;
  v_old_out date;
begin
  v_caller := (select auth.uid());
  if v_caller is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  -- FOR UPDATE on both rows: two hosts clicking Accept on overlapping
  -- requests at the same moment must serialise, not interleave.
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

  -- Kept before the UPDATE overwrites them: the guest's email says what the
  -- dates WERE as well as what they now are, and after the move that is no
  -- longer readable from the booking.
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

  perform set_config('app.privileged', 'on', true);

  /**
   * Moving the dates.
   *
   * The GiST exclusion constraint on (instance_id, stay_range) is the
   * availability check: a collision raises 23P01 and the whole decision rolls
   * back, notification included.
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
    price_breakdown = jsonb_set(
      coalesce(price_breakdown, '{}'::jsonb),
      '{taxes}',
      to_jsonb(v_taxes),
      true
    ),
    /**
     * The money consequence, recorded rather than moved.
     *
     * Owing more leaves the booking requiring payment — the guest pays the
     * balance through the ordinary payment flow on their trip page, with the
     * same two methods as the original booking. Nothing is taken from a card
     * on file, and nothing is collected at the property.
     */
    payment_status = case
      when req.delta_minor > 0 then 'requires_payment'::public.payment_status
      else bk.payment_status
    end
  where id = bk.id
  returning * into bk;

  perform set_config('app.privileged', 'off', true);

  /**
   * Owing LESS writes a refund for the ordinary refund path to settle.
   *
   * Dropped by 0063 along with the notification. Without it a guest who
   * shortened their stay simply lost the difference: the booking total came
   * down, the payment stayed where it was, and nothing anywhere said they
   * were owed money.
   */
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

  /**
   * Telling the guest — the whole point of this migration.
   *
   * The payload carries the numbers rather than only a sentence, so the email
   * dispatcher can render a restated receipt: old dates, new dates, the old
   * total, the new total, and the difference with its reason. An in-app
   * notification can live on a title and a body; an email about money cannot.
   */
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
  'constraint, restates total / payout / revenue / tax together, writes a '
  'refund when the change costs less, audits the move, and NOTIFIES THE GUEST '
  'in-app and by email with the numbers behind the difference.';

revoke all on function public.decide_booking_change(uuid, boolean, text) from public;
grant execute on function public.decide_booking_change(uuid, boolean, text) to authenticated;
