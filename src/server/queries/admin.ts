import "server-only";

import { cache } from "react";

import type { Booking, DisputeStatus, PayoutStatus, Property, User } from "@/lib/data/types";
import type { CurrencyCode } from "@/lib/format";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { avatarUrl } from "@/lib/storage";

/**
 * Platform-wide reads, for the admin console.
 *
 * These are the ONLY queries in the codebase that deliberately cross user
 * boundaries. Everything else is scoped to the signed-in person by RLS, and
 * these are too — admins have explicit policies on each table — but the
 * difference is worth stating in one place rather than discovering per query.
 *
 * None of this is the security boundary. A non-admin calling any of these
 * gets an empty result, because the policies decide, not this module. The
 * layout guard in app/admin/layout.tsx stops them arriving at all; if both
 * were somehow bypassed the console would render nothing.
 *
 * The admin screens previously read fixtures, so moderation decisions were
 * being made against invented listings and invented people — a reviewer could
 * "approve" something that did not exist.
 */

/* ------------------------------------------------------------- people -- */

/**
 * A person as the console lists them.
 *
 * Not `User`: that type carries an email and roles, and this query reads
 * neither. Claiming to return a User with both blank would be a lie the
 * compiler happily accepts and a reviewer would later act on.
 */
export type AdminUser = {
  id: string;
  displayName: string;
  givenName: string;
  familyName: string;
  /** Optional here, unlike on User — plenty of real accounts have no avatar. */
  avatarUrl?: string;
  city?: string;
  countryCode: string;
  identityStatus: User["identityStatus"];
  accountStatus: User["accountStatus"];
  isSuperhost: boolean;
  memberSince: string;
  preferredCurrency: CurrencyCode;
  preferredLocale: string;
  timezone: string;
  roles: User["roles"];
  /** Always empty: auth.users needs the service key. */
  email: string;
};

export const getAllUsers = cache(async (limit = 200): Promise<AdminUser[]> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("profiles")
    .select(
      `id, display_name, given_name, family_name, avatar_path, city, country_code,
       identity_status, account_status, is_superhost, member_since, created_at,
       preferred_currency, preferred_locale, timezone,
       user_roles!user_roles_user_id_fkey ( role )`,
    // The !hint is required, not stylistic: user_roles references profiles
    // twice — user_id and granted_by — so an unqualified embed is ambiguous
    // and PostgREST refuses it rather than guessing.
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error(`getAllUsers: ${error.message}`);

  return (data ?? []).map((row) => ({
    id: row.id as string,
    displayName: (row.display_name ?? "Unnamed") as string,
    givenName: (row.given_name ?? "") as string,
    familyName: (row.family_name ?? "") as string,
    avatarUrl: avatarUrl(row.avatar_path as string | null) || undefined,
    city: (row.city ?? undefined) as string | undefined,
    countryCode: (row.country_code ?? "NG") as string,
    identityStatus: (row.identity_status ?? "unverified") as User["identityStatus"],
    accountStatus: (row.account_status ?? "active") as User["accountStatus"],
    isSuperhost: Boolean(row.is_superhost),
    memberSince: (row.member_since ?? row.created_at) as string,
    preferredCurrency: (row.preferred_currency ?? "NGN") as CurrencyCode,
    preferredLocale: (row.preferred_locale ?? "en") as string,
    timezone: (row.timezone ?? "Africa/Lagos") as string,
    /**
     * Roles ARE read, email is not.
     *
     * The users screen filters on `roles.includes("host")` and the
     * verification queue on the same — returning an empty array made both
     * silently show nothing, which reads as "no hosts on the platform"
     * rather than as a missing join.
     *
     * Email lives in auth.users and needs the service key, so it stays out:
     * a list of two hundred people does not need it, and the screens that
     * do ask for one person at a time.
     */
    roles: ((row.user_roles ?? []) as { role: string }[]).map(
      (entry) => entry.role,
    ) as User["roles"],
    email: "",
  }));
});

/* --------------------------------------------------------- properties -- */

