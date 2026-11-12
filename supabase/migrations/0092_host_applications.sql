-- =============================================================================
-- 0092 — Hosting is applied for, not taken
--
-- become_host() granted the role to whoever asked. Any signed-in account
-- could make itself a host by submitting a listing, and nobody reviewed the
-- person — only, later, the listing. That is backwards for a marketplace
-- where the host holds the keys, takes the money and meets the guest.
--
-- It is also why "Hosting is not enabled on your account yet" appeared with
-- no way forward: the only route to the role was a submit button that had
-- already failed.
--
-- NOW: anyone may apply, an admin decides, and the role is granted by the
-- decision rather than by asking.
--
-- WHY A TABLE AND NOT A FLAG. An application has a history — who applied,
-- when, who decided, and on what basis. A boolean on profiles answers none of
-- those, and the first dispute about a rejected host is exactly when they are
-- needed. Re-application is allowed after a rejection, which is why the
-- unique index covers only PENDING rows.
-- =============================================================================

create table if not exists public.host_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,

  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'withdrawn')),

  -- What the applicant says about themselves. Deliberately short: the
  -- identity check does the verifying, this is context for the reviewer.
  about text,
  property_summary text,

  submitted_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references public.profiles(id),
  decision_note text
);

/**
 * One live application each.
 *
 * Partial on 'pending' so a rejected applicant can apply again — a decision
 * taken once should not bar somebody permanently, and the history stays
 * readable because the old row is kept rather than replaced.
 */
create unique index if not exists host_applications_one_pending
  on public.host_applications (user_id)
  where status = 'pending';

create index if not exists host_applications_queue
  on public.host_applications (status, submitted_at);

alter table public.host_applications enable row level security;

-- Applicants see their own; admins see the queue.
drop policy if exists host_applications_read on public.host_applications;
create policy host_applications_read on public.host_applications
  for select to authenticated
  using (user_id = (select auth.uid()) or app.is_admin());

-- Writes go through the functions below, never directly.
revoke all on public.host_applications from anon, authenticated;
grant select on public.host_applications to authenticated;

-- -----------------------------------------------------------------------------
-- Applying
-- -----------------------------------------------------------------------------
create or replace function public.apply_to_host(
  p_about text default null,
  p_property_summary text default null
)
returns public.host_applications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_row public.host_applications%rowtype;
begin
  v_uid := (select auth.uid());
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  if app.has_role('host') then
    raise exception 'you are already a host' using errcode = 'P0001';
  end if;

  -- A pending application is returned rather than duplicated, so pressing
  -- Apply twice is harmless.
  select * into v_row
    from public.host_applications
   where user_id = v_uid and status = 'pending';

  if found then
    return v_row;
  end if;

  insert into public.host_applications (user_id, about, property_summary)
  values (v_uid, nullif(btrim(p_about), ''), nullif(btrim(p_property_summary), ''))
  returning * into v_row;

  perform app.audit('host.applied', 'user', v_uid::text, 'Applied to host', null, null);

  return v_row;
end;
$$;

revoke all on function public.apply_to_host(text, text) from public, anon;
grant execute on function public.apply_to_host(text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Deciding
-- -----------------------------------------------------------------------------
create or replace function public.decide_host_application(
  p_application_id uuid,
  p_approve boolean,
  p_note text default null
)
returns public.host_applications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid;
  v_row public.host_applications%rowtype;
begin
  v_caller := (select auth.uid());

  if v_caller is null or not app.is_admin() then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  select * into v_row
    from public.host_applications where id = p_application_id for update;

  if not found then
    raise exception 'application_not_found' using errcode = 'P0002';
  end if;

  if v_row.status <> 'pending' then
    raise exception 'this application was already %', v_row.status using errcode = 'P0001';
  end if;

  if not p_approve and coalesce(btrim(p_note), '') = '' then
    -- A rejection without a reason is one the applicant cannot act on, and
    -- they are told the outcome either way.
    raise exception 'a rejection needs a reason' using errcode = 'check_violation';
  end if;

  update public.host_applications
     set status = case when p_approve then 'approved' else 'rejected' end,
         decided_at = now(),
         decided_by = v_caller,
         decision_note = nullif(btrim(p_note), '')
   where id = p_application_id
   returning * into v_row;

  if p_approve then
    /**
     * The grant IS the approval.
     *
     * Inserted here rather than left to the applicant to trigger, so there
     * is no window in which an approved host still cannot host. The role
     * trigger from 0086 sends them the welcome and what to do next.
     */
    insert into public.user_roles (user_id, role, granted_by)
    values (v_row.user_id, 'host', v_caller)
    on conflict (user_id, role) do update
      set revoked_at = null, granted_at = now(), granted_by = v_caller;
  else
    perform app.enqueue_notification(
      v_row.user_id, 'host_application_rejected',
      jsonb_build_object(
        'title', 'We could not approve your hosting application',
        'body', v_row.decision_note,
        'link', '/host/apply'
      )
    );
  end if;

  perform app.audit(
    case when p_approve then 'host.approved' else 'host.rejected' end,
    'user', v_row.user_id::text, v_row.decision_note, null, null
  );

  return v_row;
end;
$$;

revoke all on function public.decide_host_application(uuid, boolean, text) from public, anon;
grant execute on function public.decide_host_application(uuid, boolean, text) to authenticated;

-- -----------------------------------------------------------------------------
-- And close the back door
--
-- become_host() granted the role on request. Left in place it would make
-- every check above decorative — the listing submit calls it, so a rejected
-- applicant could still become a host by pressing Submit.
-- -----------------------------------------------------------------------------
create or replace function public.become_host()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception
    'hosting is granted by an approved application — call apply_to_host() instead'
    using errcode = 'P0001';
end;
$$;

comment on function public.become_host is
  'Refuses. Hosting used to be self-granted by anyone who asked; it is now '
  'decided by an admin through decide_host_application. Kept as a function '
  'so any caller fails loudly rather than silently doing nothing.';
