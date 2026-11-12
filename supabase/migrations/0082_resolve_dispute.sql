-- =============================================================================
-- 0082 — Resolving a dispute
--
-- "Award to guest", "Award to host" and "Split" were three buttons with no
-- handlers, on the one screen where a disagreement about money gets settled.
-- A guest who opened a dispute waited on a decision nobody could make.
--
-- AWARDING TO THE GUEST IS A REFUND, through refund_booking_payment (0060).
-- Not a new money path: that function already reverses the ledger entries
-- proportionally, puts the remainder against platform revenue, and refuses to
-- refund more than was taken. A second implementation here would be a second
-- set of rounding rules, and the two would disagree the first time a dispute
-- was settled for a part amount.
--
-- AWARDING TO THE HOST moves nothing. The money is already apportioned to
-- them and the payout releases on its normal schedule; the decision is a
-- record that the claim was considered and refused. Writing a "payment" to
-- the host here would double-credit them.
--
-- A SPLIT is a refund of the agreed share and nothing else — the rest stays
-- where it already is, for the same reason.
-- =============================================================================

create or replace function public.resolve_dispute(
  p_dispute_id uuid,
  p_outcome text,
  p_amount_minor bigint default null,
  p_note text default null
)
returns public.disputes
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.disputes%rowtype;
  bk public.bookings%rowtype;
  v_caller uuid;
  v_payment_id uuid;
  v_refund bigint;
  v_status public.dispute_status;
begin
  v_caller := (select auth.uid());

  if v_caller is null or not app.is_admin() then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  select * into d from public.disputes where id = p_dispute_id for update;
  if not found then
    raise exception 'dispute_not_found' using errcode = 'P0002';
  end if;

  if d.status in ('resolved_guest', 'resolved_host', 'split', 'closed') then
    raise exception 'this dispute was already resolved as %', d.status
      using errcode = 'P0001';
  end if;

  if p_outcome not in ('guest', 'host', 'split') then
    raise exception 'outcome must be guest, host or split' using errcode = 'check_violation';
  end if;

  select * into bk from public.bookings where id = d.booking_id;

  /**
   * How much goes back.
   *
   * Awarding to the guest without an amount means the whole claim. A split
   * must state its amount — "split" with no number is not a decision anybody
   * can act on, and defaulting it to half would be inventing a ruling.
   */
  v_refund := case
    when p_outcome = 'guest' then coalesce(p_amount_minor, d.claim_minor)
    when p_outcome = 'split' then p_amount_minor
    else 0
  end;

  if p_outcome = 'split' and (v_refund is null or v_refund <= 0) then
    raise exception 'a split needs the amount to refund' using errcode = 'check_violation';
  end if;

  if v_refund > d.claim_minor then
    raise exception 'cannot award % when only % was claimed', v_refund, d.claim_minor
      using errcode = 'check_violation';
  end if;

  if v_refund > 0 then
    select p.id into v_payment_id
      from public.payments p
     where p.booking_id = d.booking_id
       and p.status = 'succeeded'
     order by p.paid_at desc
     limit 1;

    if v_payment_id is null then
      raise exception 'there is no settled payment on % to refund from', bk.booking_ref
        using errcode = 'P0001';
    end if;

    perform public.refund_booking_payment(
      p_payment_id => v_payment_id,
      p_amount_minor => v_refund,
      p_reason => coalesce(p_note, format('Dispute %s resolved in the guest''s favour', d.reference))
    );
  end if;

  v_status := case p_outcome
    when 'guest' then 'resolved_guest'
    when 'host' then 'resolved_host'
    else 'split'
  end::public.dispute_status;

  update public.disputes
     set status = v_status,
         resolution = coalesce(p_note, format('Resolved in favour of the %s', p_outcome)),
         resolved_minor = v_refund,
         resolved_at = now(),
         assigned_admin = coalesce(assigned_admin, v_caller)
   where id = d.id
   returning * into d;

  perform app.audit(
    'dispute.' || p_outcome,
    'dispute',
    d.reference,
    format('%s %s refunded on %s', bk.charge_currency, round(v_refund / 100.0, 2), bk.booking_ref),
    jsonb_build_object('status', 'open', 'claim_minor', d.claim_minor),
    jsonb_build_object('status', v_status, 'resolved_minor', v_refund)
  );

  /**
   * Both parties are told, and told the same thing.
   *
   * A dispute decided in silence is one the losing side learns about from
   * their bank statement — and the winning side never finds out they can stop
   * chasing it.
   */
  perform app.enqueue_notification(
    bk.guest_id, 'dispute_resolved',
    jsonb_build_object(
      'title', case when v_refund > 0 then 'Your dispute was resolved in your favour'
                    else 'Your dispute has been decided' end,
      'body', coalesce(p_note, format('Booking %s. %s', bk.booking_ref,
                case when v_refund > 0
                     then format('%s %s is on its way back to you.',
                                 bk.charge_currency, round(v_refund / 100.0, 2))
                     else 'No refund was awarded.' end)),
      'link', format('/trips/%s', bk.booking_ref),
      'booking_ref', bk.booking_ref
    )
  );

  perform app.enqueue_notification(
    bk.host_id, 'dispute_resolved',
    jsonb_build_object(
      'title', 'A dispute on your reservation has been decided',
      'body', coalesce(p_note, format('Booking %s. %s', bk.booking_ref,
                case when v_refund > 0
                     then format('%s %s was refunded to the guest.',
                                 bk.charge_currency, round(v_refund / 100.0, 2))
                     else 'No refund was awarded.' end)),
      'link', format('/host/reservations/%s', bk.booking_ref),
      'booking_ref', bk.booking_ref
    )
  );

  return d;
end;
$$;

comment on function public.resolve_dispute is
  'Admin ruling on a dispute. Awarding to the guest refunds through '
  'refund_booking_payment so there is one set of refund rules; awarding to '
  'the host moves nothing, because the money is already apportioned to them.';

revoke all on function public.resolve_dispute(uuid, text, bigint, text) from public, anon;
grant execute on function public.resolve_dispute(uuid, text, bigint, text) to authenticated;
