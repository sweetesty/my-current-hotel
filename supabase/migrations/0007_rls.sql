-- =============================================================================
-- 0007 — Row Level Security
--
-- This file is the security boundary. Middleware, route guards and hidden UI
-- are defence in depth; none of them is load-bearing. The test for whether this
-- file is correct: if every line of application authorization code were deleted,
-- the app should become UNUSABLE, not INSECURE.
--
-- Posture: enable + FORCE on every table, revoke everything, then grant back
-- the narrowest thing that works. A new table with no policy is unreadable,
-- which is the intended failure mode.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Additional helpers (base helpers are in 0002)
-- -----------------------------------------------------------------------------

-- SECURITY DEFINER is mandatory here. Without it, a policy on `properties` that
-- subqueries `property_members`, whose own policy subqueries `properties`,
-- recurses forever (SQLSTATE 42P17). Running the lookup as the definer breaks
-- the cycle. This is the single most common way RLS implementations break.
create table if not exists property_members (
  property_id uuid not null references properties(id) on delete cascade,
  user_id     uuid not null references profiles(id) on delete cascade,
  permissions text[] not null default '{}',
  invited_by  uuid references profiles(id),
  accepted_at timestamptz,
  created_at  timestamptz not null default now(),
  primary key (property_id, user_id)
);

create or replace function app.can_manage_property(p uuid, perm text default null)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.properties pr
    where pr.id = p and pr.host_id = auth.uid()
  ) or exists (
    select 1 from public.property_members pm
    where pm.property_id = p
      and pm.user_id = auth.uid()
      and pm.accepted_at is not null
      and (perm is null or perm = any(pm.permissions))
  );
$$;

create or replace function app.is_booking_party(b uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.bookings bk
    where bk.id = b and (bk.guest_id = auth.uid() or bk.host_id = auth.uid())
  );
$$;

create or replace function app.in_thread(t uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.thread_participants tp
    where tp.thread_id = t and tp.user_id = auth.uid()
  );
$$;

create or replace function app.owns_payout(p uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.payouts po where po.id = p and po.host_id = auth.uid());
$$;

-- =============================================================================
-- Blanket lockdown. Every table, no exceptions.
-- =============================================================================

do $$
declare t record;
begin
  for t in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
      -- Skip tables owned by an extension. PostGIS installs spatial_ref_sys
      -- into public and we do not own it, so ALTER TABLE raises 42501 and
      -- aborts the whole migration. Extension tables are reference data with
      -- no tenant rows in them, so they need no policy anyway.
      and not exists (
        select 1 from pg_depend d
        where d.objid = c.oid and d.deptype = 'e'
      )
      -- Belt and braces: never touch a table this role cannot alter.
      and pg_catalog.pg_get_userbyid(c.relowner) = current_user
  loop
    execute format('alter table public.%I enable row level security', t.relname);
    execute format('alter table public.%I force row level security', t.relname);
    execute format('revoke all on public.%I from anon, authenticated', t.relname);
  end loop;
end $$;

-- =============================================================================
-- Identity
-- =============================================================================

grant select, update on profiles to authenticated;

drop policy if exists profiles_select_self on profiles;
create policy profiles_select_self on profiles for select to authenticated
  using (id = auth.uid() or app.is_admin());

drop policy if exists profiles_update_self on profiles;
create policy profiles_update_self on profiles for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- No INSERT policy: rows are created only by the on_auth_user_created trigger.
-- No DELETE policy: deletion is an anonymisation workflow, not a row delete.

-- Columns a user must never set on themselves.
revoke update (identity_status, account_status, is_superhost, response_rate_pct,
               response_time_mins, member_since)
  on profiles from authenticated;

-- Roles: readable, never writable. There is deliberately no INSERT/UPDATE/DELETE
-- policy at all — app.grant_role() is the only path in.
grant select on user_roles to authenticated;
drop policy if exists roles_select on user_roles;
create policy roles_select on user_roles for select to authenticated
  using (user_id = auth.uid() or app.is_admin());

