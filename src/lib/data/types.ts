/**
 * Domain types for the UI layer.
 *
 * These mirror the PostgreSQL schema in docs/DATA-MODEL.md. Everything here is
 * fed by the sample data set today and by Supabase queries once the database
 * layer lands — the component tree does not change when that swap happens.
 */

import type { CurrencyCode } from "@/lib/format";

/* ------------------------------------------------------------------ people */

export type UserRole =
  | "guest"
  | "host"
  | "admin_support"
  | "admin_moderator"
  | "admin_finance"
  | "admin_super";

export type AccountStatus = "active" | "suspended" | "pending_deletion" | "deleted";
export type VerificationStatus = "unverified" | "pending" | "verified" | "rejected" | "expired";

export type User = {
  id: string;
  displayName: string;
  givenName: string;
  familyName: string;
  email: string;
  phone?: string;
  avatarUrl: string;
  bio?: string;
  roles: UserRole[];
  accountStatus: AccountStatus;
  identityStatus: VerificationStatus;
  emailVerifiedAt?: string;
  /**
   * When the phone number was PROVEN, not when it was typed in.
   *
   * Separate from `phone` because the badge beside it used to read
   * `user.phone ? "Verified" : "Not added"` — so entering any string at all
   * awarded a verification nobody had earned. A trigger clears this whenever
   * the number changes (0047).
   */
  phoneVerifiedAt?: string;
  countryCode: string;
  city?: string;
  preferredCurrency: CurrencyCode;
  preferredLocale: string;
  /** IANA zone. Drives quiet hours and when reminders are actually sent. */
  timezone?: string;
  memberSince: string;
  isSuperhost?: boolean;
  /** Host metrics — null for pure guests. */
  responseRatePct?: number;
  responseTimeMins?: number;
  languages?: string[];
  lastActiveAt?: string;
};

/* -------------------------------------------------------------- properties */

export type PropertyStatus =
  | "draft"
  | "pending_review"
  | "changes_requested"
  | "approved"
  | "published"
  | "unpublished"
  | "suspended"
  | "archived";

export type PropertyCategory = "entire_place" | "private_room" | "shared_room" | "hotel";

export type PropertyTypeKey =
  | "apartment"
  | "villa"
  | "hotel_room"
  | "guesthouse"
  | "cabin"
  | "serviced_apartment"
  | "hostel_bed"
  | "boutique_hotel"
  | "resort"
  | "unique_stay";

export type BookingMode = "instant" | "request";
export type CancellationTier = "flexible" | "moderate" | "firm" | "strict" | "non_refundable";

export type Photo = {
  id: string;
  url: string;
  alt: string;
  /** Tagged so the gallery can group by room and the card can lead with the best shot. */
  tag?: "exterior" | "living" | "bedroom" | "bathroom" | "kitchen" | "view" | "amenity";
};

export type BedType = "king" | "queen" | "double" | "single" | "sofa" | "bunk";

export type BedConfig = { room: string; beds: { type: BedType; count: number }[] };

/** A bookable room type. A whole-home listing has exactly one. */
export type Unit = {
  id: string;
  propertyId: string;
  name: string;
  unitType: "entire_place" | "private_room" | "shared_bed";
  maxAdults: number;
  maxChildren: number;
  maxOccupancy: number;
  bedrooms: number;
  beds: number;
  bathrooms: number;
  sizeSqm?: number;
  bedConfiguration: BedConfig[];
  baseNightlyMinor: number;
  weekendNightlyMinor?: number;
  cleaningFeeMinor: number;
  /** Damage cover ceiling. Never charged up front — claimed against, with evidence. */
  securityDepositMinor?: number;
  extraGuestFeeMinor?: number;
  extraGuestAfter?: number;
  /** Number of physical rooms of this type. Drives "Only N left" messaging. */
  instanceCount: number;
  photos: Photo[];
  amenityKeys: string[];
  isActive: boolean;
};

export type RatingBreakdown = {
  cleanliness: number;
  accuracy: number;
  checkIn: number;
  communication: number;
  location: number;
  value: number;
};

