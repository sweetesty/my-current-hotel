-- The one acceptance that happened while the function was not notifying.
--
-- MCH-8TW-BVX9 was accepted under the broken function from 0063: the dates
-- moved and a balance became payable, and nothing told the guest. 0065 fixes
-- the function; it cannot retroactively send an email for a decision that has
-- already committed. This enqueues it by hand, with the numbers taken from the
-- request row rather than retyped.
--
--   node scripts/db.mjs file scripts/backfill-change-notification.sql
do $$
declare
  bk  public.bookings%rowtype;
  req public.booking_change_requests%rowtype;
begin
  select b.* into bk from public.bookings b where b.booking_ref = 'MCH-8TW-BVX9';
  select r.* into req
    from public.booking_change_requests r
   where r.booking_id = bk.id and r.status = 'accepted'
   order by r.decided_at desc limit 1;

  if req.id is null then
    raise notice 'nothing to backfill';
    return;
  end if;

  -- Already told? enqueue_notification dedupes on the payload hash, but the
  -- in-app row does not, so check before writing a duplicate into their bell.
  if exists (
    select 1 from public.notifications
     where user_id = bk.guest_id
       and event_key = 'change_accepted'
       and params ->> 'booking_ref' = bk.booking_ref
  ) then
    raise notice 'already notified';
    return;
  end if;

  perform app.enqueue_notification(
    bk.guest_id, 'change_accepted',
    jsonb_build_object(
      'title', 'Your date change was accepted',
      'body', format(
        'Booking %s now runs %s to %s. There is a balance of %s %s to pay on your trip page.',
        bk.booking_ref, req.check_in, req.check_out,
        bk.charge_currency, round(req.delta_minor / 100.0, 2)
      ),
      'link', format('/trips/%s', bk.booking_ref),
      'booking_ref', bk.booking_ref,
      'decision', 'accepted',
      -- The dates before the move. Not derivable from the booking any more —
      -- it has already been updated — so taken from the booking_events trail
      -- and written as literals for this one row.
      'old_check_in', '2026-12-02'::date,
      'old_check_out', '2026-12-05'::date,
      'new_check_in', req.check_in,
      'new_check_out', req.check_out,
      'delta_minor', req.delta_minor,
      'new_total_minor', req.quoted_total_minor,
      'old_total_minor', req.quoted_total_minor - req.delta_minor,
      'currency', bk.charge_currency,
      'decision_note', req.decision_note
    )
  );

  raise notice 'queued for %', bk.booking_ref;
end $$;