/**
 * A listing as the console lists it.
 *
 * Explicit rather than Partial<Property>, for the same reason AdminUser is
 * explicit: Partial makes every field optional, so each call site needs a
 * fallback for an id the database guaranteed — and it still would not carry
 * `instanceCount`, which lives on Unit rather than Property.
 *
 * This says exactly what the query returns. Nothing more, and nothing
 * optional that is not genuinely optional.
 */
export type AdminProperty = {
  id: string;
  slug: string;
  hostId: string;
  status: Property["status"];
  title: string;
  summary: string;
  city: string;
  countryCode: string;
  currency: CurrencyCode;
  ratingAvg: number;
  ratingCount: number;
  photoCount: number;
  /** Denormalised on properties — see the note in the query. */
  minNightlyMinor: number;
  instanceCount: number;
  propertyType: Property["propertyType"];
  bookingMode: Property["bookingMode"];
  createdAt: string;
  submittedAt?: string;
};

export const getAllProperties = cache(async (limit = 200): Promise<AdminProperty[]> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("properties")
    .select(
      `id, slug, host_id, status, city, country_code, currency, rating_avg, rating_count,
       photo_count, instance_count, min_nightly_minor, booking_mode, created_at, submitted_at,
       property_types ( key ),
       property_translations ( title, summary )`,
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error(`getAllProperties: ${error.message}`);

  return (data ?? []).map((row) => {
    const translation = (row.property_translations as { title: string; summary: string }[] | null)?.[0];
    return {
      id: row.id as string,
      slug: row.slug as string,
      hostId: row.host_id as string,
      status: row.status as Property["status"],
      title: translation?.title ?? "Untitled",
      summary: translation?.summary ?? "",
      city: (row.city ?? "") as string,
      countryCode: (row.country_code ?? "NG") as string,
      currency: (row.currency ?? "NGN") as CurrencyCode,
      ratingAvg: Number(row.rating_avg ?? 0),
      ratingCount: Number(row.rating_count ?? 0),
      photoCount: Number(row.photo_count ?? 0),
      /**
       * Denormalised on the properties row, and used instead of joining units.
       *
       * The directory shows a lowest price and a unit count per row. Joining
       * every unit of every listing to compute those would be a far larger
       * query for two numbers the database already maintains.
       */
      minNightlyMinor: Number(row.min_nightly_minor ?? 0),
      instanceCount: Number(row.instance_count ?? 0),
      propertyType: ((row.property_types as { key: string } | null)?.key ??
        "apartment") as Property["propertyType"],
      bookingMode: (row.booking_mode ?? "instant") as Property["bookingMode"],
      createdAt: row.created_at as string,
      submittedAt: (row.submitted_at ?? undefined) as string | undefined,
    };
  });
});

/** Listings waiting on a human. The moderation queue, oldest first. */
export const getModerationQueue = cache(async (): Promise<AdminProperty[]> => {
  const all = await getAllProperties(500);
  return all
    .filter((property) => property.status === "pending_review")
    // Oldest first: a queue that shows the newest first leaves the host who
    // has waited longest waiting longer still.
    .sort((a, b) => String(a.submittedAt ?? "").localeCompare(String(b.submittedAt ?? "")));
});

/* ----------------------------------------------------------- bookings -- */

/**
 * A reservation as the console lists it.
 *
 * Explicit, like AdminUser and AdminProperty. Partial<Booking> would make
 * `status`, `totalMinor` and every id optional, so each row would need a
 * fallback for something the database guarantees — and a missing status would
 * silently render as a default rather than as a bug.
 */
export type AdminBooking = {
  id: string;
  ref: string;
  propertyId: string;
  guestId: string;
  hostId: string;
  status: Booking["status"];
  paymentStatus: Booking["paymentStatus"];
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  /**
   * Derived, not stored.
   *
   * check-out minus check-in. A column holding it would drift the moment
   * either date changed — which they do, through decide_booking_change.
   * Computed once here rather than at each of the screens that show it.
   */
  nights: number;
  totalMinor: number;
  hostPayoutMinor: number;
  refundMinor: number;
  cancellationReason?: string;
  currency: CurrencyCode;
  createdAt: string;
};

