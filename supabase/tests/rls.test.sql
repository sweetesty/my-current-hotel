-- =============================================================================
-- RLS policy tests (pgTAP)
--
-- Run:  supabase test db
--
-- Every policy is tested in BOTH directions. A test that only proves the owner
-- can read their own row proves nothing — the interesting assertion is that
-- somebody else CANNOT. Half of these tests are deliberately negative.
--
-- This suite is a blocking CI gate. If it fails, the build fails.
-- =============================================================================

begin;
select plan(36);

-- -----------------------------------------------------------------------------
-- Fixtures
-- -----------------------------------------------------------------------------

create or replace function tests.as_user(p_user uuid, p_roles text[] default array['guest'])
returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object(
    'sub', p_user::text,
    'role', 'authenticated',
    'app_roles', p_roles,
    'account_status', 'active'
  )::text, true);
end $$;

create or replace function tests.as_anon()
returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', null, true);
end $$;

-- Two guests, two hosts, one admin.
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'guest.a@test.local'),
  ('22222222-2222-2222-2222-222222222222', 'guest.b@test.local'),
  ('33333333-3333-3333-3333-333333333333', 'host.a@test.local'),
  ('44444444-4444-4444-4444-444444444444', 'host.b@test.local'),
  ('55555555-5555-5555-5555-555555555555', 'admin@test.local');

insert into user_roles (user_id, role) values
  ('33333333-3333-3333-3333-333333333333', 'host'),
  ('44444444-4444-4444-4444-444444444444', 'host'),
  ('55555555-5555-5555-5555-555555555555', 'admin_super');

insert into countries (code, name, default_currency, guests_enabled, hosts_enabled)
  values ('NG', 'Nigeria', 'NGN', true, true);
insert into currencies (code, symbol, display_name) values ('NGN', '₦', 'Nigerian Naira');
insert into property_types (id, key, category, name)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'apartment', 'entire_place', 'Apartment');
insert into cancellation_policies (id, tier, name, summary, rules)
  values ('bbbbbbbb-0000-0000-0000-000000000001', 'moderate', 'Moderate', 'Test',
          '[{"cutoff_hours_before":120,"refund_pct":100}]');

-- Host A owns a PUBLISHED property; host B owns a DRAFT.
insert into properties (id, host_id, property_type_id, country_code, currency,
                        cancellation_policy_id, status, slug, city)
values
  ('cccccccc-0000-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333',
   'aaaaaaaa-0000-0000-0000-000000000001', 'NG', 'NGN',
   'bbbbbbbb-0000-0000-0000-000000000001', 'published', 'host-a-listing', 'Lagos'),
  ('cccccccc-0000-0000-0000-000000000002', '44444444-4444-4444-4444-444444444444',
   'aaaaaaaa-0000-0000-0000-000000000001', 'NG', 'NGN',
   'bbbbbbbb-0000-0000-0000-000000000001', 'draft', 'host-b-draft', 'Abuja');

insert into units (id, property_id, name, unit_type, max_adults, max_occupancy, base_nightly_minor)
values ('dddddddd-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001',
        'Entire place', 'entire_place', 2, 2, 5000000);

insert into unit_instances (id, unit_id, label)
values ('eeeeeeee-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000001', 'Unit 1');

-- Guest A has a booking at host A's property.
insert into bookings (
  id, booking_ref, property_id, unit_id, instance_id, guest_id, host_id,
  status, stay_range, check_in, check_out, adults,
  listing_currency, charge_currency, price_breakdown,
  total_minor, host_payout_minor, platform_revenue_minor, cancellation_policy_snapshot
) values (
  'ffffffff-0000-0000-0000-000000000001', 'MCH-TST-0001',
  'cccccccc-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000001',
  'eeeeeeee-0000-0000-0000-000000000001',
  '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333',
  'confirmed', daterange('2027-06-10','2027-06-14','[)'), '2027-06-10','2027-06-14', 2,
  'NGN','NGN','{}', 20000000, 17600000, 2400000, '{}'
);

