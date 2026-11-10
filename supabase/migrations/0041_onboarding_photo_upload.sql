-- =============================================================================
-- 0041 — A host-to-be cannot upload photos during onboarding
--
-- "I can't upload any pictures." Correct, and the reason is a chicken-and-egg:
--
--     property_photos_host_write  …AND app.has_role('host')
--
-- The host role is granted by become_host(), which submitListingAction calls
-- at SUBMIT — the end of a twelve-step wizard whose seventh step is photos.
-- So every first-time host was refused by the storage policy at step seven,
-- and the uploader had no way to explain why.
--
-- Nobody hit this earlier because every test uploaded as the seeded host,
-- who already had the role.
--
-- THE FIX, and why it is safe:
--
-- Writing bytes into your own folder is not a privilege worth gating. The
-- folder is still pinned to the uploader's own id, so nobody can write into
-- anybody else's space, and two separate controls still decide whether a file
-- can become part of a LISTING:
--
--   ph_write (0007)            the row needs can_manage_property
--   photo_path_owner (0036)    the row must point at your own folder
--
-- The role check is therefore redundant at the storage layer and actively
-- harmful at the only moment it fires.
-- =============================================================================

drop policy if exists property_photos_host_write on storage.objects;

create policy property_photos_host_write on storage.objects
  for insert
  with check (
    bucket_id = 'property-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

comment on policy property_photos_host_write on storage.objects is
  'Any signed-in user may upload into their OWN folder. The host role is not '
  'required here: it is granted at submit, after the photos step, so '
  'requiring it refused every first-time host. Whether a file becomes part '
  'of a listing is still gated by ph_write and the 0036 path-owner trigger.';

/**
 * They can also replace and remove their own uploads.
 *
 * The uploader offers both — a host re-picking a cover photo or deleting a
 * blurry one — and without these the file stays in a public bucket after the
 * UI says it has gone.
 */
drop policy if exists property_photos_own_update on storage.objects;

create policy property_photos_own_update on storage.objects
  for update
  using (
    bucket_id = 'property-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'property-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
