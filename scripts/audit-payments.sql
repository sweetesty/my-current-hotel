-- A standing health check on money. Read-only; safe to run any time.
--
--   node scripts/db.mjs query "$(cat scripts/audit-payments.sql)"
--
-- Every row returned is a problem. An empty result is the pass condition.
with
/* 1. Lines a guest can add up must equal what they are charged. */
breakdown as (
  select b.booking_ref, 'itemised price does not sum to the total' as problem,
         format('lines %s vs total %s',
           coalesce((b.price_breakdown->>'subtotal')::bigint,0)
             - coalesce((b.price_breakdown->>'discounts')::bigint,0)
             + coalesce((b.price_breakdown->>'cleaning')::bigint,0)
             + coalesce((b.price_breakdown->>'extra_guest')::bigint,0)
             + coalesce((b.price_breakdown->>'service_fee')::bigint,0)
             + coalesce((b.price_breakdown->>'taxes')::bigint,0),
           b.total_minor) as detail
    from public.bookings b
   where b.price_breakdown->>'subtotal' is not null
     and (coalesce((b.price_breakdown->>'subtotal')::bigint,0)
          - coalesce((b.price_breakdown->>'discounts')::bigint,0)
          + coalesce((b.price_breakdown->>'cleaning')::bigint,0)
          + coalesce((b.price_breakdown->>'extra_guest')::bigint,0)
          + coalesce((b.price_breakdown->>'service_fee')::bigint,0)
          + coalesce((b.price_breakdown->>'taxes')::bigint,0)) <> b.total_minor
),

/* 2. Nobody may be charged more than their booking costs. */
overpaid as (
  select b.booking_ref, 'paid more than the booking total' as problem,
         format('paid %s vs total %s',
                sum(p.amount_minor), max(b.total_minor)) as detail
    from public.bookings b
    join public.payments p on p.booking_id = b.id and p.status = 'succeeded'
   group by b.booking_ref
  having sum(p.amount_minor) > max(b.total_minor)
),

/* 3. A booking marked paid must actually be covered by payments. */
underpaid as (
  select b.booking_ref, 'marked paid but payments do not cover the total' as problem,
         format('paid %s vs total %s',
                coalesce((select sum(p.amount_minor) from public.payments p
                           where p.booking_id = b.id and p.status = 'succeeded'), 0),
                b.total_minor) as detail
    from public.bookings b
   where b.payment_status = 'succeeded'
     and coalesce((select sum(p.amount_minor) from public.payments p
                    where p.booking_id = b.id and p.status = 'succeeded'), 0)
         + coalesce((select sum(r.amount_minor) from public.refunds r
                      where r.booking_id = b.id and r.status = 'succeeded'), 0)
         < b.total_minor
),

/* 4. Every booking's ledger entries must balance, per currency. */
ledger as (
  select b.booking_ref, 'ledger does not balance for this booking' as problem,
         format('debits %s vs credits %s %s',
           sum(e.amount_minor) filter (where e.direction = 'debit'),
           sum(e.amount_minor) filter (where e.direction = 'credit'),
           e.currency) as detail
    from public.ledger_entries e
    join public.bookings b on b.id = e.booking_id
   group by b.booking_ref, e.currency
  having coalesce(sum(e.amount_minor) filter (where e.direction = 'debit'), 0)
      <> coalesce(sum(e.amount_minor) filter (where e.direction = 'credit'), 0)
),

/* 5. A succeeded payment with no ledger entry is money we took and never booked. */
unledgered as (
  select b.booking_ref, 'succeeded payment with no ledger entry' as problem,
         p.provider_reference as detail
    from public.payments p
    join public.bookings b on b.id = p.booking_id
   where p.status = 'succeeded'
     and not exists (select 1 from public.ledger_entries e where e.payment_id = p.id)
),

/* 6. The host must be credited exactly what the booking says they are owed. */
host_credit as (
  select b.booking_ref, 'host credited something other than their payout' as problem,
         format('credited %s vs owed %s',
                coalesce(sum(e.amount_minor), 0), max(b.host_payout_minor)) as detail
    from public.bookings b
    join public.ledger_entries e on e.booking_id = b.id and e.direction = 'credit'
    join public.ledger_accounts a on a.id = e.account_id and a.account_type = 'host_payable'
   where b.payment_status = 'succeeded'
   group by b.booking_ref
  having coalesce(sum(e.amount_minor), 0) <> max(b.host_payout_minor)
)

select * from breakdown
union all select * from overpaid
union all select * from underpaid
union all select * from ledger
union all select * from unledgered
union all select * from host_credit
order by problem, booking_ref;
