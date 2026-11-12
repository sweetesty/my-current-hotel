-- =============================================================================
-- 0089 — A host closing a night did not close it
--
-- 0073 gave the host calendar a real writer: selecting nights and pressing
-- Block sets unit_calendar.is_available = false. What it did not do is make
-- anybody READ that.
--
--     unit_blocked_dates()   reads bookings and unit_blocks   — not unit_calendar
--     unit_availability()    reads bookings and unit_blocks   — not unit_calendar
--
-- So a host who closes next weekend because they have taken a walk-in, or
-- because the boiler is out, sees it greyed on their own calendar and nothing
-- changes for guests: the nights stay on sale, a booking succeeds, and the
-- host finds out when somebody arrives at a door that is already occupied.
--
-- That is the worst failure mode in the whole system — worse than a payment
-- error, because two people are standing in the same doorway and neither did
-- anything wrong.
--
-- unit_calendar blocks the WHOLE UNIT for that night, not one room. A host
-- selecting a date on a six-room unit means "do not sell this date", so it is
-- counted as all instances being spoken for rather than as one more busy
-- room.
-- =============================================================================

create or replace function public.unit_blocked_dates(
  p_unit_id uuid,
  p_from date,
  p_to date
)
returns setof date
language sql
stable
security definer
set search_path = ''
as $$
  /**
   * A date is unavailable when EVERY active instance is spoken for, or when
   * the host has closed the date outright.
   *
   * A six-room unit with one booking is still bookable, so greying that date
   * would hide real inventory. A host's own block is different in kind: it
   * applies to the unit, however many rooms it has.
   */
  with active as (
    select i.id
      from public.unit_instances i
     where i.unit_id = p_unit_id
       and i.is_active
  ),
  nights as (
    select generate_series(p_from, p_to - 1, interval '1 day')::date as night
  ),
  -- Nights the host has closed by hand — walk-ins, maintenance, their own
  -- stay. See 0073 for the writer.
  closed as (
    select uc.date as night
      from public.unit_calendar uc
     where uc.unit_id = p_unit_id
       and uc.date >= p_from
       and uc.date < p_to
       and uc.is_available = false
  ),
  busy as (
    select n.night, b.instance_id
      from public.bookings b
      join nights n
        on n.night >= b.check_in and n.night < b.check_out
     where b.unit_id = p_unit_id
       and b.instance_id is not null
       and app.booking_holds_inventory(b.status, b.hold_expires_at)
    union
    select n.night, ub.instance_id
      from public.unit_blocks ub
      join nights n
        on ub.stay_range @> n.night
     where ub.unit_id = p_unit_id
       and ub.instance_id is not null
  )
  select n.night
    from nights n
   where n.night in (select night from closed)
      or (
        (select count(*) from active) > 0
        and (select count(distinct b.instance_id) from busy b where b.night = n.night)
            >= (select count(*) from active)
      )
   order by n.night;
$$;

comment on function public.unit_blocked_dates is
  'Nights a guest cannot book: every room taken, or the host closed the date '
  'in their calendar. The host block was previously written and never read, '
  'so closing a night for a walk-in left it on sale.';

-- -----------------------------------------------------------------------------
-- The same gap in the function that actually refuses a booking
--
-- unit_blocked_dates only greys the calendar. unit_availability is what
-- create_hold consults, so without this a guest who typed the dates straight
-- into the URL could still book a night the host had closed.
-- -----------------------------------------------------------------------------
create or replace function public.unit_availability(
  p_unit_id uuid,
  p_check_in date,
  p_check_out date
)
returns table (instances_left int, total_instances int)
language sql
stable
security definer
set search_path = ''
as $$
  with active as (
    select i.id from public.unit_instances i
     where i.unit_id = p_unit_id and i.is_active
  ),
  -- Any night of the stay closed by the host closes the whole stay: a guest
  -- cannot occupy a room for three nights with a gap in the middle.
  host_closed as (
    select 1
      from public.unit_calendar uc
     where uc.unit_id = p_unit_id
       and uc.date >= p_check_in
       and uc.date < p_check_out
       and uc.is_available = false
     limit 1
  ),
  taken as (
    select distinct b.instance_id
      from public.bookings b
     where b.unit_id = p_unit_id
       and b.instance_id is not null
       and b.stay_range && daterange(p_check_in, p_check_out, '[)')
       and app.booking_holds_inventory(b.status, b.hold_expires_at)
    union
    select distinct ub.instance_id
      from public.unit_blocks ub
     where ub.unit_id = p_unit_id
       and ub.instance_id is not null
       and ub.stay_range && daterange(p_check_in, p_check_out, '[)')
  )
  select
    case
      when exists (select 1 from host_closed) then 0
      else greatest(0, (select count(*)::int from active) - (select count(*)::int from taken))
    end,
    (select count(*)::int from active);
$$;

comment on function public.unit_availability is
  'Rooms left for a stay. Returns zero if the host has closed ANY night of '
  'it — a guest cannot occupy a room for three nights with a gap in the '
  'middle, and this is the check create_hold relies on.';
