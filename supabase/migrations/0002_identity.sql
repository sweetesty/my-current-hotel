-- =============================================================================
-- 0002 — Identity: profiles, roles, the RLS helper functions
--
-- The single most important rule in this file: a user's ROLE is never stored on
-- a row the user can edit. `profiles` is self-editable; `user_roles` is not, and
-- has no INSERT/UPDATE/DELETE policy for anyone. Role changes go through a
-- SECURITY DEFINER function that checks for admin_super and writes an audit row.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Precondition.
--
-- `profiles.id` is a foreign key onto auth.users, and the signup trigger below
-- attaches to that table. Both are created by Supabase itself. Failing here
-- with a readable message beats the cryptic 42P01 you get three statements
-- later when the REFERENCES clause cannot resolve.
-- -----------------------------------------------------------------------------

do $precheck$
begin
  if to_regclass('auth.users') is null then
    raise exception 'auth.users not found — this migration needs a Supabase project with its auth schema intact. Run supabase/diagnostics.sql to see what is present. Do NOT hand-create auth.users: Supabase manages it, and a hand-made copy will break sign-in.';
  end if;
end $precheck$;

create table if not exists profiles (
  id                 uuid primary key references auth.users(id) on delete cascade,
  display_name       text not null check (length(trim(display_name)) between 2 and 80),
  given_name         text,
  family_name        text,
  avatar_path        text,                                 -- Storage object path, NOT a URL
  bio                text check (bio is null or length(bio) <= 500),
  date_of_birth      date,                                 -- 18+ gating; never exposed publicly
  phone_e164         text,
  phone_verified_at  timestamptz,
  email_verified_at  timestamptz,
  preferred_locale   text not null default 'en',
  preferred_currency char(3) not null default 'NGN',
  timezone           text not null default 'Africa/Lagos',
  country_code       char(2),
  identity_status    verification_status not null default 'unverified',
  account_status     account_status not null default 'active',
  is_superhost       boolean not null default false,
  response_rate_pct  smallint check (response_rate_pct between 0 and 100),
  response_time_mins integer,
  member_since       date not null default current_date,
  marketing_opt_in   boolean not null default false,
  deleted_at         timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

drop trigger if exists profiles_updated_at on profiles;
create trigger profiles_updated_at
  before update on profiles
  for each row execute function app.set_updated_at();

-- -----------------------------------------------------------------------------
-- Roles
-- -----------------------------------------------------------------------------

create table if not exists user_roles (
  user_id    uuid not null references profiles(id) on delete cascade,
  role       user_role not null,
  granted_by uuid references profiles(id),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (user_id, role)
);

create index if not exists user_roles_active_idx on user_roles (user_id) where revoked_at is null;

-- -----------------------------------------------------------------------------
-- Audit log — append only. No UPDATE or DELETE policy exists for ANY role.
-- -----------------------------------------------------------------------------

create table if not exists audit_log (
  id          bigserial primary key,
  actor_id    uuid references profiles(id),
  actor_role  user_role,
  action      text not null,
  entity_type text not null,
  entity_id   text,
  summary     text,
  before      jsonb,
  after       jsonb,
  ip          inet,
  trace_id    text,
  created_at  timestamptz not null default now()
);

create index if not exists audit_log_entity_idx on audit_log (entity_type, entity_id, created_at desc);
create index if not exists audit_log_actor_idx  on audit_log (actor_id, created_at desc);

create or replace function app.audit(
  p_action text,
  p_entity_type text,
  p_entity_id text,
  p_summary text default null,
  p_before jsonb default null,
  p_after jsonb default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_log (actor_id, actor_role, action, entity_type, entity_id, summary, before, after)
  values (
    auth.uid(),
    (select role from public.user_roles
      where user_id = auth.uid() and revoked_at is null
      order by role desc limit 1),
    p_action, p_entity_type, p_entity_id, p_summary, p_before, p_after
  );
end;
$$;

-- =============================================================================
-- RLS helper functions
--
-- All are SECURITY DEFINER with a pinned empty search_path. The definer part is
-- not decoration: a policy that subqueries an RLS-protected table from inside
-- that same table's policy recurses infinitely (SQLSTATE 42P17). Running the
-- lookup as the definer breaks the cycle. Pinning search_path prevents a
-- search-path hijack against a definer function.
-- =============================================================================

-- Roles come from the JWT, injected by a custom access token hook. Reading them
-- from the token instead of the table avoids a subquery on EVERY row of EVERY
-- policy — the single biggest RLS performance decision in this schema.
create or replace function app.roles() returns text[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    array(select jsonb_array_elements_text(auth.jwt() -> 'app_roles')),
    '{}'::text[]
  );
$$;

create or replace function app.has_role(r text) returns boolean
language sql stable security definer set search_path = ''
as $$ select r = any(app.roles()); $$;

create or replace function app.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from unnest(app.roles()) x
    where x in ('admin_support','admin_moderator','admin_finance','admin_super')
  );
$$;

create or replace function app.is_active() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'account_status', 'active') = 'active';
$$;

