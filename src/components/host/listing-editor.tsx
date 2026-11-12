"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle, Archive, Check, CloudUpload, Eye, EyeOff, GripVertical, Info, MapPin,
  Save, Send, Star, Trash2, X,
} from "lucide-react";
import { toast } from "sonner";

import { setListingStatusAction } from "@/server/actions/listing-status";

import { Badge, PropertyStatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Switch, Textarea } from "@/components/ui/form";
import { SafeImage } from "@/components/ui/safe-image";
import { AMENITIES, AMENITY_GROUPS, CANCELLATION_POLICIES, PROPERTY_TYPES } from "@/lib/data/taxonomy";
import type { Property } from "@/lib/data/types";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PhotoUploader } from "@/components/host/photo-uploader";
import { saveListingAction, submitForReviewAction } from "@/server/actions/listing-edit";

const TABS = [
  { key: "basics", label: "Basics" },
  { key: "location", label: "Location" },
  { key: "rooms", label: "Rooms" },
  { key: "amenities", label: "Amenities" },
  { key: "photos", label: "Photos" },
  { key: "pricing", label: "Pricing" },
  { key: "rules", label: "Rules & policy" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

/**
 * Publish-readiness rules.
 *
 * Declarative so the host can see exactly what is blocking them rather than a
 * vague "incomplete". The same rules run server-side before a submission is
 * accepted — this is guidance, not the gate.
 */
function readiness(property: Property, photoCount: number, description: string) {
  return [
    { label: "At least 6 photos", ok: photoCount >= 6, tab: "photos" as TabKey },
    { label: "Description of 200+ characters", ok: description.length >= 200, tab: "basics" as TabKey },
    { label: "Location pin set", ok: !!property.lat && !!property.lng, tab: "location" as TabKey },
    { label: "At least 5 amenities", ok: property.amenityKeys.length >= 5, tab: "amenities" as TabKey },
    { label: "Nightly rate on every room", ok: property.units.every((u) => u.baseNightlyMinor > 0), tab: "pricing" as TabKey },
    { label: "Capacity configured", ok: property.maxOccupancy > 0, tab: "rooms" as TabKey },
  ];
}

export function ListingEditor({ property }: { property: Property }) {
  const router = useRouter();
  const [tab, setTab] = React.useState<TabKey>("basics");
  const [dirty, setDirty] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  const [form, setForm] = React.useState({
    /**
     * Rates, in major units because that is what a host types.
     *
     * The pricing tab was a read-only table with a link to the calendar, so
     * there was no way to change a nightly rate at all — the action and the
     * database both accepted one, and nothing could send it. Converted back
     * to minor units on save, in one place.
     */
    baseNightly: (property.units[0]?.baseNightlyMinor ?? 0) / 100,
    cleaningFee: (property.units[0]?.cleaningFeeMinor ?? 0) / 100,
    title: property.title,
    summary: property.summary,
    description: property.description,
    neighbourhood: property.neighbourhoodDescription ?? "",
    gettingAround: property.gettingAround ?? "",
    propertyType: property.propertyType as string,
    addressLine1: property.addressLine1,
    city: property.city,
    postalCode: property.postalCode ?? "",
    lat: property.lat,
    lng: property.lng,
    amenities: [...property.amenityKeys],
    bookingMode: property.bookingMode,
    cancellationTier: property.cancellationTier as string,
    minNights: property.minNights,
    maxNights: property.maxNights,
    checkInFrom: property.checkInFrom,
    checkOutBy: property.checkOutBy,
    pets: property.houseRules.pets,
    smoking: property.houseRules.smoking,
    parties: property.houseRules.parties,
  });

  const [photos, setPhotos] = React.useState(property.photos);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setDirty(true);
  }

  const checks = readiness(
    { ...property, amenityKeys: form.amenities },
    photos.length,
    form.description,
  );
  const done = checks.filter((c) => c.ok).length;
  const ready = done === checks.length;

  async function save() {
    setSaving(true);

    const result = await saveListingAction(property.id, {
      content: {
        title: form.title,
        summary: form.summary,
        description: form.description,
        neighbourhood: form.neighbourhood,
        gettingAround: form.gettingAround,
      },
      location: {
        addressLine1: form.addressLine1,
        city: form.city,
        postalCode: form.postalCode,
        /**
         * Coordinates only when the host actually set them.
         *
         * property.lat/lng are a PLACEHOLDER — toProperty() returns 0,0
         * because a property read never carries the real point. This form
         * seeded from that and sent 0,0 on every save, which overwrote the
         * pin guests navigate to. Editing a title wiped the location.
         *
         * Omitting the keys leaves the stored point untouched; 0,0 is also
         * refused in the database now (0091), but the right fix is not to
         * send it.
         */
        ...(form.lat && form.lng ? { lat: form.lat, lng: form.lng } : {}),
      },
      pricing: {
        baseNightly: Math.round(form.baseNightly * 100),
        cleaningFee: Math.round(form.cleaningFee * 100),
      },
      propertyType: form.propertyType,
      bookingMode: form.bookingMode,
      // The form holds this as a plain string for the <Select>; the action
      // re-validates it against the real tier list regardless.
      cancellationTier: form.cancellationTier as "flexible" | "moderate" | "strict" | "non_refundable",
      minNights: form.minNights,
      maxNights: form.maxNights,
      checkInFrom: form.checkInFrom,
      checkOutBy: form.checkOutBy,
      houseRules: { pets: form.pets, smoking: form.smoking, parties: form.parties },
      amenities: form.amenities,
    });

    setSaving(false);

    if (!result.ok) {
      // `dirty` deliberately stays true — the changes are still unsaved, and
      // clearing it here is what would let someone navigate away believing
      // their edits had landed.
      toast.error("Not saved", { description: result.error });
      return;
    }

    setDirty(false);
    toast.success("Listing saved", {
      description:
        property.status === "published"
          ? "Your changes are live."
          : "Saved as a draft.",
    });
    router.refresh();
  }

  const [statusPending, setStatusPending] = React.useState(false);

  /**
   * Unpublish, republish or archive.
   *
   * Archiving asks first: it is the one action here that cannot be undone
   * from this screen, and "Archive" sitting beside "Unpublish" is easy to
   * hit by mistake.
   */
  async function changeStatus(status: "published" | "unpublished" | "archived") {
    if (status === "archived") {
      const sure = window.confirm(
        "Archive this listing? It comes off the site permanently. Its past bookings and reviews are kept, and you cannot undo this here.",
      );
      if (!sure) return;
    }

    setStatusPending(true);
    const result = await setListingStatusAction({ propertyId: property.id, status });
    setStatusPending(false);

    if (!result.ok) {
      toast.error("Not changed", { description: result.error, duration: 9000 });
      return;
    }

    toast.success(
      status === "published"
        ? "Published. It is back in search."
        : status === "unpublished"
          ? "Unpublished. No new bookings — guests already booked keep their stay."
          : "Archived.",
    );
    router.refresh();
  }

  async function submitForReview() {
    if (!ready) {
      toast.error("Not quite ready", {
        description: `${checks.length - done} item${checks.length - done === 1 ? "" : "s"} still outstanding.`,
      });
      return;
    }

    // Save first. Submitting while edits are pending would queue the listing
    // as it was, and a moderator would review content the host had already
    // changed.
    if (dirty) await save();

    setSubmitting(true);
    const result = await submitForReviewAction(property.id);
    setSubmitting(false);

    if (!result.ok) {
      toast.error("Not submitted", { description: result.error });
      return;
    }

    toast.success("Submitted for review", {
      description: "Our team reviews new listings within 48 hours.",
    });
    router.refresh();
  }

  return (
    <div className="space-y-6">
      {/* ------------------------------------------------------- status bar */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <PropertyStatusBadge status={property.status} />
            {property.status === "published" && (
              <Button size="sm" variant="ghost" asChild leadingIcon={<Eye aria-hidden />}>
                <Link href={`/rooms/${property.slug}`}>View live listing</Link>
              </Button>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={save}
              loading={saving}
              loadingText="Saving…"
              disabled={!dirty || saving}
              leadingIcon={<Save aria-hidden />}
            >
              Save changes
            </Button>
            {["draft", "changes_requested"].includes(property.status) && (
              <Button size="sm" onClick={submitForReview} loading={submitting} loadingText="Submitting…" disabled={submitting} leadingIcon={<Send aria-hidden />}>
                Submit for review
              </Button>
            )}

            {/*
              * Taking it down, which a host could not do at all.
              *
              * Unpublish is a pause: off search, no new bookings, everyone
              * already booked keeps their stay. Archive is the permanent
              * one, and the database refuses it while a confirmed booking
              * remains — a guest who has paid must not have their
              * reservation vanish.
              *
              * No delete. The bookings, payments and reviews hanging off a
              * listing are other people's records too.
              */}
            {property.status === "published" && (
              <Button
                size="sm"
                variant="secondary"
                disabled={statusPending}
                onClick={() => changeStatus("unpublished")}
                leadingIcon={<EyeOff aria-hidden />}
              >
                {statusPending ? "Working…" : "Unpublish"}
              </Button>
            )}

            {property.status === "unpublished" && (
              <>
                <Button
                  size="sm"
                  disabled={statusPending}
                  onClick={() => changeStatus("published")}
                  leadingIcon={<Eye aria-hidden />}
                >
                  {statusPending ? "Working…" : "Publish again"}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-danger-fg"
                  disabled={statusPending}
                  onClick={() => changeStatus("archived")}
                  leadingIcon={<Archive aria-hidden />}
                >
                  Archive
                </Button>
              </>
            )}
          </div>
        </div>

        {/* -------------------------------------------- moderation feedback */}
        {property.status === "changes_requested" && property.moderationNotes && (
          <div className="border-t border-border-subtle bg-warning-bg p-4">
            <p className="mb-2 flex items-center gap-2 text-body font-semibold text-warning-fg">
              <AlertTriangle className="size-4" aria-hidden />
              Changes requested by our review team
            </p>
            <ul className="space-y-1.5">
              {property.moderationNotes.map((note) => (
                <li key={note.reason} className="text-body-sm text-warning-fg">
                  <strong>{note.reason}:</strong> {note.detail}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* ------------------------------------------------------- readiness */}
        {property.status !== "published" && (
          <div className="border-t border-border-subtle p-4">
            <div className="mb-2 flex items-center justify-between gap-3">
              <span className="text-body-sm text-fg-muted">
                Ready to publish — {done} of {checks.length}
              </span>
              <span className="text-body-sm font-semibold text-fg tnum">
                {Math.round((done / checks.length) * 100)}%
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-bg-muted">
              <div
                className={cn(
                  "h-full rounded-full transition-[width] duration-500",
                  ready ? "bg-success" : "bg-brand",
                )}
                style={{ width: `${(done / checks.length) * 100}%` }}
              />
            </div>
            <ul className="mt-3 flex flex-wrap gap-2">
              {checks.map((check) => (
                <li key={check.label}>
                  <button
                    type="button"
                    onClick={() => setTab(check.tab)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-body-sm transition-colors",
                      check.ok
                        ? "border-success/30 bg-success-bg text-success-fg"
                        : "border-warning/40 bg-warning-bg text-warning-fg hover:brightness-95",
                    )}
                  >
                    {check.ok ? <Check className="size-3" aria-hidden /> : <X className="size-3" aria-hidden />}
                    {check.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      {/* -------------------------------------------------------------- tabs */}
      <div className="border-b border-border">
        <nav className="scrollbar-none -mb-px flex gap-1 overflow-x-auto" aria-label="Listing sections">
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              aria-current={tab === t.key ? "page" : undefined}
              className={
                tab === t.key
                  ? "shrink-0 border-b-2 border-brand px-4 py-3 text-body font-semibold text-brand"
                  : "shrink-0 border-b-2 border-transparent px-4 py-3 text-body text-fg-muted transition-colors hover:border-border-strong hover:text-fg"
              }
            >
              {t.label}
            </button>
          ))}
        </nav>
      </div>

      {/* ------------------------------------------------------------ basics */}
      {tab === "basics" && (
        <Card>
          <CardHeader title="Title and description" description="What guests read before booking." />
          <div className="space-y-5 px-5 pb-5">
            <Field label="Property type" htmlFor="propertyType" required>
              <Select value={form.propertyType} onChange={(e) => set("propertyType", e.target.value)}>
                {PROPERTY_TYPES.map((t) => (
                  <option key={t.key} value={t.key}>{t.label}</option>
                ))}
              </Select>
            </Field>

            <Field
              label="Listing title"
              htmlFor="title"
              required
              hint="Up to 90 characters. Lead with what's distinctive, not with adjectives."
            >
              <Input value={form.title} maxLength={90} onChange={(e) => set("title", e.target.value)} />
            </Field>

            <Field label="One-line summary" htmlFor="summary" required hint="Shown under the title in search results.">
              <Textarea value={form.summary} maxLength={220} rows={2} onChange={(e) => set("summary", e.target.value)} />
            </Field>

            <div>
              <Field
                label="Full description"
                htmlFor="description"
                required
                hint="At least 200 characters. Cover the layout, what's included, and anything a guest would be annoyed to discover on arrival."
              >
                <Textarea value={form.description} rows={10} onChange={(e) => set("description", e.target.value)} />
              </Field>
              <p
                className={cn(
                  "mt-1.5 text-right text-caption tnum",
                  form.description.length < 200 ? "text-warning-fg" : "text-fg-subtle",
                )}
              >
                {form.description.length} characters
                {form.description.length < 200 && ` · ${200 - form.description.length} more needed`}
              </p>
            </div>

            <Field label="The neighbourhood" htmlFor="neighbourhood" hint="What's within walking distance.">
              <Textarea value={form.neighbourhood} rows={3} onChange={(e) => set("neighbourhood", e.target.value)} />
            </Field>

            <Field label="Getting around" htmlFor="gettingAround" hint="Airport times, parking, whether a car is needed.">
              <Textarea value={form.gettingAround} rows={3} onChange={(e) => set("gettingAround", e.target.value)} />
            </Field>
          </div>
        </Card>
      )}

      {/* ---------------------------------------------------------- location */}
      {tab === "location" && (
        <div className="space-y-6">
          <Alert tone="info" icon={MapPin}>
            Guests see an approximate area until they book. The exact address is released 48 hours
            before check-in.
          </Alert>

          <Card>
            <CardHeader title="Address" />
            <div className="space-y-5 px-5 pb-5">
              <Field label="Street address" htmlFor="addressLine1" required>
                <Input value={form.addressLine1} onChange={(e) => set("addressLine1", e.target.value)} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="City" htmlFor="city" required>
                  <Input value={form.city} onChange={(e) => set("city", e.target.value)} />
                </Field>
                <Field label="Postal code" htmlFor="postalCode">
                  <Input value={form.postalCode} onChange={(e) => set("postalCode", e.target.value)} />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Latitude" htmlFor="lat">
                  <Input type="number" step="0.0001" value={form.lat} onChange={(e) => set("lat", Number(e.target.value))} />
                </Field>
                <Field label="Longitude" htmlFor="lng">
                  <Input type="number" step="0.0001" value={form.lng} onChange={(e) => set("lng", Number(e.target.value))} />
                </Field>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* ------------------------------------------------------------- rooms */}
      {tab === "rooms" && (
        <Card>
          <CardHeader
            title="Rooms and capacity"
            description={`${property.units.length} room type${property.units.length === 1 ? "" : "s"} · ${property.units.reduce((n, u) => n + u.instanceCount, 0)} bookable rooms`}
          />
          <div className="divide-y divide-border-subtle px-5 pb-5">
            {property.units.map((unit) => (
              <div key={unit.id} className="py-4 first:pt-0">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-body font-semibold text-fg">{unit.name}</p>
                    <p className="text-body-sm text-fg-muted tnum">
                      Sleeps {unit.maxOccupancy} · {unit.bedrooms || "studio"}
                      {unit.bedrooms ? ` bedroom${unit.bedrooms === 1 ? "" : "s"}` : ""} ·{" "}
                      {unit.bathrooms} bathroom{unit.bathrooms === 1 ? "" : "s"}
                      {unit.sizeSqm ? ` · ${unit.sizeSqm} m²` : ""}
                    </p>
                    <p className="mt-1 text-body-sm text-fg-subtle">
                      {unit.bedConfiguration
                        .flatMap((r) => r.beds.map((b) => `${b.count} ${b.type}`))
                        .join(", ")}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-body font-semibold text-fg tnum">
                      {formatMoney(unit.baseNightlyMinor, property.currency)}
                    </p>
                    <Badge tone="neutral" size="sm" className="mt-1">
                      {unit.instanceCount} room{unit.instanceCount === 1 ? "" : "s"}
                    </Badge>
                  </div>
                </div>
                <Button size="sm" variant="secondary" className="mt-3" asChild>
                  <Link href={`/host/listings/${property.id}/units/${unit.id}`}>Edit this room type</Link>
                </Button>
              </div>
            ))}
          </div>
          <div className="border-t border-border-subtle p-4">
            <Button variant="secondary" size="sm" asChild>
              <Link href={`/host/listings/${property.id}/units/new`}>Add a room type</Link>
            </Button>
          </div>
        </Card>
      )}

      {/* --------------------------------------------------------- amenities */}
      {tab === "amenities" && (
        <div className="space-y-5">
          <p className="text-body-sm text-fg-muted tnum">
            {form.amenities.length} selected. Be accurate rather than generous — over-claiming here
            is the number one cause of bad reviews.
          </p>

          {AMENITY_GROUPS.map((group) => {
            const items = AMENITIES.filter((a) => a.group === group.key);
            if (!items.length) return null;
            return (
              <Card key={group.key}>
                <div className="p-5">
                  <h3 className="mb-3 text-h3">{group.label}</h3>
                  <div className="flex flex-wrap gap-2">
                    {items.map((a) => {
                      const selected = form.amenities.includes(a.key);
                      return (
                        <button
                          key={a.key}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            set(
                              "amenities",
                              selected
                                ? form.amenities.filter((k) => k !== a.key)
                                : [...form.amenities, a.key],
                            )
                          }
                          className={cn(
                            "rounded-full border px-3.5 py-2 text-body-sm font-medium transition-colors",
                            selected
                              ? "border-brand bg-brand text-brand-fg"
                              : "border-border bg-surface text-fg hover:border-border-strong hover:bg-bg-subtle",
                          )}
                        >
                          {selected && <Check className="mr-1 inline size-3.5" aria-hidden />}
                          {a.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* ------------------------------------------------------------ photos */}
      {tab === "photos" && (
        <div className="space-y-5">
          <Alert tone="info" icon={Info}>
            We strip location data from every upload. Without that, a phone photo can reveal the
            exact address of your home. The first photo leads the listing in search.
          </Alert>

          {/*
            The real uploader.

            What was here before was a static grid over the fixture photos with
            a decorative drop zone — no file input, no upload, nothing written.
            The files now go straight from the browser to Supabase Storage,
            because a Server Action's default 1MB body cannot carry a 10MB
            photograph.
          */}
          {/*
            `photos` still arrives from the fixture layer, which carries no
            storage path and no cover flag — the first photo is the cover by
            convention there. Mapped rather than invented: a made-up
            storagePath would produce a Remove button that deletes nothing.
            This resolves itself when this route moves to @/server/queries.
          */}
          <PhotoUploader
            propertyId={property.id}
            initialPhotos={photos.map((photo, index) => ({
              id: photo.id,
              storagePath: "",
              url: photo.url,
              altText: photo.alt ?? "",
              isCover: index === 0,
            }))}
          />
        </div>
      )}

      {tab === "pricing" && (
        <div className="space-y-5">
          <Card>
            <CardHeader
              title="Rates by room type"
              description="Per-night overrides and seasonal rules live on the calendar."
            />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-left">
                <caption className="sr-only">Nightly rates</caption>
                <thead className="border-y border-border-subtle bg-bg-subtle">
                  <tr className="text-caption uppercase tracking-wide text-fg-subtle">
                    <th scope="col" className="px-5 py-2.5 font-semibold">Room type</th>
                    <th scope="col" className="px-5 py-2.5 text-right font-semibold">Base</th>
                    <th scope="col" className="px-5 py-2.5 text-right font-semibold">Weekend</th>
                    <th scope="col" className="px-5 py-2.5 text-right font-semibold">Cleaning</th>
                    <th scope="col" className="px-5 py-2.5 text-right font-semibold">You receive</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {property.units.map((unit) => {
                    const commission = Math.round(
                      (unit.baseNightlyMinor * property.commissionRateBps) / 10_000,
                    );
                    return (
                      <tr key={unit.id}>
                        <th scope="row" className="px-5 py-3 text-body-sm font-medium text-fg">
                          {unit.name}
                        </th>
                        <td className="px-5 py-3 text-right">
                          <Input
                            type="number"
                            inputMode="decimal"
                            min={1}
                            value={form.baseNightly}
                            onChange={(e) => set("baseNightly", Number(e.target.value))}
                            className="w-28 text-right"
                            aria-label={`Nightly rate for ${unit.name}`}
                          />
                        </td>
                        <td className="px-5 py-3 text-right text-body-sm text-fg-muted tnum">
                          {unit.weekendNightlyMinor
                            ? formatMoney(unit.weekendNightlyMinor, property.currency)
                            : "—"}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <Input
                            type="number"
                            inputMode="decimal"
                            min={0}
                            value={form.cleaningFee}
                            onChange={(e) => set("cleaningFee", Number(e.target.value))}
                            className="w-28 text-right"
                            aria-label={`Cleaning fee for ${unit.name}`}
                          />
                        </td>
                        <td className="px-5 py-3 text-right text-body-sm font-semibold text-success-fg tnum">
                          {formatMoney(unit.baseNightlyMinor - commission, property.currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="border-t border-border-subtle p-4">
              <p className="text-body-sm text-fg-muted">
                Commission is {property.commissionRateBps / 100}% of the accommodation total. Guests
                also pay a service fee on top, which does not come out of your rate.
              </p>
              <Button variant="secondary" size="sm" className="mt-3" asChild>
                <Link href={`/host/calendar?property=${property.id}`}>Open calendar for per-night rates</Link>
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* ------------------------------------------------------------- rules */}
      {tab === "rules" && (
        <div className="space-y-5">
          <Card>
            <CardHeader title="Booking rules" />
            <div className="space-y-5 px-5 pb-5">
              <Field label="How bookings work" htmlFor="bookingMode" required>
                <Select
                  value={form.bookingMode}
                  onChange={(e) => set("bookingMode", e.target.value as Property["bookingMode"])}
                >
                  <option value="instant">Instant book — guests book without waiting</option>
                  <option value="request">Request to book — you approve each one</option>
                </Select>
              </Field>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Minimum nights" htmlFor="minNights" required>
                  <Input
                    type="number"
                    min={1}
                    value={form.minNights}
                    onChange={(e) => set("minNights", Number(e.target.value))}
                  />
                </Field>
                <Field label="Maximum nights" htmlFor="maxNights" required>
                  <Input
                    type="number"
                    min={1}
                    value={form.maxNights}
                    onChange={(e) => set("maxNights", Number(e.target.value))}
                  />
                </Field>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Check-in from" htmlFor="checkInFrom" required>
                  <Input type="time" value={form.checkInFrom} onChange={(e) => set("checkInFrom", e.target.value)} />
                </Field>
                <Field label="Check-out by" htmlFor="checkOutBy" required>
                  <Input type="time" value={form.checkOutBy} onChange={(e) => set("checkOutBy", e.target.value)} />
                </Field>
              </div>

              <Field label="Cancellation policy" htmlFor="cancellationTier" required>
                <Select
                  value={form.cancellationTier}
                  onChange={(e) => set("cancellationTier", e.target.value)}
                >
                  {(["flexible", "moderate", "firm", "strict"] as const).map((tier) => (
                    <option key={tier} value={tier}>
                      {CANCELLATION_POLICIES[tier].label} — {CANCELLATION_POLICIES[tier].summary}
                    </option>
                  ))}
                </Select>
              </Field>

              <Alert tone="info" icon={Info}>
                Changing the cancellation policy only affects <strong>new</strong> bookings. Existing
                guests keep the terms they booked under.
              </Alert>
            </div>
          </Card>

          <Card>
            <CardHeader title="House rules" description="Shown prominently on the listing, before anyone books." />
            <div className="space-y-4 px-5 pb-5">
              <Switch
                checked={form.pets}
                onCheckedChange={(v) => set("pets", v === true)}
                label="Pets allowed"
                description="You can still charge a pet fee and ask to be told in advance."
              />
              <Switch
                checked={form.smoking}
                onCheckedChange={(v) => set("smoking", v === true)}
                label="Smoking allowed"
              />
              <Switch
                checked={form.parties}
                onCheckedChange={(v) => set("parties", v === true)}
                label="Parties and events allowed"
                description="Most hosts leave this off and approve exceptions by message."
              />
            </div>
          </Card>
        </div>
      )}

      {/* ----------------------------------------------------------- actions */}
      <div className="flex flex-wrap items-center gap-3 border-t border-border pt-5">
        <Button onClick={save} loading={saving} loadingText="Saving…" disabled={!dirty} leadingIcon={<Save aria-hidden />}>
          Save changes
        </Button>
        {dirty ? (
          <p className="text-body-sm text-fg-muted">You have unsaved changes.</p>
        ) : (
          <p className="text-body-sm text-fg-subtle">Everything saved.</p>
        )}
      </div>
    </div>
  );
}
