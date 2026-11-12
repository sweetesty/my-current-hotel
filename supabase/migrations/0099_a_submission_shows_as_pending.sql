-- =============================================================================
-- 0099 — Documents submitted, and the queue never heard about it
--
-- submit_identity_verification writes a row to identity_verifications with
-- status 'pending'. Every admin screen — the verification queue, the sidebar
-- badge, the applications list, the user detail page — reads
-- profiles.identity_status. Nothing ever connected the two, so a real
-- submission landed in one table while the screens that decide on it read
-- another and showed 'unverified'.
--
-- The effect: somebody completes the onboarding, uploads a national ID, a
-- back and a selfie, and is invisible to the person who has to approve them.
-- Two accounts were in exactly that state before this ran. The seeded demo
-- users appeared only because their profiles were written as 'pending'
-- directly, which is why the queue looked like it worked.
--
-- The submission is the thing that makes somebody pending. So the function
-- that records it says so, in the same transaction.
--
-- NOT 'verified'. Nothing a person submits about themselves can verify them;
-- that is an admin's decision, and set_identity_status is where it is made.
-- An already-verified profile is left alone for the same reason — a new
-- submission from a verified host is a re-check an admin asks for, not a
-- downgrade the form may impose.
-- =============================================================================

create or replace function app.sync_profile_identity_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles p
     set identity_status = new.status::text::public.verification_status
   where p.id = new.user_id
     and p.identity_status is distinct from 'verified'::public.verification_status;

  return new;
end;
$$;

drop trigger if exists sync_profile_identity_status on public.identity_verifications;
create trigger sync_profile_identity_status
  after insert or update of status on public.identity_verifications
  for each row execute function app.sync_profile_identity_status();

comment on function app.sync_profile_identity_status is
  'Keeps profiles.identity_status in step with the submission it describes. '
  'The admin screens read the profile column; submissions were written to '
  'identity_verifications only, so real applicants showed as unverified and '
  'never reached the queue.';

-- -----------------------------------------------------------------------------
-- Everyone already submitted and already invisible.
-- -----------------------------------------------------------------------------

update public.profiles p
   set identity_status = v.status::text::public.verification_status
  from public.identity_verifications v
 where v.user_id = p.id
   and p.identity_status is distinct from 'verified'::public.verification_status
   and p.identity_status is distinct from v.status::text::public.verification_status;
