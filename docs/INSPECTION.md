# Inspection log

Every problem reported since the site went live at `www.mycurrenthotel.com`,
in the order it was raised. Ticked items are fixed locally and build clean.

**Nothing has been pushed.** All of this is on your machine only, per "don't
push until I finish my whole inspection". Run `npm run dev` to test.

---

## Fixed

### Appearance

- [x] **"I'm seeing the theme as black and white, thought it was green and white"**
  Tailwind v4 generates utilities only from names declared in `@theme`. There
  was no `@theme` block, so `bg-brand`, `text-fg` and every other semantic
  class silently did not exist. Added `@theme inline` in `globals.css` mapping
  each token. CSS went 149,194 → 160,572 bytes.
  *Needed `rm -rf .next` — Turbopack had cached the old output and was
  producing byte-identical CSS.*

- [x] **"Default should start white"**
  `DEFAULT_THEME = "light"`, used by both the cookie reader and the server
  renderer so the first paint matches.

- [x] **"See how scattered this is"** — destination dropdown
  Fixed `w-[min(92vw,22rem)]` meant the panel ignored the field it belonged to
  and spilled past the homepage hero card. Width now follows the field.

### Sign-in and accounts

- [x] **"I tried to use Google to sign up for the first time, it acted like it
  worked but didn't"**
  The redirect allow list had the apex domain but not `www`. Supabase fell
  back to `site_url` — a Vercel preview URL — and set the cookie on the wrong
  host.

- [x] **"Another person's details are showing in my account"**
  **Root cause: the demo account switcher.** The sign-in page listed three
  real, email-confirmed Supabase accounts and filled the email on one click.
  Clicking *Guest* signed you in as Adaeze Okonkwo — a genuine seeded account,
  so you were seeing her details because you were her.

- [x] **"Remove all of the demo"**
  Panel, account list, `demoPassword` prop and the unused import all gone.
  Removed outright rather than hidden behind `NODE_ENV`: a panel that must not
  reach production is safest when it does not exist.

- [x] **"Why is email showing Pending, how will it be confirmed?"** — `0042`
  It never would have. `auth.users.email_confirmed_at` was `true` — Google
  confirms at sign-up, password signups confirm by clicking the link — but
  nothing copied it to `profiles.email_verified_at`, which is the column the
  badge reads. Every account on the platform showed Pending permanently with
  no action that could clear it. Added a trigger on `auth.users`, captured it
  at signup for OAuth (who arrive already confirmed, so an update trigger
  alone never fires), and backfilled.

- [x] **"This device — what device?"** — `0044`
  One hardcoded row reading `This device / Active —`. `auth.sessions` has had
  `user_agent` and `ip` all along; the auth schema just is not reachable
  through PostgREST. `public.my_sessions()` reaches it for the caller only —
  no user-id parameter, so it cannot be aimed at another account. The card now
  lists every live session with device, IP and last-seen, and marks the
  current one.

### Booking

- [x] **"A room type is showing but it's not letting me pay"**
- [x] **"It says could not hold the dates when the dates are very much free"**
- [x] **"Dates that are not free should be greyed out"**

  These three were one bug. `src/lib/availability.ts` never queried Postgres.
  It **invented** blocks from a seeded random number generator —

  ```js
  const seed   = seededRandom(`${unit.id}-blocks`);
  const offset = Math.floor(seed * 40) + 12 + i * 33 + unitIndex * 5;
  reason: i === 0 ? 'host_block' : 'maintenance'   // "Owner stay"
  ```

  — and looked the property up in the **fixture map**. So a real listing had
  no blocks at all, while a fixture listing showed an "Owner stay" no host
  ever created. The calendar and the Reserve button were describing a property
  that does not exist.

  `0043` moves the decision into the database, next to the exclusion
  constraint that actually arbitrates overlap. Two functions, both returning
  counts and dates and never a booking row, so a guest learns a room is taken
  without learning who took it.

  Verified against live data: a block on 2–5 Dec greys out exactly 2, 3 and 4
  (check-out is exclusive — leaving on a blocked morning is fine), an
  overlapping range reports 0 free, a clear range reports 1.

- [x] **Checkout prefilled with a stranger's name, email and phone**
  Same root cause as the account one — you were signed in as the demo guest.
  `/book` itself reads `requireMyProfile()` and was correct.

### Listing your property

- [x] **"I can't upload any pictures"** — `0041`
  The storage policy required `app.has_role('host')`. That role is granted by
  `become_host()`, which runs at **submit** — the end of a twelve-step wizard
  whose seventh step is photos. Every first-time host was refused at step
  seven. Nobody hit it in testing because the seeded host already had the
  role.

