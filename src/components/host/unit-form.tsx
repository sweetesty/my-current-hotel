"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Info } from "lucide-react";
import { toast } from "sonner";
import { addUnitAction, updateUnitAction } from "@/server/actions/unit";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { CURRENCIES, type CurrencyCode } from "@/lib/format";

/**
 * Create or edit a room type.
 *
 * Money is entered in MAJOR units because that is how a host thinks about a
 * rate, and converted to minor units on submit. Every stored amount is an
 * integer of minor units — a float naira is how rounding errors get into a
 * ledger that has to balance.
 */

const UnitSchema = z.object({
  name: z.string().trim().min(2, "Give this room type a name"),
  unitType: z.enum(["entire_place", "private_room", "shared_bed"]),
  maxAdults: z.coerce.number().int().min(1, "At least one adult"),
  maxChildren: z.coerce.number().int().min(0),
  bedrooms: z.coerce.number().int().min(0),
  beds: z.coerce.number().int().min(1, "At least one bed"),
  bathrooms: z.coerce.number().min(0.5, "At least half a bathroom"),
  instanceCount: z.coerce.number().int().min(1, "At least one room of this type"),
  baseNightly: z.coerce.number().positive("Enter a nightly rate"),
  cleaningFee: z.coerce.number().min(0),
  sizeSqm: z.coerce.number().min(0).optional(),
  description: z.string().trim().max(600).optional(),
});

const UNIT_TYPES = [
  { value: "entire_place", label: "Entire place — the guest has the whole unit" },
  { value: "private_room", label: "Private room — own room, shared common areas" },
  { value: "shared_bed", label: "Shared room — a bed in a shared room" },
] as const;

