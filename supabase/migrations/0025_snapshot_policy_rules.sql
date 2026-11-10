-- =============================================================================
-- 0025 — Snapshot the policy RULES, not just the tier
--
-- create_booking_hold stored `{"tier": "moderate"}` in
-- cancellation_policy_snapshot. That is a POINTER to a policy, not a copy of
-- one — so cancel_booking had to look the rules up live, and a host editing
-- their cancellation terms would retroactively change what every existing
-- guest had already agreed to.
--
-- A snapshot exists precisely to stop that. Storing the tier alone made the
-- column's name a promise the data did not keep.
--
-- Found while writing cancel_booking (0024), which needed the rules and
-- discovered they were not there.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- New bookings capture the full policy.
--
-- Only the snapshot expression changes; the rest of create_booking_hold is
-- exactly as 0021 left it.
-- -----------------------------------------------------------------------------
create or replace function app.policy_snapshot(p_policy_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'tier', cp.tier,
    'name', cp.name,
    'summary', cp.summary,
    'rules', cp.rules,
    -- When the copy was taken, so a dispute can show which terms applied.
    'snapshot_at', now()
  )
  from public.cancellation_policies cp
  where cp.id = p_policy_id;
$$;

comment on function app.policy_snapshot is
  'A COPY of a cancellation policy, for storing on a booking. The booking '
  'must carry the terms the guest agreed to, not a reference to terms the '
  'host can later edit.';

-- -----------------------------------------------------------------------------
-- Backfill existing bookings.
--
-- These rows reference a tier and nothing else. Copying the CURRENT policy in
-- is the best available reconstruction: the system policies have not been
-- edited since they were seeded, so for this data it is accurate — and it is
-- strictly better than leaving rows whose terms can still shift underneath
-- them.
-- -----------------------------------------------------------------------------
update public.bookings b
set cancellation_policy_snapshot = jsonb_build_object(
      'tier', cp.tier,
      'name', cp.name,
      'summary', cp.summary,
      'rules', cp.rules,
      'snapshot_at', b.created_at,
      'backfilled', true
    )
from public.cancellation_policies cp
where cp.tier = (b.cancellation_policy_snapshot ->> 'tier')::public.cancellation_tier
  and cp.is_system
  and b.cancellation_policy_snapshot -> 'rules' is null;
