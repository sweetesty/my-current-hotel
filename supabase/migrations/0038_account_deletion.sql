-- =============================================================================
-- 0038 — An account must be deletable
--
-- Found by verify-signup-journey.mjs: deleting a test account returned HTTP
-- 500 and left the profile behind.
--
--     23503  violates foreign key constraint "audit_log_actor_id_fkey"
--
-- audit_log.actor_id references profiles with ON DELETE NO ACTION and is
-- NOT NULL. Becoming a host writes an audit entry, so the first thing a new
-- host ever does makes their account permanently undeletable. Sixteen other
-- "who did this" columns have the same shape.
--
-- THE CONFLICT IS REAL, not an oversight to be waved away:
--
--   An audit log must not lose entries — that is the entire point of one, and
--   for a platform moving other people's money it is also what a dispute or a
--   regulator is read against.
--
--   A person must be able to delete their account. Under the NDPA and the
--   GDPR this is a right, not a feature, and "our audit log prevents it" is
--   not a defence.
--
-- ON DELETE SET NULL resolves it: the entry survives saying WHAT happened and
-- when, and stops naming a person who has asked to be forgotten. The record
-- keeps its integrity as a record of events; it loses only the identity, which
-- is precisely the part that must go.
--
-- WHAT IS DELIBERATELY NOT CHANGED
--
-- Columns naming the SUBJECT of a row rather than its actor — properties
-- .host_id, payouts.host_id, bookings.guest_id, reviews.author_id,
-- messages.sender_id — keep NO ACTION. Nulling those destroys the meaning of
-- the row: a payout to nobody, a review by nobody. An account with live
-- bookings or unpaid payouts SHOULD refuse to delete, and loudly. That is a
-- different problem with a different answer (settle first, then delete), and
-- quietly nulling our way around it would be worse than the bug.
-- =============================================================================

do $$
declare
  r record;
begin
  /**
   * Every "who did this" column, rewritten to SET NULL.
   *
   * Driven off the catalogue rather than listed by hand: a hand-written list
   * is wrong the moment someone adds a table, and this has to hold for every
   * one of them or deletion breaks again on whichever was missed.
   */
  for r in
    select c.conname, c.conrelid::regclass::text as tbl, a.attname as col
    from pg_constraint c
    join unnest(c.conkey) with ordinality k(attnum, ord) on true
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
    where c.contype = 'f'
      and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)
      and c.confdeltype = 'a'
      and a.attname in (
        'actor_id','reviewed_by','created_by','granted_by','initiated_by',
        'assigned_admin','invited_by','reporter_id','assigned_to',
        'cancelled_by','decided_by','requested_by','opened_by'
      )
  loop
    -- NOT NULL has to go first: the column cannot hold the null the FK is
    -- about to want.
    execute format('alter table %s alter column %I drop not null', r.tbl, r.col);
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
    execute format(
      'alter table %s add constraint %I foreign key (%I) references public.profiles(id) on delete set null',
      r.tbl, r.conname, r.col
    );
    raise notice 'set null on delete: %.%', r.tbl, r.col;
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- An audit entry with no actor still has to read sensibly.
-- -----------------------------------------------------------------------------
comment on column public.audit_log.actor_id is
  'Who performed the action, or NULL if that account has since been deleted. '
  'The entry is retained either way: an audit log that loses rows when a user '
  'leaves cannot be relied on for a dispute.';
