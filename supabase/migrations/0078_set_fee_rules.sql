-- =============================================================================
-- 0078 — Admin fee settings saved nothing
--
-- /admin/config offers commission and service-fee rates, and saving them ran:
--
--     setTimeout(() => toast.success("Fee rules updated", {
--       description: "Applies to bookings made from now."
--     }), 700)
--
-- No write. An admin who cut commission to win hosts would have seen the
-- confirmation, watched the worked example recalculate, and gone on charging
-- the old rate indefinitely — with the screen agreeing with them every time
-- they checked.
--
-- public.fee_rules already exists and the pricing engine already reads it.
-- Only the writer was missing.
--
-- A NEW ROW, NEVER AN UPDATE. The table is effective-dated: every rule has an
-- effective_from and an effective_to, and a quote resolves the rule that was
-- live on the day it was priced. Editing the current row in place would
-- retroactively change what past bookings were charged according to our own
-- records — the stored price_breakdown would stop matching the rule it was
-- computed from, and a dispute about an old booking would be argued against
-- today's rates. Closing the old rule and inserting a new one keeps the
-- history intact.
-- =============================================================================

create or replace function public.set_fee_rules(
  p_commission_bps int,
  p_service_fee_bps int,
  p_scope text default 'global',
  p_scope_ref uuid default null
)
returns public.fee_rules
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid;
  v_row public.fee_rules%rowtype;
begin
  v_caller := (select auth.uid());

  if v_caller is null or not app.is_admin() then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  /**
   * Bounds, because a typo here is expensive in both directions.
   *
   * 0 is legitimate — a launch promotion with no commission. Anything at or
   * above 100% is not a rate, it is a mistake: it would take the host's
   * entire payout and then some, and the booking's money columns would stop
   * balancing.
   */
  if p_commission_bps < 0 or p_commission_bps >= 10000 then
    raise exception 'commission must be between 0 and 9999 bps (got %)', p_commission_bps
      using errcode = 'check_violation';
  end if;

  if p_service_fee_bps < 0 or p_service_fee_bps >= 10000 then
    raise exception 'the service fee must be between 0 and 9999 bps (got %)', p_service_fee_bps
      using errcode = 'check_violation';
  end if;

  if p_scope not in ('global', 'country', 'property') then
    raise exception 'unknown scope %', p_scope using errcode = 'check_violation';
  end if;

  -- Close the rule currently in force for this scope.
  update public.fee_rules
     set effective_to = now()
   where scope = p_scope
     and scope_ref is not distinct from p_scope_ref
     and effective_to is null;

  insert into public.fee_rules (
    scope, scope_ref, host_commission_bps, guest_service_fee_bps,
    effective_from, created_by
  )
  values (
    p_scope, p_scope_ref, p_commission_bps, p_service_fee_bps,
    now(), v_caller
  )
  returning * into v_row;

  perform app.audit(
    'fees.changed',
    'fee_rule',
    v_row.id::text,
    format('commission %s bps, service fee %s bps (%s)',
           p_commission_bps, p_service_fee_bps, p_scope),
    null,
    jsonb_build_object('commission_bps', p_commission_bps,
                       'service_fee_bps', p_service_fee_bps,
                       'scope', p_scope)
  );

  return v_row;
end;
$$;

comment on function public.set_fee_rules is
  'Closes the current fee rule and inserts a new one. Never updates in place: '
  'the table is effective-dated so a past booking still resolves the rate it '
  'was actually priced with.';

revoke all on function public.set_fee_rules(int, int, text, uuid) from public, anon;
grant execute on function public.set_fee_rules(int, int, text, uuid) to authenticated;
