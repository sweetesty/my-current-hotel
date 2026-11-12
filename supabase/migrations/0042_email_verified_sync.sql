-- =============================================================================
-- 0042 — The profile never learns that an email was confirmed
--
-- "Why is email showing pending, how will it be confirmed?"
--
-- It never would have. auth.users.email_confirmed_at is set — by Google at
-- sign-up, or by clicking the link in a password signup — and nothing ever
-- copied it to profiles.email_verified_at, which is what the UI reads. So the
-- badge said Pending for every account on the platform, permanently, with no
-- action that could clear it.
--
--     auth.users.email_confirmed_at   true
--     profiles.email_verified_at      null
--
-- handle_new_user() creates the profile at signup, which for a password
-- signup is BEFORE confirmation — so copying it there alone is not enough.
-- It has to track later confirmations too, which is what the UPDATE trigger
-- below is for.
-- =============================================================================

create or replace function app.sync_email_verified()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  /**
   * Mirror auth's answer, never invent one.
   *
   * auth.users is the authority on whether an address has been proven. This
   * column exists so the application can ask the question without reaching
   * into the auth schema on every render.
   */
  if new.email_confirmed_at is distinct from old.email_confirmed_at then
    update public.profiles
       set email_verified_at = new.email_confirmed_at
     where id = new.id;
  end if;

  return new;
end;
$$;

drop trigger if exists sync_email_verified on auth.users;

create trigger sync_email_verified
  after update of email_confirmed_at on auth.users
  for each row execute function app.sync_email_verified();

comment on function app.sync_email_verified is
  'Copies auth.users.email_confirmed_at onto the profile when it changes. '
  'The profile column is what the UI reads; without this it stayed null '
  'forever and every account showed an unverified email it could not fix.';

-- -----------------------------------------------------------------------------
-- New signups: capture it at creation too.
--
-- An OAuth signup arrives already confirmed, so the UPDATE trigger never
-- fires for them — there is no change to observe.
-- -----------------------------------------------------------------------------
create or replace function app.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, given_name, family_name, email_verified_at)
  values (
    new.id,
    coalesce(
      new.raw_user_meta_data ->> 'display_name',
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      split_part(new.email, '@', 1)
    ),
    coalesce(new.raw_user_meta_data ->> 'given_name', ''),
    coalesce(new.raw_user_meta_data ->> 'family_name', ''),
    -- Already set for Google; null for a password signup until they click.
    new.email_confirmed_at
  )
  on conflict (id) do nothing;

  insert into public.user_roles (user_id, role)
  values (new.id, 'guest')
  on conflict do nothing;

  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Backfill everybody who already confirmed.
-- -----------------------------------------------------------------------------
update public.profiles p
   set email_verified_at = u.email_confirmed_at
  from auth.users u
 where u.id = p.id
   and u.email_confirmed_at is not null
   and p.email_verified_at is null;
