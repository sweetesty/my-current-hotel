-- =============================================================================
-- 0104 — The amenities people here actually ask about
--
-- Read against Booking.com's own list, which is the comparison that prompted
-- this. Theirs is more granular in the kitchen — Kitchen and Kitchenette are
-- separate, and so are Stovetop, Kitchenware and Electric kettle — and that
-- granularity is right: "kitchen" to somebody booking a month is a different
-- promise from a kettle and a microwave on a counter.
--
-- Where ours is already ahead is market fit, and that is worth extending
-- rather than trading away. Their list has no word for a generator, and on
-- this market a generator is often the first thing a guest checks. The same
-- is true of water and of a gated compound, and neither was on our list
-- either.
--
-- ADDED, and why each one earns its place:
--
--   kitchenette      a counter with a kettle and a hob is not a kitchen, and
--                    a long-stay guest booking on "Kitchen" and finding one
--                    has been mis-sold
--   kitchenware      plates and pots, the thing that decides whether you can
--                    actually cook on arrival
--   electric_kettle  the single most-used object in a Nigerian short-let
--   borehole         running water independent of the mains. Asked about
--                    constantly and nowhere on the form
--   water_heater     "hot water" exists under bathroom; this is the tank
--   inverter         quieter and cheaper to run than a generator, and a
--                    materially different promise
--   prepaid_meter    tells a long-stay guest who pays for electricity
--   gated_compound   the security question, asked plainly
--   estate_security  distinct from our 24-hour security, which reads as a
--                    hotel desk rather than estate gatemen
--
-- NOT filterable, all of them, with one exception. A filter facet is only
-- useful once enough listings carry it; adding ten new facets to a catalogue
-- this size produces ten filters that return nothing. They describe a
-- listing now and can be promoted later, which is what set_taxonomy_active
-- and upsert_amenity exist for.
--
-- The group label "Outdoor" becomes "Outdoors & views": Sea view already
-- sits in that group and a view is not something you walk onto.
-- =============================================================================

insert into public.amenities (key, group_key, name, icon, is_filterable, is_highlight, sort_order)
values
  ('kitchenette',     'kitchen',  'Kitchenette',              'CookingPot',  false, false, 40),
  ('kitchenware',     'kitchen',  'Pots, pans & crockery',    'Utensils',    false, false, 41),
  ('electric_kettle', 'kitchen',  'Electric kettle',          'CupSoda',     false, false, 42),
  ('borehole',        'services', 'Borehole / running water', 'Droplets',    true,  false, 43),
  ('water_heater',    'bathroom', 'Water heater',             'Flame',       false, false, 44),
  ('inverter',        'popular',  'Inverter / solar backup',  'BatteryCharging', true, false, 45),
  ('prepaid_meter',   'services', 'Prepaid electricity meter','Gauge',       false, false, 46),
  ('gated_compound',  'safety',   'Gated compound',           'DoorClosed',  false, false, 47),
  ('estate_security', 'safety',   'Estate security / gatemen','ShieldCheck', false, false, 48)
on conflict (key) do update
   set group_key     = excluded.group_key,
       name          = excluded.name,
       icon          = excluded.icon,
       is_filterable = excluded.is_filterable,
       sort_order    = excluded.sort_order;

comment on table public.amenities is
  'The curated amenity taxonomy. Search filters on it, which is why hosts '
  'cannot write into it — anything they need that is missing goes to '
  'property_custom_amenities, and repeated entries there are the evidence '
  'for promoting one in here.';
