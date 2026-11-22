"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle, ArrowLeft, ArrowRight, Bath, Bed, Building2, Calendar, Car, Check, CheckCircle2,
  Clock, CloudUpload, Coffee, CreditCard, DollarSign, FileLock2, HelpCircle, Home, Hotel,
  Image as ImageIcon, Info, LayoutGrid, Lock, MapPin, Minus, Pencil, Percent, Plus, Save, ShieldCheck, Sparkles, Trash2,
  Users, Utensils, Wifi, X,
} from "lucide-react";
import { toast } from "sonner";
import { hostProfileFactsAction, loadListingDraftAction, saveListingDraftAction } from "@/server/actions/unit";
import { useSession } from "@/lib/auth/use-session";

import { AddressAutocomplete } from "@/components/host/address-autocomplete";
import { DraftPhotoUploader } from "@/components/host/draft-photo-uploader";
import { LocationPicker } from "@/components/host/location-picker";
import { RegionCitySelect } from "@/components/host/region-city-select";
import { IdentityDocuments } from "@/components/host/document-uploader";
import { Logo } from "@/components/layout/logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import {
  Checkbox, Field, Input, RadioCard, RadioGroup, Select, Switch, Textarea,
} from "@/components/ui/form";
import { AMENITIES, AMENITY_GROUPS, CANCELLATION_POLICIES, PROPERTY_TYPES } from "@/lib/data/taxonomy";
import { formatMoney } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import {
  canVisitStep, completedSteps, NIGERIAN_BANKS, progressPct, REGISTRATION_REQUIRED, STEPS,
  type Draft, type StepKey, type BedroomBedConfig,
  AboutYouSchema, AmenitiesSchema, AvailabilitySchema, CapacitySchema, DescriptionSchema,
  LocationSchema, PayoutSchema, PhotosSchema, PricingSchema, PropertyTypeSchema, VerificationSchema,
} from "@/lib/onboarding";
import { submitListingAction } from "@/server/actions/listing";
import { cn, groupBy } from "@/lib/utils";
import type { ZodType } from "zod";

/**
 * The saved-draft key, per account.
 *
 * It was one shared key, "mch-host-draft". Two accounts on the same phone
 * therefore shared one draft: a brand-new guest opening the host wizard was
 * shown the previous account holder's legal first name, legal last name,
 * phone number and country, already filled in. Those are somebody's identity
 * details, shown to a stranger, and had they pressed Continue they would have
 * been submitted as their own.
 *
 * Signing out does not help on its own — localStorage outlives a session by
 * design, which is the whole point of "come back days later". The key has to
 * carry whose draft it is.
 */
function draftKey(userId: string) {
  return `mch-host-draft:${userId}`;
}

const SCHEMAS: Record<string, ZodType> = {
  "about-you": AboutYouSchema,
  verification: VerificationSchema,
  "property-type": PropertyTypeSchema,
  location: LocationSchema,
  capacity: CapacitySchema,
  amenities: AmenitiesSchema,
  photos: PhotosSchema,
  description: DescriptionSchema,
  pricing: PricingSchema,
  availability: AvailabilitySchema,
  payout: PayoutSchema,
};

const DRAFT_FIELD: Record<string, keyof Draft> = {
  "about-you": "aboutYou",
  verification: "verification",
  "property-type": "propertyType",
  location: "location",
  capacity: "capacity",
  amenities: "amenities",
  photos: "photos",
  description: "description",
  pricing: "pricing",
  availability: "availability",
  payout: "payout",
};

const EMPTY_DRAFT: Draft = {
  aboutYou: { hostType: "individual", countryCode: "NG", languages: ["English"] },
  verification: { documentCountry: "NG", ownershipType: "individual", beneficialOwners: [] },
  propertyType: { isRegisteredBusiness: false, unitCountType: "single", numberOfProperties: 1 },
  location: { countryCode: "NG", lat: 6.4281, lng: 3.4219 },
  capacity: {
    maxAdults: 2,
    excludeInfants: true,
    maxChildren: 0,
    cotsOffered: false,
    bedrooms: 1,
    beds: 1,
    bathrooms: 1,
    smokingAllowed: false,
    roomCount: 1,
    bedDetails: [
      {
        bedroomIndex: 1,
        singleBeds: 0,
        doubleBeds: 1,
        kingBeds: 0,
        superKingBeds: 0,
        ensuite: true,
      },
    ],
  },
  amenities: {
    breakfastOffered: "no",
    parkingAvailable: "free",
    bathroomItems: ["toilet_paper", "shower", "toilet", "towels"],
    amenities: [],
  },
  photos: { files: [] },
  description: {},
  pricing: {
    currency: "NGN",
    cleaningFee: 0,
    weeklyDiscountPct: 15,
    monthlyDiscountPct: 20,
    firstBookingsDiscount20: true,
    nonRefundableDiscountPct: 10,
    nonRefundableEnabled: true,
    weeklyRatePlanEnabled: true,
    occupancyPricing1GuestDiscountPct: 10,
    childrenStayFree: true,
  },
  availability: {
    minNights: 1,
    maxNights: 90,
    advanceNoticeHours: 24,
    bookingWindowDays: 365,
    bookingMode: "instant",
    checkInFrom: "15:00",
    checkInUntil: "21:00",
    checkOutFrom: "08:00",
    checkOutBy: "11:00",
    smokingAllowed: false,
    childrenAllowed: true,
    partiesAllowed: false,
    petsAllowed: "no",
    cancellationTier: "moderate",
  },
  payout: { paymentCollection: "online", method: "bank_transfer", currency: "NGN" },
};

const MILESTONE_GROUPS = [
  {
    number: 1,
    title: "Property details",
    description: "Accommodation type, name, location and contact details.",
    icon: Building2,
    steps: ["about-you", "property-type", "location"] as StepKey[],
  },
  {
    number: 2,
    title: "Units & layout",
    description: "Bedrooms, bathrooms, capacity, services, breakfast, parking, and facilities.",
    icon: Bed,
    steps: ["capacity", "amenities", "description"] as StepKey[],
  },
  {
    number: 3,
    title: "Photos",
    description: "High-quality photos showcasing your bedrooms, living areas, and bathrooms.",
    icon: ImageIcon,
    steps: ["photos"] as StepKey[],
  },
  {
    number: 4,
    title: "Final steps",
    description: "Pricing benchmark, rate plans, house rules, payouts, and partner verification.",
    icon: DollarSign,
    steps: ["pricing", "availability", "payout", "verification", "review"] as StepKey[],
  },
];

