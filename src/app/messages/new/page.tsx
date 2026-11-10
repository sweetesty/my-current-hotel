import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft, ShieldCheck } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { NewMessageForm } from "@/components/messaging/new-message";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { bookingsForGuest } from "@/lib/data/bookings";
import { getProperty, propertiesById } from "@/lib/data/properties";
import { currentGuest, usersById } from "@/lib/data/users";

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
  const user = currentGuest;

  // Hosts reachable because of an existing booking.
  const fromBookings = bookingsForGuest(user.id)
    .map((b) => ({ booking: b, property: propertiesById[b.propertyId], host: usersById[b.hostId] }))
    .filter((x) => x.property && x.host);

  // Deduplicate: one entry per host, keeping the most recent booking.
  const seen = new Set<string>();
  const recipients = fromBookings
    .sort((a, b) => b.booking.checkIn.localeCompare(a.booking.checkIn))
    .filter((x) => {
      if (seen.has(x.host!.id)) return false;
      seen.add(x.host!.id);
      return true;
    })
    .map((x) => ({
      hostId: x.host!.id,
      hostName: x.host!.displayName,
      propertyId: x.property!.id,
      propertyTitle: x.property!.title,
      context: `Booking ${x.booking.ref}`,
    }));

  // An enquiry about a specific listing, arrived at from the listing page.
  const enquiry = propertyId ? getProperty(propertyId) : undefined;
  if (enquiry && !seen.has(enquiry.hostId)) {
    const host = usersById[enquiry.hostId];
    if (host) {
      recipients.unshift({
        hostId: host.id,
        hostName: host.displayName,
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
      tabs={guestTabs(user.id)}
      groups={guestNav(user.id)}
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
