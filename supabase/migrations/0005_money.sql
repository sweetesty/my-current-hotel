-- =============================================================================
-- 0005 — Money: payments, refunds, double-entry ledger, payouts, disputes
--
-- Paystack is the settlement RAIL. This ledger is the BOOK OF RECORD. If the
-- two ever disagree, the ledger is what we reconcile against and the ledger is
-- what an auditor reads.
--
-- Nothing in this file is writable from a user session. Every policy in 0007
-- grants SELECT only; all writes come from Edge Functions using the service
-- role, after a signed webhook has been verified.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Webhook deduplication — the first line of defence against replay
-- -----------------------------------------------------------------------------

create table if not exists webhook_events (
  id           text primary key,          -- provider event id; the dedupe key
  provider     text not null default 'paystack',
  event_type   text not null,
  payload      jsonb not null,
  signature_ok boolean not null,
  processed_at timestamptz,
  attempts     smallint not null default 0,
  last_error   text,
  created_at   timestamptz not null default now()
);

create index if not exists webhook_events_unprocessed_idx on webhook_events (created_at)
  where processed_at is null;

-- -----------------------------------------------------------------------------
-- Idempotency for client-initiated money operations
-- -----------------------------------------------------------------------------

create table if not exists idempotency_keys (
  key           text primary key,
  user_id       uuid references profiles(id),
  endpoint      text not null,
  request_hash  text not null,
  response      jsonb,
  status_code   integer,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default now() + interval '24 hours'
);

-- -----------------------------------------------------------------------------
-- Payments
-- -----------------------------------------------------------------------------

