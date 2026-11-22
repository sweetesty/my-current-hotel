import { z } from "zod";

/**
 * Host onboarding.
 *
 * One schema per step, composed into a single draft schema. The same schemas run
 * on the client (field validation) and on the server (before the draft is
 * persisted), so a host cannot submit a listing by bypassing the wizard.
 */

export const STEPS = [
  { key: "about-you", label: "About you", group: "Step 1: Property details" },
  { key: "property-type", label: "Property type", group: "Step 1: Property details" },
  { key: "location", label: "Location & map", group: "Step 1: Property details" },
  { key: "capacity", label: "Rooms & capacity", group: "Step 2: Units & layout" },
  { key: "amenities", label: "Facilities & items", group: "Step 2: Units & layout" },
  { key: "description", label: "Title & description", group: "Step 2: Units & layout" },
  { key: "photos", label: "Photos", group: "Step 3: Photos" },
  { key: "pricing", label: "Pricing & rate plans", group: "Step 4: Final steps" },
  { key: "availability", label: "Rules & availability", group: "Step 4: Final steps" },
  { key: "payout", label: "Payments & payouts", group: "Step 4: Final steps" },
  { key: "verification", label: "Partner verification", group: "Step 4: Final steps" },
  { key: "review", label: "Review & submit", group: "Step 4: Final steps" },
] as const;

export type StepKey = (typeof STEPS)[number]["key"];

export const STEP_KEYS = STEPS.map((s) => s.key) as StepKey[];

export function stepIndex(key: string) {
  return STEP_KEYS.indexOf(key as StepKey);
}

export function nextStep(key: StepKey): StepKey | null {
  const i = stepIndex(key);
  return i >= 0 && i < STEP_KEYS.length - 1 ? STEP_KEYS[i + 1]! : null;
}

export function prevStep(key: StepKey): StepKey | null {
  const i = stepIndex(key);
  return i > 0 ? STEP_KEYS[i - 1]! : null;
}

/* ------------------------------------------------------------- schemas */

const phone = z
  .string()
  .trim()
  .refine((v) => v.replace(/\D/g, "").length >= 10, "Enter a phone number we can reach you on");

export const AboutYouSchema = z.object({
  legalFirstName: z.string().trim().min(1, "Enter your legal first name"),
  legalLastName: z.string().trim().min(1, "Enter your legal last name"),
  displayName: z.string().trim().min(2, "Guests see this name — at least 2 characters"),
  phone,
  countryCode: z.string().length(2, "Choose the country you're based in"),
  hostType: z.enum(["individual", "business"]),
  businessName: z.string().trim().optional(),
  taxId: z.string().trim().optional(),
  bio: z.string().trim().max(500).optional(),
  /**
   * Languages the host can deal with a guest in.
   *
   * Asked because Booking.com asks it and we did not — but with a list that
   * works here. Theirs is English, French, Italian, Russian and Spanish,
   * which is close to useless in Lagos. Optional: a host who skips it is
   * not blocked, they simply tell a guest less.
   */
  languages: z.array(z.string().trim().min(2).max(40)).max(12).optional(),
});

/**
 * The verification FIELDS, without the cross-field rule.
 *
 * Kept separate because DraftSchema calls .partial() on every step schema to
 * model a half-finished wizard, and Zod refuses: ".partial() cannot be used
 * on object schemas containing refinements". The rule below needs to see two
 * fields at once, so it cannot be expressed per-field.
 */
const VerificationFields = z.object({
  ownershipType: z.enum(["individual", "individual_business", "company"]).optional(),
  beneficialOwners: z
    .array(
      z.object({
        firstName: z.string().trim().min(1, "First name is required"),
        lastName: z.string().trim().min(1, "Last name is required"),
        dob: z.string().trim().min(4, "Date of birth is required"),
        alternateNames: z.string().trim().optional(),
      }),
    )
    .optional(),
  documentType: z.enum(["national_id", "passport", "drivers_licence", "voters_card"]),
  documentCountry: z.string().length(2),
  documentNumber: z.string().trim().min(4, "Enter the number exactly as printed"),
  /**
   * PATHS now, not booleans.
   *
   * These were `frontUploaded: z.literal(true)` and the drop zones toggled
   * them — so the step validated as complete with no file chosen, and every
   * host was "verified" against documents nobody had ever seen. A path has to
   * point at something in the private identity-docs bucket.
   *
   * `back` stays optional because a passport has no back.
   */
  frontPath: z.string().optional(),
  backPath: z.string().optional(),
  selfiePath: z.string().optional(),

  /**
   * Set when the profile's identity_status is already `verified`.
   *
   * A host adding their second listing has been checked once; asking for the
   * passport again reads as having lost it. The documents are not re-uploaded
   * and no path exists for them, so the paths cannot simply be required —
   * hence the refinement below rather than two `.min()` rules.
   *
   * It is a CLIENT convenience only. Nothing here can make somebody verified:
   * submit_identity_verification refuses to touch profiles.identity_status,
   * and the prefill is derived from that column rather than from this flag.
   */
  alreadyVerified: z.boolean().optional(),
  consent: z.literal(true, { message: "We need your consent to verify your identity" }),
});

