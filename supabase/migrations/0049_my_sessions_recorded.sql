-- =============================================================================
-- 0049 — Let the page tell whether a session has a real device label
--
-- 0048 records the browser's user agent during the OAuth callback. That fixes
-- every sign-in from then on and does nothing for the sessions somebody
-- ALREADY has — which is precisely what the Active sessions card is for. A
-- user who signed in with Google before the migration keeps reading "Server or
-- script" next to [Current] until they sign out and back in.
--
-- So the card backfills its own session on load. To do that without writing on
-- every single page view, it needs to know whether a label already exists.
-- =============================================================================

/**
 * Dropped, not replaced.
 *
 * `create or replace` cannot change a function's OUT parameters — Postgres
 * refuses with "Row type defined by OUT parameters is different" — and this
 * adds a column to the returned row.
 */
drop function if exists public.my_sessions();

create function public.my_sessions()
returns table (
  id uuid,
  created_at timestamptz,
  last_seen_at timestamptz,
  user_agent text,
  ip text,
  is_current boolean,
  device_recorded boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    s.id,
    s.created_at,
    coalesce(s.refreshed_at at time zone 'UTC', s.updated_at, s.created_at),
    -- Ours first, GoTrue's as the fallback. A password sign-in happens in the
    -- browser, so auth.sessions is already correct and no row exists here.
    coalesce(d.user_agent, s.user_agent),
    coalesce(d.ip, host(s.ip)),
    s.id = (select (auth.jwt() ->> 'session_id')::uuid),
    /**
     * Whether the label above came from US or from GoTrue.
     *
     * The client backfills only when this is false AND the row is the current
     * session — it can only describe the browser it is running in, and a
     * write on every visit would be a round trip for a value that changes
     * about once a year.
     */
    d.session_id is not null
  from auth.sessions s
  left join public.session_devices d on d.session_id = s.id
  where s.user_id = (select auth.uid())
    and (s.not_after is null or s.not_after > now())
  order by s.id = (select (auth.jwt() ->> 'session_id')::uuid) desc,
           coalesce(s.refreshed_at at time zone 'UTC', s.created_at) desc;
$$;

-- The drop took the grants with it.
revoke all on function public.my_sessions() from public;
grant execute on function public.my_sessions() to authenticated;

comment on function public.my_sessions is
  'The caller''s own live sessions, with the device string and IP. Prefers '
  'the browser user agent recorded by us (0048) over auth.sessions.user_agent, '
  'which for an OAuth sign-in is our own server and reads "node".';
