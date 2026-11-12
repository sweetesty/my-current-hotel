-- =============================================================================
-- 0055 — A private bucket for transfer receipts
--
-- A bank transfer receipt shows an account number, an account name and often
-- a running balance. It is closer to an identity document than to a listing
-- photograph, so it gets the identity-docs treatment rather than the
-- property-photos one:
--
--     property-photos   public      anyone may read
--     transfer-proofs   PRIVATE     the uploader may write; only admins read
--
-- WRITE-ONLY FOR THE OWNER, exactly as in 0040. A guest may upload and
-- replace their own receipt and cannot read any back — including their own.
-- That asymmetry is deliberate: a bucket nobody can read from is a much
-- smaller problem if a path ever leaks, and the only party who needs to SEE a
-- receipt is the admin matching it to a bank statement.
--
-- The host is not on this list at all. Whether a booking is paid is the
-- host's business; how it was paid, and the guest's bank details, are not.
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'transfer-proofs',
  'transfer-proofs',
  false,
  10485760, -- 10MB: a photograph of a screen or a bank PDF
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

/**
 * Upload into your own folder.
 *
 * The first path segment must be the uploader's id, which is what makes
 * submit_transfer_claim's matching check meaningful — it refuses a claim
 * pointing at a path outside the caller's folder, so one guest cannot attach
 * another's receipt to their booking.
 */
drop policy if exists transfer_proofs_own_write on storage.objects;

create policy transfer_proofs_own_write on storage.objects
  for insert
  with check (
    bucket_id = 'transfer-proofs'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

/**
 * Replace your own — a receipt photographed badly should be retakeable.
 *
 * Needed for `upsert`, which is what the uploader uses. Same reasoning as
 * 0040, where its absence left the identity uploader stuck on "Uploading…"
 * with a 403 the component could not report.
 */
drop policy if exists transfer_proofs_own_replace on storage.objects;

create policy transfer_proofs_own_replace on storage.objects
  for update
  using (
    bucket_id = 'transfer-proofs'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'transfer-proofs'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

/**
 * Only admins may READ.
 *
 * Not the guest, and not the host. The guest already knows what they sent;
 * re-reading it serves nothing and keeps the bucket write-only, which is the
 * property that makes it safe.
 */
drop policy if exists transfer_proofs_admin_read on storage.objects;

create policy transfer_proofs_admin_read on storage.objects
  for select
  using (bucket_id = 'transfer-proofs' and app.is_admin());

comment on policy transfer_proofs_admin_read on storage.objects is
  'Transfer receipts are admin-read-only. They carry account numbers and '
  'balances, so the bucket is write-only for the uploader — the same shape '
  'as identity-docs.';
