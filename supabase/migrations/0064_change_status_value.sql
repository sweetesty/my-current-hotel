-- =============================================================================
-- 0064 — The accepted status is 'accepted', not 'approved'
--
--     new row for relation "booking_change_requests" violates check
--     constraint "booking_change_requests_status_check"
--
-- My own mistake in 0063. Rewriting decide_booking_change to fix the tax, I
-- typed the status the UI calls it rather than the one the column allows:
--
--     CHECK (status IN ('pending','accepted','declined','withdrawn','expired'))
--
-- The constraint caught it immediately, which is the system working — but it
-- is a reminder that a function rewritten to fix one thing can quietly break
-- another, and that re-typing a value from memory is not the same as copying
-- it.
--
-- Only the two literals change; everything else is 0063 unchanged.
-- =============================================================================

create or replace function public.decide_booking_change(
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

  -- The tax on the new dates, as the remainder of the quoted split. See 0063.
  v_taxes := req.quoted_total_minor - req.quoted_payout_minor - req.quoted_revenue_minor;

  if v_taxes < 0 then
    raise exception 'quoted split is inconsistent: total % is less than payout % plus revenue %',
      req.quoted_total_minor, req.quoted_payout_minor, req.quoted_revenue_minor
      using errcode = 'check_violation';
  end if;

  perform set_config('app.privileged', 'on', true);

  update public.bookings set
    stay_range = daterange(req.check_in, req.check_out, '[)'),
    check_in = req.check_in,
    check_out = req.check_out,
    adults = req.adults,
    children = req.children,
    total_minor = req.quoted_total_minor,
    host_payout_minor = req.quoted_payout_minor,
    platform_revenue_minor = req.quoted_revenue_minor,
    price_breakdown = jsonb_set(
      coalesce(price_breakdown, '{}'::jsonb),
      '{taxes}',
      to_jsonb(v_taxes),
      true
    ),
    payment_status = case
      when req.delta_minor > 0 then 'requires_payment'::public.payment_status
      else bk.payment_status
    end
  where id = bk.id
  returning * into bk;

  perform set_config('app.privileged', 'off', true);

  update public.booking_change_requests
     set status = 'accepted', decided_by = v_caller, decided_at = now(), decision_note = p_note
   where id = p_request_id
   returning * into req;

  return req;
end;
$$;

comment on function public.decide_booking_change is
  'Host decision on a date change. Approving moves the dates against the '
  'exclusion constraint and restates total, payout, revenue AND the tax in '
  'price_breakdown together. Status values are pending / accepted / declined '
  '— "approved" is what the UI says, not what the column allows.';