-- =============================================================================
-- Profiles
-- =============================================================================

select tests.as_user('11111111-1111-1111-1111-111111111111');

select isnt_empty(
  $$ select 1 from profiles where id = '11111111-1111-1111-1111-111111111111' $$,
  'ALLOW: a user can read their own profile');

select is_empty(
  $$ select 1 from profiles where id = '22222222-2222-2222-2222-222222222222' $$,
  'DENY: a user cannot read another user''s profile');

select throws_ok(
  $$ update profiles set is_superhost = true where id = '11111111-1111-1111-1111-111111111111' $$,
  '42501',
  null,
  'DENY: a user cannot make themselves a superhost');

-- =============================================================================
-- Privilege escalation — the attack that matters most
-- =============================================================================

select throws_ok(
  $$ insert into user_roles (user_id, role)
     values ('11111111-1111-1111-1111-111111111111', 'admin_super') $$,
  '42501',
  null,
  'DENY: a guest cannot insert an admin role for themselves');

select throws_ok(
  $$ select app.grant_role('11111111-1111-1111-1111-111111111111'::uuid, 'admin_super'::user_role) $$,
  '42501',
  null,
  'DENY: a guest cannot grant themselves admin via the RPC');

select throws_ok(
  $$ select app.grant_role('22222222-2222-2222-2222-222222222222'::uuid, 'host'::user_role) $$,
  '42501',
  null,
  'DENY: a guest cannot grant a role to somebody else');

select lives_ok(
  $$ select app.grant_role('11111111-1111-1111-1111-111111111111'::uuid, 'host'::user_role) $$,
  'ALLOW: a user may opt themselves into hosting');

-- =============================================================================
-- Properties
-- =============================================================================

select tests.as_anon();

select isnt_empty(
  $$ select 1 from properties where status = 'published' $$,
  'ALLOW: anonymous visitors can see published listings');

select is_empty(
  $$ select 1 from properties where status = 'draft' $$,
  'DENY: anonymous visitors cannot see drafts');

select tests.as_user('44444444-4444-4444-4444-444444444444', array['guest','host']);

select isnt_empty(
  $$ select 1 from properties where id = 'cccccccc-0000-0000-0000-000000000002' $$,
  'ALLOW: a host can see their own draft');

select is_empty(
  $$ select 1 from properties
     where id = 'cccccccc-0000-0000-0000-000000000001' and status = 'draft' $$,
  'DENY: a host sees another host''s listing only as a public row');

select throws_ok(
  $$ update properties set title_placeholder = null where id = 'cccccccc-0000-0000-0000-000000000001' $$,
  null, null,
  'DENY: a host cannot update another host''s listing');

-- The headline: a host cannot publish without moderation.
select throws_ok(
  $$ update properties set status = 'published'
     where id = 'cccccccc-0000-0000-0000-000000000002' $$,
  null, null,
  'DENY: a host cannot self-publish a draft (must be approved first)');

select throws_ok(
  $$ update properties set status = 'approved'
     where id = 'cccccccc-0000-0000-0000-000000000002' $$,
  '42501', null,
  'DENY: a host cannot approve their own listing');

select lives_ok(
  $$ update properties set status = 'pending_review'
     where id = 'cccccccc-0000-0000-0000-000000000002' $$,
  'ALLOW: a host can submit their draft for review');

-- =============================================================================
-- Bookings — cross-tenant isolation
-- =============================================================================

select tests.as_user('11111111-1111-1111-1111-111111111111');

select isnt_empty(
  $$ select 1 from bookings where guest_id = '11111111-1111-1111-1111-111111111111' $$,
  'ALLOW: a guest can read their own booking');

select tests.as_user('22222222-2222-2222-2222-222222222222');

select is_empty(
  $$ select 1 from bookings $$,
  'DENY: guest B cannot read guest A''s bookings');

select is_empty(
  $$ select 1 from bookings where booking_ref = 'MCH-TST-0001' $$,
  'DENY: guessing a booking reference does not help');

