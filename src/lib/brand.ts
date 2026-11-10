/**
 * Single source of truth for product identity.
 *
 * Every user-visible occurrence of the brand name reads from here, so renaming
 * the platform is a one-line change rather than a find-and-replace across the app.
 */
export const brand = {
  name: "My Current Hotel",
  shortName: "MCH",
  /** Used in the wordmark: rendered as two weights, "My Current" + "Hotel". */
  wordmark: { lead: "My Current", trail: "Hotel" },
  tagline: "Somewhere to land.",
  description:
    "Book apartments, hotels, cabins and unique stays in 40+ countries — with complete prices, verified hosts and no hidden fees.",
  legalName: "My Current Hotel B.V.",
  supportEmail: "support@mycurrenthotel.com",
  pressEmail: "press@mycurrenthotel.com",
  domain: "mycurrenthotel.com",
  url: "https://mycurrenthotel.com",
  founded: 2024,
  social: {
    instagram: "https://instagram.com/mycurrenthotel",
    x: "https://x.com/mycurrenthotel",
    linkedin: "https://linkedin.com/company/mycurrenthotel",
  },
} as const;

export type Brand = typeof brand;
