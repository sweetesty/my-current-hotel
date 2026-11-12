-- =============================================================================
-- 0079 — Listings priced in anything but naira could not be paid for
--
--     "We could not start the payment. Our payment provider didn't respond."
--
-- Paystack responded instantly:
--
--     {"status":false,"message":"Currency not supported by merchant"}
--
-- Probed against the live key, this integration accepts NGN and refuses GHS,
-- ZAR, KES and USD. Eleven of the catalogue's bookings are priced in EUR, USD,
-- GHS or ZAR, and every one of them was unpayable — the guest reached
-- checkout, pressed pay, and was told the provider was down.
--
-- The schema anticipated this. booking_quotes and bookings both carry
-- listing_currency AND charge_currency, plus fx_rate_id, precisely so a stay
-- can be PRICED in one currency and COLLECTED in another. Nothing ever used
-- it: both columns were set to the property's currency, and fx_rates was
-- empty.
--
-- THE CONVERSION HAPPENS AT QUOTE TIME, not at payment time.
--
-- Converting when the guest pays would leave a booking whose money columns
-- are euros and whose payment is naira — and settle_booking_payment credits
-- the host, the platform and the tax authority from the BOOKING's columns
-- while debiting the PSP by the PAYMENT's amount. Those would be different
-- currencies and different numbers, and the deferred ledger constraint would
-- reject every settlement. One booking, one currency, decided before anybody
-- is quoted anything.
--
-- Done as a trigger on booking_quotes rather than by editing create_quote.
-- That function is 6KB and 0063 is what happens when I rewrite one of those
-- from memory. A trigger also catches any other path that inserts a quote.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Rates
--
-- Indicative mid-market rates with a spread, stamped today. Real integrations
-- refresh these from a provider; what matters here is that the row exists and
-- carries its own spread, so a quote records WHICH rate it used and a dispute
-- months later can be answered.
-- -----------------------------------------------------------------------------
insert into public.fx_rates (base, quote, rate, spread_bps, source, effective_at)
select * from (values
  ('USD', 'NGN', 1580.0000, 150, 'seed', now()),
  ('EUR', 'NGN', 1710.0000, 150, 'seed', now()),
  ('GBP', 'NGN', 2010.0000, 150, 'seed', now()),
  ('GHS', 'NGN',  105.0000, 150, 'seed', now()),
  ('ZAR', 'NGN',   86.0000, 150, 'seed', now()),
  ('KES', 'NGN',   12.2000, 150, 'seed', now())
) as v(base, quote, rate, spread_bps, source, effective_at)
where not exists (
  select 1 from public.fx_rates f where f.base = v.base and f.quote = v.quote
);

-- -----------------------------------------------------------------------------
-- Which currencies we can actually collect
--
-- A table rather than a constant so enabling a currency on the Paystack
-- dashboard is matched by one row here, not a deploy. The application reads
-- the same list through PAYSTACK_CURRENCIES.
-- -----------------------------------------------------------------------------
create table if not exists public.chargeable_currencies (
  currency char(3) primary key,
  note text,
  added_at timestamptz not null default now()
);

insert into public.chargeable_currencies (currency, note)
values ('NGN', 'The only currency enabled on the Paystack integration.')
on conflict (currency) do nothing;

alter table public.chargeable_currencies enable row level security;

-- Readable by anyone signed in: it is configuration, not data about a person.
drop policy if exists chargeable_read on public.chargeable_currencies;
create policy chargeable_read on public.chargeable_currencies
  for select to authenticated using (true);

grant select on public.chargeable_currencies to authenticated;

-- -----------------------------------------------------------------------------
-- The conversion
-- -----------------------------------------------------------------------------
create or replace function app.quote_to_chargeable_currency()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target char(3);
  v_rate numeric;
  v_spread int;
  v_rate_id bigint;
  v_effective numeric;
  v_accommodation bigint;
