-- =============================================================================
-- 0094 — "Queen Esther Ajanaku" became first name Queen, surname Esther Ajanaku
--
-- 0051 split a provider's display name at the FIRST space and kept the
-- remainder as the family name, and its own comment argued for it: "Mary Jane
-- Watson" gives "Mary" and "Jane Watson" rather than losing the middle name.
-- Nothing is lost either way. The question is which half the middle name
-- belongs to, and it belongs to the given names — Jane Watson is not anybody's
-- surname.
--
-- Nigerian names make this worse than cosmetic. Plenty of people carry two
-- given names and one family name, so the old rule mislabels the common case
-- rather than an edge one, and the wrong surname is what then appears on the
-- account page, in a host's guest list and on an identity check.
--
-- Split at the LAST space: everything before it is given, the final word is
-- the family name. A single word stays a given name with no surname, which is
-- honest — better an empty field the person fills in than a confident guess.
--
-- STILL A GUESS. Where a provider sends given_name and family_name separately
-- those win, unchanged. This only governs the fallback.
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
    coalesce(
      nullif(new.raw_user_meta_data ->> 'given_name', ''),
      -- Everything up to the last space. No space at all: the whole thing.
      nullif(regexp_replace(v_display, '\s+\S+$', ''), '')
    ),
    coalesce(
      nullif(new.raw_user_meta_data ->> 'family_name', ''),
      -- The last word, and only if there was more than one.
      nullif((regexp_match(v_display, '\s(\S+)$'))[1], '')
    ),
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
-- Repair the accounts the old rule mislabelled.
--
-- Narrowly: only where the family name still contains a space AND the two
-- halves reassemble into exactly the display name. That pair of conditions is
-- what makes a row recognisably derived rather than typed — somebody who
-- entered a two-word surname themselves will not match, because their display
-- name is theirs to set and rarely reassembles character for character.
-- -----------------------------------------------------------------------------

update public.profiles
   set given_name  = regexp_replace(display_name, '\s+\S+$', ''),
       family_name = (regexp_match(display_name, '\s(\S+)$'))[1]
 where family_name like '% %'
   and display_name = given_name || ' ' || family_name;

comment on function app.handle_new_user is
  'Creates the profile and guest role for a new account. Where a provider '
  'sends no given/family split, the display name is split at the LAST space: '
  'trailing word is the surname, everything before it is given names.';
