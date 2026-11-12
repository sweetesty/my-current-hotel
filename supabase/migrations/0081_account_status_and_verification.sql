-- =============================================================================
-- 0081 — Suspending an account, and approving an identity
--
-- A sweep for controls with no handler found nineteen. Four of them are the
-- admin's only enforcement tools:
--
--     Suspend / Reinstate        on the user list AND the user detail page
--     Approve (identity)         on the verification queue AND the detail page
--
-- All four were decorative. So an admin looking at a fraudulent account could
-- read about it in detail and do nothing, and a host who uploaded their ID
-- waited forever for an approval nobody could give.
--
-- Both columns are already locked away from users: 0047 revoked
-- account_status and identity_status from the user-writable column grants
-- precisely so that nobody could verify or un-suspend themselves. The
-- consequence, which nothing supplied until now, is that an ADMIN path has to
-- exist.
-- =============================================================================

create or replace function public.set_account_status(
  p_user uuid,
  p_status text,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid;
  v_before text;
begin
  v_caller := (select auth.uid());

  if v_caller is null or not app.is_admin() then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  /**
   * An admin cannot suspend themselves.
   *
   * Not paternalism — it is the one action that would lock the platform's
   * only administrator out of the screen they would need to undo it.
   */
  if p_user = v_caller then
    raise exception 'you cannot change your own account status' using errcode = 'P0001';
  end if;

  if p_status not in ('active', 'suspended') then
    raise exception 'status must be active or suspended, not %', p_status
      using errcode = 'check_violation';
  end if;

  select account_status::text into v_before from public.profiles where id = p_user;

  if v_before is null then
    raise exception 'no such account' using errcode = 'P0002';
  end if;

  perform set_config('app.privileged', 'on', true);

  update public.profiles
     set account_status = p_status::public.account_status
   where id = p_user;

  perform set_config('app.privileged', 'off', true);

  perform app.audit(
    'account.' || p_status,
    'user',
    p_user::text,
    coalesce(p_reason, format('%s → %s', v_before, p_status)),
    jsonb_build_object('account_status', v_before),
    jsonb_build_object('account_status', p_status)
  );

  /**
   * The person is told, including why.
   *
   * A suspension discovered by failing to sign in, with no message, is how a
   * legitimate user concludes the site is broken rather than that they need
   * to contact support.
   */
  perform app.enqueue_notification(
    p_user,
    case when p_status = 'suspended' then 'account_suspended' else 'account_reinstated' end,
    jsonb_build_object(
      'title', case when p_status = 'suspended'
                    then 'Your account has been suspended'
                    else 'Your account has been reinstated' end,
      'body', coalesce(p_reason, case when p_status = 'suspended'
                                      then 'Contact support to discuss this.'
                                      else 'You can sign in and book as usual.' end),
      'link', '/account'
    )
  );
end;
$$;

comment on function public.set_account_status is
  'Admin suspension and reinstatement. account_status is not in the '
  'user-writable column grant (0047), so this is the only path to it — and '
  'an admin cannot suspend themselves out of the screen that would undo it.';

revoke all on function public.set_account_status(uuid, text, text) from public, anon;
grant execute on function public.set_account_status(uuid, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Identity verification
-- -----------------------------------------------------------------------------
create or replace function public.set_identity_status(
  p_user uuid,
  p_status text,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid;
  v_before text;
begin
  v_caller := (select auth.uid());

  if v_caller is null or not app.is_admin() then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  -- Verifying yourself is the whole reason this column is not user-writable.
  if p_user = v_caller then
    raise exception 'you cannot verify your own identity' using errcode = 'P0001';
  end if;

  if p_status not in ('unverified', 'pending', 'verified', 'rejected', 'expired') then
    raise exception 'unknown identity status %', p_status using errcode = 'check_violation';
  end if;

  select identity_status::text into v_before from public.profiles where id = p_user;

  if v_before is null then
    raise exception 'no such account' using errcode = 'P0002';
  end if;

  perform set_config('app.privileged', 'on', true);

  update public.profiles
     set identity_status = p_status::public.verification_status
   where id = p_user;

  perform set_config('app.privileged', 'off', true);

  perform app.audit(
    'identity.' || p_status,
    'user',
    p_user::text,
    coalesce(p_reason, format('%s → %s', v_before, p_status)),
    jsonb_build_object('identity_status', v_before),
    jsonb_build_object('identity_status', p_status)
  );

  perform app.enqueue_notification(
    p_user,
    'identity_' || p_status,
    jsonb_build_object(
      'title', case p_status
                 when 'verified' then 'Your identity is verified'
                 when 'rejected' then 'We could not verify your identity'
                 else 'Your identity check was updated' end,
      'body', coalesce(p_reason, case p_status
                 when 'verified' then 'You can now publish listings and receive payouts.'
                 when 'rejected' then 'Upload a clearer document and we will look again.'
                 else '' end),
      'link', '/account/verification'
    )
  );
end;
$$;

comment on function public.set_identity_status is
  'Admin decision on an identity check. identity_status is not user-writable '
  '(0047) — a host who could set it would be verifying themselves.';

revoke all on function public.set_identity_status(uuid, text, text) from public, anon;
grant execute on function public.set_identity_status(uuid, text, text) to authenticated;
