import Link from "next/link";
import type { Metadata } from "next";
import {
  AlertTriangle, ArrowRight, BadgeCheck, Banknote, CalendarCheck, FileSearch,
  Percent, ShieldAlert, TrendingUp, Users,
} from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { adminNav } from "@/components/layout/admin-nav";
import { adminTabs } from "@/components/layout/mobile-tabs";
import { Badge, BookingStatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert, SampleDataNotice } from "@/components/ui/feedback";
import { SafeImage } from "@/components/ui/safe-image";
import { StatTile } from "@/components/ui/stat-tile";
import { formatMoney, formatNumber, formatPercent, formatRelativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  getAllBookings,
  getAllDisputes,
  getAllPayouts,
  getAllProperties,
  getAllUsers,
  getAuditLog,
  getPlatformSummary,
} from "@/server/queries/admin";
import { getPropertiesByStatus } from "@/server/queries/properties";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = {
  title: "Admin operations",
  robots: { index: false, follow: false },
};

const NOW = new Date("2026-11-02T08:00:00Z").getTime();

/** Hours an item has been waiting, used to flag SLA breaches. */
function ageHours(iso: string) {
  return (NOW - new Date(iso).getTime()) / 3_600_000;
}

export default async function AdminOverviewPage() {
  const admin = await requireMyProfile();
  /**
   * Everything the console counts, in one pass.
   *
   * Fetched together rather than per-card: the dashboard shows six figures
   * and three lists, and serialising those would make the slowest screen in
   * the product out of the one an admin opens first.
   */
  const [summary, properties, users, bookings, payouts, disputes, auditLog] = await Promise.all([
    getPlatformSummary(),
    getAllProperties(500),
    getAllUsers(500),
    getAllBookings(500),
    getAllPayouts(),
    getAllDisputes(),
    getAuditLog(20),
  ]);

  // Keyed for the lookups inside the lists below, which cannot await.
  const userMap = Object.fromEntries(users.map((u) => [u.id, u]));
  const propertyMap = Object.fromEntries(properties.map((p) => [p.id!, p]));

  /**
   * Full properties, not summaries.
   *
   * This card shows a thumbnail, and getAllProperties returns no photos —
   * it is a list query. Fetched separately rather than widening that one,
   * because every other screen using it does not need the images.
   */
  const pendingListings = await getPropertiesByStatus("pending_review");
  const pendingVerifications = users.filter((u) => u.identityStatus === "pending");
  const openDisputes = disputes.filter(
    (d) => !["closed", "resolved_guest", "resolved_host"].includes(d.status),
  );
  const heldPayouts = payouts.filter((p) => p.status === "on_hold");
  const pendingRequests = bookings.filter((b) => b.status === "pending_host");
  const suspended = users.filter((u) => u.accountStatus === "suspended");

  /** SLA targets in hours, per queue. */
  const queues = [
    {
      key: "listings",
      label: "Listing approvals",
      icon: FileSearch,
      href: "/admin/moderation/listings",
      items: pendingListings.map((p) => ({ id: p.id, at: p.submittedAt ?? p.createdAt, label: p.title })),
      sla: 48,
    },
    {
      key: "verification",
      label: "Identity verification",
      icon: BadgeCheck,
      href: "/admin/users/verification",
      items: pendingVerifications.map((u) => ({ id: u.id, at: u.memberSince, label: u.displayName })),
      sla: 72,
    },
    {
      key: "disputes",
      label: "Open disputes",
      icon: ShieldAlert,
      href: "/admin/finance/disputes",
      items: openDisputes.map((d) => ({ id: d.id, at: d.openedAt, label: d.summary || d.id.slice(0, 8) })),
      sla: 336,
    },
    {
      key: "payouts",
      label: "Held payouts",
      icon: Banknote,
      href: "/admin/finance/payouts",
      items: heldPayouts.map((p) => ({ id: p.id, at: p.scheduledFor, label: p.reference })),
      sla: 120,
    },
  ].map((q) => {
    const oldest = q.items.reduce<number>((max, i) => Math.max(max, ageHours(i.at)), 0);
    return { ...q, count: q.items.length, oldestHours: oldest, breached: oldest > q.sla };
  });

  const breaches = queues.filter((q) => q.breached && q.count > 0);

  return (
    <DashboardShell
      user={admin}
      role="admin"
      tabs={adminTabs()}
      groups={adminNav()}
      title="Platform operations"
      subtitle="Queue depth, money movement and anything past its SLA."
      actions={
        <Button variant="secondary" asChild>
          <Link href="/admin/analytics">Full analytics</Link>
        </Button>
      }
      banner={<SampleDataNotice />}
    >
      <div className="space-y-6">
        {breaches.length > 0 && (
          <Alert
            tone="danger"
            title={`${breaches.length} queue${breaches.length === 1 ? "" : "s"} past SLA`}
            icon={AlertTriangle}
          >
            {breaches
              .map((b) => `${b.label} (oldest ${Math.round(b.oldestHours / 24)} days, target ${Math.round(b.sla / 24)})`)
              .join(" · ")}
          </Alert>
        )}

        {/* --------------------------------------------------------- queues */}
        <section>
          <h2 className="mb-3 text-h2">Work queues</h2>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {queues.map((q) => (
              <li key={q.key}>
                <Card interactive className="h-full">
                  <Link href={q.href} className="block p-5">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-body-sm text-fg-muted">{q.label}</p>
                      <span
                        className={cn(
                          "flex size-8 shrink-0 items-center justify-center rounded-lg",
                          q.breached ? "bg-danger-bg text-danger-fg" : "bg-bg-muted text-fg-muted",
                        )}
                      >
                        <q.icon className="size-4" aria-hidden />
                      </span>
                    </div>
                    <p className="mt-2 text-h1 leading-none text-fg tnum">{q.count}</p>
                    <p className="mt-2.5 text-body-sm">
                      {q.count === 0 ? (
                        <span className="text-success-fg">Queue clear</span>
                      ) : (
                        <span className={q.breached ? "font-medium text-danger-fg" : "text-fg-muted"}>
                          Oldest {Math.round(q.oldestHours / 24)}d · target {Math.round(q.sla / 24)}d
                        </span>
                      )}
                    </p>
                  </Link>
                </Card>
              </li>
            ))}
          </ul>
        </section>

        {/* ------------------------------------------------------ money KPIs */}
        <section>
          <h2 className="mb-3 text-h2">Marketplace</h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile
              label="Gross booking value"
              value={formatMoney(summary.gmvMinor, "NGN", { compact: true })}
              icon={TrendingUp}
              tone="brand"
              sublabel={`${formatNumber(summary.bookingCount)} live bookings`}
            />
            <StatTile
              label="Platform revenue"
              value={formatMoney(summary.revenueMinor, "NGN", { compact: true })}
              icon={Percent}
              tone="success"
              sublabel={`${formatPercent(summary.revenueMinor / Math.max(1, summary.gmvMinor), "en-NG", 1)} take rate`}
            />
            <StatTile
              label="Owed to hosts"
              value={formatMoney(summary.hostLiabilityMinor, "NGN", { compact: true })}
              icon={Banknote}
              tone={heldPayouts.length > 0 ? "warning" : "neutral"}
              sublabel={`${heldPayouts.length} payout${heldPayouts.length === 1 ? "" : "s"} held`}
            />
            <StatTile
              label="Cancellation rate"
              value={formatPercent(summary.cancellationRate, "en-NG", 1)}
              icon={CalendarCheck}
              tone={summary.cancellationRate > 0.15 ? "warning" : "neutral"}
              sublabel={`${formatMoney(summary.refundedMinor, "NGN", { compact: true })} refunded`}
            />
          </div>
        </section>

        <div className="grid gap-5 lg:grid-cols-2">
          {/* ------------------------------------------- approval queue */}
          <Card>
            <CardHeader
              title="Listings awaiting review"
              description={`${pendingListings.length} submitted`}
              action={
                <Button size="sm" variant="ghost" asChild trailingIcon={<ArrowRight aria-hidden />}>
                  <Link href="/admin/moderation/listings">Open queue</Link>
                </Button>
              }
            />
            <div className="px-5 pb-5">
              {pendingListings.length === 0 ? (
                <p className="text-body text-fg-muted">Nothing waiting. Queue is clear.</p>
              ) : (
                <ul className="space-y-3">
                  {pendingListings.map((p) => {
                    const host = userMap[p.hostId ?? ""]!;
                    const hours = ageHours(p.submittedAt ?? p.createdAt);
                    return (
                      <li key={p.id} className="flex items-center gap-3">
                        <span className="relative size-12 shrink-0 overflow-hidden rounded-md bg-bg-muted">
                          {p.photos[0] && (
                            <SafeImage
                              src={p.photos[0].url}
                              alt=""
                              fill
                              sizes="48px"
                              className="object-cover"
                              wrapperClassName="absolute inset-0"
                            />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/admin/moderation/listings/${p.id}`}
                            className="block truncate text-body font-medium text-fg hover:text-brand"
                          >
                            {p.title}
                          </Link>
                          <p className="truncate text-body-sm text-fg-muted">
                            {host.displayName} · {p.city}, {p.country} · {p.photos.length} photos
                          </p>
                        </div>
                        <Badge tone={hours > 48 ? "danger" : "warning"} size="sm">
                          {Math.round(hours / 24)}d waiting
                        </Badge>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </Card>

          {/* ------------------------------------------------- disputes */}
          <Card>
            <CardHeader
              title="Open disputes"
              description={`${openDisputes.length} active`}
              action={
                <Button size="sm" variant="ghost" asChild trailingIcon={<ArrowRight aria-hidden />}>
                  <Link href="/admin/finance/disputes">All disputes</Link>
                </Button>
              }
            />
            <div className="px-5 pb-5">
              {openDisputes.length === 0 ? (
                <p className="text-body text-fg-muted">No open disputes.</p>
              ) : (
                <ul className="space-y-3">
                  {openDisputes.map((d) => (
                    <li key={d.id} className="border-b border-border-subtle pb-3 last:border-0 last:pb-0">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <Link
                            href={`/admin/finance/disputes#${d.id}`}
                            className="text-body font-medium text-fg hover:text-brand"
                          >
                            {d.summary || d.bookingId.slice(0, 8)}
                          </Link>
                          <p className="text-body-sm text-fg-muted">
                            {d.category.replace("_", " ")} ·{" "}
                            {userMap[d.openedBy ?? ""]?.displayName} vs {userMap[d.against ?? ""]?.displayName}
                          </p>
                        </div>
                        <span className="shrink-0 text-body font-semibold text-fg tnum">
                          {formatMoney(d.claimMinor, d.currency)}
                        </span>
                      </div>
                      <p className="mt-1.5 line-clamp-2 text-body-sm text-fg-muted">{d.summary}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          {/* ------------------------------------------- recent bookings */}
          <Card>
            <CardHeader
              title="Latest bookings"
              action={
                <Button size="sm" variant="ghost" asChild trailingIcon={<ArrowRight aria-hidden />}>
                  <Link href="/admin/bookings">All bookings</Link>
                </Button>
              }
            />
            <div className="px-5 pb-5">
              <ul className="space-y-3">
                {[...bookings]
                  .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))
                  .slice(0, 6)
                  .map((b) => (
                    <li key={b.id} className="flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/admin/bookings/${b.ref}`}
                          className="block truncate text-body font-medium text-fg hover:text-brand tnum"
                        >
                          {b.ref}
                        </Link>
                        <p className="truncate text-body-sm text-fg-muted">
                          {userMap[b.guestId ?? ""]?.displayName} · {propertyMap[b.propertyId ?? ""]?.title}
                        </p>
                      </div>
                      <span className="shrink-0 text-body-sm text-fg tnum">
                        {formatMoney(b.totalMinor ?? 0, b.currency ?? "NGN", { compact: true })}
                      </span>
                      <BookingStatusBadge status={b.status ?? "confirmed"} size="sm" />
                    </li>
                  ))}
              </ul>
            </div>
          </Card>

          {/* -------------------------------------------------- audit */}
          <Card>
            <CardHeader
              title="Recent admin actions"
              description="Append-only — nobody can edit or delete these"
              action={
                <Button size="sm" variant="ghost" asChild trailingIcon={<ArrowRight aria-hidden />}>
                  <Link href="/admin/audit">Full log</Link>
                </Button>
              }
            />
            <div className="px-5 pb-5">
              <ul className="space-y-3">
                {auditLog.slice(0, 6).map((entry) => (
                  <li key={entry.id} className="flex gap-3">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-border-strong" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="text-body-sm text-fg">{entry.summary}</p>
                      <p className="text-caption text-fg-subtle">
                        {userMap[entry.actorId ?? ""]?.displayName} · {entry.action} ·{" "}
                        {formatRelativeTime(entry.createdAt)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </Card>
        </div>

        {/* ------------------------------------------------------ people */}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatTile label="Total users" value={formatNumber(users.length)} icon={Users} />
          <StatTile
            label="Hosts"
            value={formatNumber(users.filter((u) => u.roles.includes("host")).length)}
            icon={Users}
            tone="brand"
          />
          <StatTile
            label="Suspended"
            value={formatNumber(suspended.length)}
            icon={ShieldAlert}
            tone={suspended.length > 0 ? "warning" : "neutral"}
            href="/admin/users?status=suspended"
          />
          <StatTile
            label="Booking requests pending"
            value={formatNumber(pendingRequests.length)}
            icon={CalendarCheck}
            sublabel="Awaiting host response"
          />
        </div>
      </div>
    </DashboardShell>
  );
}
