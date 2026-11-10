-- =============================================================================
-- 0029 — update_listing()
--
-- A host could create a listing (0023) but not change one. The editor called a
-- setTimeout and said "Listing saved", so a wrong price or a wrong address was
-- permanent — and the host had every reason to believe they had fixed it.
--
-- There are no INSERT/UPDATE/DELETE policies on property_translations,
-- property_amenities or units at all, so even a correct client could not have
-- written those rows. They are edited together with the property itself: a
-- save that applied the new price but not the new description would leave the
-- listing describing one thing and charging for another.
--
-- WHAT THIS DELIBERATELY CANNOT DO
--
--   status   — the state machine in app.enforce_property_transition owns it.
--              A host cannot approve or publish their own listing, and this
--              function must not become a side door into doing so.
--   host_id  — ownership is not an editable field.
--
-- Both are simply never read from the payload. There is nothing to bypass.
-- =============================================================================

create or replace function public.update_listing(
  p_property_id uuid,
  p_patch jsonb
)
returns public.properties
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prop public.properties;
  v_lat  double precision;
  v_lng  double precision;
  v_moved boolean := false;
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  -- The one authorisation check. SECURITY DEFINER bypasses RLS, so this
  -- function is the only thing standing between a caller and someone else's
  -- listing.
  if not app.can_manage_property(p_property_id, 'manage_listings') then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  select * into v_prop from public.properties where id = p_property_id;
  if not found then
    raise exception 'property_not_found' using errcode = 'P0002';
  end if;

  /**
   * A listing under review is frozen.
   *
   * Editing it while a moderator is reading it means they approve content
   * that is no longer what is on the page — which is how unreviewed material
   * reaches a published listing without anyone deciding it should.
   */
  if v_prop.status = 'pending_review' then
    raise exception 'listing_is_under_review' using errcode = '42501';
  end if;

  if v_prop.status = 'archived' then
    raise exception 'listing_is_archived' using errcode = '42501';
  end if;

  v_lat := nullif(p_patch -> 'location' ->> 'lat', '')::double precision;
  v_lng := nullif(p_patch -> 'location' ->> 'lng', '')::double precision;
  v_moved := v_lat is not null and v_lng is not null;

  /* ------------------------------------------------------ the property row */

  update public.properties p set
    -- property_type_id is a FK into public.property_types, not an enum. The
    -- editor sends the key ("apartment"), so it is resolved here; an
    -- unrecognised key leaves the existing type rather than nulling the
    -- column, which would make the listing untypeable.
    property_type_id = coalesce(
      (select pt.id from public.property_types pt
        where pt.key = (p_patch ->> 'propertyType') and pt.is_active),
      p.property_type_id
    ),
    address_line1 = coalesce(p_patch -> 'location' ->> 'addressLine1', p.address_line1),
    city          = coalesce(p_patch -> 'location' ->> 'city', p.city),
    postal_code   = coalesce(p_patch -> 'location' ->> 'postalCode', p.postal_code),

    location = case when v_moved
      then public.st_setsrid(public.st_makepoint(v_lng, v_lat), 4326)::public.geography
      else p.location end,

    /**
     * Regenerate the privacy jitter whenever the pin moves.
     *
     * Carrying the old approximate point forward would put the public map
     * marker somewhere the property no longer is — and worse, the offset
     * between a stale approximate point and a new exact one is information
     * about the exact one. The jitter is only a privacy control while it is
     * derived from the current location.
     */
    approx_location = case when v_moved
      then public.st_setsrid(
             public.st_makepoint(
               v_lng + (random() - 0.5) * 0.0075,
               v_lat + (random() - 0.5) * 0.0075
             ), 4326)::public.geography
      else p.approx_location end,

    booking_mode = coalesce((p_patch ->> 'bookingMode')::public.booking_mode, p.booking_mode),
    min_nights   = coalesce((p_patch ->> 'minNights')::int, p.min_nights),
    max_nights   = coalesce((p_patch ->> 'maxNights')::int, p.max_nights),
    check_in_from  = coalesce((p_patch ->> 'checkInFrom')::time, p.check_in_from),
    check_out_by   = coalesce((p_patch ->> 'checkOutBy')::time, p.check_out_by),
    house_rules  = coalesce(p_patch -> 'houseRules', p.house_rules),

    cancellation_policy_id = coalesce(
      (select cp.id from public.cancellation_policies cp
        where cp.tier = (p_patch ->> 'cancellationTier')::public.cancellation_tier
          and cp.is_system limit 1),
      p.cancellation_policy_id
    ),
    updated_at = now()
  where p.id = p_property_id
  returning * into v_prop;

  /* ------------------------------------------------------- the translation */

  if p_patch ? 'content' then
    update public.property_translations t set
      title        = coalesce(p_patch -> 'content' ->> 'title', t.title),
      summary      = coalesce(p_patch -> 'content' ->> 'summary', t.summary),
      description  = coalesce(p_patch -> 'content' ->> 'description', t.description),
      neighbourhood_description =
        coalesce(p_patch -> 'content' ->> 'neighbourhood', t.neighbourhood_description),
      getting_around = coalesce(p_patch -> 'content' ->> 'gettingAround', t.getting_around)
    where t.property_id = p_property_id and t.locale = 'en';
  end if;

  /* ---------------------------------------------------------- the amenities */

  /**
   * Replaced wholesale, not merged.
   *
   * The editor sends the complete set it is showing, so a merge would make
   * unticking an amenity impossible — the host would untick "parking", save,
   * and find it still listed. Delete-then-insert inside this transaction is
   * atomic: no reader ever sees the gap.
   */
  if p_patch ? 'amenities' then
    delete from public.property_amenities where property_id = p_property_id;

    insert into public.property_amenities (property_id, amenity_id)
    select p_property_id, a.id
    from public.amenities a
    where a.key in (select jsonb_array_elements_text(p_patch -> 'amenities'))
    on conflict do nothing;
  end if;

  /* ------------------------------------------------------------ the pricing */

  /**
   * NOT HANDLED HERE: weekly and monthly discounts.
   *
   * There is nowhere to put them. They are not columns on units — length-of-
   * stay pricing is modelled as public.rate_plans rows (min_nights plus an
   * adjustment) — and no pricing function reads that table, which is empty.
   *
   * The onboarding wizard and the editor both collect these percentages and
   * neither has ever stored them. Writing them to rate_plans now would be the
   * same defect in a new place: the host would see a saved discount that no
   * quote applies. They are deliberately ignored until the quote engine reads
   * rate plans, and the editor should stop offering them until then.
   */
  if p_patch ? 'pricing' then
    update public.units u set
      base_nightly_minor = coalesce((p_patch -> 'pricing' ->> 'baseNightly')::bigint, u.base_nightly_minor),
      cleaning_fee_minor = coalesce((p_patch -> 'pricing' ->> 'cleaningFee')::bigint, u.cleaning_fee_minor)
    where u.property_id = p_property_id;
  end if;

  return v_prop;
end;
$$;

revoke all on function public.update_listing(uuid, jsonb) from public, anon;
grant execute on function public.update_listing(uuid, jsonb) to authenticated;

comment on function public.update_listing is
  'Applies an editor save across properties, translations, amenities and unit '
  'pricing in one transaction. Never touches status or host_id — the status '
  'machine and ownership are not editable through this path. Refuses while a '
  'listing is under review.';
