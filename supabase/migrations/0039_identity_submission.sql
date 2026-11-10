-- =============================================================================
-- 0039 — Submitting identity documents
--
-- The wizard's identity step has three drop zones, and each one's click
-- handler is:
--
--     onToggle={() => patch("verification", { frontUploaded: !v.frontUploaded })}
--
-- It flips a boolean. No file is chosen, nothing is uploaded, and the step
-- then validates as complete. So every host on the platform is "verified"
-- against documents that were never seen — which makes the identity check,
-- and the payout name-match that depends on it, decorative.
--
-- identity_verifications has only a SELECT policy, deliberately: a row here
-- is a claim about who somebody is, and a client that can insert one can
-- claim to be anybody. This is the controlled way in.
--
-- WHERE THE DOCUMENTS LIVE
--
-- The identity-docs bucket (0022) is PRIVATE and write-only for the uploader:
-- a host can put a file in their own folder and cannot read it back, and only
-- an admin can read any of it. That is the correct shape for a passport scan
-- and it needs no change here.
--
-- The table has no column for a file path — it was designed around an
-- external KYC provider, with provider_ref pointing at their record. A manual
-- review is the same shape: provider 'manual', provider_ref naming the folder
-- the documents were uploaded to.
-- =============================================================================

create or replace function public.submit_identity_verification(
  p_document_country text,
  p_folder text
)
returns public.identity_verifications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.identity_verifications;
  v_caller uuid := auth.uid();
begin
  if v_caller is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  /**
   * The folder must be the caller's own.
   *
   * Storage already refuses a write outside `<user-id>/`, but this row is
   * what an admin opens to decide whether somebody is who they say they are.
   * A reference pointing at another person's folder would put their passport
   * in front of a reviewer as evidence for a different account — which is
   * both a privacy breach and an identity-fraud route.
   */
  if split_part(p_folder, '/', 1) <> v_caller::text then
    raise exception 'folder_not_yours' using errcode = '42501';
  end if;

  if coalesce(trim(p_document_country), '') = '' then
    raise exception 'document_country_required' using errcode = '22023';
  end if;

  /**
   * One pending submission per person.
   *
   * Re-submitting replaces the pending row rather than queueing a second:
   * two pending claims for one account means a reviewer approves one and the
   * other sits forever, and nothing says which documents were the real ones.
   *
   * An already-VERIFIED row is left alone — re-verification is a separate
   * decision that belongs to an admin, not to whoever is filling in a form.
   */
  delete from public.identity_verifications
   where user_id = v_caller and status = 'pending';

  insert into public.identity_verifications (user_id, provider, provider_ref, status, document_country)
  values (v_caller, 'manual', p_folder, 'pending', upper(trim(p_document_country)))
  returning * into v_row;

  /**
   * The PROFILE's status is not touched.
   *
   * profiles.identity_status is what the payout name-match and the "verified
   * host" badge read. Letting a submission set it would mean uploading any
   * image marks you verified — the whole point is that a person decides.
   */

  return v_row;
end;
$$;

revoke all on function public.submit_identity_verification(text, text) from public, anon;
grant execute on function public.submit_identity_verification(text, text) to authenticated;

comment on function public.submit_identity_verification is
  'Records an identity document submission for manual review. Never sets '
  'profiles.identity_status — only a reviewer does that, or uploading any '
  'image would be enough to become verified.';
