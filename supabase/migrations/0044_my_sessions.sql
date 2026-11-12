-- =============================================================================
-- 0044 — "This device" is what device?
--
-- The Active sessions card showed one hardcoded row:
--
--     This device
--     Active —            <- formatRelativeTime(user.lastActiveAt), never set
--
-- So the card that exists to answer "is anybody else signed in to my account?"
-- answered nothing. It did not list other sessions, it did not name this one,
-- and the timestamp was blank.
--
-- auth.sessions has had user_agent and ip all along. It is simply not
-- reachable: the auth schema is not exposed through PostgREST and
-- `authenticated` has no privileges on it.
-- =============================================================================

create or replace function public.my_sessions()
returns table (
  id uuid,
  created_at timestamptz,
  last_seen_at timestamptz,
  user_agent text,
  ip text,
  is_current boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  /**
   * Only ever the caller's own sessions.
   *
   * SECURITY DEFINER bypasses RLS, so the `where` clause here IS the access
   * control — auth.uid() comes from the verified JWT and cannot be supplied by
   * the caller. There is deliberately no parameter for whose sessions to list:
   * a function that takes a user id is one typo away from listing everybody's.
   */
  select
    s.id,
    s.created_at,
    -- refreshed_at is `timestamp without time zone` in auth.sessions; it is
    -- recorded in UTC, so it is stamped as UTC rather than assumed local.
    coalesce(s.refreshed_at at time zone 'UTC', s.updated_at, s.created_at),
    s.user_agent,
    host(s.ip),
    s.id = (select (auth.jwt() ->> 'session_id')::uuid)
  from auth.sessions s
  where s.user_id = (select auth.uid())
    and (s.not_after is null or s.not_after > now())
  order by s.id = (select (auth.jwt() ->> 'session_id')::uuid) desc,
           coalesce(s.refreshed_at at time zone 'UTC', s.created_at) desc;
$$;

comment on function public.my_sessions is
  'The caller''s own live sessions, with the device string and IP recorded by '
  'GoTrue. Powers the Active sessions card, which previously showed one '
  'hardcoded "This device" row with a blank timestamp. Takes no user id by '
  'design — SECURITY DEFINER plus a fixed auth.uid() filter is what keeps it '
  'from becoming a way to read other people''s sessions.';

revoke all on function public.my_sessions() from public;
grant execute on function public.my_sessions() to authenticated;
