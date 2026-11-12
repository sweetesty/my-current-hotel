-- =============================================================================
-- 0071 — A host can actually answer a booking request
--
-- Request-to-book was a dead end. The host screen rendered "Accept request"
-- and "Decline" as buttons with no handler, under a hardcoded deadline, and
-- there was no function in the database for a host to answer with. A guest
-- could send a request; nobody could ever say yes.
--
-- Worse, the guest could PAY it. /api/payments/initialize accepted
-- pending_host, and settle_booking_payment sets status = 'confirmed'
-- unconditionally — so paying a request the host had not seen would confirm
-- it on their behalf. The host's decision was not merely unimplemented, it
-- was bypassable.
--
-- THE ORDER THIS ESTABLISHES, and the reason for it:
--
--     guest requests   →  dates are held against everyone else, nothing owed
--     host accepts     →  booking becomes pending_payment, a window opens
--     guest pays       →  confirmed
--
-- Money only ever moves after a human with the keys has agreed to the dates.
-- The exclusion constraint already reserved the dates from the moment of the
-- request, so nobody loses the room while the host thinks — but equally,
-- nobody is charged for a room that has not been promised to them.
-- =============================================================================

create or replace function public.decide_booking_request(
  p_booking_ref text,
  p_accept boolean,
  p_note text default null
)
returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  bk public.bookings%rowtype;
  v_caller uuid;
  v_window_mins int;
begin
  v_caller := (select auth.uid());
  if v_caller is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into bk from public.bookings where booking_ref = p_booking_ref for update;
  if not found then
    raise exception 'booking_not_found' using errcode = 'P0002';
  end if;

  -- The host of THIS booking, or an admin. A guest cannot accept their own
  -- request, and a stranger cannot touch it.
  if bk.host_id <> v_caller and not app.is_admin() then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if bk.status <> 'pending_host' then
    raise exception 'this booking is not awaiting a host decision (it is %)', bk.status
      using errcode = 'P0001';
  end if;

  perform set_config('app.privileged', 'on', true);

  /* ------------------------------------------------------------ declined -- */
  if not p_accept then
    update public.bookings
       set status = 'declined',
           cancellation_reason = coalesce(nullif(btrim(p_note), ''), 'The host declined this request'),
           host_respond_by = null
     where id = bk.id
     returning * into bk;

    perform set_config('app.privileged', 'off', true);

    insert into public.booking_events (booking_id, from_status, to_status, actor_id, reason)
    values (bk.id, 'pending_host', 'declined', v_caller, p_note)
    on conflict do nothing;

    /**
     * Telling the guest is not optional.
     *
     * Declining releases dates the guest believes they have. Someone who is
     * not told goes on planning around a stay that is not happening — and
     * the longer that runs, the worse the alternative they can still find.
     */
    perform app.enqueue_notification(
      bk.guest_id, 'request_declined',
      jsonb_build_object(
        'title', 'Your booking request was declined',
        'body', format(
          'The host could not take %s to %s. Nothing has been charged — you were never asked to pay.%s',
          bk.check_in, bk.check_out,
          case when nullif(btrim(p_note), '') is not null then ' ' || p_note else '' end
        ),
        'link', '/search',
        'booking_ref', bk.booking_ref,
        'decision', 'declined',
        'decision_note', p_note
      )
    );

    return bk;
  end if;

  /* ------------------------------------------------------------ accepted -- */

  /**
   * Accepting opens a PAYMENT WINDOW; it does not confirm.
   *
   * The booking moves to pending_payment with a hold, which is the same state
   * an instant-book checkout sits in — so it settles through exactly the same
   * path, and an unpaid acceptance releases the dates on the same sweeper
   * rather than holding a room indefinitely on a promise.
   *
   * Twenty-four hours, not the usual few minutes: the guest is not sitting at
   * a checkout screen waiting: they sent a request, possibly days ago, and
   * have to be given time to come back and find the answer.
   */
  v_window_mins := coalesce(
    nullif(current_setting('app.request_payment_window_mins', true), '')::int,
    24 * 60
  );

  update public.bookings
     set status = 'pending_payment',
         payment_status = 'requires_payment',
         hold_expires_at = now() + make_interval(mins => v_window_mins),
         host_respond_by = null
   where id = bk.id
   returning * into bk;

  perform set_config('app.privileged', 'off', true);

  insert into public.booking_events (booking_id, from_status, to_status, actor_id, reason)
  values (bk.id, 'pending_host', 'pending_payment', v_caller, p_note)
  on conflict do nothing;

  perform app.enqueue_notification(
    bk.guest_id, 'request_accepted',
    jsonb_build_object(
      'title', 'Your booking request was accepted',
      'body', format(
        'The host said yes to %s to %s. Pay %s %s within 24 hours to confirm it.',
        bk.check_in, bk.check_out,
        bk.charge_currency, round(bk.total_minor / 100.0, 2)
      ),
      'link', format('/trips/%s', bk.booking_ref),
      'icon', 'booking',
      'booking_ref', bk.booking_ref,
      'decision', 'accepted',
      'decision_note', p_note
    )
  );

  return bk;
end;
$$;

comment on function public.decide_booking_request is
  'Host answer to a request-to-book. Accepting opens a 24-hour payment window '
  '(pending_payment), it does NOT confirm — the guest still has to pay. '
  'Declining releases the dates and tells the guest nothing was charged.';

revoke all on function public.decide_booking_request(text, boolean, text) from public, anon;
grant execute on function public.decide_booking_request(text, boolean, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Requests that were created without a deadline
--
-- The sweeper expires pending_host rows whose host_respond_by has passed, and
-- skips any where it is null — so a request created without one waits for an
-- answer forever while holding the dates against everybody else. Seeded rows
-- are all like this.
--
-- Backfilled from created_at rather than from now(), so a request that has
-- already been ignored for a week is treated as overdue rather than given a
-- fresh day it did not earn.
-- -----------------------------------------------------------------------------
update public.bookings
   set host_respond_by = created_at + interval '24 hours'
 where status = 'pending_host'
   and host_respond_by is null;
