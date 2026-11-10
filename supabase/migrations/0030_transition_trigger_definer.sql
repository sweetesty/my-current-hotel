-- =============================================================================
-- 0030 — enforce_property_transition must not run as the caller
--
-- Found by verify-listing-edit.mjs: a host submitting a draft for review got
--
--     HTTP 403  permission denied for schema app
--
-- app.enforce_property_transition is SECURITY INVOKER, so its body runs as
-- `authenticated` — and `authenticated` has no USAGE on schema app. Its first
-- statement calls app.has_role(), which therefore cannot be reached.
--
-- Every other helper in the schema (has_role, is_admin, is_active,
-- can_manage_property) is already SECURITY DEFINER. This trigger was the one
-- exception, and nothing caught it because the trigger only fires on a status
-- CHANGE: ordinary edits never touch status, and every status change made so
-- far had been made by a migration or by the service role, which can enter the
-- schema freely.
--
-- THE CONSEQUENCE: no host could submit a listing for review. The moderation
-- queue would have stayed permanently empty, every new listing stuck in draft,
-- with the host told it had been submitted. Supply would simply never arrive.
--
-- SECURITY DEFINER is also the correct setting on its own merits: the trigger
-- decides whether the caller may approve or suspend a listing, and a function
-- that answers "is this person a moderator?" must read roles authoritatively
-- rather than through whatever the caller happens to be able to see.
-- =============================================================================

create or replace function app.enforce_property_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  is_moderator boolean := app.has_role('admin_moderator') or app.has_role('admin_super');
  legal boolean;
begin
  if new.status = old.status then
    return new;
  end if;

  legal := case old.status
    when 'draft'             then new.status in ('pending_review','archived')
    when 'pending_review'    then new.status in ('approved','changes_requested','draft')
    when 'changes_requested' then new.status in ('pending_review','draft','archived')
    when 'approved'          then new.status in ('published','unpublished','archived')
    when 'published'         then new.status in ('unpublished','suspended','archived')
    when 'unpublished'       then new.status in ('published','archived')
    when 'suspended'         then new.status in ('published','archived')
    when 'archived'          then false
    else false
  end;

  if not legal then
    raise exception 'illegal_property_transition: % -> %', old.status, new.status
      using errcode = '23514';
  end if;

  -- Only a moderator may approve, reject, or suspend. A host cannot shortcut
  -- review by writing 'approved' or 'published' straight onto their own row.
  if new.status in ('approved','changes_requested','suspended') and not is_moderator then
    raise exception 'moderation_requires_admin' using errcode = '42501';
  end if;

  if new.status = 'published' and old.status not in ('approved','unpublished','suspended') then
    raise exception 'listing_must_be_approved_before_publishing' using errcode = '42501';
  end if;

  if new.status = 'pending_review' then
    new.submitted_at := now();
  end if;

  if new.status in ('approved','changes_requested') then
    new.reviewed_at := now();
    new.reviewed_by := auth.uid();
  end if;

  if new.status = 'published' and old.published_at is null then
    new.published_at := now();
  end if;

  return new;
end;
$$;

comment on function app.enforce_property_transition is
  'Guards the listing status machine. SECURITY DEFINER: it must read roles '
  'authoritatively, and as INVOKER it could not even enter schema app, which '
  'made every host-initiated status change fail with a permissions error '
  'rather than a decision.';
