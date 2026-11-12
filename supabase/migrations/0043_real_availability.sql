-- =============================================================================
-- 0043 — Availability, from the database instead of from a random seed
--
-- Three of the reported faults are one bug:
--
--   "a room type is showing but its not letting me pay"
--   "it's showing could not hold the dates when the dates are very much free"
--   "dates that are not free should be greyed out"
--
-- src/lib/availability.ts never consulted Postgres. It called
-- syntheticBlocks(), which INVENTS blocks from a seeded RNG:
--
--     const seed   = seededRandom(`${unit.id}-blocks`);
--     const offset = Math.floor(seed * 40) + 12 + i * 33 + unitIndex * 5;
--     reason: i === 0 ? 'host_block' : 'maintenance'   // "Owner stay"
--
-- and it looked the property up in `propertiesById` — the FIXTURE map. So for
-- a real listing it found nothing and returned no blocks at all, while for a
-- fixture listing it manufactured an "Owner stay" that no host ever created.
-- Either way the calendar and the Reserve button were describing a property
-- that does not exist, which is why free dates were refused and taken dates
-- were never greyed out.
--
-- Availability is decided here, next to the exclusion constraint that is the
-- actual authority on whether two stays can overlap. Anything computed in the
-- browser is a hint; this is the answer.
-- =============================================================================

/**
 * Statuses that hold inventory.
 *
 * pending_payment counts: the hold exists and the dates are not available to
 * anybody else until it expires. Expired holds do NOT count, which is why the
 * clause tests hold_expires_at rather than trusting the status alone — a row
 * can sit at pending_payment for an hour after its hold lapsed if the sweeper
 * has not run.
 */
create or replace function app.booking_holds_inventory(
  p_status public.booking_status,
  p_hold_expires_at timestamptz
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_status in ('pending_host', 'confirmed', 'in_stay', 'completed', 'no_show')
      or (p_status = 'pending_payment'
          and (p_hold_expires_at is null or p_hold_expires_at > now()));
$$;

-- -----------------------------------------------------------------------------
-- How many of a unit's instances are free for a date range.
-- -----------------------------------------------------------------------------
create or replace function public.unit_availability(
  p_unit_id uuid,
  p_check_in date,
  p_check_out date
)
returns table (instances_left integer, total_instances integer)
language sql
stable
security definer
set search_path = ''
as $$
  /**
   * SECURITY DEFINER, and the reason matters.
   *
   * bookings is RLS-protected: a guest may only read their own. But to price a
   * stay, a guest must know that somebody ELSE has taken the room — without
   * learning who, when they booked, or what they paid. This function returns
   * two integers and never a booking row, so it answers the availability
   * question without widening read access by a single column.
   */
  with stay as (
    select daterange(p_check_in, p_check_out, '[)') as r
  ),
  active as (
    select i.id
      from public.unit_instances i
     where i.unit_id = p_unit_id
       and i.is_active
  ),
  taken as (
    select b.instance_id as id
      from public.bookings b, stay s
     where b.unit_id = p_unit_id
       and b.instance_id is not null
       and app.booking_holds_inventory(b.status, b.hold_expires_at)
       and daterange(b.check_in, b.check_out, '[)') && s.r
    union
    select ub.instance_id as id
      from public.unit_blocks ub, stay s
     where ub.unit_id = p_unit_id
       and ub.instance_id is not null
       and ub.stay_range && s.r
  )
  select
    greatest(0, (select count(*) from active)
               - (select count(*) from active a where a.id in (select id from taken)))::integer,
    (select count(*) from active)::integer;
$$;

comment on function public.unit_availability is
  'Instances free for a date range, and the total. Replaces the client-side '
  'engine that invented host blocks from a seeded RNG and looked properties '
  'up in the fixture map. Returns counts only — never a booking row — so a '
  'guest learns that a room is taken without learning anything about who '
  'took it.';

-- -----------------------------------------------------------------------------
-- Which individual dates are fully taken — what the calendar greys out.
-- -----------------------------------------------------------------------------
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
   * A date is unavailable only when EVERY active instance is spoken for.
   *
   * A six-room unit with one booking is still bookable, so greying that date
   * out would hide real inventory. The per-night expansion is deliberate: the
   * calendar needs to shade individual days, and asking unit_availability once
   * per visible day would be a round trip per cell.
   *
   * The window is capped by the caller rather than here; a year of nights for
   * one unit is a few hundred rows.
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
   where (select count(*) from active) > 0
     and (select count(distinct b.instance_id) from busy b where b.night = n.night)
         >= (select count(*) from active)
   order by n.night;
$$;

comment on function public.unit_blocked_dates is
  'Dates on which every active instance of a unit is taken. Drives the greyed '
  'out days in the date picker, which previously shaded invented blocks.';

-- -----------------------------------------------------------------------------
-- Readable by anyone browsing, signed in or not.
--
-- Availability is public information on a listing page — a visitor deciding
-- whether to sign up needs to see whether the dates are free.
-- -----------------------------------------------------------------------------
revoke all on function public.unit_availability(uuid, date, date) from public;
revoke all on function public.unit_blocked_dates(uuid, date, date) from public;

grant execute on function public.unit_availability(uuid, date, date) to anon, authenticated;
grant execute on function public.unit_blocked_dates(uuid, date, date) to anon, authenticated;
