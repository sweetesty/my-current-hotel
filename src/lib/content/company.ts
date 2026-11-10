/**
 * Company pages — about, trust, partners, press, careers.
 *
 * Held as data for the same reason the policies are (see ./legal.ts): five
 * pages that differ only in their prose do not justify five copies of the
 * same layout. Each gets its own route file because the URLs are top-level
 * and should stay that way — /about, not /company/about.
 *
 * Every one of these was linked from the site footer and none of them
 * existed, so the footer of every page on the site carried five dead links.
 *
 * The content is written against what this platform ACTUALLY does — Paystack
 * as merchant of record, Nigeria-first, the real cancellation tiers — rather
 * than placeholder marketing. Anything that would become a commitment (the
 * press contact address, hiring claims) is marked where it needs a real value
 * before launch.
 */

export type CompanySection = { id: string; title: string; body: string[] };

export type CompanyPage = {
  slug: string;
  title: string;
  intro: string;
  sections: CompanySection[];
};

export const COMPANY_PAGES: CompanyPage[] = [
  {
    slug: "about",
    title: "About My Current Hotel",
    intro:
      "We are building the booking platform we wanted to use in Lagos: one that shows the real price, pays hosts on time, and does not pretend a flat is a hotel.",
    sections: [
      {
        id: "why",
        title: "Why we exist",
        body: [
          "Finding somewhere to stay in Nigeria usually means a phone call, a transfer to a personal account, and hoping the room looks like the photograph. Good places exist everywhere; what has been missing is a way to find them, book them, and be protected if something goes wrong.",
          "We started with the parts that are hardest to retrofit: a price you can trust, a payment that is held rather than handed over, and a cancellation policy that is written down before you pay rather than argued about afterwards.",
        ],
      },
      {
        id: "how-we-make-money",
        title: "How we make money",
        body: [
          "We take a commission from the host on each confirmed booking, and a service fee from the guest. Both are shown in the price breakdown before you pay — there is no step where the total changes.",
          "We do not sell your data, we do not take payment for search ranking, and we do not charge hosts to list. A listing ranks on how well it matches what you searched for and on what previous guests said about it.",
        ],
      },
      {
        id: "where",
        title: "Where we operate",
        body: [
          "Nigeria first, with prices in naira and payments through Paystack, which is where our guests and hosts already are. We also list in Ghana, Kenya and South Africa, and display prices in your own currency where we can.",
          "We would rather work properly in a few places than badly in many.",
        ],
      },
    ],
  },

  {
    slug: "trust",
    title: "Trust and safety",
    intro:
      "What we actually do to keep a booking safe — and, just as importantly, what we do not do, so you know where to be careful.",
    sections: [
      {
        id: "money",
        title: "Your money",
        body: [
          "Payment is taken when you book and is not released to the host immediately. Funds settle to the host after check-in, which means a host who cancels or never provides the room has not already been paid.",
          "Refunds follow the cancellation policy that was recorded on your booking at the moment you paid. A host changing their terms afterwards does not change yours — the terms are copied onto the booking, not looked up later.",
          "We never ask for payment by bank transfer, and we will never ask you to pay a host directly. If anyone asks you to, that is the signal to stop and report it.",
        ],
      },
      {
        id: "listings",
        title: "Listings",
        body: [
          "Every new listing is reviewed by a person before it goes live. A host cannot publish their own listing, and a listing being edited while under review is frozen until the review finishes.",
          "Exact addresses are not published. Map pins show an approximate position until a booking is confirmed, which protects hosts who live in the property they let.",
        ],
      },
      {
        id: "reviews",
        title: "Reviews",
        body: [
          "Only a guest who actually completed a stay can review it, and the review window closes fourteen days afterwards. Neither side sees the other's review until both have written one or the window closes, so reviews are written rather than traded.",
          "We do not remove a review for being negative. We remove reviews that name other guests, contain personal data, or were written in exchange for something.",
        ],
      },
      {
        id: "messages",
        title: "Messages",
        body: [
          "Phone numbers and email addresses are removed from messages until a booking is confirmed. This is not about controlling your conversation — it is what keeps the payment, the cancellation terms and the record of what was agreed inside the platform, where they can protect you.",
          "Once a booking is confirmed, contact details pass through normally. You will need them.",
        ],
      },
      {
        id: "limits",
        title: "What we cannot do",
        body: [
          "We are not the owner or operator of any property listed here. We cannot guarantee a host will be a good one, and we cannot inspect every property in person.",
          "We can hold your payment, enforce the cancellation policy, remove a listing, and act on what you report. Tell us early rather than late — the earlier a problem reaches us, the more of it we can still fix.",
        ],
      },
    ],
  },

  {
    slug: "partners",
    title: "Partners",
    intro:
      "Who we work with, and how to work with us — whether you manage fifty rooms or move guests between cities.",
    sections: [
      {
        id: "property-managers",
        title: "Property managers and hotels",
        body: [
          "If you manage multiple properties, you can invite colleagues to your account with specific permissions rather than sharing a password — someone can manage the calendar without seeing the payouts.",
          "Calendars sync both ways over iCal, so a room booked on another platform is blocked here automatically, and a room booked here is blocked there.",
        ],
      },
      {
        id: "car-hire",
        title: "Car hire",
        body: [
          "Car hire is provided by AutoGo, which operates independently of this platform. Booking a car goes through them, under their terms, with their support.",
          "We show it because a stay often needs a car and the alternative is finding one on arrival.",
        ],
      },
      {
        id: "work-with-us",
        title: "Working with us",
        body: [
          "We are interested in channel managers, payment providers who work well in West Africa, and anyone solving the last mile between a booking and a front door.",
          "Reach us through the contact form and say what you do. A short description of the problem you solve is more useful than a deck.",
        ],
      },
    ],
  },

  {
    slug: "press",
    title: "Press",
    intro: "Facts, figures and contact details for journalists writing about us.",
    sections: [
      {
        id: "facts",
        title: "The basics",
        body: [
          "My Current Hotel is an accommodation booking marketplace operating in Nigeria and across selected African markets. Guests book stays directly; hosts list apartments, guesthouses, hotels and short-let properties.",
          "Payments are processed by Paystack. Listings are reviewed by a person before publication. Guest reviews are double-blind and restricted to completed stays.",
        ],
      },
      {
        id: "contact",
        title: "Getting in touch",
        body: [
          "Press enquiries go through the contact form, marked as press. We aim to respond within two working days.",
          "We will not comment on individual bookings, hosts or guests. Where a story involves a specific person, we will tell you what we can confirm and what we cannot, rather than saying nothing.",
        ],
      },
      {
        id: "assets",
        title: "Logos and screenshots",
        body: [
          "Ask us for current brand assets rather than taking them from the site — screenshots date quickly and the logo changes.",
          "Please do not alter the logo's colours or proportions, and do not present the product as endorsing anything it does not.",
        ],
      },
    ],
  },

  {
    slug: "careers",
    title: "Careers",
    intro:
      "We are a small team. When we are hiring, the roles are listed here — and when we are not, this page says so rather than collecting applications nobody reads.",
    sections: [
      {
        id: "open-roles",
        title: "Open roles",
        body: [
          "No roles are open at the moment.",
          "If you want to be told when that changes, send us a note through the contact form with what you do. We keep those for six months and then delete them, which is also what our privacy policy says.",
        ],
      },
      {
        id: "how-we-work",
        title: "How we work",
        body: [
          "Small team, remote-friendly, Lagos-centred. We care more about whether something works for a host on a slow connection than about which framework it was written in.",
          "We do not run unpaid trial projects, and we tell you the salary range in the first conversation.",
        ],
      },
    ],
  },
];

export const COMPANY_BY_SLUG: Record<string, CompanyPage> = Object.fromEntries(
  COMPANY_PAGES.map((page) => [page.slug, page]),
);
