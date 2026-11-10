-- =============================================================================
-- 0015 — Readable approximate location
--
-- 0003 added get_exact_location(), gated on a confirmed booking. There was no
-- counterpart for the APPROXIMATE point, which is what the public listing map
-- renders — so the only way to draw that map was to select the geography
-- column directly.
--
-- That is the hole this closes. `properties.location` is the EXACT address and
-- sits in the same row as `approx_location`; any select that reaches for
-- coordinates can trivially take the wrong one, and a single `select *` in a
-- query layer would publish every host's address to anyone opening a listing.
--
-- With this function the application never selects either column. It calls
-- get_approx_location() for the public map and get_exact_location() once a
-- booking is confirmed, and the distinction is enforced in one place instead
-- of being a rule every future query has to remember.
-- =============================================================================

create or replace function public.get_approx_location(p_property_id uuid)
returns table (lat double precision, lng double precision)
language sql
stable
security definer
set search_path = ''
as $$
  select
    -- public.geometry, not geometry: search_path is pinned empty, and PostGIS
    -- types need qualifying exactly like tables do.
    public.st_y(p.approx_location::public.geometry) as lat,
    public.st_x(p.approx_location::public.geometry) as lng
  from public.properties p
  where p.id = p_property_id
    and p.deleted_at is null
    -- Published only. An unpublished or suspended listing should not be
    -- locatable by anyone who guesses its id.
    and p.status = 'published'
    and p.approx_location is not null;
$$;

comment on function public.get_approx_location is
  'Jittered location for the public listing map. The exact point requires a '
  'confirmed booking — see get_exact_location().';

-- Safe for anyone: the point is deliberately offset and the row is published.
grant execute on function public.get_approx_location(uuid) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- Keep the raw geography columns out of reach of the API roles entirely, so a
-- careless `select *` cannot return them. Column-level revokes do not affect
-- the SECURITY DEFINER functions above, which run as the owner.
-- -----------------------------------------------------------------------------
revoke select (location) on public.properties from anon, authenticated;
revoke select (approx_location) on public.properties from anon, authenticated;
