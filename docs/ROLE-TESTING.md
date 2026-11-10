# Testing roles, permissions and RLS

How to seed the three demo accounts and verify, by hand, that each role can do
exactly what it should and nothing more.

**No password appears in this repository.** Everything below reads
`SEED_DEMO_PASSWORD` from `.env.local`, which is gitignored. Never run the seed
against production.

---

## 1. Start a local stack

```bash
supabase start                 # Postgres, Auth, Storage, Studio
supabase db reset              # applies every migration in order, then seed.sql
npm run dev
```

`db reset` runs `supabase/migrations/*.sql` in filename order:

| File | What it creates |
|---|---|
| `0001_extensions_enums.sql` | Extensions (incl. **btree_gist**, required by the booking constraint) and all enums |
| `0002_identity.sql` | `profiles`, `user_roles`, `audit_log`, RLS helpers, signup trigger, JWT role hook |
| `0003_catalog.sql` | Markets, taxonomy, properties → units → instances, calendar, status machine |
| `0004_booking_engine.sql` | Quotes, bookings, **exclusion constraint**, transition guard, `create_booking_hold()` |
| `0005_money.sql` | Payments, refunds, double-entry ledger, payouts, disputes |
| `0006_social.sql` | Reviews (double-blind), messaging with redaction, notifications, wishlists |
| `0007_rls.sql` | Every policy. **This is the security boundary.** |

---

## 2. Register the JWT role hook

Roles are mirrored into the access token so policies can read them without a
subquery per row. Without this hook, `app.roles()` returns empty and **every
role-gated policy denies** — which looks like "nothing works" rather than a
security hole, by design.

**Local** — in `supabase/config.toml`:

```toml
[auth.hook.custom_access_token]
enabled = true
uri = "pg-functions://postgres/app/custom_access_token"
```

**Hosted** — Dashboard → Authentication → Hooks → Customize Access Token →
select `app.custom_access_token`.

Verify after signing in:

```sql
select auth.jwt() -> 'app_roles';   -- expect ["guest"] or ["guest","host"]
```

---

## 3. Seed the demo accounts

```bash
npm run seed            # reads SEED_* from .env.local
```

| Account | Email | Roles | Lands on |
|---|---|---|---|
| Guest | `guest@demo.mycurrenthotel.com` | `guest` | `/trips` |
| Host | `host@demo.mycurrenthotel.com` | `guest`, `host` | `/host` |
| Admin | `admin@demo.mycurrenthotel.com` | `guest`, `admin_super` | `/admin` |

All three share `SEED_DEMO_PASSWORD`. The sign-in page has one-click fills for
them in development.

Note the host has **both** `guest` and `host`. Roles are additive on one
identity — the same person books trips and hosts them, which is the normal case
and the reason roles live in a join table rather than a column.

---

## 4. Automated tests (run these first)

```bash
supabase test db
```

34 assertions in `supabase/tests/rls.test.sql`, each policy tested in **both**
directions. A test proving an owner can read their own row proves nothing; the
assertion that matters is that somebody else cannot.

This is a blocking CI gate. If it fails, the build fails.

---

## 5. Manual verification

### 5.1 Guest cannot reach another guest's data

Sign in as the guest, then in Studio's SQL editor with the guest's JWT:

```sql
select count(*) from bookings;             -- only their own
select count(*) from bookings where guest_id <> auth.uid();   -- expect 0
select count(*) from ledger_entries;       -- expect 0
```

In the browser, open another guest's booking reference directly:

```
/trips/MCH-4F9-3KD2
```

**Expect 404, not 403.** A 403 would confirm the reference exists. Guessable
identifiers must not leak existence through the error code.

### 5.2 Guest cannot escalate to admin

```sql
insert into user_roles (user_id, role) values (auth.uid(), 'admin_super');
-- expect: new row violates row-level security policy

select app.grant_role(auth.uid(), 'admin_super');
-- expect: insufficient_privilege (42501)
```

`user_roles` has **no** INSERT/UPDATE/DELETE policy for anyone. The only way in
is `app.grant_role()`, which refuses admin grants unless the caller already
holds `admin_super`, and writes an audit row either way.

### 5.3 Guest cannot alter what they owe

```sql
update bookings set total_minor = 1 where guest_id = auth.uid();
-- expect: financial_columns_are_immutable (42501)

update bookings set payment_status = 'succeeded' where guest_id = auth.uid();
-- expect: financial_columns_are_immutable (42501)
```

RLS decides *who* may update a booking. The `bookings_transition_guard` trigger
decides *what* they may change. Both are needed: RLS cannot express column-level
write rules.

### 5.4 Host isolation

Sign in as the host:

```sql
select count(*) from properties where host_id <> auth.uid() and status <> 'published';
-- expect 0

update properties set status = 'unpublished'
where host_id <> auth.uid();
-- expect 0 rows affected, silently — RLS filters it out of the UPDATE's scope
```

