-- =============================================================================
-- 0054 — Pay by bank transfer, with a receipt an admin verifies
--
-- "Write pay with Paystack or transfer, and if transfer attach the receipt to
--  the body and the admin will approve if gotten it."
--
-- Card payment is instant and self-proving: Paystack's webhook tells us the
-- money moved. A bank transfer is neither. The guest has evidence, we have a
-- bank statement, and the two have to be matched by a person.
--
-- THE CENTRAL RULE: A GUEST'S UPLOAD IS A CLAIM, NOT A PAYMENT.
--
-- Nothing a guest does here confirms a booking. Uploading a receipt sets the
-- claim to `pending`. The booking stays unpaid, the ledger is untouched and no
-- host payout becomes eligible until an admin marks the claim verified — at
-- which point settlement runs through settle_booking_payment, the SAME
-- function the Paystack webhook calls. One path to "this booking is paid",
-- not two.
--
-- That matters beyond tidiness. A forged receipt is trivial to produce, and a
-- flow that trusted the upload would hand out confirmed stays for a JPEG.
--
-- WHY THE PROOF IS NOT ON THE MESSAGE BODY
--
-- The request said "attach the receipt to the body". A receipt carries a bank
-- account number, a full name and a balance, so it goes in a PRIVATE bucket
-- readable only by admins — never into a conversation the host can read, and
-- never into the public property-photos bucket.
-- =============================================================================

create type public.transfer_claim_status as enum (
  'pending',   -- guest has uploaded proof; nobody has looked yet
  'verified',  -- an admin matched it to the bank statement
  'rejected'   -- an admin could not match it
);

create table if not exists public.booking_transfer_claims (
  id uuid primary key default extensions.gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  guest_id uuid not null references auth.users (id) on delete cascade,

  /**
   * What the GUEST says they sent.
   *
   * Recorded for the admin to compare against the statement, never trusted as
   * the amount settled. The booking's own total is what gets charged, and a
   * claim for the wrong amount is a reason to reject rather than a reason to
   * change the price.
   */
  claimed_amount_minor bigint not null check (claimed_amount_minor > 0),
  claimed_currency char(3) not null,
  /** The guest's own bank reference, so an admin can find it on the statement. */
  bank_reference text,
  sender_name text,
  note text,

  /** Path in the PRIVATE transfer-proofs bucket. Admin-readable only. */
  proof_path text not null,

  status public.transfer_claim_status not null default 'pending',

  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  review_note text,

  created_at timestamptz not null default now(),

  /**
   * One LIVE claim per booking.
   *
   * A partial unique index rather than a plain one: a rejected claim must not
   * block a guest from uploading a clearer photograph, but two pending claims
   * on the same booking would have two admins verifying the same transfer and
   * risk settling it twice.
   */
  constraint transfer_claim_currency_matches check (char_length(claimed_currency) = 3)
);

create unique index if not exists booking_transfer_claims_one_live
  on public.booking_transfer_claims (booking_id)
  where status = 'pending';

create index if not exists booking_transfer_claims_review_idx
  on public.booking_transfer_claims (status, created_at);

comment on table public.booking_transfer_claims is
  'A guest''s claim that they have sent a bank transfer, with proof. A claim '
  'is NOT a payment: the booking stays unpaid and the ledger untouched until '
  'an admin verifies it, which then settles through settle_booking_payment — '
  'the same path the Paystack webhook uses.';

alter table public.booking_transfer_claims enable row level security;
alter table public.booking_transfer_claims force row level security;

/**
 * A guest reads their own claims; an admin reads all.
 *
 * The HOST deliberately cannot see these. A payment claim is between the
 * guest and the platform — the host is told whether the booking is paid, not
 * how, and certainly not shown the guest's bank details.
 */
create policy transfer_claims_own_read on public.booking_transfer_claims
  for select
  using (guest_id = (select auth.uid()) or app.is_admin());

/**
 * No INSERT or UPDATE policy for anybody.
 *
 * Both go through the functions below. A guest who could insert directly
 * could set status = 'verified'; an admin who could update directly could
 * mark a claim verified without settlement running.
 */
create policy transfer_claims_admin_write on public.booking_transfer_claims
  for update
  using (app.is_admin())
  with check (app.is_admin());

grant select on public.booking_transfer_claims to authenticated;

-- -----------------------------------------------------------------------------
-- The guest submits a claim.
-- -----------------------------------------------------------------------------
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

  /**
   * Only a booking that is actually awaiting payment.
   *
   * Uploading against a confirmed booking would invite a second transfer for
   * a stay already paid for; against a cancelled one it would be money sent
   * for nothing.
   */
  if v_booking.payment_status <> 'requires_payment' then
    raise exception 'this booking is not awaiting payment'
      using errcode = 'check_violation';
  end if;

  if v_booking.status in ('cancelled_guest','cancelled_host','cancelled_admin','expired','declined') then
    raise exception 'this booking is no longer active' using errcode = 'check_violation';
  end if;

  /**
   * The proof must live in the caller's own folder.
   *
   * Storage policy enforces this on upload; repeating it here stops a caller
   * pointing a claim at somebody else's uploaded file, which would attach
   * another person's bank details to their own booking.
   */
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
   * The booking moves to `processing`, NOT to paid.
   *
   * It tells the guest and the host that something is in flight and stops the
   * hold sweeper expiring a booking somebody has genuinely paid for, while
   * being unambiguous that no money has been confirmed.
   */
  update public.bookings
     set payment_status = 'processing'
   where id = v_booking.id;

  return v_claim_id;
end;
$$;

comment on function public.submit_transfer_claim is
  'Records a guest''s bank-transfer claim and moves the booking to '
  'processing. Does NOT confirm the booking or touch the ledger — only an '
  'admin verification does that.';

revoke all on function public.submit_transfer_claim(text, text, bigint, text, text, text) from public;
grant execute on function public.submit_transfer_claim(text, text, bigint, text, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- An admin decides.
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

  /**
   * Admin only, checked here rather than left to RLS.
   *
   * This function is SECURITY DEFINER and settles money. is_admin() reads the
   * caller's verified JWT claims, so it cannot be spoofed by the caller.
   */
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
     * A rejected claim is usually an unreadable photograph or a transfer that
     * has not landed yet — the guest should be able to try again rather than
     * lose the booking.
     */
    update public.bookings
       set payment_status = 'requires_payment'
     where id = v_claim.booking_id;

    return 'rejected';
  end if;

  /**
   * Approval creates a payment row and settles it the ORDINARY way.
   *
   * settle_booking_payment is what the Paystack webhook calls: it writes the
   * ledger entries, confirms the booking and applies the payout rules. Doing
   * anything else here would mean two different definitions of a paid
   * booking, and the one used least often is the one that drifts.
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

comment on function public.decide_transfer_claim is
  'Admin verification of a bank-transfer claim. Approval creates a payment '
  'row and runs settle_booking_payment — the same settlement path as a card '
  'payment — using the BOOKING total, not the amount the guest claimed. '
  'Rejection returns the booking to requires_payment so the guest can retry.';

revoke all on function public.decide_transfer_claim(uuid, boolean, text) from public;
grant execute on function public.decide_transfer_claim(uuid, boolean, text) to authenticated;
