-- =============================================================================
-- 0056 — submit_transfer_claim must use the privileged path
--
--     42501  financial_columns_are_immutable
--
-- 0054 moved the booking to `processing` with a plain UPDATE, and 0004's
-- guard refused it — correctly. That trigger freezes payment_status,
-- total_minor, host_payout_minor, platform_revenue_minor, price_breakdown and
-- refund_minor against every ordinary write, and opens only for a caller that
-- has deliberately set `app.privileged`:
--
--     privileged := coalesce(current_setting('app.privileged', true), 'off') = 'on'
--
-- That is the right design and the failure was mine for writing around it
-- rather than through it. The flag exists so that changing a booking's money
-- is a conscious act, visible in the function that does it.
--
-- `set_config(..., true)` is TRANSACTION-LOCAL: it lasts for this statement's
-- transaction and no longer, so the window in which the guard is open is the
-- single update below and nothing else. It is also reset explicitly rather
-- than left to scope, because a function that opens a guard should be seen to
-- close it.
-- =============================================================================

create or replace function public.submit_transfer_claim(
  p_booking_ref text,
  p_proof_path text,
  p_claimed_amount_minor bigint,
  p_bank_reference text default null,
  p_sender_name text default null,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid;
  v_booking public.bookings%rowtype;
  v_claim_id uuid;
begin
  v_caller := (select auth.uid());
  if v_caller is null then
    raise exception 'not signed in' using errcode = 'insufficient_privilege';
  end if;

  select * into v_booking
    from public.bookings b
   where b.booking_ref = p_booking_ref
     and b.guest_id = v_caller;

  if not found then
    raise exception 'booking not found' using errcode = 'no_data_found';
  end if;

  if v_booking.payment_status <> 'requires_payment' then
    raise exception 'this booking is not awaiting payment'
      using errcode = 'check_violation';
  end if;

  if v_booking.status in ('cancelled_guest','cancelled_host','cancelled_admin','expired','declined') then
    raise exception 'this booking is no longer active' using errcode = 'check_violation';
  end if;

  -- The proof must live in the caller's own folder (storage enforces this on
  -- upload; repeated here so a claim cannot point at somebody else's file).
  if split_part(p_proof_path, '/', 1) <> v_caller::text then
    raise exception 'that proof does not belong to you' using errcode = 'insufficient_privilege';
  end if;

  insert into public.booking_transfer_claims (
    booking_id, guest_id, claimed_amount_minor, claimed_currency,
    bank_reference, sender_name, note, proof_path
  )
  values (
    v_booking.id, v_caller, p_claimed_amount_minor, v_booking.charge_currency,
    nullif(btrim(p_bank_reference), ''), nullif(btrim(p_sender_name), ''),
    nullif(btrim(p_note), ''), p_proof_path
  )
  returning id into v_claim_id;

  /**
   * `processing`, NOT paid — and through the privileged path.
   *
   * This says "something is in flight": it stops the hold sweeper expiring a
   * booking somebody has genuinely paid for, and shows the guest their upload
   * landed. It is emphatically not a confirmation. Only
   * decide_transfer_claim, after an admin matches the receipt to the bank
   * statement, reaches 'succeeded'.
   */
  perform set_config('app.privileged', 'on', true);

  update public.bookings
     set payment_status = 'processing'
   where id = v_booking.id;

  perform set_config('app.privileged', 'off', true);

  return v_claim_id;
end;
$$;

comment on function public.submit_transfer_claim is
  'Records a guest''s bank-transfer claim and moves the booking to '
  'processing. Opens 0004''s financial guard only for that one update. Does '
  'NOT confirm the booking or touch the ledger — an admin verification does.';

-- -----------------------------------------------------------------------------
-- The rejection path needs it too: requires_payment is a payment_status.
-- -----------------------------------------------------------------------------
create or replace function public.decide_transfer_claim(
  p_claim_id uuid,
  p_approve boolean,
  p_note text default null
)
returns public.transfer_claim_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid;
  v_claim public.booking_transfer_claims%rowtype;
  v_booking public.bookings%rowtype;
  v_payment_id uuid;
begin
  v_caller := (select auth.uid());

  if v_caller is null or not app.is_admin() then
    raise exception 'admin only' using errcode = 'insufficient_privilege';
  end if;

  select * into v_claim from public.booking_transfer_claims where id = p_claim_id;
  if not found then
    raise exception 'claim not found' using errcode = 'no_data_found';
  end if;

  if v_claim.status <> 'pending' then
    raise exception 'this claim has already been decided' using errcode = 'check_violation';
  end if;

  select * into v_booking from public.bookings where id = v_claim.booking_id;

  if not p_approve then
    update public.booking_transfer_claims
       set status = 'rejected', reviewed_by = v_caller, reviewed_at = now(), review_note = p_note
     where id = p_claim_id;

    /**
     * Back to awaiting payment, not cancelled.
     *
     * A rejection is usually an unreadable photograph or a transfer that has
     * not landed yet. The guest should be able to upload a clearer receipt
     * rather than lose the booking — which is also why the one-live-claim
     * index is partial on status = 'pending'.
     */
    perform set_config('app.privileged', 'on', true);

    update public.bookings
       set payment_status = 'requires_payment'
     where id = v_claim.booking_id;

    perform set_config('app.privileged', 'off', true);

    return 'rejected';
  end if;

  /**
   * Approval settles through settle_booking_payment — the SAME function the
   * Paystack webhook calls.
   *
   * That function already handles the privileged flag for the writes it
   * makes, so none is set here: a transfer-paid booking is confirmed and
   * ledgered by exactly the code path a card-paid one is, and there is only
   * one definition of "this booking is paid".
   *
   * The amount is the BOOKING's total, never the guest's claimed figure. The
   * claim is evidence for a human to check; the price is ours.
   */
  insert into public.payments (
    booking_id, provider, provider_reference, status, amount_minor, currency, channel
  )
  values (
    v_booking.id,
    'bank_transfer',
    coalesce(v_claim.bank_reference, v_claim.id::text),
    'processing',
    v_booking.total_minor,
    v_booking.charge_currency,
    'bank_transfer'
  )
  returning id into v_payment_id;

  perform public.settle_booking_payment(
    p_payment_id => v_payment_id,
    p_channel => 'bank_transfer',
    p_paid_at => now()
  );

  update public.booking_transfer_claims
     set status = 'verified', reviewed_by = v_caller, reviewed_at = now(), review_note = p_note
   where id = p_claim_id;

  return 'verified';
end;
$$;
