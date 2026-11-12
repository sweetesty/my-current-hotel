-- =============================================================================
-- 0080 — A way to notify somebody from the application
--
-- app.enqueue_notification has existed since 0008, and it is in the `app`
-- schema, which PostgREST does not expose. So every notification on the
-- platform could only be sent from inside another database function — fine
-- for settlement and date changes, useless for anything decided in a server
-- action.
--
-- Moderation is the case that needed it: a moderator approves a listing with
-- an ordinary UPDATE (the transition trigger owns those rules), and there was
-- no way to tell the host it had happened.
--
-- ADMIN ONLY, deliberately. A function that lets a caller name the recipient
-- is a way to send anybody anything — a notification claiming to be from us,
-- in our own interface, saying whatever the sender likes. Guests and hosts
-- notify each other through the functions that own those flows, where the
-- recipient is derived from the booking rather than supplied.
-- =============================================================================

create or replace function public.notify_user(
  p_user uuid,
  p_event_key text,
  p_payload jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.is_admin() then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if p_user is null or p_event_key is null then
    raise exception 'a recipient and an event key are required' using errcode = '22023';
  end if;

  perform app.enqueue_notification(p_user, p_event_key, coalesce(p_payload, '{}'::jsonb));
end;
$$;

comment on function public.notify_user is
  'Sends a notification as the platform. Admin only — the recipient is a '
  'parameter, so anyone who could call it could message anybody as us.';

revoke all on function public.notify_user(uuid, text, jsonb) from public, anon;
grant execute on function public.notify_user(uuid, text, jsonb) to authenticated;