export function UnitForm({
  propertyId,
  currency,
  /**
   * Present when editing. The form is otherwise identical — the fields are
   * the same, and duplicating it for edit would mean two places to keep a
   * validation rule in step.
   */
  unit,
  roomUsage,
}: {
  propertyId: string;
  currency: CurrencyCode;
  unit?: {
    id: string;
    name: string;
    unitType: string;
    maxAdults: number;
    maxChildren: number;
    bedrooms: number;
    beds: number;
    bathrooms: number;
    instanceCount: number;
    baseNightlyMinor: number;
    cleaningFeeMinor: number;
    sizeSqm?: number | null;
  };
  /** Rooms that cannot be removed because somebody has booked them. */
  roomUsage?: { total: number; booked: number } | null;
}) {
  const editing = Boolean(unit);
  const router = useRouter();
  const symbol = CURRENCIES[currency]?.symbol ?? "";

  const [form, setForm] = React.useState({
    name: unit?.name ?? "",
    unitType: unit?.unitType ?? "entire_place",
    maxAdults: String(unit?.maxAdults ?? 2),
    maxChildren: String(unit?.maxChildren ?? 0),
    bedrooms: String(unit?.bedrooms ?? 1),
    beds: String(unit?.beds ?? 1),
    bathrooms: String(unit?.bathrooms ?? 1),
    instanceCount: String(unit?.instanceCount ?? 1),
    // Minor → major for display. The host thinks in naira, not kobo.
    baseNightly: unit ? String(unit.baseNightlyMinor / 100) : "",
    cleaningFee: String((unit?.cleaningFeeMinor ?? 0) / 100),
    sizeSqm: unit?.sizeSqm ? String(unit.sizeSqm) : "",
    description: "",
  });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);

  function set<K extends keyof typeof form>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();

    const parsed = UnitSchema.safeParse({
      ...form,
      sizeSqm: form.sizeSqm === "" ? undefined : form.sizeSqm,
    });

    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] = issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    setSaving(true);

    // Major → minor at the boundary. Math.round, not truncation: 4500.005
    // must not silently become 4500.00.
    const payload = {
      name: parsed.data.name,
      unitType: parsed.data.unitType,
      maxAdults: parsed.data.maxAdults,
      maxChildren: parsed.data.maxChildren,
      bedrooms: parsed.data.bedrooms,
      beds: parsed.data.beds,
      bathrooms: parsed.data.bathrooms,
      instanceCount: parsed.data.instanceCount,
      baseNightly: Math.round(parsed.data.baseNightly * 100),
      cleaningFee: Math.round(parsed.data.cleaningFee * 100),
      sizeSqm: parsed.data.sizeSqm || undefined,
    };

    const result = unit
      ? await updateUnitAction(unit.id, payload)
      : await addUnitAction(propertyId, payload);

    setSaving(false);

    if (!result.ok) {
      toast.error(editing ? "Not saved" : "Not added", { description: result.error });
      return;
    }

    if (editing) {
      toast.success("Room type updated", {
        description:
          roomUsage && roomUsage.booked > 0 && parsed.data.instanceCount < roomUsage.total
            ? `Rooms with live bookings were kept — ${roomUsage.booked} of ${roomUsage.total} are booked.`
            : "Your changes are live.",
      });
      router.push(`/host/listings/${propertyId}`);
      router.refresh();
      return;
    }

    toast.success("Room type added", {
      // The physical rooms are created with the unit, so it is bookable as
      // soon as it exists. The old copy told hosts to go and do something
      // the calendar has no control over.
      description: `${parsed.data.instanceCount} room${parsed.data.instanceCount === 1 ? "" : "s"} of this type are now bookable.`,
    });
    router.push(`/host/listings/${propertyId}`);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <Alert tone="info" icon={Info} title="One entry per KIND of room">
        If you have eight identical doubles, that is one room type with a count of eight — not
        eight entries. The booking engine allocates a specific room at check-in, so guests never
        pick one and you never manage eight near-identical listings.
      </Alert>

      <Card>
        <CardHeader title="The room type" />
        <div className="space-y-5 p-5 pt-0">
          <Field label="Name" htmlFor="name" required hint="What a guest would recognise, e.g. “Garden double”." error={errors.name}>
            <Input id="name" value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Garden double" />
          </Field>

          <Field label="What the guest gets" htmlFor="unitType" required error={errors.unitType}>
            <Select id="unitType" value={form.unitType} onChange={(e) => set("unitType", e.target.value)}>
              {UNIT_TYPES.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </Select>
          </Field>

          <Field
            label="How many rooms of this type"
            htmlFor="instanceCount"
            required
            hint="Identical and interchangeable. Drives the “only N left” message guests see."
            error={errors.instanceCount}
          >
            <Input id="instanceCount" type="number" min={1} value={form.instanceCount} onChange={(e) => set("instanceCount", e.target.value)} />
          </Field>

          <Field label="Description" htmlFor="description" hint="Optional. What makes this room type different from your others." error={errors.description}>
            <Textarea id="description" rows={3} value={form.description} onChange={(e) => set("description", e.target.value)} />
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader title="Capacity" />
        <div className="grid gap-5 p-5 pt-0 sm:grid-cols-2">
          <Field label="Max adults" htmlFor="maxAdults" required error={errors.maxAdults}>
            <Input id="maxAdults" type="number" min={1} value={form.maxAdults} onChange={(e) => set("maxAdults", e.target.value)} />
          </Field>
          <Field label="Max children" htmlFor="maxChildren" error={errors.maxChildren}>
            <Input id="maxChildren" type="number" min={0} value={form.maxChildren} onChange={(e) => set("maxChildren", e.target.value)} />
          </Field>
          <Field label="Bedrooms" htmlFor="bedrooms" error={errors.bedrooms}>
            <Input id="bedrooms" type="number" min={0} value={form.bedrooms} onChange={(e) => set("bedrooms", e.target.value)} />
          </Field>
          <Field label="Beds" htmlFor="beds" required error={errors.beds}>
            <Input id="beds" type="number" min={1} value={form.beds} onChange={(e) => set("beds", e.target.value)} />
          </Field>
          <Field label="Bathrooms" htmlFor="bathrooms" required hint="0.5 for a WC without a shower." error={errors.bathrooms}>
            <Input id="bathrooms" type="number" min={0.5} step={0.5} value={form.bathrooms} onChange={(e) => set("bathrooms", e.target.value)} />
          </Field>
          <Field label="Size (m²)" htmlFor="sizeSqm" hint="Optional." error={errors.sizeSqm}>
            <Input id="sizeSqm" type="number" min={0} value={form.sizeSqm} onChange={(e) => set("sizeSqm", e.target.value)} />
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader title="Rates" description={`In ${currency}. Commission is deducted from your side; the guest sees a service fee on top.`} />
        <div className="grid gap-5 p-5 pt-0 sm:grid-cols-2">
          <Field label={`Nightly rate (${symbol})`} htmlFor="baseNightly" required error={errors.baseNightly}>
            <Input id="baseNightly" type="number" min={0} step="0.01" inputMode="decimal" value={form.baseNightly} onChange={(e) => set("baseNightly", e.target.value)} placeholder="45000" />
          </Field>
          <Field label={`Cleaning fee (${symbol})`} htmlFor="cleaningFee" hint="Charged once per stay, not per night." error={errors.cleaningFee}>
            <Input id="cleaningFee" type="number" min={0} step="0.01" inputMode="decimal" value={form.cleaningFee} onChange={(e) => set("cleaningFee", e.target.value)} />
          </Field>
        </div>
      </Card>

      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={saving} loadingText="Saving…">
          Add room type
        </Button>
        <Button type="button" variant="ghost" onClick={() => router.back()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