/**
 * The step schema: the fields PLUS the cross-field rule.
 *
 * Documents are required UNLESS the identity is already verified. `back` is
 * never required — a passport has none, and demanding one would stop anyone
 * using the most common travel document.
 *
 * Built from VerificationFields rather than chained onto it so DraftSchema can
 * still call .partial() on the plain object. Zod refuses to partial a schema
 * carrying a refinement, which is what broke the build.
 */
export const VerificationSchema = VerificationFields.superRefine((value, ctx) => {
    if (value.alreadyVerified) return;

    if (!value.frontPath) {
      ctx.addIssue({
        code: "custom",
        path: ["frontPath"],
        message: "Upload the front of your document",
      });
    }
    if (!value.selfiePath) {
      ctx.addIssue({
        code: "custom",
        path: ["selfiePath"],
        message: "Upload a selfie so we can match it to the document",
      });
    }
  });

export const PropertyTypeSchema = z.object({
  propertyType: z.string().min(1, "Choose the kind of place you're listing"),
  category: z.enum(["entire_place", "private_room", "shared_room", "hotel"]),
  unitCountType: z.enum(["single", "multiple"]).optional(),
  numberOfProperties: z.number().int().min(1).max(500).optional(),
  isRegisteredBusiness: z.boolean(),
  registrationNumber: z.string().trim().optional(),
});

export const LocationSchema = z.object({
  addressLine1: z.string().trim().min(3, "Enter the street address"),
  addressLine2: z.string().trim().optional(),
  city: z.string().trim().min(2, "Enter the city"),
  state: z.string().trim().optional(),
  postalCode: z.string().trim().optional(),
  countryCode: z.string().length(2),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  pinConfirmed: z.literal(true, { message: "Confirm the pin is in the right place" }),
});

export const BedroomBedConfigSchema = z.object({
  bedroomIndex: z.number().int().min(1),
  singleBeds: z.number().int().min(0).default(0),
  doubleBeds: z.number().int().min(0).default(1),
  kingBeds: z.number().int().min(0).default(0),
  superKingBeds: z.number().int().min(0).default(0),
  ensuite: z.boolean().default(false),
});
export type BedroomBedConfig = z.infer<typeof BedroomBedConfigSchema>;

export const CapacitySchema = z.object({
  maxAdults: z.number().int().min(1).max(32),
  excludeInfants: z.boolean().optional(),
  maxChildren: z.number().int().min(0).max(16),
  cotsOffered: z.boolean().optional(),
  bedrooms: z.number().int().min(0).max(20),
  beds: z.number().int().min(1).max(40),
  bedDetails: z.array(BedroomBedConfigSchema).optional(),
  bathrooms: z.number().min(0.5).max(20),
  sizeSqm: z.number().min(5).max(2000).optional(),
  smokingAllowed: z.boolean().optional(),
  roomCount: z.number().int().min(1).max(500),
});

export const AmenitiesSchema = z.object({
  breakfastOffered: z.enum(["yes", "no"]).optional(),
  parkingAvailable: z.enum(["free", "paid", "no"]).optional(),
  bathroomItems: z.array(z.string()).optional(),
  amenities: z.array(z.string()).min(5, "Pick at least 5 — listings with fewer convert poorly"),
  /**
   * Free text for what the curated list has no word for.
   *
   * Deliberately separate from `amenities`: those are taxonomy keys that
   * search filters on, and these are words a host chose. Capped so the step
   * stays a list of amenities rather than a second description.
   */
  custom: z.array(z.string().trim().min(2).max(60)).max(12).optional(),
});

/**
 * Photos are FILES now, not a count.
 *
 * This used to be `photoCount: number` with the wizard's drop zone
 * incrementing it by three per click — so the step validated as complete with
 * no files anywhere, and a listing reached review with nothing to show.
 *
 * `files` holds the storage paths of images already uploaded to the host's
 * own folder. The property does not exist yet, so there is nothing for a
 * property_photos row to reference; submitListingAction attaches them once it
 * does.
 */
export const PhotosSchema = z.object({
  files: z
    .array(
      z.object({
        path: z.string().min(3),
        url: z.string().min(1),
        width: z.number().int().positive(),
        height: z.number().int().positive(),
      }),
    )
    .min(6, "At least 6 photos, including every bathroom"),
});

