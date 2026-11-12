import Link from "next/link";
import type { Metadata } from "next";
import { BadgeCheck, FileText, ShieldAlert } from "lucide-react";

import { IdentityDecision } from "@/components/admin/user-actions";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { adminNav } from "@/components/layout/admin-nav";
import { adminTabs } from "@/components/layout/mobile-tabs";
import { Badge, VerificationBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { SafeImage } from "@/components/ui/safe-image";
import { formatDate, formatRelativeTime } from "@/lib/format";
import { getAllProperties, getAllUsers } from "@/server/queries/admin";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = {
  title: "Host verification",
  robots: { index: false, follow: false },
};

/**
 * Never served from a cache.
 *
 * This is a work queue. A stale copy means an admin looks at it, sees
 * nothing, and closes the tab while somebody waits.
 */
export const dynamic = "force-dynamic";

/**
 * Identity verification queue.
 *
 * Ordered by how long the applicant has been waiting rather than by name — a
 * host who submitted documents five days ago is the one costing the platform
 * listings, and sorting alphabetically buries them.
 */
export default async function HostVerificationPage() {
  const admin = await requireMyProfile();

  const [users, allProperties] = await Promise.all([getAllUsers(500), getAllProperties(500)]);

  /**
   * Everyone waiting on a decision — applicants included.
   *
   * This required the host role, which made sense while hosting was granted
   * on request and the only people with documents on file were already
   * hosts. Under the application flow it hides exactly the people the queue
   * exists for: somebody who has uploaded their ID and is waiting to be
   * allowed to host has no host role yet, by definition.
   *
   * It was also why the sidebar said 3 and the page showed 2. The badge was
   * right; the list was dropping an applicant.
   */
  const pending = users
    .filter((u) => u.identityStatus === "pending")
    .sort((a, b) => a.memberSince.localeCompare(b.memberSince));

  const needsAttention = users.filter(
    (u) => u.roles.includes("host") && (u.identityStatus === "rejected" || u.identityStatus === "expired"),
  );

  const verified = users.filter((u) => u.roles.includes("host") && u.identityStatus === "verified");

  return (
    <DashboardShell
      user={admin}
      role="admin"
      tabs={adminTabs()}
      groups={await adminNav()}
      title="Host verification"
      subtitle={`${pending.length} awaiting review · ${verified.length} verified`}
    >
      <div className="space-y-5">
        <Alert tone="warning" icon={ShieldAlert} title="Handle documents carefully">
          Identity documents are the most sensitive data on the platform. Opening one is logged
          against your account. Download is disabled — review in place, record a decision, and the
          file is purged 30 days after verification completes.
        </Alert>

        {pending.length === 0 ? (
          <EmptyState
            icon={BadgeCheck}
            title="Nothing waiting"
            description="Every submitted application has a decision. New submissions appear here immediately."
            primaryAction={{ label: "All users", href: "/admin/users" }}
          />
        ) : (
          <Card>
            <CardHeader
              title={`${pending.length} awaiting review`}
              description="Oldest first — these hosts cannot publish until a decision is recorded."
            />
            <ul className="divide-y divide-border-subtle">
              {pending.map((u) => {
                const listings = allProperties.filter((p) => p.hostId === u.id);
                const blocked = listings.filter((p) => p.status !== "published").length;

                return (
                  <li key={u.id} className="flex flex-wrap items-start gap-4 p-5">
                    <span className="relative size-12 shrink-0 overflow-hidden rounded-full bg-brand-subtle">
                      <SafeImage
                        src={u.avatarUrl ?? ""}
                        alt=""
                        fill
                        sizes="48px"
                        className="object-cover"
                        wrapperClassName="absolute inset-0"
                      />
                    </span>

                    <div className="min-w-56 flex-1">
                      <Link
                        href={`/admin/users/${u.id}`}
                        className="text-body font-semibold text-fg hover:text-brand"
                      >
                        {u.displayName}
                      </Link>
                      <p className="text-body-sm text-fg-muted">{u.email}</p>
                      <p className="text-body-sm text-fg-subtle">
                        {u.city ? `${u.city}, ` : ""}
                        {u.countryCode} · applied {formatDate(u.memberSince, "en-GB")} (
                        {formatRelativeTime(u.memberSince)})
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <VerificationBadge status={u.identityStatus} size="sm" />
                        <Badge tone="neutral" size="sm">
                          {listings.length} listing{listings.length === 1 ? "" : "s"}
                        </Badge>
                        {blocked > 0 && (
                          <Badge tone="warning" size="sm">
                            {blocked} blocked from publishing
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap gap-2">
                      <Button size="sm" variant="secondary" leadingIcon={<FileText aria-hidden />} asChild>
                        <Link href={`/admin/users/${u.id}`}>Review documents</Link>
                      </Button>
                      <IdentityDecision userId={u.id} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}

        {needsAttention.length > 0 && (
          <Card>
            <CardHeader
              title="Rejected or expired"
              description="These hosts need to resubmit. Expired documents block payouts as well as publishing."
            />
            <ul className="divide-y divide-border-subtle">
              {needsAttention.map((u) => (
                <li key={u.id} className="flex flex-wrap items-center gap-4 p-5">
                  <div className="min-w-56 flex-1">
                    <Link
                      href={`/admin/users/${u.id}`}
                      className="text-body font-semibold text-fg hover:text-brand"
                    >
                      {u.displayName}
                    </Link>
                    <p className="text-body-sm text-fg-muted">{u.email}</p>
                  </div>
                  <VerificationBadge status={u.identityStatus} size="sm" />
                  <Button size="sm" variant="secondary" asChild>
                    <Link href={`/admin/users/${u.id}`}>Open</Link>
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </DashboardShell>
  );
}
