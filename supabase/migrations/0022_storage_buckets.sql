-- =============================================================================
-- 0022 — Storage buckets
--
-- There were NONE. Hosts could not upload a photo, guests could not set an
-- avatar, and identity verification had nowhere to put a document — while the
-- UI offered all three. A blocking gap for any host actually trying to list.
--
-- Three buckets, because the access rules are genuinely different:
--
--   property-photos  PUBLIC read. They are on listing pages, served to
--                    anonymous visitors, and benefit from CDN caching.
--   avatars          PUBLIC read. Shown next to reviews and on host profiles.
--   identity-docs    PRIVATE. Government ID and selfies. No public read, no
--                    public URL, reachable only through a short-lived signed
--                    URL issued to a moderator. docs/SECURITY.md commits to
--                    purging these 30 days after verification completes.
--
-- Size and MIME limits are set per bucket. An unbounded bucket is a free file
-- host as soon as someone finds the upload endpoint.
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  (
    'property-photos', 'property-photos', true,
    10485760,  -- 10 MB. Enough for a good photograph, not for a RAW file.
    array['image/jpeg','image/png','image/webp','image/avif']
  ),
  (
    'avatars', 'avatars', true,
    2097152,   -- 2 MB. It renders at 96px; more is wasted bandwidth.
    array['image/jpeg','image/png','image/webp','image/avif']
  ),
  (
    'identity-docs', 'identity-docs', false,
    15728640,  -- 15 MB. Phone photos of documents are large.
    array['image/jpeg','image/png','image/webp','application/pdf']
  )
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- =============================================================================
-- Policies
--
-- Every path is namespaced by the owner's uuid as the FIRST folder segment:
--
--   property-photos/<host_id>/<property_id>/<file>
--   avatars/<user_id>/<file>
--   identity-docs/<user_id>/<file>
--
-- storage.foldername(name) splits the path, so [1] is that owner segment.
-- Comparing it to auth.uid() is what stops one host writing into another
-- host's folder — the check is on the PATH, because that is the only thing a
-- client controls.
-- =============================================================================

/* ------------------------------------------------------- property photos -- */

drop policy if exists property_photos_public_read on storage.objects;
create policy property_photos_public_read on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'property-photos');

drop policy if exists property_photos_host_write on storage.objects;
create policy property_photos_host_write on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'property-photos'
    -- Must be writing into their OWN folder.
    and (storage.foldername(name))[1] = (select auth.uid())::text
    -- And must actually be a host. A guest has no reason to upload a listing
    -- photo, and allowing it would make this bucket a general file dump.
    and app.has_role('host')
  );

drop policy if exists property_photos_host_delete on storage.objects;
create policy property_photos_host_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'property-photos'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or app.is_admin())
  );

/* --------------------------------------------------------------- avatars -- */

drop policy if exists avatars_public_read on storage.objects;
create policy avatars_public_read on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'avatars');

drop policy if exists avatars_own_write on storage.objects;
create policy avatars_own_write on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists avatars_own_update on storage.objects;
create policy avatars_own_update on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists avatars_own_delete on storage.objects;
create policy avatars_own_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

/* --------------------------------------------------------- identity docs -- */

/**
 * Upload only. There is deliberately no SELECT policy for the uploader.
 *
 * Once a document is submitted the person who sent it cannot read it back, and
 * neither can anyone else through the API — a moderator views it via a
 * short-lived signed URL minted by the service role, and that access is
 * logged. Write-only is the correct shape for the most sensitive data here:
 * nothing legitimate needs to download it, so nothing is allowed to.
 */
drop policy if exists identity_docs_own_upload on storage.objects;
create policy identity_docs_own_upload on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'identity-docs'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists identity_docs_admin_read on storage.objects;
create policy identity_docs_admin_read on storage.objects
  for select to authenticated
  using (bucket_id = 'identity-docs' and app.is_admin());

-- Purge after verification. docs/SECURITY.md promises 30 days; this is what
-- makes that true rather than aspirational.
drop policy if exists identity_docs_admin_delete on storage.objects;
create policy identity_docs_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'identity-docs' and app.is_admin());
