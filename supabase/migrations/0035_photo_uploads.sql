-- =============================================================================
-- 0035 — Make property photos actually storable
--
-- The buckets and storage policies have existed since 0022 and nothing has
-- ever written to them: there is no upload anywhere in the codebase. The
-- onboarding wizard and the listing editor collect `photoCount: 8` — a NUMBER,
-- not files — so the step could report itself complete without a storage
-- layer behind it.
--
-- A listing with no photos is unsellable, so this is the gap that stops a host
-- acquiring a guest at all.
--
-- Three things were in the way of writing a row:
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. alt_text needed nothing.
--
-- It is NOT NULL, which looked like a problem — a row is written at upload
-- time, before the host has described anything — but it is jsonb DEFAULT '{}'
-- rather than text, because alt text is per-locale: {"en": "…", "fr": "…"}.
-- So an undescribed photo is already representable, and an ALTER here was
-- both wrong and unnecessary.
--
-- Recording it because the shape is not obvious from the column name, and the
-- application must write {"en": "…"} rather than a bare string.
-- -----------------------------------------------------------------------------
comment on column public.property_photos.alt_text is
  'Per-locale descriptions, e.g. {"en": "View from the balcony"}. Empty '
  'object means not yet described — the row exists from the moment the file '
  'is uploaded, which is before the host can describe it.';

-- -----------------------------------------------------------------------------
-- 2. Nothing kept sort_order sane.
--
-- Photos are reordered by dragging, which rewrites every row's position. A
-- unique constraint would make that impossible without a temporary gap, so the
-- index is non-unique and ordering is just advisory — but it must at least be
-- indexed, because every listing page reads photos in order.
-- -----------------------------------------------------------------------------
create index if not exists property_photos_order_idx
  on public.property_photos (property_id, sort_order);

-- -----------------------------------------------------------------------------
-- 3. Exactly one cover per property.
--
-- The cover is the single image in search results. Two covers means the
-- listing shows whichever row happens to come back first, which changes
-- between queries; zero covers means it shows nothing at all.
--
-- A partial unique index makes a second cover impossible, and the trigger
-- below makes zero covers impossible.
-- -----------------------------------------------------------------------------
create unique index if not exists property_photos_one_cover
  on public.property_photos (property_id) where is_cover;

create or replace function app.maintain_photo_cover()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    /**
     * Deleting the cover promotes the next photo.
     *
     * Without this, removing the cover leaves a published listing with no
     * image in search results — the listing is still live, still bookable,
     * and invisible to anyone scanning a results page.
     */
    if old.is_cover then
      update public.property_photos
         set is_cover = true
       where id = (
         select id from public.property_photos
          where property_id = old.property_id and id <> old.id
          order by sort_order, created_at
          limit 1
       );
    end if;
    return old;
  end if;

  -- The first photo of a property is its cover by default.
  if tg_op = 'INSERT' and not exists (
    select 1 from public.property_photos
     where property_id = new.property_id and is_cover and id <> new.id
  ) then
    new.is_cover := true;
  end if;

  return new;
end;
$$;

drop trigger if exists photo_cover_insert on public.property_photos;
create trigger photo_cover_insert
  before insert on public.property_photos
  for each row execute function app.maintain_photo_cover();

drop trigger if exists photo_cover_delete on public.property_photos;
create trigger photo_cover_delete
  after delete on public.property_photos
  for each row execute function app.maintain_photo_cover();

-- -----------------------------------------------------------------------------
-- Setting the cover, atomically.
--
-- Two statements — clear the old, set the new — would transiently violate the
-- unique index, so the order matters and both must be in one transaction.
-- -----------------------------------------------------------------------------
create or replace function public.set_photo_cover(p_photo_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_property uuid;
begin
  select property_id into v_property
  from public.property_photos where id = p_photo_id;

  if v_property is null then
    raise exception 'photo_not_found' using errcode = 'P0002';
  end if;

  if not app.can_manage_property(v_property, 'manage_listings') then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  -- Clear first. Reversing these two trips the one-cover index.
  update public.property_photos set is_cover = false
   where property_id = v_property and is_cover;

  update public.property_photos set is_cover = true
   where id = p_photo_id;
end;
$$;

revoke all on function public.set_photo_cover(uuid) from public, anon;
grant execute on function public.set_photo_cover(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Reordering, in one statement.
--
-- Takes the complete ordered list of photo ids. Positions are rewritten from
-- the array index, so a drag-and-drop is one call rather than N updates that
-- could half-apply and leave two photos claiming position 3.
-- -----------------------------------------------------------------------------
create or replace function public.reorder_photos(p_property_id uuid, p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.can_manage_property(p_property_id, 'manage_listings') then
    raise exception 'insufficient_privilege' using errcode = '42501';
  end if;

  update public.property_photos ph
     set sort_order = pos.ord
    from unnest(p_ids) with ordinality as pos(id, ord)
   where ph.id = pos.id
     -- Scoped to the property: an id from somebody else's listing in the
     -- array must not be repositioned just because the caller owns this one.
     and ph.property_id = p_property_id;
end;
$$;

revoke all on function public.reorder_photos(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_photos(uuid, uuid[]) to authenticated;

-- -----------------------------------------------------------------------------
-- Keep properties.photo_count honest.
--
-- Search and the readiness checks read it, and a count that drifts from
-- reality shows "12 photos" on a listing with three.
-- -----------------------------------------------------------------------------
create or replace function app.sync_photo_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_property uuid := coalesce(new.property_id, old.property_id);
begin
  update public.properties p
     set photo_count = (
       select count(*) from public.property_photos ph where ph.property_id = v_property
     )
   where p.id = v_property;
  return coalesce(new, old);
end;
$$;

drop trigger if exists photo_count_sync on public.property_photos;
create trigger photo_count_sync
  after insert or delete on public.property_photos
  for each row execute function app.sync_photo_count();

-- Bring existing rows into line with reality.
update public.properties p
   set photo_count = (
     select count(*) from public.property_photos ph where ph.property_id = p.id
   );
