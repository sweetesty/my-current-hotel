-- =============================================================================
-- 0057 — Seeded bookings cannot be settled: their money does not balance
--
-- Found when a bank-transfer approval hit:
--
--     23514  ledger_out_of_balance: debits=140550 credits=120311
--
-- settle_booking_payment posts double-entry rows and the ledger's deferred
-- constraint rejects the whole transaction at COMMIT unless they balance:
--
--     debit   total_minor                                   (money received)
--     credit  host_payout_minor                             (owed to the host)
--     credit  platform_revenue_minor                        (our commission + fee)
--     credit  taxes                                         (to remit)
--
-- Every seeded booking is short on the credit side:
--
--     MCH-4K1-9SB3    total 140,550      credits 120,311       gap 20,239
--     MCH-3B8-5QW1    total 39,913,000   credits 35,738,000    gap 4,175,000
--
-- THE CONSEQUENCE IS NOT LIMITED TO TRANSFERS. Card payments settle through
-- the same function, so a Paystack payment against any seeded booking would
-- have failed in exactly the same way — at the moment the guest had already
-- been charged. The transfer work only found it first.
--
-- NOT A LIVE BUG. src/lib/pricing.ts computes:
--
--     total   = accommodation + service_fee + taxes
--     payout  = accommodation - commission
--     revenue = commission + service_fee
--
-- which reduces to payout + revenue + taxes = total exactly, and every
-- booking made through the real quote flow has a gap of zero. These rows were
-- written by an earlier revision and never re-derived.
--
-- THE REPAIR: trust `total_minor` and `host_payout_minor`, and make
-- `platform_revenue_minor` the remainder.
--
-- total is what the guest actually owes and host_payout is what the host is
-- actually owed — the two figures people have been quoted. Whatever is left
-- is ours by definition, so deriving the platform's share cannot shortchange
-- either party. Adjusting the payout instead would quietly change what a host
-- is paid for a stay already agreed.
-- =============================================================================

do $$
declare
  v_fixed integer;
begin
  /**
   * Through the privileged path, like every other write to these columns.
   *
   * 0004 freezes total_minor, host_payout_minor, platform_revenue_minor,
   * price_breakdown, refund_minor and payment_status against ordinary
   * updates — including this one, which it refused with
   * `financial_columns_are_immutable` until the flag was set. The guard was
   * right to: a migration rewriting money is exactly the kind of change that
   * should have to say so out loud.
   *
   * `true` makes it transaction-local, so it covers this repair and nothing
   * after it.
   */
  perform set_config('app.privileged', 'on', true);

  update public.bookings b
     set platform_revenue_minor =
           b.total_minor
           - b.host_payout_minor
           - coalesce((b.price_breakdown ->> 'taxes')::bigint, 0)
   where b.total_minor
         <> b.host_payout_minor
            + b.platform_revenue_minor
            + coalesce((b.price_breakdown ->> 'taxes')::bigint, 0)
     /**
      * Only where the remainder is non-negative.
      *
      * A booking whose payout alone exceeds its total is wrong in a way this
      * cannot infer — it would mean paying a host more than the guest was
      * charged. Those are left untouched and reported below rather than
      * papered over with a negative platform revenue.
      */
     and b.total_minor - b.host_payout_minor
         - coalesce((b.price_breakdown ->> 'taxes')::bigint, 0) >= 0;

  get diagnostics v_fixed = row_count;

  perform set_config('app.privileged', 'off', true);

  raise notice 'rebalanced % booking(s)', v_fixed;
end;
$$;

/**
 * A booking that still does not balance is a settlement failure waiting to
 * happen, so say so loudly at migration time rather than discovering it when
 * somebody's card is charged.
 */
do $$
declare
  v_bad integer;
begin
  select count(*) into v_bad
    from public.bookings b
   where b.total_minor
         <> b.host_payout_minor
            + b.platform_revenue_minor
            + coalesce((b.price_breakdown ->> 'taxes')::bigint, 0);

  if v_bad > 0 then
    raise warning
      'ALSO: % booking(s) still do not balance and cannot be settled. '
      'Their host_payout exceeds the total — inspect them by hand.', v_bad;
  else
    raise notice 'every booking now balances';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Stop it recurring.
-- -----------------------------------------------------------------------------
/**
 * A CHECK constraint, so an unbalanced booking cannot be written again.
 *
 * NOT VALID would skip the existing rows; they are repaired above, so this
 * validates them too and fails the migration if anything was missed. Better
 * to fail here than to let a row through that the ledger will reject later,
 * mid-payment.
 *
 * It encodes the accounting identity the ledger already enforces, one layer
 * earlier — at the point the numbers are written rather than the point money
 * moves.
 */
alter table public.bookings
  drop constraint if exists bookings_money_balances;

alter table public.bookings
  add constraint bookings_money_balances
  check (
    total_minor
    = host_payout_minor
      + platform_revenue_minor
      + coalesce((price_breakdown ->> 'taxes')::bigint, 0)
  );

comment on constraint bookings_money_balances on public.bookings is
  'What the guest pays must equal what the host is owed plus platform revenue '
  'plus tax to remit. The ledger enforces the same identity at settlement; '
  'this catches it at write time, before anybody is charged.';
