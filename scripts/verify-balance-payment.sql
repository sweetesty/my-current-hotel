-- Proves a balance payment after a date change settles correctly (0068/0069).
--
-- Rolled back, but with SET CONSTRAINTS ALL IMMEDIATE before the check so the
-- deferred ledger balance constraint is actually evaluated — a deferred
-- constraint in a transaction that never commits is never tested, and testing
-- it is the entire point here.
--
--   node scripts/db.mjs query "$(cat scripts/verify-balance-payment.sql)"
begin;

create temp table verification (step int generated always as identity, result text);

do $$
declare
  bk public.bookings%rowtype;
  v_payment_id uuid;
  v_due bigint;
  v_host_before bigint;
  v_host_after bigint;
  v_payout_before bigint;
  v_payout_after bigint;
begin
  select * into bk from public.bookings where booking_ref = 'MCH-8TW-BVX9';

  -- What the guest still owes, by the same arithmetic the route charges.
  v_due := bk.total_minor
    - coalesce((select sum(p.amount_minor) from public.payments p
                 where p.booking_id = bk.id and p.status = 'succeeded'), 0);

  insert into verification (result)
  values (format('%s: total %s, outstanding %s', bk.booking_ref, bk.total_minor, v_due));

  if v_due <= 0 then
    raise exception 'nothing outstanding to test with';
  end if;

  select coalesce(sum(e.amount_minor), 0) into v_host_before
    from public.ledger_entries e
    join public.ledger_accounts a on a.id = e.account_id
   where e.booking_id = bk.id and e.direction = 'credit' and a.account_type = 'host_payable';

  select coalesce(sum(pi.amount_minor), 0) into v_payout_before
    from public.payout_items pi where pi.booking_id = bk.id;

  -- The payment row the initialize route would create, for the BALANCE.
  insert into public.payments (booking_id, provider, provider_reference, status, amount_minor, currency)
  values (bk.id, 'paystack', 'MCH-VERIFY-BALANCE-' || substr(gen_random_uuid()::text, 1, 8),
          'requires_payment', v_due, bk.charge_currency)
  returning id into v_payment_id;

  perform public.settle_booking_balance(v_payment_id, 'card', now(), 0);

  -- 1. The booking is now paid in full.
  select * into bk from public.bookings where id = bk.id;
  if bk.payment_status <> 'succeeded' then
    raise exception 'FAIL: payment_status is % after the balance was paid', bk.payment_status;
  end if;
  insert into verification (result) values ('PASS booking reads as paid in full');

  -- 2. The host was credited the DIFFERENCE, not a second full amount.
  select coalesce(sum(e.amount_minor), 0) into v_host_after
    from public.ledger_entries e
    join public.ledger_accounts a on a.id = e.account_id
   where e.booking_id = bk.id and e.direction = 'credit' and a.account_type = 'host_payable';

  if v_host_after <> bk.host_payout_minor then
    raise exception 'FAIL: host credited % in total but is owed %',
      v_host_after, bk.host_payout_minor;
  end if;
  insert into verification (result)
  values (format('PASS host credited %s in total (was %s, owed %s) — the difference, not a second full credit',
                 v_host_after, v_host_before, bk.host_payout_minor));

  -- 3. The payout was topped up in place rather than duplicated.
  select coalesce(sum(pi.amount_minor), 0) into v_payout_after
    from public.payout_items pi where pi.booking_id = bk.id;

  if v_payout_after <> bk.host_payout_minor then
    raise exception 'FAIL: payout items total % but the host is owed %',
      v_payout_after, bk.host_payout_minor;
  end if;

  if (select count(*) from public.payout_items where booking_id = bk.id) <> 1 then
    raise exception 'FAIL: the stay has more than one payout item';
  end if;
  insert into verification (result)
  values (format('PASS one payout item, topped up from %s to %s', v_payout_before, v_payout_after));

  -- 4. Nothing is outstanding now.
  if bk.total_minor - (select sum(p.amount_minor) from public.payments p
                        where p.booking_id = bk.id and p.status = 'succeeded') <> 0 then
    raise exception 'FAIL: payments do not add up to the total';
  end if;
  insert into verification (result) values ('PASS payments now sum exactly to the booking total');

  -- 5. The guest was told.
  if not exists (
    select 1 from public.notification_outbox
     where user_id = bk.guest_id and event_key = 'payment_succeeded'
       and payload ->> 'booking_ref' = bk.booking_ref
  ) then
    raise exception 'FAIL: the guest was not notified that the balance landed';
  end if;
  insert into verification (result) values ('PASS guest notified that the balance was received');
end $$;

-- 6. THE LEDGER. Forces the deferred balance constraint to evaluate now,
--    inside the transaction, instead of at a COMMIT that never comes.
set constraints all immediate;

insert into verification (result)
values ('PASS ledger balances (deferred constraint evaluated immediately)');

select result from verification order by step;

rollback;
