-- =============================================================================
-- 0028 — Messaging: hide the unredacted body, and give threads a way to start
--
-- TWO problems, found while wiring the message composer.
--
-- 1. THE REDACTION WAS COSMETIC.
--
--    apply_message_redaction writes the filtered text to `body_redacted` and
--    leaves the original in `body`. But `authenticated` holds a table-level
--    SELECT grant on public.messages, and messages_select admits any thread
--    participant — so the recipient of a pre-booking message could simply ask
--    for the column:
--
--        GET /rest/v1/messages?select=body
--
--    and read the phone number the platform believed it had removed. Every
--    control downstream of that redaction — taking payment on-platform, the
--    fraud protections that depend on it, the flag raised for moderation —
--    rested on a column anyone in the thread could read.
--
--    This is the same shape as the coordinates leak fixed in 0016: a derived
--    "safe" column published alongside the unsafe one it was derived from.
--    Writing a safe variant does nothing while the original stays readable.
--
-- 2. NO THREAD COULD BE CREATED.
--
--    There is no INSERT policy on threads or thread_participants, so starting
--    a conversation was impossible through PostgREST — correctly, because it
--    is three rows that must land together and because the participants must
--    be DERIVED. A client that supplies its own participant list can insert
--    itself into a conversation between two other people.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. `body` becomes unreadable to ordinary callers.
--
-- Revoking the column alone would do nothing: a table-level grant covers every
-- column, including ones never named. The table grant has to go first, then
-- the readable columns are enumerated. (0016's lesson, verbatim.)
--
-- INSERT keeps `body` — senders write the original and the trigger derives the
-- redaction from it. Only reading it back is closed.
-- -----------------------------------------------------------------------------
revoke select on public.messages from authenticated, anon;

grant select (
  id, thread_id, sender_id,
  -- `body` is deliberately absent. Everyone, including the sender, reads the
  -- redacted text. Showing the sender their original while the recipient sees
  -- it filtered hides the filtering from the only person who can act on it.
  body_redacted,
  attachments, is_system, system_event, flagged,
  edited_at, deleted_at, created_at
) on public.messages to authenticated;

comment on column public.messages.body is
  'The original text as sent. NOT readable by authenticated callers — they '
  'read body_redacted. Retained for moderation and dispute resolution, '
  'reachable only through app.read_message_raw() by a moderator.';

-- -----------------------------------------------------------------------------
-- 2. Starting a conversation.
--
-- Returns the thread id. If a thread already exists between these two people
-- about this property, it is REUSED rather than duplicated — otherwise every
-- enquiry opens a new thread and the inbox becomes unusable precisely when a
-- host is busiest.
-- -----------------------------------------------------------------------------
create or replace function public.start_thread(
  p_property_id uuid default null,
  p_booking_id uuid default null,
  p_subject text default null,
  p_body text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := auth.uid();
  v_other  uuid;
  v_thread uuid;
  v_prop   uuid := p_property_id;
begin
  if v_caller is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  if p_property_id is null and p_booking_id is null then
    raise exception 'property_or_booking_required' using errcode = '22023';
  end if;

  /**
   * Work out the counterparty from the subject of the conversation, never
   * from an argument.
   *
   * A booking names both sides, so the caller must be one of them and the
   * other is whoever they are not. A property names only its host, so the
   * caller is a prospective guest writing to that host.
   */
  if p_booking_id is not null then
    select case when b.guest_id = v_caller then b.host_id
                when b.host_id  = v_caller then b.guest_id end,
           b.property_id
      into v_other, v_prop
      from public.bookings b
     where b.id = p_booking_id;

    if v_other is null then
      -- Either no such booking, or the caller is not party to it. The two are
      -- deliberately indistinguishable.
      raise exception 'insufficient_privilege' using errcode = '42501';
    end if;
  else
    select p.host_id into v_other
      from public.properties p
     where p.id = p_property_id
       -- Only a listing that is actually live can be enquired about.
       and p.status = 'published';

    if v_other is null then
      raise exception 'property_not_found' using errcode = 'P0002';
    end if;

    if v_other = v_caller then
      raise exception 'cannot_message_yourself' using errcode = '22023';
    end if;
  end if;

  -- Reuse an existing conversation about the same thing between the same two
  -- people. Matched on booking when there is one, since a booking thread is
  -- the more specific conversation.
  select t.id into v_thread
    from public.threads t
   where (
           (p_booking_id is not null and t.booking_id = p_booking_id)
           or (p_booking_id is null and t.booking_id is null and t.property_id = v_prop)
         )
     and exists (select 1 from public.thread_participants tp
                  where tp.thread_id = t.id and tp.user_id = v_caller)
     and exists (select 1 from public.thread_participants tp
                  where tp.thread_id = t.id and tp.user_id = v_other)
   limit 1;

  if v_thread is null then
    insert into public.threads (booking_id, property_id, subject, context)
    values (
      p_booking_id, v_prop, p_subject,
      -- An enquiry about a listing and a conversation about a booking are
      -- different things: the second is already committed, and the redaction
      -- trigger and moderation both read this.
      case when p_booking_id is null then 'inquiry'::public.thread_context
           else 'booking'::public.thread_context end
    )
    returning id into v_thread;

    insert into public.thread_participants (thread_id, user_id, role)
    values (v_thread, v_caller, 'guest'), (v_thread, v_other, 'host');
  end if;

  if p_body is not null and length(trim(p_body)) > 0 then
    -- Inserted as the caller so apply_message_redaction treats it exactly like
    -- any other message. A first message is not privileged.
    insert into public.messages (thread_id, sender_id, body)
    values (v_thread, v_caller, p_body);
  end if;

  return v_thread;
end;
$$;

revoke all on function public.start_thread(uuid, uuid, text, text) from public, anon;
grant execute on function public.start_thread(uuid, uuid, text, text) to authenticated;

comment on function public.start_thread is
  'Opens (or reuses) a conversation about a property or booking. The '
  'counterparty is derived from the subject, never supplied — a caller who '
  'could name the participants could insert themselves into someone else''s '
  'conversation.';

-- -----------------------------------------------------------------------------
-- 3. Marking a thread read.
--
-- participants_mark_read already allows a participant to update their own row;
-- this just saves every caller from hand-writing the same PATCH.
-- -----------------------------------------------------------------------------
create or replace function public.mark_thread_read(p_thread_id uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.thread_participants
     set last_read_at = now()
   where thread_id = p_thread_id
     and user_id = auth.uid();
$$;

revoke all on function public.mark_thread_read(uuid) from public, anon;
grant execute on function public.mark_thread_read(uuid) to authenticated;