export const DescriptionSchema = z.object({
  title: z
    .string()
    .trim()
    .min(15, "At least 15 characters")
    .max(90, "Keep it under 90 characters so it doesn't truncate in search"),
  summary: z.string().trim().min(40, "One or two sentences at minimum").max(220),
  description: z
    .string()
    .trim()
    .min(200, "At least 200 characters — this is what guests read before booking"),
  neighbourhood: z.string().trim().optional(),
  gettingAround: z.string().trim().optional(),
});

/** Split out so the draft can reuse the plain object shape via `.partial()`. */
export const PricingFields = z.object({
  currency: z.string().length(3),
  baseNightly: z.number().int().positive("Enter a nightly rate"),
  weekendNightly: z.number().int().nonnegative().optional(),
  cleaningFee: z.number().int().nonnegative(),
  extraGuestFee: z.number().int().nonnegative().optional(),
  extraGuestAfter: z.number().int().positive().optional(),
  weeklyDiscountPct: z.number().int().min(0).max(60),
  monthlyDiscountPct: z.number().int().min(0).max(70),
  firstBookingsDiscount20: z.boolean().optional(),
  nonRefundableDiscountPct: z.number().int().min(0).max(30).optional(),
  nonRefundableEnabled: z.boolean().optional(),
  weeklyRatePlanEnabled: z.boolean().optional(),
  occupancyPricing1GuestDiscountPct: z.number().int().min(0).max(40).optional(),
  childrenStayFree: z.boolean().optional(),
});

export const PricingSchema = PricingFields.refine(
  (v) => !v.weekendNightly || v.weekendNightly >= v.baseNightly,
  { message: "Weekend rate is usually at or above the base rate", path: ["weekendNightly"] },
);

export const AvailabilitySchema = z.object({
  minNights: z.number().int().min(1).max(90),
  maxNights: z.number().int().min(1).max(365),
  advanceNoticeHours: z.number().int().min(0).max(168),
  bookingWindowDays: z.number().int().min(30).max(730),
  bookingMode: z.enum(["instant", "request"]),
  checkInFrom: z.string().min(1),
  checkInUntil: z.string().optional(),
  checkOutFrom: z.string().optional(),
  checkOutBy: z.string().min(1),
  smokingAllowed: z.boolean().optional(),
  childrenAllowed: z.boolean().optional(),
  partiesAllowed: z.boolean().optional(),
  petsAllowed: z.enum(["yes", "upon_request", "no"]).optional(),
  cancellationTier: z.enum(["flexible", "moderate", "firm", "strict"]),
});

/**
 * Payout details, or the note that we already hold them.
 *
 * `alreadyOnFile` is the same escape `alreadyVerified` provides for identity,
 * and for the same reason: a host adding a second property must not be asked
 * to re-enter a bank account the platform has already stored and verified.
 * Without it this step could never report complete for a returning host, so
 * "new listing" sent them back through the personal steps every time —
 * including their own name — which is the thing they kept hitting.
 *
 * Expressed as a refinement rather than a union because DraftSchema calls
 * .partial() on this, and a union has no .partial().
 */
/** The fields alone, so DraftSchema can call .partial() on them. */
const PayoutFields = z.object({
  paymentCollection: z.enum(["online", "at_property"]).optional(),
  method: z.enum(["bank_transfer", "mobile_money"]),
  accountName: z.string().trim().min(3, "Enter the account holder's name").optional(),
  bankCode: z.string().min(1, "Choose your bank").optional(),
  accountNumber: z
    .string()
    .trim()
    .regex(/^\d{10}$/, "Nigerian account numbers are 10 digits")
    .optional(),
  currency: z.string().length(3),
  confirmOwnership: z.literal(true).optional(),
  alreadyOnFile: z.literal(true).optional(),
});

export const PayoutSchema = PayoutFields.superRefine((value, ctx) => {
    if (value.alreadyOnFile) return;

    if (!value.accountName || value.accountName.trim().length < 3) {
      ctx.addIssue({ code: "custom", path: ["accountName"], message: "Enter the account holder's name" });
    }
    if (!value.bankCode) {
      ctx.addIssue({ code: "custom", path: ["bankCode"], message: "Choose your bank" });
    }
    if (!value.accountNumber || !/^\d{10}$/.test(value.accountNumber.trim())) {
      ctx.addIssue({
        code: "custom",
        path: ["accountNumber"],
        message: "Nigerian account numbers are 10 digits",
      });
    }
    if (value.confirmOwnership !== true) {
      ctx.addIssue({
        code: "custom",
        path: ["confirmOwnership"],
        message: "Confirm the account belongs to you or your registered business",
      });
    }
  });