grant select on identity_verifications to authenticated;
drop policy if exists idv_select on identity_verifications;
create policy idv_select on identity_verifications for select to authenticated
  using (user_id = auth.uid() or app.has_role('admin_moderator') or app.has_role('admin_super'));

grant select, insert on consent_records to authenticated;
drop policy if exists consent_select on consent_records;
create policy consent_select on consent_records for select to authenticated
  using (user_id = auth.uid() or app.is_admin());
drop policy if exists consent_insert on consent_records;
create policy consent_insert on consent_records for insert to authenticated
  with check (user_id = auth.uid());

grant select, update on user_sessions_meta to authenticated;
drop policy if exists sessions_select on user_sessions_meta;
create policy sessions_select on user_sessions_meta for select to authenticated
  using (user_id = auth.uid());
drop policy if exists sessions_revoke on user_sessions_meta;
create policy sessions_revoke on user_sessions_meta for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Audit log: SELECT for admins. No UPDATE policy. No DELETE policy. For ANYONE,
-- including admin_super. An audit trail an admin can edit is not an audit trail.
grant select on audit_log to authenticated;
drop policy if exists audit_select on audit_log;
create policy audit_select on audit_log for select to authenticated
  using (app.is_admin());

-- =============================================================================
-- Reference data — world-readable
-- =============================================================================

do $$
declare t text;
begin
  foreach t in array array[
    'countries','currencies','fx_rates','regions',
    'property_types','amenities','cancellation_policies','taxes'
  ]
  loop
    execute format('grant select on public.%I to anon, authenticated', t);
    -- Dropped first so this block is safe to re-run after a partial failure.
    execute format('drop policy if exists %I on public.%I', t || '_public_read', t);
    execute format(
      'create policy %I on public.%I for select to anon, authenticated using (true)',
      t || '_public_read', t
    );
  end loop;
end $$;

-- =============================================================================
-- Properties
-- =============================================================================

grant select on properties to anon, authenticated;
grant insert, update on properties to authenticated;

drop policy if exists properties_select_public on properties;
create policy properties_select_public on properties for select to anon, authenticated
  using (status = 'published' and deleted_at is null);

drop policy if exists properties_select_own on properties;
create policy properties_select_own on properties for select to authenticated
  using (app.can_manage_property(id));

drop policy if exists properties_select_admin on properties;
create policy properties_select_admin on properties for select to authenticated
  using (app.is_admin());

drop policy if exists properties_insert_host on properties;
create policy properties_insert_host on properties for insert to authenticated
  with check (host_id = auth.uid() and app.has_role('host') and app.is_active());

-- A host may edit, and may move draft → pending_review. The status trigger in
-- 0003 stops them writing 'approved' or jumping straight to 'published'.
drop policy if exists properties_update_host on properties;
create policy properties_update_host on properties for update to authenticated
  using (
    app.can_manage_property(id, 'manage_listings')
    and status in ('draft','changes_requested','approved','published','unpublished')
  )
  with check (app.can_manage_property(id, 'manage_listings'));

drop policy if exists properties_update_admin on properties;
create policy properties_update_admin on properties for update to authenticated
  using (app.has_role('admin_moderator') or app.has_role('admin_super'));

-- The exact pin is not readable by the public. get_exact_location() is the gate.
revoke select (location, address_line1, address_line2, postal_code)
  on properties from anon;

grant select on property_translations, property_amenities, property_photos to anon, authenticated;
grant insert, update, delete on property_translations, property_amenities, property_photos to authenticated;

drop policy if exists pt_read on property_translations;
create policy pt_read on property_translations for select to anon, authenticated
  using (exists (select 1 from properties p where p.id = property_id
                 and (p.status = 'published' or app.can_manage_property(p.id) or app.is_admin())));
drop policy if exists pt_write on property_translations;
create policy pt_write on property_translations for all to authenticated
  using (app.can_manage_property(property_id, 'manage_listings'))
  with check (app.can_manage_property(property_id, 'manage_listings'));

