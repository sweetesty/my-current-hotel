-- =============================================================================
-- 0050 — Sign out one device, not just all of them
--
-- "I should be able to log other devices out."
--
-- Until now the only control was "Sign out everywhere", which also signs YOU
-- out. Somebody who spots a session they do not recognise should be able to
-- end that one and carry on, rather than having to kick themselves off every
-- device to get rid of it.
--
-- WHY THIS TOUCHES THE auth SCHEMA
--
-- GoTrue has no per-session revoke. Its API offers logout with scope local /
-- others / global, all keyed to the CALLER's token — there is no endpoint,
-- admin or otherwise, that names a single session to end. The session row is
-- the only real lever: GoTrue resolves it on every refresh, and
-- auth.refresh_tokens cascades from it:
--
--     refresh_tokens_session_id_fkey → auth.sessions  ON DELETE CASCADE
--
-- so removing the row invalidates the refresh chain in one statement.
--
-- The trade-off is deliberate and worth naming: this writes to a schema
-- GoTrue owns, and a future GoTrue migration could change its shape. The
-- alternative was a supported-but-wrong control — "sign out everywhere" as
-- the answer to "this one device looks wrong" — and a security screen that
-- cannot act on what it shows is not much of a security screen.
--
-- WHAT THIS DOES NOT DO
--
-- It does not expire an access token that has already been issued. Those are
-- self-contained JWTs, valid until they lapse (one hour by default), and
-- nothing in Postgres can recall one. So a revoked device keeps working for
-- up to an hour and then cannot refresh. The UI says so rather than implying
-- the device is cut off instantly — see the note in account-security.tsx.
-- =============================================================================

create or replace function public.revoke_my_session(p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current uuid;
  v_deleted integer;
begin
  v_current := nullif(auth.jwt() ->> 'session_id', '')::uuid;

  /**
   * Refuse to revoke the session making the request.
   *
   * Not a safety rail so much as a correctness one: doing it would log
   * somebody out from inside a page that then tries to re-render for them.
   * "Sign out everywhere" is the control for leaving, and it is right there.
   */
  if p_session_id = v_current then
    raise exception 'cannot revoke the current session'
      using errcode = 'check_violation';
  end if;

  /**
   * The user_id predicate IS the access control.
   *
   * SECURITY DEFINER bypasses RLS — and auth.sessions has none to bypass —
   * so without this clause any signed-in caller could end any session on the
   * platform by guessing a uuid. auth.uid() comes from the verified JWT and
   * cannot be supplied by the caller.
   */
  delete from auth.sessions s
   where s.id = p_session_id
     and s.user_id = (select auth.uid());

  get diagnostics v_deleted = row_count;

  -- Our own label for it is no longer describing anything.
  delete from public.session_devices d where d.session_id = p_session_id;

  -- False rather than an exception: a session that has already gone is the
  -- outcome the caller wanted, and two tabs racing should not error.
  return v_deleted > 0;
end;
$$;

comment on function public.revoke_my_session is
  'Ends one of the caller''s own sessions. Deleting the auth.sessions row '
  'cascades to auth.refresh_tokens, so the device cannot refresh — though an '
  'already-issued access token stays valid until it expires. Scoped to '
  'auth.uid() internally; refuses the caller''s current session.';

revoke all on function public.revoke_my_session(uuid) from public;
grant execute on function public.revoke_my_session(uuid) to authenticated;
