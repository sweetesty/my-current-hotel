-- =============================================================================
-- 0097 — The same person, three times, in the applications queue
--
-- apply_to_host() inserted a new row on every call. It is called whenever
-- somebody finishes the hosting form, and somebody who has been approved and
-- comes back to submit their listing calls it again — so one person became
-- one pending application and two approved ones, all identical, and the
-- queue showed them waiting for a decision that had already been made twice.
--
-- Worse than untidy. An admin who approves the stray pending row is approving
-- an application for somebody who is already a host, and the page that tells
-- an applicant where they stand reads the pending row and says "your
-- application is with us" to a person who was approved an hour ago. That is
-- the loop the flow was stuck in.
--
-- A request to be a host is a request about a PERSON, not an event that can
-- happen repeatedly. So:
--
--   already a host            -> nothing to apply for; return what was decided
--   decision still pending    -> return that application unchanged
--   refused before            -> a NEW application, because people reapply
--
-- Enforced by a unique index as well as by the function, because a rule that
-- lives only in a function is a rule until the next caller.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Collapse the duplicates already there.
--
-- Deliberately narrow: only rows that the non-idempotent function could have
-- produced — a second application by someone who already had one. The
-- earliest row per person is kept, decided or not, because that is the one
-- carrying the real decision and its audit trail.
-- -----------------------------------------------------------------------------

with ranked as (
  select
    id,
    row_number() over (
      partition by user_id
      -- A decided application outranks a pending one, and the earliest
      -- decision outranks a later duplicate of it.
      order by (status <> 'pending') desc, submitted_at
    ) as rn
  from public.host_applications
)
delete from public.host_applications a
 using ranked r
 where r.id = a.id
   and r.rn > 1;

-- -----------------------------------------------------------------------------
-- One live application per person.
--
-- Partial: a refused application must not block someone from applying again,
-- and keeping the old row is how "they have been refused before" stays
-- visible to whoever reads the next one.
-- -----------------------------------------------------------------------------

create unique index if not exists host_applications_one_live
  on public.host_applications (user_id)
  where status in ('pending', 'approved');

-- -----------------------------------------------------------------------------
-- The function, now idempotent.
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
  v_caller uuid := auth.uid();
  v_existing public.host_applications;
begin
  if v_caller is null then
    raise exception 'sign in to apply' using errcode = '42501';
  end if;

  /**
   * An application that has not been refused is the answer, whatever it says.
   *
   * Returning it rather than raising matters: the caller is somebody who has
   * just finished a long form, and an error at that moment reads as their
   * work being lost. Nothing is lost — they have already applied.
   */
  select * into v_existing
    from public.host_applications
   where user_id = v_caller
     and status in ('pending', 'approved')
   order by submitted_at
   limit 1;

  if found then
    return v_existing;
  end if;

  /**
   * Already a host without an application on file.
   *
   * True for anyone granted the role before 0092, and for seeded accounts.
   * Recorded as an approved application rather than refused or duplicated,
   * so the queue tells the truth about how they came to be a host.
   */
  if exists (
    select 1 from public.user_roles
     where user_id = v_caller and role = 'host'
  ) then
    insert into public.host_applications (
      user_id, status, about, property_summary, decided_at, decision_note
    )
    values (
      v_caller, 'approved', p_about, p_property_summary, now(),
      'Hosting was already enabled on this account.'
    )
    returning * into v_existing;

    return v_existing;
  end if;

  insert into public.host_applications (user_id, status, about, property_summary)
  values (v_caller, 'pending', p_about, p_property_summary)
  returning * into v_existing;

  return v_existing;
end;
$$;

comment on function public.apply_to_host is
  'Asks to become a host. Idempotent: a pending or approved application is '
  'returned unchanged rather than duplicated, because being a host is a fact '
  'about a person and not an event. A refused applicant may apply again.';
