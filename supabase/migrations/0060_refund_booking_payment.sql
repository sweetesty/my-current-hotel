-- =============================================================================
-- 0060 — Refunding a settled payment
--
-- There was no way to record a refund. `refund_for_cancellation` computes how
-- much is owed back under a policy, and nothing posted it: no ledger entries,
-- no payment status change, no refund_minor on the booking.
--
-- That gap became concrete when a guest paid for a booking whose hold had
-- already expired (see 0059). The money was taken, the room was gone, and the
-- only honest outcome — give it back — was the one thing the system could not
-- express.
--
-- A REFUND IS A REVERSAL, NOT A DELETION.
--
-- settle_booking_payment posted:
--
--     debit   psp_clearing          total
--     credit  host_payable          host payout
--     credit  platform_revenue      commission + fee
--     credit  tax_payable           taxes
--
-- so a refund posts the mirror image — money leaves the clearing account, and
-- what was owed to the host, to us and to the tax authority is taken back. The
-- original entries stay exactly where they are. A ledger that edits history
-- cannot be audited, and "what did we actually do" is the only question a
-- ledger exists to answer.
--
-- A PARTIAL refund takes back a proportion of each credit, so the two sides
-- still balance. The rounding remainder goes to platform revenue: if a
-- rounding penny has to land somewhere, it should be ours, never the host's
-- and never the tax authority's.
-- =============================================================================

create or replace function public.refund_booking_payment(
  p_payment_id uuid,
  p_amount_minor bigint default null,  -- null = refund it all
  p_reason text default null,
  p_provider_reference text default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  pay        public.payments%rowtype;
  bk         public.bookings%rowtype;
  refund     bigint;
  already    bigint;
  txn        uuid;
  acct_psp   uuid;
  acct_host  uuid;
  acct_rev   uuid;
  acct_tax   uuid;
  taxes_minor bigint;
  share_host bigint;
  share_tax  bigint;
  share_rev  bigint;
begin
  select * into pay from public.payments where id = p_payment_id;
  if not found then
    raise exception 'payment not found' using errcode = 'no_data_found';
  end if;

  if pay.status not in ('succeeded', 'partially_refunded') then
    raise exception 'only a settled payment can be refunded (this one is %)', pay.status
      using errcode = 'check_violation';
  end if;

  select * into bk from public.bookings where id = pay.booking_id;

  already := coalesce(bk.refund_minor, 0);
  refund  := coalesce(p_amount_minor, pay.amount_minor - already);

  if refund <= 0 then
    raise exception 'nothing left to refund' using errcode = 'check_violation';
  end if;

  /**
   * Never more than was taken.
   *
   * The guard that matters most here: a bug or a typo in an admin tool must
   * not be able to send out more money than came in.
   */
  if already + refund > pay.amount_minor then
    raise exception 'refund of % would exceed the % already paid (% refunded so far)',
      refund, pay.amount_minor, already
      using errcode = 'check_violation';
  end if;

  taxes_minor := coalesce((bk.price_breakdown ->> 'taxes')::bigint, 0);

  /**
   * Each party gives back its share of what is being refunded.
   *
   * Proportional, so a partial refund leaves the remaining split intact.
   * Host and tax are computed; platform revenue takes the remainder so the
   * three always sum to exactly `refund` whatever the rounding does.
   */
  share_host := (bk.host_payout_minor * refund) / pay.amount_minor;
  share_tax  := (taxes_minor * refund) / pay.amount_minor;
  share_rev  := refund - share_host - share_tax;

  acct_psp  := app.ensure_ledger_account('psp', null, 'psp_clearing', pay.currency);
  acct_host := app.ensure_ledger_account('host', bk.host_id, 'host_payable', pay.currency);
  acct_rev  := app.ensure_ledger_account('platform', null, 'platform_revenue', pay.currency);
  acct_tax  := app.ensure_ledger_account('tax_authority', null, 'tax_payable', pay.currency);

  txn := extensions.gen_random_uuid();

  -- The mirror of settlement: the clearing account pays out, the credits are
  -- taken back. Debits and credits balance per currency or the deferred
  -- constraint rejects the whole transaction at COMMIT.
  insert into public.ledger_entries
    (transaction_id, account_id, direction, amount_minor, currency, booking_id, payment_id, description)
  values
    (txn, acct_psp, 'credit', refund, pay.currency, bk.id, pay.id,
     format('Refund to guest for %s', bk.booking_ref));

  if share_host > 0 then
    insert into public.ledger_entries
      (transaction_id, account_id, direction, amount_minor, currency, booking_id, payment_id, description)
    values
      (txn, acct_host, 'debit', share_host, pay.currency, bk.id, pay.id,
       format('Host earnings reversed on refund for %s', bk.booking_ref));
  end if;

  if share_tax > 0 then
    insert into public.ledger_entries
      (transaction_id, account_id, direction, amount_minor, currency, booking_id, payment_id, description)
    values
      (txn, acct_tax, 'debit', share_tax, pay.currency, bk.id, pay.id,
       format('Tax reversed on refund for %s', bk.booking_ref));
  end if;

  if share_rev > 0 then
    insert into public.ledger_entries
      (transaction_id, account_id, direction, amount_minor, currency, booking_id, payment_id, description)
    values
      (txn, acct_rev, 'debit', share_rev, pay.currency, bk.id, pay.id,
       format('Platform revenue reversed on refund for %s', bk.booking_ref));
  end if;

  /* ----------------------------------------------------------- records -- */
  update public.payments
     set status = case
                    when already + refund >= pay.amount_minor then 'refunded'
                    else 'partially_refunded'
                  end,
         provider_reference = coalesce(p_provider_reference, provider_reference),
         updated_at = now()
   where id = pay.id;

  -- Money columns are frozen outside the privileged path — see 0004.
  perform set_config('app.privileged', 'on', true);

  update public.bookings
     set refund_minor = already + refund,
         payment_status = case
                            when already + refund >= pay.amount_minor then 'refunded'
                            else 'partially_refunded'
                          end,
         cancellation_reason = coalesce(cancellation_reason, p_reason)
   where id = bk.id;

  perform set_config('app.privileged', 'off', true);

  return already + refund;
end;
$$;

comment on function public.refund_booking_payment is
  'Posts a refund as a REVERSAL of the original settlement — the clearing '
  'account pays out and each party''s credit is taken back proportionally. '
  'Original entries are never edited. Refuses to exceed what was paid. '
  'service_role only: refunds move real money and belong behind a verified '
  'provider call, never a user session.';

revoke all on function public.refund_booking_payment(uuid, bigint, text, text) from public;
grant execute on function public.refund_booking_payment(uuid, bigint, text, text) to service_role;
