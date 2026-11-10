# Perch — Design System

The visual foundation. Every component in `src/components/ui` implements this spec; nothing in a feature component invents its own spacing, colour or radius.

---

## 1. Design principles

1. **Trust is the product.** Travel is a high-anxiety, high-value purchase made by people who cannot inspect what they're buying. Every screen answers: *is this real, what exactly will I pay, and what happens if it goes wrong?* Prices are always complete. Policies are always visible before commitment. Nothing is hidden behind a hover.
2. **Photography leads, chrome recedes.** The UI is a neutral frame. Colour is used for meaning — availability, price, state, action — never for decoration.
3. **Density follows role.** Guests get generous, calm, image-forward layouts. Hosts and admins get compact, scannable, keyboard-driven tables and calendars. Same tokens, different density scale.
4. **Motion confirms, never entertains.** 150–250ms, ease-out, opacity and small transforms only. Everything respects `prefers-reduced-motion`.
5. **Every state is designed.** Loading, empty, error, partial, offline and success are first-class layouts, not afterthoughts.

---

## 2. Colour

Defined as CSS custom properties on `:root`, overridden under `.dark`. Tailwind v4 consumes them via `@theme inline`.

### Brand
| Token | Light | Dark | Use |
|---|---|---|---|
| `--brand-50 … --brand-950` | green ramp | same ramp | Primary actions, links, focus |
| `--brand` | `#1F5E4B` | `#4FA183` | Primary |
| `--brand-fg` | `#FFFFFF` | `#07140F` | Text on primary |
| `--accent` | `#E8A33D` | `#F0B55F` | Ratings, highlights, host CTAs |

Deep green reads as considered and trustworthy without borrowing Booking blue or Airbnb coral. Amber carries ratings and "deal" signals — warm, legible on both themes, and distinct from the semantic warning tone.

### Neutrals
A 12-step ramp (`--neutral-0` → `--neutral-1000`) mapped to semantic surface tokens so dark mode is a token swap, never a per-component override:

`--bg`, `--bg-subtle`, `--bg-muted`, `--surface`, `--surface-raised`, `--surface-overlay`, `--border`, `--border-strong`, `--fg`, `--fg-muted`, `--fg-subtle`, `--fg-on-image`.

### Semantic
| Token | Light | Meaning |
|---|---|---|
| `--success` | `#2E7D52` | Confirmed, paid, available, verified |
| `--warning` | `#B8720E` | Pending, expiring, action needed |
| `--danger` | `#B3261E` | Cancelled, failed, destructive |
| `--info` | `#2B5C8A` | Neutral system information |

Each has `-bg` (tinted surface) and `-fg` (accessible text) variants. **Status is never conveyed by colour alone** — every badge pairs colour with an icon and a text label.

### Contrast
All text meets WCAG 2.2 AA (4.5:1 body, 3:1 large). Interactive borders and focus rings meet 3:1 against adjacent surfaces. The palette is validated in both themes by an automated contrast test in CI.

---

## 3. Typography

| Role | Family | Notes |
|---|---|---|
| Display / headings | **Inter Tight** (variable) | Tight tracking at large sizes |
| Body / UI | **Inter** (variable) | `font-feature-settings: 'cv05','ss03'` for a less geometric `l`/`a` |
| Numeric | Inter with `tabular-nums` | Mandatory in prices, calendars, tables, ledgers |

Scale (fluid via `clamp()` between 360px and 1440px):

| Token | Size | Line | Weight | Use |
|---|---|---|---|---|
| `display-1` | 44 → 68 | 1.05 | 600 | Home hero |
| `display-2` | 34 → 48 | 1.1 | 600 | Page heroes |
| `h1` | 28 → 36 | 1.15 | 600 | Page titles |
| `h2` | 22 → 26 | 1.25 | 600 | Section headings |
| `h3` | 18 → 20 | 1.3 | 600 | Card titles |
| `body-lg` | 17 | 1.6 | 400 | Listing descriptions |
| `body` | 15 | 1.6 | 400 | Default |
| `body-sm` | 13.5 | 1.5 | 400 | Secondary |
| `caption` | 12 | 1.4 | 500 | Labels, metadata |
| `overline` | 11 | 1.3 | 600, `0.06em` | Section eyebrows |

Measure capped at `65ch` for prose. Headings never exceed `20ch` on display sizes.

---

## 4. Space, radius, elevation

**Space** — 4px base: `0.5 1 1.5 2 3 4 5 6 8 10 12 16 20 24` (×4px). Section rhythm: 64px mobile, 96px desktop. Card padding 16/20/24 by density.

**Radius** — `sm 6`, `md 10`, `lg 14`, `xl 20`, `2xl 28`, `full`. Images use `lg`; cards `xl`; modals `2xl`; inputs `md`; pills `full`.

**Elevation** — four levels only, all low-contrast and warm-tinted rather than pure black, which is what makes shadows read as premium rather than cheap:

```css
--shadow-1: 0 1px 2px rgb(16 24 20 / .04), 0 1px 3px rgb(16 24 20 / .06);
--shadow-2: 0 2px 4px rgb(16 24 20 / .04), 0 4px 12px rgb(16 24 20 / .08);
--shadow-3: 0 4px 8px rgb(16 24 20 / .05), 0 12px 28px rgb(16 24 20 / .10);
--shadow-4: 0 8px 16px rgb(16 24 20 / .06), 0 24px 56px rgb(16 24 20 / .14);
```

