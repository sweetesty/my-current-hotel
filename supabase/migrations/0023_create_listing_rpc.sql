-- =============================================================================
-- 0023 — create_listing_from_draft()
--
-- Host onboarding collected eleven steps of detail and then called a
-- setTimeout. No property was ever created, so the platform had no way to
-- acquire supply at all — the most complete-looking dead end in the product.
--
-- WHY AN RPC rather than a sequence of inserts from the server action:
-- a listing is SIX related rows — property, translation, unit, instances,
-- amenity links, photos. Half a listing is worse than none: a property with
-- no unit cannot be booked, a unit with no instances fails every booking with
-- `dates_unavailable`, and both look fine in the host's dashboard.
--
-- A plpgsql function is one transaction. Either the whole listing exists or
-- nothing does. The same reasoning as settle_booking_payment, and the same
-- reason ADR-004 keeps transactions in the database rather than across a
-- network hop.
-- =============================================================================

create or replace function public.create_listing_from_draft(
  p_draft jsonb
)
returns public.properties
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_host      uuid := auth.uid();
  v_type_id   uuid;
  v_policy_id uuid;
  v_region_id uuid;
  v_property  public.properties;
  v_unit_id   uuid;
  v_slug      text;
  v_title     text;
  v_city      text;
  v_country   char(2);
  v_rooms     integer;
