-- =============================================================================
-- 0016 — Actually hide the geography columns
--
-- 0015 tried to do this with column-level REVOKEs. They had no effect, and the
-- verification script caught it: an anonymous request for
-- ?select=location,approx_location still returned HTTP 200.
--
-- The reason is a Postgres rule that is easy to get wrong. A TABLE-level
-- SELECT grant covers every column, including ones individually revoked —
-- column-level revokes only bite when there is no table-level grant to fall
-- back on. The 0007 lockdown re-granted SELECT on the whole table, so the
-- revokes in 0015 were silently pointless.
--
-- The fix is to drop the table-level grant and enumerate the columns that ARE
-- readable. That inverts the default: a column added later is unreadable until
-- someone deliberately grants it, rather than exposed until someone remembers
-- to revoke it. For a table holding every host's home address, that is the
-- right way round.
--
-- `location` is the exact address. `approx_location` is jittered, but it is
-- still a precise coordinate pair — released only through
-- get_approx_location(), which checks the listing is published first.
-- =============================================================================

revoke select on public.properties from anon, authenticated;

-- Everything EXCEPT location and approx_location.
grant select (
  id, host_id, property_type_id, slug, status, booking_mode,
  country_code, region_id, address_line1, address_line2, city, state,
  postal_code, timezone, registration_number, currency,
  cancellation_policy_id, commission_rate_bps,
  check_in_from, check_in_until, check_out_by,
  min_nights, max_nights, advance_notice_hours, booking_window_days,
  instant_book_requires_verified_id, default_locale, house_rules,
  submitted_at, reviewed_at, reviewed_by, published_at, unpublished_at,
  moderation_notes, rating_avg, rating_count, min_nightly_minor,
  max_occupancy, instance_count, photo_count, popularity_score,
  deleted_at, created_at, updated_at
) on public.properties to anon, authenticated;

comment on column public.properties.location is
  'EXACT coordinates. Not selectable by anon or authenticated — released only '
  'through get_exact_location(), which requires a confirmed booking.';

comment on column public.properties.approx_location is
  'Jittered coordinates for the public map. Not selectable directly; released '
  'through get_approx_location(), which requires the listing to be published.';
