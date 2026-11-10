-- =============================================================================
-- 0006 — Reviews, messaging, notifications, wishlists
-- =============================================================================

-- =============================================================================
-- Reviews
--
-- Double-blind: neither party sees the other's review until both are in or the
-- 14-day window closes. That is what stops reciprocal retaliation, which is the
-- failure mode of every review system that publishes immediately.
--
-- Only a COMPLETED booking can be reviewed, enforced by trigger. That single
-- rule is the difference between a trustworthy rating and an open comment box.
-- =============================================================================

create table if not exists reviews (
  id          uuid primary key default gen_random_uuid(),
  booking_id  uuid not null references bookings(id),
  property_id uuid references properties(id),
  author_id   uuid not null references profiles(id),
  subject_id  uuid not null references profiles(id),
  review_type review_type not null,
  status      review_status not null default 'pending',

  rating_overall       smallint not null check (rating_overall between 1 and 5),
  rating_cleanliness   smallint check (rating_cleanliness between 1 and 5),
  rating_accuracy      smallint check (rating_accuracy between 1 and 5),
  rating_checkin       smallint check (rating_checkin between 1 and 5),
  rating_communication smallint check (rating_communication between 1 and 5),
  rating_location      smallint check (rating_location between 1 and 5),
  rating_value         smallint check (rating_value between 1 and 5),

  body         text not null check (length(trim(body)) >= 20),
  -- Only the other party ever sees this; it is never published.
  private_note text,
  locale       text not null default 'en',
  trip_type    text,

  submitted_at  timestamptz not null default now(),
  published_at  timestamptz,
  flagged_count smallint not null default 0,
  helpful_count integer not null default 0,
  moderation_note text,

  unique (booking_id, review_type)
);

create index if not exists reviews_property_idx on reviews (property_id, published_at desc)
  where status = 'published';
create index if not exists reviews_subject_idx on reviews (subject_id) where status = 'published';

create table if not exists review_responses (
  review_id  uuid primary key references reviews(id) on delete cascade,
  author_id  uuid not null references profiles(id),
  body       text not null,
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Eligibility guard
-- -----------------------------------------------------------------------------

create or replace function app.enforce_review_eligibility()
returns trigger
language plpgsql
as $$
declare
  b public.bookings;
begin
  select * into b from public.bookings where id = new.booking_id;

  if not found then
    raise exception 'booking_not_found' using errcode = 'P0002';
  end if;

  if b.status <> 'completed' then
    raise exception 'only_completed_stays_can_be_reviewed' using errcode = '42501';
  end if;

  if new.review_type = 'guest_to_host' and b.guest_id <> new.author_id then
    raise exception 'author_did_not_stay_here' using errcode = '42501';
  end if;

  if new.review_type = 'host_to_guest' and b.host_id <> new.author_id then
    raise exception 'author_did_not_host_this_stay' using errcode = '42501';
  end if;

  if now() > b.check_out + interval '14 days' then
    raise exception 'review_window_closed' using errcode = '42501';
  end if;

  -- Derived, never trusted from the client.
  new.property_id := b.property_id;
  new.subject_id  := case when new.review_type = 'guest_to_host' then b.host_id else b.guest_id end;
  new.status      := 'pending';
  new.published_at := null;

  return new;
end;
$$;

drop trigger if exists reviews_eligibility on reviews;
create trigger reviews_eligibility
  before insert on reviews
  for each row execute function app.enforce_review_eligibility();

-- -----------------------------------------------------------------------------
-- Publish both sides the moment the second one lands.
-- The scheduled job handles the other case: the window simply closing.
-- -----------------------------------------------------------------------------

create or replace function app.publish_when_both_submitted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.reviews where booking_id = new.booking_id) >= 2 then
    update public.reviews
    set status = 'published', published_at = now()
    where booking_id = new.booking_id and status = 'pending';
  end if;
  return new;
end;
$$;

