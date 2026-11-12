-- =============================================================================
-- 0091 — Saving a listing wiped its location
--
-- Demonstrated against a real row:
--
--     before:                   POINT(39.5333 -6.2667)
--     after saving lat=0 lng=0: POINT(0 0)
--
-- And the host listing editor sends exactly that. It seeds its form with
-- `lat: property.lat`, and toProperty() returns lat and lng as 0 — a
-- deliberate placeholder, because a property read never carries coordinates
-- (the exact point is released only through get_exact_location). So the
-- editor opens holding 0,0 and submits 0,0 with every save.
--
-- The consequence: a host who opened their listing to fix a typo in the
-- title destroyed the pin guests navigate to. Nothing would have told them.
-- The listing would still show a map, drawn in the Gulf of Guinea.
--
-- No property is currently at 0,0 — this has not fired in production yet.
--
-- TWO GUARDS, because either alone leaves the door open:
--
--   * the client stops sending the placeholder (see listing-editor), which
--     fixes the cause;
--   * this function stops accepting it, which fixes every other caller that
--     might make the same mistake — including the next one.
--
-- 0,0 is a real point in the Gulf of Guinea, roughly 600km south of Accra.
-- No listing is there. Treating it as "no coordinates supplied" costs
-- nothing real and removes a whole class of silent data loss.
-- =============================================================================

create or replace function app.reject_null_island()
returns trigger
language plpgsql
/**
 * PostGIS lives in public here, and update_listing runs with search_path = ''.
 * Without this the trigger inherits that empty path, ::geometry resolves to
 * nothing, and the whole save fails with "type geometry does not exist" — a
 * guard that breaks the thing it was protecting.
 */
set search_path = public
as $$
begin
  if new.location is not null
     and st_x(new.location::geometry) = 0
     and st_y(new.location::geometry) = 0
  then
    /**
     * Keep what was there rather than refusing the whole save.
     *
     * Raising would fail an otherwise good edit — a host fixing their title
     * would be told their location is invalid, which is confusing and not
     * their fault. Silently preserving the existing pin is the behaviour
     * they would have asked for.
     */
    if tg_op = 'UPDATE' and old.location is not null then
      new.location := old.location;
      raise notice 'ignored a 0,0 location on %, kept the existing pin', new.slug;
    else
      new.location := null;
    end if;
  end if;

  -- The jittered public point is derived from the real one and should never
  -- be at 0,0 either.
  if new.approx_location is not null
     and st_x(new.approx_location::geometry) = 0
     and st_y(new.approx_location::geometry) = 0
  then
    new.approx_location := case
      when tg_op = 'UPDATE' then old.approx_location
      else null
    end;
  end if;

  return new;
end;
$$;

drop trigger if exists reject_null_island on public.properties;
create trigger reject_null_island
  before insert or update of location, approx_location on public.properties
  for each row execute function app.reject_null_island();

comment on function app.reject_null_island is
  'Treats 0,0 as "no coordinates given" rather than as a location. The host '
  'listing editor submitted it on every save — it seeded its form from the '
  'placeholder toProperty() returns — so editing a title wiped the pin '
  'guests navigate to.';
