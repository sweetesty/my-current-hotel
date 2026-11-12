-- =============================================================================
-- 0090 — Greying a night should depend on how many rooms are wanted
--
-- unit_blocked_dates greys a night only when EVERY room is taken. For a guest
-- booking one room that is right. For a guest booking three it is not: a
-- six-room unit with four already sold shows the night as perfectly
-- available, the guest picks it, and the hold is refused at the last step
-- with "those dates are not free" — after they have chosen dates, entered
-- guests and reached checkout.
--
-- The calendar knows how many rooms are being asked for; the booking widget
-- has a rooms control sitting directly above it. It simply never passed the
-- number down, so availability was answered for a party of one regardless of
-- who was asking.
--
-- DEFAULTS TO 1, so every existing caller keeps its current behaviour. This
-- replaces the two-argument form rather than adding an overload: two
-- functions with the same name and different arities is how a caller ends up
-- silently resolving to the one that ignores the rooms.
-- =============================================================================

drop function if exists public.unit_blocked_dates(uuid, date, date);

create or replace function public.unit_blocked_dates(
  p_unit_id uuid,
  p_from date,
  p_to date,
  p_rooms int default 1
)
returns setof date
language sql
stable
security definer
set search_path = ''
as $$
  /**
   * A night is unavailable when fewer rooms remain than are being asked for,
   * or when the host has closed the date outright.
   *
   * The host's block applies to the unit however many rooms it has — "do not
   * sell this date" is not a statement about one room.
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
        and (
          (select count(*) from active)
          - (select count(distinct b.instance_id) from busy b where b.night = n.night)
        ) < greatest(coalesce(p_rooms, 1), 1)
      )
   order by n.night;
$$;

comment on function public.unit_blocked_dates is
  'Nights this guest cannot book: fewer rooms left than they are asking for, '
  'or the host closed the date. Greying only when EVERY room was gone meant '
  'a party needing three rooms was shown a night with one left as available, '
  'and refused at checkout.';

revoke all on function public.unit_blocked_dates(uuid, date, date, int) from public;
grant execute on function public.unit_blocked_dates(uuid, date, date, int) to anon, authenticated;
