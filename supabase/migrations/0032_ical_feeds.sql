-- =============================================================================
-- 0032 — Calendar sync: policies, a label, and a server-generated export token
--
-- public.ical_feeds has RLS enabled and FORCED and not a single policy, so no
-- host could read or write a feed at all. The calendar-sync form appended to
-- local React state and showed the feed in the list, which is why nothing
-- surfaced it: the screen looked right until you reloaded.
--
-- Calendar sync is what stops a property being double-booked across Airbnb,
-- Booking.com and here. A host who believes it is connected and finds it is
-- not discovers the problem as two guests arriving for the same room.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- A name the host chose, so a dashboard with four feeds is legible.
-- -----------------------------------------------------------------------------
alter table public.ical_feeds add column if not exists label text;
alter table public.ical_feeds add column if not exists created_at timestamptz not null default now();

-- One import per URL per unit, and one export per unit. Re-adding the same
-- feed twice would double every blocked date on the calendar.
create unique index if not exists ical_feeds_unit_url_key
  on public.ical_feeds (unit_id, url) where url is not null;

-- -----------------------------------------------------------------------------
-- Policies — scoped through unit → property → whoever may manage it.
--
-- A feed URL is a capability: anyone holding an export token can read that
-- unit's booked dates, and an import URL is a server-side fetch target. Both
-- are the owner's business and nobody else's.
-- -----------------------------------------------------------------------------
create or replace function app.owns_unit(p_unit_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.units u
    where u.id = p_unit_id
      and app.can_manage_property(u.property_id, 'manage_calendar')
  );
$$;

comment on function app.owns_unit is
  'Whether the caller may manage the calendar of the property this unit '
  'belongs to. Separate function so the ical_feeds policies stay readable.';

drop policy if exists ical_feeds_select on public.ical_feeds;
create policy ical_feeds_select on public.ical_feeds
  for select using (app.owns_unit(unit_id) or app.is_admin());

drop policy if exists ical_feeds_insert on public.ical_feeds;
create policy ical_feeds_insert on public.ical_feeds
  for insert with check (app.owns_unit(unit_id) and app.is_active());

drop policy if exists ical_feeds_update on public.ical_feeds;
create policy ical_feeds_update on public.ical_feeds
  for update using (app.owns_unit(unit_id)) with check (app.owns_unit(unit_id));

drop policy if exists ical_feeds_delete on public.ical_feeds;
create policy ical_feeds_delete on public.ical_feeds
  for delete using (app.owns_unit(unit_id));

/**
 * `export_token` is never written by a client.
 *
 * It is the bearer credential on a public .ics URL — anyone with it can read
 * when a unit is booked. A client-chosen token would be guessable at exactly
 * the moment a host picks something memorable.
 */
revoke insert, update on public.ical_feeds from authenticated, anon;
grant insert (unit_id, direction, url, label, is_active) on public.ical_feeds to authenticated;
grant update (url, label, is_active) on public.ical_feeds to authenticated;
grant select, delete on public.ical_feeds to authenticated;

-- -----------------------------------------------------------------------------
-- Creating an export feed, with the token generated here.
-- -----------------------------------------------------------------------------
create or replace function public.create_export_feed(p_unit_id uuid, p_label text default null)
returns public.ical_feeds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_feed public.ical_feeds;
begin
  if not app.owns_unit(p_unit_id) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  -- Reuse rather than reissue: regenerating the token would silently break
  -- every calendar already subscribed to it.
  select * into v_feed from public.ical_feeds
   where unit_id = p_unit_id and direction = 'export' limit 1;

  if found then
    return v_feed;
  end if;

  insert into public.ical_feeds (unit_id, direction, label, export_token, is_active)
  values (
    p_unit_id, 'export', coalesce(p_label, 'My Current Hotel'),
    -- 32 bytes of randomness, hex-encoded. Not a uuid: a uuid in a URL reads
    -- as an identifier somebody might reasonably share.
    --
    -- `extensions.`, not `public.` — pgcrypto is installed in the extensions
    -- schema, and with search_path pinned to '' an unqualified or wrongly
    -- qualified call is not resolved at function-creation time, only when a
    -- host actually asks for their export link.
    encode(extensions.gen_random_bytes(32), 'hex'),
    true
  )
  returning * into v_feed;

  return v_feed;
end;
$$;

revoke all on function public.create_export_feed(uuid, text) from public, anon;
grant execute on function public.create_export_feed(uuid, text) to authenticated;

comment on function public.create_export_feed is
  'Issues (or returns) the export feed for a unit. The token is generated '
  'server-side and never accepted from a client — it is the only thing '
  'protecting a public calendar URL.';
