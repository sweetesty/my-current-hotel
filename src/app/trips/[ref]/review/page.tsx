import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { CalendarX2, CheckCircle2 } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { ReviewForm, reviewDaysRemaining } from "@/components/reviews/review-form";
import { EmptyState } from "@/components/ui/feedback";
import { getBookingByRef } from "@/lib/data/bookings";
import { propertiesById } from "@/lib/data/properties";
import { reviews } from "@/lib/data/reviews";
import { currentGuest, usersById } from "@/lib/data/users";

type Props = { params: Promise<{ ref: string }> };

export const metadata: Metadata = {
  title: "Write a review",
  robots: { index: false, follow: false },
};

export default async function WriteReviewPage({ params }: Props) {
  const { ref } = await params;
  const user = currentGuest;
  const booking = getBookingByRef(ref);

  // 404 rather than 403 — the reference is guessable, so a 403 would confirm
  // the booking exists. Same rule the RLS policy follows.
  if (!booking || booking.guestId !== user.id) notFound();

  const property = propertiesById[booking.propertyId]!;
  const host = usersById[booking.hostId]!;

  const existing = reviews.find(
    (r) => r.bookingId === booking.id && r.authorId === user.id,
  );
  const otherSide = reviews.find(
    (r) => r.bookingId === booking.id && r.authorId !== user.id,
  );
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
