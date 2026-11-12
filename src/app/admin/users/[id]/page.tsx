import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  ArrowLeft, Ban, CalendarDays, Home, Mail, MapPin, Phone, Star,
} from "lucide-react";

import { AccountStatusButton, DeleteAccountButton, IdentityDecision } from "@/components/admin/user-actions";
import { RoleManager } from "@/components/admin/role-manager";
import { getUserContact } from "@/server/queries/admin";
import { getIdentityDocuments } from "@/server/queries/identity-documents";
import { countryName } from "@/lib/countries";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { adminNav } from "@/components/layout/admin-nav";
import { adminTabs } from "@/components/layout/mobile-tabs";
import { Badge, VerificationBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { SafeImage } from "@/components/ui/safe-image";
import { formatDate, formatMoney, formatRelativeTime } from "@/lib/format";
import type { AccountStatus } from "@/lib/data/types";
import { getAllBookings, getAllProperties } from "@/server/queries/admin";
import { getPublicProfile, requireMyProfile } from "@/server/queries/profiles";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const user = await getPublicProfile(id);
  return {
    title: user ? `${user.displayName} · Users` : "User not found",
    robots: { index: false, follow: false },
  };
}

const STATUS_TONE: Record<AccountStatus, "success" | "danger" | "warning" | "neutral"> = {
  active: "success",
  suspended: "danger",
  pending_deletion: "warning",
  deleted: "neutral",
};

/**
 * One account, everything an administrator needs to make a decision about it:
 * identity, roles, listings, money and history.
 *
 * Deliberately read-mostly. The destructive controls (suspend, reinstate) are
 * here, but impersonation is not — that lives behind a separate flow requiring
 * a written reason, because "view as user" is the single most abusable button
 * in any marketplace console.
 */
