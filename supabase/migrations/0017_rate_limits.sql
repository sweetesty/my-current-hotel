-- =============================================================================
-- 0017 — Rate limiting in Postgres
--
-- The limiter was Upstash-or-nothing. Without Redis it fell back to an
-- in-memory counter, which on serverless means every warm instance keeps its
-- own tally and the real limit becomes (limit × instances). Because that is
-- useless, the limiter failed CLOSED in production on auth and payments — so
-- deploying without Redis made sign-in and checkout return 429 to everyone.
--
-- That is a launch blocker created by a missing optional dependency, and it is
-- avoidable: there is already a database, and it is already shared by every
-- instance. Postgres is slower than Redis for this, but a single indexed
-- upsert on a tiny table is a few milliseconds, and correct beats fast for a
-- control whose whole job is to stop credential stuffing.
--
-- Order of preference becomes: Redis if configured, else Postgres, else memory
-- (development only).
-- =============================================================================

create table if not exists rate_limits (
  -- "rl:auth:sign-in:102.89.x.x" — rule key plus identifier.
  key          text primary key,
  count        integer not null default 0,
  window_start timestamptz not null default now(),
  expires_at   timestamptz not null
);

-- Supports the sweep below. Partial on nothing — every row eventually expires.
create index if not exists rate_limits_expires_idx on rate_limits (expires_at);

-- -----------------------------------------------------------------------------
-- Consume one unit of quota, atomically.
--
-- The INSERT ... ON CONFLICT is a single statement, so two concurrent requests
-- cannot both read 4 and both write 5. That atomicity is the entire point: a
-- read-then-write limiter is one a determined attacker simply races.
--
-- Fixed window rather than sliding. It permits a burst across a boundary,
-- which is an acceptable trade for one round trip and no stored request log.
-- -----------------------------------------------------------------------------
create or replace function public.consume_rate_limit(
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
returns table (allowed boolean, remaining integer, reset_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_expires timestamptz;
begin
  insert into public.rate_limits (key, count, window_start, expires_at)
  values (p_key, 1, now(), now() + make_interval(secs => p_window_seconds))
  on conflict (key) do update
    set
      -- Window elapsed: start a fresh one rather than carrying the old count.
      count = case
        when public.rate_limits.expires_at < now() then 1
        else public.rate_limits.count + 1
      end,
      window_start = case
        when public.rate_limits.expires_at < now() then now()
        else public.rate_limits.window_start
      end,
      expires_at = case
        when public.rate_limits.expires_at < now()
          then now() + make_interval(secs => p_window_seconds)
        else public.rate_limits.expires_at
      end
  returning public.rate_limits.count, public.rate_limits.expires_at
  into v_count, v_expires;

  return query select v_count <= p_limit, greatest(0, p_limit - v_count), v_expires;
end;
$$;

-- Called only by the server with the service role. Never from a session: a
-- client that could call this could also exhaust somebody else's quota by
-- passing their key.
revoke all on function public.consume_rate_limit(text, integer, integer)
  from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Housekeeping. Expired rows are dead weight and the table would otherwise
-- grow with every distinct IP forever.
-- -----------------------------------------------------------------------------
create or replace function public.sweep_rate_limits()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  delete from public.rate_limits where expires_at < now() - interval '1 hour';
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.sweep_rate_limits() from public, anon, authenticated;

alter table rate_limits enable row level security;
alter table rate_limits force row level security;
revoke all on rate_limits from anon, authenticated;

-- No policies, deliberately. Only the service role touches this table, and it
-- bypasses RLS — so there is no path from a user session to another user's
-- counter.

select cron.schedule('sweep-rate-limits', '*/15 * * * *',
  $$ select public.sweep_rate_limits(); $$);
