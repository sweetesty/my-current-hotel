-- =============================================================================
-- 0045 — Notifications belong to the person signed in
--
-- "I'm still seeing demo data in a new person's account."
-- "The demo data is supposed to be in the demo signed in."
--
-- Correct on both counts. /notifications is a client component that calls
--
--     notificationsFor(currentGuest.id)
--
-- `currentGuest` is one hardcoded fixture person, so a brand-new account was
-- shown Adaeze Okonkwo's notifications — "Abuja check-in in 8 days", "Fatima
-- replied about your Marrakech stay" — along with her unread badge of 2. The
-- data never belonged to the viewer and no query was ever scoped to them.
--
-- notification_outbox is the real table and already has per-user RLS. What it
-- lacked was any notion of having been READ, so the page could not have shown
-- a truthful unread count even once it was pointed at the right person.
-- =============================================================================

alter table public.notification_outbox
  add column if not exists read_at timestamptz;

comment on column public.notification_outbox.read_at is
  'When the recipient opened this notification in the app. Null means unread. '
  'Distinct from sent_at, which is when the dispatcher delivered it — an email '
  'can be sent and never read, and the bell count cares only about the latter.';

/**
 * Index the unread ones only.
 *
 * The badge query is "count mine where read_at is null", and read notifications
 * accumulate forever while unread ones stay few. A partial index stays small
 * for the life of the table instead of growing with history.
 */
create index if not exists notification_outbox_unread_idx
  on public.notification_outbox (user_id, created_at desc)
  where read_at is null;

-- -----------------------------------------------------------------------------
-- Marking as read.
-- -----------------------------------------------------------------------------
create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  /**
   * Null means "all of mine" — the Mark all read button.
   *
   * The user_id filter is not optional and is not taken from an argument. The
   * function bypasses RLS, so this predicate is the access control; a p_user_id
   * parameter would let any signed-in caller clear somebody else's badge.
   */
  update public.notification_outbox
     set read_at = now()
   where user_id = (select auth.uid())
     and read_at is null
     and (p_ids is null or id = any(p_ids));

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

comment on function public.mark_notifications_read is
  'Marks the caller''s notifications read; null marks all of them. Scoped to '
  'auth.uid() internally and takes no user id, so it cannot be aimed at '
  'another account.';

revoke all on function public.mark_notifications_read(uuid[]) from public;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;

/**
 * The recipient may set read_at on their own rows.
 *
 * The existing policies cover SELECT for the owner and full access for the
 * dispatcher's service role; nobody could UPDATE. Restricted to this one
 * column's purpose by the `with check` repeating the ownership test — a
 * recipient must not be able to reassign a notification to someone else.
 */
drop policy if exists notification_outbox_own_read_state on public.notification_outbox;

create policy notification_outbox_own_read_state on public.notification_outbox
  for update
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
