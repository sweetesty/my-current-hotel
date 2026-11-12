-- Proves decide_booking_change tells the guest (0065).
--
-- Runs inside a transaction that is ROLLED BACK, so it exercises the real
-- function against real rows without leaving a decision behind. auth.uid()
-- reads request.jwt.claims, so impersonating a user is a matter of setting
-- that claim — the same thing PostgREST does for a signed-in session.
--
-- Results are collected into a temp table rather than RAISE NOTICE, because
-- the management API returns result sets and discards notices.
--
--   node scripts/db.mjs file scripts/verify-change-notifies.sql
begin;

create temp table verification (step int generated always as identity, result text);

do $$
declare
  bk       public.bookings%rowtype;
  v_req_id uuid;
  v_notif  record;
  v_mail   record;
  v_emails int;
  v_delta  bigint;
begin
  -- A confirmed booking far enough ahead that moving it is plausible.
  select * into bk
    from public.bookings
   where status = 'confirmed'
     and check_in > current_date + 20
   order by check_in
   limit 1;

  if bk.id is null then
    raise exception 'no confirmed future booking to test with';
  end if;

  insert into verification (result)
  values (format('booking %s, %s to %s, total %s',
                 bk.booking_ref, bk.check_in, bk.check_out, bk.total_minor));

  -- Impersonate the GUEST to raise the request. One day later and one night
  -- longer, so the change definitely costs MORE and the balance path runs.
  perform set_config('request.jwt.claims',
    json_build_object('sub', bk.guest_id, 'role', 'authenticated')::text, true);

  select (public.request_booking_change(
            bk.booking_ref,
            (bk.check_in + 1)::date,
            (bk.check_out + 2)::date,
            bk.adults,
            bk.children,
            'Verification run'
          )).id
    into v_req_id;

  -- Impersonate the HOST and accept it.
  perform set_config('request.jwt.claims',
    json_build_object('sub', bk.host_id, 'role', 'authenticated')::text, true);

  perform public.decide_booking_change(v_req_id, true, 'Happy to move you.');

  -- 1. An in-app notification, to the GUEST.
  select * into v_notif
    from public.notifications
   where user_id = bk.guest_id and event_key = 'change_accepted'
   order by created_at desc limit 1;

  if v_notif.id is null then
    raise exception 'FAIL: no in-app notification for the guest';
  end if;
  insert into verification (result) values (format('PASS in-app: %s', v_notif.title));
  insert into verification (result) values (format('             %s', v_notif.body));

  -- 2. An EMAIL queued, to the guest.
  select count(*) into v_emails
    from public.notification_outbox
   where user_id = bk.guest_id and event_key = 'change_accepted' and channel = 'email';

  if v_emails = 0 then
    raise exception 'FAIL: no email queued for the guest';
  end if;
  insert into verification (result) values (format('PASS email queued (%s row)', v_emails));

  -- 3. The payload carries the numbers the receipt needs.
  select * into v_mail
    from public.notification_outbox
   where user_id = bk.guest_id and event_key = 'change_accepted' and channel = 'email'
   order by created_at desc limit 1;

  if v_mail.payload ->> 'delta_minor' is null
     or v_mail.payload ->> 'old_total_minor' is null
     or v_mail.payload ->> 'new_total_minor' is null
     or v_mail.payload ->> 'old_check_in' is null
     or v_mail.payload ->> 'new_check_in' is null
     or v_mail.payload ->> 'currency' is null then
    raise exception 'FAIL: payload is missing receipt fields: %', v_mail.payload;
  end if;

  v_delta := (v_mail.payload ->> 'delta_minor')::bigint;

  insert into verification (result)
  values (format('PASS payload: was %s to %s (%s), now %s to %s (%s), delta %s %s',
    v_mail.payload ->> 'old_check_in', v_mail.payload ->> 'old_check_out',
    v_mail.payload ->> 'old_total_minor',
    v_mail.payload ->> 'new_check_in', v_mail.payload ->> 'new_check_out',
    v_mail.payload ->> 'new_total_minor',
    v_mail.payload ->> 'currency', v_delta));

  -- The before-and-after in the email must actually subtract correctly.
  if (v_mail.payload ->> 'new_total_minor')::bigint
     - (v_mail.payload ->> 'old_total_minor')::bigint <> v_delta then
    raise exception 'FAIL: the receipt arithmetic does not hold';
  end if;
  insert into verification (result)
  values ('PASS receipt arithmetic: new total - old total = the difference shown');

  -- 4. Owing more leaves the booking PAYABLE rather than silently charged.
  select * into bk from public.bookings where id = bk.id;

  if v_delta > 0 then
    if bk.payment_status <> 'requires_payment' then
      raise exception 'FAIL: a costlier change left payment_status at %', bk.payment_status;
    end if;
    insert into verification (result)
    values ('PASS balance owed → requires_payment (collected on the trip page, not at the property)');
  else
    insert into verification (result)
    values (format('PASS no balance owed; payment_status left at %s', bk.payment_status));
  end if;

  -- 5. The money identity still holds after the move.
  if bk.total_minor <> bk.host_payout_minor + bk.platform_revenue_minor
                        + coalesce((bk.price_breakdown ->> 'taxes')::bigint, 0) then
    raise exception 'FAIL: money columns do not balance after the move';
  end if;
  insert into verification (result)
  values (format('PASS money balances: %s = %s payout + %s revenue + %s tax',
    bk.total_minor, bk.host_payout_minor, bk.platform_revenue_minor,
    bk.price_breakdown ->> 'taxes'));

  -- 5b. The ITEMISED price a guest can add up must equal what they are
  --     charged, and the nightly rows must describe the new dates (0066/0067).
  if (coalesce((bk.price_breakdown ->> 'subtotal')::bigint, 0)
      - coalesce((bk.price_breakdown ->> 'discounts')::bigint, 0)
      + coalesce((bk.price_breakdown ->> 'cleaning')::bigint, 0)
      + coalesce((bk.price_breakdown ->> 'extra_guest')::bigint, 0)
      + coalesce((bk.price_breakdown ->> 'service_fee')::bigint, 0)
      + coalesce((bk.price_breakdown ->> 'taxes')::bigint, 0)) <> bk.total_minor then
    raise exception 'FAIL: the itemised lines do not sum to the total shown';
  end if;

  if (bk.price_breakdown -> 'nightly' -> 0 ->> 'date')::date <> bk.check_in then
    raise exception 'FAIL: nightly rows still describe the old dates (first row %, check-in %)',
      bk.price_breakdown -> 'nightly' -> 0 ->> 'date', bk.check_in;
  end if;

  insert into verification (result)
  values (format('PASS itemisation restated: %s nights from %s, lines sum to %s',
    jsonb_array_length(bk.price_breakdown -> 'nightly'),
    bk.price_breakdown -> 'nightly' -> 0 ->> 'date',
    bk.total_minor));

  -- 6. A DECLINE must notify too, and change nothing.
  perform set_config('request.jwt.claims',
    json_build_object('sub', bk.guest_id, 'role', 'authenticated')::text, true);

  select (public.request_booking_change(
            bk.booking_ref,
            (bk.check_in + 5)::date,
            (bk.check_out + 5)::date,
            bk.adults, bk.children, 'Second run'
          )).id
    into v_req_id;

  perform set_config('request.jwt.claims',
    json_build_object('sub', bk.host_id, 'role', 'authenticated')::text, true);

  perform public.decide_booking_change(v_req_id, false, 'Booked that week, sorry.');

  if not exists (
    select 1 from public.notifications
     where user_id = bk.guest_id and event_key = 'change_declined'
  ) then
    raise exception 'FAIL: a decline told the guest nothing';
  end if;
  insert into verification (result) values ('PASS decline notifies the guest too');
end $$;

select result from verification order by step;

rollback;