export const getAllBookings = cache(async (limit = 200): Promise<AdminBooking[]> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("bookings")
    .select(
      `id, booking_ref, property_id, guest_id, host_id, status, payment_status,
       check_in, check_out, adults, children, total_minor, host_payout_minor,
       platform_revenue_minor, refund_minor, cancellation_reason,
       listing_currency, created_at`,
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error(`getAllBookings: ${error.message}`);

  return (data ?? []).map((row) => ({
    id: row.id as string,
    ref: row.booking_ref as string,
    propertyId: row.property_id as string,
    guestId: row.guest_id as string,
    hostId: row.host_id as string,
    status: row.status as Booking["status"],
    paymentStatus: row.payment_status as Booking["paymentStatus"],
    checkIn: row.check_in as string,
    checkOut: row.check_out as string,
    adults: Number(row.adults ?? 0),
    children: Number(row.children ?? 0),
    nights: Math.max(
      0,
      Math.round(
        (new Date(row.check_out as string).getTime() -
          new Date(row.check_in as string).getTime()) /
          86_400_000,
      ),
    ),
    totalMinor: Number(row.total_minor ?? 0),
    hostPayoutMinor: Number(row.host_payout_minor ?? 0),
    refundMinor: Number(row.refund_minor ?? 0),
    cancellationReason: (row.cancellation_reason ?? undefined) as string | undefined,
    currency: (row.listing_currency ?? "NGN") as CurrencyCode,
    createdAt: row.created_at as string,
  }));
});

/* ----------------------------------------------------------- platform -- */

/**
 * Matches the fixture's shape exactly, field for field.
 *
 * Deliberate: the console reads `summary.gmvMinor`, `summary.cancellationRate`
 * and five more, so inventing a tidier shape here would mean rewriting every
 * screen that consumes it. The figures stop being fictional; the layout does
 * not move.
 */
export type PlatformSummary = {
  gmvMinor: number;
  revenueMinor: number;
  hostLiabilityMinor: number;
  refundedMinor: number;
  bookingCount: number;
  cancellationRate: number;
  averageBookingMinor: number;
  activeListings: number;
  pendingReview: number;
  userCount: number;
};

/**
 * The console's headline figures.
 *
 * Counted with `head: true` where only a count is needed, so a dashboard does
 * not drag every booking on the platform across the wire to count them.
 */
export const getPlatformSummary = cache(async (): Promise<PlatformSummary> => {
  const supabase = await createClient();

  const [revenue, listings, pending, users, allBookings, heldPayouts] = await Promise.all([
    supabase
      .from("bookings")
      .select("total_minor, platform_revenue_minor, listing_currency")
      .in("status", ["confirmed", "in_stay", "completed", "no_show"]),
    supabase
      .from("properties")
      .select("id", { count: "exact", head: true })
      .eq("status", "published"),
    supabase
      .from("properties")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending_review"),
    supabase.from("profiles").select("id", { count: "exact", head: true }),
    // Every booking, for the cancellation rate and total refunded — those are
    // ratios over the whole population, not over the live subset.
    supabase.from("bookings").select("status, refund_minor"),
    supabase.from("payouts").select("amount_minor, status"),
  ]);

  if (revenue.error) throw new Error(`getPlatformSummary: ${revenue.error.message}`);

  const rows = revenue.data ?? [];

  const everyBooking = allBookings.data ?? [];
  const gmvMinor = rows.reduce((sum, row) => sum + Number(row.total_minor ?? 0), 0);

  return {
    gmvMinor,
    revenueMinor: rows.reduce((sum, row) => sum + Number(row.platform_revenue_minor ?? 0), 0),
    /**
     * Money owed to hosts but not yet sent.
     *
     * Paid and reversed payouts are excluded: one has left, the other never
     * will. What remains is the platform's actual liability.
     */
    hostLiabilityMinor: (heldPayouts.data ?? [])
      .filter((payout) => payout.status !== "paid" && payout.status !== "reversed")
      .reduce((sum, payout) => sum + Number(payout.amount_minor ?? 0), 0),
    refundedMinor: everyBooking.reduce((sum, row) => sum + Number(row.refund_minor ?? 0), 0),
    bookingCount: rows.length,
    // Guarded: an empty platform divides by zero and renders NaN%.
    cancellationRate: everyBooking.length
      ? everyBooking.filter((row) => String(row.status).startsWith("cancelled")).length /
        everyBooking.length
      : 0,
    averageBookingMinor: rows.length ? Math.round(gmvMinor / rows.length) : 0,
    activeListings: listings.count ?? 0,
    pendingReview: pending.count ?? 0,
    userCount: users.count ?? 0,
  };
});

