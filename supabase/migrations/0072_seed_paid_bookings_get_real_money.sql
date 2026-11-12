-- =============================================================================
-- 0072 — Seeded "paid" bookings had no money behind them
--
-- Sixteen bookings read payment_status = 'succeeded' with no payment row, no
-- ledger entry and no payout. The seed script set a status and stopped there,
-- so the demo dataset claimed sixteen paid stays that the books have never
-- heard of. A host opening their earnings sees stays with no payout against
-- them; the ledger does not mention a naira of it.
--
-- WHY BACKFILL RATHER THAN DELETE. Deleting the bookings would be the literal
-- reading of "remove the demo data", and it would also delete EIGHT PUBLISHED
-- REVIEWS that hang off them — the ratings and review counts on the listings
-- they belong to. The demo content is worth keeping; what is not worth
-- keeping is the claim that money moved when nothing did. So the fake STATE
-- is removed by making it true, not by deleting the stays somebody wrote
-- reviews about.
--
-- These are fixtures, so the payments are labelled as such: provider 'seed'
-- and a reference that says so. Nobody reading the books later should mistake
-- demo money for real money — which is exactly the mistake the current state
-- invites.
-- =============================================================================

do $$
declare
  bk public.bookings%rowtype;
  v_payment_id uuid;
  v_payout_id uuid;
  v_taxes bigint;
  v_txn uuid;
  acct_psp uuid;
  acct_host uuid;
  acct_rev uuid;
  acct_tax uuid;
  v_done int := 0;
begin
  for bk in
    select b.* from public.bookings b
     where b.payment_status = 'succeeded'
       and not exists (
         select 1 from public.payments p
          where p.booking_id = b.id and p.status = 'succeeded'
       )
  loop
    v_taxes := coalesce((bk.price_breakdown ->> 'taxes')::bigint, 0);

    /**
     * The identity has to hold before anything is written.
     *
     * 0057's constraint means total = payout + revenue + taxes on every
     * booking, so the credits below necessarily equal the debit. Checking
     * anyway: a ledger entry that does not balance takes the whole migration
     * down at COMMIT with a message pointing at the constraint rather than at
     * the row, and finding it afterwards is far more work than refusing now.
     */
    if bk.total_minor <> bk.host_payout_minor + bk.platform_revenue_minor + v_taxes then
      raise notice 'skipped %: % <> % + % + %',
        bk.booking_ref, bk.total_minor, bk.host_payout_minor, bk.platform_revenue_minor, v_taxes;
      continue;
    end if;

    insert into public.payments (
      booking_id, provider, provider_reference, status,
      amount_minor, currency, channel, paid_at
    )
    values (
      bk.id,
      'seed',
      'SEED-' || bk.booking_ref,
      'succeeded',
      bk.total_minor,
      bk.charge_currency,
      'card',
      coalesce(bk.confirmed_at, bk.created_at)
    )
    returning id into v_payment_id;

    v_txn := gen_random_uuid();

    acct_psp  := app.ensure_ledger_account('psp', null, 'psp_clearing', bk.charge_currency);
    acct_host := app.ensure_ledger_account('host', bk.host_id, 'host_payable', bk.charge_currency);
    acct_rev  := app.ensure_ledger_account('platform', null, 'platform_revenue', bk.charge_currency);
    acct_tax  := app.ensure_ledger_account('tax_authority', null, 'tax_payable', bk.charge_currency);

    insert into public.ledger_entries
      (transaction_id, account_id, direction, amount_minor, currency, booking_id, payment_id, description)
    values
      (v_txn, acct_psp, 'debit', bk.total_minor, bk.charge_currency, bk.id, v_payment_id,
       format('Seeded guest payment for %s', bk.booking_ref)),
      (v_txn, acct_host, 'credit', bk.host_payout_minor, bk.charge_currency, bk.id, v_payment_id,
       format('Host earnings owed for %s', bk.booking_ref)),
      (v_txn, acct_rev, 'credit', bk.platform_revenue_minor, bk.charge_currency, bk.id, v_payment_id,
       format('Commission and service fee on %s', bk.booking_ref));

    if v_taxes > 0 then
      insert into public.ledger_entries
        (transaction_id, account_id, direction, amount_minor, currency, booking_id, payment_id, description)
      values
        (v_txn, acct_tax, 'credit', v_taxes, bk.charge_currency, bk.id, v_payment_id,
         format('Tax collected on %s, to remit', bk.booking_ref));
    end if;

    /**
     * The payout, in the state the stay's own timeline implies.
     *
     * A stay that finished months ago with a payout still sitting at
     * 'scheduled' would be its own kind of lie — a host would see money
     * permanently pending for a guest who checked out in July.
     */
    insert into public.payouts (
      reference, host_id, payout_account_id, status,
      amount_minor, currency, period_start, period_end, scheduled_for
    )
    values (
      'MCH-PO-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
      bk.host_id,
      (select id from public.payout_accounts where host_id = bk.host_id and is_default limit 1),
      case when bk.check_out < current_date then 'paid'::public.payout_status
           else 'scheduled'::public.payout_status end,
      bk.host_payout_minor,
      bk.charge_currency,
      bk.check_in,
      bk.check_out,
      bk.check_in::timestamptz + interval '24 hours'
    )
    returning id into v_payout_id;

    insert into public.payout_items (payout_id, booking_id, amount_minor, currency)
    values (v_payout_id, bk.id, bk.host_payout_minor, bk.charge_currency);

    v_done := v_done + 1;
  end loop;

  raise notice 'seeded bookings given real money: %', v_done;
end $$;