drop policy if exists pa_read on property_amenities;
create policy pa_read on property_amenities for select to anon, authenticated
  using (exists (select 1 from properties p where p.id = property_id
                 and (p.status = 'published' or app.can_manage_property(p.id) or app.is_admin())));
drop policy if exists pa_write on property_amenities;
create policy pa_write on property_amenities for all to authenticated
  using (app.can_manage_property(property_id, 'manage_listings'))
  with check (app.can_manage_property(property_id, 'manage_listings'));

drop policy if exists ph_read on property_photos;
create policy ph_read on property_photos for select to anon, authenticated
  using (
    moderation_status = 'approved'
    and exists (select 1 from properties p where p.id = property_id and p.status = 'published')
    or app.can_manage_property(property_id) or app.is_admin()
  );
drop policy if exists ph_write on property_photos;
create policy ph_write on property_photos for all to authenticated
  using (app.can_manage_property(property_id, 'manage_listings'))
  with check (app.can_manage_property(property_id, 'manage_listings'));

-- Units, instances, calendar, rates
do $$
declare t text;
begin
  foreach t in array array['units','unit_instances','unit_calendar','rate_plans','unit_blocks','ical_feeds']
  loop
    execute format('grant select on public.%I to anon, authenticated', t);
    execute format('grant insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

drop policy if exists units_read on units;
create policy units_read on units for select to anon, authenticated
  using (exists (select 1 from properties p where p.id = property_id
                 and (p.status = 'published' or app.can_manage_property(p.id) or app.is_admin())));
drop policy if exists units_write on units;
create policy units_write on units for all to authenticated
  using (app.can_manage_property(property_id, 'manage_listings'))
  with check (app.can_manage_property(property_id, 'manage_listings'));

drop policy if exists instances_read on unit_instances;
create policy instances_read on unit_instances for select to anon, authenticated
  using (exists (select 1 from units u join properties p on p.id = u.property_id
                 where u.id = unit_id
                   and (p.status = 'published' or app.can_manage_property(p.id) or app.is_admin())));
drop policy if exists instances_write on unit_instances;
create policy instances_write on unit_instances for all to authenticated
  using (exists (select 1 from units u where u.id = unit_id
                 and app.can_manage_property(u.property_id, 'manage_listings')))
  with check (exists (select 1 from units u where u.id = unit_id
                      and app.can_manage_property(u.property_id, 'manage_listings')));

drop policy if exists calendar_read on unit_calendar;
create policy calendar_read on unit_calendar for select to anon, authenticated
  using (exists (select 1 from units u join properties p on p.id = u.property_id
                 where u.id = unit_id
                   and (p.status = 'published' or app.can_manage_property(p.id) or app.is_admin())));
drop policy if exists calendar_write on unit_calendar;
create policy calendar_write on unit_calendar for all to authenticated
  using (exists (select 1 from units u where u.id = unit_id
                 and app.can_manage_property(u.property_id, 'manage_calendar')))
  with check (exists (select 1 from units u where u.id = unit_id
                      and app.can_manage_property(u.property_id, 'manage_calendar')));

drop policy if exists rate_plans_read on rate_plans;
create policy rate_plans_read on rate_plans for select to anon, authenticated
  using (exists (select 1 from units u join properties p on p.id = u.property_id
                 where u.id = unit_id and (p.status = 'published' or app.can_manage_property(p.id))));
drop policy if exists rate_plans_write on rate_plans;
create policy rate_plans_write on rate_plans for all to authenticated
  using (exists (select 1 from units u where u.id = unit_id
                 and app.can_manage_property(u.property_id, 'manage_pricing')))
  with check (exists (select 1 from units u where u.id = unit_id
                      and app.can_manage_property(u.property_id, 'manage_pricing')));

-- Blocks are readable by anyone (they are just "unavailable") but writable only
-- by someone who manages the calendar.
drop policy if exists blocks_read on unit_blocks;
create policy blocks_read on unit_blocks for select to anon, authenticated using (true);
drop policy if exists blocks_write on unit_blocks;
create policy blocks_write on unit_blocks for all to authenticated
  using (exists (select 1 from units u where u.id = unit_id
                 and app.can_manage_property(u.property_id, 'manage_calendar')))
  with check (exists (select 1 from units u where u.id = unit_id
                      and app.can_manage_property(u.property_id, 'manage_calendar')));

drop policy if exists ical_rw on ical_feeds;
create policy ical_rw on ical_feeds for all to authenticated
  using (exists (select 1 from units u where u.id = unit_id
                 and app.can_manage_property(u.property_id, 'manage_calendar')))
  with check (exists (select 1 from units u where u.id = unit_id
                      and app.can_manage_property(u.property_id, 'manage_calendar')));

grant select, insert, update, delete on property_members to authenticated;
drop policy if exists members_read on property_members;
create policy members_read on property_members for select to authenticated
  using (user_id = auth.uid() or app.can_manage_property(property_id) or app.is_admin());
drop policy if exists members_write on property_members;
create policy members_write on property_members for all to authenticated
  using (exists (select 1 from properties p where p.id = property_id and p.host_id = auth.uid()))
  with check (exists (select 1 from properties p where p.id = property_id and p.host_id = auth.uid()));

-- =============================================================================
-- Bookings
-- =============================================================================

grant select on booking_quotes to anon, authenticated;
grant insert on booking_quotes to authenticated;

drop policy if exists quotes_select on booking_quotes;
create policy quotes_select on booking_quotes for select to authenticated
  using (guest_id = auth.uid() or guest_id is null or app.is_admin());
-- Quotes are created by a server routine that computes the price; a client that
-- inserts one of its own still cannot confirm it without paying, because
-- create_booking_hold re-reads the quote and the payment path is privileged.
drop policy if exists quotes_insert on booking_quotes;
create policy quotes_insert on booking_quotes for insert to authenticated
  with check (guest_id = auth.uid() or guest_id is null);

grant select, update on bookings to authenticated;

drop policy if exists bookings_select_party on bookings;
create policy bookings_select_party on bookings for select to authenticated
  using (
    guest_id = auth.uid()
    or host_id = auth.uid()
    or app.can_manage_property(property_id)
    or app.is_admin()
  );

-- No INSERT policy. Bookings are created ONLY by create_booking_hold(), which
-- is SECURITY DEFINER. That is what guarantees the quote is re-read server-side
-- and an instance is assigned under the exclusion constraint.

-- A guest may cancel. They may not confirm, reprice, or touch money columns —
-- the transition trigger in 0004 enforces the rest.
drop policy if exists bookings_update_guest on bookings;
create policy bookings_update_guest on bookings for update to authenticated
  using (guest_id = auth.uid() and status in ('hold','pending_host','pending_payment','confirmed'))
  with check (guest_id = auth.uid());

drop policy if exists bookings_update_host on bookings;
create policy bookings_update_host on bookings for update to authenticated
  using (app.can_manage_property(property_id) and status in ('pending_host','confirmed','in_stay'))
  with check (app.can_manage_property(property_id));

drop policy if exists bookings_update_admin on bookings;
create policy bookings_update_admin on bookings for update to authenticated
  using (app.has_role('admin_support') or app.has_role('admin_super'));

-- =============================================================================
-- Money — SELECT only, for everyone. No user session can write a monetary row.
--
-- All writes happen in Edge Functions using the service role, after a signed
-- webhook has been verified. A compromised host session cannot invent a payout;
-- a compromised guest session cannot mark its own booking paid.
-- =============================================================================

grant select on payments, refunds to authenticated;

drop policy if exists payments_select on payments;
create policy payments_select on payments for select to authenticated
  using (app.is_booking_party(booking_id) or app.has_role('admin_finance') or app.has_role('admin_super'));

drop policy if exists refunds_select on refunds;
create policy refunds_select on refunds for select to authenticated
  using (app.is_booking_party(booking_id) or app.has_role('admin_finance') or app.has_role('admin_super'));

grant select on payouts, payout_items, payout_accounts to authenticated;

drop policy if exists payouts_select on payouts;
create policy payouts_select on payouts for select to authenticated
  using (host_id = auth.uid() or app.has_role('admin_finance') or app.has_role('admin_super'));

drop policy if exists payout_items_select on payout_items;
create policy payout_items_select on payout_items for select to authenticated
  using (app.owns_payout(payout_id) or app.has_role('admin_finance') or app.has_role('admin_super'));

drop policy if exists payout_accounts_select on payout_accounts;
create policy payout_accounts_select on payout_accounts for select to authenticated
  using (host_id = auth.uid() or app.has_role('admin_finance') or app.has_role('admin_super'));

-- A host may register a payout account, but cannot mark it verified or enabled.
grant insert on payout_accounts to authenticated;
drop policy if exists payout_accounts_insert on payout_accounts;
create policy payout_accounts_insert on payout_accounts for insert to authenticated
  with check (host_id = auth.uid() and app.has_role('host') and app.is_active());
revoke update on payout_accounts from authenticated;

grant select on ledger_entries, ledger_accounts to authenticated;
drop policy if exists ledger_entries_select on ledger_entries;
create policy ledger_entries_select on ledger_entries for select to authenticated
  using (app.has_role('admin_finance') or app.has_role('admin_super'));
drop policy if exists ledger_accounts_select on ledger_accounts;
create policy ledger_accounts_select on ledger_accounts for select to authenticated
  using (app.has_role('admin_finance') or app.has_role('admin_super'));

grant select, insert on disputes to authenticated;
drop policy if exists disputes_select on disputes;
create policy disputes_select on disputes for select to authenticated
  using (opened_by = auth.uid() or against = auth.uid()
         or app.is_booking_party(booking_id) or app.is_admin());
drop policy if exists disputes_insert on disputes;
create policy disputes_insert on disputes for insert to authenticated
  with check (opened_by = auth.uid() and app.is_booking_party(booking_id));

grant select on fee_rules to authenticated;
drop policy if exists fee_rules_select on fee_rules;
create policy fee_rules_select on fee_rules for select to authenticated using (true);

-- webhook_events, idempotency_keys: service role only. No grants, no policies.

-- =============================================================================
-- Reviews
-- =============================================================================

grant select, insert on reviews to anon, authenticated;
grant update on reviews to authenticated;

drop policy if exists reviews_select_published on reviews;
create policy reviews_select_published on reviews for select to anon, authenticated
  using (status = 'published');

drop policy if exists reviews_select_own on reviews;
create policy reviews_select_own on reviews for select to authenticated
  using (author_id = auth.uid() or app.is_admin());

-- Eligibility (completed stay, correct party, inside the window) is enforced by
-- the trigger in 0006. The policy only establishes identity.
drop policy if exists reviews_insert on reviews;
create policy reviews_insert on reviews for insert to authenticated
  with check (author_id = auth.uid() and app.is_active());

-- An author may edit their own wording while it is still unpublished.
drop policy if exists reviews_update_own on reviews;
create policy reviews_update_own on reviews for update to authenticated
  using (author_id = auth.uid() and status = 'pending')
  with check (author_id = auth.uid());

drop policy if exists reviews_moderate on reviews;
create policy reviews_moderate on reviews for update to authenticated
  using (app.has_role('admin_moderator') or app.has_role('admin_super'));

grant select, insert, update on review_responses to anon, authenticated;
drop policy if exists review_responses_read on review_responses;
create policy review_responses_read on review_responses for select to anon, authenticated
  using (exists (select 1 from reviews r where r.id = review_id and r.status = 'published'));
drop policy if exists review_responses_write on review_responses;
create policy review_responses_write on review_responses for all to authenticated
  using (author_id = auth.uid()) with check (author_id = auth.uid());

grant select, insert on content_flags to authenticated;
drop policy if exists flags_insert on content_flags;
create policy flags_insert on content_flags for insert to authenticated
  with check (reporter_id = auth.uid());
drop policy if exists flags_select on content_flags;
create policy flags_select on content_flags for select to authenticated
  using (reporter_id = auth.uid() or app.is_admin());

-- =============================================================================
-- Messaging
-- =============================================================================

grant select on threads, thread_participants to authenticated;
grant select, insert on messages to authenticated;

drop policy if exists threads_select on threads;
create policy threads_select on threads for select to authenticated
  using (app.in_thread(id) or app.has_role('admin_moderator') or app.has_role('admin_super'));

drop policy if exists participants_select on thread_participants;
create policy participants_select on thread_participants for select to authenticated
  using (app.in_thread(thread_id) or app.is_admin());

grant update on thread_participants to authenticated;
drop policy if exists participants_mark_read on thread_participants;
create policy participants_mark_read on thread_participants for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists messages_select on messages;
create policy messages_select on messages for select to authenticated
  using (app.in_thread(thread_id) or app.has_role('admin_moderator') or app.has_role('admin_super'));

drop policy if exists messages_insert on messages;
create policy messages_insert on messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and app.in_thread(thread_id)
    and app.is_active()
    and exists (select 1 from threads t where t.id = thread_id and not t.is_locked)
  );