/* -------------------------------------------------------------- audit -- */

export const getAuditLog = cache(async (limit = 100) => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("audit_log")
    .select("id, actor_id, actor_role, action, entity_type, entity_id, summary, ip, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error(`getAuditLog: ${error.message}`);

  return (data ?? []).map((row) => ({
    id: String(row.id),
    // Null when the account has since been deleted — the entry survives, the
    // identity does not. See 0038.
    actorId: (row.actor_id ?? undefined) as string | undefined,
    actorRole: (row.actor_role ?? undefined) as string | undefined,
    action: (row.action ?? "") as string,
    entityType: (row.entity_type ?? "") as string,
    entityId: (row.entity_id ?? undefined) as string | undefined,
    summary: (row.summary ?? "") as string,
    ip: (row.ip ?? undefined) as string | undefined,
    createdAt: row.created_at as string,
  }));
});

/* ----------------------------------------------------------- disputes -- */

export const getAllDisputes = cache(async (limit = 100) => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("disputes")
    .select("*")
    // opened_at, not created_at. The table records WHEN THE CLAIM WAS MADE,
    // which is the clock the SLA runs against; there is no created_at and
    // ordering by one took the whole admin disputes page down.
    .order("opened_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error(`getAllDisputes: ${error.message}`);

  // camelCase, like every other query here. Returning raw rows would make
  // this the one module whose results read differently from the rest.
  return (data ?? []).map((row) => ({
    id: row.id as string,
    // The human-facing identifier. My first pass omitted it and I wrongly
    // concluded the table had none, then changed the dashboard to show a
    // truncated id instead. It is here.
    reference: (row.reference ?? "") as string,
    bookingId: row.booking_id as string,
    openedBy: (row.opened_by ?? undefined) as string | undefined,
    against: row.against as string,
    category: (row.category ?? "") as string,
    status: (row.status ?? "open") as DisputeStatus,
    summary: (row.summary ?? "") as string,
    claimMinor: Number(row.claim_minor ?? 0),
    resolvedMinor: Number(row.resolved_minor ?? 0),
    resolution: (row.resolution ?? undefined) as string | undefined,
    currency: (row.currency ?? "NGN") as CurrencyCode,
    assignedAdminId: (row.assigned_admin ?? undefined) as string | undefined,
    // evidence is a jsonb array; the console shows how many items were filed,
    // not the items themselves — those are opened one dispute at a time.
    evidenceCount: Array.isArray(row.evidence) ? row.evidence.length : 0,
    openedAt: row.opened_at as string,
    slaDueAt: (row.sla_due_at ?? undefined) as string | undefined,
    resolvedAt: (row.resolved_at ?? undefined) as string | undefined,
  }));
});

/* ------------------------------------------------------------ payouts -- */

export const getAllPayouts = cache(async (limit = 200) => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("payouts")
    .select(
      `id, reference, host_id, status, amount_minor, currency,
       period_start, period_end, scheduled_for, paid_at, hold_reason,
       failure_message,
       payout_accounts ( bank_name, account_last4 ),
       payout_items ( booking_id )`,
    )
    .order("scheduled_for", { ascending: false })
    .limit(limit);

  if (error) throw new Error(`getAllPayouts: ${error.message}`);

  return (data ?? []).map((row) => {
    const account = row.payout_accounts as { bank_name: string | null; account_last4: string | null } | null;
    return {
      id: row.id as string,
      reference: row.reference as string,
      hostId: row.host_id as string,
      status: row.status as PayoutStatus,
      amountMinor: Number(row.amount_minor ?? 0),
      currency: (row.currency ?? "NGN") as CurrencyCode,
      periodStart: (row.period_start ?? "") as string,
      periodEnd: (row.period_end ?? "") as string,
      scheduledFor: (row.scheduled_for ?? "") as string,
      paidAt: (row.paid_at ?? undefined) as string | undefined,
      holdReason: (row.hold_reason ?? undefined) as string | undefined,
      failureMessage: (row.failure_message ?? undefined) as string | undefined,
      // Which bookings this run covers — the console lets an admin open them.
      bookingIds: ((row.payout_items ?? []) as { booking_id: string }[]).map(
        (item) => item.booking_id,
      ),
      bankName: account?.bank_name ?? "Not set",
      accountLast4: account?.account_last4 ?? "----",
    };
  });
});

