-- =============================================================================
-- 0047 — A user could award themselves verified status
--
-- Found while checking that the new profile form could write what it needed.
--
-- profiles_update_self is:
--
--     using       (id = auth.uid())
--     with check  (id = auth.uid())
--
-- which is a correct answer to "whose row may I edit?" and no answer at all to
-- "which columns?". RLS does not restrict columns; column privileges do, and
-- `authenticated` held UPDATE on all 26 of them — including:
--
--     identity_status       the badge hosts trust when accepting a request
--     is_superhost          a status the platform awards on performance
--     account_status        suspended / banned
--     email_verified_at     the badge 0042 was just taught to set honestly
--     phone_verified_at
--     deleted_at            soft-delete
--     member_since          "member since 2019" on a day-old account
--
-- So this was enough to become a verified superhost:
--
--     PATCH /rest/v1/profiles?id=eq.<self>
--     { "identity_status": "verified", "is_superhost": true }
--
-- No server action was needed — PostgREST exposes the table directly and the
-- anon key is public by design. It also quietly defeated 0039, which goes to
-- the trouble of never letting submit_identity_verification() touch
-- identity_status, so that only an admin reviewer can grant it.
--
-- THE FIX: revoke UPDATE on the table and re-grant it column by column.
-- Nothing changes about who may edit a row; this decides what they may edit.
-- =============================================================================

revoke update on public.profiles from authenticated;

/**
 * What a person may change about themselves.
 *
 * This is the complete list — anything added to the table later is NOT
 * user-writable until it appears here, which is the right default. A column
 * that must be user-editable is a deliberate decision; a column that must not
 * be is easy to forget.
 */
grant update (
  display_name,
  given_name,
  family_name,
  bio,
  city,
  country_code,
  avatar_path,
  phone_e164,
  date_of_birth,
  preferred_currency,
  preferred_locale,
  timezone,
  marketing_opt_in
) on public.profiles to authenticated;

comment on policy profiles_update_self on public.profiles is
  'Restricts WHICH ROW you may update. It does not and cannot restrict which '
  'COLUMNS — that is the column-level grant in 0047. Both are required: '
  'without the policy anyone edits anyone, without the grant anyone awards '
  'themselves identity_status and is_superhost.';

/**
 * phone_e164 is writable, phone_verified_at is not.
 *
 * Changing your number is yours to do; asserting that the new one has been
 * proven is not. Clearing the verification when the number changes is the
 * database's job, not the caller's — otherwise the form would have to be
 * trusted to do it, and a form that merely omits a field is one refactor away
 * from leaving a stale "verified" badge on an unverified number.
 */
create or replace function app.clear_phone_verification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.phone_e164 is distinct from old.phone_e164 then
    new.phone_verified_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists clear_phone_verification on public.profiles;

create trigger clear_phone_verification
  before update of phone_e164 on public.profiles
  for each row execute function app.clear_phone_verification();