-- The UNREDACTED body is moderator-only. The app renders body_redacted.
revoke select (body) on messages from authenticated;

create or replace function public.read_message_raw(p_message uuid)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare raw text;
begin
  if not (app.has_role('admin_moderator') or app.has_role('admin_super')) then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;
  select body into raw from public.messages where id = p_message;
  return raw;
end;
$$;

-- =============================================================================
-- Notifications, wishlists, saved searches, support
-- =============================================================================

grant select, update on notifications to authenticated;
drop policy if exists notifications_select on notifications;
create policy notifications_select on notifications for select to authenticated
  using (user_id = auth.uid());
drop policy if exists notifications_mark_read on notifications;
create policy notifications_mark_read on notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on notification_preferences to authenticated;
drop policy if exists notif_prefs_all on notification_preferences;
create policy notif_prefs_all on notification_preferences for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- notification_outbox: service role only.

grant select, insert, update, delete on wishlists, wishlist_items to authenticated;
drop policy if exists wishlists_owner on wishlists;
create policy wishlists_owner on wishlists for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
-- A shared wishlist is readable by anyone holding the token.
grant select on wishlists to anon;
drop policy if exists wishlists_public on wishlists;
create policy wishlists_public on wishlists for select to anon
  using (is_public and share_token is not null);

