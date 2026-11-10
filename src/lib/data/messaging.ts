import { bookingsById } from "./bookings";
import { propertiesById } from "./properties";
import type { Message, Notification, Thread, Wishlist } from "./types";

/**
 * Conversations.
 *
 * `body` is what the participants see. In production, messages sent before a
 * booking is confirmed are passed through a redaction filter — the raw text is
 * retained for trust-and-safety review but only moderators can read it. Thread
 * 4 below shows the redacted rendering.
 */

type MsgSeed = { from: "guest" | "host" | "system"; body: string; at: string; read?: boolean; event?: string };

type ThreadSeed = {
  id: string;
  context: Thread["context"];
  bookingId?: string;
  propertyId: string;
  guestId: string;
  hostId: string;
  subject: string;
  unreadFor?: string[];
  messages: MsgSeed[];
};

const threadSeeds: ThreadSeed[] = [
  {
    id: "thr_001",
    context: "booking",
    bookingId: "bkg_001",
    propertyId: "prp_marrakech_riad",
    guestId: "usr_guest_adaeze",
    hostId: "usr_host_fatima",
    subject: "Riad Dar Nour · 18–23 Dec",
    unreadFor: ["usr_guest_adaeze"],
    messages: [
      { from: "system", event: "booking_confirmed", body: "Booking MCH-7K4-2JX9 confirmed for 18–23 December.", at: "2026-10-14T19:33:12Z" },
      { from: "guest", body: "Hello! We land at Menara around 21:40 on the 18th, so we'll probably reach the taxi drop by 23:00. Is that too late for someone to meet us?", at: "2026-10-14T19:40:00Z" },
      { from: "host", body: "Not too late at all — someone is awake until midnight every night. When you land, send me a message and Youssef will wait for you at the Riad Zitoun Kdim drop. He'll have a lantern; the lanes are dark after ten.", at: "2026-10-14T20:12:00Z" },
      { from: "guest", body: "That's perfect, thank you. One more thing — is there somewhere nearby for a late dinner, or should we eat at the airport?", at: "2026-10-14T20:20:00Z" },
      { from: "host", body: "Eat at the airport if you are hungry. Everything near us closes by eleven except the food stalls on the square, which are fine but busy. I will leave bread, olives and a tagine from dinner in your room either way — it reheats well.", at: "2026-10-14T20:35:00Z" },
      { from: "guest", body: "You're very kind. See you on the 18th.", at: "2026-10-14T20:38:00Z" },
      { from: "host", body: "Safe travels. The courtyard will be warm.", at: "2026-11-01T09:15:00Z" },
    ],
  },
  {
    id: "thr_002",
    context: "booking",
    bookingId: "bkg_010",
    propertyId: "prp_lagos_penthouse",
    guestId: "usr_guest_grace",
    hostId: "usr_host_tunde",
    subject: "Lagoon-view penthouse · 3–8 Nov",
    unreadFor: ["usr_host_tunde"],
    messages: [
      { from: "system", event: "booking_confirmed", body: "Booking MCH-4F9-3KD2 confirmed for 3–8 November.", at: "2026-10-18T14:11:00Z" },
      { from: "guest", body: "Hi Tunde — we're travelling with our four-year-old. Do you have a cot, or should we bring a travel one?", at: "2026-10-18T14:30:00Z" },
      { from: "host", body: "I have a cot and a high chair, both clean and in the storage room. I'll set them up in the second bedroom before you arrive. Is there anything she won't eat? There's a supermarket downstairs and I usually leave milk and bread.", at: "2026-10-18T15:05:00Z" },
      { from: "guest", body: "No allergies, and milk would be a lifesaver after the flight. Thank you.", at: "2026-10-18T15:20:00Z" },
      { from: "guest", body: "Quick update — our flight moved to the evening, so we'll arrive around 20:00 rather than mid-afternoon. Still fine?", at: "2026-11-01T18:42:00Z" },
    ],
  },
  {
    id: "thr_003",
    context: "booking",
    bookingId: "bkg_012",
    propertyId: "prp_lekki_villa",
    guestId: "usr_guest_sofia",
    hostId: "usr_host_tunde",
    subject: "Lekki villa · Christmas week — request pending",
    unreadFor: ["usr_host_tunde"],
    messages: [
      { from: "system", event: "booking_requested", body: "Sofia requested 24–31 December for 8 guests. You have 24 hours to respond.", at: "2026-11-01T16:20:00Z" },
      { from: "guest", body: "Hello — eight of us, two families with four children between us. We're quiet, in bed by ten, and we'll treat the house well. We've stayed in Lagos twice before and can share references if that helps.", at: "2026-11-01T16:22:00Z" },
    ],
  },
  {
    id: "thr_004",
    context: "inquiry",
    propertyId: "prp_capetown_loft",
    guestId: "usr_guest_daniel",
    hostId: "usr_host_tunde",
    subject: "Warehouse loft · question before booking",
    messages: [
      { from: "guest", body: "Is the parking actually inside the building, or on the street? And how is the noise from Albert Road at night?", at: "2026-10-26T11:00:00Z" },
      { from: "host", body: "Parking is inside, behind a roller shutter, one bay included. Albert Road is busy until about eleven on weekends and quiet otherwise — the steel windows are double-glazed on the street side, which handles most of it. The mountain-facing bedroom is the quieter of the two.", at: "2026-10-26T11:48:00Z" },
      { from: "guest", body: "Great. Can I reach you on [phone number hidden] to arrange keys?", at: "2026-10-26T12:00:00Z" },
      { from: "system", body: "Contact details are hidden until a booking is confirmed. This protects both of you — bookings made off-platform aren't covered by our refund guarantee or damage protection.", at: "2026-10-26T12:00:01Z" },
      { from: "host", body: "Once you book, check-in details come through automatically — it's a keypad, so no handover needed.", at: "2026-10-26T12:30:00Z" },
    ],
  },
  {
    id: "thr_005",
    context: "booking",
    bookingId: "bkg_013",
    propertyId: "prp_jos_cabin",
    guestId: "usr_guest_daniel",
    hostId: "usr_host_tunde",
    subject: "Plateau cabin · staying now",
    messages: [
      { from: "system", event: "check_in", body: "Daniel checked in today. The exact address and access notes are now visible to them.", at: "2026-10-28T13:00:00Z" },
      { from: "guest", body: "We're in. The firewood was exactly where you said. It's colder than I expected — in a good way.", at: "2026-10-28T19:30:00Z" },
      { from: "host", body: "It catches everyone out. There are two extra blankets in the chest under the loft window. Sunrise is about 06:20 this week if you want it.", at: "2026-10-28T20:00:00Z" },
    ],
  },
  {
    id: "thr_006",
    context: "support",
    propertyId: "prp_abuja_apartment",
    bookingId: "bkg_027",
    guestId: "usr_guest_grace",
    hostId: "usr_host_zainab",
    subject: "Water pressure during stay · resolved",
    messages: [
      { from: "guest", body: "There's been no water pressure since this morning. I've messaged the host but wanted to raise it here too.", at: "2026-09-20T09:00:00Z" },
      { from: "system", body: "Support ticket SUP-2291 opened. A member of the team will respond within 2 hours.", at: "2026-09-20T09:01:00Z" },
      { from: "host", body: "I am so sorry — the pump has failed. A replacement is being fitted this afternoon. I'm refunding tonight in full regardless of how quickly it's fixed.", at: "2026-09-20T10:15:00Z" },
      { from: "system", event: "refund_issued", body: "A partial refund of ₦78,000 was issued to the original payment method. Funds usually appear within 3–5 working days.", at: "2026-09-20T10:40:00Z" },
    ],
  },
];