export function OnboardingWizard({ step }: { step: StepKey }) {
  const router = useRouter();
  const { session } = useSession();
  const userId = session?.userId ?? null;
  const [draft, setDraft] = React.useState<Draft>(EMPTY_DRAFT);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const [loaded, setLoaded] = React.useState(false);
  const [showOverviewModal, setShowOverviewModal] = React.useState(false);

  /**
   * Save-and-continue: the draft survives a refresh, a crash, or coming back
   * days later. Hydrating from localStorage has to happen after mount — reading
   * it during render would produce different HTML on server and client.
   */
  React.useEffect(() => {
    // Nothing is read or written until we know whose draft it would be.
    if (!userId) return;

    let cancelled = false;

    (async () => {
      try {
        const raw = localStorage.getItem(draftKey(userId));
        if (raw) {
          if (!cancelled) setDraft({ ...EMPTY_DRAFT, ...(JSON.parse(raw) as Draft) });
          if (!cancelled) setLoaded(true);
          return;
        }
      } catch {
        /* corrupt draft — fall through to the server copy */
      }

      /**
       * Nothing locally: this is a different browser or a cleared cache, which
       * is exactly the case "pick up where you left off" is promising to
       * handle. localStorage alone only ever covered a refresh on the same
       * machine.
       */
      const [remote, facts] = await Promise.all([
        loadListingDraftAction(),
        hostProfileFactsAction(),
      ]);

      if (cancelled) return;

      if (remote) {
        setDraft({ ...EMPTY_DRAFT, ...(remote as Draft) });
      } else if (facts) {
        /**
         * A returning host starts with what we already hold about them.
         *
         * Their legal name and country are on the profile, and their identity
         * has been checked. Asking for all of it again on a second listing
         * reads as the platform having lost it — and an ID number is exactly
         * the field someone abandons a form rather than dig out twice.
         *
         * Only the PERSON steps are prefilled. Nothing about the property is
         * assumed from a previous listing: two flats in the same building
         * still differ in every way that matters to a guest.
         */
        setDraft({
          ...EMPTY_DRAFT,
          aboutYou: {
            ...EMPTY_DRAFT.aboutYou,
            legalFirstName: facts.legalFirstName ?? undefined,
            legalLastName: facts.legalLastName ?? undefined,
            displayName: facts.displayName ?? undefined,
            phone: facts.phone ?? undefined,
            countryCode: facts.countryCode ?? EMPTY_DRAFT.aboutYou.countryCode,
          },
          verification: facts.identityVerified
            ? {
                ...EMPTY_DRAFT.verification,
                // Already checked. The step shows as satisfied rather than
                // asking for documents a second time.
                documentType: "national_id",
                documentCountry: facts.countryCode ?? "NG",
                documentNumber: "on file",
                // No paths: the documents were reviewed once and are not
                // re-uploaded. The schema accepts this instead.
                alreadyVerified: true,
                consent: true,
              }
            : EMPTY_DRAFT.verification,
        });
      }

      setLoaded(true);
    })();

    return () => {
      cancelled = true;
    };
    // Re-runs once the session resolves, which is when the key becomes known.
  }, [userId]);

  React.useEffect(() => {
    if (!loaded) return;
    try {
      if (userId) localStorage.setItem(draftKey(userId), JSON.stringify(draft));
    } catch {
      /* quota — autosave is best-effort; the server copy is authoritative */
    }
  }, [draft, loaded]);

  const done = completedSteps(draft);
  const pct = progressPct(draft);
  const index = STEPS.findIndex((s) => s.key === step);
  const current = STEPS[index]!;
  const previous = index > 0 ? STEPS[index - 1]! : null;
  const upcoming = index < STEPS.length - 1 ? STEPS[index + 1]! : null;

  function patch<K extends keyof Draft>(key: K, value: Partial<Draft[K]>) {
    setDraft((d) => ({ ...d, [key]: { ...d[key], ...value } }));
    setErrors({});
  }

  function validateAndGo(target: string) {
    const schema = SCHEMAS[step];
    const field = DRAFT_FIELD[step];

    if (schema && field) {
      const parsed = schema.safeParse(draft[field]);
      if (!parsed.success) {
        const next: Record<string, string> = {};
        for (const issue of parsed.error.issues) next[String(issue.path[0])] = issue.message;
        setErrors(next);
        toast.error("A few things still need attention", {
          description: Object.values(next)[0],
        });
        return;
      }
    }

    /**
     * Record that this step was actually completed by a person.
     *
     * Validation alone marked "Rooms & capacity" and "Availability" done
     * before anyone opened them — EMPTY_DRAFT's defaults satisfy both
     * schemas. A step now counts only once it has been passed through.
     */
    setDraft((d) => ({
      ...d,
      visited: [...new Set([...(d.visited ?? []), step])],
    }));

    setErrors({});
    router.push(`/host/onboarding/${target}`);
  }

  async function saveAndExit() {
    setSaving(true);

    const result = await saveListingDraftAction(draft, step);
    setSaving(false);

    if (!result.ok) {
      // Staying put matters here. Navigating away after a failed save is how
      // someone loses ten steps of work having been told it was kept.
      toast.error("Not saved", { description: result.error });
      return;
    }

    toast.success("Draft saved", {
      description: "Pick up exactly where you left off — your listings are under Account.",
    });

    /**
     * NOT /host/listings.
     *
     * That route is inside the (dashboard) group, which requireHost() guards.
     * Somebody still part-way through onboarding has no host role yet — it is
     * granted at submit — so the redirect bounced straight back here and
     * "Save & exit" saved the draft and visibly did nothing.
     *
     * /account is somewhere they can actually go, whichever role they hold.
     */
    router.push("/account");
  }

  const groupedSteps = groupBy([...STEPS], (s) => s.group);

  return (
    <div className="min-h-dvh bg-bg-subtle">
      {/* ------------------------------------------------------------ topbar */}
      <header className="sticky top-0 z-40 border-b border-border-subtle bg-surface/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center gap-4 px-4 sm:px-6">
          <Logo />
          <span className="hidden rounded-full bg-bg-muted px-2.5 py-1 text-caption font-semibold text-fg-muted sm:inline">
            Listing a property
          </span>
          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowOverviewModal(true)}
              leadingIcon={<LayoutGrid className="size-4" aria-hidden />}
            >
              Milestones &amp; steps
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={saveAndExit}
              loading={saving}
              loadingText="Saving…"
              leadingIcon={<Save aria-hidden />}
            >
              Save &amp; exit
            </Button>
          </div>
        </div>
        <div className="h-1 bg-bg-muted">
          <div
            className="h-full bg-brand transition-[width] duration-500"
            style={{ width: `${pct}%` }}
            role="progressbar"
            aria-valuenow={Math.round(pct)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Onboarding progress"
          />
        </div>
      </header>

      {/* Registration Steps Overview Hub Modal */}
      {showOverviewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="relative max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-surface p-6 shadow-2xl sm:p-8">
            <button
              type="button"
              onClick={() => setShowOverviewModal(false)}
              className="absolute right-4 top-4 rounded-full p-2 text-fg-muted hover:bg-bg-muted hover:text-fg"
              aria-label="Close overview"
            >
              <X className="size-5" />
            </button>

            <div className="mb-6">
              <span className="rounded-full bg-brand-subtle px-3 py-1 text-caption font-semibold text-brand-subtle-fg">
                Registration roadmap
              </span>
              <h2 className="mt-2 text-h2">Registration steps</h2>
              <p className="mt-1 text-body text-fg-muted">
                Complete these 4 milestones to list your property and start welcoming guests.
              </p>
              <div className="mt-4 flex items-center gap-3">
                <div className="h-2 flex-1 rounded-full bg-bg-muted overflow-hidden">
                  <div className="h-full bg-brand transition-all" style={{ width: `${pct}%` }} />
                </div>
                <span className="text-body-sm font-semibold text-fg tnum">{Math.round(pct)}% done</span>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {MILESTONE_GROUPS.map((m) => {
                const finishedCount = m.steps.filter((s) => done[s]).length;
                const isAllDone = finishedCount === m.steps.length;
                const isStarted = finishedCount > 0;
                const nextStepInMilestone = m.steps.find((s) => !done[s]) ?? m.steps[0];
                const IconComponent = m.icon;

                return (
                  <div
                    key={m.number}
                    className="flex flex-col justify-between rounded-xl border border-border-subtle bg-bg-subtle/50 p-5 transition-shadow hover:shadow-md"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <div className="flex size-8 items-center justify-center rounded-lg bg-brand-subtle text-brand-subtle-fg">
                            <IconComponent className="size-4" />
                          </div>
                          <span className="text-caption font-semibold text-fg-subtle">
                            Step {m.number}
                          </span>
                        </div>
                        {isAllDone ? (
                          <Badge tone="success" className="gap-1">
                            <Check className="size-3" /> Completed
                          </Badge>
                        ) : isStarted ? (
                          <Badge tone="warning">
                            {finishedCount} of {m.steps.length} done
                          </Badge>
                        ) : (
                          <Badge tone="outline">Not started</Badge>
                        )}
                      </div>

                      <h3 className="mt-3 text-h4 font-semibold text-fg">{m.title}</h3>
                      <p className="mt-1 text-body-sm text-fg-muted">{m.description}</p>

                      <ul className="mt-4 space-y-1.5 border-t border-border-subtle pt-3">
                        {m.steps.map((stKey) => {
                          const stDef = STEPS.find((s) => s.key === stKey);
                          const isStDone = done[stKey];
                          const isStCurrent = stKey === step;
                          return (
                            <li key={stKey} className="flex items-center justify-between text-body-sm">
                              <span className={cn(isStCurrent ? "font-semibold text-brand" : "text-fg")}>
                                {stDef?.label ?? stKey}
                              </span>
                              {isStDone ? (
                                <Check className="size-4 text-success" />
                              ) : (
                                <span className="size-2 rounded-full bg-border-strong" />
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>

                    <div className="mt-5 pt-3">
                      <Button
                        variant={isAllDone ? "secondary" : "primary"}
                        size="sm"
                        className="w-full"
                        onClick={() => {
                          setShowOverviewModal(false);
                          router.push(`/host/onboarding/${nextStepInMilestone}`);
                        }}
                      >
                        {isAllDone ? "Review details" : isStarted ? "Continue" : "Start"}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <div className="mx-auto flex max-w-[1200px] gap-10 px-4 py-8 sm:px-6">
        {/* ------------------------------------------------------ step rail */}
        <aside className="hidden w-60 shrink-0 lg:block">
          <div className="sticky top-28">
            <p className="mb-4 text-body-sm text-fg-muted tnum">{Math.round(pct)}% complete</p>
            {Object.entries(groupedSteps).map(([group, items]) => (
              <div key={group} className="mb-6">
                <p className="mb-2 text-overline text-fg-subtle">{group}</p>
                <ol className="space-y-0.5">
                  {items.map((s) => {
                    const isDone = done[s.key];
                    const isCurrent = s.key === step;
                    /**
                     * Steps beyond the first unfinished one are not clickable.
                     *
                     * The rail let anyone jump to step 9 with 4 to 8 untouched,
                     * which is how a listing reaches Review with no photos and
                     * no description. Back is always free; forward is one step
                     * at a time.
                     */
                    const reachable = canVisitStep(draft, s.key);
                    return (
                      <li key={s.key}>
                        <Link
                          href={reachable ? `/host/onboarding/${s.key}` : "#"}
                          aria-current={isCurrent ? "step" : undefined}
                          aria-disabled={!reachable}
                          tabIndex={reachable ? undefined : -1}
                          title={reachable ? undefined : "Finish the earlier steps first"}
                          onClick={(e) => {
                            if (!reachable) e.preventDefault();
                          }}
                          className={cn(
                            "flex items-center gap-2.5 rounded-md px-3 py-2 text-body-sm transition-colors",
                            isCurrent
                              ? "bg-brand-subtle font-semibold text-brand-subtle-fg"
                              : reachable
                                ? "text-fg-muted hover:bg-bg-muted hover:text-fg"
                                : "cursor-not-allowed text-fg-subtle opacity-55",
                          )}
                        >
                          <span
                            className={cn(
                              "flex size-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold",
                              isDone
                                ? "border-success bg-success text-white"
                                : isCurrent
                                  ? "border-brand text-brand"
                                  : "border-border-strong text-fg-subtle",
                            )}
                          >
                            {isDone ? <Check className="size-3" aria-hidden /> : STEPS.indexOf(s) + 1}
                          </span>
                          {s.label}
                        </Link>
                      </li>
                    );
                  })}
                </ol>
              </div>
            ))}
          </div>
        </aside>

        {/* ----------------------------------------------------------- form */}
        <main id="main" className="min-w-0 flex-1 pb-20">
          <p className="mb-1.5 text-overline text-fg-subtle tnum">
            Step {index + 1} of {STEPS.length} · {current.group}
          </p>

          <StepBody
            step={step}
            draft={draft}
            patch={patch}
            errors={errors}
            done={done}
          />

          {/* ----------------------------------------------------- nav */}
          <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-6">
            {previous ? (
              <Button variant="ghost" asChild leadingIcon={<ArrowLeft aria-hidden />}>
                <Link href={`/host/onboarding/${previous.key}`}>{previous.label}</Link>
              </Button>
            ) : (
              <Button variant="ghost" asChild leadingIcon={<ArrowLeft aria-hidden />}>
                <Link href="/host">Back to hosting</Link>
              </Button>
            )}

            {upcoming ? (
              <Button
                size="lg"
                onClick={() => validateAndGo(upcoming.key)}
                trailingIcon={<ArrowRight aria-hidden />}
              >
                Continue
              </Button>
            ) : null}
          </div>
        </main>
      </div>
    </div>
  );
}

/* ====================================================================== */
/* Step bodies                                                             */
/* ====================================================================== */

type StepProps = {
  step: StepKey;
  draft: Draft;
  patch: <K extends keyof Draft>(key: K, value: Partial<Draft[K]>) => void;
  errors: Record<string, string>;
  done: Record<StepKey, boolean>;
};

function StepHeading({ title, lead }: { title: string; lead: string }) {
  return (
    <div className="mb-7">
      <h1 className="text-h1">{title}</h1>
      <p className="mt-2 max-w-xl text-body-lg text-fg-muted">{lead}</p>
    </div>
  );
}

function StepBody({ step, draft, patch, errors, done }: StepProps) {
  switch (step) {
    case "about-you":
      return <AboutYouStep draft={draft} patch={patch} errors={errors} />;
    case "verification":
      return <VerificationStep draft={draft} patch={patch} errors={errors} />;
    case "property-type":
      return <PropertyTypeStep draft={draft} patch={patch} errors={errors} />;
    case "location":
      return <LocationStep draft={draft} patch={patch} errors={errors} />;
    case "capacity":
      return <CapacityStep draft={draft} patch={patch} errors={errors} />;
    case "amenities":
      return <AmenitiesStep draft={draft} patch={patch} errors={errors} />;
    case "photos":
      return <PhotosStep draft={draft} patch={patch} errors={errors} />;
    case "description":
      return <DescriptionStep draft={draft} patch={patch} errors={errors} />;
    case "pricing":
      return <PricingStep draft={draft} patch={patch} errors={errors} />;
    case "availability":
      return <AvailabilityStep draft={draft} patch={patch} errors={errors} />;
    case "payout":
      return <PayoutStep draft={draft} patch={patch} errors={errors} />;
    case "review":
      return <ReviewStep draft={draft} done={done} />;
  }
}

type BodyProps = Pick<StepProps, "draft" | "patch" | "errors">;

/* ------------------------------------------------------------- about you */

function AboutYouStep({ draft, patch, errors }: BodyProps) {
  const v = draft.aboutYou;
  return (
    <>
      <StepHeading
        title="First, a bit about you"
        lead="Your legal name must match your ID and your payout account. Guests only see your display name."
      />
      <Card>
        <div className="space-y-5 p-5">
          <RadioGroup
            value={v.hostType ?? "individual"}
            onValueChange={(value) => patch("aboutYou", { hostType: value as "individual" | "business" })}
          >
            <RadioCard
              value="individual"
              label="I'm hosting as an individual"
              description="A room, a flat, a house you own or manage personally."
            />
            <RadioCard
              value="business"
              label="I'm hosting as a business"
              description="A registered company, hotel or property management firm."
            />
          </RadioGroup>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Legal first name" htmlFor="legalFirstName" required error={errors.legalFirstName}>
              <Input
                value={v.legalFirstName ?? ""}
                onChange={(e) => patch("aboutYou", { legalFirstName: e.target.value })}
                autoComplete="given-name"
              />
            </Field>
            <Field label="Legal last name" htmlFor="legalLastName" required error={errors.legalLastName}>
              <Input
                value={v.legalLastName ?? ""}
                onChange={(e) => patch("aboutYou", { legalLastName: e.target.value })}
                autoComplete="family-name"
              />
            </Field>
          </div>

          <Field
            label="Display name"
            htmlFor="displayName"
            required
            error={errors.displayName}
            hint="What guests see on your listing. A first name is fine."
          >
            <Input
              value={v.displayName ?? ""}
              onChange={(e) => patch("aboutYou", { displayName: e.target.value })}
            />
          </Field>

          {v.hostType === "business" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Registered business name" htmlFor="businessName">
                <Input
                  value={v.businessName ?? ""}
                  onChange={(e) => patch("aboutYou", { businessName: e.target.value })}
                />
              </Field>
              <Field label="Tax identification number" htmlFor="taxId" hint="TIN, used for remittance reporting.">
                <Input
                  value={v.taxId ?? ""}
                  onChange={(e) => patch("aboutYou", { taxId: e.target.value })}
                />
              </Field>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Phone" htmlFor="phone" required error={errors.phone} hint="For urgent booking issues only.">
              <Input
                type="tel"
                value={v.phone ?? ""}
                onChange={(e) => patch("aboutYou", { phone: e.target.value })}
                placeholder="+234 800 000 0000"
              />
            </Field>
            <Field label="Country you're based in" htmlFor="countryCode" required error={errors.countryCode}>
              <Select
                value={v.countryCode ?? "NG"}
                onChange={(e) => patch("aboutYou", { countryCode: e.target.value })}
              >
                {[
                  ["NG", "Nigeria"], ["GH", "Ghana"], ["KE", "Kenya"], ["ZA", "South Africa"],
                  ["TZ", "Tanzania"], ["MA", "Morocco"], ["PT", "Portugal"], ["AE", "UAE"],
                ].map(([code, name]) => (
                  <option key={code} value={code}>{name}</option>
                ))}
              </Select>
            </Field>
          </div>

          <Field
            label="About you"
            htmlFor="bio"
            hint="Two or three sentences. Guests read this when deciding whether to request a booking."
          >
            <Textarea
              value={v.bio ?? ""}
              onChange={(e) => patch("aboutYou", { bio: e.target.value })}
              maxLength={500}
              placeholder="How long you've hosted, what you're like to deal with, how quickly you reply…"
            />
          </Field>

          {/*
            * What language can a guest reach you in?
            *
            * Booking.com asks this and we did not. Their list is English,
            * French, Italian, Russian and Spanish — close to useless in
            * Lagos, which makes this one of the easiest places to be better
            * than them rather than level with them.
            *
            * Pidgin sits beside English on purpose. It is the common
            * language of hospitality here, it is what a guest, a driver and
            * a gateman will actually share, and no international platform
            * lists it.
            *
            * Optional. A host who skips it is not blocked; they simply tell
            * a guest less about themselves.
            */}
          <Field
            label="What can guests speak to you in?"
            htmlFor="languages"
            hint="Optional. Pick every language you or your staff can handle a guest in."
          >
            <div className="flex flex-wrap gap-2">
              {[
                "English",
                "Nigerian Pidgin",
                "Hausa",
                "Igbo",
                "Yoruba",
                "French",
                "Arabic",
                "Portuguese",
              ].map((language) => {
                const chosen = (v.languages ?? []).includes(language);

                return (
                  <button
                    key={language}
                    type="button"
                    aria-pressed={chosen}
                    onClick={() => {
                      const next = new Set(v.languages ?? []);
                      if (chosen) next.delete(language);
                      else next.add(language);
                      patch("aboutYou", { languages: [...next] });
                    }}
                    className={cn(
                      "rounded-full border px-3.5 py-2 text-body-sm font-medium transition-colors",
                      chosen
                        ? "border-brand bg-brand text-brand-fg"
                        : "border-border bg-surface text-fg hover:border-border-strong hover:bg-bg-subtle",
                    )}
                  >
                    {chosen && <Check className="mr-1 inline size-3.5" aria-hidden />}
                    {language}
                  </button>
                );
              })}
            </div>
          </Field>
        </div>
      </Card>
    </>
  );
}

/* ---------------------------------------------------------- verification */

function UploadTile({
  label,
  hint,
  uploaded,
  onToggle,
  error,
}: {
  label: string;
  hint: string;
  uploaded: boolean;
  onToggle: () => void;
  error?: string;
}) {
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={uploaded}
        className={cn(
          "flex w-full flex-col items-center gap-2 rounded-lg border-2 border-dashed p-6 text-center transition-colors",
          uploaded
            ? "border-success bg-success-bg"
            : error
              ? "border-danger bg-danger-bg"
              : "border-border hover:border-border-strong hover:bg-bg-subtle",
        )}
      >
        <span
          className={cn(
            "flex size-10 items-center justify-center rounded-full",
            uploaded ? "bg-success text-white" : "bg-bg-muted text-fg-muted",
          )}
        >
          {uploaded ? <Check className="size-5" aria-hidden /> : <CloudUpload className="size-5" aria-hidden />}
        </span>
        <span className={cn("text-body font-medium", uploaded ? "text-success-fg" : "text-fg")}>
          {uploaded ? `${label} uploaded` : label}
        </span>
        <span className="text-body-sm text-fg-muted">{hint}</span>
      </button>
      {error && <p role="alert" className="mt-1.5 text-body-sm text-danger-fg">{error}</p>}
    </div>
  );
}

function VerificationStep({ draft, patch, errors }: BodyProps) {
  const v = draft.verification;
  const isBusiness = v.ownershipType === "individual_business" || v.ownershipType === "company" || draft.aboutYou?.hostType === "business";
  const beneficialOwners = v.beneficialOwners && v.beneficialOwners.length > 0
    ? v.beneficialOwners
    : [{ firstName: "", lastName: "", dob: "", alternateNames: "" }];

  function updateOwner(idx: number, changes: Partial<(typeof beneficialOwners)[number]>) {
    const next = beneficialOwners.map((o, i) => (i === idx ? { ...o, ...changes } : o));
    patch("verification", { beneficialOwners: next });
  }

  function addOwner() {
    patch("verification", {
      beneficialOwners: [...beneficialOwners, { firstName: "", lastName: "", dob: "", alternateNames: "" }],
    });
  }

  function removeOwner(idx: number) {
    if (beneficialOwners.length <= 1) return;
    patch("verification", { beneficialOwners: beneficialOwners.filter((_, i) => i !== idx) });
  }

  /**
   * One folder per draft, resolved from the signed-in user.
   *
   * Stable across re-renders so replacing a document overwrites it instead of
   * leaving the old one behind in a private bucket nobody will ever look in.
   */
  const [identityFolder, setIdentityFolder] = React.useState("");
  React.useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => {
      if (data.user) setIdentityFolder(`${data.user.id}/identity`);
    });
  }, []);

  return (
    <>
      <StepHeading
        title="Partner verification"
        lead="In order to comply with various legal and regulatory requirements, we need to collect and verify some information about you and your property."
      />

      <Alert tone="info" icon={FileLock2} title="How your documents are handled" className="mb-5">
        Documents go straight to our verification provider over an encrypted channel. We store only
        the <em>outcome</em> and a reference — never the images. They are never visible to guests,
        never attached to your public profile, and are deleted by the provider on a 90-day schedule.
      </Alert>

      {/* Booking.com Ownership Type */}
      <Card className="mb-5">
        <div className="space-y-4 p-5">
          <label className="block text-body font-semibold text-fg">
            Is the accommodation owned by an individual or a business entity?
          </label>
          <RadioGroup
            value={v.ownershipType ?? "individual"}
            onValueChange={(val) => patch("verification", { ownershipType: val as "individual" | "individual_business" | "company" })}
          >
            <RadioCard
              value="individual"
              label="I am an individual"
              description="You own or operate this property in your personal capacity."
            />
            <RadioCard
              value="individual_business"
              label="I am an individual running a business"
              description="You are a sole proprietor or managing property commercially."
            />
            <RadioCard
              value="company"
              label="I represent a registered company"
              description="A registered hospitality business, limited company or property firm."
            />
          </RadioGroup>
        </div>
      </Card>

      {/* Booking.com 25%+ Beneficial Owners */}
      {isBusiness && (
        <Card className="mb-5">
          <div className="space-y-4 p-5">
            <div>
              <h2 className="text-body font-semibold text-fg">Beneficial ownership</h2>
              <p className="mt-1 text-body-sm text-fg-muted">
                Please provide the full names and dates of birth of all individuals who own 25% or more of the accommodation or operating entity.
              </p>
            </div>

            <div className="space-y-4">
              {beneficialOwners.map((owner, idx) => (
                <div key={idx} className="rounded-lg border border-border bg-bg-subtle/50 p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="text-body-sm font-semibold text-fg">Owner {idx + 1}</span>
                    {beneficialOwners.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeOwner(idx)}
                        className="text-body-sm text-danger hover:underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="First name" htmlFor={`ownerFirst_${idx}`} required>
                      <Input
                        value={owner.firstName}
                        placeholder="First name"
                        onChange={(e) => updateOwner(idx, { firstName: e.target.value })}
                      />
                    </Field>
                    <Field label="Last name" htmlFor={`ownerLast_${idx}`} required>
                      <Input
                        value={owner.lastName}
                        placeholder="Last name"
                        onChange={(e) => updateOwner(idx, { lastName: e.target.value })}
                      />
                    </Field>
                    <Field label="Date of birth" htmlFor={`ownerDob_${idx}`} required>
                      <Input
                        type="date"
                        value={owner.dob}
                        onChange={(e) => updateOwner(idx, { dob: e.target.value })}
                      />
                    </Field>
                  </div>
                  <div className="mt-3">
                    <Field label="Alternative name or alias (optional)" htmlFor={`ownerAlt_${idx}`}>
                      <Input
                        value={owner.alternateNames ?? ""}
                        placeholder="If owner goes by another name"
                        onChange={(e) => updateOwner(idx, { alternateNames: e.target.value })}
                      />
                    </Field>
                  </div>
                </div>
              ))}
            </div>

            <Button
              type="button"
              variant="secondary"
              onClick={addOwner}
              leadingIcon={<Plus className="size-4" />}
            >
              Add another owner
            </Button>
          </div>
        </Card>
      )}

      {/* ID Document & Uploads */}
      <Card>
        <div className="space-y-5 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Document type" htmlFor="documentType" required error={errors.documentType}>
              <Select
                value={v.documentType ?? ""}
                onChange={(e) =>
                  patch("verification", { documentType: e.target.value as typeof v.documentType })
                }
              >
                <option value="">Choose a document…</option>
                <option value="national_id">National ID card (NIN)</option>
                <option value="passport">International passport</option>
                <option value="drivers_licence">Driver&apos;s licence</option>
                <option value="voters_card">Voter&apos;s card</option>
              </Select>
            </Field>
            <Field label="Issuing country" htmlFor="documentCountry" required>
              <Select
                value={v.documentCountry ?? "NG"}
                onChange={(e) => patch("verification", { documentCountry: e.target.value })}
              >
                {[["NG", "Nigeria"], ["GH", "Ghana"], ["KE", "Kenya"], ["ZA", "South Africa"], ["MA", "Morocco"]].map(
                  ([code, name]) => (
                    <option key={code} value={code}>{name}</option>
                  ),
                )}
              </Select>
            </Field>
          </div>

          <Field
            label="Document number"
            htmlFor="documentNumber"
            required
            error={errors.documentNumber}
            hint="Exactly as printed, including any letters."
          >
            <Input
              value={v.documentNumber ?? ""}
              onChange={(e) => patch("verification", { documentNumber: e.target.value })}
              autoComplete="off"
            />
          </Field>

          <IdentityDocuments
            folder={identityFolder}
            value={{ front: v.frontPath, back: v.backPath, selfie: v.selfiePath }}
            onChange={(next) =>
              patch("verification", {
                frontPath: next.front,
                backPath: next.back,
                selfiePath: next.selfie,
              })
            }
            errors={{ front: errors.frontPath, selfie: errors.selfiePath }}
          />

          <Checkbox
            checked={!!v.consent}
            onCheckedChange={(value) => patch("verification", { consent: (value === true) as true })}
            label="I consent to identity verification"
            description="We and our verification provider may process these documents to confirm who you are, as described in the privacy policy."
          />
          {errors.consent && <p role="alert" className="text-body-sm text-danger-fg">{errors.consent}</p>}

          <div className="flex items-center gap-2 rounded-lg bg-bg-subtle p-3">
            <Badge tone="warning" size="sm"><Lock aria-hidden />Pending review</Badge>
            <p className="text-body-sm text-fg-muted">
              Checks usually complete within a few hours. You can keep building your listing while
              you wait — it just can&apos;t publish until this clears.
            </p>
          </div>
        </div>
      </Card>
    </>
  );
}

/* --------------------------------------------------------- property type */

function PropertyTypeStep({ draft, patch, errors }: BodyProps) {
  const v = draft.propertyType;
  const country = draft.location?.countryCode ?? draft.aboutYou?.countryCode ?? "NG";
  const needsRegistration = REGISTRATION_REQUIRED.has(country);
  const [showEscapeModal, setShowEscapeModal] = React.useState(false);
  const [selectedTopCat, setSelectedTopCat] = React.useState<"apartment" | "homes" | "hotel" | "alternative">("apartment");

  const TOP_CATEGORIES = [
    {
      id: "apartment" as const,
      label: "Apartment",
      tag: "Quick start",
      description: "Furnished and self-catering accommodation, where guests rent the entire place.",
      icon: Building2,
      subtypes: ["apartment", "serviced_apartment"],
    },
    {
      id: "homes" as const,
      label: "Homes",
      description: "Properties like standalone houses, holiday homes, villas and duplexes.",
      icon: Home,
      subtypes: ["villa", "cabin"],
    },
    {
      id: "hotel" as const,
      label: "Hotel, B&Bs, and more",
      description: "Hotels, bed and breakfasts, guest houses, hostels, boutique stays and aparthotels.",
      icon: Hotel,
      subtypes: ["hotel_room", "boutique_hotel", "resort", "guesthouse"],
    },
    {
      id: "alternative" as const,
      label: "Alternative places",
      description: "Boats, campsites, luxury tents, containers and unique experiential stays.",
      icon: Sparkles,
      subtypes: ["unique_stay", "hostel_bed"],
    },
  ];

  return (
    <>
      <StepHeading
        title="List your property and start welcoming guests"
        lead="To get started, choose the category that most accurately describes what guests are booking."
      />

      {/* Booking.com 4 Primary Categories */}
      <div className="mb-6">
        <label className="mb-3 block text-body font-semibold text-fg">Choose your primary property category</label>
        <div className="grid gap-3 sm:grid-cols-2">
          {TOP_CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const isSelected = selectedTopCat === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setSelectedTopCat(cat.id);
                  const firstType = PROPERTY_TYPES.find((pt) => cat.subtypes.includes(pt.key));
                  if (firstType) {
                    patch("propertyType", { propertyType: firstType.key, category: firstType.category });
                  }
                }}
                className={cn(
                  "relative flex flex-col justify-between rounded-xl border p-4 text-left transition-all",
                  isSelected
                    ? "border-brand bg-brand-subtle ring-2 ring-brand/20 shadow-sm"
                    : "border-border hover:border-border-strong hover:bg-bg-subtle",
                )}
              >
                <div className="flex items-start gap-3">
                  <div className={cn("rounded-lg p-2.5", isSelected ? "bg-brand text-brand-fg" : "bg-bg-muted text-fg")}>
                    <Icon className="size-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-body font-semibold text-fg">{cat.label}</span>
                      {cat.tag && (
                        <Badge tone="success" size="sm">
                          {cat.tag}
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 text-body-sm text-fg-muted">{cat.description}</p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Specific Property Type */}
      <Card className="mb-5">
        <div className="p-5">
          <fieldset>
            <legend className="mb-3 text-body font-semibold text-fg">Specific property classification</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {PROPERTY_TYPES.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => patch("propertyType", { propertyType: t.key, category: t.category })}
                  aria-pressed={v.propertyType === t.key}
                  className={cn(
                    "rounded-lg border p-4 text-left transition-colors",
                    v.propertyType === t.key
                      ? "border-brand bg-brand-subtle ring-2 ring-brand/15 font-medium"
                      : "border-border hover:border-border-strong hover:bg-bg-subtle",
                  )}
                >
                  <span className="block text-body font-semibold text-fg">{t.label}</span>
                  <span className="mt-0.5 block text-body-sm text-fg-muted">{t.description}</span>
                </button>
              ))}
            </div>
          </fieldset>
          {errors.propertyType && (
            <p role="alert" className="mt-2 text-body-sm text-danger-fg">{errors.propertyType}</p>
          )}

          {/* Booking.com Escape Hatch */}
          <div className="mt-4 border-t border-border-subtle pt-4">
            <button
              type="button"
              onClick={() => setShowEscapeModal(!showEscapeModal)}
              className="inline-flex items-center gap-1.5 text-body-sm text-brand underline-offset-2 hover:underline"
            >
              <HelpCircle className="size-4" />
              I don&apos;t see my property type on the list
            </button>
            {showEscapeModal && (
              <div className="mt-3 rounded-lg border border-border bg-bg-subtle p-3.5 text-body-sm text-fg">
                <p className="font-semibold text-fg">That&apos;s ok!</p>
                <p className="mt-1 text-fg-muted">
                  Choose the category most similar to your property. Guests search by high-level category, and you will be able to describe your unique characteristics and setup in detail in the description step.
                </p>
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* What can guests book? (Entire place vs Private room) */}
      <Card className="mb-5">
        <div className="p-5">
          <label className="mb-3 block text-body font-semibold text-fg">What can guests book?</label>
          <RadioGroup
            value={v.category ?? "entire_place"}
            onValueChange={(cat) =>
              patch("propertyType", {
                category: cat as "entire_place" | "private_room" | "shared_room" | "hotel",
              })
            }
          >
            <RadioCard
              value="entire_place"
              label="Entire place"
              description="Guests are able to use the entire property and do not have to share spaces with the host or other guests."
            />
            <RadioCard
              value="private_room"
              label="A private room"
              description="Guests rent a private bedroom within the property. Common areas like the kitchen or living room may be shared."
            />
            <RadioCard
              value="hotel"
              label="Hotel / aparthotel room"
              description="A private guestroom or suite inside a commercial hospitality building or aparthotel complex."
            />
          </RadioGroup>
        </div>
      </Card>

      {/* Booking.com Unit Count Question */}
      <Card className="mb-5">
        <div className="space-y-4 p-5">
          <label className="block text-body font-semibold text-fg">
            How many units or properties are you listing?
          </label>
          <RadioGroup
            value={v.unitCountType ?? "single"}
            onValueChange={(val) => patch("propertyType", { unitCountType: val as "single" | "multiple" })}
          >
            <RadioCard
              value="single"
              label="One property with one or multiple rooms that guests can book"
              description="A single apartment, villa, or boutique house at this address."
            />
            <RadioCard
              value="multiple"
              label="Multiple units at this location"
              description="Multiple apartments or units within the same building that share an address."
            />
          </RadioGroup>

          {v.unitCountType === "multiple" && (
            <div className="mt-3 max-w-xs">
              <Field label="Number of properties / units" htmlFor="numProps">
                <Input
                  type="number"
                  min={2}
                  max={500}
                  value={v.numberOfProperties ?? 2}
                  onChange={(e) =>
                    patch("propertyType", { numberOfProperties: Math.max(2, Number(e.target.value)) })
                  }
                />
              </Field>
            </div>
          )}
        </div>
      </Card>

      {/* Business Registration */}
      <Card>
        <div className="space-y-5 p-5">
          <Checkbox
            checked={!!v.isRegisteredBusiness}
            onCheckedChange={(value) => patch("propertyType", { isRegisteredBusiness: value === true })}
            label="This property is operated as a registered business"
            description="Hotels, guesthouses and property management companies should tick this."
          />

          {(needsRegistration || v.isRegisteredBusiness) && (
            <Field
              label="Short-let registration number"
              htmlFor="registrationNumber"
              required={needsRegistration}
              error={errors.registrationNumber}
              hint={
                needsRegistration
                  ? `Required by law in this market. Listings publish only once this is supplied and checked.`
                  : "Optional, but it speeds up review."
              }
            >
              <Input
                value={v.registrationNumber ?? ""}
                onChange={(e) => patch("propertyType", { registrationNumber: e.target.value })}
              />
            </Field>
          )}
        </div>
      </Card>
    </>
  );
}

/* ---------------------------------------------------------------- location */

function LocationStep({ draft, patch, errors }: BodyProps) {
  const v = draft.location;
  return (
    <>
      <StepHeading
        title="Where is it?"
        lead="Guests see an approximate area until they book. Your exact address is only released 48 hours before check-in."
      />
      <Card>
        <div className="space-y-5 p-5">
          <Field label="Street address" htmlFor="addressLine1" required error={errors.addressLine1}>
            {/*
              * The autocomplete, finally attached to the form.
              *
              * AddressAutocomplete was written, fixed and tested, and this
              * field was still a plain Input — so typing "Wuse" produced
              * nothing, exactly as before, and the component it was supposed
              * to be using was never on the page. A fix that is not wired in
              * is not a fix.
              *
              * Choosing a suggestion fills the state, city, postcode and the
              * map pin together, which is the point: those four were being
              * typed independently and disagreeing with each other.
              */}
            <AddressAutocomplete
              value={v.addressLine1 ?? ""}
              countryCode={v.countryCode ?? "NG"}
              onChange={(addressLine1) => patch("location", { addressLine1 })}
              onResolved={(s) =>
                patch("location", {
                  addressLine1: s.addressLine1,
                  // Only overwrite what the result actually knows. A partial
                  // match must not blank a line the host typed themselves.
                  ...(s.state ? { state: s.state } : {}),
                  ...(s.city ? { city: s.city } : {}),
                  ...(s.postalCode ? { postalCode: s.postalCode } : {}),
                  ...(s.countryCode ? { countryCode: s.countryCode } : {}),
                  lat: s.lat,
                  lng: s.lng,
                })
              }
            />
          </Field>

          <Field label="Apartment, floor or building" htmlFor="addressLine2">
            <Input
              value={v.addressLine2 ?? ""}
              onChange={(e) => patch("location", { addressLine2: e.target.value })}
              autoComplete="address-line2"
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-3">
            {/*
              * State and city follow the country.
              *
              * Both were free-text boxes, so one place arrived under several
              * spellings and search — which matches on city — treated them
              * as different places.
              */}
            <RegionCitySelect
              countryCode={v.countryCode ?? "NG"}
              state={v.state ?? ""}
              city={v.city ?? ""}
              onStateChange={(state) => patch("location", { state })}
              onCityChange={(city) => patch("location", { city })}
            />
            <Field label="Postal code" htmlFor="postalCode">
              <Input
                value={v.postalCode ?? ""}
                onChange={(e) => patch("location", { postalCode: e.target.value })}
                autoComplete="postal-code"
              />
            </Field>
          </div>

          <Field label="Country" htmlFor="locationCountry" required>
            <Select
              value={v.countryCode ?? "NG"}
              onChange={(e) => patch("location", { countryCode: e.target.value })}
            >
              {[["NG", "Nigeria"], ["GH", "Ghana"], ["KE", "Kenya"], ["ZA", "South Africa"], ["TZ", "Tanzania"], ["MA", "Morocco"], ["PT", "Portugal"]].map(
                ([code, name]) => (
                  <option key={code} value={code}>{name}</option>
                ),
              )}
            </Select>
          </Field>

          {/* ------------------------------------------------- pin */}
          <div>
            <p className="mb-2 text-body-sm font-medium text-fg">Put the pin on your door</p>
            <LocationPicker
              lat={v.lat ?? 6.4281}
              lng={v.lng ?? 3.4219}
              addressQuery={[v.addressLine1, v.city, v.state, v.postalCode]
                .filter(Boolean)
                .join(", ")}
              onChange={(place) => {
                /**
                 * A geocode fills blank address fields, and only blank ones.
                 *
                 * Overwriting what the host typed would be worse than leaving
                 * a gap: local addressing here often does not match Google's
                 * idea of it, and the host's version is the one a driver will
                 * be given.
                 */
                patch("location", {
                  lat: place.lat,
                  lng: place.lng,
                  ...(place.address?.city && !v.city ? { city: place.address.city } : {}),
                  ...(place.address?.state && !v.state ? { state: place.address.state } : {}),
                  ...(place.address?.postalCode && !v.postalCode
                    ? { postalCode: place.address.postalCode }
                    : {}),
                  ...(place.address?.line1 && !v.addressLine1
                    ? { addressLine1: place.address.line1 }
                    : {}),
                });
              }}
            />
          </div>

          <Checkbox
            checked={!!v.pinConfirmed}
            onCheckedChange={(value) => patch("location", { pinConfirmed: (value === true) as true })}
            label="The pin is in the right place"
            description="Guests navigate to this point on arrival. A wrong pin is the most common cause of a bad first hour."
          />
          {errors.pinConfirmed && (
            <p role="alert" className="text-body-sm text-danger-fg">{errors.pinConfirmed}</p>
          )}
        </div>
      </Card>
    </>
  );
}

/* ---------------------------------------------------------------- capacity */

function NumberField({
  label,
  hint,
  value,
  onChange,
  min = 0,
  max = 99,
  step = 1,
}: {
  label: string;
  hint?: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  const id = React.useId();
  return (
    <div className="flex items-center justify-between gap-6 py-3.5">
      <div>
        <label htmlFor={id} className="text-body font-medium text-fg">{label}</label>
        {hint && <p className="text-body-sm text-fg-muted">{hint}</p>}
      </div>
      <div className="flex items-center gap-1">
        <Button
          type="button"
          variant="secondary"
          size="icon-sm"
          onClick={() => onChange(Math.max(min, +(value - step).toFixed(1)))}
          disabled={value <= min}
          aria-label={`Decrease ${label.toLowerCase()}`}
        >
          −
        </Button>
        <input
          id={id}
          type="number"
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-14 rounded-md border border-border bg-surface px-2 py-1 text-center text-body text-fg tnum focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
        />
        <Button
          type="button"
          variant="secondary"
          size="icon-sm"
          onClick={() => onChange(Math.min(max, +(value + step).toFixed(1)))}
          disabled={value >= max}
          aria-label={`Increase ${label.toLowerCase()}`}
        >
          +
        </Button>
      </div>
    </div>
  );
}

function CapacityStep({ draft, patch, errors }: BodyProps) {
  const v = draft.capacity;
  const isHotel = draft.propertyType?.category === "hotel";
  const bedDetails: BedroomBedConfig[] =
    v.bedDetails && v.bedDetails.length > 0
      ? v.bedDetails
      : [
          {
            bedroomIndex: 1,
            singleBeds: 0,
            doubleBeds: 1,
            kingBeds: 0,
            superKingBeds: 0,
            ensuite: true,
          },
        ];

  function updateBedDetail(index: number, changes: Partial<BedroomBedConfig>) {
    const next = bedDetails.map((b, i) => (i === index ? { ...b, ...changes } : b));
    patch("capacity", {
      bedDetails: next,
      bedrooms: next.length,
      beds: next.reduce((sum, b) => sum + b.singleBeds + b.doubleBeds + b.kingBeds + b.superKingBeds, 0) || 1,
    });
  }

  function addBedroom() {
    const next: BedroomBedConfig[] = [
      ...bedDetails,
      {
        bedroomIndex: bedDetails.length + 1,
        singleBeds: 0,
        doubleBeds: 1,
        kingBeds: 0,
        superKingBeds: 0,
        ensuite: false,
      },
    ];
    patch("capacity", {
      bedDetails: next,
      bedrooms: next.length,
      beds: next.reduce((sum, b) => sum + b.singleBeds + b.doubleBeds + b.kingBeds + b.superKingBeds, 0) || 1,
    });
  }

  function removeBedroom(index: number) {
    if (bedDetails.length <= 1) return;
    const next = bedDetails
      .filter((_, i) => i !== index)
      .map((b, i) => ({ ...b, bedroomIndex: i + 1 }));
    patch("capacity", {
      bedDetails: next,
      bedrooms: next.length,
      beds: next.reduce((sum, b) => sum + b.singleBeds + b.doubleBeds + b.kingBeds + b.superKingBeds, 0) || 1,
    });
  }

  return (
    <>
      <StepHeading
        title="Rooms and capacity"
        lead={
          isHotel
            ? "Set up your room type, sleeping layout, and capacity. Guests use these exact filters to find rooms."
            : "Tell us about guest capacity, sleeping layout and bathroom spaces."
        }
      />

      {/* Guest Capacity */}
      <Card className="mb-5">
        <div className="space-y-4 p-5">
          <NumberField
            label="How many guests can stay in this accommodation?"
            hint="Maximum capacity including adults and older children"
            value={v.maxAdults ?? 2}
            min={1}
            max={32}
            onChange={(value) => patch("capacity", { maxAdults: value })}
          />

          <Checkbox
            checked={!!v.excludeInfants}
            onCheckedChange={(checked) => patch("capacity", { excludeInfants: checked === true })}
            label="Exclude infants (0–2 years old) from total number of guests"
            description="Infants sleeping in cots or with parents do not count toward maximum occupancy."
          />

          <div className="border-t border-border-subtle pt-3">
            <NumberField
              label="And how many children?"
              hint="Ages 2–15, in addition to adults"
              value={v.maxChildren ?? 0}
              max={16}
              onChange={(value) => patch("capacity", { maxChildren: value })}
            />
          </div>
        </div>
      </Card>

      {/* Booking.com Detailed Sleeping Arrangements */}
      <Card className="mb-5">
        <div className="space-y-6 p-5">
          <div>
            <h2 className="text-h3">Where can people sleep?</h2>
            <p className="mt-1 text-body-sm text-fg-muted">
              Specify the bed types available in each bedroom so guests know exactly what to expect.
            </p>
          </div>

          <div className="space-y-5">
            {bedDetails.map((room, idx) => (
              <div key={room.bedroomIndex} className="rounded-xl border border-border bg-bg-subtle/50 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Bed className="size-4 text-brand" />
                    <h3 className="text-body font-semibold text-fg">Bedroom {room.bedroomIndex}</h3>
                  </div>
                  {bedDetails.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => removeBedroom(idx)}
                      className="text-danger hover:text-danger-fg"
                    >
                      <Trash2 className="size-3.5 mr-1" />
                      Remove room
                    </Button>
                  )}
                </div>

                <div className="divide-y divide-border-subtle bg-surface rounded-lg border border-border px-4 py-1">
                  <NumberField
                    label="Single bed"
                    hint="90 – 130 cm wide"
                    value={room.singleBeds}
                    onChange={(val) => updateBedDetail(idx, { singleBeds: val })}
                  />
                  <NumberField
                    label="Double bed"
                    hint="131 – 150 cm wide"
                    value={room.doubleBeds}
                    onChange={(val) => updateBedDetail(idx, { doubleBeds: val })}
                  />
                  <NumberField
                    label="Large bed (King size)"
                    hint="151 – 180 cm wide"
                    value={room.kingBeds}
                    onChange={(val) => updateBedDetail(idx, { kingBeds: val })}
                  />
                  <NumberField
                    label="Extra-large double bed (Super-king size)"
                    hint="181 – 210 cm wide"
                    value={room.superKingBeds}
                    onChange={(val) => updateBedDetail(idx, { superKingBeds: val })}
                  />
                </div>

                <div className="mt-4 flex items-center justify-between rounded-lg bg-surface border border-border p-3.5">
                  <div>
                    <p className="text-body-sm font-medium text-fg">Is there an ensuite bathroom?</p>
                    <p className="text-caption text-fg-muted">Ensuite bathrooms are attached to or directly inside the bedroom.</p>
                  </div>
                  <Switch
                    checked={room.ensuite}
                    onCheckedChange={(val) => updateBedDetail(idx, { ensuite: val })}
                  />
                </div>
              </div>
            ))}
          </div>

          <Button type="button" variant="secondary" onClick={addBedroom} leadingIcon={<Plus className="size-4" />}>
            Add another bedroom
          </Button>
        </div>
      </Card>

      {/* Cots & Smoking & Bathrooms */}
      <Card className="mb-5">
        <div className="divide-y divide-border-subtle p-5">
          <div className="pb-4">
            <p className="mb-1 text-body font-medium text-fg">Do you offer cots?</p>
            <p className="mb-3 text-body-sm text-fg-muted">
              Cots sleep most infants 0–3 and can be made available to guests on request.
            </p>
            <RadioGroup
              value={v.cotsOffered ? "yes" : "no"}
              onValueChange={(val) => patch("capacity", { cotsOffered: val === "yes" })}
              className="flex gap-4"
            >
              <RadioCard value="yes" label="Yes" className="flex-1" />
              <RadioCard value="no" label="No" className="flex-1" />
            </RadioGroup>
          </div>

          <div className="py-2">
            <NumberField
              label="How many bathrooms are there?"
              hint="Half-steps for a powder room or WC without a shower"
              value={v.bathrooms ?? 1}
              min={0.5}
              max={20}
              step={0.5}
              onChange={(value) => patch("capacity", { bathrooms: value })}
            />
          </div>

          <div className="py-4">
            <p className="mb-1 text-body font-medium text-fg">Is smoking allowed in this accommodation?</p>
            <p className="mb-3 text-body-sm text-fg-muted">
              Specify your indoor smoking policy for this room or unit.
            </p>
            <RadioGroup
              value={v.smokingAllowed ? "yes" : "no"}
              onValueChange={(val) => patch("capacity", { smokingAllowed: val === "yes" })}
              className="flex gap-4"
            >
              <RadioCard value="no" label="No (Non-smoking)" className="flex-1" />
              <RadioCard value="yes" label="Yes (Smoking permitted)" className="flex-1" />
            </RadioGroup>
          </div>

          <div className="py-4">
            <Field label="How big is this accommodation? (optional)" htmlFor="sizeSqm" hint="Floor area in square metres. Guests looking for spacious accommodation check this.">
              <div className="flex items-center gap-2 max-w-xs">
                <Input
                  type="number"
                  value={v.sizeSqm ?? ""}
                  placeholder="e.g. 55"
                  onChange={(e) => patch("capacity", { sizeSqm: Number(e.target.value) || undefined })}
                />
                <span className="text-body-sm font-medium text-fg-muted">sqm</span>
              </div>
            </Field>
            {errors.sizeSqm && <p role="alert" className="mt-1.5 text-body-sm text-danger-fg">{errors.sizeSqm}</p>}
          </div>

          <div className="pt-3">
            <NumberField
              label={isHotel ? "Rooms of this type" : "Identical units at this property"}
              hint={
                isHotel
                  ? "How many physically identical rooms of this type you operate. Each can be booked separately."
                  : "Usually 1. Set higher only if you have multiple identical apartments at this address."
              }
              value={v.roomCount ?? 1}
              min={1}
              max={500}
              onChange={(value) => patch("capacity", { roomCount: value })}
            />
          </div>
        </div>
      </Card>
    </>
  );
}

/* --------------------------------------------------------------- amenities */

function AmenitiesStep({ draft, patch, errors }: BodyProps) {
  const v = draft.amenities;
  const selected = new Set(v?.amenities ?? []);
  const custom = v?.custom ?? [];
  const bathroomSelected = new Set(v?.bathroomItems ?? ["toilet_paper", "shower", "toilet"]);
  const [typed, setTyped] = React.useState("");

  const BATHROOM_ITEMS = [
    { key: "toilet_paper", label: "Toilet paper" },
    { key: "shower", label: "Shower" },
    { key: "toilet", label: "Toilet" },
    { key: "hairdryer", label: "Hairdryer" },
    { key: "bathtub", label: "Bath / Bathtub" },
    { key: "free_toiletries", label: "Free toiletries" },
    { key: "bidet", label: "Bidet" },
    { key: "slippers", label: "Slippers" },
    { key: "bathrobe", label: "Bathrobe" },
    { key: "spa_bath", label: "Spa bath / Jacuzzi" },
  ];

  function toggleBathroomItem(key: string) {
    const next = new Set(bathroomSelected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    patch("amenities", { bathroomItems: [...next] });
  }

  function toggle(key: string) {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    patch("amenities", { amenities: [...next] });
  }

  function toggleGroup(keys: string[], allOn: boolean) {
    const next = new Set(selected);
    for (const key of keys) {
      if (allOn) next.delete(key);
      else next.add(key);
    }
    patch("amenities", { amenities: [...next] });
  }

  function addCustom() {
    const label = typed.trim().replace(/\s+/g, " ");
    if (label.length < 2) return;

    const existing = AMENITIES.find((a) => a.label.toLowerCase() === label.toLowerCase());
    if (existing) {
      toggle(existing.key);
      setTyped("");
      toast.info(`"${existing.label}" is on the list — selected it for you`);
      return;
    }
    if (custom.some((c) => c.toLowerCase() === label.toLowerCase())) {
      setTyped("");
      return;
    }

    patch("amenities", { custom: [...custom, label.slice(0, 60)] });
    setTyped("");
  }

  return (
    <>
      <StepHeading
        title="Services and facilities"
        lead="Guests search by specific services like breakfast and parking, and verify bathroom items before booking."
      />

      {errors.amenities && (
        <Alert tone="danger" className="mb-5" icon={AlertTriangle}>
          {errors.amenities}
        </Alert>
      )}

      {/* Services at your property (Breakfast & Parking) */}
      <Card className="mb-5">
        <div className="space-y-6 p-5">
          <div>
            <div className="flex items-center gap-2">
              <Coffee className="size-5 text-brand" />
              <h2 className="text-h3">Breakfast</h2>
            </div>
            <p className="mt-1 text-body-sm text-fg-muted">Do you serve guests breakfast?</p>
            <RadioGroup
              value={v?.breakfastOffered ?? "no"}
              onValueChange={(val) => patch("amenities", { breakfastOffered: val as "yes" | "no" })}
              className="mt-3 flex gap-4"
            >
              <RadioCard value="yes" label="Yes, breakfast is served" className="flex-1" />
              <RadioCard value="no" label="No" className="flex-1" />
            </RadioGroup>
          </div>

          <div className="border-t border-border-subtle pt-5">
            <div className="flex items-center gap-2">
              <Car className="size-5 text-brand" />
              <h2 className="text-h3">Parking</h2>
            </div>
            <p className="mt-1 text-body-sm text-fg-muted">Is parking available to guests?</p>
            <RadioGroup
              value={v?.parkingAvailable ?? "free"}
              onValueChange={(val) => patch("amenities", { parkingAvailable: val as "free" | "paid" | "no" })}
              className="mt-3 grid gap-3 sm:grid-cols-3"
            >
              <RadioCard value="free" label="Yes, free on-site" />
              <RadioCard value="paid" label="Yes, paid" />
              <RadioCard value="no" label="No parking available" />
            </RadioGroup>
          </div>
        </div>
      </Card>

      {/* Booking.com Bathroom Items Checklist */}
      <Card className="mb-5">
        <div className="p-5">
          <div className="flex items-center gap-2">
            <Bath className="size-5 text-brand" />
            <h2 className="text-h3">Which bathroom items are available?</h2>
          </div>
          <p className="mt-1 text-body-sm text-fg-muted">
            Guests pay close attention to bathroom amenities. Select everything available in your bathrooms.
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            {BATHROOM_ITEMS.map((item) => {
              const isChecked = bathroomSelected.has(item.key);
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => toggleBathroomItem(item.key)}
                  aria-pressed={isChecked}
                  className={cn(
                    "rounded-full border px-3.5 py-2 text-body-sm font-medium transition-colors",
                    isChecked
                      ? "border-brand bg-brand text-brand-fg"
                      : "border-border bg-surface text-fg hover:border-border-strong hover:bg-bg-subtle",
                  )}
                >
                  {isChecked && <Check className="mr-1 inline size-3.5" aria-hidden />}
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex items-center gap-2 rounded-lg bg-bg-subtle p-3 text-caption text-fg-muted">
            <Info className="size-4 shrink-0 text-brand" />
            <span>Still deciding? Don&apos;t worry, you can easily update bathroom items and supplies after registration.</span>
          </div>
        </div>
      </Card>

      {/* General Property Amenities */}
      <p className="mb-4 text-body-sm text-fg-muted tnum">{selected.size} general facilities selected (minimum 5)</p>

      <div className="space-y-5">
        {AMENITY_GROUPS.map((group) => {
          const items = AMENITIES.filter((a) => a.group === group.key);
          if (!items.length) return null;
          const keys = items.map((a) => a.key);
          const allOn = keys.every((k) => selected.has(k));
          return (
            <Card key={group.key}>
              <div className="p-5">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h2 className="text-h3">{group.label}</h2>
                  <button
                    type="button"
                    onClick={() => toggleGroup(keys, allOn)}
                    className="shrink-0 rounded-md px-2 py-1 text-body-sm font-medium text-brand underline-offset-2 hover:underline"
                  >
                    {allOn ? "Clear all" : "Select all"}
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {items.map((a) => (
                    <button
                      key={a.key}
                      type="button"
                      onClick={() => toggle(a.key)}
                      aria-pressed={selected.has(a.key)}
                      className={cn(
                        "rounded-full border px-3.5 py-2 text-body-sm font-medium transition-colors",
                        selected.has(a.key)
                          ? "border-brand bg-brand text-brand-fg"
                          : "border-border bg-surface text-fg hover:border-border-strong hover:bg-bg-subtle",
                      )}
                    >
                      {selected.has(a.key) && <Check className="mr-1 inline size-3.5" aria-hidden />}
                      {a.label}
                    </button>
                  ))}
                </div>
              </div>
            </Card>
          );
        })}

        {/* Custom Amenity Escape Hatch */}
        <Card>
          <div className="p-5">
            <h2 className="text-h3">Does your place offer something not on this list?</h2>
            <p className="mt-1 mb-3 text-body-sm text-fg-muted">
              Add anything missing above — a borehole, a rooftop garden, a prayer room, or electric vehicle charging.
            </p>

            <div className="flex gap-2">
              <Input
                value={typed}
                maxLength={60}
                placeholder="e.g. Borehole water / Solar inverter"
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addCustom();
                  }
                }}
              />
              <Button type="button" variant="secondary" onClick={addCustom} disabled={typed.trim().length < 2}>
                Add
              </Button>
            </div>

            {custom.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {custom.map((label) => (
                  <span
                    key={label}
                    className="inline-flex items-center gap-1.5 rounded-full border border-brand bg-brand px-3.5 py-2 text-body-sm font-medium text-brand-fg"
                  >
                    {label}
                    <button
                      type="button"
                      onClick={() =>
                        patch("amenities", { custom: custom.filter((c) => c !== label) })
                      }
                      aria-label={`Remove ${label}`}
                      className="-mr-1 rounded-full p-0.5 hover:bg-black/15"
                    >
                      <Trash2 className="size-3.5" aria-hidden />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ photos */

function PhotosStep({ draft, patch, errors }: BodyProps) {
  const files = draft.photos?.files ?? [];

  return (
    <>
      <StepHeading
        title="Show guests what they are booking"
        lead="Six minimum, including every bathroom. Daylight, blinds open, nothing on the floor."
      />

      <Alert tone="info" icon={ShieldCheck} className="mb-5">
        We remove location data from every upload. Without that, a photo taken on a phone can
        reveal the exact address of your home.
      </Alert>

      <Card>
        <div className="p-5">
          {/*
            The real uploader.

            What was here was a drop zone whose click handler ran
            `photoCount: count + 3` — three imaginary photos per click — so the
            step validated as complete with no files anywhere, and a listing
            reached review with nothing to show.

            The property does not exist yet, so these upload to the host's own
            drafts folder and are attached once create_listing_from_draft has
            run.
          */}
          <DraftPhotoUploader
            value={files}
            onChange={(photos) => patch("photos", { files: photos })}
          />

          {errors.files && (
            <p role="alert" className="mt-3 text-body-sm text-danger-fg">{errors.files}</p>
          )}
        </div>
      </Card>
    </>
  );
}

/* ------------------------------------------------------------- description */

function DescriptionStep({ draft, patch, errors }: BodyProps) {
  const v = draft.description;
  return (
    <>
      <StepHeading
        title="Title and description"
        lead="Say what the place actually is. Specific beats enthusiastic every time."
      />
      <Card>
        <div className="space-y-5 p-5">
          <Field
            label="Listing title"
            htmlFor="title"
            required
            error={errors.title}
            hint="Up to 90 characters. Lead with what's distinctive, not with adjectives."
          >
            <Input
              value={v.title ?? ""}
              onChange={(e) => patch("description", { title: e.target.value })}
              maxLength={90}
              placeholder="Lagoon-view penthouse on Victoria Island"
            />
          </Field>

          <Field
            label="One-line summary"
            htmlFor="summary"
            required
            error={errors.summary}
            hint="Shown under the title in search results."
          >
            <Textarea
              value={v.summary ?? ""}
              onChange={(e) => patch("description", { summary: e.target.value })}
              maxLength={220}
              rows={2}
            />
          </Field>

          <Field
            label="Full description"
            htmlFor="description"
            required
            error={errors.description}
            hint="At least 200 characters. Cover the layout, what's included, and anything a guest would be annoyed to discover on arrival."
          >
            <Textarea
              value={v.description ?? ""}
              onChange={(e) => patch("description", { description: e.target.value })}
              rows={8}
            />
          </Field>

          <Field label="The neighbourhood" htmlFor="neighbourhood" hint="What's within walking distance.">
            <Textarea
              value={v.neighbourhood ?? ""}
              onChange={(e) => patch("description", { neighbourhood: e.target.value })}
              rows={3}
            />
          </Field>

          <Field label="Getting around" htmlFor="gettingAround" hint="Airport times, parking, whether a car is needed.">
            <Textarea
              value={v.gettingAround ?? ""}
              onChange={(e) => patch("description", { gettingAround: e.target.value })}
              rows={3}
            />
          </Field>
        </div>
      </Card>
    </>
  );
}

/* ---------------------------------------------------------------- pricing */

function PricingStep({ draft, patch, errors }: BodyProps) {
  const v = draft.pricing;
  const currency = (v.currency ?? "NGN") as "NGN";
  const base = v.baseNightly ?? 0;

  // Live preview of the commission split
  const commissionPct = 12;
  const commission = Math.round((base * commissionPct) / 100);
  const hostReceives = Math.max(0, base - commission);
  const discounted20 = Math.round(base * 0.8);

  const soloPrice = Math.round(base * 0.9);

  return (
    <>
      <StepHeading
        title="Price per night and rate plans"
        lead="Set competitive rates, commission structure, and promotional discounts to attract more bookings."
      />

      {/* Booking.com Competitive Price Benchmark */}
      <Card className="mb-5 bg-gradient-to-br from-brand-subtle/30 to-surface border-brand/20">
        <div className="p-5">
          <div className="flex items-start gap-3">
            <Sparkles className="size-5 shrink-0 text-brand mt-0.5" />
            <div className="flex-1">
              <h2 className="text-body font-semibold text-fg">
                Make your price competitive to increase your chances of getting more bookings
              </h2>
              <p className="mt-1 text-body-sm text-fg-muted">
                Based on similar properties in your location, here is the suggested nightly price range:
              </p>

              <div className="mt-4 flex items-center justify-between rounded-lg border border-border bg-surface p-3 text-body-sm">
                <div>
                  <span className="text-caption text-fg-muted">Suggested range</span>
                  <p className="font-semibold text-fg tnum">
                    {formatMoney(35000, currency)} – {formatMoney(110000, currency)}
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-caption text-brand font-medium">Recommended median</span>
                  <p className="font-bold text-brand tnum">{formatMoney(65000, currency)}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Base Nightly Rate Input */}
      <Card className="mb-5">
        <div className="space-y-5 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Currency" htmlFor="currency" required>
              <Select
                value={currency}
                onChange={(e) => patch("pricing", { currency: e.target.value })}
              >
                {[
                  ["NGN", "Nigerian Naira (₦)"],
                  ["GHS", "Ghanaian Cedi (₵)"],
                  ["KES", "Kenyan Shilling"],
                  ["ZAR", "South African Rand"],
                  ["USD", "US Dollar ($)"],
                  ["EUR", "Euro (€)"],
                ].map(([code, name]) => (
                  <option key={code} value={code}>{name}</option>
                ))}
              </Select>
            </Field>

            <Field
              label="Price guests pay per night"
              htmlFor="baseNightly"
              required
              error={errors.baseNightly}
              hint="Including taxes, commission and standard charges."
            >
              <Input
                type="number"
                inputMode="numeric"
                value={v.baseNightly ?? ""}
                onChange={(e) => patch("pricing", { baseNightly: Number(e.target.value) })}
                placeholder="65000"
              />
            </Field>
          </div>

          {/* Booking.com Commission Breakdown */}
          {base > 0 && (
            <div className="rounded-xl border border-border bg-bg-subtle/50 p-5">
              <div className="flex items-center justify-between border-b border-border-subtle pb-3">
                <span className="text-body font-medium text-fg">Price guests pay</span>
                <span className="text-h3 font-bold text-fg tnum">{formatMoney(base, currency)}</span>
              </div>

              <div className="py-3.5 space-y-2">
                <div className="flex items-center justify-between text-body-sm">
                  <span className="font-medium text-fg-muted">{commissionPct}% Platform fee</span>
                  <span className="text-fg-muted tnum">−{formatMoney(commission, currency)}</span>
                </div>
                <ul className="space-y-1.5 pl-1 text-body-sm text-fg-muted">
                  <li className="flex items-center gap-2">
                    <Check className="size-4 text-success-fg shrink-0" />
                    <span>24/7 dedicated guest and host support in your language</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="size-4 text-success-fg shrink-0" />
                    <span>Save time with automatically confirmed instant bookings</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="size-4 text-success-fg shrink-0" />
                    <span>We promote your place on Google and top search channels</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="size-4 text-success-fg shrink-0" />
                    <span>Automatic payout to your bank within 24 hours of guest check-in</span>
                  </li>
                </ul>
              </div>

              <div className="flex items-center justify-between border-t border-border-subtle pt-3">
                <span className="text-body font-bold text-fg">Your earnings (including taxes)</span>
                <span className="text-h2 font-bold text-success-fg tnum">
                  {formatMoney(hostReceives, currency)}
                </span>
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* Booking.com 20% First Bookings Promotion */}
      {base > 0 && (
        <Card className="mb-5 border-success/30 bg-success-bg/20">
          <div className="p-5">
            <div className="flex items-start gap-3">
              <Checkbox
                checked={v.firstBookingsDiscount20 !== false}
                onCheckedChange={(checked) =>
                  patch("pricing", { firstBookingsDiscount20: checked === true })
                }
              />
              <div className="flex-1">
                <label className="text-body font-semibold text-fg cursor-pointer">
                  Get guests&apos; attention with a 20% discount
                </label>
                <p className="mt-1 text-body-sm text-fg-muted">
                  Give 20% off on your first 3 bookings or 90 days, whichever comes first. Listings with this promotion convert 3.5× faster into their first verified review.
                </p>
                {v.firstBookingsDiscount20 !== false && (
                  <p className="mt-2 text-body-sm font-semibold text-success-fg tnum">
                    Promo price: {formatMoney(discounted20, currency)} per night
                  </p>
                )}
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* Booking.com Rate Plans */}
      {base > 0 && (
        <Card className="mb-5">
          <div className="space-y-6 p-5">
            <div>
              <h2 className="text-h3">Rate plans</h2>
              <p className="mt-1 text-body-sm text-fg-muted">
                Setting up multiple rate plans attracts wider groups of guests and secures more bookings.
              </p>
            </div>

            {/* Standard Rate Plan */}
            <div className="rounded-xl border border-border p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-body font-semibold text-fg">Standard rate plan</h3>
                <Badge tone="brand" size="sm">Active</Badge>
              </div>
              <ul className="space-y-1.5 text-body-sm text-fg-muted">
                <li className="flex items-center gap-2">
                  <Check className="size-4 text-success-fg shrink-0" />
                  <span>Guests can cancel under your property&apos;s cancellation policy</span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="size-4 text-success-fg shrink-0" />
                  <span>Standard nightly rate: <strong className="text-fg tnum">{formatMoney(base, currency)}</strong></span>
                </li>
              </ul>

              {/* Price per group size (Occupancy pricing) */}
              <div className="border-t border-border-subtle pt-3">
                <p className="text-body-sm font-medium text-fg">Price per group size</p>
                <p className="text-caption text-fg-muted mb-2">
                  You&apos;re 12% more likely to get bookings if you set lower prices for smaller groups of guests.
                </p>
                <div className="space-y-1.5 rounded-lg bg-bg-subtle p-3 text-body-sm">
                  <div className="flex justify-between">
                    <span className="text-fg-muted">2 guests</span>
                    <span className="font-medium text-fg tnum">{formatMoney(base, currency)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-fg-muted">1 guest (solo traveller discount 10%)</span>
                    <span className="font-semibold text-brand tnum">{formatMoney(soloPrice, currency)}</span>
                  </div>
                </div>
              </div>

              {/* Child prices for families */}
              <div className="border-t border-border-subtle pt-3">
                <Checkbox
                  checked={v.childrenStayFree !== false}
                  onCheckedChange={(c) => patch("pricing", { childrenStayFree: c === true })}
                  label="Children stay for free"
                  description="Setting family-friendly rates highlights your property with a special family badge."
                />
              </div>
            </div>

            {/* Non-refundable Rate Plan */}
            <div className="rounded-xl border border-border p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-body font-semibold text-fg">Non-refundable rate plan</h3>
                  <p className="text-caption text-fg-muted">Guarantees your payout even if the guest cancels.</p>
                </div>
                <Switch
                  checked={v.nonRefundableEnabled !== false}
                  onCheckedChange={(val) => patch("pricing", { nonRefundableEnabled: val })}
                />
              </div>
              {v.nonRefundableEnabled !== false && (
                <ul className="space-y-1.5 text-body-sm text-fg-muted bg-bg-subtle rounded-lg p-3">
                  <li className="flex items-center gap-2">
                    <Check className="size-4 text-success-fg shrink-0" />
                    <span>Guests pay 10% less than the standard rate: <strong className="text-fg tnum">{formatMoney(Math.round(base * 0.9), currency)}</strong></span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="size-4 text-success-fg shrink-0" />
                    <span>Guests cannot cancel their bookings for free at any time</span>
                  </li>
                </ul>
              )}
            </div>

            {/* Weekly Rate Plan */}
            <div className="rounded-xl border border-border p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-body font-semibold text-fg">Weekly rate plan</h3>
                  <p className="text-caption text-fg-muted">Boosts occupancy for longer stays of 7+ nights.</p>
                </div>
                <Switch
                  checked={v.weeklyRatePlanEnabled !== false}
                  onCheckedChange={(val) => patch("pricing", { weeklyRatePlanEnabled: val })}
                />
              </div>
              {v.weeklyRatePlanEnabled !== false && (
                <ul className="space-y-1.5 text-body-sm text-fg-muted bg-bg-subtle rounded-lg p-3">
                  <li className="flex items-center gap-2">
                    <Check className="size-4 text-success-fg shrink-0" />
                    <span>Guests pay 15% less when staying 7 nights or longer: <strong className="text-fg tnum">{formatMoney(Math.round(base * 0.85), currency)}</strong>/night</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="size-4 text-success-fg shrink-0" />
                    <span>Standard cancellation policy still applies</span>
                  </li>
                </ul>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* Weekend, Cleaning & Extra Guests */}
      <Card>
        <div className="space-y-5 p-5">
          <h2 className="text-body font-semibold text-fg">Additional pricing settings</h2>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Weekend nightly rate"
              htmlFor="weekendNightly"
              error={errors.weekendNightly}
              hint="Friday and Saturday nights. Leave blank to use standard rate."
            >
              <Input
                type="number"
                inputMode="numeric"
                value={v.weekendNightly ?? ""}
                onChange={(e) => patch("pricing", { weekendNightly: Number(e.target.value) || undefined })}
              />
            </Field>
            <Field label="Cleaning fee" htmlFor="cleaningFee" hint="Charged once per stay, not per night.">
              <Input
                type="number"
                inputMode="numeric"
                value={v.cleaningFee ?? 0}
                onChange={(e) => patch("pricing", { cleaningFee: Number(e.target.value) })}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Extra guest surcharge" htmlFor="extraGuestFee" hint="Per additional guest, per night.">
              <Input
                type="number"
                inputMode="numeric"
                value={v.extraGuestFee ?? ""}
                onChange={(e) => patch("pricing", { extraGuestFee: Number(e.target.value) || undefined })}
              />
            </Field>
            <Field label="Charged after how many guests?" htmlFor="extraGuestAfter">
              <Input
                type="number"
                inputMode="numeric"
                value={v.extraGuestAfter ?? ""}
                onChange={(e) => patch("pricing", { extraGuestAfter: Number(e.target.value) || undefined })}
              />
            </Field>
          </div>
        </div>
      </Card>
    </>
  );
}

/* ----------------------------------------------------------- availability */

function AvailabilityStep({ draft, patch, errors }: BodyProps) {
  const v = draft.availability;
  return (
    <>
      <StepHeading
        title="Rules and availability"
        lead="Manage house rules, check-in schedules, and cancellation policies before you go live."
      />

      {/* Booking.com Pre-Listing Transparency Information */}
      <Card className="mb-5 bg-bg-subtle border-border">
        <div className="p-5">
          <h2 className="text-body font-semibold text-fg mb-3">
            Important information before you open for bookings
          </h2>
          <div className="space-y-3.5 text-body-sm">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="size-5 shrink-0 text-brand mt-0.5" />
              <div>
                <p className="font-medium text-fg">Are bookings confirmed straight away?</p>
                <p className="text-fg-muted">
                  Yes, when instant booking is enabled, reservations are confirmed as soon as a guest books.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Users className="size-5 shrink-0 text-brand mt-0.5" />
              <div>
                <p className="font-medium text-fg">Can I choose which booking requests I accept or decline?</p>
                <p className="text-fg-muted">
                  If instant booking is on, any dates open on your calendar are bookable. If you prefer to review guests first, select Request to Book below.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Calendar className="size-5 shrink-0 text-brand mt-0.5" />
              <div>
                <p className="font-medium text-fg">Can I decide when I get bookings?</p>
                <p className="text-fg-muted">
                  Yes. You have total calendar control. You can block any dates or sync with other external calendars at any time.
                </p>
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* House Rules */}
      <Card className="mb-5">
        <div className="space-y-5 p-5">
          <h2 className="text-h3">House rules</h2>

          <div className="divide-y divide-border-subtle rounded-xl border border-border bg-surface px-4">
            <div className="flex items-center justify-between py-3.5">
              <div>
                <p className="text-body font-medium text-fg">Smoking allowed indoors</p>
                <p className="text-caption text-fg-muted">Permit smoking inside the property</p>
              </div>
              <Switch
                checked={!!v.smokingAllowed}
                onCheckedChange={(val) => patch("availability", { smokingAllowed: val })}
              />
            </div>

            <div className="flex items-center justify-between py-3.5">
              <div>
                <p className="text-body font-medium text-fg">Children allowed</p>
                <p className="text-caption text-fg-muted">Suitable for children under 12</p>
              </div>
              <Switch
                checked={v.childrenAllowed !== false}
                onCheckedChange={(val) => patch("availability", { childrenAllowed: val })}
              />
            </div>

            <div className="flex items-center justify-between py-3.5">
              <div>
                <p className="text-body font-medium text-fg">Parties or events allowed</p>
                <p className="text-caption text-fg-muted">Allow gatherings, parties or private functions</p>
              </div>
              <Switch
                checked={!!v.partiesAllowed}
                onCheckedChange={(val) => patch("availability", { partiesAllowed: val })}
              />
            </div>
          </div>

          <div>
            <p className="text-body font-medium text-fg mb-2">Do you allow pets?</p>
            <RadioGroup
              value={v.petsAllowed ?? "no"}
              onValueChange={(val) => patch("availability", { petsAllowed: val as "yes" | "upon_request" | "no" })}
              className="grid gap-3 sm:grid-cols-3"
            >
              <RadioCard value="yes" label="Yes" />
              <RadioCard value="upon_request" label="Upon request" />
              <RadioCard value="no" label="No pets allowed" />
            </RadioGroup>
          </div>

          <div className="border-t border-border-subtle pt-4">
            <p className="text-body font-medium text-fg mb-3">Check-in and check-out windows</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid grid-cols-2 gap-2">
                <Field label="Check-in from" htmlFor="checkInFrom">
                  <Input
                    type="time"
                    value={v.checkInFrom ?? "15:00"}
                    onChange={(e) => patch("availability", { checkInFrom: e.target.value })}
                  />
                </Field>
                <Field label="Until" htmlFor="checkInUntil">
                  <Input
                    type="time"
                    value={v.checkInUntil ?? "21:00"}
                    onChange={(e) => patch("availability", { checkInUntil: e.target.value })}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Check-out from" htmlFor="checkOutFrom">
                  <Input
                    type="time"
                    value={v.checkOutFrom ?? "08:00"}
                    onChange={(e) => patch("availability", { checkOutFrom: e.target.value })}
                  />
                </Field>
                <Field label="Until" htmlFor="checkOutBy">
                  <Input
                    type="time"
                    value={v.checkOutBy ?? "11:00"}
                    onChange={(e) => patch("availability", { checkOutBy: e.target.value })}
                  />
                </Field>
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Booking Mode */}
      <Card className="mb-5">
        <div className="p-5">
          <fieldset>
            <legend className="mb-3 text-body font-semibold text-fg">How should bookings work?</legend>
            <RadioGroup
              value={v.bookingMode ?? "instant"}
              onValueChange={(value) => patch("availability", { bookingMode: value as "instant" | "request" })}
            >
              <RadioCard
                value="instant"
                label="Instant booking"
                description="Guests book immediately without waiting for host confirmation. Gets ranked higher in search."
              />
              <RadioCard
                value="request"
                label="Request to book"
                description="You manually approve or decline each booking request within 24 hours."
              />
            </RadioGroup>
          </fieldset>
        </div>
      </Card>

      {/* Stay Constraints */}
      <Card className="mb-5">
        <div className="divide-y divide-border-subtle p-5">
          <NumberField
            label="Minimum nights"
            value={v.minNights ?? 1}
            min={1}
            max={90}
            onChange={(value) => patch("availability", { minNights: value })}
          />
          <NumberField
            label="Maximum nights"
            value={v.maxNights ?? 90}
            min={1}
            max={365}
            onChange={(value) => patch("availability", { maxNights: value })}
          />
          <NumberField
            label="Advance notice (hours)"
            hint="How much notice you need before a guest arrives"
            value={v.advanceNoticeHours ?? 24}
            max={168}
            onChange={(value) => patch("availability", { advanceNoticeHours: value })}
          />
          <NumberField
            label="Booking window (days)"
            hint="How far into the future guests can make reservations"
            value={v.bookingWindowDays ?? 365}
            min={30}
            max={730}
            onChange={(value) => patch("availability", { bookingWindowDays: value })}
          />
        </div>
      </Card>

      {/* Cancellation Policy */}
      <Card>
        <div className="p-5">
          <fieldset>
            <legend className="mb-1 text-body font-semibold text-fg">Cancellation policy</legend>
            <p className="mb-3 text-body-sm text-fg-muted">
              Choose your policy. Flexible policies convert higher; moderate is recommended for most hosts.
            </p>
            <RadioGroup
              value={v.cancellationTier ?? "moderate"}
              onValueChange={(value) =>
                patch("availability", { cancellationTier: value as "flexible" | "moderate" | "firm" | "strict" })
              }
            >
              {(["flexible", "moderate", "firm", "strict"] as const).map((tier) => (
                <RadioCard
                  key={tier}
                  value={tier}
                  label={CANCELLATION_POLICIES[tier].label}
                  description={CANCELLATION_POLICIES[tier].summary}
                />
              ))}
            </RadioGroup>
          </fieldset>
          {errors.cancellationTier && (
            <p role="alert" className="mt-2 text-body-sm text-danger-fg">{errors.cancellationTier}</p>
          )}
        </div>
      </Card>
    </>
  );
}

/* ---------------------------------------------------------------- payout */

function PayoutStep({ draft, patch, errors }: BodyProps) {
  const v = draft.payout;
  return (
    <>
      <StepHeading
        title="Payment methods and payout details"
        lead="Select how guests pay and provide your bank account for fast 24-hour payouts."
      />

      {/* Booking.com How guests pay */}
      <Card className="mb-5">
        <div className="p-5">
          <label className="block text-body font-semibold text-fg mb-3">
            How can your guests pay for their stay?
          </label>
          <RadioGroup
            value={v.paymentCollection ?? "online"}
            onValueChange={(val) => patch("payout", { paymentCollection: val as "online" | "at_property" })}
          >
            <RadioCard
              value="online"
              label="Online, when they make a reservation"
              description="We securely facilitate payments via cards, Apple Pay and bank transfer. We protect you against fraud, invalid cards and chargebacks."
            />
            <RadioCard
              value="at_property"
              label="By credit card or cash, at my property"
              description="Guests pay you directly on check-in. You handle card processing or cash collection on-site."
            />
          </RadioGroup>
        </div>
      </Card>

      <Alert tone="info" icon={Lock} className="mb-5">
        Payouts are released directly to your verified bank within 24 hours of guest check-in. Bank details are securely encrypted and stored by our payment provider.
      </Alert>

      <Card>
        <div className="space-y-5 p-5">
          <RadioGroup
            value={v.method ?? "bank_transfer"}
            onValueChange={(value) => patch("payout", { method: value as "bank_transfer" | "mobile_money" })}
          >
            <RadioCard
              value="bank_transfer"
              label="Direct Bank Transfer"
              description="Direct transfer to any Nigerian bank. Arrives within 24 hours of release."
            />
            <RadioCard
              value="mobile_money"
              label="Mobile Money"
              description="For cross-border hosts in Ghana and Kenya."
            />
          </RadioGroup>

          <Field label="Account holder name" htmlFor="accountName" required error={errors.accountName}>
            <Input
              value={v.accountName ?? ""}
              onChange={(e) => patch("payout", { accountName: e.target.value })}
              placeholder="As it appears on your bank account"
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Bank" htmlFor="bankCode" required error={errors.bankCode}>
              <Select
                value={v.bankCode ?? ""}
                onChange={(e) => patch("payout", { bankCode: e.target.value })}
              >
                <option value="">Choose your bank…</option>
                {NIGERIAN_BANKS.map((b) => (
                  <option key={b.code} value={b.code}>{b.name}</option>
                ))}
              </Select>
            </Field>
            <Field
              label="Account number"
              htmlFor="accountNumber"
              required
              error={errors.accountNumber}
              hint="10-digit NUBAN. We confirm account name matches your verified identity."
            >
              <Input
                inputMode="numeric"
                maxLength={10}
                value={v.accountNumber ?? ""}
                onChange={(e) => patch("payout", { accountNumber: e.target.value.replace(/\D/g, "") })}
              />
            </Field>
          </div>

          <Checkbox
            checked={!!v.confirmOwnership}
            onCheckedChange={(value) => patch("payout", { confirmOwnership: (value === true) as true })}
            label="This account belongs to me or my registered business entity"
            description="Third-party accounts are strictly not permitted to ensure security and prevent fraud."
          />
          {errors.confirmOwnership && (
            <p role="alert" className="text-body-sm text-danger-fg">{errors.confirmOwnership}</p>
          )}
        </div>
      </Card>
    </>
  );
}

/* ---------------------------------------------------------------- review */

function ReviewStep({ draft, done }: { draft: Draft; done: Record<StepKey, boolean> }) {
  const { session } = useSession();
  const userId = session?.userId ?? null;
  const router = useRouter();
  const [submitting, setSubmitting] = React.useState(false);

  const gated = STEPS.filter((s) => s.key !== "review");
  const incomplete = gated.filter((s) => !done[s.key]);
  const canSubmit = incomplete.length === 0;
  const idPending = !done.verification;

  const currency = (draft.pricing?.currency ?? "NGN") as "NGN";
  const baseRate = draft.pricing?.baseNightly ?? 0;
  const commission = Math.round(baseRate * 0.12);
  const hostPayout = baseRate - commission;

  async function submit() {
    setSubmitting(true);

    const result = await submitListingAction(draft);

    setSubmitting(false);

    if (!result.ok) {
      if (result.applied) {
        toast.success("Application sent", { description: result.error, duration: 10_000 });
        router.push("/host/apply");
        return;
      }

      toast.error("We could not submit your listing", { description: result.error });
      return;
    }

    if (result.warning) {
      toast.warning("Listing submitted, with one thing to check", {
        description: result.warning,
      });
    } else {
      toast.success("Listing submitted for review", {
        description: "Our team reviews new listings within 48 hours. We'll email you either way.",
      });
    }

    try {
      if (userId) localStorage.removeItem(draftKey(userId));
    } catch {
      /* nothing to clear */
    }

    router.push("/host/listings");
    router.refresh();
  }

  const bathroomLabels: Record<string, string> = {
    toilet_paper: "Toilet paper",
    shower: "Shower",
    toilet: "Toilet",
    hairdryer: "Hairdryer",
    bathtub: "Bath / Bathtub",
    free_toiletries: "Free toiletries",
    bidet: "Bidet",
    slippers: "Slippers",
    bathrobe: "Bathrobe",
    spa_bath: "Spa bath / Jacuzzi",
  };

  return (
    <>
      <StepHeading
        title="Review and submit"
        lead="Review your complete property configuration across all 4 milestones before submitting for review."
      />

      {!canSubmit ? (
        <Alert
          tone="warning"
          title={`${incomplete.length} step${incomplete.length === 1 ? "" : "s"} still to finish`}
          icon={AlertTriangle}
          className="mb-6"
        >
          <p>You can submit once these steps are completed:</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {incomplete.map((s) => (
              <Link
                key={s.key}
                href={`/host/onboarding/${s.key}`}
                className="inline-flex items-center gap-1 rounded bg-surface px-2.5 py-1 text-caption font-semibold text-fg shadow-sm hover:underline"
              >
                {s.label} &rarr;
              </Link>
            ))}
          </div>
        </Alert>
      ) : (
        <Alert
          tone="success"
          title="All milestones complete &amp; verified"
          icon={CheckCircle2}
          className="mb-6"
        >
          Your listing is fully configured and ready for partner review. Check the details below and submit when ready.
        </Alert>
      )}

      {/* Milestone 1: Property details & Location */}
      <Card className="mb-5">
        <div className="p-5">
          <div className="flex items-center justify-between border-b border-border-subtle pb-3">
            <div className="flex items-center gap-2">
              <Building2 className="size-5 text-brand" />
              <h2 className="text-h3">Step 1: Property details &amp; Location</h2>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/host/onboarding/property-type">
                <Pencil className="mr-1 size-3.5" /> Edit
              </Link>
            </Button>
          </div>

          <dl className="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-2">
            <div>
              <dt className="text-body-sm text-fg-muted">Property title</dt>
              <dd className="font-medium text-fg">{draft.description?.title || "Not set"}</dd>
            </div>
            <div>
              <dt className="text-body-sm text-fg-muted">Category &amp; type</dt>
              <dd className="font-medium text-fg">
                {draft.propertyType?.category ? `${draft.propertyType.category} • ${draft.propertyType.propertyType}` : "Not set"}
              </dd>
            </div>
            <div>
              <dt className="text-body-sm text-fg-muted">Booking scope</dt>
              <dd className="font-medium text-fg">
                {draft.propertyType?.category === "entire_place"
                  ? "Entire place (Private for guests)"
                  : draft.propertyType?.category === "private_room"
                    ? "Private room"
                    : draft.propertyType?.category === "shared_room"
                      ? "Shared room"
                      : "Hotel / Multi-unit"}
              </dd>
            </div>
            <div>
              <dt className="text-body-sm text-fg-muted">Number of units</dt>
              <dd className="font-medium text-fg">
                {draft.propertyType?.unitCountType === "multiple"
                  ? `Multiple identical units (${draft.propertyType.numberOfProperties ?? 1} total)`
                  : "Single unit"}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-body-sm text-fg-muted">Address &amp; location</dt>
              <dd className="font-medium text-fg">
                {[
                  draft.location?.addressLine1,
                  draft.location?.addressLine2,
                  draft.location?.city,
                  draft.location?.state,
                  draft.location?.postalCode,
                  draft.location?.countryCode,
                ].filter(Boolean).join(", ") || "Location not set"}
              </dd>
            </div>
          </dl>
        </div>
      </Card>

      {/* Milestone 2: Units, Capacity & Services */}
      <Card className="mb-5">
        <div className="p-5">
          <div className="flex items-center justify-between border-b border-border-subtle pb-3">
            <div className="flex items-center gap-2">
              <Bed className="size-5 text-brand" />
              <h2 className="text-h3">Step 2: Units, Capacity &amp; Facilities</h2>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/host/onboarding/capacity">
                <Pencil className="mr-1 size-3.5" /> Edit
              </Link>
            </Button>
          </div>

          <dl className="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-2">
            <div>
              <dt className="text-body-sm text-fg-muted">Guest capacity</dt>
              <dd className="font-medium text-fg">
                Max {draft.capacity?.maxAdults ?? 1} adults, {draft.capacity?.maxChildren ?? 0} children
              </dd>
            </div>
            <div>
              <dt className="text-body-sm text-fg-muted">Infants &amp; cots</dt>
              <dd className="font-medium text-fg">
                {draft.capacity?.excludeInfants ? "Infants stay free (not in guest count)" : "Infants count as guests"}
                {" • "}
                {draft.capacity?.cotsOffered ? "Cots available" : "No cots"}
              </dd>
            </div>
            <div>
              <dt className="text-body-sm text-fg-muted">Bedrooms &amp; bathrooms</dt>
              <dd className="font-medium text-fg">
                {draft.capacity?.bedrooms ?? 1} bedroom(s) • {draft.capacity?.bathrooms ?? 1} bathroom(s)
              </dd>
            </div>
            <div>
              <dt className="text-body-sm text-fg-muted">Size &amp; room count</dt>
              <dd className="font-medium text-fg">
                {draft.capacity?.sizeSqm ? `${draft.capacity.sizeSqm} m²` : "Size not set"}
                {" • "}
                {draft.capacity?.roomCount ?? 1} identical unit(s)
              </dd>
            </div>

            {/* Bedroom configuration list */}
            {draft.capacity?.bedDetails && draft.capacity.bedDetails.length > 0 && (
              <div className="sm:col-span-2 border-t border-border-subtle pt-3">
                <dt className="text-body-sm text-fg-muted mb-2">Bedroom bed configurations</dt>
                <dd className="space-y-1.5">
                  {draft.capacity.bedDetails.map((b, idx) => {
                    const bedParts: string[] = [];
                    if (b.kingBeds) bedParts.push(`${b.kingBeds} King bed${b.kingBeds > 1 ? "s" : ""}`);
                    if (b.superKingBeds) bedParts.push(`${b.superKingBeds} Super King bed${b.superKingBeds > 1 ? "s" : ""}`);
                    if (b.doubleBeds) bedParts.push(`${b.doubleBeds} Double bed${b.doubleBeds > 1 ? "s" : ""}`);
                    if (b.singleBeds) bedParts.push(`${b.singleBeds} Single bed${b.singleBeds > 1 ? "s" : ""}`);
                    return (
                      <div key={idx} className="flex items-center gap-2 text-body-sm">
                        <span className="font-medium text-fg">Bedroom {idx + 1}:</span>
                        <span>{bedParts.join(", ") || "No beds configured"}</span>
                        {b.ensuite && (
                          <Badge tone="info" className="text-[10px]">
                            Ensuite bathroom
                          </Badge>
                        )}
                      </div>
                    );
                  })}
                </dd>
              </div>
            )}

            {/* Services: Breakfast & Parking */}
            <div className="sm:col-span-2 border-t border-border-subtle pt-3">
              <dt className="text-body-sm text-fg-muted mb-1">Services</dt>
              <dd className="flex flex-wrap gap-4 text-body-sm font-medium text-fg">
                <span className="flex items-center gap-1.5">
                  <Coffee className="size-4 text-brand" />
                  Breakfast: {draft.amenities?.breakfastOffered === "yes" ? "Yes, served" : "No"}
                </span>
                <span className="flex items-center gap-1.5">
                  <Car className="size-4 text-brand" />
                  Parking:{" "}
                  {draft.amenities?.parkingAvailable === "free"
                    ? "Free on-site"
                    : draft.amenities?.parkingAvailable === "paid"
                      ? "Paid on-site"
                      : "No parking"}
                </span>
              </dd>
            </div>

            {/* Bathroom items */}
            {draft.amenities?.bathroomItems && draft.amenities.bathroomItems.length > 0 && (
              <div className="sm:col-span-2 border-t border-border-subtle pt-3">
                <dt className="text-body-sm text-fg-muted mb-2">Bathroom items</dt>
                <dd className="flex flex-wrap gap-1.5">
                  {draft.amenities.bathroomItems.map((item) => (
                    <Badge key={item} tone="outline" className="text-caption">
                      {bathroomLabels[item] ?? item}
                    </Badge>
                  ))}
                </dd>
              </div>
            )}

            {/* Amenities & Custom */}
            {((draft.amenities?.amenities && draft.amenities.amenities.length > 0) ||
              (draft.amenities?.custom && draft.amenities.custom.length > 0)) && (
              <div className="sm:col-span-2 border-t border-border-subtle pt-3">
                <dt className="text-body-sm text-fg-muted mb-2">General facilities</dt>
                <dd className="flex flex-wrap gap-1.5">
                  {draft.amenities?.amenities?.map((key) => {
                    const match = AMENITIES.find((a) => a.key === key);
                    return (
                      <Badge key={key} tone="outline" className="text-caption">
                        {match?.label ?? key}
                      </Badge>
                    );
                  })}
                  {draft.amenities?.custom?.map((label) => (
                    <Badge key={label} tone="info" className="text-caption">
                      {label}
                    </Badge>
                  ))}
                </dd>
              </div>
            )}
          </dl>
        </div>
      </Card>

      {/* Milestone 3: Photos */}
      <Card className="mb-5">
        <div className="p-5">
          <div className="flex items-center justify-between border-b border-border-subtle pb-3">
            <div className="flex items-center gap-2">
              <ImageIcon className="size-5 text-brand" />
              <h2 className="text-h3">Step 3: Photos</h2>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/host/onboarding/photos">
                <Pencil className="mr-1 size-3.5" /> Edit
              </Link>
            </Button>
          </div>

          <div className="mt-4 flex items-center justify-between">
            <p className="text-body font-medium text-fg">
              {draft.photos?.files?.length ?? 0} photos uploaded
            </p>
            {(draft.photos?.files?.length ?? 0) >= 5 ? (
              <Badge tone="success" className="gap-1">
                <Check className="size-3" /> Minimum 5 photos met
              </Badge>
            ) : (
              <Badge tone="warning">Needs at least 5 photos</Badge>
            )}
          </div>
        </div>
      </Card>

      {/* Milestone 4: Pricing, Rate Plans, Rules & Compliance */}
      <Card className="mb-5">
        <div className="p-5">
          <div className="flex items-center justify-between border-b border-border-subtle pb-3">
            <div className="flex items-center gap-2">
              <DollarSign className="size-5 text-brand" />
              <h2 className="text-h3">Step 4: Pricing, Policies &amp; Verification</h2>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/host/onboarding/pricing">
                <Pencil className="mr-1 size-3.5" /> Edit
              </Link>
            </Button>
          </div>

          <dl className="mt-4 grid gap-x-8 gap-y-4 sm:grid-cols-2">
            {/* Pricing breakdown */}
            <div className="rounded-lg bg-bg-muted/60 p-3 sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-body-sm text-fg-muted">Base nightly rate</p>
                  <p className="text-h3 font-semibold text-fg">
                    {baseRate ? formatMoney(baseRate * 100, currency) : "Not set"}
                  </p>
                </div>
                <div>
                  <p className="text-body-sm text-fg-muted">Platform commission (12%)</p>
                  <p className="text-body font-medium text-fg-muted">
                    -{formatMoney(commission * 100, currency)}
                  </p>
                </div>
                <div>
                  <p className="text-body-sm text-fg-muted">Your estimated take-home</p>
                  <p className="text-h3 font-bold text-success">
                    {formatMoney(hostPayout * 100, currency)} / night
                  </p>
                </div>
              </div>
            </div>

            {/* Rate plans */}
            <div className="sm:col-span-2 border-b border-border-subtle pb-3">
              <dt className="text-body-sm text-fg-muted mb-2">Configured Rate Plans</dt>
              <dd className="grid gap-2 sm:grid-cols-2">
                <div className="flex items-center justify-between rounded border border-border-subtle p-2 text-body-sm">
                  <span>Standard Rate Plan</span>
                  <Badge tone="success">Active (100%)</Badge>
                </div>
                <div className="flex items-center justify-between rounded border border-border-subtle p-2 text-body-sm">
                  <span>New property promo</span>
                  {draft.pricing?.firstBookingsDiscount20 ? (
                    <Badge tone="success">Active (-20% first 3)</Badge>
                  ) : (
                    <Badge tone="outline">Disabled</Badge>
                  )}
                </div>
                <div className="flex items-center justify-between rounded border border-border-subtle p-2 text-body-sm">
                  <span>Non-refundable plan</span>
                  {draft.pricing?.nonRefundableEnabled ? (
                    <Badge tone="success">Active (-{draft.pricing.nonRefundableDiscountPct ?? 10}%)</Badge>
                  ) : (
                    <Badge tone="outline">Disabled</Badge>
                  )}
                </div>
                <div className="flex items-center justify-between rounded border border-border-subtle p-2 text-body-sm">
                  <span>Weekly rate plan</span>
                  {draft.pricing?.weeklyRatePlanEnabled ? (
                    <Badge tone="success">Active (-15% 7+ nights)</Badge>
                  ) : (
                    <Badge tone="outline">Disabled</Badge>
                  )}
                </div>
                <div className="flex items-center justify-between rounded border border-border-subtle p-2 text-body-sm">
                  <span>1 guest occupancy</span>
                  {draft.pricing?.occupancyPricing1GuestDiscountPct ? (
                    <Badge tone="success">Active (-{draft.pricing.occupancyPricing1GuestDiscountPct}%)</Badge>
                  ) : (
                    <Badge tone="outline">Disabled</Badge>
                  )}
                </div>
                <div className="flex items-center justify-between rounded border border-border-subtle p-2 text-body-sm">
                  <span>Children rate</span>
                  <Badge tone="outline">
                    {draft.pricing?.childrenStayFree ? "Children stay free" : "Standard child pricing"}
                  </Badge>
                </div>
              </dd>
            </div>

            {/* House rules */}
            <div>
              <dt className="text-body-sm text-fg-muted">House rules</dt>
              <dd className="space-y-1 text-body-sm font-medium text-fg mt-1">
                <p>• Smoking: {draft.availability?.smokingAllowed ? "Allowed" : "No smoking"}</p>
                <p>• Children: {draft.availability?.childrenAllowed !== false ? "Allowed" : "Adults only"}</p>
                <p>• Parties / Events: {draft.availability?.partiesAllowed ? "Allowed" : "No parties or events"}</p>
                <p>• Pets: {draft.availability?.petsAllowed === "yes" ? "Pets allowed" : "No pets"}</p>
              </dd>
            </div>

            {/* Check-in / Check-out */}
            <div>
              <dt className="text-body-sm text-fg-muted">Check-in / Check-out</dt>
              <dd className="space-y-1 text-body-sm font-medium text-fg mt-1">
                <p>• Check-in: From {draft.availability?.checkInFrom ?? "15:00"} to {draft.availability?.checkInUntil ?? "21:00"}</p>
                <p>• Check-out: From {draft.availability?.checkOutFrom ?? "08:00"} to {draft.availability?.checkOutBy ?? "11:00"}</p>
                <p>• Booking mode: {draft.availability?.bookingMode === "instant" ? "Instant Booking" : "Request to Book"}</p>
                <p>• Cancellation: {draft.availability?.cancellationTier ?? "moderate"}</p>
              </dd>
            </div>

            {/* Payout & Payments */}
            <div className="border-t border-border-subtle pt-3 sm:col-span-2">
              <dt className="text-body-sm text-fg-muted">Payments &amp; bank payout</dt>
              <dd className="mt-1 flex flex-wrap gap-6 text-body-sm font-medium text-fg">
                <span>
                  Collection:{" "}
                  {draft.payout?.paymentCollection === "online"
                    ? "Online reservation (Paystack / Cards)"
                    : "At property (Guest pays on arrival)"}
                </span>
                <span>
                  Payout account:{" "}
                  {draft.payout?.accountNumber ? `••••${draft.payout.accountNumber.slice(-4)}` : "Not set"}
                </span>
              </dd>
            </div>

            {/* Verification & Beneficial Ownership */}
            <div className="border-t border-border-subtle pt-3 sm:col-span-2">
              <dt className="text-body-sm text-fg-muted">KYC &amp; Legal Ownership</dt>
              <dd className="mt-1 text-body-sm font-medium text-fg">
                <p>
                  Structure:{" "}
                  {draft.verification?.ownershipType === "company"
                    ? "Company / Corporate Entity"
                    : draft.verification?.ownershipType === "individual_business"
                      ? "Registered Business Name"
                      : "Individual / Sole owner"}
                  {" • "}
                  ID document: {draft.verification?.documentType ?? "National ID"}
                </p>
                {(draft.verification?.ownershipType === "company" ||
                  draft.verification?.ownershipType === "individual_business") &&
                  draft.verification?.beneficialOwners &&
                  draft.verification.beneficialOwners.length > 0 && (
                    <div className="mt-2 text-body-sm text-fg-muted">
                      <p className="font-medium text-fg">Declared 25%+ Beneficial Owners:</p>
                      <ul className="mt-1 space-y-0.5">
                        {draft.verification.beneficialOwners.map((bo, i) => (
                          <li key={i}>
                            • {bo.firstName} {bo.lastName} (DOB: {bo.dob})
                            {bo.alternateNames ? ` — Known as: ${bo.alternateNames}` : ""}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
              </dd>
            </div>
          </dl>
        </div>
      </Card>

      {/* What happens after you submit */}
      <Card className="mb-5">
        <div className="p-5">
          <h2 className="mb-3 text-h3">What happens after you submit</h2>
          <ol className="space-y-3">
            {[
              {
                title: "1. Team review",
                body: "A person checks your photos, description, services, and location against our standards within 48 hours.",
              },
              {
                title: "2. Identity & compliance check",
                body: idPending
                  ? "Identity verification is pending — your listing will publish as soon as review completes."
                  : "Identity verified.",
              },
              {
                title: "3. Listing goes live",
                body: "Your listing appears in search immediately upon approval, and your calendar opens for bookings.",
              },
              {
                title: "4. If changes are requested",
                body: "You receive a clear checklist of any required adjustments, not a rejection. Fix and resubmit anytime.",
              },
            ].map((s, i) => (
              <li key={s.title} className="flex gap-3">
                <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-subtle text-body-sm font-semibold text-brand-subtle-fg tnum">
                  {i + 1}
                </span>
                <div>
                  <p className="text-body font-medium text-fg">{s.title}</p>
                  <p className="text-body-sm text-fg-muted">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          size="lg"
          disabled={!canSubmit}
          loading={submitting}
          loadingText="Submitting listing…"
          onClick={submit}
        >
          Submit for review
        </Button>
        <Button variant="secondary" size="lg" asChild>
          <Link href="/host/onboarding/about-you">Go back and edit</Link>
        </Button>
      </div>
    </>
  );
}