export const DraftSchema = z.object({
  /**
   * Steps the host has actually been through.
   *
   * Completion needs this as well as validation: EMPTY_DRAFT's defaults
   * satisfy two schemas on their own, so without it those steps wore a green
   * tick before anyone had opened them.
   */
  visited: z.array(z.string()).optional(),
  aboutYou: AboutYouSchema.partial(),
  verification: VerificationFields.partial(),
  propertyType: PropertyTypeSchema.partial(),
  location: LocationSchema.partial(),
  capacity: CapacitySchema.partial(),
  amenities: AmenitiesSchema.partial(),
  photos: PhotosSchema.partial(),
  description: DescriptionSchema.partial(),
  pricing: PricingFields.partial(),
  availability: AvailabilitySchema.partial(),
  payout: PayoutFields.partial(),
});

export type Draft = z.infer<typeof DraftSchema>;

/** Which steps are complete, for the progress rail and the submit gate. */
/**
 * A step is complete when it VALIDATES **and** the host has been through it.
 *
 * Validation alone was not enough, and it showed: EMPTY_DRAFT ships sensible
 * defaults — maxAdults 2, bedrooms 1, minNights 2, bookingMode instant — which
 * satisfy CapacitySchema and AvailabilitySchema on their own. So "Rooms &
 * capacity" and "Availability" wore a green tick before the host had opened
 * them, and the progress bar counted work nobody had done.
 *
 * `visited` is appended when a step is left via Continue. It is part of the
 * draft, so it survives Save & exit and resuming on another device — the same
 * as every other answer.
 */
export function completedSteps(draft: Draft): Record<StepKey, boolean> {
  const seen = new Set(draft.visited ?? []);
  const done = (key: StepKey, valid: boolean) => valid && seen.has(key);

  const validity = {
    "about-you": AboutYouSchema.safeParse(draft.aboutYou).success,
    verification: VerificationSchema.safeParse(draft.verification).success,
    "property-type": PropertyTypeSchema.safeParse(draft.propertyType).success,
    location: LocationSchema.safeParse(draft.location).success,
    capacity: CapacitySchema.safeParse(draft.capacity).success,
    amenities: AmenitiesSchema.safeParse(draft.amenities).success,
    photos: PhotosSchema.safeParse(draft.photos).success,
    description: DescriptionSchema.safeParse(draft.description).success,
    pricing: PricingSchema.safeParse(draft.pricing).success,
    availability: AvailabilitySchema.safeParse(draft.availability).success,
    payout: PayoutSchema.safeParse(draft.payout).success,
    review: false,
  };

  return Object.fromEntries(
    STEP_KEYS.map((key) => [key, done(key, validity[key])]),
  ) as Record<StepKey, boolean>;
}

/**
 * The furthest step a host may jump to.
 *
 * The sidebar let anyone click step 9 while 4 to 8 were untouched, which is
 * how a listing reaches Review with no photos and no description. Navigation
 * is allowed up to and including the first INCOMPLETE step — forward by one,
 * backward freely, never skipping over unfinished work.
 */
export function furthestAllowedStep(draft: Draft): StepKey {
  const done = completedSteps(draft);
  return STEP_KEYS.find((key) => !done[key]) ?? STEP_KEYS[STEP_KEYS.length - 1]!;
}

export function canVisitStep(draft: Draft, step: StepKey): boolean {
  const limit = STEP_KEYS.indexOf(furthestAllowedStep(draft));
  return STEP_KEYS.indexOf(step) <= limit;
}

export function progressPct(draft: Draft) {
  const done = completedSteps(draft);
  const gated = STEP_KEYS.filter((k) => k !== "review");
  return (gated.filter((k) => done[k]).length / gated.length) * 100;
}

/** Markets that legally require a short-let registration number before publishing. */
export const REGISTRATION_REQUIRED = new Set(["PT", "FR", "ES", "NL"]);

export const NIGERIAN_BANKS = [
  { code: "044", name: "Access Bank" },
  { code: "023", name: "Citibank Nigeria" },
  { code: "050", name: "Ecobank Nigeria" },
  { code: "070", name: "Fidelity Bank" },
  { code: "011", name: "First Bank of Nigeria" },
  { code: "214", name: "First City Monument Bank" },
  { code: "058", name: "Guaranty Trust Bank" },
  { code: "030", name: "Heritage Bank" },
  { code: "301", name: "Jaiz Bank" },
  { code: "082", name: "Keystone Bank" },
  { code: "221", name: "Stanbic IBTC Bank" },
  { code: "232", name: "Sterling Bank" },
  { code: "032", name: "Union Bank of Nigeria" },
  { code: "033", name: "United Bank for Africa" },
  { code: "215", name: "Unity Bank" },
  { code: "035", name: "Wema Bank" },
  { code: "057", name: "Zenith Bank" },
  { code: "50211", name: "Kuda Microfinance Bank" },
  { code: "999992", name: "OPay" },
  { code: "999991", name: "PalmPay" },
  { code: "50515", name: "Moniepoint" },
] as const;
