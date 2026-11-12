import type { Metadata } from "next";
import { CalendarSync } from "lucide-react";

import { ChangeRequestReview } from "@/components/host/change-request-review";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { EmptyState } from "@/components/ui/feedback";
import { getChangeRequests } from "@/server/queries/change-requests";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = {
  title: "Date changes",
  robots: { index: false, follow: false },
};

/**
 * Where a host answers a guest's request to move their dates.
 *
 * This screen did not exist. `request_booking_change` and
 * `decide_booking_change` were both in the database and the guest's side was
 * built, so a guest could ask and be told "the host has been notified" — but
 * no host could ever see the request, let alone answer it. Every request sat
 * pending forever.
 *
 * Approving moves the dates against the exclusion constraint, so a clash with
 * another booking rolls the whole decision back rather than producing two
 * reservations for one room. That is enforced in the database; this page just
 * has to present the decision honestly.
 */
export default async function HostChangeRequestsPage() {
  const host = await requireMyProfile();
  const requests = await getChangeRequests();

  const pending = requests.filter((r) => r.status === "pending");
  const decided = requests.filter((r) => r.status !== "pending");

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title="Date changes"
      subtitle={
        pending.length > 0
          ? `${pending.length} waiting on your answer`
          : "Nothing waiting on you"
      }
    >
      <div className="max-w-4xl space-y-6">
        <section>
          <h2 className="mb-3 text-h2">Waiting on you</h2>
          {pending.length === 0 ? (
            <EmptyState
              icon={CalendarSync}
              size="sm"
              title="No change requests"
              description="When a guest asks to move their dates, it appears here with the new price before you decide."
            />
          ) : (
            <ul className="space-y-4">
              {pending.map((request) => (
                <li key={request.id}>
                  <ChangeRequestReview request={request} />
                </li>
              ))}
            </ul>
          )}
        </section>

        {decided.length > 0 && (
          <section className="border-t border-border-subtle pt-6">
            <h2 className="mb-3 text-h2">Already answered</h2>
            <ul className="space-y-4">
              {decided.map((request) => (
                <li key={request.id}>
                  <ChangeRequestReview request={request} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </DashboardShell>
  );
}
