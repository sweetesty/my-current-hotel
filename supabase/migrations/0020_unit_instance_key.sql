-- =============================================================================
-- 0020 — Natural key on unit_instances
--
-- Same omission 0013 corrected elsewhere: the table had a primary key on a
-- surrogate uuid and nothing else, so nothing stopped two rooms labelled
-- "Room 1" on the same unit.
--
-- For this table the consequence is worse than a duplicate row. Instances ARE
-- the inventory: create_booking_hold() allocates one per booking, and the
-- exclusion constraint keys on instance_id. A duplicated instance is a room
-- that does not exist being sold — an overbooking the platform creates itself,
-- which no amount of correct locking can prevent.
--
-- Found while fixing a blocking defect: the seed created units but no
-- instances at all, so every booking failed with `dates_unavailable` while the
-- catalogue looked perfectly bookable. Adding the key is what lets the seed
-- upsert them safely.
-- =============================================================================

create unique index if not exists unit_instances_unit_label_idx
  on unit_instances (unit_id, label);

comment on index unit_instances_unit_label_idx is
  'Natural key. A duplicate instance is a room that does not exist being '
  'offered for sale — the one overbooking the exclusion constraint cannot stop.';
