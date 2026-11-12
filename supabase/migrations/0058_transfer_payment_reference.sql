-- =============================================================================
-- 0058 — A guest's bank reference must not become the payment reference
--
--     23505  duplicate key value violates unique constraint
--            "payments_provider_reference_key"
--
-- 0054 set the payment row's provider_reference from the guest's own bank
-- reference:
--
--     coalesce(v_claim.bank_reference, v_claim.id::text)
--
-- That column is UNIQUE, and the guest's reference is free text they copy off
-- their banking app. Two people typing the same thing — "RENT", "PAYMENT",
-- their own name, or a reference their bank reuses — means the SECOND
-- approval fails. An admin would see a duplicate-key error while trying to
-- confirm a booking somebody has genuinely paid for, with nothing on screen
-- connecting it to the other guest's claim.
--
-- Found by a test that reran with the same reference. It would have found us
-- in production the first week.
--
-- THE FIX: provider_reference is always the CLAIM ID.
--
-- It is a uuid, so it is unique by construction, and it points at the row
-- holding everything about the transfer. The guest's own reference is still
-- recorded on the claim where an admin can read it against the bank
-- statement — which is the only place it was ever useful. It was never
-- meaningful as a payment identifier: provider_reference identifies the
-- transaction to US, and for a manual transfer we are the system of record.
-- =============================================================================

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

    -- Back to awaiting payment, not cancelled: a rejection is usually an
    -- unreadable photograph or a transfer that has not landed yet.
    perform set_config('app.privileged', 'on', true);

    update public.bookings
       set payment_status = 'requires_payment'
     where id = v_claim.booking_id;

    perform set_config('app.privileged', 'off', true);

    return 'rejected';
  end if;

  /**
   * Already paid? Stop, and say so.
   *
   * Two admins opening the review queue at once would otherwise both approve
   * and settle twice. The claim's own status check above catches the common
   * race; this catches a booking paid by CARD while a transfer claim was
   * sitting in the queue — the guest paying twice by different routes, which
   * is exactly the sort of thing that happens when a transfer is slow.
   */
  if v_booking.payment_status = 'succeeded' then
    raise exception 'this booking has already been paid'
      using errcode = 'check_violation';
  end if;

  insert into public.payments (
    booking_id, provider, provider_reference, status, amount_minor, currency, channel
  )
  values (
    v_booking.id,
    'bank_transfer',
    -- The claim id: unique by construction, and it points at the row holding
    -- the guest's reference, sender name and receipt.
    v_claim.id::text,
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

comment on function public.decide_transfer_claim is
  'Admin verification of a bank-transfer claim. Approval creates a payment '
  'row keyed by the CLAIM ID — never the guest''s own bank reference, which '
  'is free text and collides — then settles through settle_booking_payment, '
  'the same path a card payment takes, using the BOOKING total. Refuses a '
  'booking that is already paid.';
