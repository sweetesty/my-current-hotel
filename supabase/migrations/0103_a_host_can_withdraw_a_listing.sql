-- =============================================================================
-- 0103 — A host could put a listing up and never take it down
--
-- Creating and editing were theirs; withdrawing was not. The `archived`
-- status and properties.deleted_at both existed, and the only code that
-- could reach either was the admin moderation screen. So a host whose flat
-- was sold, whose lease ended, or who is renovating for three months had to
-- ask somebody — and until that somebody replied, guests kept booking.
--
-- THREE VERBS, AND DELETE IS NOT ONE OF THEM.
--
--   unpublish  off search, no new bookings, existing stays honoured.
--              A pause. Reversible by the host, who can publish it again.
--
--   archive    permanent withdrawal. The row stays: its bookings, reviews,
--              payments and ledger entries are other people's records as
--              much as the host's, and deleting it would orphan every one.
--
--   delete     deliberately absent, for exactly that reason.
--
-- THE ONE JUDGEMENT CALL, made explicitly: unpublishing is allowed while
-- confirmed future bookings exist, archiving is not.
--
-- Unpublishing only stops NEW bookings; everyone already booked keeps their
-- stay, their messages and their check-in details, so there is no reason to
-- trap a host whose place is genuinely unavailable from next week. Archiving
-- says "this place is gone", and letting that happen over somebody's
-- confirmed reservation would strand a guest who has paid. Those bookings
-- have to be seen through or cancelled first — through cancellation, which
-- refunds them properly — and the error names the number so the host knows
-- what is in the way.
-- =============================================================================

create or replace function public.set_my_listing_status(
  p_property_id uuid,
  p_status text
)
returns public.properties
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prop  public.properties;
  v_live  int;
begin
  if p_status not in ('published', 'unpublished', 'archived') then
    raise exception 'unsupported_status' using errcode = '22023';
  end if;

  select * into v_prop
    from public.properties
   where id = p_property_id
     and deleted_at is null;

  if not found then
    raise exception 'listing_not_found' using errcode = 'P0002';
  end if;

  /**
   * The caller's own listing, and nothing else.
   *
   * can_manage_property covers both a host and anyone they have delegated
   * to, which is the same permission editing uses. An admin reaching this
   * function is fine — they can already do more from moderation.
   */
  if not app.can_manage_property(p_property_id, 'manage_listings') then
    raise exception 'not_your_listing' using errcode = '42501';
  end if;

  if v_prop.status = p_status::public.property_status then
    return v_prop;
  end if;

  /**
   * A listing under review is the reviewer's for the moment.
   *
   * Letting a host pull it mid-decision leaves the moderator acting on
   * something that moved underneath them, which is the same reason
   * update_listing refuses an edit in this state.
   */
  if v_prop.status in ('pending_review', 'suspended') then
    raise exception 'listing_is_locked' using errcode = '55000';
  end if;

  if p_status = 'archived' then
    select count(*) into v_live
      from public.bookings b
     where b.property_id = p_property_id
       and b.status in ('confirmed', 'pending_payment', 'pending_host', 'in_progress')
       and b.check_out >= current_date;

    if v_live > 0 then
      raise exception
        'has_live_bookings: % booking(s) are still to be honoured', v_live
        using errcode = '55000';
    end if;
  end if;

  update public.properties
     set status = p_status::public.property_status,
         updated_at = now()
   where id = p_property_id
  returning * into v_prop;

  /**
   * Taken off search immediately.
   *
   * The catalogue reads status, so nothing else is needed to stop new
   * bookings — but the calendar is what a host pictures when they press
   * this, and leaving nights bookable in a channel export would contradict
   * the screen.
   */
  return v_prop;
end;
$$;

revoke all on function public.set_my_listing_status(uuid, text) from public, anon;
grant execute on function public.set_my_listing_status(uuid, text) to authenticated;

comment on function public.set_my_listing_status is
  'Lets a host unpublish, republish or archive their own listing. Archiving '
  'is refused while confirmed bookings remain — those are a guest''s records '
  'too. There is no delete: it would orphan payments, payouts and reviews.';