/**
 * Published review ratings, for the analytics page.
 *
 * That page averaged the REVIEW FIXTURES while its own subtitle promised
 * "everything below is computed from booking rows — no figure here is
 * hard-coded". One honest sentence over a screen of invented numbers is
 * worse than no sentence.
 */
export const getReviewStats = cache(async (): Promise<{ count: number; average: number }> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("reviews")
    .select("rating_overall")
    .eq("status", "published")
    .limit(5000);

  if (error) {
    console.error("getReviewStats:", error.message);
    return { count: 0, average: 0 };
  }

  const rows = data ?? [];
  const total = rows.reduce((sum, r) => sum + Number(r.rating_overall ?? 0), 0);

  return { count: rows.length, average: rows.length ? total / rows.length : 0 };
});

/**
 * Which providers each account signs in with.
 *
 * The admin user list drew an envelope beside every account, which reads as
 * a statement about how that person signs in and was really just a decorative
 * icon. Some of them have no password at all.
 */
export const getSignInMethods = cache(
  async (userIds: string[]): Promise<Record<string, string[]>> => {
    if (userIds.length === 0) return {};

    const supabase = await createClient();

    const { data, error } = await supabase.rpc("sign_in_methods", {
      p_user_ids: userIds.slice(0, 500),
    });

    if (error) {
      // Not fatal: the list is still useful without the badges.
      console.error("getSignInMethods:", error.message);
      return {};
    }

    const out: Record<string, string[]> = {};
    /* eslint-disable @typescript-eslint/no-explicit-any */
    for (const row of (data ?? []) as any[]) {
      out[row.user_id as string] = (row.providers as string[]) ?? [];
    }
    return out;
  },
);

/**
 * One person's email and phone, for the admin detail page.
 *
 * getAllUsers deliberately returns an empty email: it reads `profiles`, which
 * has no email column at all — the address lives in auth.users and needs the
 * service key. That is the right call for a list of two hundred people, and
 * the note there says the screens that need one address should ask for one.
 * Nothing ever did, so the detail page rendered an envelope icon beside an
 * empty string, which reads as a missing address rather than an unfetched one.
 *
 * Admin-gated through the database, not through this process believing it is
 * an admin.
 */
export const getUserContact = cache(
  async (
    userId: string,
  ): Promise<{ email: string | null; confirmedAt: string | null; roles: string[] }> => {
    const supabase = await createClient();

    const { data: isAdmin } = await supabase.rpc("is_admin_caller");
    if (!isAdmin) return { email: null, confirmedAt: null, roles: [] };

    /**
     * The roles have to come from here too.
     *
     * getPublicProfile — which this page uses for everything else — selects
     * from the public view and does NOT include roles, so `user.roles` was
     * always empty. Two visible consequences: the role switches rendered
     * unchecked however many roles somebody held, so a grant that genuinely
     * succeeded looked like it had failed; and `isHost` was always false, so
     * a host's listings section never appeared on their own admin page.
     *
     * RLS on user_roles allows an admin to read anybody's, so this is the
     * caller's own client rather than the service key.
     */
    const { data: roleRows } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", userId)
      .is("revoked_at", null);

    const roles = (roleRows ?? []).map((row) => row.role as string);

    const service = createServiceClient();
    const { data, error } = await service.auth.admin.getUserById(userId);

    if (error) {
      console.error("getUserContact:", error.message);
      return { email: null, confirmedAt: null, roles };
    }

    return {
      email: data?.user?.email ?? null,
      confirmedAt: data?.user?.email_confirmed_at ?? null,
      roles,
    };
  },
);
