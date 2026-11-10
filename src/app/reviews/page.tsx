import Link from "next/link";
import type { Metadata } from "next";
import { Clock, PenLine, Star } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { reviewDaysRemaining } from "@/components/reviews/review-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { SafeImage } from "@/components/ui/safe-image";
import { propertiesById } from "@/lib/data/properties";
import { reviewableBookings, reviewsByAuthor } from "@/lib/data/reviews";
import { currentGuest, usersById } from "@/lib/data/users";
import { formatDate, formatDateRange } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Reviews", robots: { index: false, follow: false } };

export default function GuestReviewsPage() {
  const user = currentGuest;

  // Still open, sorted by urgency — the one about to expire goes first.
  const pending = reviewableBookings(user.id)
    .map((b) => ({ booking: b, daysRemaining: reviewDaysRemaining(b.checkOut) }))
    .filter(({ daysRemaining }) => daysRemaining > 0)
    .sort((a, b) => a.daysRemaining - b.daysRemaining);

  const written = reviewsByAuthor(user.id).sort((a, b) =>
    (b.publishedAt ?? b.submittedAt).localeCompare(a.publishedAt ?? a.submittedAt),
  );

  return (
    <DashboardShell
      user={user}
      role="guest"
      tabs={guestTabs(user.id)}
      groups={guestNav(user.id)}
      title="Reviews"
      subtitle={
        pending.length > 0
          ? `${pending.length} stay${pending.length === 1 ? "" : "s"} waiting on you`
          : "Nothing waiting on you"
      }
    >
      <div className="max-w-3xl space-y-8">
        {/* ------------------------------------------------------- pending */}
        <section>
          <h2 className="mb-4 text-h2">Waiting on you</h2>

          {pending.length === 0 ? (
            <EmptyState
              icon={Star}
              size="sm"
              title="Nothing to review right now"
              description="After you check out of a stay you have 14 days to review it. We'll remind you."
              primaryAction={{ label: "See your trips", href: "/trips" }}
            />
          ) : (
            <ul className="space-y-4">
              {pending.map(({ booking, daysRemaining }) => {
                const property = propertiesById[booking.propertyId]!;
                const host = usersById[booking.hostId]!;
                const urgent = daysRemaining <= 3;

                return (
                  <li key={booking.id}>
                    <Card className={cn(urgent && "border-warning/40")}>
                      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
                        <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden rounded-lg bg-bg-muted sm:aspect-auto sm:size-24">
                          {property.photos[0] && (
                            <SafeImage
                              src={property.photos[0].url}
                              alt=""
                              fill
                              sizes="(max-width: 640px) 100vw, 96px"
                              className="object-cover"
                              wrapperClassName="absolute inset-0"
                            />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <h3 className="text-h3">
                            <Link href={`/rooms/${property.slug}`} className="hover:text-brand">
                              {property.title}
                            </Link>
                          </h3>
                          <p className="mt-0.5 text-body-sm text-fg-muted tnum">
                            {formatDateRange(booking.checkIn, booking.checkOut, "en-GB")} · hosted by{" "}
                            {host.givenName}
                          </p>
                          <Badge
                            tone={urgent ? "warning" : "neutral"}
                            size="sm"
                            className="mt-2"
                          >
                            <Clock aria-hidden />
                            {daysRemaining} day{daysRemaining === 1 ? "" : "s"} left
                          </Badge>
                        </div>

                        <Button asChild leadingIcon={<PenLine aria-hidden />} className="shrink-0">
                          <Link href={`/trips/${booking.ref}/review`}>Write review</Link>
                        </Button>
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* ------------------------------------------------------- written */}
        {written.length > 0 && (
          <section className="border-t border-border-subtle pt-8">
            <h2 className="mb-1 text-h2">Reviews you&apos;ve written</h2>
            <p className="mb-4 text-body text-fg-muted">
              Published reviews are permanent. Contact support if one needs correcting.
            </p>

            <ul className="space-y-4">
              {written.map((review) => {
                const property = propertiesById[review.propertyId]!;
                return (
                  <li key={review.id}>
                    <Card>
                      <div className="p-5">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h3 className="text-h3">
                              <Link href={`/rooms/${property.slug}`} className="hover:text-brand">
                                {property.title}
                              </Link>
                            </h3>
                            <p className="mt-0.5 text-body-sm text-fg-muted">
                              Stayed {formatDate(review.stayedOn, "en-GB")}
                              {review.publishedAt &&
                                ` · published ${formatDate(review.publishedAt.slice(0, 10), "en-GB")}`}
                            </p>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            {Array.from({ length: 5 }).map((_, i) => (
                              <Star
                                key={i}
                                className={cn(
                                  "size-4",
                                  i < review.ratingOverall
                                    ? "fill-accent text-accent"
                                    : "fill-transparent text-border-strong",
                                )}
                                aria-hidden
                              />
                            ))}
                            <span className="sr-only">{review.ratingOverall} out of 5</span>
                          </div>
                        </div>

                        <p className="mt-3 text-body text-fg">{review.body}</p>

                        {review.status === "pending" && (
                          <p className="mt-3 rounded-lg bg-info-bg px-3 py-2 text-body-sm text-info-fg">
                            Not published yet — waiting on the host&apos;s review, or the window
                            closing.
                          </p>
                        )}

                        {review.response && (
                          <div className="mt-4 rounded-lg border-l-2 border-brand bg-bg-subtle p-3.5">
                            <p className="mb-1 text-body-sm font-semibold text-fg">
                              Response from the host
                            </p>
                            <p className="text-body-sm text-fg-muted">{review.response.body}</p>
                          </div>
                        )}
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </DashboardShell>
  );
}