drop trigger if exists reviews_double_blind on reviews;
create trigger reviews_double_blind
  after insert on reviews
  for each row execute function app.publish_when_both_submitted();

create or replace function public.close_review_windows()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected integer;
begin
  with published as (
    update public.reviews r
    set status = 'published', published_at = now()
    from public.bookings b
    where r.booking_id = b.id
      and r.status = 'pending'
      and now() > b.check_out + interval '14 days'
    returning 1
  )
  select count(*) into affected from published;
  return affected;
end;
$$;

-- -----------------------------------------------------------------------------
-- Rating rollups, so the listing page never aggregates on read
-- -----------------------------------------------------------------------------

create or replace function app.sync_property_rating()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target uuid := coalesce(new.property_id, old.property_id);
begin
  if target is null then
    return coalesce(new, old);
  end if;

  update public.properties p
  set rating_avg = sub.avg_rating,
      rating_count = sub.cnt
  from (
    select avg(rating_overall)::numeric(3,2) as avg_rating, count(*) as cnt
    from public.reviews
    where property_id = target
      and status = 'published'
      and review_type = 'guest_to_host'
  ) sub
  where p.id = target;

  return coalesce(new, old);
end;
$$;

drop trigger if exists reviews_rating_rollup on reviews;
create trigger reviews_rating_rollup
  after insert or update or delete on reviews
  for each row execute function app.sync_property_rating();

create table if not exists content_flags (
  id          uuid primary key default gen_random_uuid(),
  entity_type text not null,
  entity_id   uuid not null,
  reporter_id uuid references profiles(id),
  reason      text not null,
  detail      text,
  status      text not null default 'open' check (status in ('open','reviewing','actioned','dismissed')),
  reviewed_by uuid references profiles(id),
  reviewed_at timestamptz,
  outcome     text,
  created_at  timestamptz not null default now()
);

-- =============================================================================
-- Messaging
-- =============================================================================

create table if not exists threads (
  id              uuid primary key default gen_random_uuid(),
  context         thread_context not null,
  booking_id      uuid references bookings(id),
  property_id     uuid references properties(id),
  subject         text,
  last_message_at timestamptz,
  is_locked       boolean not null default false,
  created_at      timestamptz not null default now()
);

create index if not exists threads_recent_idx on threads (last_message_at desc);

create table if not exists thread_participants (
  thread_id    uuid not null references threads(id) on delete cascade,
  user_id      uuid not null references profiles(id) on delete cascade,
  role         text not null check (role in ('guest','host','cohost','admin')),
  last_read_at timestamptz,
  is_muted     boolean not null default false,
  primary key (thread_id, user_id)
);

create index if not exists thread_participants_user_idx on thread_participants (user_id);

create table if not exists messages (
  id           uuid primary key default gen_random_uuid(),
  thread_id    uuid not null references threads(id) on delete cascade,
  sender_id    uuid references profiles(id),
  -- Raw text. REVOKED from `authenticated` in 0007 — moderators only.
  body         text not null,
  -- Contact details masked. This is what the UI actually renders pre-booking.
  body_redacted text,
  attachments  jsonb not null default '[]',
  is_system    boolean not null default false,
  system_event text,
  flagged      boolean not null default false,
  edited_at    timestamptz,
  deleted_at   timestamptz,
  created_at   timestamptz not null default now()
);

create index if not exists messages_thread_idx on messages (thread_id, created_at desc);

-- -----------------------------------------------------------------------------
-- Contact redaction
--
-- Taking the conversation off-platform is simultaneously the main fraud vector
-- and the main guest-harm vector: an off-platform booking has no refund
-- guarantee, no damage cover and no dispute process. We keep the raw text for
-- trust-and-safety review but render the masked version until a booking exists.
-- -----------------------------------------------------------------------------