- [x] **Identity upload stuck on "Uploading…"** — `0040`
  `identity-docs` had INSERT, admin SELECT and admin DELETE policies — no
  UPDATE for anyone. The uploader passes `upsert: true` so a bad photograph
  can be retaken, and upsert needs UPDATE. Storage returned 403 and the
  component had no way to report it.

- [x] **"I never ticked this but they are ticked, it should go with the flow"**
  `EMPTY_DRAFT`'s defaults already satisfied the capacity and availability
  schemas, so steps counted as complete before they were opened. Added
  `visited` to the draft schema.

- [x] **"I pressed save and exit, it said draft saved but didn't exit"**
  It pushed to `/host/listings`, which is guarded by `requireHost` — and a
  first-time host has no host role yet, so the guard bounced them straight
  back into onboarding.

### Notifications and messages

- [x] **"I'm still seeing demo data in a new person's account"**
- [x] **"The demo data is supposed to be in the demo signed in"** — `0045`

  `/notifications` was a client component calling
  `notificationsFor(currentGuest.id)` — one hardcoded fixture person. A
  brand-new account was shown Adaeze's check-in reminder, her message from
  Fatima and her unread badge of 2. No query was ever scoped to the viewer.

  Now a server page reading `notification_outbox`, where RLS restricts rows to
  the recipient — so the scoping is the database's, not a `.eq()` that could
  be forgotten. `notification_outbox` also had no concept of *read*, so
  "Mark all read" only changed React state and the badge returned on refresh;
  `0045` adds `read_at` plus `mark_notifications_read()`, scoped to
  `auth.uid()` internally.

  Also fixed while in there: the Today / This week / Earlier headings were
  computed against a hardcoded `new Date("2026-11-02T12:00:00Z")`, so a
  notification from this morning filed itself under *Earlier*.

- [x] **Messages badge on a new account**
  `/messages` now reads `getMyThreads()` and a real unread count.

### Profile

- [x] **"Why is a country showing an icon instead of the actual country I'm in?"**
- [x] **"In fact, from the country I get to choose currency"**
- [x] **"The country does not determine — I only want to see hotels from Zanzibar"**

  `profiles.country_code` was null on every account; Google does not supply
  one and nothing ever asked. There was also no profile save action at all —
  the whole form ran on a `setTimeout` and reported "Profile updated" without
  writing anything, which is why the fields came back empty on reload.

  Added a Country picker and a Currency picker. Choosing a country *suggests*
  its currency and only moves it if you have not already picked one yourself —
  someone in Lagos who prefers dollars should not have that undone by filling
  in their country. The country sets display currency **only**; it never
  filters search, so you can sit in Nigeria and browse Zanzibar.

### Found while fixing the above

- [x] **Any signed-in user could award themselves verified status** — `0047`

  Not something you reported — it surfaced while checking that the new profile
  form could write what it needed.

  `profiles_update_self` is `using (id = auth.uid())`, which correctly answers
  *whose row may I edit* and says nothing about *which columns*. RLS cannot
  restrict columns; column privileges do, and `authenticated` held UPDATE on
  all 26 — including `identity_status`, `is_superhost`, `account_status`,
  `email_verified_at`, `phone_verified_at`, `deleted_at` and `member_since`.

  So this was enough to become a verified superhost:

  ```http
  PATCH /rest/v1/profiles?id=eq.<self>
  { "identity_status": "verified", "is_superhost": true }
  ```

  No server action needed — PostgREST exposes the table directly and the anon
  key is public by design. It also quietly defeated `0039`, which takes care
  that `submit_identity_verification()` never touches `identity_status` so
  only an admin reviewer can grant it.

  Fixed by revoking table-level UPDATE and re-granting column by column.
  Anything added to the table later is now non-writable until explicitly
  listed, which is the right default. A trigger also clears
  `phone_verified_at` when the number changes — changing your number is yours
  to do, asserting the new one is proven is not.

  Verified with `scripts/verify-profile-grants.mjs`, which signs in through
  the **anon key** — the same surface a browser has — and tries each
  privileged column separately. All seven refused with `permission denied`,
  the form's own fields still save, and the privileged values read back
  unchanged. 9/9.

### Uploads

- [x] **Profile photo did nothing** — the button opened a toast reading
  "Uploads connect once Supabase Storage is wired up". Storage *was* wired up:
  the `avatars` bucket existed with all four policies and
  `profiles.avatar_path` was there to hold the result. Only the UI was
  missing, so every account kept the default silhouette while the card above
  it explained that a clear face photo helps hosts accept requests.

  Built it: browser → Storage directly (a Server Action body is capped at 1MB,
  a phone photo is larger), re-encoded through a canvas to strip EXIF, a fresh
  filename per upload so the new photo appears immediately, and the previous
  file deleted once the profile no longer points at it.

