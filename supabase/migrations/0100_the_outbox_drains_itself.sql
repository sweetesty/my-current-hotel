-- =============================================================================
-- 0100 — Nothing was sending the email
--
-- notification_outbox is filled by triggers and drained by a dispatcher, and
-- the only things that ever called that dispatcher were a handful of server
-- actions. So an event raised by a trigger with no action behind it — the
-- welcome email on signup, the acknowledgement when an application arrives —
-- was written with sent_at null and sat there. Two real accounts had unsent
-- rows from hours earlier.
--
-- The Vercel cron that would have drained it was removed on purpose: the
-- Hobby plan allows one run a day, which is not a notification schedule, and
-- a daily email about a booking tomorrow is worse than none.
--
-- So the database schedules itself. pg_cron is already installed here, and
-- pg_net lets Postgres make the HTTP call — no platform scheduler, no secret
-- for anybody to rotate by hand, and nothing for me to nudge.
--
-- EVERY MINUTE. The dispatcher is idempotent (it claims rows before sending)
-- and returns immediately when the outbox is empty, so a minute is cheap and
-- is the difference between "they got the email" and "they assumed the form
-- was broken".
-- =============================================================================

create extension if not exists pg_net with schema extensions;

/**
 * Where to call, and with what.
 *
 * Held in a table rather than hard-coded so the URL can differ between this
 * project and a copy of it, and so the secret is readable by nobody: RLS
 * denies everything and only the scheduler, running as the table owner,
 * reads it.
 */
create table if not exists public.scheduler_config (
  key   text primary key,
  value text not null
);

alter table public.scheduler_config enable row level security;

comment on table public.scheduler_config is
  'Base URL and shared secret for the self-scheduled jobs. No policies by '
  'design: only SECURITY DEFINER scheduler functions may read it.';

create or replace function app.drain_notification_outbox()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_base   text;
  v_secret text;
  v_due    int;
begin
  -- Nothing waiting: do not spend an HTTP call on an empty queue.
  select count(*) into v_due
    from public.notification_outbox
   where sent_at is null
     and failed_at is null
     and coalesce(scheduled_for, now()) <= now();

  if v_due = 0 then
    return;
  end if;

  select value into v_base from public.scheduler_config where key = 'base_url';
  select value into v_secret from public.scheduler_config where key = 'cron_secret';

  if v_base is null or v_secret is null then
    -- Unconfigured is not an error worth failing a cron job over, but it is
    -- worth saying out loud rather than silently doing nothing forever.
    raise warning 'drain_notification_outbox: scheduler_config is not set';
    return;
  end if;

  perform extensions.net.http_post(
    url := v_base || '/api/cron/dispatch-notifications',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
end;
$$;

comment on function app.drain_notification_outbox is
  'Calls the notification dispatcher when the outbox has work. Scheduled by '
  'pg_cron so sending does not depend on somebody happening to use the site.';

-- -----------------------------------------------------------------------------
-- The schedule.
-- -----------------------------------------------------------------------------

select cron.unschedule('drain-notification-outbox')
 where exists (
   select 1 from cron.job where jobname = 'drain-notification-outbox'
 );

select cron.schedule(
  'drain-notification-outbox',
  '* * * * *',
  $job$ select app.drain_notification_outbox(); $job$
);
