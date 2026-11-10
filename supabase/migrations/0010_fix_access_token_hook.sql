-- =============================================================================
-- 0010 — Make the custom access token hook actually work
--
-- Two defects found by inspecting the live database after 0002 applied. Both
-- fail at RUNTIME, not at migration time, which is why nothing complained:
--
--   1. The function body selects `from user_roles` unqualified while pinning
--      search_path = ''. With an empty search path there is no schema to
--      resolve against, so the first login after enabling the hook raises
--      42P01 and Supabase falls back to issuing a token with no app_roles.
--
--   2. supabase_auth_admin had EXECUTE on the function but no USAGE on the
--      `app` schema. EXECUTE alone is not enough — you cannot name a function
--      in a schema you may not enter.
--
-- The blast radius if either is left in place is total: every RLS policy keys
-- off auth.jwt() -> 'app_roles'. An empty array means app.is_admin() and
-- app.has_role() return false for everyone, so hosts cannot see their own
-- properties and admins cannot moderate. It fails closed, which is the right
-- direction, but it fails for all users.
-- =============================================================================

-- Fix 1 — qualify every table reference.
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

-- Fix 2 — the auth admin must be able to enter the schema to call into it.
--
-- USAGE on the schema only. No table grants: the function is SECURITY DEFINER
-- and owned by postgres, which carries BYPASSRLS, so the body already reads
-- user_roles and profiles with full visibility. Granting supabase_auth_admin
-- direct SELECT on those tables would widen access for no benefit.
grant usage on schema app to supabase_auth_admin;
grant execute on function app.custom_access_token(jsonb) to supabase_auth_admin;

-- Belt and braces: the hook must never be callable by a user session, which
-- could otherwise mint itself arbitrary claims.
revoke execute on function app.custom_access_token(jsonb) from authenticated, anon, public;
