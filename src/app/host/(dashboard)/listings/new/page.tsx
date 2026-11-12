import { redirect } from "next/navigation";

import { STEPS, completedSteps, type Draft } from "@/lib/onboarding";
import { hostProfileFactsAction, loadListingDraftAction } from "@/server/actions/unit";

/**
 * The property half of a draft, empty.
 *
 * Only the person steps are prefilled from the profile, so everything else
 * starts blank — and every blank step is, correctly, incomplete.
 */
const EMPTY_LIKE: Draft = {
  aboutYou: { hostType: "individual", countryCode: "NG" },
  verification: { documentCountry: "NG" },
  propertyType: { isRegisteredBusiness: false },
  location: { countryCode: "NG", lat: 6.4281, lng: 3.4219 },
  capacity: { maxAdults: 2, maxChildren: 0, bedrooms: 1, beds: 1, bathrooms: 1, roomCount: 1 },
  amenities: { amenities: [] },
  photos: { files: [] },
  description: {},
  pricing: { currency: "NGN", cleaningFee: 0 },
  availability: {
    minNights: 2, maxNights: 90, advanceNoticeHours: 24, bookingWindowDays: 365,
    bookingMode: "instant", checkInFrom: "15:00", checkOutBy: "11:00", cancellationTier: "moderate",
  },
  payout: { method: "bank_transfer", currency: "NGN" },
};

/**
 * "New listing" — the entry point every host-side link already pointed at.
 *
 * Five places link here (the dashboard, the listings page twice, and
 * insights) and the route did not exist, so the primary call to action for
 * acquiring supply was a 404 from every one of them. The wizard has always
 * lived at /host/onboarding/[step]; nothing ever bridged the two.
 *
 * Kept as a route rather than rewriting those five links, because this is the
 * URL a host would guess — and because it can do two things the raw wizard
 * URL cannot: resume an unfinished draft, and skip what it already knows.
 */
export default async function NewListingPage() {
  const [draft, facts] = await Promise.all([
    loadListingDraftAction() as Promise<Draft | null>,
    hostProfileFactsAction(),
  ]);

  if (draft) {
    /**
     * Resume at the first UNFINISHED step rather than the first step.
     *
     * Someone nine steps in who came back a day later should not be walked
     * through their own identity details again — and "Save & exit" promises
     * exactly that: "pick up where you left off".
     */
    const done = completedSteps(draft);

    /**
     * A FINISHED draft goes to review, not back to the beginning.
     *
     * find() returns undefined when every step is complete, and the fallback
     * was STEPS[0] — "About you". So a host whose draft was finished but
     * whose submit had failed was sent round the entire twelve-step wizard
     * again, starting with their own name, every single time they pressed
     * "New listing". The one state where somebody is closest to finishing
     * was the one treated as a fresh start.
     *
     * The last step is Review & submit, which is exactly where they were
     * trying to get back to.
     */
    const next = STEPS.find((step) => !done[step.key]) ?? STEPS[STEPS.length - 1]!;
    redirect(`/host/onboarding/${next.key}`);
  }

  /**
   * Land on the first step this host genuinely has not completed.
   *
   * Three of the twelve steps describe the PERSON: legal name, identity
   * documents, payout details. A verified host adding a second flat should
   * not re-enter an ID number the platform already checked — that reads as us
   * having lost it, and is a good reason to abandon a listing we want.
   *
   * Computed from a prefilled draft rather than from two booleans, because
   * "verified AND has a payout account" was too blunt: a host whose identity
   * is confirmed but whose bank details were never stored (which, until the
   * payout step started saving anything, was ALL of them) got sent back to
   * step one every time, including past the steps they had already done.
   *
   * Nothing about the property is assumed. Only the person.
   */
  const prefilled: Draft = {
    ...EMPTY_LIKE,
    aboutYou: {
      hostType: "individual",
      countryCode: facts?.countryCode ?? "NG",
      legalFirstName: facts?.legalFirstName,
      legalLastName: facts?.legalLastName,
      displayName: facts?.displayName,
      /**
       * The phone, which was missing here.
       *
       * AboutYouSchema requires it, so without it this step could never be
       * complete — and "start at the first unfinished step" therefore sent
       * a fully verified host back to "First, a bit about you" every time
       * they added a listing. The number was on their profile throughout.
       */
      phone: facts?.phone,
    },
    verification: facts?.identityVerified
      ? {
          documentType: "national_id",
          documentCountry: facts.countryCode ?? "NG",
          documentNumber: "on file",
          alreadyVerified: true,
          consent: true,
        }
      : { documentCountry: "NG" },
    /**
     * A bank account we already hold counts as done.
     *
     * Identity had an escape for this and payout did not, so the step could
     * never report complete for a returning host — and "start at the first
     * unfinished step" then walked them back through About you every time.
     * That is the "it starts the onboarding again from my name" complaint:
     * not the person steps failing to prefill, but one later step that could
     * never be satisfied dragging the whole wizard back to the beginning.
     */
    payout: facts?.hasPayoutAccount
      ? { method: "bank_transfer", currency: "NGN", alreadyOnFile: true }
      : { method: "bank_transfer", currency: "NGN" },
  };

  const already = completedSteps(prefilled);
  const first = STEPS.find((step) => !already[step.key]) ?? STEPS[0]!;
  redirect(`/host/onboarding/${first.key}`);
}