begin
  -- Already chargeable: nothing to do, and the common case.
  if exists (
    select 1 from public.chargeable_currencies c where c.currency = new.listing_currency
  ) then
    return new;
  end if;

  /**
   * One target, deliberately.
   *
   * With several chargeable currencies this would need a rule for picking
   * between them. There is exactly one, so the rule is "that one" — and when
   * a second is enabled, this is where the choice belongs.
   */
  select c.currency into v_target from public.chargeable_currencies c limit 1;

  if v_target is null then
    -- No chargeable currency configured at all. Leave the quote alone rather
    -- than inventing a conversion; checkout will refuse it with a clear
    -- message, which is better than a wrong price.
    return new;
  end if;

  select f.id, f.rate, f.spread_bps
    into v_rate_id, v_rate, v_spread
    from public.fx_rates f
   where f.base = new.listing_currency
     and f.quote = v_target
   order by f.effective_at desc
   limit 1;

  if v_rate is null then
    raise exception 'no exchange rate from % to %', new.listing_currency, v_target
      using errcode = 'P0001';
  end if;

  /**
   * The spread is applied AGAINST the guest, which is the honest direction.
   *
   * We are buying naira with euros at a rate we do not control and settling
   * days later. A quote at the mid-market rate would systematically
   * under-collect, and the shortfall would come out of the host's payout.
   */
  v_effective := v_rate * (1 + v_spread / 10000.0);

  new.charge_currency := v_target;
  new.fx_rate_id := v_rate_id;

  -- Components first.
  new.subtotal_minor         := round(new.subtotal_minor * v_effective);
  new.discounts_minor        := round(new.discounts_minor * v_effective);
  new.cleaning_fee_minor     := round(new.cleaning_fee_minor * v_effective);
  new.extra_guest_fee_minor  := round(new.extra_guest_fee_minor * v_effective);
  new.service_fee_minor      := round(new.service_fee_minor * v_effective);
  new.taxes_minor            := round(new.taxes_minor * v_effective);

  /**
   * Totals DERIVED from the converted components, never converted themselves.
   *
   * Rounding each of six numbers independently and then rounding their
   * original sum gives two answers that differ by a few kobo — and those few
   * kobo are exactly what bookings_money_balances and the ledger's deferred
   * balance constraint refuse. Deriving guarantees the identity holds by
   * construction rather than by luck.
   */
  v_accommodation := new.subtotal_minor - new.discounts_minor
                     + new.cleaning_fee_minor + new.extra_guest_fee_minor;

  new.total_minor := v_accommodation + new.service_fee_minor + new.taxes_minor;

  -- The host's share converts; ours is whatever is left after tax, so the
  -- three always sum to the total exactly.
  new.host_payout_minor := round(new.host_payout_minor * v_effective);
  new.platform_revenue_minor :=
    new.total_minor - new.host_payout_minor - new.taxes_minor;

  /**
   * The nightly rows are what the guest sees itemised, so they move too.
   *
   * Left in the listing currency they would make the breakdown read as a
   * different stay from the one being charged — the exact failure 0066 fixed
   * for date changes.
   */
  if new.nightly_breakdown is not null then
    select jsonb_agg(
             jsonb_set(night, '{minor}',
                       to_jsonb(round((night ->> 'minor')::numeric * v_effective)::bigint))
           )
      into new.nightly_breakdown
      from jsonb_array_elements(new.nightly_breakdown) as night;
  end if;

  return new;
end;
$$;

drop trigger if exists quote_to_chargeable_currency on public.booking_quotes;
create trigger quote_to_chargeable_currency
  before insert on public.booking_quotes
  for each row execute function app.quote_to_chargeable_currency();

comment on function app.quote_to_chargeable_currency is
  'Converts a quote priced in a currency the PSP cannot collect into one it '
  'can, recording the fx_rate_id used. Totals are derived from the converted '
  'components so the money identity survives rounding.';
