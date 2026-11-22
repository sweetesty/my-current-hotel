-- =============================================================================
-- 0106 — The scheduler has been failing every minute since 0100
--
-- 30 notifications sat unsent. The job ran on time, every minute, and every
-- run ended:
--
--   ERROR: cross-database references are not implemented:
--          extensions.net.http_post
--
-- pg_net registers its EXTENSION in the `extensions` namespace and creates
-- its FUNCTIONS in a schema called `net`. I read the first fact, assumed the
-- second followed from it, and wrote `extensions.net.http_post` — which
-- Postgres parses as database.schema.function and rejects outright. The
-- call is `net.http_post`.
--
-- It failed loudly into cron.job_run_details from the first minute. Nothing
-- was watching, which is why it went unnoticed for days: the whole point of
-- 0100 was that notifications stop depending on somebody remembering, and a
-- scheduler nobody checks is the same dependency wearing a different hat.
--
-- So this also records the failure where it will be seen. app.scheduler_health
-- reports any job whose last run failed, and the admin operations page can
-- read it. A job that cannot run should say so somewhere a person looks.
-- =============================================================================

create or replace function app.drain_notification_outbox()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_base text;
  v_key  text;
  v_due  int;
begin
  select count(*) into v_due
    from public.notification_outbox
   where sent_at is null
     and failed_at is null
     and coalesce(scheduled_for, now()) <= now();

  if v_due = 0 then
    return;
  end if;

  select value into v_base from public.scheduler_config where key = 'base_url';
  select value into v_key  from public.scheduler_config where key = 'service_key';

  if v_base is null or v_key is null then
    raise warning 'drain_notification_outbox: scheduler_config is not set';
    return;
  end if;

  -- net.http_post. The extension is registered in `extensions`; its
  -- functions live in `net`. Those are different things.
  perform net.http_post(
    url := v_base || '/api/cron/dispatch-notifications',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_key
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Somewhere a person can see that a job is broken.
-- -----------------------------------------------------------------------------

create or replace function app.scheduler_health()
returns table (
  job          text,
  last_run     timestamptz,
  last_status  text,
  last_message text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    j.jobname::text,
    d.start_time,
    d.status::text,
    left(coalesce(d.return_message, ''), 300)
  from cron.job j
  left join lateral (
    select *
      from cron.job_run_details r
     where r.jobid = j.jobid
     order by r.start_time desc
     limit 1
  ) d on true
  where app.is_admin()
  order by (d.status is distinct from 'succeeded') desc, j.jobname;
$$;

revoke all on function app.scheduler_health() from public, anon;
grant execute on function app.scheduler_health() to authenticated;

comment on function app.scheduler_health is
  'Last run of every scheduled job, failures first. 0100 scheduled a job '
  'that failed every minute for days because nothing reported it — the '
  'point of scheduling was to stop depending on somebody remembering.';
