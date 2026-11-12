-- =============================================================================
-- 0048 — "Server or script" is the device you are reading this on
--
-- The Active sessions card listed, for one real person:
--
--     Server or script     102.91.5.93 · 44 minutes ago   [Current]
--     Chrome on Windows    102.91.5.93 · 57 minutes ago
--
-- The Current badge was right. The label was not.
--
-- auth.sessions.user_agent records whoever called GoTrue, and for an OAuth
-- sign-in that is OUR SERVER, not the browser. The Google flow redirects back
-- to /auth/callback, and exchangeCodeForSession() runs server-side in a Next
-- route handler — so GoTrue sees Node's user agent and stores the literal
-- string "node".
--
--     14:42  Mozilla/5.0 … Chrome/156 … Windows   <- password sign-in, client-side
--     15:53  node                                 <- Google sign-in, server-side
--
-- So every Google user — the path the product actively encourages — would see
-- their own current session described as a script. On a screen whose entire
-- job is "is anybody else signed in to my account?", that is worse than
-- showing nothing: it looks exactly like an intruder.
--
-- GoTrue offers no way to pass the browser's agent through the exchange, so
-- the browser's own value is recorded here instead, keyed by session.
-- =============================================================================

create table if not exists public.session_devices (
  /**
   * Keyed by the GoTrue session id, with no foreign key to auth.sessions.
   *
   * A real FK is not available — auth.sessions is managed by GoTrue, which
   * prunes rows on its own schedule, and a cascade from a table we do not own
   * is a dependency on another service's internals. Rows here are instead
   * filtered at read time against the live sessions, and a sweeper removes
   * what is left behind.
   */
  session_id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  user_agent text,
  ip text,
  updated_at timestamptz not null default now()
);

comment on table public.session_devices is
  'The BROWSER''s user agent for a session, recorded by us. '
  'auth.sessions.user_agent is whoever called GoTrue, which for an OAuth '
  'sign-in is our own server — so it reads "node" for every Google user.';

create index if not exists session_devices_user_idx
  on public.session_devices (user_id);

alter table public.session_devices enable row level security;
alter table public.session_devices force row level security;

/**
 * Readable by its owner, writable only through the function below.
 *
 * No INSERT or UPDATE policy is granted: if a caller could write this table
 * directly they could relabel their session as anything, which would make the
 * card misleading in the one direction that matters — an intruder naming
 * their session "Chrome on Windows".
 */
create policy session_devices_own_read on public.session_devices
  for select
  using (user_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- Recording it.
-- -----------------------------------------------------------------------------
create or replace function public.record_session_device(
  p_user_agent text,
  p_ip text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session uuid;
begin
  /**
   * Both identifiers come from the verified JWT, never from an argument.
   *
   * The caller supplies only the descriptive strings. They cannot say which
   * session the description belongs to, so this cannot be used to relabel
   * somebody else's — or another of their own.
   */
  v_session := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  if v_session is null then
    return;
  end if;

  insert into public.session_devices (session_id, user_id, user_agent, ip)
  values (v_session, (select auth.uid()), left(p_user_agent, 400), p_ip)
  on conflict (session_id) do update
    set user_agent = excluded.user_agent,
        ip         = excluded.ip,
        updated_at = now();
end;
$$;

comment on function public.record_session_device is
  'Stores the browser''s user agent against the caller''s current session. '
  'The session id and user id come from the JWT, so a caller can only ever '
  'describe the session they are using.';

revoke all on function public.record_session_device(text, text) from public;
grant execute on function public.record_session_device(text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- my_sessions() now prefers what the browser told us.
-- -----------------------------------------------------------------------------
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
  select
    s.id,
    s.created_at,
    coalesce(s.refreshed_at at time zone 'UTC', s.updated_at, s.created_at),
    /**
     * Ours first, GoTrue's as the fallback.
     *
     * A password sign-in happens in the browser, so auth.sessions already
     * holds the right string and no row exists here. An OAuth sign-in needs
     * the override. Falling back rather than requiring our row means a
     * session created before this migration still describes itself.
     */
    coalesce(d.user_agent, s.user_agent),
    coalesce(d.ip, host(s.ip)),
    s.id = (select (auth.jwt() ->> 'session_id')::uuid)
  from auth.sessions s
  left join public.session_devices d on d.session_id = s.id
  where s.user_id = (select auth.uid())
    and (s.not_after is null or s.not_after > now())
  order by s.id = (select (auth.jwt() ->> 'session_id')::uuid) desc,
           coalesce(s.refreshed_at at time zone 'UTC', s.created_at) desc;
$$;

/**
 * Clear out descriptions whose session has gone.
 *
 * GoTrue deletes sessions on sign-out and expiry; without this, the table
 * would accumulate a row per sign-in forever. Called by the existing cron
 * sweeper rather than on a trigger, because there is no trigger to hang it
 * on — auth.sessions is not ours.
 */
create or replace function public.prune_session_devices()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from public.session_devices d
   where not exists (select 1 from auth.sessions s where s.id = d.session_id);

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.prune_session_devices() from public;
grant execute on function public.prune_session_devices() to service_role;
