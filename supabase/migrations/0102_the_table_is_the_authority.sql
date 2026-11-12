-- =============================================================================
-- 0102 — "Hosting is not enabled on your account yet", to an approved host
--
-- app.roles() read the app_roles claim first and consulted public.user_roles
-- only when that claim was EMPTY. Its own comment called the table "Truth"
-- and said revocations take effect immediately. Neither was true: a
-- non-empty claim short-circuited the table entirely.
--
-- That holds fine while no token carries the claim. The moment one does, the
-- claim is a snapshot from when the token was minted, and anything granted
-- or revoked since is invisible for up to an hour.
--
-- The visible failure: an applicant is approved, the host role is written,
-- every screen says "you are approved to host", and create_listing_from_draft
-- still refuses them — because the role check behind it was reading a token
-- older than the decision. The same mistake sat in getSession and is fixed
-- there too.
--
-- The dangerous direction is the other one. A REVOKED admin keeps their
-- admin_super claim until their token expires, so this was not only an
-- inconvenience for new hosts: it was up to an hour of access after the
-- access was taken away.
--
-- So: the table, every time. The claim survives only as a fallback for the
-- case where the table read returns nothing at all.
-- =============================================================================

create or replace function app.roles()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    -- The table. One indexed read, and the only place a grant or a
    -- revocation actually lives.
    nullif(
      array(
        select ur.role::text
          from public.user_roles ur
         where ur.user_id = (select auth.uid())
           and ur.revoked_at is null
      ),
      '{}'::text[]
    ),
    -- The claim, only if that read produced nothing.
    array(select jsonb_array_elements_text((select auth.jwt()) -> 'app_roles')),
    '{}'::text[]
  );
$$;

comment on function app.roles is
  'The caller''s roles, read from public.user_roles — which is where grants '
  'and revocations happen, so both take effect at once. The app_roles claim '
  'is a fallback only: it is a snapshot from when the token was minted, and '
  'preferring it meant a revoked admin kept their access until expiry.';
