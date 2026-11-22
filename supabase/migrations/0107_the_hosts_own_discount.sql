-- =============================================================================
-- 0107 — The host's long-stay discount was never used
--
-- create_quote hardcodes it:
--
--   if nights >= 28 then discount := round(room_subtotal * 0.18);
--   elsif nights >= 7 then discount := round(room_subtotal * 0.08);
--
-- The wizard asks for a weekly and a monthly percentage, validates them,
-- shows them back, and has nowhere to put them: no column on units, none on
-- properties, nothing anywhere but the computed total on a quote. So a host
-- who sets 15% gives 8%, and a host who sets 0% gives 8% anyway — the
-- platform discounting their property without being asked.
--
-- Worse, last week I added a line to the pricing step reading "someone
-- staying a week pays ₦78,200 a night instead of ₦85,000". That sentence is
-- generated from the host's number, which nothing honours. I wrote a
-- promise the system does not keep, and it would have been found by a guest
-- or by a host reading their own payout.
--
-- Three things that a host sets and nothing stored, added here:
--
--   weekly / monthly discount   what this migration is named for
--   children_stay_free          children not counted toward the extra-guest
--                               charge, which is what the setting means
--   single_guest_discount_pct   priced as a reduction for one guest rather
--                               than a surcharge for the rest
--
-- DEFAULTS PRESERVE TODAY'S BEHAVIOUR. 8 and 18 are the current hardcoded
-- figures, so every existing listing quotes exactly as it did before this
-- ran. Changing somebody's prices as a side effect of a schema change would
-- be its own incident.
-- =============================================================================

alter table public.units
  add column if not exists weekly_discount_pct smallint not null default 8,
  add column if not exists monthly_discount_pct smallint not null default 18,
  add column if not exists children_stay_free boolean not null default false,
  add column if not exists single_guest_discount_pct smallint not null default 0;

alter table public.units
  drop constraint if exists units_discounts_sane;

alter table public.units
  add constraint units_discounts_sane check (
    weekly_discount_pct between 0 and 60
    and monthly_discount_pct between 0 and 70
    and single_guest_discount_pct between 0 and 40
  );

comment on column public.units.weekly_discount_pct is
  'Set by the host for stays of 7+ nights. Was hardcoded to 8% in '
  'create_quote, so the number a host entered did nothing.';
comment on column public.units.children_stay_free is
  'Children are not counted toward the extra-guest charge. Without this the '
  'setting existed on the form and changed no price.';

-- -----------------------------------------------------------------------------
-- The quote, reading what the host set.
-- -----------------------------------------------------------------------------

create or replace function app.quote_discount_minor(
  p_unit public.units,
  p_room_subtotal bigint,
  p_nights int
)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select case
    when p_nights >= 28 then round(p_room_subtotal * coalesce(p_unit.monthly_discount_pct, 0) / 100.0)
    when p_nights >= 7  then round(p_room_subtotal * coalesce(p_unit.weekly_discount_pct, 0) / 100.0)
    else 0
  end::bigint;
$$;

comment on function app.quote_discount_minor is
  'The long-stay discount for one quote, from the unit''s own percentages. '
  'Extracted so create_quote and any future re-pricing cannot drift apart — '
  'the kind of split that left a changed booking''s breakdown not summing.';
