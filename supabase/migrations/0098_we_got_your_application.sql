-- =============================================================================
-- 0098 — Nothing said "we have your application"
--
-- decide_host_application already tells somebody the outcome, approved or
-- refused. The beginning was silent: a person fills in twelve steps, uploads
-- their identity documents, presses Submit, and the only acknowledgement is
-- a line on a screen they are about to navigate away from. Then they wait,
-- with nothing in their inbox to say it arrived.
--
-- That silence is expensive here specifically. The next thing that happens
-- is a wait of up to two days for a human decision, and a wait with no
-- receipt is indistinguishable from a form that did not submit — which is
-- precisely what it was mistaken for.
--
-- A trigger rather than a line in the action, for the reason 0075, 0093 and
-- 0095 all gave: applications are also created by apply_to_host called from
-- the standalone form, and both routes deserve the same receipt.
--
-- Only on a genuinely new PENDING row. 0097 made apply_to_host idempotent, so
-- a returning host no longer inserts anything — and the auto-approved row it
-- writes for somebody who already had the role is not an application anybody
-- is waiting on.
-- =============================================================================

create or replace function app.notify_host_application_received()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status <> 'pending' then
    return new;
  end if;

  perform app.enqueue_notification(
    new.user_id,
    'host_application_received',
    jsonb_build_object(
      'title', 'We have your application to host',
      'body', 'A person reads every application — usually within two working '
              || 'days. We check who you are against the documents you '
              || 'uploaded before anything goes live. Everything you entered '
              || 'is saved, so once you are approved you can put your listing '
              || 'up without filling any of it in again. You will hear from '
              || 'us either way.',
      'link', '/host/apply',
      'icon', 'system'
    )
  );

  return new;
end;
$$;

drop trigger if exists notify_host_application_received on public.host_applications;
create trigger notify_host_application_received
  after insert on public.host_applications
  for each row execute function app.notify_host_application_received();

comment on function app.notify_host_application_received is
  'Acknowledges a host application the moment it arrives. The decision is '
  'already announced by decide_host_application; this covers the wait before '
  'it, which was silent and read as a form that had not submitted.';
