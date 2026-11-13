"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle, ArrowLeft, ArrowRight, Check, CloudUpload, FileLock2, Image as ImageIcon,
  Lock, MapPin, Save, ShieldCheck, Trash2,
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
  Checkbox, Field, Input, RadioCard, RadioGroup, Select, Textarea,
} from "@/components/ui/form";
import { AMENITIES, AMENITY_GROUPS, CANCELLATION_POLICIES, PROPERTY_TYPES } from "@/lib/data/taxonomy";
import { formatMoney } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import {
  canVisitStep, completedSteps, NIGERIAN_BANKS, progressPct, REGISTRATION_REQUIRED, STEPS,
  type Draft, type StepKey,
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
  aboutYou: { hostType: "individual", countryCode: "NG" },
  verification: { documentCountry: "NG" },
  propertyType: { isRegisteredBusiness: false },
  location: { countryCode: "NG", lat: 6.4281, lng: 3.4219 },
  capacity: { maxAdults: 2, maxChildren: 0, bedrooms: 1, beds: 1, bathrooms: 1, roomCount: 1 },
  amenities: { amenities: [] },
  photos: { files: [] },
  description: {},
  pricing: { currency: "NGN", cleaningFee: 0, weeklyDiscountPct: 8, monthlyDiscountPct: 18 },
  availability: {
    minNights: 2, maxNights: 90, advanceNoticeHours: 24, bookingWindowDays: 365,
    bookingMode: "instant", checkInFrom: "15:00", checkOutBy: "11:00", cancellationTier: "moderate",
  },
  payout: { method: "bank_transfer", currency: "NGN" },
};

