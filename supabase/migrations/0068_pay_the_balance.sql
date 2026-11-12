-- =============================================================================
-- 0068 — Paying the balance after a date change
--
-- Accepting a costlier change sets payment_status back to 'requires_payment'
-- and leaves the booking 'confirmed'. Nothing could act on that:
--
--   * the trip page only offers payment for status hold / pending_payment /
--     pending_host, so a confirmed booking showed no way to pay at all — the
--     guest's "Pay the balance" button led back to the page it was on;
--   * /api/payments/initialize rejects any other status outright;
--   * and it charges `booking.total_minor`, which after a change is the WHOLE
--     stay — so the one path that did exist would have taken ₦1,720,800 from
--     a guest who had already paid ₦1,476,600 and owed ₦244,200.
--
-- Settlement is the reason this needs a function of its own rather than a
-- looser status check. settle_booking_payment debits the PSP by what arrived
-- and credits the host, platform and tax authority with the booking's FULL
-- figures — correct exactly once per booking. Run it for a top-up and the
-- ledger gains a second full set of credits against a part payment, which the
-- deferred balance constraint rejects at COMMIT.
--
-- So a balance payment credits the DIFFERENCE between what the booking now
-- owes each party and what has already been credited to them for it. Those
-- differences necessarily sum to the amount being paid; the function asserts
-- that rather than assuming it.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- What is actually outstanding
-- -----------------------------------------------------------------------------
create or replace function public.booking_balance_due(p_booking_ref text)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    0,
    b.total_minor
      - coalesce((select sum(p.amount_minor) from public.payments p
                   where p.booking_id = b.id and p.status = 'succeeded'), 0)
      + coalesce((select sum(r.amount_minor) from public.refunds r
                   where r.booking_id = b.id and r.status = 'succeeded'), 0)
  )
  from public.bookings b
  where b.booking_ref = p_booking_ref
    -- RLS is bypassed by security definer, so the party check is explicit.
    and (b.guest_id = (select auth.uid())
         or b.host_id = (select auth.uid())
         or app.is_admin());
$$;

comment on function public.booking_balance_due is
  'What the guest still owes on a booking: the total, less payments that '
  'succeeded, plus refunds that went back. Zero when settled. The amount a '
  'balance payment may charge — never the total, which a changed booking has '
  'already been part-paid against.';

revoke all on function public.booking_balance_due(text) from public, anon;
grant execute on function public.booking_balance_due(text) to authenticated;