select tests.as_user('33333333-3333-3333-3333-333333333333', array['guest','host']);

select isnt_empty(
  $$ select 1 from bookings where host_id = '33333333-3333-3333-3333-333333333333' $$,
  'ALLOW: a host can read bookings at their own property');

select tests.as_user('44444444-4444-4444-4444-444444444444', array['guest','host']);

select is_empty(
  $$ select 1 from bookings $$,
  'DENY: host B cannot read host A''s bookings');

-- Financial immutability.
select tests.as_user('11111111-1111-1111-1111-111111111111');

select throws_ok(
  $$ update bookings set total_minor = 1
     where id = 'ffffffff-0000-0000-0000-000000000001' $$,
  '42501', null,
  'DENY: a guest cannot change what their booking cost');

select throws_ok(
  $$ update bookings set payment_status = 'succeeded'
     where id = 'ffffffff-0000-0000-0000-000000000001' $$,
  '42501', null,
  'DENY: a guest cannot mark their own booking as paid');

select throws_ok(
  $$ insert into bookings (
       booking_ref, property_id, unit_id, guest_id, host_id, status,
       stay_range, check_in, check_out, adults,
       listing_currency, charge_currency, price_breakdown,
       total_minor, host_payout_minor, platform_revenue_minor, cancellation_policy_snapshot)
     values ('MCH-HAX-0001','cccccccc-0000-0000-0000-000000000001',
       'dddddddd-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111',
       '33333333-3333-3333-3333-333333333333','confirmed',
       daterange('2027-08-01','2027-08-05','[)'),'2027-08-01','2027-08-05',2,
       'NGN','NGN','{}',1,1,0,'{}') $$,
  null, null,
  'DENY: a guest cannot insert a booking directly (no INSERT policy exists)');

-- =============================================================================
-- Double booking — the constraint, under the conditions it exists for
-- =============================================================================

set role postgres;

select throws_ok(
  $$ insert into bookings (
       booking_ref, property_id, unit_id, instance_id, guest_id, host_id, status,
       stay_range, check_in, check_out, adults,
       listing_currency, charge_currency, price_breakdown,
       total_minor, host_payout_minor, platform_revenue_minor, cancellation_policy_snapshot)
     values ('MCH-DUP-0001','cccccccc-0000-0000-0000-000000000001',
       'dddddddd-0000-0000-0000-000000000001','eeeeeeee-0000-0000-0000-000000000001',
       '22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333333',
       'confirmed', daterange('2027-06-12','2027-06-16','[)'),'2027-06-12','2027-06-16',2,
       'NGN','NGN','{}',1,1,0,'{}') $$,
  '23P01',
  null,
  'DENY: overlapping dates on the same physical room are rejected by the database');

-- Half-open ranges: checking out on the 14th must not block checking in on the 14th.
select lives_ok(
  $$ insert into bookings (
       booking_ref, property_id, unit_id, instance_id, guest_id, host_id, status,
       stay_range, check_in, check_out, adults,
       listing_currency, charge_currency, price_breakdown,
       total_minor, host_payout_minor, platform_revenue_minor, cancellation_policy_snapshot)
     values ('MCH-ADJ-0001','cccccccc-0000-0000-0000-000000000001',
       'dddddddd-0000-0000-0000-000000000001','eeeeeeee-0000-0000-0000-000000000001',
       '22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333333',
       'confirmed', daterange('2027-06-14','2027-06-18','[)'),'2027-06-14','2027-06-18',2,
       'NGN','NGN','{}',1,1,0,'{}') $$,
  'ALLOW: a back-to-back stay starting on the previous checkout day is fine');

-- A cancelled booking releases its inventory.
update bookings set status = 'cancelled_guest' where booking_ref = 'MCH-ADJ-0001';