-- =============================================================================
-- Role grant / revoke — the ONLY writable path into user_roles
-- =============================================================================

create or replace function app.grant_role(p_user uuid, p_role user_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Nobody may hand themselves, or anyone else, an admin role except super.
  if p_role::text like 'admin_%' and not app.has_role('admin_super') then
    raise exception 'insufficient_privilege: only admin_super may grant admin roles'
      using errcode = '42501';
  end if;

  -- Host is self-service; everything else requires an admin.
  if p_role = 'host' and p_user <> auth.uid() and not app.is_admin() then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if p_role = 'guest' and p_user <> auth.uid() and not app.is_admin() then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  insert into public.user_roles (user_id, role, granted_by)
  values (p_user, p_role, auth.uid())
  on conflict (user_id, role) do update set revoked_at = null, granted_at = now();

  perform app.audit('role.granted', 'user', p_user::text,
    format('Granted %s', p_role));
end;
$$;

revoke all on function app.grant_role(uuid, user_role) from public;
grant execute on function app.grant_role(uuid, user_role) to authenticated;

create or replace function app.revoke_role(p_user uuid, p_role user_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.has_role('admin_super') then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  update public.user_roles set revoked_at = now()
  where user_id = p_user and role = p_role;

  perform app.audit('role.revoked', 'user', p_user::text, format('Revoked %s', p_role));
end;
$$;

revoke all on function app.revoke_role(uuid, user_role) from public;
grant execute on function app.revoke_role(uuid, user_role) to authenticated;

-- =============================================================================
-- Signup trigger — creates the profile and the default guest role
-- =============================================================================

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
      nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      split_part(new.email, '@', 1)
    ),
    new.raw_user_meta_data ->> 'given_name',
    new.raw_user_meta_data ->> 'family_name',
    new.email_confirmed_at
  );

  -- Everyone starts as a guest. Host is opted into; admin is granted, never claimed.
  insert into public.user_roles (user_id, role) values (new.id, 'guest');

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function app.handle_new_user();

-- =============================================================================
-- Custom access token hook — mirrors roles into the JWT
--
-- Register in Supabase: Authentication → Hooks → Customize Access Token.
-- =============================================================================

create or replace function app.custom_access_token(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  claims jsonb;
  user_roles_arr text[];
  status text;
begin
  select coalesce(array_agg(role::text), '{}')
    into user_roles_arr
  from public.user_roles
  where user_id = (event ->> 'user_id')::uuid and revoked_at is null;

  select account_status::text into status
  from public.profiles where id = (event ->> 'user_id')::uuid;

  claims := coalesce(event -> 'claims', '{}'::jsonb);
  claims := jsonb_set(claims, '{app_roles}', to_jsonb(user_roles_arr));
  claims := jsonb_set(claims, '{account_status}', to_jsonb(coalesce(status, 'active')));

  return jsonb_set(event, '{claims}', claims);
end;
$$;

grant execute on function app.custom_access_token(jsonb) to supabase_auth_admin;
revoke execute on function app.custom_access_token(jsonb) from authenticated, anon, public;

-- =============================================================================
-- Public projection — what other users may see of a profile
--
-- security_invoker = off so the view bypasses the caller's RLS on `profiles`
-- and exposes ONLY these columns. Base-table reads stay locked to the owner.
-- =============================================================================

-- Dropped rather than CREATE OR REPLACE: replace refuses any change to the
-- column list, which makes it useless for a re-runnable migration.
drop view if exists public_profiles;

create view public_profiles
with (security_invoker = off) as
  select id, display_name, avatar_path, bio, is_superhost, member_since,
         country_code, response_rate_pct, response_time_mins, identity_status
  from profiles
  where account_status = 'active' and deleted_at is null;

grant select on public_profiles to anon, authenticated;

-- -----------------------------------------------------------------------------
-- Supporting tables
-- -----------------------------------------------------------------------------

create table if not exists identity_verifications (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references profiles(id) on delete cascade,
  provider        text not null,
  provider_ref    text,
  status          verification_status not null default 'pending',
  document_country char(2),
  failure_reason  text,
  reviewed_by     uuid references profiles(id),
  reviewed_at     timestamptz,
  created_at      timestamptz not null default now()
);

create table if not exists consent_records (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references profiles(id) on delete cascade,
  consent_type   text not null,
  granted        boolean not null,
  policy_version text not null,
  ip             inet,
  created_at     timestamptz not null default now()
);

create table if not exists user_sessions_meta (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references profiles(id) on delete cascade,
  ip          inet,
  user_agent  text,
  last_seen_at timestamptz not null default now(),
  revoked_at  timestamptz
);
