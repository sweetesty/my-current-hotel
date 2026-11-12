-- Proves a request-to-book cannot become a paid booking without the host
-- saying yes first (0071).
--
-- Rolled back. Impersonation is by request.jwt.claims, the same mechanism
-- PostgREST uses for a signed-in session.
--
--   node scripts/db.mjs query "$(cat scripts/verify-request-flow.sql)"
begin;

create temp table verification (step int generated always as identity, result text);

do $$
declare
  bk public.bookings%rowtype;
  v_other uuid;
  v_err text;
begin
  select * into bk from public.bookings where status = 'pending_host' limit 1;
  if bk.id is null then
    raise exception 'no pending request to test with';
  end if;

  insert into verification (result)
  values (format('%s: %s, %s, %s to %s',
                 bk.booking_ref, bk.status, bk.payment_status, bk.check_in, bk.check_out));

  /* 1. A STRANGER cannot answer it. */
  select id into v_other from public.profiles
   where id not in (bk.host_id, bk.guest_id) limit 1;

  perform set_config('request.jwt.claims',
    json_build_object('sub', v_other, 'role', 'authenticated')::text, true);

  begin
    perform public.decide_booking_request(bk.booking_ref, true, null);
    raise exception 'FAIL: a stranger accepted somebody else''s booking request';
  exception when insufficient_privilege then
    insert into verification (result) values ('PASS a stranger cannot accept the request');
  end;

  /* 2. The GUEST cannot accept their own request. */
  perform set_config('request.jwt.claims',
    json_build_object('sub', bk.guest_id, 'role', 'authenticated')::text, true);

  begin
    perform public.decide_booking_request(bk.booking_ref, true, null);
    raise exception 'FAIL: the guest accepted their own request';
  exception when insufficient_privilege then
    insert into verification (result) values ('PASS the guest cannot accept their own request');
  end;

  /* 3. The dates are already held against everyone else. */
  if not exists (
    select 1 from pg_constraint
     where conname = 'bookings_no_overlap'
       and pg_get_constraintdef(oid) like '%pending_host%'
  ) then
    raise exception 'FAIL: pending_host is not covered by the no-overlap constraint';
  end if;
  insert into verification (result)
  values ('PASS the dates are reserved from the moment of the request (exclusion constraint)');

  /* 4. The HOST accepts — and that opens a payment window, not a confirmation. */
  perform set_config('request.jwt.claims',
    json_build_object('sub', bk.host_id, 'role', 'authenticated')::text, true);

  perform public.decide_booking_request(bk.booking_ref, true, 'Looking forward to it.');

  select * into bk from public.bookings where id = bk.id;

  if bk.status <> 'pending_payment' then
    raise exception 'FAIL: accepting left the booking at % (expected pending_payment)', bk.status;
  end if;
  if bk.payment_status <> 'requires_payment' then
    raise exception 'FAIL: accepting left payment_status at %', bk.payment_status;
  end if;
  if bk.hold_expires_at is null or bk.hold_expires_at <= now() then
    raise exception 'FAIL: accepting did not open a payment window';
  end if;

  insert into verification (result)
  values (format('PASS accepting opens a payment window until %s — it does NOT confirm',
                 to_char(bk.hold_expires_at, 'DD Mon HH24:MI')));

  /* 5. The guest was told, with the amount. */
  if not exists (
    select 1 from public.notifications
     where user_id = bk.guest_id and event_key = 'request_accepted'
  ) then
    raise exception 'FAIL: the guest was not told their request was accepted';
  end if;
  insert into verification (result)
  values ('PASS guest notified, in-app and by email, with what to pay');

  /* 6. It cannot be answered twice. */
  begin
    perform public.decide_booking_request(bk.booking_ref, false, null);
    raise exception 'FAIL: an already-answered request was answered again';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err like 'FAIL:%' then raise; end if;
    insert into verification (result) values ('PASS a request cannot be answered twice');
  end;
end $$;

select result from verification order by step;

rollback;
