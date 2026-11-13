-- =============================================================================
-- 0105 — A guest could not tell what language the host speaks
--
-- Booking.com asks this and we did not. Their list is English, French,
-- Italian, Russian and Spanish, which is close to useless in Lagos — so this
-- is one of the clearest places to be better than them rather than equal to
-- them, and the answer is simply to ask the question with the right list.
--
-- Pidgin belongs at the top with English. It is the common language of
-- hospitality here, it is what a driver, a gateman and a guest will actually
-- share, and no international platform lists it.
--
-- ON THE PROFILE, not the property. A host speaks a language; a building
-- does not. A host with four listings answers once, and changing it later is
-- one edit rather than four.
--
-- TEXT[] rather than a lookup table. These are display labels on a profile,
-- nothing joins to them, and a table would buy referential integrity over
-- data that is never referenced. The check constraint keeps it sane.
-- =============================================================================

alter table public.profiles
  add column if not exists languages text[] not null default '{}';

alter table public.profiles
  drop constraint if exists profiles_languages_sane;

alter table public.profiles
  add constraint profiles_languages_sane
  -- Just a cap. A subquery is not allowed in a check constraint, and
  -- array_length returns NULL for an empty array where cardinality returns
  -- 0 — which is what made the first two attempts at this fail. Per-element
  -- length is validated by the Zod schema on the way in.
  check (cardinality(languages) <= 12);

comment on column public.profiles.languages is
  'Languages this host can deal with a guest in. On the profile rather than '
  'the property: a person speaks a language, a building does not.';

-- -----------------------------------------------------------------------------
-- Visible to a guest wherever the host already is.
--
-- public_profiles is what the listing page reads. Without this the column
-- exists, the host fills it in, and nobody ever sees it — which is the shape
-- of several faults already found on this project.
-- -----------------------------------------------------------------------------

do $$
declare
  v_def text;
begin
  select pg_get_viewdef('public.public_profiles'::regclass, true) into v_def;

  if v_def is not null and position('languages' in v_def) = 0 then
    execute 'drop view public.public_profiles';
    execute 'create view public.public_profiles as ' ||
            replace(v_def, ' FROM profiles', ', profiles.languages FROM profiles');
  end if;
end $$;
