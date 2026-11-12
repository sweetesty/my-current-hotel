import Link from "next/link";
import type { Metadata } from "next";
import { Clock, FileText, Scale, ShieldAlert } from "lucide-react";

import { DisputeDecision } from "@/components/admin/dispute-decision";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { adminNav } from "@/components/layout/admin-nav";
import { adminTabs } from "@/components/layout/mobile-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { SafeImage } from "@/components/ui/safe-image";
import { StatTile } from "@/components/ui/stat-tile";
import { formatDate, formatMoney } from "@/lib/format";
import type { DisputeStatus } from "@/lib/data/types";
import { getAllBookings, getAllDisputes, getAllProperties, getAllUsers } from "@/server/queries/admin";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = { title: "Disputes", robots: { index: false, follow: false } };

const NOW = new Date("2026-11-02T08:00:00Z").getTime();

const STATUS_META: Record<DisputeStatus, { label: string; tone: "warning" | "info" | "success" | "neutral" | "danger" }> = {
  open: { label: "Open", tone: "warning" },
  under_review: { label: "Under review", tone: "info" },
  resolved_guest: { label: "Resolved — guest", tone: "success" },
  resolved_host: { label: "Resolved — host", tone: "success" },
  split: { label: "Split decision", tone: "info" },
  escalated: { label: "Escalated", tone: "danger" },
  closed: { label: "Closed", tone: "neutral" },
};

const CATEGORY_LABEL: Record<string, string> = {
  damage: "Property damage",
  misrepresentation: "Not as described",
  cleanliness: "Cleanliness",
  no_access: "Could not access",
  chargeback: "Card chargeback",
  refund: "Refund dispute",
};

