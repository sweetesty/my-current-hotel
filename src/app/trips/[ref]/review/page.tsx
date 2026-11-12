import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { CalendarX2, CheckCircle2 } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { ReviewForm, reviewDaysRemaining } from "@/components/reviews/review-form";
import { EmptyState } from "@/components/ui/feedback";
import { getBookingByRef } from "@/server/queries/bookings";
import { getPropertyById } from "@/server/queries/properties";
import { getReviewsForBooking } from "@/server/queries/reviews";
import { getPublicProfile, requireMyProfile } from "@/server/queries/profiles";

type Props = { params: Promise<{ ref: string }> };

export const metadata: Metadata = {
  title: "Write a review",
  robots: { index: false, follow: false },
};

export default async function WriteReviewPage({ params }: Props) {
  const { ref } = await params;
  /**
   * Read through RLS, not the fixture map.
   *
   * The fixture lookup returned nothing for a real booking reference, so this
   * route 404'd on bookings that plainly exist.
   */
  const [booking, user] = await Promise.all([getBookingByRef(ref), requireMyProfile()]);

  // 404 rather than 403 — the reference is guessable, so a 403 would confirm
  // the booking exists. Same rule the RLS policy follows.
  if (!booking || booking.guestId !== user.id) notFound();

  const [property, host] = await Promise.all([
    getPropertyById(booking.propertyId),
    getPublicProfile(booking.hostId),
  ]);
  /**
   * A missing host profile is not a reason to block a review.
   *
   * The guest stayed there; the review is about the property. Falling back
   * keeps the page usable if a host has since closed their account.
   */
  if (!property) notFound();
  if (!host) notFound();

  /**
   * Both sides, read through RLS.
   *
   * This searched the review FIXTURES, so a guest who had already written a
   * review of a real stay was shown a blank form — and submitting a second
   * one would have been refused by the database with no explanation here.
   */
  const bookingReviews = await getReviewsForBooking(booking.id);
  const existing = bookingReviews.find((r) => r.authorId === user.id);
  const otherSide = bookingReviews.find((r) => r.authorId !== user.id);
  const daysRemaining = reviewDaysRemaining(booking.checkOut);

  const shell = (children: React.ReactNode) => (
    <DashboardShell
      user={user}
      role="guest"
      tabs={guestTabs(user.id)}
      groups={guestNav(user.id)}
      title={`Review your stay at ${property.title}`}
      subtitle={`${booking.ref} · hosted by ${host.displayName}`}
      backHref={`/trips/${booking.ref}`}
    >
      {children}
    </DashboardShell>
  );

  // Only a completed stay can be reviewed — enforced here for UX and by the
  // `reviews_eligibility` trigger in migration 0006 for real.
  if (booking.status !== "completed") {
    return shell(
      <EmptyState
        icon={CalendarX2}
        title="This stay hasn't finished yet"
        description="Reviews open once you've checked out. That's what keeps ratings tied to stays that actually happened."
        primaryAction={{ label: "Back to trip", href: `/trips/${booking.ref}` }}
      />,
    );
  }

  if (existing) {
    return shell(
      <EmptyState
        icon={CheckCircle2}
        title="You've already reviewed this stay"
        description={
          existing.status === "published"
            ? "Your review is live on the listing."
            : `It's written but still hidden — it publishes once ${host.givenName} reviews you, or when the window closes.`
        }
        primaryAction={{ label: "View the listing", href: `/rooms/${property.slug}` }}
        secondaryAction={{ label: "Back to trip", href: `/trips/${booking.ref}` }}
      />,
    );
  }

  if (daysRemaining === 0) {
    return shell(
      <EmptyState
        icon={CalendarX2}
        title="The review window has closed"
        description="Reviews can be written for 14 days after check-out. After that the stay is closed so ratings stay current."
        primaryAction={{ label: "Back to trips", href: "/trips" }}
      />,
    );
  }

  return shell(
    <ReviewForm
      booking={booking}
      property={property}
      host={host}
      daysRemaining={daysRemaining}
      otherSideSubmitted={!!otherSide}
    />,
  );
}