select lives_ok(
  $$ insert into bookings (
       booking_ref, property_id, unit_id, instance_id, guest_id, host_id, status,
       stay_range, check_in, check_out, adults,
       listing_currency, charge_currency, price_breakdown,
       total_minor, host_payout_minor, platform_revenue_minor, cancellation_policy_snapshot)
     values ('MCH-REB-0001','cccccccc-0000-0000-0000-000000000001',
       'dddddddd-0000-0000-0000-000000000001','eeeeeeee-0000-0000-0000-000000000001',
       '22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333333',
       'confirmed', daterange('2027-06-14','2027-06-18','[)'),'2027-06-14','2027-06-18',2,
       'NGN','NGN','{}',1,1,0,'{}') $$,
  'ALLOW: cancelling frees the dates for somebody else');

-- =============================================================================
-- Money tables
-- =============================================================================

select tests.as_user('33333333-3333-3333-3333-333333333333', array['guest','host']);

select is_empty(
  $$ select 1 from ledger_entries $$,
  'DENY: a host cannot read the platform ledger');

select throws_ok(
  $$ insert into payouts (reference, host_id, amount_minor, currency, scheduled_for)
     values ('PO-HAX-1','33333333-3333-3333-3333-333333333333', 99999999, 'NGN', now()) $$,
  null, null,
  'DENY: a host cannot create their own payout');

select tests.as_user('55555555-5555-5555-5555-555555555555', array['guest','admin_super']);

select lives_ok(
  $$ select count(*) from ledger_entries $$,
  'ALLOW: an admin can read the ledger');

-- =============================================================================
-- Audit log is append-only, even for the highest role
-- =============================================================================

select is_empty(
  $$ select 1 from pg_policies
     where schemaname='public' and tablename='audit_log' and cmd in ('UPDATE','DELETE') $$,
  'DENY: no UPDATE or DELETE policy exists on audit_log for any role');

-- =============================================================================
-- Reviews
-- =============================================================================

select tests.as_user('22222222-2222-2222-2222-222222222222');

select throws_ok(
  $$ insert into reviews (booking_id, author_id, review_type, rating_overall, body)
     values ('ffffffff-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222222',
             'guest_to_host', 1, 'I did not stay here but here is a one star review.') $$,
  '42501', null,
  'DENY: somebody who did not stay cannot review the property');

select tests.as_user('11111111-1111-1111-1111-111111111111');

select throws_ok(
  $$ insert into reviews (booking_id, author_id, review_type, rating_overall, body)
     values ('ffffffff-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111',
             'guest_to_host', 5, 'Lovely place, would absolutely come back again.') $$,
  '42501', null,
  'DENY: a stay that has not completed yet cannot be reviewed');

-- =============================================================================
-- Coverage guard: every table has RLS forced
-- =============================================================================

set role postgres;

select is_empty(
  $$ select c.relname from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r'
       and (not c.relrowsecurity or not c.relforcerowsecurity) $$,
  'EVERY public table has row level security enabled AND forced');

-- =============================================================================
-- C-1 regression: quote forgery (see docs/SECURITY-AUDIT.md)
--
-- A guest must not be able to write their own price. This is the test that
-- would have caught the critical finding before it shipped.
-- =============================================================================

select tests.as_user('11111111-1111-1111-1111-111111111111');

select throws_ok(
  $ insert into booking_quotes (
       property_id, unit_id, guest_id, check_in, check_out, adults,
       listing_currency, charge_currency, nightly_breakdown,
       subtotal_minor, total_minor, host_payout_minor, platform_revenue_minor,
       cancellation_policy_snapshot, expires_at)
     values ('cccccccc-0000-0000-0000-000000000001','dddddddd-0000-0000-0000-000000000001',
       '11111111-1111-1111-1111-111111111111','2027-09-01','2027-09-05',2,
       'NGN','NGN','[]', 1, 1, 0, 0, '{}', now() + interval '30 minutes') $,
  null, null,
  'DENY: a guest cannot insert a booking quote at a price of their choosing');

select is_empty(
  $ select 1 from pg_policies
     where schemaname='public' and tablename='booking_quotes' and cmd='INSERT' $,
  'DENY: no INSERT policy exists on booking_quotes for any role');

select * from finish();
rollback;
