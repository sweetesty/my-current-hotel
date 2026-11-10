-- =============================================================================
-- 0014 — City on profiles
--
-- The UI has always shown it — the public host profile says "based in Lagos",
-- the admin user table lists it, and account settings offers a field for it —
-- but the column did not exist. The sample data carried it and the schema
-- never did, so it was invisible until the two were put side by side.
--
-- City only, never a street address. A host's address belongs to their
-- PROPERTY, where it is protected and only released after a booking is
-- confirmed. Putting it on the person would leak it through the public
-- profile.
-- =============================================================================

alter table profiles add column if not exists city text;

comment on column profiles.city is
  'City of residence, shown publicly. Never a street address — that lives on '
  'properties and is released only after a booking is confirmed.';

-- -----------------------------------------------------------------------------
-- The public projection has to be rebuilt to include it.
--
-- Dropped and recreated rather than CREATE OR REPLACE: replace refuses any
-- change to the column list, which is exactly the change being made.
-- -----------------------------------------------------------------------------
drop view if exists public_profiles;

create view public_profiles
with (security_invoker = off) as
  select id, display_name, avatar_path, bio, is_superhost, member_since,
         country_code, city, response_rate_pct, response_time_mins, identity_status
  from profiles
  where account_status = 'active' and deleted_at is null;

grant select on public_profiles to anon, authenticated;
