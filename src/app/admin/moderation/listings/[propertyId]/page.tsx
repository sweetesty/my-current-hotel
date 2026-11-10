import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  AlertTriangle, ArrowLeft, BedDouble, Check, ExternalLink, MapPin, MessageSquareWarning, Users, X,
} from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { adminNav } from "@/components/layout/admin-nav";
import { adminTabs } from "@/components/layout/mobile-tabs";
import { Badge, PropertyStatusBadge, VerificationBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { SafeImage } from "@/components/ui/safe-image";
import { amenityLabel, PROPERTY_TYPE_BY_KEY } from "@/lib/data/taxonomy";
import { formatDate, formatMoney } from "@/lib/format";
import { getPublicProfile } from "@/server/queries/profiles";
import { getPropertyById } from "@/server/queries/properties";
import { requireMyProfile } from "@/server/queries/profiles";

type Props = { params: Promise<{ propertyId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { propertyId } = await params;
  const property = await getPropertyById(propertyId);
  return {
    title: property ? `${property.title} · Moderation` : "Listing not found",
    robots: { index: false, follow: false },
  };
}

/**
 * Review one listing before it goes live.
 *
 * Structured as a checklist rather than a pretty preview, because the job here
 * is finding reasons NOT to publish: a missing registration number, an
 * unverified host, photos that do not match the description, an address that
 * cannot be real. The guest-facing view is one click away for the cases where
 * the marketing copy is what is in question.
 */
export default async function ListingModerationDetailPage({ params }: Props) {
  const { propertyId } = await params;
  const property = await getPropertyById(propertyId);
  if (!property) notFound();

  const admin = await requireMyProfile();
  const host = await getPublicProfile(property.hostId);
  const type = PROPERTY_TYPE_BY_KEY[property.propertyType];

  // The things that most often block approval, computed rather than asserted.
  const checks = [
    {
      ok: property.photos.length >= 5,
      label: "At least five photos",
      detail: `${property.photos.length} uploaded`,
    },
    {
      ok: property.description.length >= 200,
      label: "Description is substantial",
      detail: `${property.description.length} characters`,
    },
    {
      ok: host?.identityStatus === "verified",
      label: "Host identity verified",
      detail: host ? host.identityStatus : "host record missing",
    },
    {
      ok: Boolean(property.registrationNumber) || !requiresRegistration(property.countryCode),
      label: "Short-let registration",
      detail: property.registrationNumber
        ? property.registrationNumber
        : requiresRegistration(property.countryCode)
          ? "Required in this market and missing"
          : "Not required in this market",
    },
    {
      ok: property.units.length > 0,
      label: "At least one bookable unit",
      detail: `${property.units.length} unit${property.units.length === 1 ? "" : "s"}`,
    },
  ];

  const blocking = checks.filter((c) => !c.ok);

  return (
    <DashboardShell
      user={admin}
      role="admin"
      tabs={adminTabs()}
      groups={adminNav()}
      title={property.title}
      subtitle={`${type?.label ?? property.propertyType} · ${property.city}, ${property.country}`}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft aria-hidden />} asChild>
            <Link href="/admin/moderation/listings">Back to queue</Link>
          </Button>
          <Button variant="ghost" size="sm" trailingIcon={<ExternalLink aria-hidden />} asChild>
            <Link href={`/rooms/${property.slug}`}>View as a guest</Link>
          </Button>
        </div>

        {blocking.length > 0 ? (
          <Alert tone="warning" icon={AlertTriangle} title={`${blocking.length} issue${blocking.length === 1 ? "" : "s"} to resolve`}>
            Approving with outstanding issues is possible but logged against your account. Prefer
            requesting changes — the host gets the specific list below.
          </Alert>
        ) : (
          <Alert tone="success" icon={Check} title="All automated checks pass">
            Review the photos and description for accuracy, then approve.
          </Alert>
        )}

        {/* --------------------------------------------------------- decision */}
        <Card>
          <div className="flex flex-wrap items-center gap-3 p-5">
            <PropertyStatusBadge status={property.status} />
            <span className="min-w-40 flex-1 text-body-sm text-fg-muted">
              Submitted {formatDate(property.createdAt, "en-GB")}
              {property.publishedAt && ` · published ${formatDate(property.publishedAt, "en-GB")}`}
            </span>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" leadingIcon={<MessageSquareWarning aria-hidden />}>
                Request changes
              </Button>
              <Button variant="secondary" size="sm" className="text-danger-fg" leadingIcon={<X aria-hidden />}>
                Reject
              </Button>
              <Button size="sm" leadingIcon={<Check aria-hidden />}>
                Approve and publish
              </Button>
            </div>
          </div>
        </Card>

        {/* ---------------------------------------------------------- checks */}
        <Card>
          <CardHeader title="Automated checks" description="Computed from the listing, not self-reported." />
          <ul className="divide-y divide-border-subtle">
            {checks.map((c) => (
              <li key={c.label} className="flex items-center gap-3 px-5 py-3">
                <span
                  className={
                    c.ok
                      ? "flex size-5 shrink-0 items-center justify-center rounded-full bg-success-bg text-success-fg"
                      : "flex size-5 shrink-0 items-center justify-center rounded-full bg-warning-bg text-warning-fg"
                  }
                >
                  {c.ok ? <Check className="size-3" aria-hidden /> : <X className="size-3" aria-hidden />}
                </span>
                <span className="min-w-40 flex-1 text-body-sm text-fg">{c.label}</span>
                <span className="text-body-sm text-fg-muted">{c.detail}</span>
              </li>
            ))}
          </ul>
        </Card>

        <div className="grid gap-5 lg:grid-cols-2">
          {/* ---------------------------------------------------------- host */}
          <Card>
            <CardHeader title="Host" />
            {host ? (
              <div className="flex items-start gap-4 p-5 pt-0">
                <span className="relative size-12 shrink-0 overflow-hidden rounded-full bg-brand-subtle">
                  <SafeImage src={host.avatarUrl} alt="" fill sizes="48px" className="object-cover" wrapperClassName="absolute inset-0" />
                </span>
                <div className="min-w-0 flex-1">
                  <Link href={`/admin/users/${host.id}`} className="text-body font-semibold text-fg hover:text-brand">
                    {host.displayName}
                  </Link>
                  <p className="truncate text-body-sm text-fg-muted">{host.email}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <VerificationBadge status={host.identityStatus} size="sm" />
                    {host.isSuperhost && <Badge tone="brand" size="sm">Superhost</Badge>}
                    <Badge tone="neutral" size="sm">Joined {formatDate(host.memberSince, "en-GB")}</Badge>
                  </div>
                </div>
              </div>
            ) : (
              <p className="p-5 pt-0 text-body-sm text-fg-subtle">Host record missing.</p>
            )}
          </Card>

          {/* ------------------------------------------------------- location */}
          <Card>
            <CardHeader title="Location and capacity" />
            <dl className="divide-y divide-border-subtle">
              <Row icon={MapPin} label="Address" value={`${property.addressLine1}, ${property.city}${property.postalCode ? ` ${property.postalCode}` : ""}`} />
              <Row icon={MapPin} label="Market" value={`${property.country} (${property.countryCode})`} />
              <Row icon={BedDouble} label="Units" value={`${property.units.length} bookable`} />
              <Row
                icon={Users}
                label="Max occupancy"
                value={`${property.units.reduce((n, u) => n + u.maxOccupancy * u.instanceCount, 0)} guests across all units`}
              />
            </dl>
          </Card>
        </div>

        {/* ----------------------------------------------------------- photos */}
        <Card>
          <CardHeader title={`Photos (${property.photos.length})`} description="Check these match the description and the stated capacity." />
          <ul className="grid grid-cols-2 gap-3 p-5 pt-0 sm:grid-cols-3 lg:grid-cols-4">
            {property.photos.map((photo) => (
              <li key={photo.id} className="overflow-hidden rounded-lg border border-border-subtle">
                <span className="relative block aspect-[4/3] bg-bg-muted">
                  <SafeImage src={photo.url} alt={photo.alt} fill sizes="(max-width: 640px) 50vw, 25vw" className="object-cover" wrapperClassName="absolute inset-0" />
                </span>
                {photo.alt && <p className="truncate px-2 py-1.5 text-caption text-fg-subtle">{photo.alt}</p>}
              </li>
            ))}
          </ul>
        </Card>

        {/* ------------------------------------------------------ description */}
        <Card>
          <CardHeader title="Listing copy" />
          <div className="space-y-4 p-5 pt-0">
            <section>
              <h3 className="text-body-sm font-semibold text-fg">Summary</h3>
              <p className="text-body-sm text-fg-muted">{property.summary}</p>
            </section>
            <section>
              <h3 className="text-body-sm font-semibold text-fg">Description</h3>
              <p className="whitespace-pre-line text-body-sm text-fg-muted">{property.description}</p>
            </section>
            {property.amenityKeys.length > 0 && (
              <section>
                <h3 className="text-body-sm font-semibold text-fg">Amenities ({property.amenityKeys.length})</h3>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {property.amenityKeys.map((a: string) => (
                    <Badge key={a} tone="neutral" size="sm">{amenityLabel(a)}</Badge>
                  ))}
                </div>
              </section>
            )}
          </div>
        </Card>

        {/* ------------------------------------------------------------ units */}
        <Card>
          <CardHeader title={`Units (${property.units.length})`} />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left">
              <caption className="sr-only">Bookable units</caption>
              <thead className="border-y border-border-subtle bg-bg-subtle">
                <tr className="text-caption uppercase tracking-wide text-fg-subtle">
                  <th scope="col" className="px-5 py-3 font-semibold">Unit</th>
                  <th scope="col" className="px-5 py-3 font-semibold">Sleeps</th>
                  <th scope="col" className="px-5 py-3 font-semibold">Beds</th>
                  <th scope="col" className="px-5 py-3 text-right font-semibold">Base rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {property.units.map((u) => (
                  <tr key={u.id}>
                    <th scope="row" className="px-5 py-3 text-body-sm font-medium text-fg">{u.name}</th>
                    <td className="px-5 py-3 text-body-sm text-fg-muted tnum">{u.maxOccupancy}</td>
                    <td className="px-5 py-3 text-body-sm text-fg-muted tnum">{u.bedrooms} bed · {u.beds} beds · {u.bathrooms} bath</td>
                    <td className="px-5 py-3 text-right text-body-sm text-fg tnum">
                      {formatMoney(u.baseNightlyMinor, property.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </DashboardShell>
  );
}

/**
 * Markets that legally require a short-let registration number on the listing.
 * Kept here rather than in the data layer because it is a moderation policy,
 * not a property attribute — it changes when a city changes its rules.
 */
function requiresRegistration(countryCode: string) {
  return ["PT", "FR", "ES", "NL", "JP"].includes(countryCode);
}

function Row({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof MapPin;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-3 px-5 py-3">
      <Icon className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden />
      <dt className="min-w-28 text-body-sm text-fg-muted">{label}</dt>
      <dd className="min-w-0 flex-1 text-body-sm text-fg">{value}</dd>
    </div>
  );
}
