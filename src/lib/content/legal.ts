/**
 * Policy documents.
 *
 * Held as data behind one /legal/[slug] route rather than five near-identical
 * page files. A policy is content, and content that only differs in its body
 * does not justify five copies of the same layout.
 *
 * These are REAL drafting, not filler — but they are a starting point written
 * against Nigerian and EU norms, and they have not been reviewed by a lawyer.
 * Anything going live needs that review, particularly the refund table and the
 * data-retention periods, which carry actual liability.
 */

export type LegalSection = { id: string; title: string; body: string[] };

export type LegalDoc = {
  slug: string;
  title: string;
  updated: string;
  intro: string;
  sections: LegalSection[];
};

export const LEGAL_DOCS: LegalDoc[] = [
  {
    slug: "terms",
    title: "Terms of service",
    updated: "2026-09-01",
    intro:
      "These terms govern your use of My Current Hotel. By creating an account or making a booking you agree to them.",
    sections: [
      {
        id: "who-we-are",
        title: "Who we are, and what we are not",
        body: [
          "My Current Hotel operates a marketplace that connects guests with accommodation providers. We are not the owner, operator or manager of any property listed on the platform.",
          "The accommodation contract is between you and the host. We facilitate discovery, booking and payment, and we hold funds in trust between the two of you — but the stay itself is the host's responsibility.",
          "Where we act as merchant of record for a payment, we do so as the host's limited payment collection agent. Payment to us discharges your obligation to pay the host.",
        ],
      },
      {
        id: "accounts",
        title: "Your account",
        body: [
          "You must be 18 or over to create an account. You are responsible for everything done through your account, so keep your password to yourself and tell us immediately if you think someone else has access.",
          "One person, one account. Creating multiple accounts to evade a suspension, manipulate reviews or abuse a promotion will get all of them closed.",
          "We may suspend or close an account that breaches these terms, that we reasonably believe is being used fraudulently, or that we are required to close by law. Where we can tell you why, we will.",
        ],
      },
      {
        id: "bookings",
        title: "Bookings and cancellations",
        body: [
          "A booking is confirmed when payment succeeds and you receive a confirmation reference — not when you submit the form. Until then the dates are held, not reserved.",
          "The cancellation policy shown on the listing at the time you book is the one that applies, and it does not change afterwards even if the host later changes their policy.",
          "If a host cancels a confirmed booking, you receive a full refund including all fees. Where we can, we will also help you find comparable accommodation; we do not guarantee that we can.",
        ],
      },
      {
        id: "conduct",
        title: "Behaviour on the platform",
        body: [
          "Do not post content that is unlawful, discriminatory, deceptive or that infringes someone else's rights. Do not misrepresent a property, its location, or who you are.",
          "Do not attempt to take a transaction off-platform to avoid fees. Beyond breaching these terms, it removes every protection that makes the booking safe for both sides — payment holds, dispute resolution and verified identity.",
          "Reviews must reflect a genuine stay. Buying, selling, trading or coercing reviews is prohibited and is grounds for removal.",
        ],
      },
      {
        id: "liability",
        title: "Our liability",
        body: [
          "We provide the platform as it is. We do not warrant that a listing is accurate, that a host will honour a booking, or that a stay will meet your expectations — we verify what we reasonably can, and we act on reports, but we are not present at the property.",
          "Nothing in these terms limits liability for death or personal injury caused by negligence, for fraud, or for anything else that cannot lawfully be limited.",
          "Subject to that, our total liability for any booking is limited to the amount you paid for it.",
        ],
      },
      {
        id: "changes",
        title: "Changes to these terms",
        body: [
          "We may update these terms. If a change materially affects your rights we will give you at least 30 days' notice by email before it takes effect.",
          "Changes never apply retrospectively to a booking you have already made.",
        ],
      },
    ],
  },

  {
    slug: "privacy",
    title: "Privacy policy",
    updated: "2026-09-01",
    intro:
      "What personal data we collect, why we collect it, how long we keep it and what you can do about it.",
    sections: [
      {
        id: "what-we-collect",
        title: "What we collect",
        body: [
          "Account data: your name, email address, phone number, date of birth and profile photo. We need these to operate an account and to meet identity obligations.",
          "Booking data: the properties you search, view and book, your stay dates, guest counts and any message you send a host.",
          "Payment data: we do not store your card number. Our payment provider holds it and returns us a token, a card brand and the last four digits — enough to show you which card was used and to charge it again if you ask us to, and not enough to use anywhere else.",
          "Identity documents, for hosts: a government ID and a selfie, used only to verify that you are who you say you are before you can receive payouts.",
          "Technical data: IP address, device and browser information, and how you move through the site. We use this for security, fraud prevention and to work out what is broken.",
        ],
      },
      {
        id: "why",
        title: "Why we use it, and on what basis",
        body: [
          "To perform our contract with you: taking bookings, processing payments, passing necessary details to your host, and supporting you when something goes wrong.",
          "For our legitimate interests: preventing fraud, keeping the platform secure, and improving how it works. We balance these against your rights and we do not use this basis for anything intrusive.",
          "To meet legal obligations: tax records, anti-money-laundering checks, and responding to lawful requests from authorities.",
          "With your consent: marketing emails, and anything else we ask you about specifically. You can withdraw consent at any time without affecting anything we have already done.",
        ],
      },
      {
        id: "sharing",
        title: "Who we share it with",
        body: [
          "Your host receives your name, the booking details and anything you choose to tell them. They do not receive your payment details, your date of birth or your identity documents.",
          "Our processors — hosting, payments, email delivery, identity verification, error tracking — receive only what they need to do their job, under contract, and cannot use it for their own purposes.",
          "We do not sell your personal data. We never have and the business does not depend on it.",
        ],
      },
      {
        id: "retention",
        title: "How long we keep it",
        body: [
          "Account data: while your account is open, then 30 days after you delete it, after which it is irreversibly anonymised.",
          "Booking and payment records: seven years, because tax and accounting law requires it. This survives account deletion and we cannot shorten it.",
          "Identity documents: 30 days after verification completes, then purged. We keep only the outcome and the date, not the document.",
          "Messages: while the booking is live and for two years afterwards, so that a dispute raised late can still be investigated.",
        ],
      },
      {
        id: "your-rights",
        title: "Your rights",
        body: [
          "You can ask us for a copy of your data, correct it, delete it, restrict how we use it, object to processing based on legitimate interests, or receive it in a portable format.",
          "Account settings let you do most of this yourself, immediately. For anything else, email the address below and we will respond within 30 days.",
          "If you think we have handled your data badly, tell us first — but you are entitled to complain to your data protection authority regardless, and we will not hold it against you.",
        ],
      },
      {
        id: "contact",
        title: "Contacting us about data",
        body: [
          "Write to privacy@mycurrenthotel.com. If your request concerns a specific booking, include the reference — it makes the answer faster and more accurate.",
        ],
      },
    ],
  },

  {
    slug: "cookies",
    title: "Cookie policy",
    updated: "2026-09-01",
    intro: "The small files we store on your device, what each one is for, and how to refuse them.",
    sections: [
      {
        id: "strictly-necessary",
        title: "Strictly necessary",
        body: [
          "Session cookies keep you signed in. Without them every page would ask you to log in again.",
          "A CSRF token cookie proves that a form submission came from our site and not from a malicious page in another tab.",
          "Your theme preference is stored in a cookie so the correct colours are rendered by the server before the page paints, rather than flashing light and then switching to dark.",
          "These cannot be switched off, because the site does not function without them. They carry no advertising identifier and are not shared.",
        ],
      },
      {
        id: "analytics",
        title: "Analytics",
        body: [
          "We measure which pages are used, where people abandon a booking, and what errors occur. The aim is finding what is broken, not building a profile.",
          "These are set only if you accept them, and refusing has no effect on anything you can do on the site.",
        ],
      },
      {
        id: "control",
        title: "Controlling cookies",
        body: [
          "The banner on your first visit lets you accept or refuse everything except the strictly necessary set. You can change your mind at any time from account settings.",
          "Your browser can also block or delete cookies. Blocking the necessary ones will sign you out and prevent booking.",
        ],
      },
    ],
  },

  {
    slug: "host-terms",
    title: "Host terms",
    updated: "2026-09-01",
    intro:
      "Additional terms that apply when you list a property. These sit alongside the general terms of service, and where they conflict, these win for hosting activity.",
    sections: [
      {
        id: "your-listing",
        title: "Your listing must be accurate",
        body: [
          "Photographs must be of the actual property, taken within the last two years, and must not misrepresent its size, condition or outlook.",
          "The location pin must be correct. Approximate display to guests before booking is a privacy feature, not permission to list a property in the wrong neighbourhood.",
          "You are responsible for holding any licence, registration or permit your local law requires, and for displaying the registration number where that is mandatory.",
        ],
      },
      {
        id: "availability",
        title: "Availability and cancellations",
        body: [
          "Keep your calendar current. Accepting a booking you cannot honour is the single most damaging thing a host can do to a guest.",
          "Host cancellations of confirmed bookings incur a fee, remove the dates from your calendar, and publish an automatic note on your listing. Repeated cancellations lead to removal.",
          "We waive the fee where the cancellation is genuinely outside your control — serious illness, property damage, or a government restriction. Tell us and provide what evidence you have.",
        ],
      },
      {
        id: "payouts",
        title: "Fees and payouts",
        body: [
          "Our commission is deducted from each booking at the rate shown in your dashboard. The rate applying to a booking is the one in effect when the booking was made.",
          "Payouts are released 24 hours after the guest checks in, not at the time of booking. That delay is what allows a guest who arrives to a materially misdescribed property to be refunded.",
          "Where a dispute is opened on a booking, any payout covering it is held until the dispute is resolved. We do not release contested funds.",
        ],
      },
      {
        id: "discrimination",
        title: "Non-discrimination",
        body: [
          "You may not refuse a booking, or apply different terms, because of race, colour, ethnicity, national origin, religion, sex, gender identity, sexual orientation, disability or age.",
          "You may apply genuine, consistently enforced property rules — no pets, no smoking, minimum stay — provided they are published on the listing and applied to everyone equally.",
        ],
      },
    ],
  },

  {
    slug: "guest-refund-policy",
    title: "Guest refund policy",
    updated: "2026-09-01",
    intro:
      "When you are entitled to a refund beyond the host's own cancellation policy, and how to claim one.",
    sections: [
      {
        id: "covered",
        title: "What this covers",
        body: [
          "A travel issue is something that makes the property materially different from what you booked. This policy applies in addition to — and overrides — the host's cancellation policy.",
          "Covered: you cannot access the property; it is not clean, safe or habitable; it is materially misdescribed in size, layout, location or amenities; or the host cancels after you arrive.",
          "Not covered: a change of plans, a dislike of the decor, a problem you were told about before booking, or weather at the destination.",
        ],
      },
      {
        id: "how-to-claim",
        title: "How to claim",
        body: [
          "Tell the host first through platform messaging. Most problems are fixable in an hour and most hosts will fix them.",
          "If it is not resolved, raise it with us within 24 hours of check-in. Earlier is better — a claim made on the last day of a stay is much harder to evidence.",
          "Send photographs and keep the message thread on-platform. A conversation that happened over WhatsApp is one we cannot see and cannot weigh.",
        ],
      },
      {
        id: "outcomes",
        title: "What you can expect",
        body: [
          "If we uphold the claim and you have not stayed, you receive a full refund of everything you paid.",
          "If you have stayed part of the booking, you receive a refund for the unused nights plus, where appropriate, a partial refund for the nights affected.",
          "Refunds return to the original payment method. Card refunds typically clear in five to ten business days depending on your bank — we release immediately, the delay after that is not ours.",
        ],
      },
    ],
  },
];

export const LEGAL_BY_SLUG = Object.fromEntries(
  LEGAL_DOCS.map((d) => [d.slug, d]),
) as Record<string, LegalDoc>;
