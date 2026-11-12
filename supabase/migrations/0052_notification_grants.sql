-- =============================================================================
-- 0052 — The notification feed had policies but no privileges
--
--     403  42501  permission denied for table notification_outbox
--
-- 0045 gave notification_outbox a read_at column, an UPDATE policy and a
-- mark-read function, and the feed still returned nothing. The table-level
-- GRANT was never there: only `service_role` could touch it, because until
-- now only the dispatcher ever did.
--
-- RLS POLICIES AND TABLE PRIVILEGES ARE TWO SEPARATE GATES. A policy says
-- WHICH ROWS a role may see; the grant says whether that role may address the
-- table at all. A table with a perfect policy and no grant refuses everyone,
-- and the failure looks nothing like a policy problem — Postgres rejects it
-- before any policy is consulted.
--
-- Easy to miss here because the recipient-scoped SELECT policy was written at
-- the same time as the table, back when `authenticated` had no reason to read
-- it, and nothing since had tried.
-- =============================================================================

/**
 * SELECT, scoped by the existing policy to the recipient's own rows.
 *
 * The policy is what keeps one person's notifications away from another's;
 * this just makes the table reachable.
 */
grant select on public.notification_outbox to authenticated;

/**
 * UPDATE on read_at ONLY.
 *
 * Column-level, for the same reason as 0047's profile grants: a recipient
 * marking a notification read must not also be able to rewrite its payload,
 * its event key, or when it was sent. The notification_outbox_own_read_state
 * policy (0045) restricts which rows; this restricts which columns.
 *
 * mark_notifications_read() is SECURITY DEFINER and does not need this — but
 * the UPDATE policy from 0045 is meaningless without a matching grant, and
 * leaving a policy that can never fire is a trap for whoever reads it next.
 */
grant update (read_at) on public.notification_outbox to authenticated;

comment on table public.notification_outbox is
  'Queued and delivered notifications. The dispatcher (service_role) writes; '
  'recipients may read their own rows and set read_at. Both a policy AND a '
  'grant are required — a policy alone leaves the table unreachable.';
