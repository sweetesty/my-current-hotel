-- =============================================================================
-- 0059 — The sweeper expired a booking the guest had already paid for
--
-- Observed live: a guest completed payment at Paystack, the webhook could not
-- reach us, and expire_stale_holds() released the booking a few minutes later.
-- Paystack's own records said `success` for the full amount; ours said
-- `expired / requires_payment`.
--
-- That is the worst outcome this system can produce. The guest has been
-- charged, the room has gone back on sale, and nothing in the product knows
-- the two facts belong together. It is not a display bug — it is money taken
-- for a stay that no longer exists.
--
-- THE RACE
--
--     t+0    guest is sent to Paystack, payment row created
--     t+3m   guest finishes paying — Paystack has the money
--     t+?    webhook delayed, lost, or (in development) undeliverable
--     t+15m  hold lapses → sweeper expires the booking
--     later  webhook or verification arrives, too late
--
-- The old condition looked only at the clock:
--
--     where status = 'hold' and hold_expires_at < now()
--
-- A hold exists to stop a room being held indefinitely by somebody who walked
-- away. Somebody mid-payment has not walked away, and a payment attempt is the
-- evidence of that.
--
-- THE FIX: never expire a hold with a LIVE payment attempt against it.
--
-- A payment row in `requires_payment` or `processing` means the guest was sent
-- to the provider and we have not yet heard a final answer. Those bookings are
-- left alone for the sweeper's own grace window, after which they are expired
-- normally — so a genuinely abandoned checkout still releases its dates, just
-- not while the money may be in flight.
-- =============================================================================

create or replace function public.expire_stale_holds()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected integer;
begin
  with expired as (
    update public.bookings b
    set status = 'expired',
        cancellation_reason = 'Payment not completed before the hold expired'
    where b.status = 'hold'
      and b.hold_expires_at is not null
      and b.hold_expires_at < now()
      /**
       * Not while a payment may be in flight.
       *
       * `requires_payment` means we created the attempt and sent them to the
       * provider; `processing` means something is underway — a card in 3-D
       * Secure, or a bank transfer awaiting review. Neither is a guest who
       * walked away, and expiring them is how somebody ends up charged for a
       * room that was resold.
       *
       * A FAILED payment is not protective: that attempt is finished and the
       * dates should be released like any other abandoned checkout.
       */
      and not exists (
        select 1
          from public.payments p
         where p.booking_id = b.id
           and p.status in ('requires_payment', 'processing', 'requires_action')
           /**
            * A grace window, not indefinite protection.
            *
            * Without this, one abandoned checkout would hold a room forever:
            * the payment row sits at `requires_payment` and nothing ever
            * moves it. Two hours is comfortably longer than any real payment
            * — including a slow transfer review — and short enough that a
            * room is not lost for a night.
            */
           and p.created_at > now() - interval '2 hours'
      )
    returning 1
  )
  select count(*) into affected from expired;

  -- Request-to-book that the host never answered. Unchanged: no payment has
  -- been attempted on these, so there is nothing in flight to protect.
  update public.bookings
  set status = 'expired',
      cancellation_reason = 'The host did not respond within 24 hours'
  where status = 'pending_host'
    and host_respond_by is not null
    and host_respond_by < now();

  return affected;
end;
$$;

comment on function public.expire_stale_holds is
  'Releases dates held by abandoned checkouts. Skips any booking with a live '
  'payment attempt (requires_payment / processing / requires_action) from the '
  'last two hours — expiring one of those takes money for a room that has '
  'been resold.';

-- -----------------------------------------------------------------------------
-- Find the damage this has already done.
-- -----------------------------------------------------------------------------
/**
 * Expired bookings that have a payment attempt against them.
 *
 * A view rather than a one-off query: whether any exist is a question worth
 * being able to ask at any time, and each row is potentially somebody owed a
 * refund. Admin-only.
 */
create or replace view public.expired_with_payment_attempts as
select
  b.booking_ref,
  b.guest_id,
  b.total_minor,
  b.charge_currency,
  b.status,
  b.payment_status,
  p.provider,
  p.provider_reference,
  p.status as payment_attempt_status,
  p.created_at as payment_attempted_at,
  b.created_at as booked_at
from public.bookings b
join public.payments p on p.booking_id = b.id
where b.status = 'expired'
  and b.payment_status <> 'succeeded'
order by p.created_at desc;

comment on view public.expired_with_payment_attempts is
  'Bookings expired while a payment attempt existed. Each row needs checking '
  'against the provider: if the money was taken, the guest is owed a refund. '
  'Should be empty once 0059 is in place.';

revoke all on public.expired_with_payment_attempts from anon, authenticated;
grant select on public.expired_with_payment_attempts to service_role;
