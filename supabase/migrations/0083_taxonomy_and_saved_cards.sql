-- =============================================================================
-- 0083 — Taxonomy editing, and saved cards that are actually saved
--
-- The last of the dead buttons:
--
--   admin/config/amenities        Add amenity, Edit
--   admin/config/property-types   Add type, Edit
--   account/payments              Remove
--
-- The first four had no writer. The fifth had nothing to remove: that page
-- builds its "saved payment methods" by grouping the guest's bookings BY
-- CURRENCY and labelling each group "Card ending ••••" with no digits. It is
-- not a list of cards, and Remove could not have deleted anything because
-- nothing was stored.
--
-- Paystack returns an authorization_code with every successful charge, and
-- payments has carried it, with the brand and last four, all along. That IS
-- the saved card — it is what a repeat charge would use. So the fix is to
-- surface the real ones and make Remove revoke the authorization, rather than
-- to invent a table.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Amenities and property types
-- -----------------------------------------------------------------------------
create or replace function public.upsert_amenity(
  p_key text,
  p_name text,
  p_group_key text,
  p_icon text default null,
  p_is_filterable boolean default true,
  p_is_highlight boolean default false,
  p_is_active boolean default true
)
returns public.amenities
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.amenities%rowtype;
begin
  if not app.is_admin() then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if btrim(coalesce(p_key, '')) = '' or btrim(coalesce(p_name, '')) = '' then
    raise exception 'an amenity needs a key and a name' using errcode = '22023';
  end if;

  /**
   * The key is immutable once listings reference it.
   *
   * property_amenities joins on the amenity id, but the KEY is what the
   * search filters, the onboarding wizard and the seed data all use by name.
   * Renaming it silently would orphan every one of them, so this inserts or
   * updates BY key and never changes it.
   */
  insert into public.amenities (key, name, group_key, icon, is_filterable, is_highlight, is_active)
  values (
    btrim(p_key), btrim(p_name), p_group_key, p_icon,
    p_is_filterable, p_is_highlight, p_is_active
  )
  on conflict (key) do update set
    name = excluded.name,
    group_key = excluded.group_key,
    icon = coalesce(excluded.icon, public.amenities.icon),
    is_filterable = excluded.is_filterable,
    is_highlight = excluded.is_highlight,
    is_active = excluded.is_active
  returning * into v_row;

  perform app.audit('amenity.saved', 'amenity', v_row.key, v_row.name, null, to_jsonb(v_row));

  return v_row;
end;
$$;

revoke all on function public.upsert_amenity(text, text, text, text, boolean, boolean, boolean) from public, anon;
grant execute on function public.upsert_amenity(text, text, text, text, boolean, boolean, boolean) to authenticated;

create or replace function public.upsert_property_type(
  p_key text,
  p_name text,
  p_category text,
  p_description text default null,
  p_icon text default null,
  p_is_active boolean default true
)
returns public.property_types
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.property_types%rowtype;
begin
  if not app.is_admin() then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if btrim(coalesce(p_key, '')) = '' or btrim(coalesce(p_name, '')) = '' then
    raise exception 'a property type needs a key and a name' using errcode = '22023';
  end if;

  insert into public.property_types (key, name, category, description, icon, is_active)
  values (btrim(p_key), btrim(p_name), p_category, p_description, p_icon, p_is_active)
  on conflict (key) do update set
    name = excluded.name,
    category = excluded.category,
    description = coalesce(excluded.description, public.property_types.description),
    icon = coalesce(excluded.icon, public.property_types.icon),
    is_active = excluded.is_active
  returning * into v_row;

  perform app.audit('property_type.saved', 'property_type', v_row.key, v_row.name, null, to_jsonb(v_row));

  return v_row;
end;
$$;

revoke all on function public.upsert_property_type(text, text, text, text, text, boolean) from public, anon;
grant execute on function public.upsert_property_type(text, text, text, text, text, boolean) to authenticated;

/**
 * DEACTIVATION, NOT DELETION.
 *
 * An amenity or property type that listings already reference cannot be
 * deleted without either breaking those rows or silently rewriting what a
 * host said about their property. is_active hides it from new listings and
 * from the filters while leaving every existing reference intact.
 */
create or replace function public.set_taxonomy_active(
  p_kind text,
  p_key text,
  p_active boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.is_admin() then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if p_kind = 'amenity' then
    update public.amenities set is_active = p_active where key = p_key;
  elsif p_kind = 'property_type' then
    update public.property_types set is_active = p_active where key = p_key;
  else
    raise exception 'unknown taxonomy %', p_kind using errcode = 'check_violation';
  end if;

  perform app.audit(
    p_kind || (case when p_active then '.activated' else '.deactivated' end),
    p_kind, p_key, null, null, jsonb_build_object('is_active', p_active)
  );
end;
$$;

revoke all on function public.set_taxonomy_active(text, text, boolean) from public, anon;
grant execute on function public.set_taxonomy_active(text, text, boolean) to authenticated;

-- -----------------------------------------------------------------------------
-- Saved cards
-- -----------------------------------------------------------------------------
alter table public.payments
  add column if not exists authorization_revoked_at timestamptz;

comment on column public.payments.authorization_revoked_at is
  'Set when a guest removes the saved card. The authorization_code must not '
  'be reused for a repeat charge after this — Paystack has no delete for it, '
  'so refusing to use it is the removal.';

/**
 * The cards a guest can actually be charged on again.
 *
 * Grouped by authorization_code, because that is what identifies a card to
 * the provider — the same physical card used twice yields the same code, and
 * two different cards with the same last four digits do not.
 */
create or replace function public.my_saved_cards()
returns table (
  authorization_code text,
  brand text,
  last4 text,
  bank text,
  last_used_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.authorization_code,
    max(p.card_brand) as brand,
    max(p.card_last4::text) as last4,
    max(p.card_bank) as bank,
    max(p.paid_at) as last_used_at
  from public.payments p
  join public.bookings b on b.id = p.booking_id
  where b.guest_id = (select auth.uid())
    and p.status = 'succeeded'
    and p.authorization_code is not null
    and p.authorization_revoked_at is null
  group by p.authorization_code
  order by max(p.paid_at) desc;
$$;

comment on function public.my_saved_cards is
  'The caller''s reusable card authorizations. The payments page used to '
  'group the guest''s BOOKINGS by currency and call each group a saved card.';

revoke all on function public.my_saved_cards() from public, anon;
grant execute on function public.my_saved_cards() to authenticated;

create or replace function public.forget_saved_card(p_authorization_code text)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_count int;
begin
  v_uid := (select auth.uid());
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  /**
   * Scoped through the booking to the caller.
   *
   * An authorization code is guessable in the way any opaque string is, so
   * the ownership check is a join rather than a trusted parameter: you can
   * only forget a card that was used on one of YOUR bookings.
   */
  update public.payments p
     set authorization_revoked_at = now()
    from public.bookings b
   where b.id = p.booking_id
     and b.guest_id = v_uid
     and p.authorization_code = p_authorization_code
     and p.authorization_revoked_at is null;

  get diagnostics v_count = row_count;

  if v_count = 0 then
    raise exception 'no saved card matching that' using errcode = 'P0002';
  end if;

  return v_count;
end;
$$;

comment on function public.forget_saved_card is
  'Marks a card authorization unusable for future charges. The payment rows '
  'themselves are untouched — they are financial records of charges that '
  'really happened and do not disappear because a card was removed.';

revoke all on function public.forget_saved_card(text) from public, anon;
grant execute on function public.forget_saved_card(text) to authenticated;
