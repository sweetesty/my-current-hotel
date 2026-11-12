-- =============================================================================
-- 0073 — The host calendar did nothing
--
-- Block, Open, Apply rates, minimum nights: every button on the availability
-- calendar called one function —
--
--     function apply(action, detail) {
--       setSelected(new Set());
--       toast.success(`${action} applied to ${count} nights`);
--     }
--
-- It cleared the selection and said it had worked. Nothing was written, and
-- the toast added "Changes sync to every channel within a few minutes", which
-- describes a thing that does not exist. A host who closed their listing for
-- a fortnight would have been told it was done and taken bookings anyway.
--
-- unit_calendar has held per-night availability, price and minimum-stay since
-- 0004. It had no writer.
--
-- ONE function for all four actions, because they are one action: a host
-- selects nights and states what is true about them. Splitting it into
-- block / open / price / min-nights would mean four round trips to say one
-- thing about the same nights, and four chances for half of it to apply.
-- =============================================================================

create or replace function public.set_calendar_nights(
  p_unit_id uuid,
  p_dates date[],
  p_available boolean default null,
  p_nightly_minor bigint default null,
  p_min_nights smallint default null,
  p_note text default null
)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid;
  v_host uuid;
  v_currency text;
  v_count int;
  d date;
begin
  v_caller := (select auth.uid());
  if v_caller is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  /**
   * Ownership, through the property rather than the unit.
   *
   * A unit belongs to a property and a property belongs to a host; the unit
   * itself carries no owner. Checking anything less than this chain would let
   * one host rewrite another's calendar by guessing a uuid.
   */
  select pr.host_id, pr.currency
    into v_host, v_currency
    from public.units u
    join public.properties pr on pr.id = u.property_id
   where u.id = p_unit_id;

  if v_host is null then
    raise exception 'unit_not_found' using errcode = 'P0002';
  end if;

  if v_host <> v_caller and not app.is_admin() then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if p_dates is null or array_length(p_dates, 1) is null then
    return 0;
  end if;

  /**
   * A guard on scale, not on intent.
   *
   * A host legitimately opens or closes a whole season at once. 400 nights is
   * comfortably more than a year and small enough that a runaway client
   * cannot rewrite a decade in one call.
   */
  if array_length(p_dates, 1) > 400 then
    raise exception 'too many nights in one change (% given, 400 allowed)',
      array_length(p_dates, 1) using errcode = 'check_violation';
  end if;

  if p_nightly_minor is not null and p_nightly_minor <= 0 then
    raise exception 'a nightly rate must be more than zero' using errcode = 'check_violation';
  end if;

  if p_min_nights is not null and (p_min_nights < 1 or p_min_nights > 365) then
    raise exception 'minimum nights must be between 1 and 365' using errcode = 'check_violation';
  end if;

  v_count := 0;

  foreach d in array p_dates loop
    /**
     * The past is not editable.
     *
     * Changing the price of a night that has already happened would alter
     * what a stay in progress was quoted, and closing one cannot un-sell it.
     * Skipped silently rather than refused: a host dragging across a month
     * boundary should not have the whole change rejected because the
     * selection caught yesterday.
     */
    if d < current_date then
      continue;
    end if;

    insert into public.unit_calendar (unit_id, date, is_available, nightly_minor, min_nights, note)
    values (
      p_unit_id, d,
      coalesce(p_available, true),
      p_nightly_minor,
      p_min_nights,
      nullif(btrim(p_note), '')
    )
    on conflict (unit_id, date) do update set
      -- NULL means "leave this as it was": setting a price must not silently
      -- reopen nights the host had closed, and blocking must not wipe rates.
      is_available   = coalesce(p_available, public.unit_calendar.is_available),
      nightly_minor  = coalesce(p_nightly_minor, public.unit_calendar.nightly_minor),
      min_nights     = coalesce(p_min_nights, public.unit_calendar.min_nights),
      note           = coalesce(nullif(btrim(p_note), ''), public.unit_calendar.note);

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

comment on function public.set_calendar_nights is
  'Writes availability, nightly rate and minimum stay for a set of nights on '
  'one unit. NULL arguments leave that attribute alone, so closing nights '
  'does not wipe their rates. Nights in the past are skipped.';

revoke all on function public.set_calendar_nights(uuid, date[], boolean, bigint, smallint, text) from public, anon;
grant execute on function public.set_calendar_nights(uuid, date[], boolean, bigint, smallint, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Reading it back
--
-- One row per night with everything the grid draws: whether it is sold,
-- whether the host closed it, what it costs and the minimum stay. The host
-- calendar was deriving all of this client-side from the unit's base price,
-- so it showed every night as available at one rate no matter what was
-- actually booked.
-- -----------------------------------------------------------------------------
create or replace function public.host_calendar(
  p_unit_id uuid,
  p_from date,
  p_to date
)
returns table (
  date date,
  is_available boolean,
  nightly_minor bigint,
  min_nights smallint,
  booked_count int,
  total_instances int,
  note text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_host uuid;
  v_base bigint;
  v_min smallint;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  -- min_nights is a PROPERTY setting; unit_calendar overrides it per night.
  select pr.host_id, u.base_nightly_minor, pr.min_nights
    into v_host, v_base, v_min
    from public.units u
    join public.properties pr on pr.id = u.property_id
   where u.id = p_unit_id;

  if v_host is null then
    raise exception 'unit_not_found' using errcode = 'P0002';
  end if;

  if v_host <> (select auth.uid()) and not app.is_admin() then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if p_to <= p_from or p_to - p_from > 400 then
    raise exception 'ask for between 1 and 400 nights' using errcode = 'check_violation';
  end if;

  return query
  select
    d::date,
    coalesce(uc.is_available, true),
    -- The host's override if there is one, otherwise the unit's base rate —
    -- the same precedence the pricing engine applies when quoting.
    coalesce(uc.nightly_minor, v_base),
    coalesce(uc.min_nights, v_min),
    (
      select count(*)::int
        from public.bookings b
       where b.unit_id = p_unit_id
         and b.status in ('hold','pending_host','pending_payment','confirmed','in_stay')
         and b.stay_range @> d::date
    ),
    (select count(*)::int from public.unit_instances ui where ui.unit_id = p_unit_id),
    uc.note
  from generate_series(p_from, p_to - 1, interval '1 day') as d
  left join public.unit_calendar uc
    on uc.unit_id = p_unit_id and uc.date = d::date
  order by d;
end;
$$;

comment on function public.host_calendar is
  'One row per night for the host calendar: availability, the effective rate, '
  'minimum stay, and how many of this unit''s rooms are already sold that '
  'night. The calendar previously derived all of this from the base price '
  'alone, so sold nights looked bookable.';

revoke all on function public.host_calendar(uuid, date, date) from public, anon;
grant execute on function public.host_calendar(uuid, date, date) to authenticated;
