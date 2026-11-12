-- =============================================================================
-- 0086 — Nobody was welcomed
--
-- A person signs up, confirms their address with Supabase's own verification
-- mail, and then hears nothing from us at all. handle_new_user creates the
-- profile and enqueues nothing; become_host writes an audit row and enqueues
-- nothing. The only events that have ever reached notification_outbox are
-- booking and payment ones.
--
-- That matters most for hosting. Somebody opts in, lands on an empty
-- dashboard, and is told neither what happens next nor that anything
-- happened. The first listing is the step people abandon, and silence at that
-- moment is the cheapest possible way to lose them.
--
-- WHY THE WELCOME IS TIED TO CONFIRMATION, NOT SIGN-UP
--
-- An unconfirmed address is an address we do not know is theirs. Sending a
-- welcome to it is at best useless, and at worst a way to mail a stranger
-- whose address somebody typed by mistake. The trigger fires when
-- email_confirmed_at transitions to non-null, which is the moment the address
-- is proven and also the moment the person is actually in.
-- =============================================================================

create or replace function app.welcome_confirmed_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  -- Only the transition. An ordinary update to a long-confirmed account must
  -- not re-welcome them.
  if old.email_confirmed_at is not null or new.email_confirmed_at is null then
    return new;
  end if;

  select coalesce(nullif(btrim(display_name), ''), 'there')
    into v_name
    from public.profiles where id = new.id;

  perform app.enqueue_notification(
    new.id,
    'welcome',
    jsonb_build_object(
      'title', 'Welcome to My Current Hotel',
      'body', format(
        '%s, your account is ready. Your email is confirmed, so you can book, message hosts and leave reviews.',
        coalesce(v_name, 'Hello')
      ),
      'link', '/search',
      'icon', 'system',
      /**
       * The name travels in the payload.
       *
       * The dispatcher learns who somebody is by hydrating a BOOKING, and a
       * person who has just confirmed their address has none — so without
       * this the email would open "Your account is ready, there."
       */
      'name', v_name
    )
  );

  return new;
end;
$$;

drop trigger if exists welcome_confirmed_user on auth.users;
create trigger welcome_confirmed_user
  after update of email_confirmed_at on auth.users
  for each row execute function app.welcome_confirmed_user();

comment on function app.welcome_confirmed_user is
  'Welcomes a user once their address is CONFIRMED, not when they sign up — '
  'an unconfirmed address is one we have no reason to believe is theirs.';

-- -----------------------------------------------------------------------------
-- Becoming a host
--
-- A trigger on user_roles rather than an edit to become_host(), for the
-- reason 0075 gave: rewriting a function from memory is how 0063 lost a
-- notification, a refund row and an audit entry. A trigger also catches the
-- role being granted by any other route — an admin, a migration, a console.
-- -----------------------------------------------------------------------------
create or replace function app.welcome_new_host()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  if new.role::text <> 'host' or new.revoked_at is not null then
    return new;
  end if;

  select coalesce(nullif(btrim(display_name), ''), 'there')
    into v_name
    from public.profiles where id = new.user_id;

  perform app.enqueue_notification(
    new.user_id,
    'host_welcome',
    jsonb_build_object(
      'title', 'You are set up to host',
      'body',
        'Your next step is your first listing: photos, the address and what a night costs. '
        || 'Nothing goes live until you submit it and we have reviewed it, so you can start and come back.',
      'link', '/host/listings/new',
      'icon', 'system',
      'name', v_name
    )
  );

  return new;
end;
$$;

drop trigger if exists welcome_new_host on public.user_roles;
create trigger welcome_new_host
  after insert on public.user_roles
  for each row execute function app.welcome_new_host();

comment on function app.welcome_new_host is
  'Tells a new host what to do next. Opting in used to produce an audit row '
  'and silence, on a dashboard with nothing in it yet.';
