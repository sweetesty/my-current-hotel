-- =============================================================================
-- 0011 — Expose role changes through the public schema
--
-- 0002 granted EXECUTE on app.grant_role to `authenticated`, which does nothing
-- on its own: `authenticated` has no USAGE on the `app` schema, so it cannot
-- name a function inside it. Verified against the live database —
--
--   set local role authenticated;
--   select app.grant_role(...);
--   ERROR: 42501: permission denied for schema app
--
-- That is the correct posture for `app` (it holds 30 privileged helpers and
-- none of them should be callable from a session), but it left guest-to-host
-- onboarding with no working path.
--
-- The fix is one narrow function in `public`, which is the only schema
-- PostgREST exposes. It self-grants `host` and nothing else, so there is no
-- role parameter for a caller to tamper with.
-- =============================================================================

revoke execute on function app.grant_role(uuid, user_role) from authenticated;
revoke execute on function app.revoke_role(uuid, user_role) from authenticated;

create or replace function public.become_host()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  -- A suspended or deleted account must not be able to acquire a new
  -- capability. account_status comes from the JWT, which the access token hook
  -- refreshes on every sign-in and token refresh.
  if coalesce(auth.jwt() ->> 'account_status', 'active') <> 'active' then
    raise exception 'account_not_active' using errcode = '42501';
  end if;

  -- No role parameter: this function can only ever grant 'host', to the
  -- caller, for the caller. Admin roles remain grant-only by an existing
  -- admin_super through app.grant_role, which no session can reach.
  insert into public.user_roles (user_id, role, granted_by)
  values (uid, 'host', uid)
  on conflict (user_id, role) do update
    set revoked_at = null, granted_at = now();

  perform app.audit('role.granted', 'user', uid::text, 'Opted into hosting');
end;
$$;

revoke all on function public.become_host() from public, anon;
grant execute on function public.become_host() to authenticated;

comment on function public.become_host is
  'Self-service guest-to-host upgrade. Takes no arguments by design: there is '
  'no role parameter to tamper with. The new role appears in the JWT on the '
  'next token refresh, not immediately — callers must refresh the session.';
