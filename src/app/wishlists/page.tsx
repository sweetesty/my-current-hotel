import Link from "next/link";
import type { Metadata } from "next";
import { Globe, Heart, Lock, Plus } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { SafeImage } from "@/components/ui/safe-image";
import { getGuestBadges } from "@/server/queries/badges";
import { requireMyProfile } from "@/server/queries/profiles";
import { getMyWishlists } from "@/server/queries/wishlists";
import { formatDate, formatMoney } from "@/lib/format";

export const metadata: Metadata = { title: "Saved", robots: { index: false, follow: false } };

export default async function WishlistsPage() {
  /**
   * The caller's own lists, through RLS.
   *
   * This read `wishlistsFor(currentGuest.id)` — a hardcoded fixture person —
   * so a brand-new account opened Saved and found three lists and eight
   * properties belonging to somebody who does not exist.
   */
  const user = await requireMyProfile();
  const [lists, badges] = await Promise.all([getMyWishlists(), getGuestBadges(user.id)]);

  return (
    <DashboardShell
      user={user}
      role="guest"
      tabs={guestTabs(user.id, { messages: badges.messages })}
      groups={guestNav(user.id, badges)}
      title="Saved places"
      subtitle={`${lists.length} list${lists.length === 1 ? "" : "s"} · ${lists.reduce((n, l) => n + l.properties.length, 0)} propert${lists.reduce((n, l) => n + l.properties.length, 0) === 1 ? "y" : "ies"}`}
      actions={
        <Button leadingIcon={<Plus aria-hidden />} asChild>
          <Link href="/wishlists/new">New list</Link>
        </Button>
      }
    >
      {lists.length === 0 ? (
        <EmptyState
          icon={Heart}
          title="Nothing saved yet"
          description="Tap the heart on any listing to keep it here. Lists are private unless you choose to share them."
          primaryAction={{ label: "Browse stays", href: "/search" }}
        />
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {lists.map((list) => {
            const props = list.properties;
            /*
             * The cheapest saved place, for the "From ₦x a night" line.
             *
             * A property with no active room prices at 0, which would always
             * win this comparison and advertise a free stay — so those are
             * excluded rather than ranked.
             */
            const priced = props.filter((p) => p.minNightlyMinor > 0);
            const cheapest = priced.length
              ? priced.reduce((min, p) => (p.minNightlyMinor < min.minNightlyMinor ? p : min))
              : null;

            return (
              <li key={list.id}>
                <Card interactive className="relative h-full overflow-hidden">
                  {/* Collage: one large tile plus a stacked pair. */}
                  <div className="grid aspect-[3/2] grid-cols-3 gap-0.5 bg-bg-muted">
                    {props.slice(0, 3).map((p, i) => (
                      <div
                        key={p.id}
                        className={`relative ${i === 0 ? "col-span-2 row-span-2" : ""}`}
                      >
                        {p.photoUrl && (
                          <SafeImage
                            src={p.photoUrl}
                            alt=""
                            fill
                            sizes="(max-width: 640px) 100vw, 33vw"
                            className="object-cover"
                            wrapperClassName="absolute inset-0"
                          />
                        )}
                      </div>
                    ))}
                    {props.length < 3 &&
                      Array.from({ length: 3 - props.length }).map((_, i) => (
                        <div key={`fill-${i}`} className="bg-bg-muted" />
                      ))}
                  </div>

                  <div className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="text-h3">
                        <Link href={`/wishlists/${list.id}`} className="after:absolute after:inset-0">
                          {list.name}
                        </Link>
                      </h2>
                      <Badge tone={list.isPublic ? "info" : "neutral"} size="sm">
                        {list.isPublic ? <Globe aria-hidden /> : <Lock aria-hidden />}
                        {list.isPublic ? "Shared" : "Private"}
                      </Badge>
                    </div>

                    <p className="mt-1 text-body-sm text-fg-muted tnum">
                      {props.length} {props.length === 1 ? "place" : "places"} · saved{" "}
                      {formatDate(list.createdAt, "en-GB")}
                    </p>

                    {cheapest && (
                      <p className="mt-2 text-body-sm text-fg-muted tnum">
                        From{" "}
                        <span className="font-semibold text-fg">
                          {formatMoney(cheapest.minNightlyMinor, cheapest.currency)}
                        </span>{" "}
                        a night
                      </p>
                    )}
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
