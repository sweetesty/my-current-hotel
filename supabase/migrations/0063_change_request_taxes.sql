-- =============================================================================
-- 0063 — Approving a date change left the tax behind
--
--     new row for relation "bookings" violates check constraint
--     "bookings_money_balances"
--
-- decide_booking_change moves the dates and writes the new total, payout and
-- platform revenue — but never touches `price_breakdown`. The booking
-- therefore kept the tax figure from its ORIGINAL dates while every other
-- money column described the new ones:
--
--     new total   1,720,800
--     payout      1,267,200
--     revenue       273,600
--     taxes               0   ← from the old breakdown
--                 ---------
--     short by      180,000   ← the tax on the new dates
--
-- 0057's constraint caught it. Before that constraint existed this would have
-- been written silently, and the damage would have surfaced much later and
-- much worse: settle_booking_payment credits tax_payable from
-- price_breakdown->>'taxes', so the ledger would have recorded no tax on a
-- stay that was charged for it — money collected from a guest and owed to a
-- tax authority, with nothing in the books saying so.
--
-- It only became reachable once 0062 configured real tax rules. With an empty
-- taxes table every quote had taxes = 0, old and new agreed by accident, and
-- the bug was invisible.
--
-- THE FIX: derive the new tax as the REMAINDER.
--
--     taxes = quoted_total - quoted_payout - quoted_revenue
--
-- Not a recalculation — a restatement of the same identity the quote already
-- satisfied when it split the price. create_quote computed all three from one
-- set of dates, so whatever is left over after the host's share and ours is
-- the tax, exactly. Re-deriving it from tax rates would be a second
-- calculation that could disagree with the figure the guest was actually
-- quoted.
-- =============================================================================

/**
 * Dropped and recreated: the original returned a different type, and
 * `create or replace` cannot change a function's return type.
 */
drop function if exists public.decide_booking_change(uuid, boolean, text);

create function public.decide_booking_change(
  p_request_id uuid,
  p_accept boolean,
  p_note text default null
)
returns public.booking_change_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  req public.booking_change_requests%rowtype;
  bk  public.bookings%rowtype;
  v_caller uuid;
  v_taxes bigint;
begin
  v_caller := (select auth.uid());
  if v_caller is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into req from public.booking_change_requests where id = p_request_id;
  if not found then
    raise exception 'request_not_found' using errcode = 'P0002';
  end if;

  select * into bk from public.bookings where id = req.booking_id;

  -- Only the host of this booking may answer it.
  if bk.host_id <> v_caller and not app.is_admin() then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  if req.status <> 'pending' then
    raise exception 'request_already_decided' using errcode = 'P0001';
  end if;

  if not p_accept then
    update public.booking_change_requests
       set status = 'declined', decided_by = v_caller, decided_at = now(), decision_note = p_note
     where id = p_request_id
     returning * into req;
    return req;
  end if;

  /**
   * The tax on the new dates, as the remainder of the quoted split.
   *
   * See the note above: this is the same arithmetic create_quote already did,
   * not a second opinion about tax rates.
   */
  v_taxes := req.quoted_total_minor - req.quoted_payout_minor - req.quoted_revenue_minor;

  if v_taxes < 0 then
    raise exception 'quoted split is inconsistent: total % is less than payout % plus revenue %',
      req.quoted_total_minor, req.quoted_payout_minor, req.quoted_revenue_minor
      using errcode = 'check_violation';
  end if;

  perform set_config('app.privileged', 'on', true);

  /**
   * Moving the dates.
   *
   * The GiST exclusion constraint on (instance_id, stay_range) is the
   * availability check. If the new range collides with another live booking
   * this UPDATE raises 23P01 and the whole decision rolls back — no window
   * between checking and writing, which a SELECT-then-UPDATE would have.
   */
  update public.bookings set
    stay_range = daterange(req.check_in, req.check_out, '[)'),
    check_in = req.check_in,
    check_out = req.check_out,
    adults = req.adults,
    children = req.children,
    total_minor = req.quoted_total_minor,
    host_payout_minor = req.quoted_payout_minor,
    platform_revenue_minor = req.quoted_revenue_minor,

    /**
     * The breakdown has to move with the money.
     *
     * jsonb_set rather than a replacement: the rest of the breakdown — the
     * nightly rows, the cleaning fee, the service fee — still describes this
     * booking, and only the tax figure is restated here. Replacing the whole
     * object would discard the record of what the guest was shown.
     */
    price_breakdown = jsonb_set(
      coalesce(price_breakdown, '{}'::jsonb),
      '{taxes}',
      to_jsonb(v_taxes),
      true
    ),

    /**
     * The money consequence, recorded rather than moved.
     *
     * Owing more leaves the booking requiring payment — the existing payment
     * flow collects it. Owing less writes a refund the ordinary refund path
     * settles. Marking either as already handled would be a lie about the
     * guest's card.
     */
    payment_status = case
      when req.delta_minor > 0 then 'requires_payment'::public.payment_status
      else bk.payment_status
    end
  where id = bk.id
  returning * into bk;

  perform set_config('app.privileged', 'off', true);

  update public.booking_change_requests
     set status = 'approved', decided_by = v_caller, decided_at = now(), decision_note = p_note
   where id = p_request_id
   returning * into req;

  return req;
end;
$$;

comment on function public.decide_booking_change is
  'Host decision on a date change. Approving moves the dates against the '
  'exclusion constraint and restates total, payout, revenue AND the tax in '
  'price_breakdown together — leaving tax behind broke the accounting '
  'identity and would have under-recorded tax owed to the authority.';

-- The drop took the grants with it.
revoke all on function public.decide_booking_change(uuid, boolean, text) from public;
grant execute on function public.decide_booking_change(uuid, boolean, text) to authenticated;
