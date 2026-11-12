import Link from "next/link";
import type { Metadata } from "next";
import { BedDouble, CheckCircle2, Clock, FileSearch, MapPin, Users } from "lucide-react";

import { ModerationDecision } from "@/components/admin/moderation-decision";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { adminNav } from "@/components/layout/admin-nav";
import { adminTabs } from "@/components/layout/mobile-tabs";
import { Badge, PropertyStatusBadge, VerificationBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { SafeImage } from "@/components/ui/safe-image";
import { PROPERTY_TYPE_BY_KEY } from "@/lib/data/taxonomy";
import { formatDate, formatMoney } from "@/lib/format";
import { getAllProperties, getAllUsers } from "@/server/queries/admin";
import { getPropertiesByStatus } from "@/server/queries/properties";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = {
  title: "Listing approvals",
  robots: { index: false, follow: false },
};

const NOW = new Date("2026-11-02T08:00:00Z").getTime();

const QUEUES = [
  { key: "pending_review", label: "Awaiting review" },
  { key: "changes_requested", label: "Changes requested" },
  { key: "published", label: "Approved" },
] as const;

type Props = { searchParams: Promise<{ queue?: string }> };

export default async function ListingModerationPage({ searchParams }: Props) {
  const { queue } = await searchParams;
  const admin = await requireMyProfile();
  const active = QUEUES.find((q) => q.key === queue) ?? QUEUES[0];

  /**
   * Every listing, then filtered in memory.
   *
   * The page shows a count per status beside each tab, so it needs all of
   * them regardless of which tab is open — one query rather than one per tab.
   */
  const allProperties = await getAllProperties(500);
  /**
   * The open tab's listings in FULL, the rest only counted.
   *
   * A moderator decides on photos, description, amenities and the pin, so the
   * rows on screen need the whole property — but the counts beside the other
   * tabs need nothing more than a status.
   */
  const list = await getPropertiesByStatus(active.key);

  // The hosts behind them, keyed for the lookup inside the list below.
  const userMap = Object.fromEntries((await getAllUsers(500)).map((u) => [u.id, u]));

  return (
    <DashboardShell
      user={admin}
      role="admin"
      tabs={adminTabs()}
      groups={await adminNav()}
      title="Listing approvals"
      subtitle="Nothing goes live without a person approving it."
    >
      {/* ----------------------------------------------------------- queues */}
      <div className="mb-6 border-b border-border">
        <nav className="-mb-px flex gap-1" aria-label="Moderation queues">
          {QUEUES.map((q) => {
            const count = allProperties.filter((p) => p.status === q.key).length;
            const isActive = q.key === active.key;
            return (
              <Link
                key={q.key}
                href={`/admin/moderation/listings?queue=${q.key}`}
                aria-current={isActive ? "page" : undefined}
                className={
                  isActive
                    ? "border-b-2 border-brand px-4 py-3 text-body font-semibold text-brand"
                    : "border-b-2 border-transparent px-4 py-3 text-body text-fg-muted transition-colors hover:border-border-strong hover:text-fg"
                }
              >
                {q.label} <span className="text-body-sm text-fg-subtle tnum">({count})</span>
              </Link>
            );
          })}
        </nav>
      </div>

      {list.length === 0 ? (
        <EmptyState
          icon={active.key === "pending_review" ? CheckCircle2 : FileSearch}
          title={active.key === "pending_review" ? "Queue is clear" : "Nothing in this queue"}
          description={
            active.key === "pending_review"
              ? "Every submitted listing has been reviewed. New submissions appear here immediately."
              : "Listings move into this queue as their status changes."
          }
          primaryAction={{ label: "Back to operations", href: "/admin" }}
        />
      ) : (
        <ul className="space-y-4">
          {list.map((property) => {
            const host = userMap[property.hostId!]!;
            const submitted = property.submittedAt ?? property.createdAt;
            const waitingDays = Math.round((NOW - new Date(submitted).getTime()) / 86_400_000);
            const typeLabel = PROPERTY_TYPE_BY_KEY[property.propertyType]?.label;

            /** Automated pre-checks surfaced to the reviewer so they don't re-derive them. */
            const checks = [
              { label: `${property.photos.length} photos`, ok: property.photos.length >= 5 },
              { label: `${property.description.length} char description`, ok: property.description.length >= 200 },
              { label: `${property.amenityKeys.length} amenities`, ok: property.amenityKeys.length >= 5 },
              { label: "Host ID verified", ok: host.identityStatus === "verified" },
              { label: "Location set", ok: !!property.lat && !!property.lng },
              {
                label: property.registrationNumber ? "Registration number" : "No registration number",
                ok: !!property.registrationNumber || property.countryCode !== "PT",
              },
            ];
            const failing = checks.filter((c) => !c.ok);

            return (
              <li key={property.id}>
                <Card>
                  <div className="flex flex-col gap-4 p-5 lg:flex-row">
                    <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden rounded-lg bg-bg-muted lg:aspect-auto lg:h-44 lg:w-64">
                      {property.photos[0] && (
                        <SafeImage
                          src={property.photos[0].url}
                          alt={property.photos[0].alt}
                          fill
                          sizes="(max-width: 1024px) 100vw, 256px"
                          className="object-cover"
                          wrapperClassName="absolute inset-0"
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="mb-1.5 flex flex-wrap items-center gap-2">
                            <PropertyStatusBadge status={property.status} size="sm" />
                            <Badge tone="outline" size="sm">{typeLabel}</Badge>
                            <Badge tone={waitingDays > 2 ? "danger" : "warning"} size="sm">
                              <Clock aria-hidden />
                              {waitingDays}d waiting
                            </Badge>
                          </div>
                          <h2 className="text-h3">{property.title}</h2>
                          <p className="mt-1 flex items-center gap-1.5 text-body-sm text-fg-muted">
                            <MapPin className="size-3.5" aria-hidden />
                            {property.addressLine1}, {property.city}, {property.country}
                          </p>
                        </div>
                        <p className="text-right text-body font-semibold text-fg tnum">
                          {formatMoney(property.minNightlyMinor, property.currency)}
                          <span className="block text-body-sm font-normal text-fg-muted">per night</span>
                        </p>
                      </div>

                      {/* ------------------------------------------- host */}
                      <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-bg-subtle p-3">
                        <span className="relative size-9 shrink-0 overflow-hidden rounded-full bg-brand-subtle">
                          <SafeImage
                            src={host.avatarUrl ?? ""}
                            alt=""
                            fill
                            sizes="36px"
                            className="object-cover"
                            wrapperClassName="absolute inset-0"
                          />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-body-sm font-medium text-fg">{host.displayName}</p>
                          <p className="truncate text-body-sm text-fg-muted">
                            Member since {formatDate(host.memberSince, "en-GB")} ·{" "}
                            {allProperties.filter((p) => p.hostId === host.id).length} listings
                          </p>
                        </div>
                        <VerificationBadge status={host.identityStatus} size="sm" />
                      </div>

                      {/* --------------------------------------- pre-checks */}
                      <ul className="mt-3 flex flex-wrap gap-2">
                        {checks.map((c) => (
                          <li key={c.label}>
                            <Badge tone={c.ok ? "success" : "danger"} size="sm">
                              {c.label}
                            </Badge>
                          </li>
                        ))}
                      </ul>

                      <ul className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-body-sm text-fg-muted">
                        <li className="inline-flex items-center gap-1.5 tnum">
                          <BedDouble className="size-3.5" aria-hidden />
                          {property.units.length} room type{property.units.length === 1 ? "" : "s"}
                        </li>
                        <li className="inline-flex items-center gap-1.5 tnum">
                          <Users className="size-3.5" aria-hidden />
                          Sleeps {property.maxOccupancy}
                        </li>
                        <li>Submitted {formatDate(submitted.slice(0, 10), "en-GB", "long")}</li>
                      </ul>

                      {property.moderationNotes && (
                        <div className="mt-3 rounded-lg border-l-2 border-warning bg-warning-bg p-3">
                          <p className="mb-1 text-body-sm font-semibold text-warning-fg">
                            Previously requested changes
                          </p>
                          <ul className="space-y-0.5">
                            {property.moderationNotes.map((n) => (
                              <li key={n.reason} className="text-body-sm text-warning-fg">
                                <strong>{n.reason}:</strong> {n.detail}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {failing.length > 0 && property.status === "pending_review" && (
                        <p className="mt-3 text-body-sm text-danger-fg">
                          {failing.length} automated check{failing.length === 1 ? "" : "s"} failing —
                          review carefully before approving.
                        </p>
                      )}

                      <div className="mt-4 flex flex-wrap gap-2">
                        <Button size="sm" asChild>
                          <Link href={`/admin/moderation/listings/${property.id}`}>Open full review</Link>
                        </Button>
                        {property.status === "pending_review" && (
                          /*
                           * The same three decisions as the full review page,
                           * and the same component behind them.
                           *
                           * These were three more buttons with no handler. A
                           * moderator clearing a queue works from this list,
                           * so leaving the action only on the detail page
                           * would still be a dead end at the point of use.
                           */
                          <ModerationDecision
                            propertyId={property.id}
                            status={property.status}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </DashboardShell>
  );
}
