import { quote } from "@/lib/pricing";
import { propertiesById } from "./properties";
import type { Booking, BookingStatus, PaymentStatus } from "./types";

/**
 * Demo reservations.
 *
 * Totals are NOT hand-written — each booking is priced through the same
 * `quote()` engine the checkout uses, so the sample data cannot drift from the
 * pricing rules. If the fee model changes, these figures change with it.
 */

type Seed = {
  id: string;
  ref: string;
  propertyId: string;
  unitId: string;
  guestId: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children?: number;
  rooms?: number;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  createdAt: string;
  confirmedAt?: string;
  cancelledAt?: string;
  cancelledBy?: "guest" | "host" | "admin";
  cancellationReason?: string;
  refundPct?: number;
  guestMessage?: string;
  specialRequests?: string;
  instanceLabel?: string;
  holdExpiresAt?: string;
};

const seeds: Seed[] = [
  /* --- Adaeze (demo guest) ------------------------------------------- */
  {
    id: "bkg_001", ref: "MCH-7K4-2JX9", propertyId: "prp_marrakech_riad", unitId: "unt_marrakech_terrace",
    guestId: "usr_guest_adaeze", checkIn: "2026-12-18", checkOut: "2026-12-23", adults: 2,
    status: "confirmed", paymentStatus: "succeeded", createdAt: "2026-10-14T19:32:00Z",
    confirmedAt: "2026-10-14T19:33:12Z", instanceLabel: "Terrace suite 2",
    guestMessage: "Arriving late, around 23:00 — is someone able to meet us at the taxi drop?",
    specialRequests: "Late arrival (23:00). Quiet room if possible.",
  },
  {
    id: "bkg_002", ref: "MCH-3B8-5QW1", propertyId: "prp_abuja_apartment", unitId: "unt_abuja_main",
    guestId: "usr_guest_adaeze", checkIn: "2026-11-10", checkOut: "2026-11-14", adults: 1,
    status: "confirmed", paymentStatus: "succeeded", createdAt: "2026-10-27T08:05:00Z",
    confirmedAt: "2026-10-27T08:06:40Z", specialRequests: "Early check-in if the flat is free.",
  },
  {
    id: "bkg_003", ref: "MCH-9M2-7TR4", propertyId: "prp_ikoyi_hotel", unitId: "unt_ikoyi_deluxe",
    guestId: "usr_guest_adaeze", checkIn: "2026-08-02", checkOut: "2026-08-05", adults: 2,
    status: "completed", paymentStatus: "succeeded", createdAt: "2026-07-11T12:00:00Z",
    confirmedAt: "2026-07-11T12:01:00Z", instanceLabel: "Room 204",
  },
  {
    id: "bkg_004", ref: "MCH-5X7-1LP6", propertyId: "prp_jos_cabin", unitId: "unt_jos_cabin_main",
    guestId: "usr_guest_adaeze", checkIn: "2026-04-12", checkOut: "2026-04-15", adults: 2,
    status: "completed", paymentStatus: "succeeded", createdAt: "2026-03-02T17:40:00Z",
    confirmedAt: "2026-03-02T17:41:00Z",
  },
  {
    id: "bkg_005", ref: "MCH-2H6-8ND3", propertyId: "prp_capetown_loft", unitId: "unt_capetown_main",
    guestId: "usr_guest_adaeze", checkIn: "2026-02-20", checkOut: "2026-02-26", adults: 2,
    status: "cancelled_guest", paymentStatus: "refunded", createdAt: "2026-01-04T10:20:00Z",
    confirmedAt: "2026-01-04T10:21:00Z", cancelledAt: "2026-01-29T09:00:00Z",
    cancelledBy: "guest", cancellationReason: "Work trip moved", refundPct: 100,
  },

  /* --- Tunde's properties (demo host) --------------------------------- */
  {
    id: "bkg_010", ref: "MCH-4F9-3KD2", propertyId: "prp_lagos_penthouse", unitId: "unt_lagos_penthouse_main",
    guestId: "usr_guest_grace", checkIn: "2026-11-03", checkOut: "2026-11-08", adults: 2, children: 1,
    status: "confirmed", paymentStatus: "succeeded", createdAt: "2026-10-18T14:10:00Z",
    confirmedAt: "2026-10-18T14:11:00Z", specialRequests: "Travelling with a 4-year-old — cot if you have one.",
  },
  {
    id: "bkg_011", ref: "MCH-8T1-6MV5", propertyId: "prp_lagos_penthouse", unitId: "unt_lagos_penthouse_main",
    guestId: "usr_guest_daniel", checkIn: "2026-11-20", checkOut: "2026-11-24", adults: 2,
    status: "confirmed", paymentStatus: "succeeded", createdAt: "2026-10-30T11:45:00Z",
    confirmedAt: "2026-10-30T11:46:00Z",
  },
  {
    id: "bkg_012", ref: "MCH-6R3-9WZ8", propertyId: "prp_lekki_villa", unitId: "unt_lekki_villa_main",
    guestId: "usr_guest_sofia", checkIn: "2026-12-24", checkOut: "2026-12-31", adults: 6, children: 2,
    status: "pending_host", paymentStatus: "requires_payment", createdAt: "2026-11-01T16:20:00Z",
    guestMessage: "Eight of us for Christmas week — two families. We are quiet, in bed by ten, and we will treat the house well.",
  },
  {
    id: "bkg_013", ref: "MCH-1N5-4BQ7", propertyId: "prp_jos_cabin", unitId: "unt_jos_cabin_main",
    guestId: "usr_guest_daniel", checkIn: "2026-10-28", checkOut: "2026-11-04", adults: 2,
    status: "in_stay", paymentStatus: "succeeded", createdAt: "2026-09-30T09:00:00Z",
    confirmedAt: "2026-09-30T09:01:00Z",
  },
  {
    id: "bkg_014", ref: "MCH-7C2-5JH1", propertyId: "prp_lekki_villa", unitId: "unt_lekki_villa_main",
    guestId: "usr_guest_grace", checkIn: "2026-09-05", checkOut: "2026-09-12", adults: 5,
    status: "completed", paymentStatus: "succeeded", createdAt: "2026-07-29T13:00:00Z",
    confirmedAt: "2026-07-29T13:02:00Z",
  },
  {
    id: "bkg_015", ref: "MCH-3V8-7XK4", propertyId: "prp_lagos_penthouse", unitId: "unt_lagos_penthouse_main",
    guestId: "usr_guest_sofia", checkIn: "2026-08-14", checkOut: "2026-08-19", adults: 2,
    status: "completed", paymentStatus: "succeeded", createdAt: "2026-06-20T10:00:00Z",
    confirmedAt: "2026-06-20T10:01:00Z",
  },
  {
    id: "bkg_016", ref: "MCH-9D4-2PT6", propertyId: "prp_capetown_loft", unitId: "unt_capetown_main",
    guestId: "usr_guest_grace", checkIn: "2026-11-15", checkOut: "2026-11-19", adults: 3,
    status: "confirmed", paymentStatus: "succeeded", createdAt: "2026-10-22T18:30:00Z",
    confirmedAt: "2026-10-22T18:31:00Z",
  },
  {
    id: "bkg_017", ref: "MCH-5G7-8RN2", propertyId: "prp_jos_cabin", unitId: "unt_jos_cabin_main",
    guestId: "usr_guest_sofia", checkIn: "2026-11-21", checkOut: "2026-11-23", adults: 2,
    status: "hold", paymentStatus: "requires_payment", createdAt: "2026-11-02T08:12:00Z",
    holdExpiresAt: "2026-11-02T08:27:00Z",
  },
  {
    id: "bkg_018", ref: "MCH-2L9-6FC5", propertyId: "prp_lekki_villa", unitId: "unt_lekki_villa_main",
    guestId: "usr_guest_ibrahim", checkIn: "2026-10-02", checkOut: "2026-10-06", adults: 4,
    status: "cancelled_host", paymentStatus: "refunded", createdAt: "2026-09-12T11:00:00Z",
    confirmedAt: "2026-09-12T11:05:00Z", cancelledAt: "2026-09-20T15:40:00Z",
    cancelledBy: "host", cancellationReason: "Burst pipe in the main bathroom — property unusable", refundPct: 100,
  },

  /* --- other hosts ----------------------------------------------------- */
  {
    id: "bkg_020", ref: "MCH-8W3-1YT7", propertyId: "prp_ikoyi_hotel", unitId: "unt_ikoyi_classic",
    guestId: "usr_guest_daniel", checkIn: "2026-11-06", checkOut: "2026-11-09", adults: 1,
    status: "confirmed", paymentStatus: "succeeded", createdAt: "2026-10-31T07:15:00Z",
    confirmedAt: "2026-10-31T07:16:00Z", instanceLabel: "Room 112",
  },
  {
    id: "bkg_021", ref: "MCH-4K1-9SB3", propertyId: "prp_zanzibar_beach", unitId: "unt_zanzibar_main",
    guestId: "usr_guest_adaeze", checkIn: "2027-01-08", checkOut: "2027-01-15", adults: 2,
    status: "confirmed", paymentStatus: "succeeded", createdAt: "2026-10-30T20:00:00Z",
    confirmedAt: "2026-10-30T20:02:00Z", instanceLabel: "Bungalow 3",
  },
  {
    id: "bkg_022", ref: "MCH-6P5-3MG8", propertyId: "prp_calabar_resort", unitId: "unt_calabar_forest",
    guestId: "usr_guest_grace", checkIn: "2026-12-05", checkOut: "2026-12-09", adults: 2, children: 2,
    status: "confirmed", paymentStatus: "succeeded", createdAt: "2026-10-09T12:30:00Z",
    confirmedAt: "2026-10-09T12:31:00Z",
  },
  {
    id: "bkg_023", ref: "MCH-1J8-7VD4", propertyId: "prp_accra_guesthouse", unitId: "unt_accra_family",
    guestId: "usr_guest_sofia", checkIn: "2026-11-12", checkOut: "2026-11-16", adults: 2, children: 2,
    status: "pending_host", paymentStatus: "requires_payment", createdAt: "2026-11-01T09:40:00Z",
    guestMessage: "Is the family room on the ground floor? One of us cannot manage stairs easily.",
  },
  {
    id: "bkg_024", ref: "MCH-7Q2-5HL9", propertyId: "prp_marrakech_riad", unitId: "unt_marrakech_standard",
    guestId: "usr_guest_grace", checkIn: "2026-10-01", checkOut: "2026-10-05", adults: 2,
    status: "completed", paymentStatus: "succeeded", createdAt: "2026-08-18T14:00:00Z",
    confirmedAt: "2026-08-18T14:01:00Z",
  },
  {
    id: "bkg_025", ref: "MCH-3Z6-8KN1", propertyId: "prp_zanzibar_beach", unitId: "unt_zanzibar_main",
    guestId: "usr_guest_daniel", checkIn: "2026-06-14", checkOut: "2026-06-21", adults: 2,
    status: "completed", paymentStatus: "succeeded", createdAt: "2026-04-22T10:00:00Z",
    confirmedAt: "2026-04-22T10:01:00Z",
  },
  {
    id: "bkg_026", ref: "MCH-9B4-2WX6", propertyId: "prp_ikoyi_hotel", unitId: "unt_ikoyi_suite",
    guestId: "usr_guest_ibrahim", checkIn: "2026-10-18", checkOut: "2026-10-20", adults: 2,
    status: "no_show", paymentStatus: "succeeded", createdAt: "2026-10-15T22:00:00Z",
    confirmedAt: "2026-10-15T22:01:00Z", instanceLabel: "Suite 301",
  },
  {
    id: "bkg_027", ref: "MCH-5T7-1CQ3", propertyId: "prp_abuja_apartment", unitId: "unt_abuja_main",
    guestId: "usr_guest_grace", checkIn: "2026-09-18", checkOut: "2026-09-22", adults: 2,
    status: "completed", paymentStatus: "partially_refunded", createdAt: "2026-08-25T16:00:00Z",
    confirmedAt: "2026-08-25T16:01:00Z",
  },
  {
    id: "bkg_028", ref: "MCH-2Y9-6RF8", propertyId: "prp_capetown_loft", unitId: "unt_capetown_main",
    guestId: "usr_guest_daniel", checkIn: "2026-11-28", checkOut: "2026-12-03", adults: 2,
    status: "expired", paymentStatus: "failed", createdAt: "2026-10-26T13:00:00Z",
    cancellationReason: "Payment not completed before the hold expired",
  },
];

