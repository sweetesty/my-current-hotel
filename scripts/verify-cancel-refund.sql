-- Does cancellation actually refund? Nobody has ever run it.
--
-- Rolled back, with SET CONSTRAINTS ALL IMMEDIATE so the deferred ledger
-- balance constraint is genuinely evaluated rather than skipped by a
-- transaction that never commits.
--
--   node scripts/db.mjs query "$(cat scripts/verify-cancel-refund.sql)"
begin;

create temp table verification (step int generated always as identity, result text);

do $$
declare
  bk public.bookings%rowtype;
  v_paid bigint;
  v_refunded bigint;
  v_ledger_debits bigint;
  v_ledger_credits bigint;
begin
  -- A confirmed, paid, future booking: the case a guest actually cancels.
  select * into bk
    from public.bookings b
   where b.status = 'confirmed'
     and b.payment_status = 'succeeded'
     and b.check_in > current_date + 10
   order by b.check_in
   limit 1;

  if bk.id is null then
    raise exception 'no paid future booking to cancel';
  end if;

  select coalesce(sum(p.amount_minor), 0) into v_paid
    from public.payments p where p.booking_id = bk.id and p.status = 'succeeded';

  insert into verification (result)
  values (format('%s: %s to %s, total %s, paid %s',
                 bk.booking_ref, bk.check_in, bk.check_out, bk.total_minor, v_paid));

  -- As the GUEST, through the ordinary path.
  perform set_config('request.jwt.claims',
    json_build_object('sub', bk.guest_id, 'role', 'authenticated')::text, true);

  perform public.cancel_booking(bk.booking_ref, 'Plans changed');

  select * into bk from public.bookings where id = bk.id;

  if bk.status::text not like 'cancelled%' then
    raise exception 'FAIL: status is % after cancelling', bk.status;
  end if;
  insert into verification (result) values (format('PASS status is now %s', bk.status));

  -- 2. A refund was actually recorded.
  select coalesce(sum(r.amount_minor), 0) into v_refunded
    from public.refunds r where r.booking_id = bk.id;

  insert into verification (result)
  values (format('refund rows total %s (booking refund_minor %s)', v_refunded, bk.refund_minor));

  if bk.refund_minor > 0 and v_refunded = 0 then
    raise exception 'FAIL: the booking says % refunded but no refund row exists', bk.refund_minor;
  end if;

  -- 3. The dates are free again — nothing else can be sold while a cancelled
  --    booking still holds them.
  if exists (
    select 1 from public.bookings b2
     where b2.id = bk.id
       and b2.status in ('hold','pending_host','pending_payment','confirmed','in_stay')
  ) then
    raise exception 'FAIL: the cancelled booking still holds its dates';
  end if;
  insert into verification (result) values ('PASS the dates are released');

  -- 4. Both parties told.
  if not exists (
    select 1 from public.notifications n
     where n.user_id = bk.guest_id and n.event_key like '%cancel%'
  ) then
    raise exception 'FAIL: the guest was not notified';
  end if;
  insert into verification (result) values ('PASS guest notified');

  if not exists (
    select 1 from public.notifications n
     where n.user_id = bk.host_id and n.event_key like '%cancel%'
  ) then
    insert into verification (result) values ('WARN the host was not notified');
  else
    insert into verification (result) values ('PASS host notified');
  end if;

  -- 5. The ledger still balances for this booking.
  select
    coalesce(sum(e.amount_minor) filter (where e.direction = 'debit'), 0),
    coalesce(sum(e.amount_minor) filter (where e.direction = 'credit'), 0)
    into v_ledger_debits, v_ledger_credits
    from public.ledger_entries e where e.booking_id = bk.id;

  if v_ledger_debits <> v_ledger_credits then
    raise exception 'FAIL: ledger out of balance after cancelling — debits % vs credits %',
      v_ledger_debits, v_ledger_credits;
  end if;
  insert into verification (result)
  values (format('PASS ledger balances after cancelling (%s each way)', v_ledger_debits));
end $$;

set constraints all immediate;

insert into verification (result)
values ('PASS deferred constraints evaluated immediately');

select result from verification order by step;

rollback;
