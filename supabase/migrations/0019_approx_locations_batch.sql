-- =============================================================================
-- 0019 — Batch approximate locations
--
-- 0015 added get_approx_location(uuid) for ONE listing, which suits the
-- listing page. The search map needs coordinates for every result at once, and
-- calling a single-row function in a loop is a query per pin — 24 round trips
-- to draw one map.
--
-- Without this the search map had no coordinates at all: the query layer
-- leaves lat/lng at 0 because the geography columns are not selectable, so
-- every pin rendered at 0,0 and stacked on top of each other in the Gulf of
-- Guinea. The map looked broken rather than the data looking wrong, which is
-- the expensive kind of bug.
-- =============================================================================

create or replace function public.get_approx_locations(p_property_ids uuid[])
returns table (property_id uuid, lat double precision, lng double precision)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    -- public.geometry, not geometry: search_path is pinned empty, so PostGIS
    -- types need qualifying exactly like tables do.
    public.st_y(p.approx_location::public.geometry),
    public.st_x(p.approx_location::public.geometry)
  from public.properties p
  where p.id = any(p_property_ids)
    and p.deleted_at is null
    -- Published only, same rule as the single-row version. An unpublished
    -- listing must not be locatable by anyone who guesses its id, and a batch
    -- call is exactly how someone would try a list of them.
    and p.status = 'published'
    and p.approx_location is not null;
$$;

comment on function public.get_approx_locations is
  'Jittered locations for a set of listings, for the search map. One query '
  'rather than one per pin. Exact points require a confirmed booking — see '
  'get_exact_location().';

grant execute on function public.get_approx_locations(uuid[]) to anon, authenticated;
