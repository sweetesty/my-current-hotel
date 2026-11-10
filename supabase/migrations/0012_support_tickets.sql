-- =============================================================================
-- 0012 — Let support tickets be raised by signed-out visitors
--
-- support_tickets already exists (0006), built for an in-app ticket raised by
-- a signed-in user: user_id NOT NULL, a subject, a category.
--
-- The /help/contact form needs more than that. Somebody who cannot sign in —
-- locked out, suspended, never registered, or simply unable to reset their
-- password — is exactly the person who most needs to reach support, and a
-- NOT NULL user_id makes that impossible.
--
-- This ALTERs the existing table rather than creating a second one. Two tables
-- called "tickets" is how a support queue ends up with half its work invisible.
-- =============================================================================

-- A ticket from a signed-out sender has no user. Existing rows all have one,
-- so dropping the constraint is safe and needs no backfill.
alter table support_tickets alter column user_id drop not null;

-- Where to reply when there is no account to reply through.
alter table support_tickets add column if not exists reply_to text;

-- The body. 0006 only modelled a subject line, which is not enough to answer
-- anything. Range-checked to match the Zod schema on the route.
alter table support_tickets add column if not exists message text;

alter table support_tickets drop constraint if exists support_tickets_message_len;
alter table support_tickets
  add constraint support_tickets_message_len
  check (message is null or length(message) between 20 and 5000);

-- The contact form's own topic list. Kept separate from `category`, which 0006
-- left free-text for internal triage, so neither has to compromise.
alter table support_tickets add column if not exists topic text;

alter table support_tickets drop constraint if exists support_tickets_topic_valid;
alter table support_tickets
  add constraint support_tickets_topic_valid
  check (topic is null or topic in
    ('booking','payment','listing','hosting','account','safety','other'));

-- Free-text booking reference as typed by the sender. Deliberately NOT a
-- foreign key onto bookings: people mistype references, and a typo must not
-- reject the whole ticket. Resolution happens during triage.
alter table support_tickets add column if not exists booking_ref text;

-- Anonymous tickets need a generated reference; 0006 required the caller to
-- supply one.
alter table support_tickets
  alter column reference set default
    'MCH-SUP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

-- Either a signed-in user or a reply address — never neither, or the ticket is
-- unanswerable and silently rots in the queue.
alter table support_tickets drop constraint if exists support_tickets_reachable;
alter table support_tickets
  add constraint support_tickets_reachable
  check (user_id is not null or reply_to is not null);

create index if not exists support_tickets_queue_idx
  on support_tickets (priority desc, created_at)
  where status in ('open', 'pending');

-- -----------------------------------------------------------------------------
-- RLS
--
-- Inserts come from /api/support using the service role, which bypasses RLS —
-- so there is deliberately NO insert policy. Granting anon INSERT would make
-- this table an open spam target with nothing in front of it; the route
-- applies rate limiting first.
-- -----------------------------------------------------------------------------

drop policy if exists support_tickets_select_own on support_tickets;
create policy support_tickets_select_own on support_tickets
  for select to authenticated
  using (user_id = (select auth.uid()) or app.is_admin());

drop policy if exists support_tickets_admin_update on support_tickets;
create policy support_tickets_admin_update on support_tickets
  for update to authenticated
  using (app.is_admin())
  with check (app.is_admin());

comment on table support_tickets is
  'Support queue. In-app tickets carry user_id; contact-form tickets from '
  'signed-out visitors carry reply_to instead. Written only by the service '
  'role from /api/support, which rate limits first.';
