import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft, ShieldCheck } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { NewMessageForm } from "@/components/messaging/new-message";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { getGuestBadges } from "@/server/queries/badges";
import { getMyTrips } from "@/server/queries/bookings";
import { getPropertyById } from "@/server/queries/properties";
import { getPublicProfile, requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = {
  title: "New message",
  robots: { index: false, follow: false },
};

type Props = { searchParams: Promise<{ property?: string; host?: string }> };

/**
 * Start a conversation.
 *
 * Scoped to hosts the guest has a reason to contact: a property they are
 * enquiring about, or a host they have an existing booking with. There is no
 * free-text recipient field, because an open "message anyone" box on a
 * marketplace is a spam channel pointed at your own hosts.
 */
export default async function NewMessagePage({ searchParams }: Props) {
  const { property: propertyId, host: hostId } = await searchParams;

  const user = await requireMyProfile();

  /**
   * Hosts this guest has a reason to contact, from their REAL bookings.
   *
   * This read `bookingsForGuest(currentGuest.id)` and resolved hosts and
   * listings through the fixture maps, so the recipient list was one
   * hardcoded person's — and on a real account it was either empty or
   * somebody else's hosts entirely.
   *
   * getMyTrips is RLS-scoped to the caller and already carries the listing
   * title and host name, so no extra query is needed to build this list.
   */
  const [trips, badges] = await Promise.all([getMyTrips(), getGuestBadges(user.id)]);

  // One entry per host, keeping the most recent booking.
  const seen = new Set<string>();
  const recipients = trips
    .filter((b) => b.propertyTitle && b.hostId)
    .sort((a, b) => b.checkIn.localeCompare(a.checkIn))
    .filter((b) => {
      if (seen.has(b.hostId)) return false;
      seen.add(b.hostId);
      return true;
    })
    .map((b) => ({
      hostId: b.hostId,
      hostName: b.hostGivenName ?? "Your host",
      propertyId: b.propertyId,
      propertyTitle: b.propertyTitle!,
      context: `Booking ${b.ref}`,
    }));

  /**
   * An enquiry about a specific listing, arrived at from the listing page.
   *
   * The host's name comes from public_profiles rather than the property row:
   * `profiles` is self-only under RLS, so a guest cannot read their host's
   * record directly — the same constraint that printed "Hosted by —" on the
   * receipt until it was routed through the public view.
   */
  if (propertyId) {
    const enquiry = await getPropertyById(propertyId);
    if (enquiry && !seen.has(enquiry.hostId)) {
      const host = await getPublicProfile(enquiry.hostId);
      recipients.unshift({
        hostId: enquiry.hostId,
        hostName: host?.displayName ?? "The host",
        propertyId: enquiry.id,
        propertyTitle: enquiry.title,
        context: "Enquiry",
      });
    }
  }

  const preselect =
    recipients.find((r) => r.propertyId === propertyId)?.propertyId ??
    recipients.find((r) => r.hostId === hostId)?.propertyId ??
    recipients[0]?.propertyId;

  return (
    <DashboardShell
      user={user}
      role="guest"
      tabs={guestTabs(user.id, { messages: badges.messages })}
      groups={guestNav(user.id, badges)}
      title="New message"
      subtitle="Ask a host about a stay, before or after you book."
    >
      <div className="max-w-2xl space-y-5">
        <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft aria-hidden />} asChild>
          <Link href="/messages">Back to messages</Link>
        </Button>

        <Alert tone="info" icon={ShieldCheck} title="Keep it on the platform">
          Phone numbers and email addresses are hidden from messages until a booking is confirmed.
          That is not us being awkward — a conversation that moves to WhatsApp is one we cannot see
          if a dispute follows, and it is where off-platform payment scams start.
        </Alert>

        <NewMessageForm recipients={recipients} preselectPropertyId={preselect} />
      </div>
    </DashboardShell>
  );
}
