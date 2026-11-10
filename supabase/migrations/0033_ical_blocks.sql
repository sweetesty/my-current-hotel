-- =============================================================================
-- 0033 — Imported calendar blocks must be distinguishable from the host's own
--
-- The sync job replaces the dates an external calendar blocks, every run. To
-- do that it has to know which rows it wrote — a plain delete-by-date-range
-- would wipe the host's own manual closures and their nightly rate overrides
-- along with the imported ones.
--
-- Encoding that in `note` (e.g. "ical:<id>") would work until somebody typed
-- the same string, which is the kind of thing that is funny once.
-- =============================================================================

alter table public.unit_calendar
  add column if not exists source_feed_id uuid references public.ical_feeds(id) on delete cascade;

comment on column public.unit_calendar.source_feed_id is
  'The imported calendar that blocked this date, or NULL when the host set it '
  'themselves. The sync job only ever replaces its OWN rows.';

create index if not exists unit_calendar_source_feed_idx
  on public.unit_calendar (source_feed_id) where source_feed_id is not null;

-- -----------------------------------------------------------------------------
-- Apply one feed's blocks, atomically.
--
-- Takes the complete set of blocked dates the feed currently declares and
-- makes the database match it: dates no longer in the feed become bookable
-- again, new ones get blocked, and the host's own rows are never touched.
--
-- Whole-feed replacement rather than incremental updates because an external
-- calendar is a statement of current truth, not a change log. There is no
-- "this booking was cancelled" event to react to — the date simply stops
-- appearing, and only a full replacement notices that.
-- -----------------------------------------------------------------------------
create or replace function app.apply_ical_blocks(
  p_feed_id uuid,
  p_dates date[]
) returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_unit uuid;
  v_count int;
begin
  select unit_id into v_unit from public.ical_feeds where id = p_feed_id;
  if v_unit is null then
    raise exception 'feed_not_found' using errcode = 'P0002';
  end if;

  -- Release dates this feed used to block and no longer does.
  delete from public.unit_calendar uc
   where uc.source_feed_id = p_feed_id
     and not (uc.date = any(coalesce(p_dates, '{}'::date[])));

  -- Block the current set.
  insert into public.unit_calendar (unit_id, date, is_available, source_feed_id, note)
  select v_unit, d, false, p_feed_id, 'Booked on a connected calendar'
  from unnest(coalesce(p_dates, '{}'::date[])) as d
  on conflict (unit_id, date) do update
    set is_available = false,
        source_feed_id = p_feed_id,
        note = 'Booked on a connected calendar'
    -- Never overwrite a date the HOST closed themselves. Their decision
    -- outranks an imported one, and re-opening it later because the external
    -- calendar freed up would be the platform overruling them silently.
    where public.unit_calendar.source_feed_id is not null
       or public.unit_calendar.is_available;

  get diagnostics v_count = row_count;

  update public.ical_feeds
     set last_synced_at = now(), last_error = null
   where id = p_feed_id;

  return v_count;
end;
$$;

revoke all on function app.apply_ical_blocks(uuid, date[]) from public, anon, authenticated;

comment on function app.apply_ical_blocks is
  'Replaces the dates one imported calendar blocks. Service role only: it is '
  'called by the sync job, never by a user.';

-- -----------------------------------------------------------------------------
-- Recording a failed sync, so a broken feed is visible rather than silent.
-- -----------------------------------------------------------------------------
create or replace function app.record_ical_error(p_feed_id uuid, p_error text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.ical_feeds
     set last_error = left(p_error, 500)
   where id = p_feed_id;
$$;

revoke all on function app.record_ical_error(uuid, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- PostgREST wrappers.
--
-- Only the `public` schema is exposed over the API, so the sync job cannot
-- reach app.* through supabase.rpc(). These are the reachable surface, and
-- both are granted to service_role ALONE — the job runs with the service key,
-- and no signed-in user has any business blocking dates on a calendar
-- directly.
-- -----------------------------------------------------------------------------
create or replace function public.apply_ical_blocks(p_feed_id uuid, p_dates date[])
returns int
language sql
security definer
set search_path = ''
as $$ select app.apply_ical_blocks(p_feed_id, p_dates); $$;

create or replace function public.record_ical_error(p_feed_id uuid, p_error text)
returns void
language sql
security definer
set search_path = ''
as $$ select app.record_ical_error(p_feed_id, p_error); $$;

revoke all on function public.apply_ical_blocks(uuid, date[]) from public, anon, authenticated;
revoke all on function public.record_ical_error(uuid, text) from public, anon, authenticated;
grant execute on function public.apply_ical_blocks(uuid, date[]) to service_role;
grant execute on function public.record_ical_error(uuid, text) to service_role;
