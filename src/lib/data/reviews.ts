import { bookingsById } from "./bookings";
import type { Review } from "./types";

type Seed = {
  id: string;
  bookingId: string;
  type?: "guest_to_host" | "host_to_guest";
  overall: number;
  ratings?: Review["ratings"];
  body: string;
  tripType?: Review["tripType"];
  publishedAt: string;
  response?: { body: string; createdAt: string };
  helpfulCount?: number;
  status?: Review["status"];
};

const seeds: Seed[] = [
  {
    id: "rev_001", bookingId: "bkg_003", overall: 5,
    ratings: { cleanliness: 5, location: 5, value: 4, communication: 5 },
    body: "We stayed three nights and would happily have stayed three more. The courtyard is genuinely as quiet as the photos suggest, and breakfast cooked to order at 10am on a Sunday is not something most hotels in Lagos will do for you. The room was spotless. Only note: the rooftop bar gets busy on Friday, so ask for a courtyard-facing room if you are a light sleeper.",
    tripType: "couple", publishedAt: "2026-08-08T10:00:00Z", helpfulCount: 23,
    response: { body: "Thank you Adaeze — noted on the Friday noise, and we have since moved the speakers to the far end of the terrace. Come back soon.", createdAt: "2026-08-09T08:30:00Z" },
  },
  {
    id: "rev_002", bookingId: "bkg_004", overall: 5,
    ratings: { cleanliness: 5, location: 5, value: 5, accuracy: 5 },
    body: "The cold is real and the firewood is a genuinely good idea. We lit the stove both nights. Solar power ran the lights and our laptops without a problem. The last stretch of road is rough but fine in a normal car. Sunrise through that window is the whole reason to come.",
    tripType: "couple", publishedAt: "2026-04-18T09:00:00Z", helpfulCount: 41,
  },
  {
    id: "rev_003", bookingId: "bkg_014", overall: 5,
    ratings: { cleanliness: 5, checkIn: 5, location: 4, value: 5 },
    body: "Five of us for a week and the house absorbed us easily. The pool was clean every day without us ever seeing anyone clean it. Generator kicked in twice and we barely noticed. Tunde answered every message within the hour. The estate gate makes it genuinely relaxing with kids around.",
    tripType: "family", publishedAt: "2026-09-15T12:00:00Z", helpfulCount: 18,
    response: { body: "Thanks Grace. The pool guy comes at 6am precisely so he does not disturb anyone — glad it worked.", createdAt: "2026-09-15T18:00:00Z" },
  },
  {
    id: "rev_004", bookingId: "bkg_015", overall: 5,
    ratings: { cleanliness: 5, location: 5, communication: 5, value: 4 },
    body: "The balcony is the apartment. We ate every meal out there. Wi-Fi held up for two full days of video calls, which was the thing I was most worried about. Victoria Island traffic is what it is, but that is not the flat's fault.",
    tripType: "business", publishedAt: "2026-08-22T11:00:00Z", helpfulCount: 12,
  },
  {
    id: "rev_005", bookingId: "bkg_024", overall: 5,
    ratings: { cleanliness: 5, location: 5, checkIn: 5, value: 5 },
    body: "Fatima met us at the taxi drop exactly as promised, which matters more than it sounds — we would not have found the door. The courtyard is cool even in the afternoon. Breakfast on the roof with the Atlas in the distance is worth getting up for. Stairs are steep; pack light.",
    tripType: "couple", publishedAt: "2026-10-08T08:00:00Z", helpfulCount: 56,
    response: { body: "It was a pleasure. The stairs defeat everyone the first day and nobody by the third.", createdAt: "2026-10-08T15:00:00Z" },
  },
  {
    id: "rev_006", bookingId: "bkg_025", overall: 5,
    ratings: { cleanliness: 5, location: 5, value: 5 },
    body: "Thirty metres from the water is not an exaggeration. Breakfast arrived on the deck at the time we asked, every morning. The outdoor shower is the best part of the whole place. Tide goes out a long way around midday so plan swimming for early or late.",
    tripType: "couple", publishedAt: "2026-06-24T14:00:00Z", helpfulCount: 67,
  },
  {
    id: "rev_007", bookingId: "bkg_027", overall: 4,
    ratings: { cleanliness: 5, location: 5, value: 4, accuracy: 3 },
    body: "Good flat, exactly where it says it is, and the desk setup is better than most hotels. Two things: the inverter did not carry the air conditioning, which the listing implied it would, and the second day the water pressure dropped to nothing for a few hours. Zainab refunded a night without me having to push for it, which I appreciated.",
    tripType: "business", publishedAt: "2026-09-25T10:00:00Z", helpfulCount: 34,
    response: { body: "You were right and the listing was misleading — I have corrected it to say the inverter runs everything except the AC. The pump has been replaced. Thank you for being straightforward about it.", createdAt: "2026-09-25T19:00:00Z" },
  },
  {
    id: "rev_008", bookingId: "bkg_005", overall: 5,
    ratings: { cleanliness: 5, location: 5, value: 5 },
    body: "Cancelled in the end because work moved, and the refund came back in full within three days with no argument. Writing this because that is worth knowing about a platform.",
    tripType: "solo", publishedAt: "2026-02-02T09:00:00Z", helpfulCount: 89, status: "published",
  },
  {
    id: "rev_009", bookingId: "bkg_022", overall: 4,
    ratings: { cleanliness: 4, location: 5, value: 4, checkIn: 4 },
    body: "Beautiful setting and the forest walk at six in the morning was the highlight of the trip. Be aware that 'limited Wi-Fi' means none at all in the cottages — we were fine with it but one of our party was not. Food at set times took some adjusting to. Cottage was clean and the bed was good.",
    tripType: "family", publishedAt: "2026-12-11T10:00:00Z", helpfulCount: 15,
  },
  {
    id: "rev_010", bookingId: "bkg_020", overall: 5,
    ratings: { cleanliness: 5, checkIn: 5, location: 5 },
    body: "Single night for work and it was exactly right. Checked in at 1am, no fuss, luggage held after checkout the next day at no charge. Breakfast until 11 is civilised.",
    tripType: "business", publishedAt: "2026-11-10T07:00:00Z", helpfulCount: 7,
  },
];