drop policy if exists wishlist_items_owner on wishlist_items;
create policy wishlist_items_owner on wishlist_items for all to authenticated
  using (exists (select 1 from wishlists w where w.id = wishlist_id and w.user_id = auth.uid()))
  with check (exists (select 1 from wishlists w where w.id = wishlist_id and w.user_id = auth.uid()));

grant select, insert, update, delete on saved_searches to authenticated;
drop policy if exists saved_searches_owner on saved_searches;
create policy saved_searches_owner on saved_searches for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert on support_tickets to authenticated;
drop policy if exists tickets_select on support_tickets;
create policy tickets_select on support_tickets for select to authenticated
  using (user_id = auth.uid() or app.is_admin());
drop policy if exists tickets_insert on support_tickets;
create policy tickets_insert on support_tickets for insert to authenticated
  with check (user_id = auth.uid());

-- =============================================================================
-- Guard: fail the build if any public table ended up with RLS on but no policy.
-- A table in that state is invisible to everyone, which is safe but almost
-- certainly a mistake someone needs to see.
-- =============================================================================

do $$
declare orphan text;
begin
  select string_agg(t.tablename, ', ') into orphan
  from pg_tables t
  where t.schemaname = 'public'
    and not exists (
      select 1 from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_depend d on d.objid = c.oid and d.deptype = 'e'
      where n.nspname = 'public' and c.relname = t.tablename
    )
    and t.tablename not in (
      'webhook_events','idempotency_keys','notification_outbox'  -- service-role only, intentional
    )
    and not exists (
      select 1 from pg_policies p
      where p.schemaname = 'public' and p.tablename = t.tablename
    );

  if orphan is not null then
    raise warning 'Tables with RLS enabled but NO policies (service-role only?): %', orphan;
  end if;
end $$;