- [x] **Preview the identity document after upload** — the bucket is
  deliberately write-only for its owner, so the preview comes from the local
  `File` rather than from storage, and only after the upload succeeds. PDFs
  get a document mark and filename instead of a broken image frame. Blob URLs
  are revoked on replace and unmount.

- [x] **"Attachments open once the storage bucket is connected"** — removed
  the paperclip rather than leaving it lying. There is no attachments table
  and no bucket; the feature is unbuilt, not half-built. It also needs a
  decision first: message bodies are redacted server-side (0028) to stop
  contact details moving off-platform before a booking is confirmed, and an
  image walks straight past that — a phone number in a photograph is not
  something a regex sees.

### Found while fixing the uploads

- [x] **`Failed to construct 'URL': Invalid URL` on every signed-in page**
  `avatar_path` holds a *path*, and the query layer mapped it straight to
  `avatarUrl`. While every account had a null avatar nobody noticed; the first
  successful upload broke every page that renders the header. Added
  `lib/storage.ts` to build the public URL — and to pass absolute URLs
  through untouched, which the seeded profiles rely on.

- [x] **An empty `src` was passed to `next/image`** — which makes the browser
  re-request the whole page as an image. `SafeImage` now treats a missing
  source as a failure rather than handing it on.

- [x] **A new photo still showed the broken-image fallback**
  `SafeImage` latched `failed` for the life of the component, so once a
  brand-new account had rendered without an avatar, uploading one left the
  placeholder sitting there despite the toast saying "Photo updated". It now
  gives a changed `src` a fresh chance.

- [x] **"That photo could not be processed"** — `prepareImage` enforces a
  1024px minimum edge, which is right for listing photography and wrong for an
  avatar rendered at 96px, so ordinary profile pictures were refused. The
  minimum is now a parameter (128px for avatars), and the handler reports
  *which* thing failed rather than one generic line.

### Badges

- [x] **"Messages 1 · Notifications 2" on a brand-new account, everywhere**
  Fixing `/messages` and `/notifications` did not touch these, because the
  badges never read from those pages — `guest-nav.ts` and `mobile-tabs.ts`
  computed them from the fixture modules, so one hardcoded person's figures
  followed every real account around the app. Counts are passed in now, and
  omitting one renders no badge rather than somebody else's.

- [x] **The Phone badge said "Verified" for any number typed in**
  It read `user.phone ? Verified : "Not added"`, so entering any string at all
  awarded a verification nobody had earned — and that badge exists precisely
  so a host can tell the difference. Now three states, reading
  `phone_verified_at`, which `0047`'s trigger clears whenever the number
  changes.

- [x] **The Email badge never went green even after `0042`**
  `0042` fixed the database; `profiles.ts` never read `email_verified_at` into
  the object, so the badge saw `undefined` either way. A column being correct
  in Postgres and a screen being correct are two separate claims.

  Proven in both directions by `scripts/verify-email-badge.mjs` on a throwaway
  account: an unconfirmed signup leaves it null and renders **Pending**;
  confirming the address fires the trigger and renders **Verified**. The first
  assertion is the one that matters — a hardcoded green badge passes the
  second one happily.

---

## Not done yet
  The bucket is deliberately write-only: the owner can upload and replace but
  not read back, which is what makes it safe for a passport scan. The preview
  has to come from the local `File` object before upload, not from storage.

- [ ] **"Are you not meant to find places close to me?"**
  Geolocation is not implemented at all.

- [ ] **Demo accounts in the database** — *deferred at your request*
  `admin@demo.mycurrenthotel.com` is the **only** account on the platform
  holding `admin_super`. Deleting it removes your own access to `/admin` with
  nothing to replace it, so it needs a decision first: promote your own
  account and then delete all three, or keep it and rotate its password.

- [ ] **Routes still reading fixtures**
  `trips/[ref]` and its cancel / change / review screens, `wishlists` ×3,
  `messages/[threadId]`, `messages/new`, `reviews`, `hosts/[hostId]`,
  `bookings/[ref]/receipt`, `sitemap`, `admin/analytics`, `admin/config` ×4.

- [ ] **Forms still simulating with `setTimeout`**
  `account-overview`, `account-preferences`, `account-privacy`,
  `host-settings`, `admin/config`, `wishlists/new`.
  `account-notifications` has its server action written but is not wired up.
  (`mfa-enrol`'s timer is only a copy-to-clipboard reset — that one is fine.)

---

## Still for you to do outside the code

- Publish the Google OAuth app out of Testing
- Add `https://www.mycurrenthotel.com` to Google's authorised JS origins
- Set the Paystack webhook URL
- **Rotate the Supabase access token** `sbp_fc99…a738f` — it was printed in
  session output and is account-wide
