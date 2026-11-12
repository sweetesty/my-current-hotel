-- =============================================================================
-- 0069 — settle_booking_balance must not ask "who is calling?"
--
-- 0068 decided whether a booking was fully paid by calling
-- booking_balance_due(), which ends with a party check:
--
--     and (b.guest_id = auth.uid() or b.host_id = auth.uid() or app.is_admin())
--
-- Correct for the trip page, wrong here. Settlement runs from the Paystack
-- webhook, where there IS no caller — auth.uid() is null, the row is filtered
-- out, the function returns NULL, and
--
--     case when null = 0 then 'succeeded' else 'requires_payment' end
--
-- takes the else branch every time. A guest would have paid their balance in
-- full and the booking would have gone on saying they owed it, with no error
-- anywhere: the ledger would be right and the status wrong.
--
-- Caught in verification rather than in production, which is the only reason
-- this reads as a footnote instead of a support queue.
--
-- The fix is to compute what remains inline. A settlement function has no
-- business consulting a view of the world built for a signed-in user.
-- =============================================================================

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

  d_host bigint;
  d_rev  bigint;
  d_tax  bigint;

  v_remaining bigint;
begin
  select * into pay from public.payments where id = p_payment_id for update;
  if not found then
    raise exception 'payment_not_found' using errcode = 'P0002';
  end if;

  if pay.status = 'succeeded' then
    return;
  end if;

  select * into bk from public.bookings where id = pay.booking_id for update;

  if bk.status <> 'confirmed' then
    raise exception 'a balance payment only applies to a confirmed booking, not %', bk.status
      using errcode = 'P0001';
  end if;

  -- What each party has already been credited for this booking. The ledger is
  -- the record that must stay balanced, so it is the only trustworthy source.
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

  d_host := bk.host_payout_minor - credited_host;
  d_rev  := bk.platform_revenue_minor - credited_rev;
  d_tax  := coalesce((bk.price_breakdown ->> 'taxes')::bigint, 0) - credited_tax;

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

  -- The host's scheduled payout follows the booking: topped up in place, so a
  -- host expecting one transfer for one stay does not get two.
  if d_host <> 0 then
    select pi.payout_id into v_payout_id
      from public.payout_items pi
      join public.payouts po on po.id = pi.payout_id
     where pi.booking_id = bk.id
       -- Only a payout that has not left yet. 'on_hold' counts: it is still
       -- ours to adjust. Anything processing, paid or failed must not be
       -- quietly rewritten under the host.
       and po.status in ('scheduled', 'on_hold')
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

  /**
   * What is left, computed here rather than asked of booking_balance_due.
   *
   * See the note at the top: that function answers for a SIGNED-IN party, and
   * settlement has no party. Same arithmetic, no auth.uid().
   */
  v_remaining := bk.total_minor
    - coalesce((select sum(p.amount_minor) from public.payments p
                 where p.booking_id = bk.id and p.status = 'succeeded'), 0)
    + coalesce((select sum(r.amount_minor) from public.refunds r
                 where r.booking_id = bk.id and r.status = 'succeeded'), 0);

  perform set_config('app.privileged', 'on', true);

  update public.bookings
     set payment_status = case
           when v_remaining <= 0 then 'succeeded'::public.payment_status
           else 'requires_payment'::public.payment_status
         end
   where id = bk.id;

  perform set_config('app.privileged', 'off', true);

  perform app.enqueue_notification(
    bk.guest_id, 'payment_succeeded',
    jsonb_build_object(
      'title', case when v_remaining <= 0 then 'Balance received' else 'Part payment received' end,
      'body', case
        when v_remaining <= 0 then format(
          'Your booking %s is paid in full for %s to %s.',
          bk.booking_ref, bk.check_in, bk.check_out)
        else format(
          'Thank you. %s %s is still outstanding on booking %s.',
          bk.charge_currency, round(v_remaining / 100.0, 2), bk.booking_ref)
      end,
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

revoke all on function public.settle_booking_balance from public, anon, authenticated;
