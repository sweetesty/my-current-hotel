-- =============================================================================
-- 0037 — update_unit()
--
-- "Edit this room type" in the listing editor links to
-- /host/listings/<id>/units/<unitId>, which has never existed — only
-- units/new does. So a host could add a room type and never correct it: a
-- wrong bed count or a wrong rate was permanent.
--
-- THE PART THAT NEEDS CARE: the room count.
--
-- Changing a unit's capacity or price is harmless. Changing how many physical
-- rooms exist is not — reducing the count means deleting unit_instances, and
-- an instance can have bookings against it. Deleting one with a confirmed
-- stay would leave a guest holding a reservation for a room the system no
-- longer believes exists, and the exclusion constraint that prevents
-- double-booking is keyed on exactly that instance.
--
-- So instances are only ever removed if they are genuinely free.
-- =============================================================================

create or replace function public.update_unit(
  p_unit_id uuid,
  p_patch jsonb
)
returns public.units
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_unit     public.units;
  v_property uuid;
  v_wanted   int;
  v_current  int;
  v_removable int;
begin
  -- A record variable cannot share an INTO list with a scalar, so the
  -- property id is read off the record instead of selected alongside it.
  select u.* into v_unit from public.units u where u.id = p_unit_id;

  if not found then
    raise exception 'unit_not_found' using errcode = 'P0002';
  end if;

  v_property := v_unit.property_id;

  -- SECURITY DEFINER bypasses RLS, so this is the only thing between a
  -- caller and somebody else's room types.
  if not app.can_manage_property(v_property, 'manage_listings') then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  update public.units u set
    name = coalesce(nullif(trim(p_patch ->> 'name'), ''), u.name),
    unit_type = case
      when (p_patch ->> 'unitType') in ('entire_place','private_room','shared_bed')
      then (p_patch ->> 'unitType') else u.unit_type end,
    max_adults   = coalesce((p_patch ->> 'maxAdults')::smallint, u.max_adults),
    max_children = coalesce((p_patch ->> 'maxChildren')::smallint, u.max_children),
    max_occupancy =
      coalesce((p_patch ->> 'maxAdults')::smallint, u.max_adults)
      + coalesce((p_patch ->> 'maxChildren')::smallint, u.max_children),
    bedrooms  = coalesce((p_patch ->> 'bedrooms')::smallint, u.bedrooms),
    beds      = coalesce((p_patch ->> 'beds')::smallint, u.beds),
    bathrooms = coalesce((p_patch ->> 'bathrooms')::numeric, u.bathrooms),
    size_sqm  = coalesce(nullif(p_patch ->> 'sizeSqm', '')::numeric, u.size_sqm),
    base_nightly_minor = coalesce((p_patch ->> 'baseNightly')::bigint, u.base_nightly_minor),
    cleaning_fee_minor = coalesce((p_patch ->> 'cleaningFee')::bigint, u.cleaning_fee_minor),
    updated_at = now()
  where u.id = p_unit_id
  returning * into v_unit;

  /* ------------------------------------------------- the physical rooms */

  if p_patch ? 'instanceCount' then
    v_wanted := greatest(1, least((p_patch ->> 'instanceCount')::int, 200));

    select count(*) into v_current
    from public.unit_instances where unit_id = p_unit_id;

    if v_wanted > v_current then
      insert into public.unit_instances (unit_id, label, is_active)
      select p_unit_id, v_unit.name || ' ' || n, true
      from generate_series(v_current + 1, v_wanted) as n
      on conflict do nothing;

    elsif v_wanted < v_current then
      /**
       * Only rooms with no live bookings may go.
       *
       * A room with a confirmed stay cannot be deleted: the guest would hold
       * a reservation against an instance the system no longer has, and the
       * anti-double-booking constraint is keyed on that instance.
       *
       * If the host asks to go from 8 rooms to 3 and five of them are booked,
       * they get as far as the bookings allow and are told why — rather than
       * the call failing outright, which would leave them unable to correct
       * anything else on the unit either.
       */
      with free as (
        select ui.id
        from public.unit_instances ui
        where ui.unit_id = p_unit_id
          and not exists (
            select 1 from public.bookings b
            where b.instance_id = ui.id
              and b.status in ('hold','pending_host','pending_payment','confirmed','in_stay')
          )
        order by ui.created_at desc
        limit (v_current - v_wanted)
      )
      delete from public.unit_instances ui using free where ui.id = free.id;

      select count(*) into v_removable
      from public.unit_instances where unit_id = p_unit_id;

      if v_removable > v_wanted then
        raise notice 'kept % rooms: the rest have live bookings', v_removable;
      end if;
    end if;
  end if;

  return v_unit;
end;
$$;

revoke all on function public.update_unit(uuid, jsonb) from public, anon;
grant execute on function public.update_unit(uuid, jsonb) to authenticated;

comment on function public.update_unit is
  'Edits a room type. Reducing the room count only deletes instances with no '
  'live bookings — deleting a booked one would leave a guest holding a '
  'reservation against a room that no longer exists.';

-- -----------------------------------------------------------------------------
-- How many of a unit's rooms can actually be removed, for the editor to show
-- before the host tries.
-- -----------------------------------------------------------------------------
create or replace function public.unit_room_usage(p_unit_id uuid)
returns table (total int, booked int)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*)::int from public.unit_instances where unit_id = p_unit_id),
    (select count(distinct ui.id)::int
       from public.unit_instances ui
       join public.bookings b on b.instance_id = ui.id
      where ui.unit_id = p_unit_id
        and b.status in ('hold','pending_host','pending_payment','confirmed','in_stay'));
$$;

revoke all on function public.unit_room_usage(uuid) from public, anon;
grant execute on function public.unit_room_usage(uuid) to authenticated;
