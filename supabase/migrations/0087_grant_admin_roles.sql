-- =============================================================================
-- 0087 — Making somebody an admin
--
-- There has never been a way to do it. admin@demo holds the only admin_super
-- on the platform, granted by a seed script, and every other admin role would
-- have to be inserted by hand with a SQL console. That is also why the demo
-- account cannot be deleted: doing so would leave nobody able to moderate a
-- listing, decide a dispute or suspend an account, with no route back.
--
-- THE RULES, and why each exists:
--
--   * Only admin_super grants or revokes. A support admin who could promote
--     themselves is not a support admin, and the lesser roles exist precisely
--     so that most staff cannot do everything.
--
--   * Nobody can change their own roles. Self-promotion is the attack this
--     whole table defends against, and an admin_super demoting themselves by
--     accident would strand the platform exactly as it is stranded now.
--
--   * The last admin_super cannot be revoked. A platform with no super admin
--     has no way to appoint one — the function that would do it checks for a
--     role nobody holds.
--
-- Revocation is a timestamp, not a delete: user_roles.revoked_at is what
-- app.roles() filters on, and keeping the row means the audit trail shows the
-- grant AND the revocation rather than a gap where a role used to be.
-- =============================================================================

create or replace function public.set_user_role(
  p_user uuid,
  p_role text,
  p_grant boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid;
  v_supers int;
begin
  v_caller := (select auth.uid());

  if v_caller is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  if not app.has_role('admin_super') then
    raise exception 'only a super admin can change roles' using errcode = '42501';
  end if;

  if p_user = v_caller then
    raise exception 'you cannot change your own roles' using errcode = 'P0001';
  end if;

  if p_role not in ('guest', 'host', 'admin_support', 'admin_moderator', 'admin_finance', 'admin_super') then
    raise exception 'unknown role %', p_role using errcode = 'check_violation';
  end if;

  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'no such account' using errcode = 'P0002';
  end if;

  /* ------------------------------------------------------------- revoke -- */
  if not p_grant then
    if p_role = 'admin_super' then
      select count(*) into v_supers
        from public.user_roles
       where role = 'admin_super' and revoked_at is null;

      if v_supers <= 1 then
        raise exception 'this is the last super admin — appoint another first'
          using errcode = 'P0001';
      end if;
    end if;

    update public.user_roles
       set revoked_at = now()
     where user_id = p_user
       and role = p_role::public.user_role
       and revoked_at is null;

    return;
  end if;

  /* -------------------------------------------------------------- grant -- */

  /**
   * Re-granting a revoked role revives the existing row.
   *
   * Inserting a second row would leave two records of the same role, one
   * revoked and one live, and any count of "who holds this" would have to
   * know which to believe.
   */
  update public.user_roles
     set revoked_at = null, granted_at = now(), granted_by = v_caller
   where user_id = p_user
     and role = p_role::public.user_role
     and revoked_at is not null;

  if not found then
    insert into public.user_roles (user_id, role, granted_by)
    values (p_user, p_role::public.user_role, v_caller)
    on conflict do nothing;
  end if;
end;
$$;

comment on function public.set_user_role is
  'Grants or revokes a role. admin_super only, never on yourself, and the '
  'last super admin cannot be revoked — a platform with none has no way to '
  'appoint one.';

revoke all on function public.set_user_role(uuid, text, boolean) from public, anon;
grant execute on function public.set_user_role(uuid, text, boolean) to authenticated;