-- -----------------------------------------------------------------------------
-- Settling one
-- -----------------------------------------------------------------------------
create or replace function public.settle_booking_balance(
  p_payment_id uuid,
  p_channel text default null,
  p_paid_at timestamptz default null,
  p_provider_fee_minor bigint default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  pay public.payments;
  bk  public.bookings;
  txn uuid := gen_random_uuid();
  acct_psp uuid;
  acct_host uuid;
  acct_rev uuid;
  acct_tax uuid;
  v_payout_id uuid;

  credited_host bigint;
  credited_rev  bigint;
  credited_tax  bigint;

  owed_host bigint;
  owed_rev  bigint;
  owed_tax  bigint;

  d_host bigint;
  d_rev  bigint;
  d_tax  bigint;
begin
  select * into pay from public.payments where id = p_payment_id for update;
  if not found then
    raise exception 'payment_not_found' using errcode = 'P0002';
  end if;

  -- Idempotent, for the same reason settle_booking_payment is: a webhook can
  -- arrive twice, and the verify path can race it.
  if pay.status = 'succeeded' then
    return;
  end if;

  select * into bk from public.bookings where id = pay.booking_id for update;

  if bk.status <> 'confirmed' then
    raise exception 'a balance payment only applies to a confirmed booking, not %', bk.status
      using errcode = 'P0001';
  end if;

  /**
   * What each party has already been credited FOR THIS BOOKING.
   *
   * Read from the ledger rather than inferred from payment history: the
   * ledger is the record that has to stay balanced, so it is the only
   * trustworthy answer to "how much of this has already been apportioned".
   */
  select
    coalesce(sum(e.amount_minor) filter (where a.account_type = 'host_payable'), 0),
    coalesce(sum(e.amount_minor) filter (where a.account_type = 'platform_revenue'), 0),
    coalesce(sum(e.amount_minor) filter (where a.account_type = 'tax_payable'), 0)
  into credited_host, credited_rev, credited_tax
  from public.ledger_entries e
  join public.ledger_accounts a on a.id = e.account_id
  where e.booking_id = bk.id
    and e.direction = 'credit'
    and e.currency = pay.currency;

  owed_host := bk.host_payout_minor;
  owed_rev  := bk.platform_revenue_minor;
  owed_tax  := coalesce((bk.price_breakdown ->> 'taxes')::bigint, 0);

  d_host := owed_host - credited_host;
  d_rev  := owed_rev  - credited_rev;
  d_tax  := owed_tax  - credited_tax;

  /**
   * The apportionment must equal the money that arrived.
   *
   * If it does not, something upstream is wrong — a changed total that never
   * restated its split, or a payment for an amount nobody asked for — and
   * posting it anyway would leave the ledger describing a booking that does
   * not exist. Failing here costs one retry; a silently wrong ledger costs a
   * reconciliation.
   */
  if d_host + d_rev + d_tax <> pay.amount_minor then
    raise exception
      'balance payment % does not match what is still owed (host %, platform %, tax % = %)',
      pay.amount_minor, d_host, d_rev, d_tax, d_host + d_rev + d_tax
      using errcode = 'check_violation';
  end if;

  update public.payments
     set status = 'succeeded',
         paid_at = coalesce(p_paid_at, now()),
         channel = p_channel,
         provider_fee_minor = p_provider_fee_minor
   where id = pay.id;

  acct_psp  := app.ensure_ledger_account('psp', null, 'psp_clearing', pay.currency);
  acct_host := app.ensure_ledger_account('host', bk.host_id, 'host_payable', pay.currency);
  acct_rev  := app.ensure_ledger_account('platform', null, 'platform_revenue', pay.currency);
  acct_tax  := app.ensure_ledger_account('tax_authority', null, 'tax_payable', pay.currency);

  insert into public.ledger_entries
    (transaction_id, account_id, direction, amount_minor, currency, booking_id, payment_id, description)
  values
    (txn, acct_psp, 'debit', pay.amount_minor, pay.currency, bk.id, pay.id,
     format('Balance received for %s after a date change', bk.booking_ref));

  if d_host <> 0 then
    insert into public.ledger_entries
      (transaction_id, account_id, direction, amount_minor, currency, booking_id, payment_id, description)
    values (txn, acct_host, 'credit', d_host, pay.currency, bk.id, pay.id,
            format('Additional host earnings on %s', bk.booking_ref));
  end if;

  if d_rev <> 0 then
    insert into public.ledger_entries
      (transaction_id, account_id, direction, amount_minor, currency, booking_id, payment_id, description)
    values (txn, acct_rev, 'credit', d_rev, pay.currency, bk.id, pay.id,
            format('Additional commission on %s', bk.booking_ref));
  end if;

  if d_tax <> 0 then
    insert into public.ledger_entries
      (transaction_id, account_id, direction, amount_minor, currency, booking_id, payment_id, description)
    values (txn, acct_tax, 'credit', d_tax, pay.currency, bk.id, pay.id,
            format('Additional tax collected on %s, to remit', bk.booking_ref));
  end if;

  /**
   * The host's scheduled payout follows the booking.
   *
   * Topped up in place rather than scheduled a second time: a host expecting
   * one transfer for one stay should not have to reconcile two, and the dates
   * on the existing payout now describe the stay the guest is taking.
   */
  if d_host <> 0 then
    select pi.payout_id into v_payout_id
      from public.payout_items pi
      join public.payouts po on po.id = pi.payout_id
     where pi.booking_id = bk.id
       and po.status in ('scheduled', 'pending')
     limit 1;

    if v_payout_id is not null then
      update public.payout_items
         set amount_minor = amount_minor + d_host
       where payout_id = v_payout_id and booking_id = bk.id;

      update public.payouts
         set amount_minor = amount_minor + d_host,
             period_start = bk.check_in,
             period_end = bk.check_out
       where id = v_payout_id;
    end if;
  end if;

  -- Settled only when nothing is left outstanding; a part payment of a
  -- balance leaves the booking still requiring one.
  perform set_config('app.privileged', 'on', true);

  update public.bookings
     set payment_status = case
           when public.booking_balance_due(bk.booking_ref) = 0
             then 'succeeded'::public.payment_status
           else 'requires_payment'::public.payment_status
         end
   where id = bk.id;

  perform set_config('app.privileged', 'off', true);

  perform app.enqueue_notification(
    bk.guest_id, 'payment_succeeded',
    jsonb_build_object(
      'title', 'Balance received',
      'body', format('Your booking %s is paid in full for %s to %s.',
                     bk.booking_ref, bk.check_in, bk.check_out),
      'link', format('/bookings/%s/receipt', bk.booking_ref),
      'icon', 'payout',
      'booking_ref', bk.booking_ref
    )
  );

  insert into public.booking_events (booking_id, from_status, to_status, reason)
  values (bk.id, bk.status, bk.status, 'Balance paid after a date change')
  on conflict do nothing;
end;
$$;

comment on function public.settle_booking_balance is
  'Settles a top-up payment on an already-confirmed booking. Credits only the '
  'DIFFERENCE between what each party is now owed and what the ledger has '
  'already credited them, because settle_booking_payment''s full-amount '
  'credits are correct exactly once per booking.';

-- Service role only, exactly like settle_booking_payment: the frontend must
-- never be able to declare a payment settled.
revoke all on function public.settle_booking_balance from public, anon, authenticated;
