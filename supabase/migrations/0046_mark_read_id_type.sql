-- =============================================================================
-- 0046 — mark_notifications_read took the wrong id type
--
-- 0045 declared it as `p_ids uuid[]`. notification_outbox.id is a BIGINT.
--
-- The function was created without complaint — plpgsql resolves `id = any(p_ids)`
-- when it runs, not when it is defined — so this would have failed only on the
-- first click of "mark read", with an operator-does-not-exist error that says
-- nothing about the real mistake. Every other id in this schema is a uuid,
-- which is exactly why it was easy to assume.
--
-- The uuid version is dropped rather than left beside the new one: two
-- overloads differing only in array type is an ambiguity waiting to be
-- resolved the wrong way.
-- =============================================================================

drop function if exists public.mark_notifications_read(uuid[]);

create or replace function public.mark_notifications_read(p_ids bigint[] default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  -- As in 0045: scoped to auth.uid() internally, never to an argument.
  update public.notification_outbox
     set read_at = now()
   where user_id = (select auth.uid())
     and read_at is null
     and (p_ids is null or id = any(p_ids));

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

comment on function public.mark_notifications_read is
  'Marks the caller''s notifications read; null marks all of them. Scoped to '
  'auth.uid() internally and takes no user id, so it cannot be aimed at '
  'another account.';

revoke all on function public.mark_notifications_read(bigint[]) from public;
grant execute on function public.mark_notifications_read(bigint[]) to authenticated;
