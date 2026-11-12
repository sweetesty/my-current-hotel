-- =============================================================================
-- 0095 — A published listing whose photos were still invisible
--
-- property_photos.ph_read shows a photo publicly only when it is 'approved'
-- AND its property is published. Submitting a listing inserts photos as
-- 'pending', and approving the LISTING never touched them. So a listing could
-- be reviewed, approved and published while all six of its photos stayed
-- pending — published, on the home page, with nothing to look at.
--
-- The card then collapsed, because a gallery with no photos rendered nothing
-- and the "Instant book" badge fell onto the title. That overlap is what was
-- reported. It was the symptom.
--
-- RLS was correct throughout. Nothing leaked and nothing was lost; the photos
-- were simply never granted the status the policy asks for. This is the same
-- shape as the ownership bug in getMyProperties: a policy answered its own
-- question properly, and no code ever asked the other one.
--
-- A trigger, not a line in moderateListingAction, for the reason 0075 and
-- 0093 both gave: status also reaches 'published' by other routes.
--
-- WHAT THIS DOES NOT DO: it never un-rejects. A photo a moderator explicitly
-- rejected stays rejected, because that was a decision about that photo.
-- Only 'pending' is carried forward, on the ground that reviewing a listing
-- means having looked at its photos — that IS the review.
-- =============================================================================

create or replace function app.approve_photos_with_listing()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status <> 'published' or old.status = 'published' then
    return new;
  end if;

  update public.property_photos
     set moderation_status = 'approved'
   where property_id = new.id
     and moderation_status = 'pending';

  return new;
end;
$$;

drop trigger if exists approve_photos_with_listing on public.properties;
create trigger approve_photos_with_listing
  after update of status on public.properties
  for each row execute function app.approve_photos_with_listing();

comment on function app.approve_photos_with_listing is
  'Publishing a listing approves its still-pending photos. Rejected photos '
  'are left alone — that was a decision about the photo itself.';

-- -----------------------------------------------------------------------------
-- Every listing already published with photos nobody can see.
-- -----------------------------------------------------------------------------

update public.property_photos ph
   set moderation_status = 'approved'
  from public.properties p
 where p.id = ph.property_id
   and p.status = 'published'
   and ph.moderation_status = 'pending';
