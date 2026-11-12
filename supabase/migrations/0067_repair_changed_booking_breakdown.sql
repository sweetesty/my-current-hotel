-- =============================================================================
-- 0067 — Repairing the one booking whose itemised price does not add up
--
-- 0066 stops this happening again. It cannot fix MCH-8TW-BVX9, which was
-- already accepted under the old function and still carries nightly rows for
-- 2–4 December while the guest is staying 3–6 December:
--
--     subtotal      1,320,000   ← three old nights
--     cleaning         60,000
--     service fee      96,600   ← 7% of the old subtotal
--     taxes           180,000   ← patched in by 0063
--     ─────────────────────────
--     shown            1,656,600
--     charged          1,720,800   ← ₦64,200 unexplained
--
-- Re-priced through create_quote for the dates the booking actually has, so
-- the lines come from the pricing engine rather than from me arranging
-- numbers until they sum. The totals the guest agreed to are NOT touched:
-- only the itemisation is restated, and the restatement is rejected unless it
-- sums to the total already on the booking.
--
-- Scoped to bookings whose breakdown genuinely disagrees with their total, so
-- re-running this is a no-op once they agree.
-- =============================================================================

do $$
declare
  bk public.bookings%rowtype;
  q  public.booking_quotes%rowtype;
  v_breakdown jsonb;
  v_sum bigint;
  v_fixed int := 0;
begin
  for bk in
    select * from public.bookings b
     -- Only the current breakdown shape: seeded fixtures use an older one
     -- with no `subtotal` key, and re-pricing those is not this migration's
     -- business.
     where b.price_breakdown ->> 'subtotal' is not null
       -- create_quote refuses to price the past, so a stay already under way
       -- cannot be re-itemised through it.
       and b.check_in >= current_date
       and (coalesce((b.price_breakdown ->> 'subtotal')::bigint, 0)
            - coalesce((b.price_breakdown ->> 'discounts')::bigint, 0)
            + coalesce((b.price_breakdown ->> 'cleaning')::bigint, 0)
            + coalesce((b.price_breakdown ->> 'extra_guest')::bigint, 0)
            + coalesce((b.price_breakdown ->> 'service_fee')::bigint, 0)
            + coalesce((b.price_breakdown ->> 'taxes')::bigint, 0)) <> b.total_minor
  loop
    -- SECURITY DEFINER is not in play here; create_quote writes a quote row
    -- owned by whoever is quoting. Running as the GUEST keeps that row
    -- attributable to the person whose booking it describes.
    perform set_config('request.jwt.claims',
      json_build_object('sub', bk.guest_id, 'role', 'authenticated')::text, true);

    q := public.create_quote(
      bk.unit_id, bk.check_in, bk.check_out,
      bk.adults, bk.children, coalesce(bk.infants, 0::smallint), coalesce(bk.rooms, 1::smallint)
    );

    v_breakdown := jsonb_build_object(
      'subtotal', q.subtotal_minor,
      'discounts', q.discounts_minor,
      'cleaning', q.cleaning_fee_minor,
      'extra_guest', q.extra_guest_fee_minor,
      'service_fee', q.service_fee_minor,
      'taxes', q.taxes_minor,
      'taxes_breakdown', q.taxes_breakdown,
      'nightly', q.nightly_breakdown
    );

    v_sum := q.subtotal_minor - q.discounts_minor + q.cleaning_fee_minor
             + q.extra_guest_fee_minor + q.service_fee_minor + q.taxes_minor;

    /**
     * Refuse rather than approximate.
     *
     * If today's prices for these dates no longer sum to what the guest was
     * charged — a host changed their rates since — then an itemisation built
     * from them would be a different kind of lie. Better to leave the row
     * alone, say so, and handle it by hand.
     */
    if v_sum <> bk.total_minor then
      raise notice 'skipped %: re-quote sums to % but the booking is %',
        bk.booking_ref, v_sum, bk.total_minor;
      continue;
    end if;

    perform set_config('app.privileged', 'on', true);

    update public.bookings
       set price_breakdown = v_breakdown
     where id = bk.id;

    perform set_config('app.privileged', 'off', true);

    v_fixed := v_fixed + 1;
    raise notice 'repaired %: lines now sum to %', bk.booking_ref, v_sum;
  end loop;

  raise notice 'bookings repaired: %', v_fixed;
end $$;

-- -----------------------------------------------------------------------------
-- And a constraint, so this class of bug cannot return silently.
--
-- NOT VALID: it binds every future write without forcing a rewrite of rows
-- that predate it — the seeded bookings use an older breakdown shape with no
-- `subtotal` key at all, and failing this migration over fixture data would
-- block the real repair above.
-- -----------------------------------------------------------------------------
alter table public.bookings
  drop constraint if exists bookings_breakdown_sums_to_total;

alter table public.bookings
  add constraint bookings_breakdown_sums_to_total check (
    price_breakdown ->> 'subtotal' is null
    or (coalesce((price_breakdown ->> 'subtotal')::bigint, 0)
        - coalesce((price_breakdown ->> 'discounts')::bigint, 0)
        + coalesce((price_breakdown ->> 'cleaning')::bigint, 0)
        + coalesce((price_breakdown ->> 'extra_guest')::bigint, 0)
        + coalesce((price_breakdown ->> 'service_fee')::bigint, 0)
        + coalesce((price_breakdown ->> 'taxes')::bigint, 0)) = total_minor
  ) not valid;

comment on constraint bookings_breakdown_sums_to_total on public.bookings is
  'The itemised price a guest can add up must equal the total they are '
  'charged. A changed booking once showed lines summing to 1,656,600 beside a '
  'total of 1,720,800, under a footnote promising nothing is added later.';
