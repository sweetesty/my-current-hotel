import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeft, Globe, Heart, Lock } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { PropertyCard } from "@/components/property/property-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { wishlists } from "@/lib/data/messaging";
import { propertiesById } from "@/lib/data/properties";
import { currentGuest } from "@/lib/data/users";
import { formatDate } from "@/lib/format";

type Props = { params: Promise<{ listId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { listId } = await params;
  const list = wishlists.find((w) => w.id === listId);
  return {
    title: list ? list.name : "List not found",
    robots: { index: false, follow: false },
  };
}

/**
 * One saved list.
 *
 * A private list 404s for anyone but its owner. A public one is readable by
 * anybody holding the link — that is what "public" means here, and the toggle
 * on the list says so before it is flipped.
 */
export default async function WishlistPage({ params }: Props) {
  const { listId } = await params;
  const user = currentGuest;

  const list = wishlists.find((w) => w.id === listId);
  if (!list) notFound();

  const isOwner = list.userId === user.id;
  if (!isOwner && !list.isPublic) notFound();

  // Saved properties that have since been unpublished are dropped rather than
  // rendered as broken cards — a listing can be removed after you save it.
  const saved = list.propertyIds
    .map((id) => propertiesById[id])
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  const unavailable = list.propertyIds.length - saved.length;

  return (
    <DashboardShell
      user={user}
      role="guest"
      tabs={guestTabs(user.id)}
      groups={guestNav(user.id)}
      title={list.name}
      subtitle={`${saved.length} saved · created ${formatDate(list.createdAt, "en-GB")}`}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft aria-hidden />} asChild>
            <Link href="/wishlists">All lists</Link>
          </Button>
          <Badge tone="neutral" size="sm">
            {list.isPublic ? (
              <span className="flex items-center gap-1">
                <Globe className="size-3" aria-hidden />
                Anyone with the link
              </span>
            ) : (
              <span className="flex items-center gap-1">
                <Lock className="size-3" aria-hidden />
                Private
              </span>
            )}
          </Badge>
        </div>

        {unavailable > 0 && (
          <p className="text-body-sm text-fg-muted">
            {unavailable} saved {unavailable === 1 ? "property is" : "properties are"} no longer
            available and {unavailable === 1 ? "is" : "are"} not shown.
          </p>
        )}

        {saved.length === 0 ? (
          <EmptyState
            icon={Heart}
            title="Nothing saved here yet"
            description="Tap the heart on any listing to add it to this list."
            primaryAction={{ label: "Browse stays", href: "/search" }}
          />
        ) : (
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {saved.map((property, i) => (
              <li key={property.id}>
                <PropertyCard property={property} saved priority={i < 3} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </DashboardShell>
  );
}
