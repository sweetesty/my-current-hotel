-- =============================================================================
-- 0070 — A bank transfer can pay a balance too
--
-- decide_transfer_claim posts the BOOKING'S TOTAL and settles through
-- settle_booking_payment. On a changed booking that has already been
-- part-paid, both are wrong in the same way the card path was before 0068:
--
--   * the payment row would record the whole stay again, so the books would
--     say a guest paid ₦1,720,800 twice for one reservation;
--   * and settle_booking_payment would post a second full set of credits
--     against it, which the deferred ledger constraint rejects at COMMIT —
--     so an admin approving a perfectly good transfer would see the approval
--     fail with a constraint error naming nothing they could act on.
--
-- "Either method, same outcome" is the point of having two; a balance payable
-- only by card would quietly make bank transfer a second-class option exactly
-- when a guest already trusts it least.
--
-- The amount is still OURS, never the guest's claimed figure — it is just the
-- amount outstanding rather than the total.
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
  v_claim public.booking_transfer_claims%rowtype;
  v_booking public.bookings%rowtype;
  v_payment_id uuid;
  v_caller uuid;
  v_due bigint;
begin
  v_caller := (select auth.uid());

  if not app.is_admin() then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  select * into v_claim from public.booking_transfer_claims where id = p_claim_id for update;
  if not found then
    raise exception 'claim_not_found' using errcode = 'P0002';
  end if;

  if v_claim.status <> 'pending' then
    raise exception 'claim_already_decided' using errcode = 'P0001';
  end if;

  select * into v_booking from public.bookings where id = v_claim.booking_id for update;

  /* ------------------------------------------------------------ rejected -- */
  if not p_approve then
    update public.booking_transfer_claims
       set status = 'rejected', reviewed_by = v_caller, reviewed_at = now(), review_note = p_note
     where id = p_claim_id;

    perform set_config('app.privileged', 'on', true);

    update public.bookings
       set payment_status = 'requires_payment'
     where id = v_claim.booking_id;

    perform set_config('app.privileged', 'off', true);

    return 'rejected'::public.transfer_claim_status;
  end if;

  /* ------------------------------------------------------------ approved -- */

  /**
   * What is outstanding, not what the stay costs.
   *
   * Identical arithmetic to booking_balance_due, inlined for the same reason
   * 0069 inlined it in settle_booking_balance: that function is scoped to a
   * signed-in party, and while an admin IS signed in here, a settlement
   * amount should not depend on who is looking.
   */
  v_due := v_booking.total_minor
    - coalesce((select sum(p.amount_minor) from public.payments p
                 where p.booking_id = v_booking.id and p.status = 'succeeded'), 0)
    + coalesce((select sum(r.amount_minor) from public.refunds r
                 where r.booking_id = v_booking.id and r.status = 'succeeded'), 0);

  if v_due <= 0 then
    raise exception 'there is nothing outstanding on %', v_booking.booking_ref
      using errcode = 'P0001';
  end if;

  insert into public.payments (
    booking_id, provider, provider_reference, status, amount_minor, currency, channel
  )
  values (
    v_booking.id,
    'bank_transfer',
    coalesce(v_claim.bank_reference, v_claim.id::text),
    'processing',
    v_due,
    v_booking.charge_currency,
    'bank_transfer'
  )
  returning id into v_payment_id;

  /**
   * Which settlement function, decided by the booking's own state.
   *
   * A confirmed booking has been settled once already, so a transfer against
   * it is a top-up and only the DIFFERENCE may be credited. Same rule, and
   * the same two functions, as the card path.
   */
  if v_booking.status = 'confirmed' then
    perform public.settle_booking_balance(
      p_payment_id => v_payment_id,
      p_channel => 'bank_transfer',
      p_paid_at => now()
    );
  else
    perform public.settle_booking_payment(
      p_payment_id => v_payment_id,
      p_channel => 'bank_transfer',
      p_paid_at => now()
    );
  end if;

  update public.booking_transfer_claims
     set status = 'verified', reviewed_by = v_caller, reviewed_at = now(), review_note = p_note
   where id = p_claim_id;

  return 'verified'::public.transfer_claim_status;
end;
$$;

comment on function public.decide_transfer_claim is
  'Admin decision on a claimed bank transfer. Approving posts a payment for '
  'the amount OUTSTANDING — not the booking total, which a part-paid booking '
  'has already been charged once — and settles it through whichever of the '
  'two settlement functions the booking''s state calls for.';


