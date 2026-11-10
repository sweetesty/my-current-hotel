import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeft, Check, Clock, X } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { PropertyStatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { formatDate, formatRelativeTime } from "@/lib/format";
import { getPropertyById } from "@/server/queries/properties";
import { requireMyProfile } from "@/server/queries/profiles";

type Props = { params: Promise<{ propertyId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { propertyId } = await params;
  const property = await getPropertyById(propertyId);
  return {
    title: property ? `Review status · ${property.title}` : "Not found",
    robots: { index: false, follow: false },
  };
}

/**
 * Review status, from the host's side.
 *
 * The mirror of the admin moderation page: same checks, but phrased as "what
 * you need to do" rather than "what to decide". A host whose listing is stuck
 * in review should never have to ask support why — the specific blocking items
 * are listed here.
 */
export default async function ListingModerationStatusPage({ params }: Props) {
  const { propertyId } = await params;
  const property = await getPropertyById(propertyId);
  const host = await requireMyProfile();

  if (!property || property.hostId !== host.id) notFound();

  // The same computed checks the admin reviewer sees. Showing the host a
  // different list than the reviewer uses would be worse than showing none.
  const checks = [
    {
      ok: property.photos.length >= 5,
      label: "At least five photos",
      detail: `${property.photos.length} uploaded`,
      fix: "Add more photos from the listing editor.",
    },
    {
      ok: property.description.length >= 200,
      label: "A substantial description",
      detail: `${property.description.length} characters`,
      fix: "Describe the space, the area and who it suits.",
    },
    {
      ok: host.identityStatus === "verified",
      label: "Your identity verified",
      detail: host.identityStatus,
      fix: "Submit ID from your account settings. Nothing publishes until this clears.",
    },
    {
      ok: property.units.length > 0,
      label: "At least one bookable unit",
      detail: `${property.units.length} unit${property.units.length === 1 ? "" : "s"}`,
      fix: "Add a room type with a rate and an occupancy.",
    },
  ];

  const blocking = checks.filter((c) => !c.ok);

  const STATUS_COPY: Record<string, { tone: "info" | "warning" | "success" | "danger"; title: string; body: string }> = {
    draft: {
      tone: "info",
      title: "Not submitted yet",
      body: "This listing is only visible to you. Submit it for review when the checks below pass.",
    },
    pending_review: {
      tone: "info",
      title: "In the queue",
      body: "A person reviews every listing. Most decisions land within two business days.",
    },
    changes_requested: {
      tone: "warning",
      title: "Changes requested",
      body: "Make the changes below and resubmit. You keep your place in the queue.",
    },
    published: {
      tone: "success",
      title: "Live",
      body: "Guests can find and book this listing.",
    },
    unpublished: {
      tone: "info",
      title: "Unpublished",
      body: "Hidden from search by you. Republish whenever you are ready.",
    },
    suspended: {
      tone: "danger",
      title: "Suspended",
      body: "Removed by our team. Check your messages for the reason and what is needed to restore it.",
    },
    archived: {
      tone: "info",
      title: "Archived",
      body: "Kept for your records. Archived listings cannot be republished.",
    },
  };

  const copy = STATUS_COPY[property.status] ?? STATUS_COPY.draft!;

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title="Review status"
      subtitle={property.title}
    >
      <div className="max-w-3xl space-y-5">
        <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft aria-hidden />} asChild>
          <Link href={`/host/listings/${property.id}`}>Back to listing</Link>
        </Button>

        <Alert tone={copy.tone} title={copy.title}>
          {copy.body}
        </Alert>

        <Card>
          <div className="flex flex-wrap items-center gap-3 p-5">
            <PropertyStatusBadge status={property.status} />
            <span className="min-w-40 flex-1 text-body-sm text-fg-muted">
              Created {formatDate(property.createdAt, "en-GB")}
              {property.submittedAt && ` · submitted ${formatRelativeTime(property.submittedAt)}`}
              {property.publishedAt && ` · published ${formatDate(property.publishedAt, "en-GB")}`}
            </span>
            {(property.status === "draft" || property.status === "changes_requested") && (
              <Button size="sm" disabled={blocking.length > 0}>
                {blocking.length > 0 ? `${blocking.length} issue${blocking.length === 1 ? "" : "s"} to fix` : "Submit for review"}
              </Button>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Checks"
            description="Computed from your listing. These are exactly what the reviewer sees."
          />
          <ul className="divide-y divide-border-subtle">
            {checks.map((c) => (
              <li key={c.label} className="flex items-start gap-3 px-5 py-4">
                <span
                  className={
                    c.ok
                      ? "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-success-bg text-success-fg"
                      : "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-warning-bg text-warning-fg"
                  }
                >
                  {c.ok ? <Check className="size-3" aria-hidden /> : <X className="size-3" aria-hidden />}
                </span>
                <div className="min-w-40 flex-1">
                  <p className="text-body-sm font-medium text-fg">{c.label}</p>
                  <p className="text-body-sm text-fg-muted">{c.detail}</p>
                  {!c.ok && <p className="mt-1 text-body-sm text-fg-subtle">{c.fix}</p>}
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <div className="flex items-start gap-3 p-5">
            <Clock className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden />
            <p className="text-body-sm text-fg-muted">
              Nothing publishes automatically. A person checks that the photos match the
              description, the address is plausible and the capacity is realistic — it is the same
              filter that stops other hosts listing a property they do not have.
            </p>
          </div>
        </Card>
      </div>
    </DashboardShell>
  );
}
