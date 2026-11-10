-- =============================================================================
-- 0008 — Settlement: turning a verified payment into a confirmed booking
--
-- Everything here runs as the service role, called only from a webhook handler
-- that has already verified an HMAC signature. Nothing in this file is
-- reachable from a user session.
--
-- The whole point is atomicity. Marking a payment succeeded, confirming the
-- booking, writing the ledger and queueing notifications must either ALL happen
-- or none of them. A booking that is paid but not confirmed, or confirmed but
-- not in the ledger, is a support ticket and a reconciliation failure.
-- =============================================================================

create or replace function app.ensure_ledger_account(
  p_owner_type text,
  p_owner_id uuid,
  p_account_type text,
  p_currency char(3)
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  account_id uuid;
begin
  insert into public.ledger_accounts (owner_type, owner_id, account_type, currency)
  values (p_owner_type, p_owner_id, p_account_type, p_currency)
  on conflict (owner_type, owner_id, account_type, currency) do nothing;

  select id into account_id
  from public.ledger_accounts
  where owner_type = p_owner_type
    and owner_id is not distinct from p_owner_id
    and account_type = p_account_type
    and currency = p_currency;

  return account_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Notification outbox helper
--
-- Written in the SAME transaction as the state change. That is why a confirmed
-- booking can never silently fail to notify: if the booking committed, so did
-- the notification row. A separate dispatcher drains it.
-- -----------------------------------------------------------------------------

create or replace function app.enqueue_notification(
  p_user uuid,
  p_event_key text,
  p_payload jsonb,
  -- Types are schema-qualified because this function pins search_path = '';
  -- an unqualified type name resolves to nothing when the body is validated.
  p_channels public.notification_channel[]
    default array['in_app','email']::public.notification_channel[]
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  ch public.notification_channel;
  wants boolean;
begin
  foreach ch in array p_channels loop
    -- Respect the user's preference, but default to sending: a missing row
    -- means "never configured", not "opted out".
    select coalesce(enabled, true) into wants
    from public.notification_preferences
    where user_id = p_user and event_key = p_event_key and channel = ch;

    if coalesce(wants, true) then
      insert into public.notification_outbox (user_id, channel, event_key, payload, dedupe_key)
      values (p_user, ch, p_event_key, p_payload,
              format('%s:%s:%s', p_user, p_event_key, md5(p_payload::text) || ':' || ch))
      on conflict (dedupe_key) do nothing;
    end if;
  end loop;

  if 'in_app' = any(p_channels) then
    insert into public.notifications (user_id, event_key, title, body, params, link_path, icon)
    values (
      p_user, p_event_key,
      coalesce(p_payload ->> 'title', p_event_key),
      p_payload ->> 'body',
      p_payload,
      p_payload ->> 'link',
      coalesce(p_payload ->> 'icon', 'system')
    );
  end if;
end;
$$;

-- =============================================================================
-- settle_booking_payment
-- =============================================================================

create or replace function public.settle_booking_payment(
  p_payment_id uuid,
  p_channel text default null,
  p_paid_at timestamptz default null,
  p_provider_fee_minor bigint default null,
  p_authorization_code text default null,
  p_card_brand text default null,
  p_card_last4 text default null,
  p_card_bank text default null,
  p_card_country text default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  pay      public.payments;
  bk       public.bookings;
  prop     public.properties;
  txn      uuid := gen_random_uuid();
  acct_psp uuid;
  acct_host uuid;
  acct_rev uuid;
  acct_tax uuid;
  taxes_minor bigint;
begin
  select * into pay from public.payments where id = p_payment_id for update;
  if not found then
    raise exception 'payment_not_found' using errcode = 'P0002';
  end if;

  -- Idempotent: a duplicated webhook delivery that slipped past dedupe stops here.
  if pay.status = 'succeeded' then
    return;
  end if;

  select * into bk from public.bookings where id = pay.booking_id for update;
  select * into prop from public.properties where id = bk.property_id;

  update public.payments
  set status = 'succeeded',
      paid_at = coalesce(p_paid_at, now()),
      channel = p_channel,
      provider_fee_minor = p_provider_fee_minor,
      authorization_code = p_authorization_code,
      card_brand = p_card_brand,
      card_last4 = p_card_last4,
      card_bank = p_card_bank,
      card_country = p_card_country
  where id = pay.id;

  -- The booking's financial columns and status are frozen by a trigger for
  -- ordinary callers. This flag is the privileged path, and only this function
  -- and the refund path set it.
  perform set_config('app.privileged', 'on', true);

  update public.bookings
  set status = 'confirmed',
      payment_status = 'succeeded',
      confirmed_at = now(),
      hold_expires_at = null
  where id = bk.id;

  perform set_config('app.privileged', 'off', true);

  -- ---------------------------------------------------------------- ledger
  --
  -- Guest money arrives in PSP clearing, and is immediately apportioned into
  -- what we owe the host, what we keep, and what we must remit as tax. Debits
  -- and credits balance per currency or the deferred constraint rejects the
  -- whole transaction at COMMIT.

  taxes_minor := coalesce((bk.price_breakdown ->> 'taxes')::bigint, 0);

  acct_psp  := app.ensure_ledger_account('psp', null, 'psp_clearing', pay.currency);
  acct_host := app.ensure_ledger_account('host', bk.host_id, 'host_payable', pay.currency);
  acct_rev  := app.ensure_ledger_account('platform', null, 'platform_revenue', pay.currency);
  acct_tax  := app.ensure_ledger_account('tax_authority', null, 'tax_payable', pay.currency);

  insert into public.ledger_entries
    (transaction_id, account_id, direction, amount_minor, currency, booking_id, payment_id, description)
  values
    (txn, acct_psp, 'debit', pay.amount_minor, pay.currency, bk.id, pay.id,
     format('Guest payment received for %s', bk.booking_ref)),

    (txn, acct_host, 'credit', bk.host_payout_minor, pay.currency, bk.id, pay.id,
     format('Host earnings owed for %s', bk.booking_ref)),

    (txn, acct_rev, 'credit', bk.platform_revenue_minor, pay.currency, bk.id, pay.id,
     format('Commission and service fee on %s', bk.booking_ref));

  if taxes_minor > 0 then
    insert into public.ledger_entries
      (transaction_id, account_id, direction, amount_minor, currency, booking_id, payment_id, description)
    values
      (txn, acct_tax, 'credit', taxes_minor, pay.currency, bk.id, pay.id,
       format('Tax collected on %s, to remit', bk.booking_ref));
  end if;

  -- ------------------------------------------------------------- payout
  --
  -- Scheduled, not paid. Funds release only after check-in — that delay is
  -- what lets us refund a guest who arrives to find the listing was a fiction.

  insert into public.payouts (reference, host_id, payout_account_id, status,
                              amount_minor, currency, period_start, period_end, scheduled_for)
  select
    'MCH-PO-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
    bk.host_id,
    (select id from public.payout_accounts
      where host_id = bk.host_id and is_default limit 1),
    'scheduled',
    bk.host_payout_minor,
    pay.currency,
    bk.check_in,
    bk.check_out,
    (bk.check_in::timestamptz
      + make_interval(hours => coalesce(
          nullif(current_setting('app.payout_delay_hours', true), '')::int, 24)))
  returning id into acct_psp;   -- reuse: holds the new payout id

  insert into public.payout_items (payout_id, booking_id, amount_minor, currency)
  values (acct_psp, bk.id, bk.host_payout_minor, pay.currency);

  -- ------------------------------------------------------- notifications

  perform app.enqueue_notification(
    bk.guest_id, 'booking_confirmed',
    jsonb_build_object(
      'title', 'Booking confirmed',
      'body', format('Your stay at %s is confirmed. Reference %s.',
                     coalesce(prop.slug, 'your property'), bk.booking_ref),
      'link', format('/bookings/%s/confirmation', bk.booking_ref),
      'icon', 'booking',
      'booking_ref', bk.booking_ref
    )
  );

  perform app.enqueue_notification(
    bk.host_id, 'booking_confirmed',
    jsonb_build_object(
      'title', 'New confirmed booking',
      'body', format('%s to %s. Reference %s.', bk.check_in, bk.check_out, bk.booking_ref),
      'link', format('/host/reservations/%s', bk.booking_ref),
      'icon', 'booking',
      'booking_ref', bk.booking_ref
    )
  );

  perform app.enqueue_notification(
    bk.guest_id, 'payment_succeeded',
    jsonb_build_object(
      'title', 'Payment received',
      'body', 'We are holding your payment until 24 hours after check-in.',
      'link', format('/bookings/%s/receipt', bk.booking_ref),
      'icon', 'payout'
    )
  );

  insert into public.booking_events (booking_id, from_status, to_status, reason)
  values (bk.id, 'hold', 'confirmed', 'Payment verified via webhook')
  on conflict do nothing;
end;
$$;

revoke all on function public.settle_booking_payment from public, anon, authenticated;

-- =============================================================================
-- booking_events — an immutable timeline per reservation
-- =============================================================================

create table if not exists booking_events (
  id          bigserial primary key,
  booking_id  uuid not null references bookings(id) on delete cascade,
  from_status booking_status,
  to_status   booking_status not null,
  actor_id    uuid references profiles(id),
  actor_role  user_role,
  reason      text,
  metadata    jsonb,
  created_at  timestamptz not null default now()
);

create index if not exists booking_events_booking_idx on booking_events (booking_id, created_at);

alter table booking_events enable row level security;
alter table booking_events force row level security;
grant select on booking_events to authenticated;

drop policy if exists booking_events_select on booking_events;
create policy booking_events_select on booking_events for select to authenticated
  using (app.is_booking_party(booking_id) or app.is_admin());

-- =============================================================================
-- release_due_payouts — hourly
--
-- Moves scheduled payouts to processing once the guest has actually checked in
-- and no dispute is open. The transfer itself is initiated by the edge
-- function; this only decides eligibility.
-- =============================================================================

create or replace function public.release_due_payouts()
returns table (payout_id uuid, host_id uuid, amount_minor bigint, currency char(3), recipient_code text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  update public.payouts p
  set status = 'processing', released_at = now()
  from public.payout_accounts pa
  where pa.id = p.payout_account_id
    and p.status = 'scheduled'
    and p.scheduled_for <= now()
    and pa.payouts_enabled
    and pa.name_verified
    -- Never release money covering a booking with an open claim.
    and not exists (
      select 1 from public.payout_items pi
      join public.disputes d on d.booking_id = pi.booking_id
      where pi.payout_id = p.id
        and d.status in ('open','under_review','escalated')
    )
    -- The guest must have actually arrived.
    and exists (
      select 1 from public.payout_items pi
      join public.bookings b on b.id = pi.booking_id
      where pi.payout_id = p.id
        and b.status in ('in_stay','completed')
    )
  returning p.id, p.host_id, p.amount_minor, p.currency, pa.recipient_code;
end;
$$;

revoke all on function public.release_due_payouts from public, anon, authenticated;

-- =============================================================================
-- Scheduled jobs
-- =============================================================================

create extension if not exists pg_cron;

select cron.schedule('expire-stale-holds', '* * * * *',
  $$ select public.expire_stale_holds(); $$);

select cron.schedule('close-review-windows', '0 * * * *',
  $$ select public.close_review_windows(); $$);

-- Marks in-stay and completed from the calendar, so payout eligibility and the
-- review window do not depend on anyone pressing a button.
select cron.schedule('advance-stay-status', '0 * * * *', $$
  update public.bookings
  set status = 'in_stay', checked_in_at = coalesce(checked_in_at, now())
  where status = 'confirmed' and check_in <= current_date;

  update public.bookings
  set status = 'completed', checked_out_at = coalesce(checked_out_at, now())
  where status = 'in_stay' and check_out <= current_date;
$$);
