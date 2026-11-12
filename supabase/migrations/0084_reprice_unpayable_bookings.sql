-- =============================================================================
-- 0084 — Six bookings that could never be paid for
--
-- 0079 made new quotes convert into a currency Paystack will accept. These
-- six predate it:
--
--     MCH-9D4-2PT6  ZAR   confirmed       grace.wanjiru@example.com
--     MCH-TST-3FUC  EUR   confirmed       guest@demo…
--     MCH-TST-QIYE  EUR   confirmed       guest@demo…
--     MCH-7K4-2JX9  EUR   confirmed       guest@demo…
--     MCH-1J8-7VD4  GHS   pending_host    sofia.almeida@example.com
--     MCH-4K1-9SB3  USD   confirmed       guest@demo…
--
-- Every one belongs to a seeded account — the demo guest or an @example.com
-- fixture. That is what makes re-pricing them safe: nobody agreed to these
-- prices, so nothing is being changed under a real person. A real booking in
-- this state would need the guest told and asked, not silently restated, and
-- this migration deliberately cannot touch one: it is scoped to accounts
-- whose email ends @example.com or @demo.mycurrenthotel.com.
--
-- The arithmetic is 0079's, for the same reason: components converted
-- individually, totals DERIVED from them, so the money identities hold by
-- construction rather than by rounding luck.
-- =============================================================================

do $$
declare
  bk public.bookings%rowtype;
  v_rate numeric;
  v_spread int;
  v_rate_id bigint;
  v_effective numeric;
  v_accommodation bigint;
  v_breakdown jsonb;
  v_done int := 0;
begin
  for bk in
    select b.* from public.bookings b
    join auth.users u on u.id = b.guest_id
   where b.charge_currency <> 'NGN'
     and b.status in ('hold', 'pending_host', 'pending_payment', 'confirmed')
     -- Seeded accounts only. A real guest's booking is not re-priced here.
     and (u.email like '%@example.com' or u.email like '%@demo.mycurrenthotel.com')
  loop
    select f.id, f.rate, f.spread_bps
      into v_rate_id, v_rate, v_spread
      from public.fx_rates f
     where f.base = bk.charge_currency
       and f.quote = 'NGN'
     order by f.effective_at desc
     limit 1;

    if v_rate is null then
      raise notice 'skipped %: no % → NGN rate', bk.booking_ref, bk.charge_currency;
      continue;
    end if;

    v_effective := v_rate * (1 + v_spread / 10000.0);
    v_breakdown := coalesce(bk.price_breakdown, '{}'::jsonb);

    /**
     * Only breakdowns in the current shape.
     *
     * The older seeded shape has no `subtotal` key, so there is nothing to
     * convert component-by-component and deriving a total from it would
     * invent one. Those keep their money columns scaled as a whole, below.
     */
    if v_breakdown ? 'subtotal' then
      v_breakdown := jsonb_build_object(
        'subtotal',    round((v_breakdown ->> 'subtotal')::numeric * v_effective),
        'discounts',   round(coalesce((v_breakdown ->> 'discounts')::numeric, 0) * v_effective),
        'cleaning',    round(coalesce((v_breakdown ->> 'cleaning')::numeric, 0) * v_effective),
        'extra_guest', round(coalesce((v_breakdown ->> 'extra_guest')::numeric, 0) * v_effective),
        'service_fee', round(coalesce((v_breakdown ->> 'service_fee')::numeric, 0) * v_effective),
        'taxes',       round(coalesce((v_breakdown ->> 'taxes')::numeric, 0) * v_effective),
        'taxes_breakdown', coalesce(v_breakdown -> 'taxes_breakdown', '[]'::jsonb),
        'nightly', coalesce((
          select jsonb_agg(
                   jsonb_set(night, '{minor}',
                             to_jsonb(round((night ->> 'minor')::numeric * v_effective)::bigint))
                 )
            from jsonb_array_elements(coalesce(v_breakdown -> 'nightly', '[]'::jsonb)) as night
        ), '[]'::jsonb)
      );

      v_accommodation := (v_breakdown ->> 'subtotal')::bigint
                         - (v_breakdown ->> 'discounts')::bigint
                         + (v_breakdown ->> 'cleaning')::bigint
                         + (v_breakdown ->> 'extra_guest')::bigint;

      bk.total_minor := v_accommodation
                        + (v_breakdown ->> 'service_fee')::bigint
                        + (v_breakdown ->> 'taxes')::bigint;
    else
      bk.total_minor := round(bk.total_minor * v_effective);
      v_breakdown := jsonb_set(
        v_breakdown, '{taxes}',
        to_jsonb(round(coalesce((v_breakdown ->> 'taxes')::numeric, 0) * v_effective)::bigint),
        true
      );
    end if;

    bk.host_payout_minor := round(bk.host_payout_minor * v_effective);
    -- Whatever is left after the host and the tax authority, so the three
    -- always sum to the total exactly.
    bk.platform_revenue_minor := bk.total_minor
                                 - bk.host_payout_minor
                                 - coalesce((v_breakdown ->> 'taxes')::bigint, 0);

    perform set_config('app.privileged', 'on', true);

    update public.bookings set
      charge_currency = 'NGN',
      fx_rate_id = v_rate_id,
      total_minor = bk.total_minor,
      host_payout_minor = bk.host_payout_minor,
      platform_revenue_minor = bk.platform_revenue_minor,
      price_breakdown = v_breakdown
    where id = bk.id;

    perform set_config('app.privileged', 'off', true);

    v_done := v_done + 1;
    raise notice 're-priced % into NGN: %', bk.booking_ref, bk.total_minor;
  end loop;

  raise notice 'bookings re-priced: %', v_done;
end $$;
