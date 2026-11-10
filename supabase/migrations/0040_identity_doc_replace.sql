-- =============================================================================
-- 0040 — A host must be able to REPLACE an identity document
--
-- The upload tile stuck on "Uploading…" and never finished.
--
-- identity-docs has three policies: INSERT for the owner, SELECT for admins,
-- DELETE for admins. No UPDATE for anyone. The uploader passes
-- `upsert: true` — which is correct, because the UI offers "tap to replace"
-- and a host who photographs their passport badly should be able to try
-- again — and upsert needs UPDATE permission. Storage refused with a 403 and
-- the component had no way to report it.
--
-- The owner may replace a file in their OWN folder and still cannot read one
-- back. That asymmetry is deliberate: write-only is what makes this bucket
-- safe for a passport scan, and reading is the admin reviewer's job alone.
-- =============================================================================

drop policy if exists identity_docs_own_replace on storage.objects;

create policy identity_docs_own_replace on storage.objects
  for update
  using (
    bucket_id = 'identity-docs'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'identity-docs'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

comment on policy identity_docs_own_replace on storage.objects is
  'Lets somebody overwrite their own identity document. Required for upsert, '
  'which the uploader uses so a bad photograph can be retaken. Reading is '
  'still admin-only — write-only is what makes this bucket safe for a '
  'passport scan.';

/**
 * A host may also remove a document they uploaded by mistake.
 *
 * Previously only an admin could delete, which meant a document uploaded to
 * the wrong slot stayed in a private bucket with no way for its owner to
 * withdraw it.
 */
drop policy if exists identity_docs_own_delete on storage.objects;

create policy identity_docs_own_delete on storage.objects
  for delete
  using (
    bucket_id = 'identity-docs'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