create table if not exists payments (
  id          uuid primary key default gen_random_uuid(),
  booking_id  uuid not null references bookings(id),
  provider    text not null default 'paystack',

  -- Paystack's reference, which we generate, and its transaction id.
  provider_reference      text unique not null,
  provider_transaction_id text,

  status        payment_status not null default 'requires_payment',
  amount_minor  bigint not null check (amount_minor > 0),
  currency      char(3) not null references currencies(code),

  -- What the provider actually took, which can differ on currency conversion.
  settled_amount_minor bigint,
  settled_currency     char(3),
  provider_fee_minor   bigint,

  channel          text,        -- card | bank_transfer | ussd | mobile_money | qr
  card_brand       text,
  card_last4       char(4),
  card_bank        text,
  card_country     char(2),
  authorization_code text,      -- Paystack token for repeat charges; NOT a PAN

  paid_at         timestamptz,
  failure_code    text,
  failure_message text,
  risk_score      smallint,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists payments_updated_at on payments;
create trigger payments_updated_at
  before update on payments
  for each row execute function app.set_updated_at();

create index if not exists payments_booking_idx on payments (booking_id);
create index if not exists payments_status_idx  on payments (status, created_at desc);

create table if not exists refunds (
  id            uuid primary key default gen_random_uuid(),
  payment_id    uuid not null references payments(id),
  booking_id    uuid not null references bookings(id),
  provider_refund_id text unique,
  amount_minor  bigint not null check (amount_minor > 0),
  currency      char(3) not null references currencies(code),
  reason        text not null,
  policy_applied jsonb,
  initiated_by  uuid references profiles(id),
  status        text not null default 'pending'
    check (status in ('pending','processing','succeeded','failed')),
  created_at    timestamptz not null default now(),
  completed_at  timestamptz
);

create index if not exists refunds_booking_idx on refunds (booking_id);

-- =============================================================================
-- Double-entry ledger
--
-- Every movement of money writes BALANCED pairs. "How much do we owe hosts?" is
-- then a sum over one account type, not a guess assembled from booking rows.
-- =============================================================================

create table if not exists ledger_accounts (
  id         uuid primary key default gen_random_uuid(),
  owner_type text not null check (owner_type in ('platform','host','guest','tax_authority','psp')),
  owner_id   uuid,
  account_type text not null check (account_type in (
    'host_payable', 'platform_revenue', 'guest_receivable',
    'tax_payable', 'psp_clearing', 'refunds_payable', 'provider_fees'
  )),
  currency   char(3) not null references currencies(code),
  created_at timestamptz not null default now(),
  unique (owner_type, owner_id, account_type, currency)
);

create table if not exists ledger_entries (
  id             bigserial primary key,
  transaction_id uuid not null,            -- groups one balanced set
  account_id     uuid not null references ledger_accounts(id),
  direction      ledger_direction not null,
  amount_minor   bigint not null check (amount_minor > 0),
  currency       char(3) not null references currencies(code),
  booking_id     uuid references bookings(id),
  payment_id     uuid references payments(id),
  payout_id      uuid,
  description    text not null,
  created_at     timestamptz not null default now()
);

create index if not exists ledger_entries_txn_idx     on ledger_entries (transaction_id);
create index if not exists ledger_entries_booking_idx on ledger_entries (booking_id);
create index if not exists ledger_entries_account_idx on ledger_entries (account_id, created_at desc);

-- -----------------------------------------------------------------------------
-- The invariant: every transaction_id must balance, per currency.
--
-- DEFERRABLE so a multi-row insert can be mid-flight inside a transaction and
-- is only checked at COMMIT. Without that, the first INSERT of a pair always
-- fails.
-- -----------------------------------------------------------------------------

create or replace function app.assert_ledger_balanced()
returns trigger
language plpgsql
as $$
declare
  imbalance record;
begin
  select l.currency,
         sum(case when l.direction = 'debit'  then l.amount_minor else 0 end) as debits,
         sum(case when l.direction = 'credit' then l.amount_minor else 0 end) as credits
  into imbalance
  from public.ledger_entries l
  where l.transaction_id = coalesce(new.transaction_id, old.transaction_id)
  group by l.currency
  having sum(case when l.direction = 'debit' then l.amount_minor else -l.amount_minor end) <> 0
  limit 1;

  if found then
    raise exception
      'ledger_out_of_balance: transaction % in % has debits=% credits=%',
      coalesce(new.transaction_id, old.transaction_id),
      imbalance.currency, imbalance.debits, imbalance.credits
      using errcode = '23514';
  end if;

  return null;
end;
$$;

drop trigger if exists ledger_must_balance on ledger_entries;
create constraint trigger ledger_must_balance
  after insert or update or delete on ledger_entries
  deferrable initially deferred
  for each row execute function app.assert_ledger_balanced();

-- =============================================================================
-- Payouts
-- =============================================================================

create table if not exists payout_accounts (
  id            uuid primary key default gen_random_uuid(),
  host_id       uuid not null references profiles(id) on delete cascade,
  provider      text not null default 'paystack',
  -- Paystack transfer recipient code. The account number itself lives with the
  -- provider; we keep a token and the last 4 for display. Nothing re-usable.
  recipient_code text unique,
  bank_code     text not null,
  bank_name     text not null,
  account_last4 char(4) not null,
  account_name  text not null,
  currency      char(3) not null references currencies(code),
  country_code  char(2) not null references countries(code),
  -- Name-match against the verified identity, checked before the first payout.
  name_verified boolean not null default false,
  payouts_enabled boolean not null default false,
  is_default    boolean not null default false,
  created_at    timestamptz not null default now()
);

create unique index if not exists payout_accounts_default_idx
  on payout_accounts (host_id) where is_default;

create table if not exists payouts (
  id                uuid primary key default gen_random_uuid(),
  reference         text unique not null,
  host_id           uuid not null references profiles(id),
  payout_account_id uuid references payout_accounts(id),
  status            payout_status not null default 'scheduled',
  amount_minor      bigint not null check (amount_minor > 0),
  currency          char(3) not null references currencies(code),
  period_start      date,
  period_end        date,
  scheduled_for     timestamptz not null,
  released_at       timestamptz,
  paid_at           timestamptz,
  provider_transfer_code text,
  hold_reason       text,
  failure_message   text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

drop trigger if exists payouts_updated_at on payouts;
create trigger payouts_updated_at
  before update on payouts
  for each row execute function app.set_updated_at();

create index if not exists payouts_host_idx on payouts (host_id, scheduled_for desc);
create index if not exists payouts_due_idx  on payouts (scheduled_for) where status = 'scheduled';

create table if not exists payout_items (
  payout_id    uuid not null references payouts(id) on delete cascade,
  booking_id   uuid not null references bookings(id),
  amount_minor bigint not null check (amount_minor > 0),
  currency     char(3) not null references currencies(code),
  primary key (payout_id, booking_id)
);

alter table ledger_entries drop constraint if exists ledger_entries_payout_fk;
alter table ledger_entries
  add constraint ledger_entries_payout_fk
  foreign key (payout_id) references payouts(id);

-- A booking may only ever appear in one payout.
create unique index if not exists payout_items_booking_once_idx on payout_items (booking_id);

-- =============================================================================
-- Disputes
-- =============================================================================

create table if not exists disputes (
  id          uuid primary key default gen_random_uuid(),
  reference   text unique not null,
  booking_id  uuid not null references bookings(id),
  opened_by   uuid not null references profiles(id),
  against     uuid not null references profiles(id),
  category    text not null check (category in
    ('damage','misrepresentation','cleanliness','no_access','chargeback','refund')),
  status      dispute_status not null default 'open',
  claim_minor bigint not null default 0 check (claim_minor >= 0),
  currency    char(3) not null references currencies(code),
  summary     text not null,
  evidence    jsonb not null default '[]',
  assigned_admin uuid references profiles(id),
  opened_at   timestamptz not null default now(),
  sla_due_at  timestamptz not null,
  resolved_at timestamptz,
  resolution  text,
  resolved_minor bigint check (resolved_minor is null or resolved_minor >= 0),
  provider_dispute_id text
);

create index if not exists disputes_open_idx on disputes (sla_due_at)
  where status in ('open','under_review','escalated');

-- -----------------------------------------------------------------------------
-- Opening a dispute automatically holds any payout covering that booking.
-- Releasing money we may have to claw back is the expensive mistake here.
-- -----------------------------------------------------------------------------

create or replace function app.hold_payout_on_dispute()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.payouts p
  set status = 'on_hold',
      hold_reason = format('Held pending dispute %s on booking %s', new.reference,
        (select booking_ref from public.bookings where id = new.booking_id))
  from public.payout_items pi
  where pi.payout_id = p.id
    and pi.booking_id = new.booking_id
    and p.status in ('scheduled','processing');

  return new;
end;
$$;

drop trigger if exists disputes_hold_payout on disputes;
create trigger disputes_hold_payout
  after insert on disputes
  for each row execute function app.hold_payout_on_dispute();

-- =============================================================================
-- Platform fee configuration — admin-editable, versioned by effective date
-- =============================================================================

create table if not exists fee_rules (
  id                uuid primary key default gen_random_uuid(),
  scope             text not null check (scope in ('global','country','property_type','property')),
  scope_ref         text,
  host_commission_bps smallint not null check (host_commission_bps between 0 and 5000),
  guest_service_fee_bps smallint not null check (guest_service_fee_bps between 0 and 3000),
  effective_from    date not null default current_date,
  effective_to      date,
  created_by        uuid references profiles(id),
  created_at        timestamptz not null default now()
);

comment on table fee_rules is
  'Most specific matching scope wins: property > property_type > country > global.';