export const reviews: Review[] = seeds.map((s) => {
  const booking = bookingsById[s.bookingId]!;
  const type = s.type ?? "guest_to_host";
  return {
    id: s.id,
    bookingId: s.bookingId,
    propertyId: booking.propertyId,
    authorId: type === "guest_to_host" ? booking.guestId : booking.hostId,
    subjectId: type === "guest_to_host" ? booking.hostId : booking.guestId,
    type,
    status: s.status ?? "published",
    ratingOverall: s.overall,
    ratings: s.ratings ?? {},
    body: s.body,
    stayedOn: booking.checkIn,
    submittedAt: s.publishedAt,
    tripType: s.tripType,
    publishedAt: s.publishedAt,
    helpfulCount: s.helpfulCount ?? 0,
    response: s.response
      ? { ...s.response, authorId: booking.hostId }
      : undefined,
  };
});

export function reviewsForProperty(propertyId: string) {
  return reviews
    .filter((r) => r.propertyId === propertyId && r.status === "published" && r.type === "guest_to_host")
    .sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
}

export function reviewsForHost(hostId: string) {
  return reviews
    .filter((r) => r.subjectId === hostId && r.type === "guest_to_host")
    .sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
}

export function reviewsByAuthor(authorId: string) {
  return reviews.filter((r) => r.authorId === authorId);
}

/** Bookings that completed but have not been reviewed — drives the "write a review" prompts. */
export function reviewableBookings(guestId: string) {
  const reviewed = new Set(reviews.filter((r) => r.authorId === guestId).map((r) => r.bookingId));
  return Object.values(bookingsById).filter(
    (b) => b.guestId === guestId && b.status === "completed" && !reviewed.has(b.id),
  );
}
