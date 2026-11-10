-- =============================================================================
-- 0013 — Natural-key uniqueness on reference and child tables
--
-- These tables had a primary key on a surrogate uuid and nothing else, so
-- nothing stopped a second row with the same meaning: two "flexible"
-- cancellation policies, two "Garden double" units on one property.
--
-- Surfaced by writing the seed — every upsert needs a natural key to conflict
-- on, and their absence meant re-running the seed would duplicate rather than
-- update. That is a real defect, not a seeding inconvenience: an import, a
-- retried request or a double-submitted form would do the same thing in
-- production.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- One system policy per tier.
--
-- Partial, on is_system: a host may define a custom policy on the same tier,
-- and that must not collide with the platform's own.
-- -----------------------------------------------------------------------------
create unique index if not exists cancellation_policies_system_tier_idx
  on cancellation_policies (tier)
  where is_system;

-- -----------------------------------------------------------------------------
-- Unit names are unique within their property.
--
-- Two room types called "Garden double" on the same listing are
-- indistinguishable to a guest choosing between them, and ambiguous to the
-- allocator at booking time. Across different properties the name repeating is
-- expected and fine.
-- -----------------------------------------------------------------------------
create unique index if not exists units_property_name_idx
  on units (property_id, name);

-- -----------------------------------------------------------------------------
-- Photos are unique by storage path within a property, so re-importing a
-- listing updates its photos instead of stacking duplicates.
-- -----------------------------------------------------------------------------
create unique index if not exists property_photos_path_idx
  on property_photos (property_id, storage_path);

comment on index units_property_name_idx is
  'Natural key for upserts. Two units with the same name on one property are '
  'ambiguous to both the guest and the instance allocator.';
