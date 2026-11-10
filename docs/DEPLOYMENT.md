# Deployment

Why the deployment config looks the way it does. These notes lived as `"//"`
keys inside `vercel.json` until Vercel's schema validation rejected them —
**JSON has no comments, and Vercel validates strictly**:

```
The `vercel.json` schema validation failed: should NOT have additional
property `//regions`
```

The explanations matter more than their location, so they are here.

---

## Region: `fra1` (Frankfurt)

The closest Vercel region to Nigeria that has a Supabase EU region alongside
it.

Keeping compute and database in the **same** region matters far more than
either one's distance to the user. A single page render makes several round
trips to Postgres — the listing, its photos, its units, the availability
check — so a 90ms gap between Vercel and Supabase is paid four or five times
per page, while the user's distance to Vercel is paid once and absorbed by
the CDN for anything static.

If Supabase ever offers an African region, move both together. Moving one
without the other is worse than leaving both where they are.

## Function timeouts

**`api/webhooks/paystack` — 30s.** It verifies a signature, re-verifies the
transaction against Paystack's API, then runs the settlement RPC. Three
network hops; the 10s default leaves no headroom, and a webhook that times
out is a payment the platform has taken and not recorded.

**`api/payments/initialize` — 20s.** One call out to Paystack plus a quote
re-validation.

## Cron schedules

| Path | Schedule | Why |
|---|---|---|
| `expire-holds` | every 5 min | **Belt and braces.** The authoritative schedule is `pg_cron` inside Postgres (migration `0008`), so holds still expire if the application is down or mid-deploy — which is exactly when you least want inventory stuck. Safe to run alongside: `expire_stale_holds()` only touches rows whose `hold_expires_at` has passed. |
| `release-payouts` | hourly | Marks payouts `processing`, not `paid` — transfers settle asynchronously. |
| `dispatch-notifications` | every 5 min | Claims each row *before* sending, so a crash between sending and marking sent cannot re-email a guest on every subsequent run. |
| `sync-calendars` | `17 * * * *` | Hourly, deliberately **offset off the hour**. The cost of being an hour stale is far lower than the cost of hammering every host-supplied URL on a round number, alongside everyone else's scheduler. |

**Every cron route requires `CRON_SECRET`.** The guard fails closed: with no
secret set, production rejects *every* request. That is intentional — better
to run nothing than to leave payouts triggerable by anyone with the URL — but
it means forgetting the variable silently stops all four jobs. Notifications
queue forever and no host is paid, with nothing in the logs but 401s.

## Environment variables

Read at **build** time, so their absence fails the build rather than
degrading at runtime:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

Both are used by `generateStaticParams` to prerender listing pages.

Required at runtime: `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`,
`EMAIL_FROM`, `PAYSTACK_SECRET_KEY`, `PAYSTACK_WEBHOOK_SECRET`,
`CRON_SECRET`, `PLATFORM_HOST_COMMISSION_BPS`,
`PLATFORM_GUEST_SERVICE_FEE_BPS`.

**`SEED_DEMO_PASSWORD` must NOT be set in production.** The sign-in page
checks `NODE_ENV` before passing it to the browser; setting it in production
would ship a live credential into the client bundle.

### `NEXT_PUBLIC_SITE_URL` is not cosmetic

It is baked into every auth email link by
`scripts/set-auth-email-templates.mjs`. **Re-run that script after changing
it**, or every confirmation and password-reset link points at
`http://localhost:3000` — the recipient's own machine.

It must also match whichever of `www.` or the apex you make canonical. If
they disagree, a confirmation link bounces through a redirect at the moment
the user is least willing to retry.

## After the first deploy

- **Google Cloud** → add the production origin, and **publish the OAuth app**.
  It starts in Testing, where only explicitly-added test users can sign in.
- **Paystack** → set the webhook URL to
  `https://<domain>/api/webhooks/paystack`.
- **Supabase** → the redirect allow list already contains the production
  callback; confirm it matches the canonical host.