In dark mode shadows are replaced by a raised surface tone plus a hairline top border — shadows are nearly invisible on dark backgrounds, and faking them with heavier black produces mud.

Cards sit at `shadow-1` and lift to `shadow-2` on hover with a 1px translate. Dropdowns `shadow-3`. Modals and the search overlay `shadow-4`.

---

## 5. Layout

| Breakpoint | Width | Columns | Gutter |
|---|---|---|---|
| `xs` 0–479 | fluid | 4 | 16 |
| `sm` 480–767 | fluid | 4 | 20 |
| `md` 768–1023 | fluid | 8 | 24 |
| `lg` 1024–1279 | 1024 | 12 | 24 |
| `xl` 1280–1535 | 1200 | 12 | 32 |
| `2xl` 1536+ | 1320 | 12 | 32 |

Key layouts:
- **Search results**: single column + bottom-sheet map (mobile) → list + sticky map pane 58/42 (`lg`+).
- **Listing detail**: stacked (mobile) → content + sticky booking card 2fr/1fr (`lg`+), card pinned below the gallery and released at the footer.
- **Dashboards**: bottom tab bar (mobile) → collapsible 264px sidebar (`lg`+), content max 1320px.
- **Checkout**: single column (mobile) → form + sticky order summary 3fr/2fr (`md`+).

Safe-area insets respected on iOS. Mobile sticky action bars sit above the home indicator.

---

## 6. Component inventory

**Primitives** — Button (primary/secondary/ghost/danger/link × sm/md/lg, loading + disabled states), IconButton, Input, Textarea, Select, Combobox, Checkbox, Radio, Switch, Slider, RangeSlider, DatePicker, DateRangePicker, Stepper, FileDrop, Badge, Chip/FilterPill, Avatar, AvatarGroup, Tooltip, Popover, Dropdown, Dialog, Sheet, Drawer, Tabs, Accordion, Breadcrumb, Pagination, Progress, Meter, Rating, Toast, Banner/Alert, Skeleton, Spinner, Divider, Card, Table, DataTable, StatTile, Timeline, Stepper/Wizard, EmptyState, ErrorState, CommandPalette.

**Domain** — SearchBar (destination + dates + guests), DestinationCombobox, GuestRoomSelector, FilterPanel, FilterBar, SortMenu, PropertyCard (+ embla gallery, wishlist toggle), PropertyCardSkeleton, MapPane, MapMarker/PriceMarker, Gallery, GalleryLightbox, AmenityGrid, HostCard, ReviewSummary, ReviewCard, RatingBreakdown, AvailabilityCalendar, PriceBreakdown, BookingCard, CheckoutSummary, PaymentForm, BookingStatusBadge, TripCard, MessageThread, MessageComposer, NotificationItem, WishlistCard, EarningsChart, OccupancyChart, CalendarGrid (host), ReservationTable, PayoutTable, ApprovalQueueItem, ModerationPanel, AuditEntry, StatCard, KpiRow.

**Accessibility baseline** — all interactive components built on Radix primitives: real focus management, `aria-*` wiring, Escape/arrow-key handling, focus trapping in dialogs, and a visible `2px` brand focus ring with `2px` offset on every focusable element. Minimum 44×44px touch targets. Live regions for toasts, search result counts and form errors. Full keyboard operation of the date picker, calendar grid and command palette.

---

## 7. State patterns

- **Skeleton** — structural placeholders matching final geometry exactly (prevents CLS), with a 1.4s shimmer suppressed under `prefers-reduced-motion`. Used for search results, listing detail, dashboard tables and charts.
- **Empty** — illustration + heading + one sentence of explanation + a primary action. Never a bare "No results." Search-empty offers concrete recovery: widen dates, clear the most restrictive filter, or nearby alternatives.
- **Error** — what failed, whether it's the user's or ours, what to do next, a retry affordance, and a support reference ID.
- **Success** — inline confirmation for small actions, toast for background actions, full-page confirmation for bookings. Toasts are 5s, dismissible, stacked max 3, and announced politely.
- **Loading on action** — buttons enter a spinner state that preserves their width to avoid layout shift.
- **Optimistic** — wishlist toggles, calendar blocks and message sends apply immediately and reconcile, with a rollback toast on failure.

---

## 8. Motion

| Interaction | Duration | Easing |
|---|---|---|
| Hover / focus | 120ms | `ease-out` |
| Card lift | 180ms | `cubic-bezier(.2,.8,.2,1)` |
| Dropdown / popover | 160ms | `ease-out` |
| Dialog / sheet | 240ms | `cubic-bezier(.16,1,.3,1)` |
| Page transition | 200ms | `ease-out`, opacity only |
| Skeleton shimmer | 1400ms | `linear`, infinite |

No parallax, no scroll-jacking, no auto-playing carousels. Gallery transitions are user-driven. Everything above collapses to an instant opacity change under `prefers-reduced-motion: reduce`.

---

## 9. Imagery

- Aspect ratios: hero `16:9`, card `4:3`, gallery primary `3:2`, avatar `1:1`, destination tile `3:4`.
- Always `next/image` with explicit dimensions, `sizes`, blur placeholder from stored `blurhash`, `priority` only on the LCP image.
- Meaningful `alt` text per locale from `property_photos.alt_text`; decorative images get `alt=""`.
- A subtle bottom gradient scrim on any image carrying overlaid text, guaranteeing contrast regardless of the photo.
- Sample/demo imagery is sourced from Unsplash under its licence with attribution recorded in `src/lib/data/photo-credits.ts`. No Booking.com or Airbnb assets, anywhere.
