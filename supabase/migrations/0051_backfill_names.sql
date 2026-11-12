-- =============================================================================
-- 0051 — A signed-in guest was asked to type a name we already had
--
-- "My details should be remembered."
--
-- Checkout prefilled the email and left First name and Last name empty,
-- because profiles.given_name and family_name are NULL for accounts created
-- through Google:
--
--     display_name  'Esther Olukorede'
--     given_name     null
--     family_name    null
--
-- handle_new_user() reads raw_user_meta_data ->> 'given_name', which Google
-- does not always send — some tokens carry only `name` / `full_name`. The
-- coalesce fell through to '' and nothing ever filled it in.
--
-- Two halves, and both are needed:
--   this file   — new signups derive the parts, existing rows are backfilled
--   profiles.ts — the read falls back to splitting display_name anyway, so
--                 the next provider that omits them does not reintroduce the
--                 blank form
-- =============================================================================

create or replace function app.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_display text;
begin
  v_display := coalesce(
    new.raw_user_meta_data ->> 'display_name',
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'name',
    split_part(new.email, '@', 1)
  );

  insert into public.profiles (id, display_name, given_name, family_name, email_verified_at)
  values (
    new.id,
    v_display,
    /**
     * The provider's own fields first, the display name split as a fallback.
     *
     * split_part(v_display, ' ', 1) takes the first word; the regexp strips
     * that first word and keeps the remainder, so "Mary Jane Watson" gives
     * "Mary" and "Jane Watson" rather than losing the middle name.
     *
     * nullif(..., '') matters: an empty string here would look filled-in to
     * the `||` fallback in the read layer and defeat it.
     */
    coalesce(
      nullif(new.raw_user_meta_data ->> 'given_name', ''),
      nullif(split_part(v_display, ' ', 1), '')
    ),
    coalesce(
      nullif(new.raw_user_meta_data ->> 'family_name', ''),
      nullif(regexp_replace(v_display, '^\S+\s*', ''), '')
    ),
    -- Already set for Google; null for a password signup until they click.
    new.email_confirmed_at
  )
  on conflict (id) do nothing;

  insert into public.user_roles (user_id, role)
  values (new.id, 'guest')
  on conflict do nothing;

  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Backfill everyone already affected.
--
-- Only where the column is genuinely empty — a name somebody typed themselves
-- is the authority and must not be overwritten by a guess from their display
-- name.
-- -----------------------------------------------------------------------------
update public.profiles
   set given_name = coalesce(nullif(given_name, ''), nullif(split_part(display_name, ' ', 1), '')),
       family_name = coalesce(nullif(family_name, ''), nullif(regexp_replace(display_name, '^\S+\s*', ''), ''))
 where (given_name is null or given_name = '' or family_name is null or family_name = '')
   and coalesce(display_name, '') <> '';