begin
  if v_host is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  -- Hosting is a capability, not an assumption. A guest reaching this would
  -- otherwise create supply they cannot manage.
  if not app.has_role('host') then
    raise exception 'not_a_host' using errcode = '42501';
  end if;

  v_title   := p_draft -> 'description' ->> 'title';
  v_city    := p_draft -> 'location' ->> 'city';
  v_country := upper(p_draft -> 'location' ->> 'countryCode');
  v_rooms   := coalesce((p_draft -> 'capacity' ->> 'roomCount')::integer, 1);

  if v_title is null or v_city is null or v_country is null then
    raise exception 'incomplete_draft' using errcode = 'P0001';
  end if;

  select id into v_type_id from public.property_types
   where key = p_draft -> 'propertyType' ->> 'propertyType';
  if v_type_id is null then
    raise exception 'unknown_property_type' using errcode = 'P0001';
  end if;

  select id into v_policy_id from public.cancellation_policies
   where tier = coalesce(p_draft -> 'availability' ->> 'cancellationTier', 'moderate')::public.cancellation_tier
     and is_system
   limit 1;

  select id into v_region_id from public.regions
   where name = v_city and country_code = v_country
   limit 1;

  /**
   * Slug: title, lowercased and hyphenated, plus a short random suffix.
   *
   * The suffix is not decoration — two hosts listing "Lagos apartment" would
   * otherwise collide on the unique index and the second would fail with a
   * constraint error they cannot act on.
   */
  v_slug := regexp_replace(lower(v_title), '[^a-z0-9]+', '-', 'g');
  v_slug := trim(both '-' from left(v_slug, 60)) || '-' ||
            lower(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  insert into public.properties (
    host_id, property_type_id, slug, status, booking_mode,
    country_code, region_id, address_line1, city, neighbourhood, postal_code,
    currency, cancellation_policy_id,
    location, approx_location,
    registration_number, min_nights, max_nights,
    min_nightly_minor, max_occupancy, instance_count, photo_count,
    submitted_at
  ) values (
    v_host, v_type_id, v_slug,
    -- Never 'published'. Every listing is reviewed by a person first; this is
    -- the schema half of that promise.
    'pending_review'::public.property_status,
    coalesce(p_draft -> 'availability' ->> 'bookingMode', 'request')::public.booking_mode,
    v_country, v_region_id,
    p_draft -> 'location' ->> 'addressLine1',
    v_city,
    p_draft -> 'location' ->> 'neighbourhood',
    p_draft -> 'location' ->> 'postalCode',
    coalesce(p_draft -> 'pricing' ->> 'currency', 'NGN'),
    v_policy_id,
    public.st_setsrid(public.st_makepoint(
      (p_draft -> 'location' ->> 'lng')::double precision,
      (p_draft -> 'location' ->> 'lat')::double precision), 4326)::public.geography,
    -- The public map point, offset from the real one. Generated here so a
    -- listing can never exist with an exact location and no jittered one.
    public.st_setsrid(public.st_makepoint(
      (p_draft -> 'location' ->> 'lng')::double precision + 0.004,
      (p_draft -> 'location' ->> 'lat')::double precision - 0.003), 4326)::public.geography,
    nullif(p_draft -> 'propertyType' ->> 'registrationNumber', ''),
    coalesce((p_draft -> 'availability' ->> 'minNights')::integer, 1),
    coalesce((p_draft -> 'availability' ->> 'maxNights')::integer, 365),
    (p_draft -> 'pricing' ->> 'baseNightly')::bigint,
    coalesce((p_draft -> 'capacity' ->> 'maxAdults')::integer, 2)
      + coalesce((p_draft -> 'capacity' ->> 'maxChildren')::integer, 0),
    v_rooms,
    coalesce((p_draft -> 'photos' ->> 'photoCount')::integer, 0),
    now()
  )
  returning * into v_property;

  insert into public.property_translations (
    property_id, locale, title, summary, description,
    neighbourhood_description, getting_around
  ) values (
    v_property.id, 'en',
    v_title,
    p_draft -> 'description' ->> 'summary',
    p_draft -> 'description' ->> 'description',
    p_draft -> 'description' ->> 'neighbourhood',
    p_draft -> 'description' ->> 'gettingAround'
  );

  insert into public.units (
    property_id, name, unit_type,
    max_adults, max_children, max_occupancy,
    bedrooms, beds, bathrooms, size_sqm,
    base_nightly_minor, weekend_nightly_minor,
    cleaning_fee_minor, extra_guest_fee_minor, extra_guest_after,
    is_active, sort_order
  ) values (
    v_property.id,
    v_title,
    coalesce(p_draft -> 'propertyType' ->> 'category', 'entire_place'),
    coalesce((p_draft -> 'capacity' ->> 'maxAdults')::integer, 2),
    coalesce((p_draft -> 'capacity' ->> 'maxChildren')::integer, 0),
    coalesce((p_draft -> 'capacity' ->> 'maxAdults')::integer, 2)
      + coalesce((p_draft -> 'capacity' ->> 'maxChildren')::integer, 0),
    coalesce((p_draft -> 'capacity' ->> 'bedrooms')::integer, 1),
    coalesce((p_draft -> 'capacity' ->> 'beds')::integer, 1),
    coalesce((p_draft -> 'capacity' ->> 'bathrooms')::numeric, 1),
    (p_draft -> 'capacity' ->> 'sizeSqm')::numeric,
    (p_draft -> 'pricing' ->> 'baseNightly')::bigint,
    (p_draft -> 'pricing' ->> 'weekendNightly')::bigint,
    coalesce((p_draft -> 'pricing' ->> 'cleaningFee')::bigint, 0),
    coalesce((p_draft -> 'pricing' ->> 'extraGuestFee')::bigint, 0),
    (p_draft -> 'pricing' ->> 'extraGuestAfter')::integer,
    true, 0
  )
  returning id into v_unit_id;

  /**
   * The physical rooms.
   *
   * Without these the exclusion constraint has no instance_id to key on and
   * every booking fails with `dates_unavailable` — a listing that looks live
   * and cannot be booked. That exact gap existed in the seed and took a
   * blocking defect to find, so it is created here in the same transaction
   * rather than left to a later step.
   */
  insert into public.unit_instances (unit_id, label)
  select v_unit_id, 'Room ' || g from generate_series(1, v_rooms) as g;

  insert into public.property_amenities (property_id, amenity_id)
  select v_property.id, a.id
  from public.amenities a
  where a.key in (
    select jsonb_array_elements_text(coalesce(p_draft -> 'amenities' -> 'amenities', '[]'::jsonb))
  )
  on conflict do nothing;

  return v_property;
end;
$$;

revoke all on function public.create_listing_from_draft(jsonb) from public, anon;
grant execute on function public.create_listing_from_draft(jsonb) to authenticated;

comment on function public.create_listing_from_draft is
  'Creates a complete listing from an onboarding draft in ONE transaction: '
  'property, translation, unit, physical instances and amenities. Always '
  'pending_review — nothing publishes without a human decision.';