export const threads: Thread[] = threadSeeds.map((seed) => {
  const messages: Message[] = seed.messages.map((m, i) => ({
    id: `${seed.id}_msg_${i + 1}`,
    threadId: seed.id,
    senderId:
      m.from === "system" ? "system" : m.from === "guest" ? seed.guestId : seed.hostId,
    body: m.body,
    createdAt: m.at,
    isSystem: m.from === "system",
    systemEvent: m.event,
    readAt: m.read === false ? undefined : m.at,
  }));

  return {
    id: seed.id,
    context: seed.context,
    bookingId: seed.bookingId,
    propertyId: seed.propertyId,
    participantIds: [seed.guestId, seed.hostId],
    subject: seed.subject,
    lastMessageAt: messages[messages.length - 1]!.createdAt,
    unreadFor: seed.unreadFor ?? [],
    messages,
  };
});

export const threadsById = Object.fromEntries(threads.map((t) => [t.id, t])) as Record<string, Thread>;

export function threadsForUser(userId: string) {
  return threads
    .filter((t) => t.participantIds.includes(userId))
    .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
}

export function unreadCount(userId: string) {
  return threads.filter((t) => t.unreadFor.includes(userId)).length;
}

export function otherParticipant(thread: Thread, userId: string) {
  return thread.participantIds.find((id) => id !== userId) ?? thread.participantIds[0]!;
}

/* --------------------------------------------------------- notifications */