function build(seed: Seed): Booking {
  const property = propertiesById[seed.propertyId]!;
  const unit = property.units.find((u) => u.id === seed.unitId)!;

  const breakdown = quote({
    property,
    unit,
    checkIn: seed.checkIn,
    checkOut: seed.checkOut,
    adults: seed.adults,
    children: seed.children ?? 0,
    rooms: seed.rooms ?? 1,
  });

  const refundMinor =
    seed.refundPct != null ? Math.round((breakdown.totalMinor * seed.refundPct) / 100) : undefined;

  return {
    id: seed.id,
    ref: seed.ref,
    propertyId: seed.propertyId,
    unitId: seed.unitId,
    guestId: seed.guestId,
    hostId: property.hostId,
    status: seed.status,
    paymentStatus: seed.paymentStatus,
    checkIn: seed.checkIn,
    checkOut: seed.checkOut,
    nights: breakdown.nights,
    adults: seed.adults,
    children: seed.children ?? 0,
    infants: 0,
    rooms: seed.rooms ?? 1,
    currency: property.currency,
    breakdown,
    totalMinor: breakdown.totalMinor,
    hostPayoutMinor: breakdown.hostPayoutMinor,
    platformRevenueMinor: breakdown.platformRevenueMinor,
    cancellationTier: property.cancellationTier,
    guestMessage: seed.guestMessage,
    specialRequests: seed.specialRequests,
    createdAt: seed.createdAt,
    confirmedAt: seed.confirmedAt,
    cancelledAt: seed.cancelledAt,
    cancelledBy: seed.cancelledBy,
    cancellationReason: seed.cancellationReason,
    refundMinor,
    holdExpiresAt: seed.holdExpiresAt,
    instanceLabel: seed.instanceLabel,
  };
}

