-- =============================================================================
-- 0027 — enforce_review_eligibility must read bookings authoritatively
--
-- Found by verify-reviews.mjs. The stranger and forged-authorship cases were
-- both rejected, which is correct — but both rejected with `booking_not_found`
-- (HTTP 500), not with the authorship errors the trigger defines.
--
-- The reason: the trigger was INVOKER, so
--
--     select * into b from public.bookings where id = new.booking_id;
--
-- ran under the caller's RLS. A user who is not party to the booking cannot
-- see that row, so `not found` fired first and every check below it —
-- `author_did_not_stay_here`, `author_did_not_host_this_stay`, the completed
-- check, the 14-day window — was unreachable for exactly the user they exist
-- to stop.
--
-- The platform was not exposed: the row was still refused, and the RLS
-- WITH CHECK on reviews independently requires author_id = auth.uid(). But
-- the eligibility rules were resting entirely on bookings' RLS rather than
-- being enforced in their own right. Widen a booking policy for any unrelated
-- reason later and these rules change behaviour silently, with no test
-- touching reviews to notice.
--
-- SECURITY DEFINER makes the lookup authoritative, so the explicit checks do
-- the work they were written to do and refusals carry 42501 (403) instead of
-- an unhandled 500.
-- =============================================================================

create or replace function app.enforce_review_eligibility()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.bookings;
begin
  select * into b from public.bookings where id = new.booking_id;

  if not found then
    -- Now genuinely "no such booking" rather than "not visible to you".
    -- 42501 rather than P0002: to a caller who is not party to the stay,
    -- a missing booking and someone else's booking must be indistinguishable,
    -- or a reference can be probed to learn whether it is real.
    raise exception 'review_not_eligible' using errcode = '42501';
  end if;

  if b.status <> 'completed' then
    raise exception 'only_completed_stays_can_be_reviewed' using errcode = '42501';
  end if;

  if new.review_type = 'guest_to_host' and b.guest_id <> new.author_id then
    raise exception 'author_did_not_stay_here' using errcode = '42501';
  end if;

  if new.review_type = 'host_to_guest' and b.host_id <> new.author_id then
    raise exception 'author_did_not_host_this_stay' using errcode = '42501';
  end if;

  /**
   * The author must be the caller.
   *
   * Previously this was left entirely to the reviews_insert policy. That
   * policy still applies and is the primary control — but a SECURITY DEFINER
   * trigger that derives `subject_id` from a client-supplied `author_id`
   * should not depend on a separate object to establish that the two agree.
   */
  if new.author_id <> auth.uid() then
    raise exception 'author_is_not_the_caller' using errcode = '42501';
  end if;

  if now() > b.check_out + interval '14 days' then
    raise exception 'review_window_closed' using errcode = '42501';
  end if;

  -- Derived, never trusted from the client.
  new.property_id := b.property_id;
  new.subject_id  := case when new.review_type = 'guest_to_host' then b.host_id else b.guest_id end;
  new.status      := 'pending';
  new.published_at := null;

  return new;
end;
$$;

comment on function app.enforce_review_eligibility is
  'Gates review inserts: the stay must be completed, the author must have been '
  'party to it and must be the caller, and the 14-day window must be open. '
  'SECURITY DEFINER so the booking lookup does not depend on the caller being '
  'able to see the booking under RLS — otherwise every check here is '
  'unreachable for a stranger and the rules rest on another table''s policies.';