export function OnboardingWizard({ step }: { step: StepKey }) {
  const router = useRouter();
  const { session } = useSession();
  const userId = session?.userId ?? null;
  const [draft, setDraft] = React.useState<Draft>(EMPTY_DRAFT);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const [loaded, setLoaded] = React.useState(false);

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
        title="Verify your identity"
        /**
         * The REASON, before the request.
         *
         * The reassurance about how documents are stored sat below the
         * upload tiles — after the point where somebody decides whether to
         * photograph their ID at all. Stating why first is what makes that
         * decision easy, and it is the one thing their flow does better
         * than ours on this step.
         */
        lead="We are required to know who is letting a property, and guests will not book a host nobody has checked. One person reviews this, it is never shown on your listing, and no listing goes live without it."
      />

      <Alert tone="info" icon={FileLock2} title="How your documents are handled" className="mb-5">
        Documents go straight to our verification provider over an encrypted channel. We store only
        the <em>outcome</em> and a reference — never the images. They are never visible to guests,
        never attached to your public profile, and are deleted by the provider on a 90-day schedule.
      </Alert>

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

          {/*
            Real uploads.

            These were toggles: clicking one set `frontUploaded: true` without
            choosing a file, so the step validated as complete against
            documents nobody had ever seen — which made the identity check,
            and the payout name-match that depends on it, decorative.

            They go to the PRIVATE identity-docs bucket, not the public
            property-photos one. A passport scan is the one thing here that
            must never be publicly addressable.
          */}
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

  return (
    <>
      <StepHeading
        title="What kind of place is it?"
        lead="This decides how your listing is categorised in search and which rules apply to it."
      />

      <Card className="mb-5">
        <div className="p-5">
          <fieldset>
            <legend className="mb-3 text-body font-semibold text-fg">Property type</legend>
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
                      ? "border-brand bg-brand-subtle ring-2 ring-brand/15"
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

          {/*
            * What to do when none of them fit.
            *
            * Every closed list needs one of these, and this was the only
            * list in the wizard without it. A host whose place is a
            * boys' quarters, a serviced duplex or half a compound otherwise
            * either abandons the form or picks something wrong — and a
            * wrong category is worse than an approximate one, because
            * search uses it.
            *
            * Said plainly rather than hidden behind a dialog: the answer is
            * one sentence and does not deserve a click.
            */}
          <p className="mt-4 border-t border-border-subtle pt-4 text-body-sm text-fg-muted">
            <span className="font-medium text-fg">Nothing here fits?</span> Choose the closest one.
            Guests search by category, so an approximate match still finds you — and you can
            describe what makes your place different in your own words at the description step.
          </p>
        </div>
      </Card>

      <Card>
        <div className="space-y-5 p-5">
          <Checkbox
            checked={!!v.isRegisteredBusiness}
            onCheckedChange={(value) => patch("propertyType", { isRegisteredBusiness: value === true })}
            label="This property is operated as a registered business"
            description="Hotels, guesthouses and management companies should tick this."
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

  return (
    <>
      <StepHeading
        title="Rooms and capacity"
        lead={
          isHotel
            ? "Set up one room type now — you can add more types and adjust room counts after approval."
            : "How many people can stay, and what they're sleeping in."
        }
      />
      <Card>
        <div className="divide-y divide-border-subtle p-5">
          <NumberField
            label="How many adults can stay?"
            hint="Maximum adults, 16 and over"
            value={v.maxAdults ?? 2}
            min={1}
            max={32}
            onChange={(value) => patch("capacity", { maxAdults: value })}
          />
          <NumberField
            label="And how many children?"
            hint="Ages 2–15, in addition to adults"
            value={v.maxChildren ?? 0}
            max={16}
            onChange={(value) => patch("capacity", { maxChildren: value })}
          />
          <NumberField
            label="How many bedrooms?"
            hint="Zero for a studio"
            value={v.bedrooms ?? 1}
            max={20}
            onChange={(value) => patch("capacity", { bedrooms: value })}
          />
          <NumberField
            label="How many beds in total?"
            hint="Total across the whole place"
            value={v.beds ?? 1}
            min={1}
            max={40}
            onChange={(value) => patch("capacity", { beds: value })}
          />
          <NumberField
            label="How many bathrooms?"
            hint="Half-steps for a WC without a shower"
            value={v.bathrooms ?? 1}
            min={0.5}
            max={20}
            step={0.5}
            onChange={(value) => patch("capacity", { bathrooms: value })}
          />
          <NumberField
            label={isHotel ? "Rooms of this type" : "Identical units"}
            hint={
              isHotel
                ? "How many physically identical rooms you have. Each one can be booked separately."
                : "Usually 1. Higher only if you have several identical units at this address."
            }
            value={v.roomCount ?? 1}
            min={1}
            max={500}
            onChange={(value) => patch("capacity", { roomCount: value })}
          />
        </div>
        <div className="border-t border-border-subtle p-5">
          <Field label="How big is it, in square metres?" htmlFor="sizeSqm" hint="Optional. Guests looking for space do check.">
            <Input
              type="number"
              value={v.sizeSqm ?? ""}
              onChange={(e) => patch("capacity", { sizeSqm: Number(e.target.value) || undefined })}
              className="max-w-40"
            />
          </Field>
          {errors.sizeSqm && <p role="alert" className="mt-1.5 text-body-sm text-danger-fg">{errors.sizeSqm}</p>}
        </div>
      </Card>

      {(v.roomCount ?? 1) > 1 && (
        <Alert tone="info" className="mt-5">
          With {v.roomCount} identical rooms, our booking engine treats each as separately bookable
          and shows &ldquo;only N left&rdquo; as they fill. Overlapping bookings on the same physical
          room are blocked at the database level.
        </Alert>
      )}
    </>
  );
}

/* --------------------------------------------------------------- amenities */

function AmenitiesStep({ draft, patch, errors }: BodyProps) {
  const selected = new Set(draft.amenities?.amenities ?? []);
  const custom = draft.amenities?.custom ?? [];
  const [typed, setTyped] = React.useState("");

  function toggle(key: string) {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    patch("amenities", { amenities: [...next] });
  }

  /**
   * Select or clear a whole group at once.
   *
   * A hotel with forty rooms genuinely has most of a group, and tapping
   * fourteen chips to say so is the kind of work that makes people stop
   * halfway and leave the rest blank — which then reads to a guest as "this
   * place has no bathroom amenities".
   *
   * One button that flips meaning once the group is full, so the same control
   * undoes an over-eager tap. It never touches another group.
   */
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

    // Already offered, or already added — say so rather than duplicating it.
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
        title="What does the place offer?"
        lead="Be accurate rather than generous. Over-claiming here is the number one cause of bad reviews."
      />

      {errors.amenities && (
        <Alert tone="danger" className="mb-5" icon={AlertTriangle}>
          {errors.amenities}
        </Alert>
      )}

      <p className="mb-4 text-body-sm text-fg-muted tnum">{selected.size} selected</p>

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

        {/*
          * Anything the curated list has no word for.
          *
          * These are kept apart from the taxonomy on purpose: search filters
          * on the curated keys, and letting every host write into that list
          * would fill the filters with one-off spellings of the same few
          * things. A custom amenity shows on the listing and nowhere else.
          */}
        <Card>
          <div className="p-5">
            <h2 className="text-h3">Does your place offer something not on this list?</h2>
            <p className="mt-1 mb-3 text-body-sm text-fg-muted">
              Add anything real that is missing above — a borehole, a prayer room, parking for a
              trailer. Guests see these on your listing.
            </p>

            <div className="flex gap-2">
              <Input
                value={typed}
                maxLength={60}
                placeholder="e.g. Borehole water"
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    // Otherwise Enter submits the step and the word is lost.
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

  // Live preview of the split, using the same commission the engine applies.
  const commissionBps = 1200;
  const serviceFeeBps = 700;
  const nightlyMinor = base * 100;
  const commission = Math.round((nightlyMinor * commissionBps) / 10_000);
  const serviceFee = Math.round((nightlyMinor * serviceFeeBps) / 10_000);

  return (
    <>
      <StepHeading
        title="Set your prices"
        lead="You keep the nightly rate minus our commission. Guests pay the rate plus a service fee and local taxes."
      />
      <Card className="mb-5">
        <div className="space-y-5 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Currency" htmlFor="currency" required>
              <Select
                value={currency}
                onChange={(e) => patch("pricing", { currency: e.target.value })}
              >
                {[["NGN", "Nigerian Naira (₦)"], ["GHS", "Ghanaian Cedi (₵)"], ["KES", "Kenyan Shilling"], ["ZAR", "South African Rand"], ["USD", "US Dollar"], ["EUR", "Euro"]].map(
                  ([code, name]) => (
                    <option key={code} value={code}>{name}</option>
                  ),
                )}
              </Select>
            </Field>
            <Field label="Base nightly rate" htmlFor="baseNightly" required error={errors.baseNightly}>
              <Input
                type="number"
                inputMode="numeric"
                value={v.baseNightly ?? ""}
                onChange={(e) => patch("pricing", { baseNightly: Number(e.target.value) })}
                placeholder="85000"
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Weekend rate"
              htmlFor="weekendNightly"
              error={errors.weekendNightly}
              hint="Friday and Saturday nights. Leave blank to use the base rate."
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
            <Field label="Extra guest fee" htmlFor="extraGuestFee" hint="Per extra guest, per night.">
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

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Weekly discount %" htmlFor="weeklyDiscountPct" hint="Applied to stays of 7+ nights.">
              <Input
                type="number"
                inputMode="numeric"
                value={v.weeklyDiscountPct ?? 0}
                onChange={(e) => patch("pricing", { weeklyDiscountPct: Number(e.target.value) })}
              />
            </Field>
            <Field label="Monthly discount %" htmlFor="monthlyDiscountPct" hint="Applied to stays of 28+ nights.">
              <Input
                type="number"
                inputMode="numeric"
                value={v.monthlyDiscountPct ?? 0}
                onChange={(e) => patch("pricing", { monthlyDiscountPct: Number(e.target.value) })}
              />
            </Field>
          </div>

          {/*
            * What those two numbers actually mean, in money.
            *
            * They were bare percentage boxes, so a host typed 8 without ever
            * being told what a guest would pay or what it cost them. A
            * discount is a promise to somebody; writing it as a sentence is
            * the difference between setting a number and making a decision.
            *
            * Computed from the figures already entered — no new fields, and
            * it disappears when there is no rate to compute against.
            */}
          {base > 0 && (
            <ul className="mt-4 space-y-2 border-t border-border-subtle pt-4 text-body-sm">
              {[
                { nights: 7, label: "a week", pct: v.weeklyDiscountPct ?? 0 },
                { nights: 28, label: "a month", pct: v.monthlyDiscountPct ?? 0 },
              ]
                .filter((plan) => plan.pct > 0)
                .map((plan) => {
                  const perNight = Math.round(base * (1 - plan.pct / 100));
                  const saved = (base - perNight) * plan.nights;

                  return (
                    <li key={plan.nights} className="flex gap-2 text-fg-muted">
                      <Check className="mt-0.5 size-3.5 shrink-0 text-success-fg" aria-hidden />
                      <span>
                        Someone staying {plan.label} pays{" "}
                        <strong className="text-fg tnum">{formatMoney(perNight, currency)}</strong> a
                        night instead of{" "}
                        <span className="tnum">{formatMoney(base, currency)}</span> — they save{" "}
                        <span className="tnum">{formatMoney(saved, currency)}</span> over{" "}
                        {plan.nights} nights, and so do you.
                      </span>
                    </li>
                  );
                })}

              {(v.weeklyDiscountPct ?? 0) === 0 && (v.monthlyDiscountPct ?? 0) === 0 && (
                <li className="text-fg-subtle">
                  No long-stay discount. Every night costs the same, however long somebody stays.
                </li>
              )}
            </ul>
          )}
        </div>
      </Card>

      {base > 0 && (
        <Card>
          <div className="p-5">
            <h2 className="mb-4 text-h3">What this means per night</h2>
            <dl className="space-y-2.5 text-body">
              <div className="flex justify-between gap-4">
                <dt className="text-fg-muted">Your nightly rate</dt>
                <dd className="font-medium text-fg tnum">{formatMoney(nightlyMinor, currency)}</dd>
              </div>
              {/*
                * The fee, and what it pays for, in the same block.
                *
                * This was one line — "Our commission (12%)" and a number in
                * red — which is the moment a host feels the cut and the only
                * moment they will read an answer. Leaving it unexplained
                * invites the obvious question and answers it nowhere.
                *
                * Every line below has to be something we actually do. The
                * temptation is to pad it; a claim a host later finds untrue
                * costs more than the fee ever did.
                */}
              <div className="flex justify-between gap-4">
                <dt className="text-fg-muted">Our fee (12%)</dt>
                <dd className="text-fg tnum">−{formatMoney(commission, currency)}</dd>
              </div>
              <ul className="space-y-1 pl-0 text-body-sm text-fg-subtle">
                {[
                  "Card payments, and the cost when one is charged back",
                  "We hold the money until check-in, so neither side can be cheated",
                  "Paid to your bank within 24 hours of check-in",
                  "A person to deal with it when a stay goes wrong",
                ].map((line) => (
                  <li key={line} className="flex gap-2">
                    <Check className="mt-0.5 size-3.5 shrink-0 text-success-fg" aria-hidden />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
              <div className="flex justify-between gap-4 border-t border-border pt-2.5">
                <dt className="font-semibold text-fg">You receive</dt>
                <dd className="text-h3 text-success-fg tnum">
                  {formatMoney(nightlyMinor - commission, currency)}
                </dd>
              </div>
              <div className="mt-3 flex justify-between gap-4 border-t border-border-subtle pt-2.5">
                <dt className="text-fg-muted">Guest pays (before tax)</dt>
                <dd className="font-medium text-fg tnum">
                  {formatMoney(nightlyMinor + serviceFee, currency)}
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-body-sm text-fg-muted">
              Local taxes are added on top and remitted by us where we&apos;re required to.
            </p>
          </div>
        </Card>
      )}
    </>
  );
}

/* ----------------------------------------------------------- availability */

function AvailabilityStep({ draft, patch, errors }: BodyProps) {
  const v = draft.availability;
  return (
    <>
      <StepHeading
        title="Availability and booking rules"
        lead="How far ahead guests can book, how long they can stay, and what happens if they cancel."
      />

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
                label="Instant book"
                description="Guests book immediately without waiting for you. Ranks better in search and converts noticeably higher."
              />
              <RadioCard
                value="request"
                label="Request to book"
                description="You approve each booking within 24 hours. Gives you control; costs you bookings."
              />
            </RadioGroup>
          </fieldset>
        </div>
      </Card>

      <Card className="mb-5">
        <div className="divide-y divide-border-subtle p-5">
          <NumberField
            label="Minimum nights"
            value={v.minNights ?? 2}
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
            hint="How much warning you need before a check-in"
            value={v.advanceNoticeHours ?? 24}
            max={168}
            onChange={(value) => patch("availability", { advanceNoticeHours: value })}
          />
          <NumberField
            label="Booking window (days)"
            hint="How far into the future guests can book"
            value={v.bookingWindowDays ?? 365}
            min={30}
            max={730}
            onChange={(value) => patch("availability", { bookingWindowDays: value })}
          />
        </div>
        <div className="grid gap-4 border-t border-border-subtle p-5 sm:grid-cols-2">
          <Field label="Check-in from" htmlFor="checkInFrom" required>
            <Input
              type="time"
              value={v.checkInFrom ?? "15:00"}
              onChange={(e) => patch("availability", { checkInFrom: e.target.value })}
            />
          </Field>
          <Field label="Check-out by" htmlFor="checkOutBy" required>
            <Input
              type="time"
              value={v.checkOutBy ?? "11:00"}
              onChange={(e) => patch("availability", { checkOutBy: e.target.value })}
            />
          </Field>
        </div>
      </Card>

      <Card>
        <div className="p-5">
          <fieldset>
            <legend className="mb-1 text-body font-semibold text-fg">Cancellation policy</legend>
            <p className="mb-3 text-body-sm text-fg-muted">
              Flexible policies convert better. Strict policies protect your calendar. Most hosts do
              well on moderate.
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
        title="Where should we send your money?"
        lead="Payouts are released 24 hours after each guest checks in, batched into scheduled transfers."
      />

      <Alert tone="info" icon={Lock} className="mb-5">
        Bank details are stored by our payment provider, not by us. We hold a token and the last four
        digits for display. The account must be in your name or your registered business name — we
        verify this before the first payout.
      </Alert>

      <Card>
        <div className="space-y-5 p-5">
          <RadioGroup
            value={v.method ?? "bank_transfer"}
            onValueChange={(value) => patch("payout", { method: value as "bank_transfer" | "mobile_money" })}
          >
            <RadioCard
              value="bank_transfer"
              label="Bank transfer"
              description="Direct to a Nigerian bank account. Arrives within 24 hours of release."
            />
            <RadioCard
              value="mobile_money"
              label="Mobile money"
              description="For hosts in Ghana and Kenya. Slightly higher provider fees."
            />
          </RadioGroup>

          <Field label="Account holder name" htmlFor="accountName" required error={errors.accountName}>
            <Input
              value={v.accountName ?? ""}
              onChange={(e) => patch("payout", { accountName: e.target.value })}
              placeholder="As it appears on your bank statement"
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
              hint="10 digits. We'll confirm the name matches before the first payout."
            >
              <Input
                inputMode="numeric"
                maxLength={10}
                value={v.accountNumber ?? ""}
                onChange={(e) => patch("payout", { accountNumber: e.target.value.replace(/\D/g, "") })}
              />
            </Field>
          </div>

          <Field label="Payout currency" htmlFor="payoutCurrency" required>
            <Select
              value={v.currency ?? "NGN"}
              onChange={(e) => patch("payout", { currency: e.target.value })}
            >
              {[["NGN", "Nigerian Naira"], ["GHS", "Ghanaian Cedi"], ["KES", "Kenyan Shilling"], ["ZAR", "South African Rand"]].map(
                ([code, name]) => (
                  <option key={code} value={code}>{name}</option>
                ),
              )}
            </Select>
          </Field>

          <Checkbox
            checked={!!v.confirmOwnership}
            onCheckedChange={(value) => patch("payout", { confirmOwnership: (value === true) as true })}
            label="This account belongs to me or my registered business"
            description="Paying into a third party's account is not permitted and will hold your payouts."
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

  async function submit() {
    setSubmitting(true);

    /**
     * Creates the listing for real: property, translation, unit, physical
     * room instances and amenities, in one database transaction. It also
     * grants the host role first if this is their first listing.
     *
     * Always lands as pending_review — nothing publishes without a person
     * approving it.
     */
    const result = await submitListingAction(draft);

    setSubmitting(false);

    if (!result.ok) {
      /**
       * An application is not a rejection.
       *
       * A guest who finishes this wizard has applied to host, which is the
       * intended outcome, not a failure — telling them "we could not submit
       * your listing" in red at that moment reads as their mistake after
       * twelve steps of doing everything right.
       */
      if (result.applied) {
        toast.success("Application sent", { description: result.error, duration: 10_000 });
        router.push("/host/apply");
        return;
      }

      toast.error("We could not submit your listing", { description: result.error });
      return;
    }

    if (result.warning) {
      // A partial success. Told as a warning, not an error — the listing IS
      // submitted, and saying otherwise would have them start again.
      toast.warning("Listing submitted, with one thing to check", {
        description: result.warning,
      });
    } else {
      toast.success("Listing submitted for review", {
        description: "Our team reviews new listings within 48 hours. We'll email you either way.",
      });
    }

    /**
     * Clear the local draft.
     *
     * It has become a listing, so leaving it behind means the next "New
     * listing" resumes a draft that has already been submitted — and the host
     * would submit the same property twice.
     */
    try {
      if (userId) localStorage.removeItem(draftKey(userId));
    } catch {
      /* nothing to clear */
    }

    router.push("/host/listings");
    router.refresh();
  }

  return (
    <>
      <StepHeading
        title="Review and submit"
        lead="A person on our team checks every new listing before it can take bookings."
      />

      {!canSubmit && (
        <Alert
          tone="warning"
          title={`${incomplete.length} step${incomplete.length === 1 ? "" : "s"} still to finish`}
          icon={AlertTriangle}
          className="mb-5"
        >
          You can submit once these are done: {incomplete.map((s) => s.label).join(", ")}.
        </Alert>
      )}

      <Card className="mb-5">
        <div className="p-5">
          <h2 className="mb-4 text-h3">Your listing at a glance</h2>
          <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {[
              ["Title", draft.description?.title],
              ["Type", draft.propertyType?.propertyType],
              ["Location", [draft.location?.city, draft.location?.countryCode].filter(Boolean).join(", ")],
              ["Sleeps", draft.capacity?.maxAdults != null ? `${(draft.capacity.maxAdults ?? 0) + (draft.capacity.maxChildren ?? 0)} guests` : undefined],
              ["Bedrooms", draft.capacity?.bedrooms],
              ["Rooms of this type", draft.capacity?.roomCount],
              ["Amenities", draft.amenities?.amenities?.length ? `${draft.amenities.amenities.length} selected` : undefined],
              ["Photos", draft.photos?.files?.length ? `${draft.photos.files.length} uploaded` : undefined],
              [
                "Nightly rate",
                draft.pricing?.baseNightly
                  ? formatMoney(draft.pricing.baseNightly * 100, (draft.pricing.currency ?? "NGN") as "NGN")
                  : undefined,
              ],
              ["Booking mode", draft.availability?.bookingMode],
              ["Cancellation", draft.availability?.cancellationTier],
              [
                "Payout to",
                draft.payout?.accountNumber ? `••••${draft.payout.accountNumber.slice(-4)}` : undefined,
              ],
            ].map(([label, value]) => (
              <div key={String(label)} className="border-b border-border-subtle pb-2">
                <dt className="text-body-sm text-fg-muted">{label}</dt>
                <dd className="text-body font-medium text-fg">
                  {value ? String(value) : <span className="text-fg-subtle">Not set</span>}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </Card>

      <Card className="mb-5">
        <div className="p-5">
          <h2 className="mb-3 text-h3">What happens after you submit</h2>
          <ol className="space-y-3">
            {[
              { title: "We review it", body: "A person checks your photos, description and location against our standards. Usually within 48 hours." },
              { title: "Identity check clears", body: idPending ? "Still pending — your listing can't publish until it completes." : "Already verified." },
              { title: "It goes live", body: "Your listing appears in search immediately on approval, and your calendar opens for bookings." },
              { title: "If we ask for changes", body: "You get a specific checklist, not a rejection. Fix it and resubmit — there's no limit." },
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
          loadingText="Submitting…"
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