export const bookings: Booking[] = seeds.map(build);

export const bookingsById = Object.fromEntries(bookings.map((b) => [b.id, b])) as Record<string, Booking>;
export const bookingsByRef = Object.fromEntries(bookings.map((b) => [b.ref, b])) as Record<string, Booking>;

export function getBooking(id: string) {
  return bookingsById[id];
}

export function getBookingByRef(ref: string) {
  return bookingsByRef[ref];
}

export function bookingsForGuest(guestId: string) {
  return bookings
    .filter((b) => b.guestId === guestId)
    .sort((a, b) => b.checkIn.localeCompare(a.checkIn));
}

export function bookingsForHost(hostId: string) {
  return bookings
    .filter((b) => b.hostId === hostId)
    .sort((a, b) => b.checkIn.localeCompare(a.checkIn));
}

export function bookingsForProperty(propertyId: string) {
  return bookings.filter((b) => b.propertyId === propertyId);
}

const UPCOMING: BookingStatus[] = ["confirmed", "pending_host", "pending_payment", "hold"];
const PAST: BookingStatus[] = ["completed", "no_show"];
const CANCELLED: BookingStatus[] = ["cancelled_guest", "cancelled_host", "cancelled_admin", "declined", "expired"];

export function partitionBookings(list: Booking[]) {
  return {
    upcoming: list.filter((b) => UPCOMING.includes(b.status) || b.status === "in_stay"),
    past: list.filter((b) => PAST.includes(b.status)),
    cancelled: list.filter((b) => CANCELLED.includes(b.status)),
  };
}

/** Blocks the availability engine must respect: anything holding inventory. */
export const BLOCKING_STATUSES: BookingStatus[] = [
  "hold",
  "pending_host",
  "pending_payment",
  "confirmed",
  "in_stay",
];
