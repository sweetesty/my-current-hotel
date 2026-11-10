"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { EyeOff, Info, Lock, Send, Star } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Checkbox, Textarea } from "@/components/ui/form";
import { StarInput } from "@/components/ui/rating";
import { SafeImage } from "@/components/ui/safe-image";
import { submitReviewAction } from "@/server/actions/review";
import type { Booking, Property, User } from "@/lib/data/types";
import { formatDateRange, parseDate } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Review submission.
 *
 * Mirrors the server rules exactly — the same constraints are enforced by the
 * `reviews_eligibility` trigger in migration 0006, so a crafted request cannot
 * post a review for a stay that never happened.
 */
const ReviewSchema = z.object({
  ratingOverall: z.number().int().min(1, "Give an overall rating").max(5),
  body: z
    .string()
    .trim()
    .min(20, "Write at least a sentence — 20 characters minimum")
    .max(4000, "That's longer than we can publish"),
  tripType: z.enum(["solo", "couple", "family", "business", "friends"]).optional(),
});

const CATEGORIES = [
  { key: "cleanliness", label: "Cleanliness", hint: "Was it clean when you arrived?" },
  { key: "accuracy", label: "Accuracy", hint: "Did it match the listing?" },
  { key: "checkIn", label: "Check-in", hint: "How smooth was arriving?" },
  { key: "communication", label: "Communication", hint: "How responsive was the host?" },
  { key: "location", label: "Location", hint: "Was the area as described?" },
  { key: "value", label: "Value", hint: "Was it worth what you paid?" },
] as const;

const TRIP_TYPES = [
  { key: "solo", label: "Solo trip" },
  { key: "couple", label: "Couple" },
  { key: "family", label: "Family" },
  { key: "business", label: "Business" },
  { key: "friends", label: "Friends" },
] as const;

