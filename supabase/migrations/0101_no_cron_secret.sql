-- =============================================================================
-- 0101 — The scheduler stops needing a secret of its own
--
-- 0100 introduced a CRON_SECRET: a value generated here, stored in
-- scheduler_config, and requiring somebody to paste it into the host's
-- environment before any email could send. That is the by-hand setup this
-- work exists to remove, and it had already been asked for twice that it not
-- come back. It should not have been added.
--
-- The caller is Postgres. It already holds a credential the app already
-- knows: the service-role key. Reusing it adds no new variable, nothing to
-- configure, nothing to keep in step, and grants nothing extra — anyone
-- holding that key could reach this database directly.
--
-- So scheduler_config keeps the base URL and the service key, and the route
-- checks the same value it already has in its environment. Nothing to set up.
-- =============================================================================

delete from public.scheduler_config where key = 'cron_secret';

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
  select value into v_key  from public.scheduler_config where key = 'service_key';

  if v_base is null or v_key is null then
    raise warning 'drain_notification_outbox: scheduler_config is not set';
    return;
  end if;

  perform extensions.net.http_post(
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

comment on function app.drain_notification_outbox is
  'Calls the notification dispatcher when the outbox has work, authorising '
  'with the service-role key the app already holds. No separate cron secret: '
  'that meant a variable somebody had to set by hand before mail would send.';
