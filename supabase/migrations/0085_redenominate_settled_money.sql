-- =============================================================================
-- 0085 — Re-pricing a booking leaves its settled money behind
--
-- 0084 converted six seeded bookings into naira and the money audit
-- immediately reported ten problems:
--
--     host credited something other than their payout      5
--     marked paid but payments do not cover the total      5
--
-- Obvious in hindsight. Five of those bookings were already PAID: a payment
-- row in euros, ledger entries in euros, a payout in euros. Changing the
-- booking's total to naira without touching any of them left every one of
-- those records describing a different transaction from the booking they
-- belong to.
--
-- This is the same mistake as 0063, in a different place: I changed one side
-- of a relationship and assumed the other side would follow. It did not then
-- and it did not now. The lesson that keeps not sticking is that money lives
-- in four tables here — bookings, payments, ledger_entries, payouts — and a
-- change to one is a change to all four or it is a bug.
--
-- The audit caught it in under a minute, which is the only reason this is a
-- follow-up migration rather than a discovery weeks from now.
--
-- WHY REWRITE RATHER THAN SCALE. Scaling each ledger entry by the exchange
-- rate would round each independently and leave the transaction unbalanced by
-- a kobo or two. The booking's columns already sum exactly — 0084 derived
-- them that way — so the entries are rewritten FROM those figures. The ledger
-- then agrees with the booking by construction.
-- =============================================================================

do $$
declare
  bk public.bookings%rowtype;
  pay public.payments%rowtype;
  v_taxes bigint;
  v_acct_psp uuid;
  v_acct_host uuid;
  v_acct_rev uuid;
  v_acct_tax uuid;
  v_done int := 0;
begin
  for bk in
    select b.* from public.bookings b
    join auth.users u on u.id = b.guest_id
   where b.charge_currency = 'NGN'
     and b.fx_rate_id is not null
     and (u.email like '%@example.com' or u.email like '%@demo.mycurrenthotel.com')
  loop
    v_taxes := coalesce((bk.price_breakdown ->> 'taxes')::bigint, 0);

    /* -------------------------------------------------------- payments -- */
    for pay in
      select * from public.payments p where p.booking_id = bk.id and p.status = 'succeeded'
    loop
      update public.payments
         set amount_minor = bk.total_minor,
             currency = 'NGN'
       where id = pay.id;
    end loop;

    /* ---------------------------------------------------------- ledger -- */
    v_acct_psp  := app.ensure_ledger_account('psp', null, 'psp_clearing', 'NGN');
    v_acct_host := app.ensure_ledger_account('host', bk.host_id, 'host_payable', 'NGN');
    v_acct_rev  := app.ensure_ledger_account('platform', null, 'platform_revenue', 'NGN');
    v_acct_tax  := app.ensure_ledger_account('tax_authority', null, 'tax_payable', 'NGN');

    /**
     * Rewritten in place, keeping each entry's transaction_id.
     *
     * Deleting and re-inserting would detach the entries from the payment
     * they document and lose the grouping that makes a transaction readable
     * later. Only the amount, currency and account move.
     */
    update public.ledger_entries e
       set amount_minor = bk.total_minor, currency = 'NGN', account_id = v_acct_psp
      from public.ledger_accounts a
     where a.id = e.account_id
       and e.booking_id = bk.id
       and e.direction = 'debit'
       and a.account_type = 'psp_clearing';

    update public.ledger_entries e
       set amount_minor = bk.host_payout_minor, currency = 'NGN', account_id = v_acct_host
      from public.ledger_accounts a
     where a.id = e.account_id
       and e.booking_id = bk.id
       and e.direction = 'credit'
       and a.account_type = 'host_payable';

    update public.ledger_entries e
       set amount_minor = bk.platform_revenue_minor, currency = 'NGN', account_id = v_acct_rev
      from public.ledger_accounts a
     where a.id = e.account_id
       and e.booking_id = bk.id
       and e.direction = 'credit'
       and a.account_type = 'platform_revenue';

    update public.ledger_entries e
       set amount_minor = v_taxes, currency = 'NGN', account_id = v_acct_tax
      from public.ledger_accounts a
     where a.id = e.account_id
       and e.booking_id = bk.id
       and e.direction = 'credit'
       and a.account_type = 'tax_payable';

    -- A tax entry that is now zero would leave the transaction unbalanced
    -- against a total that no longer includes it.
    delete from public.ledger_entries e
     using public.ledger_accounts a
     where a.id = e.account_id
       and e.booking_id = bk.id
       and a.account_type = 'tax_payable'
       and e.amount_minor = 0;

    /* --------------------------------------------------------- payouts -- */
    update public.payout_items
       set amount_minor = bk.host_payout_minor, currency = 'NGN'
     where booking_id = bk.id;

    update public.payouts po
       set amount_minor = (
             select coalesce(sum(pi.amount_minor), 0)
               from public.payout_items pi where pi.payout_id = po.id
           ),
           currency = 'NGN'
     where exists (
       select 1 from public.payout_items pi
        where pi.payout_id = po.id and pi.booking_id = bk.id
     );

    v_done := v_done + 1;
  end loop;

  raise notice 'bookings whose settled money followed the re-pricing: %', v_done;
end $$;
