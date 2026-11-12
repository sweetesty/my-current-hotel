-- =============================================================================
-- 0061 — Letting the application ask "is this caller an admin?"
--
-- `app.is_admin()` already exists and every policy uses it, but it lives in
-- schema `app`, which is not exposed through PostgREST and which
-- `authenticated` has no USAGE on. So an action that wants to check a role
-- before doing privileged work has nothing to call.
--
-- WHY NOT JUST READ THE SESSION.
--
-- The obvious alternative is to look at the roles on the session object the
-- application already holds. That value is shaped by our own code from a
-- token we decoded ourselves — convenient, and one refactor away from
-- trusting something a caller influenced. This asks POSTGRES, using the same
-- function every RLS policy uses, against the JWT the database itself
-- verified. One definition of "admin", not two.
--
-- It only ever answers about the CALLER. There is no user-id parameter,
-- because a function that takes one is a function that can be pointed at
-- somebody else.
-- =============================================================================

create or replace function public.is_admin_caller()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.is_admin();
$$;

comment on function public.is_admin_caller is
  'Whether the current caller holds an admin role, per app.is_admin() and the '
  'verified JWT. Takes no arguments by design — it can only ever answer about '
  'the caller. Convenience for server code; never a substitute for the RLS '
  'policy or the permission check inside a privileged function.';

revoke all on function public.is_admin_caller() from public;
grant execute on function public.is_admin_caller() to authenticated;