### 5.5 A host cannot publish without review

```sql
update properties set status = 'published'
where host_id = auth.uid() and status = 'draft';
-- expect: listing_must_be_approved_before_publishing

update properties set status = 'approved' where host_id = auth.uid();
-- expect: moderation_requires_admin (42501)

update properties set status = 'pending_review' where host_id = auth.uid();
-- expect: succeeds — submitting for review is the host's to do
```

### 5.6 A host cannot pay themselves

```sql
insert into payouts (reference, host_id, amount_minor, currency, scheduled_for)
values ('PO-TEST-1', auth.uid(), 99999999, 'NGN', now());
-- expect: violates row-level security policy
```

No money table grants INSERT or UPDATE to `authenticated`, at all. Every
monetary write happens in an Edge Function under the service role, after a
signed webhook has been verified.

### 5.7 Exact address is gated

As a guest with **no** booking at a property:

```sql
select public.get_exact_location('<property_id>');
-- expect: exact_location_not_available (42501)
```

As a guest with a confirmed booking more than 48 hours out: same error. Inside
48 hours: returns the address. The UI mirrors this with a lock on the trip page.

### 5.8 Double booking is impossible

The one that matters. Two terminals, same room, overlapping dates:

```sql
-- Terminal A
begin;
select * from create_booking_hold('<quote_id>', 'key-a');

-- Terminal B, before A commits
begin;
select * from create_booking_hold('<quote_id_overlapping>', 'key-b');
```

Exactly one succeeds. The other raises `dates_unavailable`. The guarantee is the
GiST exclusion constraint, not application code — it holds no matter how many
app servers are running.

Check the half-open boundary too: a stay ending on the 14th must **not** block
one starting on the 14th. `daterange(..., '[)')` handles this; doing it by hand
in application code is a classic off-by-one.

### 5.9 Contact details are masked before booking

Message a host from an enquiry thread (no booking):

```
Call me on 0803 123 4567 or email me at test@example.com
```

The thread renders:

```
Call me on [phone number hidden] or email me at [email hidden]
```

```sql
select body from messages where id = '<id>';
-- expect: permission denied for column body
select public.read_message_raw('<id>');
-- expect: insufficient_privilege unless you are a moderator
```

The raw text is retained for trust-and-safety review and the message is flagged,
but only `admin_moderator`+ can read it. Off-platform bookings have no refund
guarantee, no damage cover and no dispute process — this is the main fraud
vector and the main guest-harm vector at once.

### 5.10 Only completed stays can be reviewed

```sql
insert into reviews (booking_id, author_id, review_type, rating_overall, body)
values ('<a booking you were not on>', auth.uid(), 'guest_to_host', 1, 'Twenty plus characters.');
-- expect: author_did_not_stay_here (42501)
```

A confirmed-but-not-completed booking raises
`only_completed_stays_can_be_reviewed`. That single rule is the difference
between a trustworthy rating and an open comment box.

### 5.11 Admin access and its limits

Sign in as admin. `/admin` loads; the approval queue shows the pending listing.
Then:

```sql
delete from audit_log;
-- expect: violates row-level security policy

update audit_log set summary = 'nothing happened';
-- expect: violates row-level security policy
```

There is no UPDATE or DELETE policy on `audit_log` for **any** role, including
`admin_super`. An audit trail an administrator can edit is not an audit trail.

### 5.12 Suspended accounts

```sql
update profiles set account_status = 'suspended' where id = '<guest id>';
```

Sign in as that guest and try to book. `app.is_active()` is false, so
`create_booking_hold()` raises `account_not_active` and the messaging INSERT
policy rejects new messages. Reading existing data still works — suspension
stops you acting, it does not delete your records.

---

## 6. Things deliberately NOT relied on

Each of these improves the experience. None is the boundary.

- Client-side route guards
- Hidden UI elements
- `middleware.ts` role checks
- Unguessable UUIDs on their own
- The correctness of any single server action

The boundary is RLS, plus the column-level triggers in `0004` and `0003`.

**The test for whether this is right:** delete every line of application
authorization code. The app should become *unusable*, not *insecure*.

---

## 7. Troubleshooting

| Symptom | Cause |
|---|---|
| Every query returns 0 rows after sign-in | JWT hook not registered — `app.roles()` is empty, so role-gated policies deny |
| `infinite recursion detected in policy` (42P17) | A helper lost `SECURITY DEFINER`. The policy is subquerying a table whose own policy subqueries back |
| `must be owner of table` on migrate | Running as `anon`; use the service role or `psql` as `postgres` |
| Booking insert fails with 23P01 unexpectedly | Expired holds not swept. Run `select expire_stale_holds();` — the cron job should do this every minute |
| `btree_gist` errors on `0004` | `0001` did not run. The exclusion constraint cannot be created without it |
