-- =============================================================================
-- 0053 — A host can show a guest another of their listings, inside the chat
--
-- "As a host, if I want to show the person other types of my property, how
--  will I send it to her to just check directly inside the chat?"
--
-- Today they cannot. There is no way to attach or reference a listing in a
-- conversation, so a host would paste a URL — and 0028's redaction may well
-- strip it, because a bare link in a pre-booking thread is indistinguishable
-- from the off-platform contact exchange that redaction exists to stop.
--
-- A SHARED LISTING IS A MESSAGE OF A DIFFERENT KIND, NOT AN ATTACHMENT.
--
-- The message carries a property id, and the recipient's client renders a card
-- from data it fetches itself. Three things fall out of that:
--
--   * nothing in the message body needs redacting — there is no free text to
--     smuggle a phone number through
--   * the card always shows the listing's CURRENT title, photo and price,
--     rather than a snapshot that goes stale the moment the host edits it
--   * an unpublished or deleted listing simply stops rendering, instead of
--     leaving a dead link in a conversation
--
-- WHAT A HOST MAY SHARE: their own listings, published, into a thread they are
-- already part of. Each of those is checked below, in the database, because a
-- picker that only offers your own listings is a convenience and not a
-- control.
-- =============================================================================

alter table public.messages
  add column if not exists shared_property_id uuid references public.properties (id) on delete set null;

comment on column public.messages.shared_property_id is
  'A listing referenced by this message, rendered as a card by the client. '
  'ON DELETE SET NULL so removing a listing leaves the conversation intact — '
  'the message survives, the card stops rendering.';

create index if not exists messages_shared_property_idx
  on public.messages (shared_property_id)
  where shared_property_id is not null;

/**
 * Readable, because 0028 revoked table-level SELECT on messages.
 *
 * That migration enumerated exactly which columns `authenticated` may read so
 * that `body` — the unredacted text — could be withheld. A new column is
 * therefore unreadable until it is named here, and the symptom would be a
 * card that never appears with no error to explain it.
 */
grant select (shared_property_id) on public.messages to authenticated;

-- -----------------------------------------------------------------------------
-- Sharing one.
-- -----------------------------------------------------------------------------
create or replace function public.share_listing(
  p_thread_id uuid,
  p_property_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid;
  v_message_id uuid;
  v_locked boolean;
begin
  v_caller := (select auth.uid());
  if v_caller is null then
    raise exception 'not signed in' using errcode = 'insufficient_privilege';
  end if;

  /**
   * 1. The caller must be IN the thread.
   *
   * Without this, knowing a thread id would be enough to post into a
   * stranger's conversation.
   */
  if not exists (
    select 1
      from public.thread_participants tp
     where tp.thread_id = p_thread_id
       and tp.user_id = v_caller
  ) then
    raise exception 'not a participant in this conversation'
      using errcode = 'insufficient_privilege';
  end if;

  -- A locked thread takes no new messages, of any kind.
  select t.is_locked into v_locked from public.threads t where t.id = p_thread_id;
  if coalesce(v_locked, false) then
    raise exception 'this conversation is closed' using errcode = 'check_violation';
  end if;

  /**
   * 2. The listing must be the CALLER'S OWN, and published.
   *
   * Own, because sharing somebody else's listing in a private conversation is
   * a way to advertise inventory you have no relationship with — and the
   * recipient would reasonably read it as a recommendation from their host.
   *
   * Published, because a draft is not bookable: sending one would invite a
   * guest to plan around a room that may never go live, and drafts can hold
   * placeholder prices.
   *
   * Checked here rather than only in the picker. A picker that lists your own
   * listings is a convenience; this is the control.
   */
  if not exists (
    select 1
      from public.properties p
     where p.id = p_property_id
       and p.host_id = v_caller
       and p.status = 'published'
       and p.deleted_at is null
  ) then
    raise exception 'you can only share your own published listings'
      using errcode = 'insufficient_privilege';
  end if;

  /**
   * The body is generated, not supplied.
   *
   * No caller-provided text means nothing to redact and nothing to smuggle a
   * contact detail through. A host who wants to say something about the
   * listing sends an ordinary message, which goes through the usual rules.
   */
  insert into public.messages (thread_id, sender_id, body, body_redacted, shared_property_id)
  values (p_thread_id, v_caller, 'Shared a listing', 'Shared a listing', p_property_id)
  returning id into v_message_id;

  update public.threads
     set last_message_at = now()
   where id = p_thread_id;

  return v_message_id;
end;
$$;

comment on function public.share_listing is
  'Posts a listing card into a conversation. Enforces that the caller is a '
  'participant, that the thread is open, and that the listing is their own '
  'and published. The message body is generated, so there is no free text to '
  'redact.';

revoke all on function public.share_listing(uuid, uuid) from public;
grant execute on function public.share_listing(uuid, uuid) to authenticated;