export default async function AdminDisputesPage() {
  const admin = await requireMyProfile();

  const [disputes, bookings, properties, users] = await Promise.all([
    getAllDisputes(),
    getAllBookings(500),
    getAllProperties(500),
    getAllUsers(500),
  ]);

  const bookingMap = Object.fromEntries(bookings.map((x) => [x.id, x]));
  const propertyMap = Object.fromEntries(properties.map((x) => [x.id, x]));
  const userMap = Object.fromEntries(users.map((x) => [x.id, x]));

  const open = disputes.filter((d) => !["closed", "resolved_guest", "resolved_host"].includes(d.status));
  const resolved = disputes.filter((d) => ["closed", "resolved_guest", "resolved_host"].includes(d.status));
  const totalClaimed = open.reduce((s, d) => s + d.claimMinor, 0);
  const totalAwarded = resolved.reduce((s, d) => s + (d.resolvedMinor ?? 0), 0);

  return (
    <DashboardShell
      user={admin}
      role="admin"
      tabs={adminTabs()}
      groups={await adminNav()}
      title="Disputes"
      subtitle="Damage claims, misrepresentation reports and chargebacks."
      backHref="/admin/finance"
    >
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <StatTile label="Open cases" value={open.length} icon={ShieldAlert} tone={open.length > 0 ? "warning" : "success"} />
          <StatTile
            label="Amount claimed"
            value={formatMoney(totalClaimed, "NGN", { compact: true })}
            icon={Scale}
            sublabel="Across open cases"
          />
          <StatTile
            label="Awarded all time"
            value={formatMoney(totalAwarded, "NGN", { compact: true })}
            icon={FileText}
            sublabel={`${resolved.length} cases closed`}
          />
        </div>

        <Alert tone="info" icon={Scale}>
          Disputes are decided on evidence from both parties. Payouts covering a disputed booking
          are held automatically until the case closes — the host is told why, and the amount
          appears as &ldquo;on hold&rdquo; rather than disappearing.
        </Alert>

        {disputes.length === 0 ? (
          <EmptyState
            icon={ShieldAlert}
            title="No disputes"
            description="Nothing has been escalated. Disputes raised by guests or hosts land here with their evidence attached."
            primaryAction={{ label: "Back to operations", href: "/admin" }}
          />
        ) : (
          <ul className="space-y-4">
            {disputes.map((d) => {
              const booking = bookingMap[d.bookingId];
              const property = booking ? propertyMap[booking.propertyId] : undefined;
              const opener = d.openedBy ? userMap[d.openedBy] : undefined;
              const against = userMap[d.against];
              const meta = STATUS_META[d.status];
              const isOpen = !["closed", "resolved_guest", "resolved_host"].includes(d.status);
              // A dispute with no SLA deadline is not overdue; Infinity keeps the
              // comparison below honest rather than treating "unset" as "now".
              const hoursToSla = d.slaDueAt
                ? (new Date(d.slaDueAt).getTime() - NOW) / 3_600_000
                : Infinity;

              return (
                <li key={d.id} id={d.id}>
                  <Card>
                    <div className="p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="mb-1.5 flex flex-wrap items-center gap-2">
                            <Badge tone={meta.tone} size="sm">{meta.label}</Badge>
                            <Badge tone="outline" size="sm">{CATEGORY_LABEL[d.category] ?? d.category}</Badge>
                            {isOpen && (
                              <Badge tone={hoursToSla < 48 ? "danger" : "neutral"} size="sm">
                                <Clock aria-hidden />
                                {hoursToSla > 0
                                  ? `${Math.round(hoursToSla / 24)}d to SLA`
                                  : "SLA breached"}
                              </Badge>
                            )}
                          </div>
                          <h2 className="text-h3 tnum">{d.reference}</h2>
                          {booking && property && (
                            <p className="mt-1 text-body-sm text-fg-muted">
                              <Link
                                href={`/admin/bookings/${booking.ref}`}
                                className="underline-offset-4 hover:text-fg hover:underline tnum"
                              >
                                {booking.ref}
                              </Link>{" "}
                              · {property.title} ·{" "}
                              {formatDate(booking.checkIn, "en-GB")}–{formatDate(booking.checkOut, "en-GB")}
                            </p>
                          )}
                        </div>

                        <div className="text-right">
                          <p className="text-h3 text-fg tnum">{formatMoney(d.claimMinor, d.currency)}</p>
                          <p className="text-body-sm text-fg-muted">claimed</p>
                          {d.resolvedMinor != null && (
                            <p className="text-body-sm font-medium text-success-fg tnum">
                              {formatMoney(d.resolvedMinor, d.currency)} awarded
                            </p>
                          )}
                        </div>
                      </div>

                      {/* ---------------------------------------- parties */}
                      <div className="mt-4 grid gap-3 sm:grid-cols-2">
                        {[
                          { user: opener, role: "Raised by" },
                          { user: against, role: "Against" },
                        ].map(({ user, role }) => (
                          <div key={role} className="flex items-center gap-3 rounded-lg bg-bg-subtle p-3">
                            <span className="relative size-9 shrink-0 overflow-hidden rounded-full bg-brand-subtle">
                              <SafeImage
                                src={user?.avatarUrl ?? ""}
                                alt=""
                                fill
                                sizes="36px"
                                className="object-cover"
                                wrapperClassName="absolute inset-0"
                              />
                            </span>
                            <div className="min-w-0">
                              <p className="text-caption uppercase tracking-wide text-fg-subtle">{role}</p>
                              <Link
                                href={`/admin/users/${user?.id ?? ""}`}
                                className="block truncate text-body-sm font-medium text-fg hover:text-brand"
                              >
                                {user?.displayName ?? "Account removed"}
                              </Link>
                            </div>
                          </div>
                        ))}
                      </div>

                      <p className="mt-4 text-body text-fg">{d.summary}</p>

                      {d.resolution && (
                        <div className="mt-4 rounded-lg border-l-2 border-success bg-success-bg p-3.5">
                          <p className="mb-1 text-body-sm font-semibold text-success-fg">
                            Resolution · {d.resolvedAt && formatDate(d.resolvedAt.slice(0, 10), "en-GB", "long")}
                          </p>
                          <p className="text-body-sm text-success-fg/90">{d.resolution}</p>
                        </div>
                      )}

                      <div className="mt-4 flex flex-wrap items-center gap-2">
                        {/*
                          * A count, not a button.
                          *
                          * It looked like it opened the evidence and did
                          * nothing — there is no document viewer behind it.
                          * Stating the number plainly is honest; a button
                          * that does not open anything is not.
                          */}
                        <span className="flex items-center gap-1.5 text-body-sm text-fg-muted">
                          <FileText className="size-3.5" aria-hidden />
                          {d.evidenceCount} evidence file{d.evidenceCount === 1 ? "" : "s"}
                        </span>
                        {isOpen && (
                          <DisputeDecision
                            disputeId={d.id}
                            claimMinor={d.claimMinor}
                            currency={d.currency}
                          />
                        )}
                        <span className="ml-auto text-body-sm text-fg-subtle">
                          Opened {formatDate(d.openedAt.slice(0, 10), "en-GB")}
                          {d.assignedAdminId && ` · assigned to ${userMap[d.assignedAdminId]?.givenName}`}
                        </span>
                      </div>
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </DashboardShell>
  );
}