export const notifications: Notification[] = [
  {
    id: "ntf_001", userId: "usr_guest_adaeze", eventKey: "message_received",
    title: "Fatima replied about your Marrakech stay",
    body: "“Safe travels. The courtyard will be warm.”",
    href: "/messages/thr_001", icon: "message", createdAt: "2026-11-01T09:15:00Z",
  },
  {
    id: "ntf_002", userId: "usr_guest_adaeze", eventKey: "checkin_soon",
    title: "Abuja check-in in 8 days",
    body: "Your access code for Wuse II unlocks 48 hours before you arrive.",
    href: "/trips/MCH-3B8-5QW1", icon: "booking", createdAt: "2026-11-02T06:00:00Z",
  },
  {
    id: "ntf_003", userId: "usr_guest_adaeze", eventKey: "review_due",
    title: "How was the Ikoyi House?",
    body: "You have 6 days left to review your August stay.",
    href: "/trips/MCH-9M2-7TR4/review", icon: "review", readAt: "2026-10-30T10:00:00Z",
    createdAt: "2026-10-29T08:00:00Z",
  },
  {
    id: "ntf_010", userId: "usr_host_tunde", eventKey: "booking_request",
    title: "Christmas week request for the Lekki villa",
    body: "Sofia Almeida · 8 guests · 24–31 Dec. Respond within 24 hours.",
    href: "/host/reservations/MCH-6R3-9WZ8", icon: "booking", createdAt: "2026-11-01T16:20:00Z",
  },
  {
    id: "ntf_011", userId: "usr_host_tunde", eventKey: "message_received",
    title: "Grace changed her arrival time",
    body: "Now arriving around 20:00 on 3 November instead of mid-afternoon.",
    href: "/host/inbox/thr_002", icon: "message", createdAt: "2026-11-01T18:42:00Z",
  },
  {
    id: "ntf_012", userId: "usr_host_tunde", eventKey: "payout_sent",
    title: "Payout of ₦1,284,400 sent",
    body: "Covering 3 completed stays. Arriving in your GTBank account within 24 hours.",
    href: "/host/earnings/payouts", icon: "payout", readAt: "2026-10-31T12:00:00Z",
    createdAt: "2026-10-31T09:00:00Z",
  },
  {
    id: "ntf_013", userId: "usr_host_tunde", eventKey: "arrival_today",
    title: "Daniel is checking out tomorrow",
    body: "Plateau cabin · remember to confirm the firewood restock.",
    href: "/host/reservations/MCH-1N5-4BQ7", icon: "booking", createdAt: "2026-11-02T07:00:00Z",
  },
  {
    id: "ntf_020", userId: "usr_admin_emeka", eventKey: "listing_submitted",
    title: "New listing awaiting review",
    body: "Serviced two-bed in GRA Phase 2, Port Harcourt — submitted 4 days ago.",
    href: "/admin/moderation/listings/prp_ph_flat", icon: "alert", createdAt: "2026-10-29T14:22:00Z",
  },
  {
    id: "ntf_021", userId: "usr_admin_emeka", eventKey: "dispute_opened",
    title: "Damage claim opened on MCH-9B4-2WX6",
    body: "The Ikoyi House claims ₦180,000 for a no-show suite.",
    href: "/admin/finance/disputes", icon: "alert", createdAt: "2026-10-21T11:00:00Z",
  },
  {
    id: "ntf_022", userId: "usr_admin_emeka", eventKey: "verification_pending",
    title: "3 identity verifications waiting",
    body: "Oldest has been queued for 5 days — past the 72-hour SLA.",
    href: "/admin/users/verification", icon: "alert", createdAt: "2026-11-02T08:00:00Z",
  },
];

export function notificationsFor(userId: string) {
  return notifications
    .filter((n) => n.userId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function unreadNotificationCount(userId: string) {
  return notifications.filter((n) => n.userId === userId && !n.readAt).length;
}

/* -------------------------------------------------------------- wishlists */

export const wishlists: Wishlist[] = [
  {
    id: "wsh_001",
    userId: "usr_guest_adaeze",
    name: "Somewhere warm in January",
    propertyIds: ["prp_zanzibar_beach", "prp_marrakech_riad", "prp_calabar_resort"],
    isPublic: false,
    createdAt: "2026-09-02T10:00:00Z",
  },
  {
    id: "wsh_002",
    userId: "usr_guest_adaeze",
    name: "Work trips — Lagos & Abuja",
    propertyIds: ["prp_abuja_apartment", "prp_ikoyi_hotel", "prp_lagos_penthouse"],
    isPublic: false,
    createdAt: "2026-05-18T10:00:00Z",
  },
  {
    id: "wsh_003",
    userId: "usr_guest_adaeze",
    name: "One day",
    propertyIds: ["prp_lekki_villa", "prp_capetown_loft"],
    isPublic: true,
    createdAt: "2026-02-11T10:00:00Z",
  },
];

export function wishlistsFor(userId: string) {
  return wishlists.filter((w) => w.userId === userId);
}

export function savedPropertyIds(userId: string) {
  return new Set(wishlistsFor(userId).flatMap((w) => w.propertyIds));
}

/** Context strip shown above a thread: which booking and property it concerns. */
export function threadContext(thread: Thread) {
  return {
    property: propertiesById[thread.propertyId ?? ""],
    booking: thread.bookingId ? bookingsById[thread.bookingId] : undefined,
  };
}