export type Property = {
  id: string;
  slug: string;
  hostId: string;
  title: string;
  summary: string;
  description: string;
  neighbourhoodDescription?: string;
  gettingAround?: string;
  propertyType: PropertyTypeKey;
  category: PropertyCategory;
  status: PropertyStatus;
  bookingMode: BookingMode;

  countryCode: string;
  country: string;
  city: string;
  region?: string;
  neighbourhood?: string;
  addressLine1: string;
  postalCode?: string;
  /** Short-let registration number, where the market legally requires one. */
  registrationNumber?: string;
  /** Approximate point — the exact pin is gated until a stay is confirmed. */
  lat: number;
  lng: number;
  timezone: string;

  currency: CurrencyCode;
  cancellationTier: CancellationTier;
  commissionRateBps: number;
  checkInFrom: string;
  checkOutBy: string;
  minNights: number;
  maxNights: number;

  photos: Photo[];
  units: Unit[];
  amenityKeys: string[];
  /** Free-text amenities the curated taxonomy has no key for. */
  customAmenities?: string[];
  houseRules: { pets: boolean; smoking: boolean; parties: boolean; quietHoursFrom?: string; quietHoursTo?: string };

  ratingAvg: number;
  ratingCount: number;
  ratingBreakdown: RatingBreakdown;

  minNightlyMinor: number;
  maxOccupancy: number;

  /** Distance to a recognised anchor, shown in results. */
  distanceToCentreKm?: number;
  popularityScore: number;

  submittedAt?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  moderationNotes?: { reason: string; detail: string }[];
  publishedAt?: string;
  createdAt: string;
};

/* ----------------------------------------------------------------- booking */

export type BookingStatus =
  | "hold"
  | "pending_host"
  | "pending_payment"
  | "confirmed"
  | "in_stay"
  | "completed"
  | "cancelled_guest"
  | "cancelled_host"
  | "cancelled_admin"
  | "expired"
  | "declined"
  | "no_show";

export type PaymentStatus =
  | "requires_payment"
  | "processing"
  | "succeeded"
  | "partially_refunded"
  | "refunded"
  | "failed"
  | "disputed";

export type PriceLine = {
  key: string;
  label: string;
  amountMinor: number;
  /** Rendered in muted text under the label, e.g. "₦48,000 × 4 nights". */
  detail?: string;
  kind: "charge" | "discount" | "fee" | "tax" | "total";
};

export type PriceBreakdown = {
  currency: CurrencyCode;
  nights: number;
  nightlyAvgMinor: number;
  lines: PriceLine[];
  subtotalMinor: number;
  discountsMinor: number;
  feesMinor: number;
  taxesMinor: number;
  totalMinor: number;
  hostPayoutMinor: number;
  platformRevenueMinor: number;
};

export type Booking = {
  id: string;
  ref: string;
  propertyId: string;
  unitId: string;
  guestId: string;
  hostId: string;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  checkIn: string;
  checkOut: string;
  nights: number;
  adults: number;
  children: number;
  infants: number;
  rooms: number;
  currency: CurrencyCode;
  breakdown: PriceBreakdown;
  totalMinor: number;
  hostPayoutMinor: number;
  platformRevenueMinor: number;
  cancellationTier: CancellationTier;
  guestMessage?: string;
  specialRequests?: string;
  createdAt: string;
  confirmedAt?: string;
  cancelledAt?: string;
  cancelledBy?: "guest" | "host" | "admin";
  cancellationReason?: string;
  refundMinor?: number;
  holdExpiresAt?: string;
  /** When an unanswered request-to-book expires on its own. */
  hostRespondBy?: string;
  /** Assigned physical room, shown to the host on the arrival list. */
  instanceLabel?: string;

  /**
   * Denormalised listing details, populated by the bookings query.
   *
   * Optional because the fixture bookings do not carry them. Components read
   * these instead of looking the property up in `propertiesById`, which is a
   * fixture map and returns undefined for a real booking.
   */
  propertySlug?: string;
  propertyTitle?: string;
  propertyCity?: string;
  propertyCountry?: string;
  propertyNeighbourhood?: string;
  propertyCheckOutBy?: string;
  propertyPhotoUrl?: string;
  propertyPhotoAlt?: string;
  unitName?: string;
  hostGivenName?: string;
  hostAvatarUrl?: string;
};

