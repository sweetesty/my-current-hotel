/**
 * Help centre articles.
 *
 * Same reasoning as the legal documents: content behind one dynamic route.
 * /help/contact is the exception — it carries a form, so it is its own page.
 */

export type HelpArticle = {
  slug: string;
  title: string;
  summary: string;
  audience: "guest" | "host" | "both";
  sections: { id: string; title: string; body: string[] }[];
};

export const HELP_ARTICLES: HelpArticle[] = [
  {
    slug: "cancellations",
    title: "Cancelling a booking",
    summary: "How refunds are calculated, when they arrive, and what to do if a host cancels on you.",
    audience: "guest",
    sections: [
      {
        id: "how",
        title: "How to cancel",
        body: [
          "Open the booking from My trips and choose Cancel. Before you confirm, the page shows exactly what you will get back under the policy that applied when you booked — there is no surprise after the fact.",
          "The refund is calculated from the policy on the listing at the time of booking. If the host has changed their policy since, that change does not apply to your reservation.",
        ],
      },
      {
        id: "policies",
        title: "What the policies mean",
        body: [
          "Flexible: full refund up to 24 hours before check-in.",
          "Moderate: full refund up to five days before check-in, then 50% of the accommodation cost.",
          "Firm: full refund up to 30 days before, 50% up to seven days before, nothing after that.",
          "Strict: 50% up to 14 days before, nothing after that.",
          "Non-refundable: no refund, in exchange for a lower nightly rate. Service fees are still returned if you cancel within 24 hours of booking and the stay is more than 48 hours away.",
        ],
      },
      {
        id: "timing",
        title: "When the money arrives",
        body: [
          "We release the refund immediately on cancellation. After that it is your bank's timetable, not ours — cards typically clear in five to ten business days, bank transfers in two to three.",
          "If it has been longer than ten business days, contact us with the booking reference and we will send you the provider's refund confirmation to take to your bank.",
        ],
      },
      {
        id: "host-cancels",
        title: "If the host cancels",
        body: [
          "You are refunded in full, including every fee, regardless of the listing's policy. The host is charged a cancellation fee and the dates are blocked on their calendar.",
          "Contact us as soon as it happens. We cannot guarantee alternative accommodation, but we have more leverage with hosts in the same area than you do, and the earlier we know the more useful we are.",
        ],
      },
    ],
  },

  {
    slug: "hosting",
    title: "Getting started as a host",
    summary: "What you need before you list, how approval works, and when you get paid.",
    audience: "host",
    sections: [
      {
        id: "before",
        title: "Before you list",
        body: [
          "You need government ID for verification, a bank account in your own name for payouts, and the legal right to let the property — whether that is ownership, a lease that permits subletting, or the owner's written permission.",
          "Check whether your city requires a short-let registration or licence. Several markets do, and listing without one risks a fine that is considerably larger than anything you will earn.",
          "Take photographs in daylight, of every room, as it actually looks. Listings with fewer than five photos convert poorly, and listings whose photos flatter the property generate the refund claims.",
        ],
      },
      {
        id: "approval",
        title: "Approval",
        body: [
          "Every listing is reviewed by a person before it goes live. We check that the photos match the description, the address is plausible, the capacity is realistic and any required registration number is present.",
          "Most reviews complete within two business days. If we need changes you get a specific list, not a generic rejection.",
        ],
      },
      {
        id: "payouts",
        title: "Getting paid",
        body: [
          "Payouts release 24 hours after the guest checks in, not when they book. This window is what protects guests, and it is also what lets us offer them the protection that makes them willing to book an unfamiliar property.",
          "Our commission is deducted automatically. The exact split for every reservation is shown in Earnings, with nothing rounded or hidden.",
          "A dispute on a booking holds the payout covering it until the dispute is resolved.",
        ],
      },
    ],
  },

  {
    slug: "report",
    title: "Reporting a problem",
    summary: "Safety concerns, suspicious listings, discrimination and payment problems.",
    audience: "both",
    sections: [
      {
        id: "urgent",
        title: "If someone is in danger",
        body: [
          "Contact local emergency services first. We are a booking platform, not an emergency responder, and we cannot reach you faster than they can.",
          "Once everyone is safe, report it to us and we will act on the account immediately.",
        ],
      },
      {
        id: "listings",
        title: "Suspicious or inaccurate listings",
        body: [
          "Use Report on the listing page. Tell us what specifically is wrong — a photograph that appears elsewhere online, an address that does not exist, a price that only makes sense as bait.",
          "We investigate every report. We do not tell you the outcome for another person's account, which is a privacy obligation rather than indifference.",
        ],
      },
      {
        id: "discrimination",
        title: "Discrimination",
        body: [
          "Refusing a booking, or applying different terms, on the basis of race, ethnicity, national origin, religion, sex, gender identity, sexual orientation, disability or age is prohibited on this platform without exception.",
          "Report it with the message thread or the booking reference. These reports are reviewed by a senior moderator, not the general queue.",
        ],
      },
      {
        id: "payments",
        title: "Payment problems",
        body: [
          "If you were charged twice, charged after cancelling, or charged an amount that does not match your confirmation, contact us with the reference and we will reconcile it against our ledger.",
          "Never pay a host outside the platform. A host who asks you to is either evading fees or running a fraud, and either way you lose every protection a platform booking carries.",
        ],
      },
    ],
  },
];

export const HELP_BY_SLUG = Object.fromEntries(
  HELP_ARTICLES.map((a) => [a.slug, a]),
) as Record<string, HelpArticle>;
