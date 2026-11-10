-- =============================================================================
-- 0031 — add_unit(), and somewhere for an unfinished listing to live
--
-- TWO gaps, both the same shape: a form that reported success with no storage
-- behind it.
--
-- 1. ADDING A ROOM TYPE did nothing. The form built a payload, discarded it
--    with `void payload`, waited 600ms and said "Room type added". A host with
--    a six-room guesthouse could list one room type and no more.
--
--    It needs an RPC rather than a plain insert because a unit is not usable
--    on its own: each physical room needs a unit_instances row, and the
--    exclusion constraint that prevents double-booking is keyed on instance.
--    A unit with no instances is a room type that cannot be booked — the exact
--    defect that made the entire seeded catalogue unbookable until 0020.
--
-- 2. "DRAFT SAVED" had nowhere to go. There is no draft storage anywhere in
--    the schema, so a host who left the eleven-step wizard lost everything,
--    having been told it was saved.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. add_unit
-- -----------------------------------------------------------------------------
create or replace function public.add_unit(
  p_property_id uuid,
  p_unit jsonb
)
returns public.units
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_unit public.units;
  v_count int := greatest(1, least(coalesce((p_unit ->> 'instanceCount')::int, 1), 200));
  v_name text := nullif(trim(p_unit ->> 'name'), '');
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  -- SECURITY DEFINER bypasses RLS, so this is the only thing standing between
  -- a caller and adding rooms to someone else's property.
  if not app.can_manage_property(p_property_id, 'manage_listings') then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if v_name is null then
    raise exception 'unit_name_required' using errcode = '22023';
  end if;

  insert into public.units (
    property_id, name, unit_type,
    max_adults, max_children, max_occupancy,
    bedrooms, beds, bathrooms, size_sqm,
    base_nightly_minor, cleaning_fee_minor,
    is_active, sort_order
  )
  values (
    p_property_id,
    v_name,
    -- units.unit_type is plain text, not an enum. Validated against the known
    -- set here rather than cast, so an unexpected value becomes the safe
    -- default instead of being stored and rendered verbatim.
    case when (p_unit ->> 'unitType') in ('entire_place','private_room','shared_bed')
         then (p_unit ->> 'unitType')
         else 'entire_place' end,
    coalesce((p_unit ->> 'maxAdults')::smallint, 2),
    coalesce((p_unit ->> 'maxChildren')::smallint, 0),
    coalesce((p_unit ->> 'maxAdults')::smallint, 2) + coalesce((p_unit ->> 'maxChildren')::smallint, 0),
    coalesce((p_unit ->> 'bedrooms')::smallint, 1),
    coalesce((p_unit ->> 'beds')::smallint, 1),
    coalesce((p_unit ->> 'bathrooms')::numeric, 1),
    nullif(p_unit ->> 'sizeSqm', '')::numeric,
    coalesce((p_unit ->> 'baseNightly')::bigint, 0),
    coalesce((p_unit ->> 'cleaningFee')::bigint, 0),
    true,
    coalesce((select max(u.sort_order) + 1 from public.units u where u.property_id = p_property_id), 0)
  )
  returning * into v_unit;

  /**
   * The physical rooms.
   *
   * Created in the same statement as the unit, never as a follow-up — a unit
   * without instances is invisible to the availability check and therefore
   * unbookable, while looking complete in the host dashboard. That failure is
   * silent on both sides, which is what makes it worth a transaction.
   */
  insert into public.unit_instances (unit_id, label, is_active)
  select v_unit.id, v_name || ' ' || n, true
  from generate_series(1, v_count) as n
  on conflict do nothing;

  return v_unit;
end;
$$;

revoke all on function public.add_unit(uuid, jsonb) from public, anon;
grant execute on function public.add_unit(uuid, jsonb) to authenticated;

comment on function public.add_unit is
  'Adds a room type and its physical rooms in one transaction. The instances '
  'are not optional: availability and the anti-double-booking constraint are '
  'keyed on them, so a unit without instances cannot be booked.';

-- -----------------------------------------------------------------------------
-- 2. listing_drafts
--
-- One row per host per draft. The payload is the wizard's own shape, stored
-- as jsonb deliberately: it is not a listing yet, nothing queries inside it,
-- and giving a half-finished form a rigid schema means every wizard change
-- becomes a migration.
-- -----------------------------------------------------------------------------
create table if not exists public.listing_drafts (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.profiles(id) on delete cascade,
  draft jsonb not null default '{}'::jsonb,
  -- Which step they were on, so "pick up where you left off" is true.
  current_step text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A host has one draft in progress. Resuming is the whole point; a second row
-- would mean the wizard silently started again.
create unique index if not exists listing_drafts_host_key
  on public.listing_drafts (host_id);

alter table public.listing_drafts enable row level security;
alter table public.listing_drafts force row level security;

drop policy if exists listing_drafts_own on public.listing_drafts;
create policy listing_drafts_own on public.listing_drafts
  for all
  using (host_id = (select auth.uid()))
  with check (host_id = (select auth.uid()));

grant select, insert, update, delete on public.listing_drafts to authenticated;

comment on table public.listing_drafts is
  'An in-progress host onboarding wizard. The wizard reported "Draft saved" '
  'with no storage behind it, so a host who left lost eleven steps of work.';