create or replace function app.redact_contact_details(input text)
returns text
language sql
immutable
as $$
  select regexp_replace(
    regexp_replace(
      regexp_replace(
        coalesce(input, ''),
        '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[email hidden]', 'g'
      ),
      '(\+?\d[\d\s().-]{7,}\d)', '[phone number hidden]', 'g'
    ),
    '(https?://|www\.)\S+', '[link hidden]', 'g'
  );
$$;

create or replace function app.apply_message_redaction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  booking_confirmed boolean;
begin
  select exists (
    select 1 from public.threads t
    join public.bookings b on b.id = t.booking_id
    where t.id = new.thread_id
      and b.status in ('confirmed','in_stay','completed')
  ) into booking_confirmed;

  new.body_redacted := case
    when new.is_system or booking_confirmed then new.body
    else app.redact_contact_details(new.body)
  end;

  -- Flag for review when a pre-booking message tried to share contact details.
  if not booking_confirmed and new.body_redacted is distinct from new.body then
    new.flagged := true;
  end if;

  update public.threads
  set last_message_at = new.created_at
  where id = new.thread_id;

  return new;
end;
$$;

drop trigger if exists messages_redact on messages;
create trigger messages_redact
  before insert on messages
  for each row execute function app.apply_message_redaction();

-- =============================================================================
-- Notifications
-- =============================================================================

create table if not exists notification_preferences (
  user_id   uuid not null references profiles(id) on delete cascade,
  event_key text not null,
  channel   notification_channel not null,
  enabled   boolean not null default true,
  primary key (user_id, event_key, channel)
);

create table if not exists notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(id) on delete cascade,
  event_key  text not null,
  title      text not null,
  body       text,
  params     jsonb not null default '{}',
  link_path  text,
  icon       text not null default 'system',
  read_at    timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists notifications_unread_idx on notifications (user_id, created_at desc)
  where read_at is null;

-- -----------------------------------------------------------------------------
-- Transactional outbox
--
-- Rows are written in the SAME transaction as the state change that caused
-- them, and drained by a separate dispatcher. That is why a confirmed booking
-- can never silently fail to notify: if the booking committed, the notification
-- committed with it.
-- -----------------------------------------------------------------------------

create table if not exists notification_outbox (
  id            bigserial primary key,
  user_id       uuid not null references profiles(id) on delete cascade,
  channel       notification_channel not null,
  event_key     text not null,
  payload       jsonb not null,
  scheduled_for timestamptz not null default now(),
  attempts      smallint not null default 0,
  sent_at       timestamptz,
  failed_at     timestamptz,
  last_error    text,
  dedupe_key    text unique,
  created_at    timestamptz not null default now()
);

create index if not exists notification_outbox_pending_idx on notification_outbox (scheduled_for)
  where sent_at is null and failed_at is null;

-- =============================================================================
-- Wishlists & saved searches
-- =============================================================================

create table if not exists wishlists (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references profiles(id) on delete cascade,
  name        text not null,
  is_public   boolean not null default false,
  share_token text unique,
  created_at  timestamptz not null default now()
);

create table if not exists wishlist_items (
  wishlist_id uuid not null references wishlists(id) on delete cascade,
  property_id uuid not null references properties(id) on delete cascade,
  note        text,
  added_at    timestamptz not null default now(),
  primary key (wishlist_id, property_id)
);

create table if not exists saved_searches (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references profiles(id) on delete cascade,
  name            text,
  query           jsonb not null,
  alert_frequency text not null default 'never'
    check (alert_frequency in ('never','daily','weekly')),
  last_alerted_at timestamptz,
  created_at      timestamptz not null default now()
);

create table if not exists support_tickets (
  id          uuid primary key default gen_random_uuid(),
  reference   text unique not null,
  user_id     uuid not null references profiles(id),
  booking_id  uuid references bookings(id),
  category    text not null,
  priority    text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  status      text not null default 'open'
    check (status in ('open','pending','resolved','closed')),
  subject     text not null,
  assigned_to uuid references profiles(id),
  sla_due_at  timestamptz,
  resolved_at timestamptz,
  created_at  timestamptz not null default now()
);
