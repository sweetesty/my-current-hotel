-- =============================================================================
-- 0074 — Nobody has ever been an admin
--
-- Every admin screen reads nothing. Signed in as the only admin_super on the
-- platform, through RLS:
--
--     profiles    1      (their own)
--     properties  10     (the published ones anyone can see)
--     bookings    0
--     audit_log   0
--
-- So the admin dashboard showed no users, no bookings, no audit trail and no
-- newly signed-up hosts — and what little it did show was whatever seed rows
-- are publicly readable, which is why it all looked like demo data. It was
-- not a UI problem and the queries were not wrong. The admin simply was not
-- an admin as far as Postgres was concerned.
--
-- WHY. app.roles() reads the roles out of the JWT:
--
--     select coalesce(array(select jsonb_array_elements_text(auth.jwt() -> 'app_roles')), '{}')
--
-- and nothing puts `app_roles` into the JWT. That requires a Supabase custom
-- access token hook, which was never configured — so the array is always
-- empty, app.is_admin() is always false, and every `or app.is_admin()` clause
-- in every policy is dead code. Granting somebody admin_super in user_roles
-- had no effect whatsoever.
--
-- THE FIX: the JWT first, the TABLE second.
--
-- public.user_roles is the source of truth — it is where roles are granted,
-- revoked and audited. The JWT claim is a cache of it. Reading the claim when
-- it is present keeps the fast path; falling back to the table means a role
-- works the moment it is granted, whether or not the hook is ever set up, and
-- a REVOKED role stops working immediately rather than when the token next
-- rotates.
--
-- This cannot be spoofed: auth.uid() comes from the signature-verified token,
-- and the lookup is scoped to that id. A caller can no more choose their own
-- roles than before.
-- =============================================================================

create or replace function app.roles()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    -- Fast path: the claim, when an access-token hook has populated it.
    nullif(
      array(select jsonb_array_elements_text((select auth.jwt()) -> 'app_roles')),
      '{}'::text[]
    ),
    -- Truth: the table. Revocations take effect here immediately.
    array(
      select ur.role::text
        from public.user_roles ur
       where ur.user_id = (select auth.uid())
         and ur.revoked_at is null
    ),
    '{}'::text[]
  );
$$;

comment on function app.roles is
  'The caller''s roles: the app_roles JWT claim when present, otherwise '
  'public.user_roles. The claim alone meant every role check failed silently '
  'because no access-token hook was ever configured — granting admin_super '
  'did nothing at all.';

-- -----------------------------------------------------------------------------
-- The hook, for when it is wanted
--
-- Supabase calls this when minting an access token if it is configured as the
-- custom access token hook. Defining it now means turning the fast path on
-- later is a setting rather than a migration — and until then the fallback
-- above does the work.
-- -----------------------------------------------------------------------------
create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_roles text[];
  v_claims jsonb;
begin
  select array(
    select ur.role::text
      from public.user_roles ur
     where ur.user_id = (event ->> 'user_id')::uuid
       and ur.revoked_at is null
  ) into v_roles;

  v_claims := coalesce(event -> 'claims', '{}'::jsonb);
  v_claims := jsonb_set(v_claims, '{app_roles}', to_jsonb(v_roles), true);

  return jsonb_set(event, '{claims}', v_claims);
end;
$$;

comment on function public.custom_access_token_hook is
  'Adds app_roles to the access token. Configure as the custom access token '
  'hook to use the fast path in app.roles(); the table fallback makes this '
  'optional rather than required.';

grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
revoke execute on function public.custom_access_token_hook(jsonb) from authenticated, anon, public;
