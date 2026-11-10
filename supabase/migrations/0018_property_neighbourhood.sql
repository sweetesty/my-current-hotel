-- =============================================================================
-- 0018 — Neighbourhood on properties
--
-- The listing page has always shown "Ikoyi, Lagos, Nigeria" and the search
-- results say "Victoria Island · 1.2 km from centre". The column did not
-- exist — the fixtures carried it, the schema never did, and it only became
-- visible when the room page was switched over and the line rendered as
-- "Lagos, Nigeria".
--
-- Same class of gap as profiles.city in 0014: a field the UI depends on that
-- survived this long because nothing had compared the two.
--
-- A plain text column, not a foreign key onto regions. Neighbourhood names are
-- informal and overlapping — "Ikoyi", "Victoria Island", "Lekki Phase 1" are
-- not a clean hierarchy anywhere, and modelling them as one would force hosts
-- to pick from a list that does not match how anyone actually describes where
-- they live.
-- =============================================================================

alter table properties add column if not exists neighbourhood text;

comment on column properties.neighbourhood is
  'Informal area name shown above the city, e.g. "Ikoyi". Free text by '
  'design: neighbourhood names overlap and do not form a clean hierarchy.';

-- Searchable, since guests look for an area rather than a city as often as not.
create index if not exists properties_neighbourhood_idx
  on properties (city, neighbourhood)
  where neighbourhood is not null;

-- The column-level grants in 0016 enumerate what anon and authenticated may
-- read. A column added afterwards is unreadable until granted — which is the
-- safe default that migration set up, and this is the deliberate opt-in.
grant select (neighbourhood) on public.properties to anon, authenticated;