export function ReviewForm({
  booking,
  property,
  host,
  daysRemaining,
  otherSideSubmitted,
}: {
  booking: Booking;
  property: Property;
  host: User;
  daysRemaining: number;
  /** Whether the host has already reviewed — drives the double-blind messaging. */
  otherSideSubmitted: boolean;
}) {
  const router = useRouter();

  const [ratingOverall, setRatingOverall] = React.useState(0);
  const [categories, setCategories] = React.useState<Record<string, number>>({});
  const [body, setBody] = React.useState("");
  const [privateNote, setPrivateNote] = React.useState("");
  const [tripType, setTripType] = React.useState<string>("");
  const [confirmed, setConfirmed] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [submitting, setSubmitting] = React.useState(false);

  const categoryAverage =
    Object.values(categories).length > 0
      ? Object.values(categories).reduce((a, b) => a + b, 0) / Object.values(categories).length
      : 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();

    const parsed = ReviewSchema.safeParse({
      ratingOverall,
      body,
      tripType: tripType || undefined,
    });

    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] = issue.message;
      setErrors(next);
      toast.error("Almost there", { description: Object.values(next)[0] });
      return;
    }

    if (!confirmed) {
      setErrors({ confirmed: "Confirm this is your own honest account of the stay" });
      return;
    }

    setErrors({});
    setSubmitting(true);

    const result = await submitReviewAction({
      bookingRef: booking.ref,
      ratingOverall,
      // The category scores are optional throughout, so an untouched row is
      // left out rather than sent as a zero — zero is not a rating anyone gave.
      cleanliness: categories.cleanliness || undefined,
      accuracy: categories.accuracy || undefined,
      checkIn: categories.checkIn || undefined,
      communication: categories.communication || undefined,
      location: categories.location || undefined,
      value: categories.value || undefined,
      body,
      privateNote: privateNote.trim() || undefined,
      tripType: (tripType || undefined) as never,
    });

    if (!result.ok) {
      setSubmitting(false);
      toast.error("We couldn't submit your review", { description: result.error });
      return;
    }

    toast.success("Review submitted", {
      description: otherSideSubmitted
        ? "Both reviews are now in, so they've been published."
        : `It stays hidden until ${host.givenName} reviews you, or the window closes.`,
    });
    router.push(`/trips/${booking.ref}`);
    router.refresh();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <form onSubmit={submit} className="space-y-6" noValidate>
        {/* ------------------------------------------------- double-blind */}
        <Alert tone="info" icon={EyeOff} title="Neither of you sees the other's review first">
          {otherSideSubmitted
            ? `${host.givenName} has already written theirs. Submit yours and both publish immediately.`
            : `Your review stays hidden until ${host.givenName} writes theirs, or until the 14-day window closes — whichever comes first.`}{" "}
          That&apos;s what stops reviews being traded rather than written.
        </Alert>

        {/* ------------------------------------------------------ overall */}
        <Card>
          <CardHeader
            title="How was your stay overall?"
            description="This is the number that shows on the listing."
          />
          <div className="px-5 pb-5">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex gap-1.5" role="radiogroup" aria-label="Overall rating">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={ratingOverall === n}
                    aria-label={`${n} out of 5`}
                    onClick={() => setRatingOverall(n)}
                    className="rounded p-1 transition-transform duration-120 hover:scale-110"
                  >
                    <Star
                      className={cn(
                        "size-9 transition-colors",
                        n <= ratingOverall
                          ? "fill-accent text-accent"
                          : "fill-transparent text-border-strong",
                      )}
                      aria-hidden
                    />
                  </button>
                ))}
              </div>

              {ratingOverall > 0 && (
                <p className="text-body text-fg-muted" aria-live="polite">
                  {["", "Poor", "Below average", "Fine", "Very good", "Exceptional"][ratingOverall]}
                </p>
              )}
            </div>

            {errors.ratingOverall && (
              <p role="alert" className="mt-2 text-body-sm text-danger-fg">
                {errors.ratingOverall}
              </p>
            )}
          </div>
        </Card>

        {/* --------------------------------------------------- categories */}
        <Card>
          <CardHeader
            title="Rate the details"
            description="Optional, but these are the scores future guests actually read."
          />
          <div className="space-y-1 divide-y divide-border-subtle px-5 pb-5">
            {CATEGORIES.map((category) => (
              <div key={category.key} className="pt-3 first:pt-0">
                <StarInput
                  name={category.key}
                  label={category.label}
                  value={categories[category.key] ?? 0}
                  onChange={(v) => setCategories((c) => ({ ...c, [category.key]: v }))}
                />
                <p className="mt-0.5 text-body-sm text-fg-subtle">{category.hint}</p>
              </div>
            ))}

            {categoryAverage > 0 && (
              <p className="pt-3 text-body-sm text-fg-muted tnum">
                Category average: {categoryAverage.toFixed(1)}
                {Math.abs(categoryAverage - ratingOverall) >= 1.5 && ratingOverall > 0 && (
                  <span className="ml-2 text-warning-fg">
                    That&apos;s a long way from your overall score — worth a second look.
                  </span>
                )}
              </p>
            )}
          </div>
        </Card>

        {/* --------------------------------------------------- public body */}
        <Card>
          <CardHeader
            title="Your review"
            description="Published publicly under your first name and photo."
          />
          <div className="space-y-4 px-5 pb-5">
            <div>
              <label htmlFor="review-body" className="sr-only">
                Your review
              </label>
              <Textarea
                id="review-body"
                value={body}
                onChange={(e) => {
                  setBody(e.target.value);
                  setErrors((prev) => ({ ...prev, body: "" }));
                }}
                rows={8}
                maxLength={4000}
                aria-invalid={!!errors.body}
                placeholder="What was the place actually like? What would you tell a friend who was thinking of booking it? Specific beats enthusiastic."
              />
              <div className="mt-1.5 flex items-center justify-between gap-3">
                <p
                  className={cn(
                    "text-body-sm",
                    errors.body ? "text-danger-fg" : "text-fg-subtle",
                  )}
                  role={errors.body ? "alert" : undefined}
                >
                  {errors.body ?? "At least 20 characters."}
                </p>
                <p className="text-caption text-fg-subtle tnum">{body.length} / 4000</p>
              </div>
            </div>

            <fieldset>
              <legend className="mb-2 text-body-sm font-medium text-fg">
                What kind of trip was it? <span className="text-fg-subtle">(optional)</span>
              </legend>
              <div className="flex flex-wrap gap-2">
                {TRIP_TYPES.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    aria-pressed={tripType === t.key}
                    onClick={() => setTripType(tripType === t.key ? "" : t.key)}
                    className={cn(
                      "rounded-full border px-3.5 py-2 text-body-sm font-medium transition-colors",
                      tripType === t.key
                        ? "border-brand bg-brand text-brand-fg"
                        : "border-border bg-surface text-fg hover:border-border-strong hover:bg-bg-subtle",
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>
        </Card>

        {/* -------------------------------------------------- private note */}
        <Card>
          <CardHeader
            title={`Private note to ${host.givenName}`}
            description="Never published. Only they see it."
          />
          <div className="px-5 pb-5">
            <label htmlFor="private-note" className="sr-only">
              Private note to the host
            </label>
            <Textarea
              id="private-note"
              value={privateNote}
              onChange={(e) => setPrivateNote(e.target.value)}
              rows={4}
              maxLength={1000}
              placeholder="Anything useful that doesn't belong in a public review — a broken fitting, a suggestion, or simply thanks."
            />
            <p className="mt-1.5 flex items-start gap-1.5 text-body-sm text-fg-subtle">
              <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              Use this for small fixable things. Public reviews are permanent and the host
              can&apos;t edit them.
            </p>
          </div>
        </Card>

        {/* ------------------------------------------------------- confirm */}
        <Card>
          <div className="space-y-3 p-5">
            <Checkbox
              checked={confirmed}
              onCheckedChange={(v) => {
                setConfirmed(v === true);
                setErrors((prev) => ({ ...prev, confirmed: "" }));
              }}
              label="This is my own honest account of this stay"
              description="Reviews written in exchange for anything, or about a stay that didn't happen, are removed and can cost you your account."
            />
            {errors.confirmed && (
              <p role="alert" className="text-body-sm text-danger-fg">
                {errors.confirmed}
              </p>
            )}
          </div>
        </Card>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            size="lg"
            loading={submitting}
            loadingText="Submitting…"
            leadingIcon={<Send aria-hidden />}
          >
            Submit review
          </Button>
          <Button variant="ghost" asChild>
            <Link href={`/trips/${booking.ref}`}>Not now</Link>
          </Button>
        </div>
      </form>

      {/* -------------------------------------------------------- sidebar */}
      <aside className="space-y-5">
        <Card>
          <div className="flex gap-3 p-4">
            <div className="relative size-20 shrink-0 overflow-hidden rounded-lg bg-bg-muted">
              {property.photos[0] && (
                <SafeImage
                  src={property.photos[0].url}
                  alt=""
                  fill
                  sizes="80px"
                  className="object-cover"
                  wrapperClassName="absolute inset-0"
                />
              )}
            </div>
            <div className="min-w-0">
              <p className="line-clamp-2 text-body font-semibold text-fg">{property.title}</p>
              <p className="mt-0.5 text-body-sm text-fg-muted">
                {property.neighbourhood ?? property.city}
              </p>
              <p className="mt-1 text-body-sm text-fg-subtle tnum">
                {formatDateRange(booking.checkIn, booking.checkOut, "en-GB")}
              </p>
            </div>
          </div>
        </Card>

        <Card>
          <div className="p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-body-sm text-fg-muted">Time left to review</p>
              <Badge tone={daysRemaining <= 3 ? "warning" : "neutral"} size="sm">
                {daysRemaining} day{daysRemaining === 1 ? "" : "s"}
              </Badge>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-bg-muted">
              <div
                className={cn(
                  "h-full rounded-full transition-[width] duration-500",
                  daysRemaining <= 3 ? "bg-warning" : "bg-brand",
                )}
                style={{ width: `${Math.max(4, (daysRemaining / 14) * 100)}%` }}
              />
            </div>
            <p className="mt-2 text-body-sm text-fg-subtle">
              After 14 days the window closes and whatever has been written publishes.
            </p>
          </div>
        </Card>

        <Card>
          <div className="p-4">
            <h2 className="mb-2 flex items-center gap-2 text-h3">
              <Info className="size-4 text-fg-muted" aria-hidden />
              What makes a useful review
            </h2>
            <ul className="space-y-2 text-body-sm text-fg-muted">
              <li>Describe what you actually found — layout, noise, cleanliness, the bed.</li>
              <li>Say who it would suit. &ldquo;Great for a work trip, not for toddlers&rdquo; helps everyone.</li>
              <li>Mention anything that surprised you, good or bad.</li>
              <li>Leave out other guests&apos; names, and anything that could identify them.</li>
            </ul>
          </div>
        </Card>
      </aside>
    </div>
  );
}

/**
 * Days left in the 14-day window, floored at zero.
 *
 * `now` defaulted to a hardcoded 2 Nov 2026 — a fixture artifact from when the
 * catalogue was static. The countdown would have frozen on that date, telling
 * every guest they had more time than they did and letting them open a form
 * the eligibility trigger then refused.
 */
export function reviewDaysRemaining(checkOut: string, now = new Date()) {
  const deadline = parseDate(checkOut);
  deadline.setDate(deadline.getDate() + 14);
  return Math.max(0, Math.ceil((deadline.getTime() - now.getTime()) / 86_400_000));
}
