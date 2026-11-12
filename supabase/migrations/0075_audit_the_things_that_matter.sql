-- =============================================================================
-- 0075 — The audit log only ever recorded one thing
--
-- Ten rows, all of them 'role.granted — Opted into hosting'. Those are real:
-- become_host() calls app.audit(). Nothing else does. So the log is not demo
-- data, it is nearly empty — and an audit trail that records one event type
-- is worse than none, because it looks like a complete record of a platform
-- where almost nothing happens.
--
-- What was missing is everything consequential: a booking confirmed or
-- cancelled, money taken, money sent back, a listing published or rejected.
--
-- DONE WITH TRIGGERS, DELIBERATELY. The alternative is adding app.audit()
-- calls inside settle_booking_payment, decide_booking_change,
-- decide_transfer_claim, refund_booking_payment and the moderation functions
-- — which means recreating five functions from memory. 0063 did exactly that
-- and silently dropped a notification, a refund row and an audit entry that
-- took two more migrations to notice and restore.
--
-- A trigger also records a change whatever caused it: an RPC, a migration, a
-- support engineer with a SQL console. An audit trail that only sees changes
-- made through the paths we remembered to instrument is the one you cannot
-- trust at the moment you most need it.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Bookings: status and payment status
-- -----------------------------------------------------------------------------
create or replace function app.audit_booking_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    perform app.audit(
      'booking.' || new.status,
      'booking',
      new.booking_ref,
      format('%s → %s', old.status, new.status),
      jsonb_build_object('status', old.status, 'payment_status', old.payment_status,
                         'check_in', old.check_in, 'check_out', old.check_out,
                         'total_minor', old.total_minor),
      jsonb_build_object('status', new.status, 'payment_status', new.payment_status,
                         'check_in', new.check_in, 'check_out', new.check_out,
                         'total_minor', new.total_minor)
    );

  elsif new.payment_status is distinct from old.payment_status then
    perform app.audit(
      'payment.' || new.payment_status,
      'booking',
      new.booking_ref,
      format('payment %s → %s', old.payment_status, new.payment_status),
      jsonb_build_object('payment_status', old.payment_status),
      jsonb_build_object('payment_status', new.payment_status)
    );

  /**
   * Dates and money moving on an otherwise unchanged booking.
   *
   * This is the date-change path. It alters what a guest is charged without
   * touching either status, so neither branch above would notice it — and it
   * is precisely the kind of change somebody later asks "who did that, and
   * when" about.
   */
  elsif new.check_in is distinct from old.check_in
     or new.check_out is distinct from old.check_out
     or new.total_minor is distinct from old.total_minor then
    perform app.audit(
      'booking.amended',
      'booking',
      new.booking_ref,
      format('%s–%s → %s–%s, total %s → %s',
             old.check_in, old.check_out, new.check_in, new.check_out,
             old.total_minor, new.total_minor),
      jsonb_build_object('check_in', old.check_in, 'check_out', old.check_out,
                         'total_minor', old.total_minor),
      jsonb_build_object('check_in', new.check_in, 'check_out', new.check_out,
                         'total_minor', new.total_minor)
    );
  end if;

  return new;
end;
$$;

drop trigger if exists audit_booking_change on public.bookings;
create trigger audit_booking_change
  after update on public.bookings
  for each row execute function app.audit_booking_change();

-- -----------------------------------------------------------------------------
-- Payments and refunds: money arriving and leaving
-- -----------------------------------------------------------------------------
create or replace function app.audit_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ref text;
begin
  -- Only settled money. A payment row created when a guest opens a checkout
  -- is an intention, and logging every abandoned one would bury the events
  -- that matter.
  if new.status is not distinct from old.status or new.status <> 'succeeded' then
    return new;
  end if;

  select b.booking_ref into v_ref from public.bookings b where b.id = new.booking_id;

  perform app.audit(
    'payment.settled',
    'payment',
    new.provider_reference,
    format('%s %s received for %s via %s',
           new.currency, round(new.amount_minor / 100.0, 2),
           coalesce(v_ref, '(unknown booking)'), new.provider),
    jsonb_build_object('status', old.status),
    jsonb_build_object('status', new.status, 'amount_minor', new.amount_minor,
                       'currency', new.currency, 'provider', new.provider)
  );

  return new;
end;
$$;

drop trigger if exists audit_payment on public.payments;
create trigger audit_payment
  after update on public.payments
  for each row execute function app.audit_payment();

create or replace function app.audit_refund()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ref text;
begin
  select b.booking_ref into v_ref from public.bookings b where b.id = new.booking_id;

  perform app.audit(
    'refund.' || new.status,
    'refund',
    new.id::text,
    format('%s %s refunded on %s — %s',
           new.currency, round(new.amount_minor / 100.0, 2),
           coalesce(v_ref, '(unknown booking)'), coalesce(new.reason, 'no reason given')),
    case when tg_op = 'UPDATE' then jsonb_build_object('status', old.status) else null end,
    jsonb_build_object('status', new.status, 'amount_minor', new.amount_minor)
  );

  return new;
end;
$$;

drop trigger if exists audit_refund on public.refunds;
create trigger audit_refund
  after insert or update of status on public.refunds
  for each row execute function app.audit_refund();

-- -----------------------------------------------------------------------------
-- Listings: moderation decisions
-- -----------------------------------------------------------------------------
create or replace function app.audit_property_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is not distinct from old.status then
    return new;
  end if;

  perform app.audit(
    'listing.' || new.status,
    'property',
    new.slug,
    format('%s → %s', old.status, new.status),
    jsonb_build_object('status', old.status),
    jsonb_build_object('status', new.status)
  );

  return new;
end;
$$;

drop trigger if exists audit_property_status on public.properties;
create trigger audit_property_status
  after update on public.properties
  for each row execute function app.audit_property_status();

-- -----------------------------------------------------------------------------
-- Roles: granting and revoking admin rights
--
-- The one class of change nobody should be able to make quietly — and until
-- 0074 fixed app.roles(), also the one that had no effect at all.
-- -----------------------------------------------------------------------------
create or replace function app.audit_role_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform app.audit('role.granted', 'user', new.user_id::text,
                      format('granted %s', new.role), null,
                      jsonb_build_object('role', new.role));
  elsif new.revoked_at is distinct from old.revoked_at and new.revoked_at is not null then
    perform app.audit('role.revoked', 'user', new.user_id::text,
                      format('revoked %s', new.role),
                      jsonb_build_object('role', new.role, 'revoked_at', old.revoked_at),
                      jsonb_build_object('role', new.role, 'revoked_at', new.revoked_at));
  end if;

  return new;
end;
$$;

drop trigger if exists audit_role_change on public.user_roles;
create trigger audit_role_change
  after insert or update on public.user_roles
  for each row execute function app.audit_role_change();
