-- =============================================================================
-- 0096 — An amenity the list does not have
--
-- The amenity list is a fixed taxonomy: 54 rows, curated, and mirrored in
-- code because search filters on it. That is right for filtering and wrong
-- for describing. A place can offer something real — a borehole, a prayer
-- room, a generator house, parking for a trailer — and the form has no way to
-- say so, and the host either leaves it out or buries it in the description
-- where nobody reads it.
--
-- NOT by letting hosts write into the taxonomy. A free-for-all there would
-- fill the search filters with one-off spellings of the same four things, and
-- the filters are the reason the taxonomy is curated at all.
--
-- So: a separate list, per property, free text, never filterable. It shows on
-- the listing under the curated amenities. If the same words keep appearing,
-- that is useful evidence for an admin to promote them into the taxonomy
-- properly, with an icon and a filter.
-- =============================================================================

create table if not exists public.property_custom_amenities (
  id          uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  label       text not null,
  created_at  timestamptz not null default now(),

  -- Short enough to read as a chip, long enough to be a real phrase.
  constraint property_custom_amenities_label_len
    check (char_length(btrim(label)) between 2 and 60),

  -- The same thing twice on one listing is a mistake, not a choice.
  constraint property_custom_amenities_unique
    unique (property_id, label)
);

create index if not exists property_custom_amenities_property_idx
  on public.property_custom_amenities (property_id);

alter table public.property_custom_amenities enable row level security;

/**
 * Readable wherever the listing itself is readable.
 *
 * Mirrors the shape used for photos: published listings are public, and the
 * host or an admin sees their own at any status. Writing is the host's, via
 * the same permission that governs the rest of the listing.
 */
create policy pca_read on public.property_custom_amenities
  for select using (
    exists (
      select 1 from public.properties p
       where p.id = property_id
         and p.status = 'published'
    )
    or app.can_manage_property(property_id)
    or app.is_admin()
  );

create policy pca_write on public.property_custom_amenities
  for all using (app.can_manage_property(property_id, 'manage_listings'))
  with check (app.can_manage_property(property_id, 'manage_listings'));

comment on table public.property_custom_amenities is
  'Free-text amenities a host added because the curated list had no word for '
  'them. Never filterable — the taxonomy stays curated so search keeps '
  'working. Repeated labels are evidence for promoting one into it.';
