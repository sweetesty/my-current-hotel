import type { Metadata } from "next";
import { Lock, ScrollText } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { adminNav } from "@/components/layout/admin-nav";
import { adminTabs } from "@/components/layout/mobile-tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { formatDate, formatRelativeTime } from "@/lib/format";
import { getAllUsers, getAuditLog } from "@/server/queries/admin";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = { title: "Audit log", robots: { index: false, follow: false } };

const ACTION_TONE: Record<string, "danger" | "warning" | "success" | "info" | "neutral"> = {
  "user.suspended": "danger",
  "payout.held": "warning",
  "listing.changes_requested": "warning",
  "listing.published": "success",
  "dispute.resolved": "info",
  "refund.issued": "info",
  "config.commission_updated": "neutral",
};

export default async function AdminAuditPage() {
  const admin = await requireMyProfile();

  const [auditLog, users] = await Promise.all([getAuditLog(200), getAllUsers(500)]);
  const userMap = Object.fromEntries(users.map((x) => [x.id, x]));

  return (
    <DashboardShell
      user={admin}
      role="admin"
      tabs={adminTabs()}
      groups={await adminNav()}
      title="Audit log"
      subtitle="Every privileged action, permanently."
    >
      <div className="space-y-5">
        <Alert tone="info" icon={Lock} title="Append-only">
          There is no update or delete policy on this table for any role, including super admins.
          Entries can be read and exported, never altered. Retention is seven years.
        </Alert>

        <Card>
          <CardHeader title={`${auditLog.length} entries`} description="Newest first" />
          <ol className="divide-y divide-border-subtle">
            {auditLog.map((entry) => {
              // Undefined when the account has since been deleted: the audit entry
              // survives, the identity does not. See 0038.
              const actor = entry.actorId ? userMap[entry.actorId] : undefined;
              return (
                <li key={entry.id} className="flex flex-wrap items-start gap-4 p-5">
                  <span className="mt-1 flex size-9 shrink-0 items-center justify-center rounded-lg bg-bg-muted text-fg-muted">
                    <ScrollText className="size-4" aria-hidden />
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <Badge tone={ACTION_TONE[entry.action] ?? "neutral"} size="sm">
                        {entry.action}
                      </Badge>
                      <span className="text-body-sm text-fg-subtle">
                        {entry.entityType} · <span className="tnum">{entry.entityId}</span>
                      </span>
                    </div>
                    <p className="text-body text-fg">{entry.summary}</p>
                    <p className="mt-1 text-body-sm text-fg-muted">
                      {actor?.displayName}{" "}
                      <span className="text-fg-subtle">({entry.actorRole})</span> · from{" "}
                      <span className="tnum">{entry.ip}</span>
                    </p>
                  </div>

                  <div className="shrink-0 text-right">
                    <p className="text-body-sm text-fg tnum">
                      {formatDate(entry.createdAt.slice(0, 10), "en-GB")}
                    </p>
                    <p className="text-body-sm text-fg-subtle">
                      {formatRelativeTime(entry.createdAt)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </Card>
      </div>
    </DashboardShell>
  );
}
