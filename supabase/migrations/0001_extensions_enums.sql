-- =============================================================================
-- 0001 — Extensions, schemas and enums
--
-- Forward-only. Never edit a migration that has run anywhere other than your own
-- machine; add a new one instead.
-- =============================================================================

create extension if not exists pgcrypto;      -- gen_random_uuid()
create extension if not exists btree_gist;    -- REQUIRED: the anti-double-booking constraint
create extension if not exists pg_trgm;       -- fuzzy city/title search
create extension if not exists unaccent;      -- accent-insensitive matching
create extension if not exists postgis;       -- geography(point) + distance search

-- Helper functions live in their own schema so they are never confused with
-- application tables and can be granted separately.
create schema if not exists app;

-- =============================================================================
-- Enums
--
-- Native enums where the set is closed and code depends on it. Anything an
-- administrator must be able to add to at runtime (amenities, property types,
-- countries) is a lookup TABLE instead — see 0003.
-- =============================================================================

do $idem$ begin
  create type user_role as enum (
  'guest', 'host',
  'admin_support', 'admin_moderator', 'admin_finance', 'admin_super'
);
exception when duplicate_object then null;
end $idem$;

do $idem$ begin
  create type account_status as enum ('active', 'suspended', 'pending_deletion', 'deleted');
exception when duplicate_object then null;
end $idem$;

do $idem$ begin
  create type verification_status as enum ('unverified', 'pending', 'verified', 'rejected', 'expired');
exception when duplicate_object then null;
end $idem$;

do $idem$ begin
  create type property_status as enum (
  'draft', 'pending_review', 'changes_requested', 'approved',
  'published', 'unpublished', 'suspended', 'archived'
);
exception when duplicate_object then null;
end $idem$;

do $idem$ begin
  create type booking_mode as enum ('instant', 'request');
exception when duplicate_object then null;
end $idem$;

do $idem$ begin
  create type cancellation_tier as enum (
  'flexible', 'moderate', 'firm', 'strict', 'non_refundable', 'custom'
);
exception when duplicate_object then null;
end $idem$;

do $idem$ begin
  create type booking_status as enum (
  'hold',             -- inventory reserved, unpaid, expires
  'pending_host',     -- request-to-book awaiting host decision
  'pending_payment',  -- host accepted, awaiting capture
  'confirmed',        -- paid and guaranteed
  'in_stay',          -- checked in
  'completed',        -- checked out
  'cancelled_guest',
  'cancelled_host',
  'cancelled_admin',
  'expired',          -- hold lapsed
  'declined',         -- host said no
  'no_show'
);
exception when duplicate_object then null;
end $idem$;

do $idem$ begin
  create type payment_status as enum (
  'requires_payment', 'requires_action', 'processing', 'succeeded',
  'partially_refunded', 'refunded', 'failed', 'disputed'
);
exception when duplicate_object then null;
end $idem$;

do $idem$ begin
  create type payout_status as enum (
  'scheduled', 'on_hold', 'processing', 'paid', 'failed', 'reversed'
);
exception when duplicate_object then null;
end $idem$;

do $idem$ begin
  create type review_type as enum ('guest_to_host', 'host_to_guest');
exception when duplicate_object then null;
end $idem$;

do $idem$ begin
  create type review_status as enum ('pending', 'published', 'hidden', 'removed');
exception when duplicate_object then null;
end $idem$;

do $idem$ begin
  create type thread_context as enum ('inquiry', 'booking', 'support', 'dispute');
exception when duplicate_object then null;
end $idem$;

do $idem$ begin
  create type notification_channel as enum ('in_app', 'email', 'push', 'sms');
exception when duplicate_object then null;
end $idem$;

do $idem$ begin
  create type ledger_direction as enum ('debit', 'credit');
exception when duplicate_object then null;
end $idem$;

do $idem$ begin
  create type moderation_decision as enum ('approved', 'changes_requested', 'rejected');
exception when duplicate_object then null;
end $idem$;

do $idem$ begin
  create type dispute_status as enum (
  'open', 'under_review', 'resolved_guest', 'resolved_host', 'split', 'escalated', 'closed'
);
exception when duplicate_object then null;
end $idem$;

-- =============================================================================
-- Shared triggers
-- =============================================================================

create or replace function app.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

comment on function app.set_updated_at is
  'Attach as a BEFORE UPDATE trigger on any table carrying updated_at.';
