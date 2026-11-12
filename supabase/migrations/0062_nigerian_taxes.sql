-- =============================================================================
-- 0062 — The taxes the checkout has been advertising all along
--
--     public.taxes          0 rows
--     database quote        taxes 0        total 1,476,600
--     checkout page shows   VAT 7.5% + state consumption 5%  →  1,649,100
--
-- The checkout computed tax from a table in the FRONTEND and displayed it as
-- part of the price. create_quote reads public.taxes, which was empty, so it
-- charged nothing. A guest was quoted ₦1,649,100 and billed ₦1,476,600.
--
-- Two separate problems in one: the guest is shown a figure that is not the
-- one taken, and tax the product claims to levy is neither collected nor
-- remitted.
--
-- THIS MIGRATION MAKES THE CHARGE MATCH WHAT THE PAGE ALREADY SAYS. It is a
-- deliberate decision, not a cleanup: from here, new bookings in Nigeria cost
-- the guest 12.5% more than they did yesterday. Existing bookings are
-- untouched — every booking stores its own price_breakdown and
-- cancellation_policy_snapshot precisely so a later change cannot restate what
-- somebody already agreed to.
--
-- WHAT THESE ARE
--
--   VAT, 7.5%                  Nigeria's federal value added tax.
--   State consumption tax, 5%  Levied by several states on hospitality.
--
-- Both are charged on ACCOMMODATION — room, cleaning and extra-guest fees —
-- and not on our service fee, which is a charge for our own service and
-- accounted for separately. That is what `percent_of_accommodation` means in
-- create_quote, and it matches the frontend's own rules so the two agree.
--
-- `remitted_by = 'platform'`: we collect it and pay it over, so settlement
-- credits tax_payable rather than the host. 0008 already posts that entry
-- from price_breakdown->>'taxes'; it has simply always been zero.
-- =============================================================================

/**
 * Idempotent on the pair (country, name).
 *
 * A migration that inserts tax rules must not double them if it is ever
 * re-run — the second copy would silently charge twice.
 */
create unique index if not exists taxes_country_name_uniq
  on public.taxes (country_code, name)
  where region_id is null;

insert into public.taxes (
  country_code, tax_type, name, calculation, value_bps, remitted_by, is_active
)
values
  ('NG', 'vat', 'VAT', 'percent_of_accommodation', 750, 'platform', true),
  ('NG', 'consumption', 'State consumption tax', 'percent_of_accommodation', 500, 'platform', true)
on conflict (country_code, name) where region_id is null
do update set
  value_bps   = excluded.value_bps,
  calculation = excluded.calculation,
  remitted_by = excluded.remitted_by,
  is_active   = excluded.is_active;

/**
 * No backfill of existing quotes or bookings, deliberately.
 *
 * A quote is a price somebody was shown; a booking is a price they agreed to.
 * Rewriting either to add tax after the fact would change what a guest owes
 * without their knowledge — and for a confirmed booking, the money has
 * already moved and the ledger already balances. The 0057 constraint would
 * reject the attempt anyway, which is the system working as intended.
 *
 * Unpaid bookings keep their original total too. If a guest should be
 * re-quoted, that is a conversation, not a migration.
 */

comment on table public.taxes is
  'Tax rules applied by create_quote at quote time. Empty until 0062, which '
  'is why the checkout displayed VAT and consumption tax that were never '
  'charged. Rows here change the price of FUTURE quotes only — existing '
  'bookings keep the price_breakdown they were agreed at.';
