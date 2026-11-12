-- =============================================================================
-- 0077 — How each account signs in
--
-- The admin user list shows an envelope beside every account, which reads as
-- "signs in with email" and is a guess. Some of these people have no password
-- at all — they signed up with Google — and the two cases need different
-- help: you can send one a password reset, and the other it would only
-- confuse.
--
-- The answer is in auth.identities, which no ordinary session may read and no
-- RLS policy can expose. Hence a SECURITY DEFINER function with an admin
-- check inside it.
--
-- Returns the PROVIDER NAMES only — never a provider id, access token or
-- anything else in that table. A screen that needs to draw one of two icons
-- needs one word.
-- =============================================================================

create or replace function public.sign_in_methods(p_user_ids uuid[])
returns table (user_id uuid, providers text[])
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.is_admin() then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if p_user_ids is null or array_length(p_user_ids, 1) is null then
    return;
  end if;

  if array_length(p_user_ids, 1) > 500 then
    raise exception 'too many accounts in one call' using errcode = 'check_violation';
  end if;

  return query
  select i.user_id, array_agg(distinct i.provider order by i.provider)
    from auth.identities i
   where i.user_id = any(p_user_ids)
   group by i.user_id;
end;
$$;

comment on function public.sign_in_methods is
  'Which providers each account can sign in with — "email", "google", or '
  'both. Admin only: auth.identities is not readable through RLS by design, '
  'and this exposes provider names and nothing else from it.';

revoke all on function public.sign_in_methods(uuid[]) from public, anon;
grant execute on function public.sign_in_methods(uuid[]) to authenticated;

-- -----------------------------------------------------------------------------
-- And for a person looking at their OWN account
--
-- A guest who signed up with Google and later tries a password reset deserves
-- to be told why it will not help. No admin check — it answers only about the
-- caller, and there is no id to pass.
-- -----------------------------------------------------------------------------
create or replace function public.my_sign_in_methods()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct i.provider order by i.provider), '{}'::text[])
    from auth.identities i
   where i.user_id = (select auth.uid());
$$;

comment on function public.my_sign_in_methods is
  'The caller''s own sign-in providers. Scoped to auth.uid() with no '
  'parameter, so it cannot be asked about anybody else.';

revoke all on function public.my_sign_in_methods() from public, anon;
grant execute on function public.my_sign_in_methods() to authenticated;