export default async function AdminUserDetailPage({ params }: Props) {
  const { id } = await params;
  const user = await getPublicProfile(id);
  if (!user) notFound();

  const [admin, contact] = await Promise.all([
    requireMyProfile(),
    // Admin-gated in the database; returns nulls for anyone else.
    getUserContact(id),
  ]);

  /**
   * Only fetched when there is a decision to make or a record to show.
   * Every call mints signed URLs and tells the applicant they were viewed,
   * so it must not run on pages that merely mention somebody.
   */
  const documents =
    user.identityStatus === "unverified" ? [] : await getIdentityDocuments(id);

  /**
   * Roles come from the contact lookup, not the public profile.
   *
   * getPublicProfile reads the public view, which has no roles column — so
   * this was always false and the role switches below always rendered off.
   */
  const roles = contact.roles;
  const isHost = roles.includes("host");

  /**
   * This person's activity, filtered from two platform reads.
   *
   * Three separate scoped queries would be tidier to write and three round
   * trips to run; the console already holds these collections for its other
   * screens, and cache() makes the second caller free.
   */
  const [allBookings, allProperties] = await Promise.all([
    getAllBookings(500),
    getAllProperties(500),
  ]);

  const trips = allBookings.filter((b) => b.guestId === user.id);
  const hosted = isHost ? allBookings.filter((b) => b.hostId === user.id) : [];
  const listings = isHost ? allProperties.filter((p) => p.hostId === user.id) : [];

  const guestSpendMinor = trips
    .filter((b) => b.status === "completed" || b.status === "confirmed")
    .reduce((sum, b) => sum + b.totalMinor, 0);

  const hostEarnedMinor = hosted
    .filter((b) => b.status === "completed")
    .reduce((sum, b) => sum + b.hostPayoutMinor, 0);

  return (
    <DashboardShell
      user={admin}
      role="admin"
      tabs={adminTabs()}
      groups={await adminNav()}
      title={user.displayName}
      subtitle={contact.email ?? user.displayName}
    >
      <div className="space-y-5">
        <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft aria-hidden />} asChild>
          <Link href="/admin/users">Back to users</Link>
        </Button>

        {user.accountStatus === "suspended" && (
          <Alert tone="danger" icon={Ban} title="Account suspended">
            This user cannot sign in, book, or receive payouts. Existing confirmed reservations are
            unaffected — cancel them separately if that is the intent.
          </Alert>
        )}

        {/* ------------------------------------------------------- identity */}
        <Card>
          <div className="flex flex-wrap items-start gap-5 p-5">
            <span className="relative size-20 shrink-0 overflow-hidden rounded-full bg-brand-subtle">
              <SafeImage
                src={user.avatarUrl}
                alt=""
                fill
                sizes="80px"
                className="object-cover"
                wrapperClassName="absolute inset-0"
              />
            </span>

            <div className="min-w-56 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-h4 text-fg">{user.displayName}</h2>
                <Badge tone={STATUS_TONE[user.accountStatus]} size="sm">
                  {user.accountStatus === "active" ? "Active" : user.accountStatus.replace("_", " ")}
                </Badge>
                {user.isSuperhost && <Badge tone="brand" size="sm">Superhost</Badge>}
              </div>

              <dl className="grid gap-x-6 gap-y-1 text-body-sm sm:grid-cols-2">
                <div className="flex items-center gap-2 text-fg-muted">
                  <Mail className="size-3.5 shrink-0" aria-hidden />
                  <dt className="sr-only">Email</dt>
                  {/* The address, fetched for this one person — getAllUsers
                      returns an empty string because profiles has no email
                      column, so this rendered a bare envelope icon. */}
                  <dd>{contact.email ?? "No address on file"}</dd>
                </div>
                {user.phone && (
                  <div className="flex items-center gap-2 text-fg-muted">
                    <Phone className="size-3.5 shrink-0" aria-hidden />
                    <dt className="sr-only">Phone</dt>
                    <dd>{user.phone}</dd>
                  </div>
                )}
                <div className="flex items-center gap-2 text-fg-muted">
                  <MapPin className="size-3.5 shrink-0" aria-hidden />
                  <dt className="sr-only">Location</dt>
                  {/* A bare map pin beside nothing reads as broken; this
                      person simply has not told us where they are. */}
                  <dd>
                    {user.city || user.countryCode
                      ? `${user.city ? `${user.city}, ` : ""}${countryName(user.countryCode)}`
                      : "Location not set"}
                  </dd>
                </div>
                <div className="flex items-center gap-2 text-fg-muted">
                  <CalendarDays className="size-3.5 shrink-0" aria-hidden />
                  <dt className="sr-only">Member since</dt>
                  <dd>Joined {formatDate(user.memberSince, "en-GB")}</dd>
                </div>
              </dl>

              <div className="flex flex-wrap gap-1.5 pt-1">
                {roles.map((r) => (
                  <Badge
                    key={r}
                    tone={r.startsWith("admin_") ? "danger" : r === "host" ? "brand" : "neutral"}
                    size="sm"
                  >
                    {r.replace("admin_", "admin · ")}
                  </Badge>
                ))}
              </div>
            </div>

            <div className="flex shrink-0 flex-col gap-2">
              <AccountStatusButton userId={user.id} status={user.accountStatus} size="md" />
              <Button variant="ghost" size="sm" asChild>
                <Link href={`/messages?user=${user.id}`}>Message</Link>
              </Button>
              {/*
                * contact.email, not user.email.
                *
                * getPublicProfile reads the public view, which has no email
                * column and returns "" — so this button was gated on an empty
                * string and never rendered at all. The real address comes
                * from the admin-gated lookup, which is also the one the
                * delete confirmation has to match.
                */}
              {contact.email && (
                <DeleteAccountButton userId={user.id} email={contact.email} />
              )}
            </div>
          </div>
        </Card>

        {/* --------------------------------------------------- verification */}
        <Card>
          <CardHeader title="Identity verification" />
          <div className="flex flex-wrap items-center gap-4 p-5 pt-0">
            <VerificationBadge status={user.identityStatus} />
            <p className="min-w-48 flex-1 text-body-sm text-fg-muted">
              {user.identityStatus === "verified"
                ? "Government ID checked and the name matched the payout account."
                : user.identityStatus === "pending"
                  ? "Documents submitted and awaiting review. The host cannot publish until this clears."
                  : user.identityStatus === "rejected"
                    ? "Last submission was rejected. The host must upload new documents."
                    : user.identityStatus === "expired"
                      ? "Documents have expired. Payouts are on hold until they are renewed."
                      : "No documents submitted yet."}
            </p>
            {user.identityStatus === "pending" && (
              <IdentityDecision userId={user.id} />
            )}
          </div>

          {/*
            * The documents themselves.
            *
            * This card showed a status, a sentence and Approve/Reject, and
            * nothing to look at — so an admin was asked to confirm somebody
            * is who they say they are while seeing none of their evidence.
            * That is not a verification.
            *
            * Shown inline at a readable size. The links are signed and
            * expire in five minutes, the bucket stays private, and opening
            * this page tells the applicant their documents were viewed.
            */}
          {documents.length > 0 && (
            <div className="border-t border-border-subtle p-5">
              <p className="text-overline text-fg-subtle">
                {documents.length} document{documents.length === 1 ? "" : "s"} on file
              </p>
              <div className="mt-3 grid gap-4 sm:grid-cols-3">
                {documents.map((doc) => (
                  <div key={doc.name} className="min-w-0">
                    {doc.isPdf ? (
                      <a
                        href={doc.url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex h-40 items-center justify-center rounded-lg border border-border bg-bg-subtle text-body-sm text-brand"
                      >
                        Open PDF
                      </a>
                    ) : (
                      <a href={doc.url} target="_blank" rel="noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={doc.url}
                          alt={doc.name}
                          className="h-40 w-full rounded-lg border border-border object-contain bg-bg-subtle"
                        />
                      </a>
                    )}
                    <p className="mt-1 truncate text-body-sm text-fg-muted">{doc.name}</p>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-body-sm text-fg-subtle">
                Links expire in five minutes. Opening them is recorded against your account.
              </p>
            </div>
          )}
        </Card>

        {/* ----------------------------------------------------------- roles */}
        <RoleManager
          userId={user.id}
          userName={user.givenName ?? user.displayName}
          roles={roles}
          canEdit={admin.roles?.includes("admin_super") ?? false}
          isSelf={admin.id === user.id}
        />

        {/* -------------------------------------------------------- activity */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Trips booked" value={String(trips.length)} hint={`${formatMoney(guestSpendMinor, user.preferredCurrency)} spent`} />
          {isHost && <Stat label="Listings" value={String(listings.length)} hint={`${listings.filter((p) => p.status === "published").length} published`} />}
          {isHost && <Stat label="Reservations hosted" value={String(hosted.length)} hint={`${formatMoney(hostEarnedMinor, user.preferredCurrency)} earned`} />}
          <Stat
            label="Last active"
            value={user.lastActiveAt ? formatRelativeTime(user.lastActiveAt) : "Unknown"}
            hint={user.responseRatePct ? `${user.responseRatePct}% response rate` : undefined}
          />
        </div>

        {/* -------------------------------------------------------- listings */}
        {isHost && listings.length > 0 && (
          <Card>
            <CardHeader title={`Listings (${listings.length})`} />
            <ul className="divide-y divide-border-subtle">
              {listings.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-4 p-5">
                  <Home className="size-4 shrink-0 text-fg-subtle" aria-hidden />
                  <div className="min-w-48 flex-1">
                    <Link href={`/rooms/${p.slug}`} className="text-body font-medium text-fg hover:text-brand">
                      {p.title}
                    </Link>
                    <p className="text-body-sm text-fg-muted">
                      {p.city}, {p.countryCode}
                      {p.ratingCount > 0 && (
                        <span className="ml-2 inline-flex items-center gap-1">
                          <Star className="size-3 fill-current" aria-hidden />
                          {p.ratingAvg.toFixed(1)} ({p.ratingCount})
                        </span>
                      )}
                    </p>
                  </div>
                  <Badge tone={p.status === "published" ? "success" : "neutral"} size="sm">
                    {p.status.replace("_", " ")}
                  </Badge>
                  <Button size="sm" variant="ghost" asChild>
                    <Link href={`/admin/moderation/listings/${p.id}`}>Review</Link>
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {/* ------------------------------------------------------- bookings */}
        {trips.length > 0 && (
          <Card>
            <CardHeader title={`Recent trips (${trips.length})`} />
            <ul className="divide-y divide-border-subtle">
              {trips.slice(0, 8).map((b) => {
                const prop = allProperties.find((p) => p.id === b.propertyId);
                return (
                  <li key={b.id} className="flex flex-wrap items-center gap-4 p-5">
                    <div className="min-w-48 flex-1">
                      <Link href={`/admin/bookings/${b.ref}`} className="text-body font-medium text-fg hover:text-brand">
                        {prop?.title ?? "Unknown property"}
                      </Link>
                      <p className="text-body-sm text-fg-muted tnum">
                        {b.ref} · {formatDate(b.checkIn, "en-GB")} – {formatDate(b.checkOut, "en-GB")} ·{" "}
                        {b.nights} night{b.nights === 1 ? "" : "s"}
                      </p>
                    </div>
                    <span className="text-body-sm font-medium text-fg tnum">
                      {formatMoney(b.totalMinor, b.currency)}
                    </span>
                    <Badge tone={b.status === "completed" ? "neutral" : b.status.startsWith("cancelled") ? "danger" : "success"} size="sm">
                      {b.status.replace(/_/g, " ")}
                    </Badge>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
      </div>
    </DashboardShell>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card>
      <div className="p-5">
        <p className="text-caption uppercase tracking-wide text-fg-subtle">{label}</p>
        <p className="mt-1 text-h4 text-fg tnum">{value}</p>
        {hint && <p className="text-body-sm text-fg-muted">{hint}</p>}
      </div>
    </Card>
  );
}
