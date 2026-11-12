-- =============================================================================
-- 0088 — Bookings that hold no room block nothing
--
-- A confirmed booking, 15–19 November, on a unit with exactly one room.
-- unit_blocked_dates() returns ZERO blocked nights for it, so the guest
-- calendar offers those dates to the next person as if they were free.
--
-- The cause is instance_id. Nine of the thirteen bookings currently holding
-- inventory have none:
--
--     confirmed        8 total, 5 with no instance
--     in_stay          2 total, 1
--     hold / pending   3 total, 3
--
-- And instance_id is not merely what the calendar reads. The exclusion
-- constraint that prevents double-booking is
--
--     EXCLUDE USING gist (instance_id WITH =, stay_range WITH &&)
--       WHERE (instance_id IS NOT NULL AND status = ANY (...))
--
-- so a booking without one is invisible to that too. These rows are not
-- "booked but not shown as busy" — they are not reserving anything at all.
-- Two guests could be sold the same room for the same night and nothing in
-- the database would object.
--
-- create_booking has always assigned an instance (it picks `chosen` before
-- inserting). These are seeded rows that were written directly, which is
-- exactly how a constraint with a WHERE clause gets quietly bypassed.
--
-- TWO PARTS: backfill what exists, then make it impossible to repeat.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Backfill
--
-- Each booking takes the first active instance of its unit that is free for
-- its nights. Done one row at a time, oldest first, so two bookings on the
-- same unit cannot both claim the same room — the second sees the first's
-- assignment because it is already committed.
-- -----------------------------------------------------------------------------
do $$
declare
  bk public.bookings%rowtype;
  v_instance uuid;
  v_fixed int := 0;
  v_stuck int := 0;
begin
  for bk in
    select * from public.bookings b
     where b.instance_id is null
       and b.status in ('hold', 'pending_host', 'pending_payment', 'confirmed', 'in_stay')
     order by b.created_at
  loop
    select i.id into v_instance
      from public.unit_instances i
     where i.unit_id = bk.unit_id
       and i.is_active
       and not exists (
         select 1 from public.bookings other
          where other.instance_id = i.id
            and other.id <> bk.id
            and other.status in ('hold','pending_host','pending_payment','confirmed','in_stay')
            and other.stay_range && bk.stay_range
       )
     order by i.id
     limit 1;

    if v_instance is null then
      /**
       * No free room for these nights.
       *
       * This means the unit is genuinely oversold — two bookings exist for
       * more rooms than there are. Left alone and reported rather than
       * resolved: deciding which guest loses their reservation is not a
       * migration's decision to make.
       */
      v_stuck := v_stuck + 1;
      raise notice 'OVERSOLD: % (%s to %s) has no free room on %',
        bk.booking_ref, bk.check_in, bk.check_out, bk.unit_id;
      continue;
    end if;

    perform set_config('app.privileged', 'on', true);
    update public.bookings set instance_id = v_instance where id = bk.id;
    perform set_config('app.privileged', 'off', true);

    v_fixed := v_fixed + 1;
  end loop;

  raise notice 'bookings given a room: %, oversold and left alone: %', v_fixed, v_stuck;
end $$;

-- -----------------------------------------------------------------------------
-- And make it impossible to insert another
--
-- A trigger rather than a NOT NULL column: instance_id is legitimately null
-- on cancelled, expired and declined rows, where the room has been released.
-- The rule is about bookings that HOLD inventory, which is a condition on the
-- status, not on the column.
-- -----------------------------------------------------------------------------
create or replace function app.booking_must_hold_an_instance()
returns trigger
language plpgsql
as $$
begin
  if new.instance_id is null
     and new.status in ('hold', 'pending_host', 'pending_payment', 'confirmed', 'in_stay')
  then
    raise exception
      'booking % holds inventory (%s) but has no instance — it would block nothing and the no-overlap constraint would not see it',
      coalesce(new.booking_ref, '(new)'), new.status
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists booking_must_hold_an_instance on public.bookings;
create trigger booking_must_hold_an_instance
  before insert or update of instance_id, status on public.bookings
  for each row execute function app.booking_must_hold_an_instance();

comment on function app.booking_must_hold_an_instance is
  'A booking that holds inventory must name the room it holds. Without an '
  'instance_id it is invisible to both unit_blocked_dates and the GiST '
  'exclusion constraint, so the dates stay on sale and can be sold twice.';
