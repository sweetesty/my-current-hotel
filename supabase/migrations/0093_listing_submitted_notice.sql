-- =============================================================================
-- 0093 — A host hears nothing when their listing goes for review
--
-- Moderation already tells them the outcome: approving enqueues
-- listing_published, requesting changes and rejecting enqueue their own
-- events. The gap is the beginning. A host presses Submit at the end of
-- twelve steps and the screen simply changes — no email, no in-app notice,
-- nothing saying it arrived or how long a decision takes.
--
-- That silence is expensive at exactly the wrong moment: it is the point
-- where somebody has finished the work and has no idea whether it counted.
--
-- A trigger rather than a line in submitListingAction, for the reason 0075
-- gave: the status also reaches pending_review by other routes — a host
-- resubmitting after changes were requested, an admin moving it by hand —
-- and each of those deserves the same acknowledgement.
-- =============================================================================

create or replace function app.notify_listing_submitted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
begin
  if new.status <> 'pending_review' or old.status = 'pending_review' then
    return new;
  end if;

  select t.title into v_title
    from public.property_translations t
   where t.property_id = new.id
   order by (t.locale = 'en') desc
   limit 1;

  perform app.enqueue_notification(
    new.host_id,
    'listing_submitted',
    jsonb_build_object(
      'title', 'Your listing is with us for review',
      'body', format(
        '%s is in the queue. A person checks the photos, description and location against our standards — usually within 48 hours. Nothing goes live until that is done, and you will hear either way.',
        coalesce(v_title, 'Your listing')
      ),
      'link', format('/host/listings/%s', new.id),
      'icon', 'system'
    )
  );

  return new;
end;
$$;

drop trigger if exists notify_listing_submitted on public.properties;
create trigger notify_listing_submitted
  after update of status on public.properties
  for each row execute function app.notify_listing_submitted();

comment on function app.notify_listing_submitted is
  'Acknowledges a listing arriving for review. Moderation already announces '
  'the outcome; this covers the silence between submitting and hearing back.';
