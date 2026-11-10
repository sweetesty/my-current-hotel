-- =============================================================================
-- 0036 — A photo row may only point at a file its owner uploaded
--
-- Found by verify-photos.mjs, which inserted a row whose storage_path sat in
-- ANOTHER user's folder and watched the database accept it.
--
-- The storage policy (0022) governs who may WRITE a file:
--
--     (storage.foldername(name))[1] = auth.uid()  AND  has_role('host')
--
-- It says nothing about which file a property_photos row may REFERENCE, and
-- ph_write only checks that the caller manages the property. So a host could
-- attach another host's uploaded object to their own listing — and the bucket
-- is public, so the result is republishing someone else's photograph under
-- your own listing, with no upload and no trace.
--
-- attachPhotosAction already rejects a foreign prefix. That is the right place
-- for the friendly error, but it must not be the ONLY place: anything reaching
-- PostgREST directly bypasses it entirely, and that is exactly how the test
-- found this.
--
-- Same lesson as 0027: a rule that lives in one layer and is enforced in
-- another is not enforced.
-- =============================================================================

create or replace function app.enforce_photo_path_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner text := split_part(new.storage_path, '/', 1);
begin
  /**
   * Admins and the service role are exempt.
   *
   * Moderation reattaches and migrations backfill, and neither uploaded the
   * file. auth.uid() is null for the service role, which is how the seed
   * script and any backfill reach this.
   */
  if auth.uid() is null or app.is_admin() then
    return new;
  end if;

  if v_owner <> auth.uid()::text then
    raise exception 'photo_not_uploaded_by_you' using errcode = '42501';
  end if;

  return new;
end;
$$;

comment on function app.enforce_photo_path_owner is
  'A property_photos row must reference a file in the caller''s own storage '
  'folder. Storage governs who may upload; this governs what a row may point '
  'at. Without it, one host can republish another host''s photograph.';

drop trigger if exists photo_path_owner on public.property_photos;
create trigger photo_path_owner
  before insert or update of storage_path on public.property_photos
  for each row execute function app.enforce_photo_path_owner();
