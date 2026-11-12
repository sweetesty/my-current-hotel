import type { Metadata } from "next";
import Link from "next/link";
import { UserCheck } from "lucide-react";

import { HostApplicationReview } from "@/components/admin/host-application-review";
import { adminNav } from "@/components/layout/admin-nav";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { adminTabs } from "@/components/layout/mobile-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { formatDate } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = {
  title: "Host applications",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * Deciding who may host.
 *
 * Nothing reviewed the PERSON before 0092 — become_host() granted the role
 * to anyone who asked, and only the listing was ever moderated. This is the
 * queue that gate needs; without it the role can only be granted by running
 * SQL by hand.
 *
 * RLS lets an admin read every application and an applicant only their own,
 * so this reads through the caller's own client rather than the service key.
 */
export default async function AdminHostApplicationsPage() {
  const admin = await requireMyProfile();
  const supabase = await createClient();

  const { data } = await supabase
    .from("host_applications")
    .select("id, user_id, status, about, property_summary, submitted_at, decided_at, decision_note")
    .order("status", { ascending: true })
    .order("submitted_at", { ascending: true })
    .limit(100);

  /* eslint-disable @typescript-eslint/no-explicit-any */
  const applications = (data ?? []) as any[];

  // Names come from a second read rather than a join: host_applications has
  // no business carrying profile columns.
  const ids = [...new Set(applications.map((a) => a.user_id as string))];
  const names = new Map<string, string>();
  /**
   * Where their identity review stands.
   *
   * The decision this page asks for is "may this person host", and the
   * evidence for it is their documents — which live on a different screen.
   * Without this an admin approves a name and a sentence, which is not a
   * verification, and the two queues drift apart: somebody approved here
   * with no documents filed is approved on nothing at all.
   */
  const identity = new Map<string, string>();

  if (ids.length > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, display_name, identity_status")
      .in("id", ids);

    for (const p of profiles ?? []) {
      names.set(p.id as string, (p.display_name as string) ?? "Someone");
      identity.set(p.id as string, (p.identity_status as string) ?? "unverified");
    }
  }

  const pending = applications.filter((a) => a.status === "pending");
  const decided = applications.filter((a) => a.status !== "pending");

  return (
    <DashboardShell
      user={admin}
      role="admin"
      tabs={adminTabs()}
      groups={await adminNav()}
      title="Host applications"
      subtitle={
        pending.length > 0
          ? `${pending.length} waiting for a decision`
          : "Nobody is waiting"
      }
      backHref="/admin"
    >
      <div className="space-y-5">
        {pending.length === 0 && decided.length === 0 && (
          <EmptyState
            icon={UserCheck}
            title="No applications yet"
            description="When somebody applies to host, they appear here for a decision before they can list anything."
          />
        )}

        {pending.map((application) => (
          <Card key={application.id}>
            <CardHeader
              title={names.get(application.user_id) ?? "Someone"}
              description={`Applied ${formatDate(
                (application.submitted_at as string).slice(0, 10),
                "en-GB",
                "long",
              )}`}
            />
            <div className="space-y-4 px-5 pb-5">
              {application.property_summary && (
                <div>
                  <p className="text-overline text-fg-subtle">What they want to host</p>
                  <p className="text-body text-fg">{application.property_summary}</p>
                </div>
              )}

              {application.about && (
                <div>
                  <p className="text-overline text-fg-subtle">About them</p>
                  <p className="text-body-sm text-fg-muted">{application.about}</p>
                </div>
              )}

              {/*
                * The documents, or the fact that there are none.
                *
                * Approving someone to host is a decision about who they are,
                * and the evidence sits on the verification screen. Without
                * this an admin was approving a name and a sentence — and a
                * person with no documents on file looked exactly like a
                * person whose documents had been checked.
                */}
              {(() => {
                const status = identity.get(application.user_id) ?? "unverified";
                const verified = status === "verified";
                const submitted = status === "pending";

                return (
                  <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border-subtle bg-bg-subtle p-3">
                    <Badge tone={verified ? "success" : submitted ? "warning" : "danger"} size="sm">
                      {verified
                        ? "Identity verified"
                        : submitted
                          ? "Documents awaiting review"
                          : "No documents on file"}
                    </Badge>

                    {status === "unverified" ? (
                      <p className="text-body-sm text-fg-muted">
                        Nothing has been uploaded, so there is nothing to check against.
                      </p>
                    ) : (
                      <Button size="sm" variant="secondary" asChild>
                        <Link href={`/admin/users/${application.user_id}`}>Review documents</Link>
                      </Button>
                    )}
                  </div>
                );
              })()}

              <HostApplicationReview
                applicationId={application.id}
                name={names.get(application.user_id) ?? "this applicant"}
              />
            </div>
          </Card>
        ))}

        {decided.length > 0 && (
          <Card>
            <CardHeader title="Already decided" />
            <ul className="divide-y divide-border-subtle px-5 pb-5">
              {decided.map((application) => (
                <li key={application.id} className="py-3">
                  <p className="text-body text-fg">
                    {names.get(application.user_id) ?? "Someone"} ·{" "}
                    <span
                      className={
                        application.status === "approved" ? "text-success-fg" : "text-danger-fg"
                      }
                    >
                      {application.status}
                    </span>
                  </p>
                  {application.decision_note && (
                    <p className="text-body-sm text-fg-muted">{application.decision_note}</p>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </DashboardShell>
  );
}