/* ----------------------------------------------------------------- reviews */

export type Review = {
  id: string;
  bookingId: string;
  propertyId: string;
  authorId: string;
  subjectId: string;
  type: "guest_to_host" | "host_to_guest";
  status: "pending" | "published" | "hidden" | "removed";
  ratingOverall: number;
  ratings: Partial<RatingBreakdown>;
  body: string;
  stayedOn: string;
  /** When the author wrote it — may precede publication under double-blind. */
  submittedAt: string;
  tripType?: "solo" | "couple" | "family" | "business" | "friends";
  publishedAt?: string;
  response?: { body: string; createdAt: string; authorId: string };
  helpfulCount: number;
};

/* --------------------------------------------------------------- messaging */

export type Message = {
  id: string;
  threadId: string;
  senderId: string;
  body: string;
  createdAt: string;
  isSystem?: boolean;
  /** Which lifecycle event produced a system message (booking_confirmed, refund_issued…). */
  systemEvent?: string;
  readAt?: string;
  attachments?: { name: string; url: string; sizeKb: number }[];
};

export type Thread = {
  id: string;
  context: "inquiry" | "booking" | "support" | "dispute";
  bookingId?: string;
  propertyId?: string;
  participantIds: string[];
  subject: string;
  lastMessageAt: string;
  unreadFor: string[];
  isLocked?: boolean;
  messages: Message[];
};

/* ------------------------------------------------------------ money & ops */

export type PayoutStatus = "scheduled" | "on_hold" | "processing" | "paid" | "failed" | "reversed";

export type Payout = {
  id: string;
  reference: string;
  hostId: string;
  status: PayoutStatus;
  amountMinor: number;
  currency: CurrencyCode;
  bookingIds: string[];
  periodStart: string;
  periodEnd: string;
  scheduledFor: string;
  paidAt?: string;
  bankName: string;
  accountLast4: string;
  holdReason?: string;
  failureMessage?: string;
};

export type Transaction = {
  id: string;
  hostId: string;
  bookingId?: string;
  payoutId?: string;
  type: "booking_revenue" | "commission" | "payout" | "refund" | "adjustment" | "chargeback";
  description: string;
  amountMinor: number;
  currency: CurrencyCode;
  direction: "credit" | "debit";
  createdAt: string;
  balanceAfterMinor: number;
};

export type DisputeStatus =
  | "open"
  | "under_review"
  | "resolved_guest"
  | "resolved_host"
  | "split"
  | "escalated"
  | "closed";

export type Dispute = {
  id: string;
  reference: string;
  bookingId: string;
  openedBy: string;
  against: string;
  category: "damage" | "misrepresentation" | "cleanliness" | "no_access" | "chargeback" | "refund";
  status: DisputeStatus;
  claimMinor: number;
  currency: CurrencyCode;
  summary: string;
  evidenceCount: number;
  assignedAdminId?: string;
  openedAt: string;
  slaDueAt: string;
  resolvedAt?: string;
  resolution?: string;
  resolvedMinor?: number;
};

export type Notification = {
  id: string;
  userId: string;
  eventKey: string;
  title: string;
  body: string;
  href: string;
  icon: "booking" | "message" | "payout" | "review" | "alert" | "system";
  readAt?: string;
  createdAt: string;
};

export type Wishlist = {
  id: string;
  userId: string;
  name: string;
  propertyIds: string[];
  isPublic: boolean;
  createdAt: string;
};

export type AuditEntry = {
  id: string;
  actorId: string;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  ip: string;
  createdAt: string;
};

/* ------------------------------------------------------------------ search */

export type SortKey = "recommended" | "price_asc" | "price_desc" | "rating_desc" | "distance_asc" | "newest";

export type SearchFilters = {
  destination?: string;
  checkIn?: string;
  checkOut?: string;
  adults: number;
  children: number;
  rooms: number;
  priceMinMinor?: number;
  priceMaxMinor?: number;
  propertyTypes: PropertyTypeKey[];
  categories: PropertyCategory[];
  amenities: string[];
  minRating?: number;
  bedrooms?: number;
  instantBookOnly?: boolean;
  superhostOnly?: boolean;
  freeCancellationOnly?: boolean;
  sort: SortKey;
};
