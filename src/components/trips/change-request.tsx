"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/form";
import { formatMoney, type CurrencyCode } from "@/lib/format";
import { requestBookingChangeAction } from "@/server/actions/change-request";

/**
 * Change request form.
 *
 * Validation here is a courtesy, not a control: the server re-checks
 * availability, occupancy and the date ordering before the host ever sees the
 * request. Anything enforced only in this file is enforced nowhere.
 */
export function ChangeRequestForm({
  bookingRef,
  checkIn,
  checkOut,
  adults,
  children,
  maxOccupancy,
  currency,
}: {
  bookingRef: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  maxOccupancy: number;
  /** Needed to state the price difference in the right currency. */
  currency: CurrencyCode;
}) {
  const router = useRouter();

  const [form, setForm] = React.useState({
    checkIn,
    checkOut,
    adults: String(adults),
    children: String(children),
    message: "",
  });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [sending, setSending] = React.useState(false);

  const Schema = React.useMemo(
    () =>
      z
        .object({
          checkIn: z.string().min(1, "Choose a check-in date"),
          checkOut: z.string().min(1, "Choose a check-out date"),
          adults: z.coerce.number().int().min(1, "At least one adult"),
          children: z.coerce.number().int().min(0),
          message: z.string().trim().max(1000).optional(),
        })
        .refine((v) => v.checkOut > v.checkIn, {
          message: "Check-out has to be after check-in",
          path: ["checkOut"],
        })
        .refine((v) => v.adults + v.children <= maxOccupancy, {
          message: `This unit sleeps ${maxOccupancy}`,
          path: ["adults"],
        }),
    [maxOccupancy],
  );

  const unchanged =
    form.checkIn === checkIn &&
    form.checkOut === checkOut &&
    Number(form.adults) === adults &&
    Number(form.children) === children;

  async function submit(e: React.FormEvent) {
    e.preventDefault();

    const parsed = Schema.safeParse(form);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] = issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    setSending(true);

    const result = await requestBookingChangeAction({
      bookingRef,
      checkIn: parsed.data.checkIn,
      checkOut: parsed.data.checkOut,
      adults: parsed.data.adults,
      children: parsed.data.children,
      message: parsed.data.message,
    });

    setSending(false);

    if (!result.ok) {
      toast.error("Not sent", { description: result.error });
      return;
    }

    /**
     * Tell them the price consequence now, not when the host accepts.
     *
     * The new dates are re-quoted when the request is made, so the figure is
     * already known. A guest discovering a balance only after their host has
     * agreed has been led into a decision they did not have the facts for.
     */
    const delta = result.deltaMinor;
    toast.success("Change requested", {
      description:
        delta > 0
          ? `The host has been notified. These dates cost ${formatMoney(delta, currency)} more — payable if they accept.`
          : delta < 0
            ? `The host has been notified. These dates cost ${formatMoney(-delta, currency)} less, refunded if they accept.`
            : "The host has been notified. Your current dates stay held until they respond.",
    });
    router.push(`/trips/${bookingRef}`);
    router.refresh();
  }

  // Today, so the date inputs cannot offer the past. Computed at render on the
  // client only — doing it during SSR would bake a build-time date into the
  // markup and mismatch on hydration.
  const [today, setToday] = React.useState("");
  React.useEffect(() => setToday(new Date().toISOString().slice(0, 10)), []);

  return (
    <Card>
      <CardHeader title="What would you like to change?" />
      <form onSubmit={submit} className="space-y-5 p-5 pt-0" noValidate>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="New check-in" htmlFor="checkIn" required error={errors.checkIn}>
            <Input
              id="checkIn"
              type="date"
              min={today || undefined}
              value={form.checkIn}
              onChange={(e) => setForm((f) => ({ ...f, checkIn: e.target.value }))}
            />
          </Field>
          <Field label="New check-out" htmlFor="checkOut" required error={errors.checkOut}>
            <Input
              id="checkOut"
              type="date"
              min={form.checkIn || today || undefined}
              value={form.checkOut}
              onChange={(e) => setForm((f) => ({ ...f, checkOut: e.target.value }))}
            />
          </Field>
          <Field
            label="Adults"
            htmlFor="adults"
            required
            hint={`This unit sleeps ${maxOccupancy} in total.`}
            error={errors.adults}
          >
            <Input
              id="adults"
              type="number"
              min={1}
              value={form.adults}
              onChange={(e) => setForm((f) => ({ ...f, adults: e.target.value }))}
            />
          </Field>
          <Field label="Children" htmlFor="children" error={errors.children}>
            <Input
              id="children"
              type="number"
              min={0}
              value={form.children}
              onChange={(e) => setForm((f) => ({ ...f, children: e.target.value }))}
            />
          </Field>
        </div>

        <Field
          label="Message to the host"
          htmlFor="message"
          hint="Optional, but a reason makes acceptance much more likely."
          error={errors.message}
        >
          <Textarea
            id="message"
            rows={3}
            value={form.message}
            onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
            placeholder="Our flight moved to the 14th — could we shift by one night?"
          />
        </Field>

        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={sending} loadingText="Sending…" disabled={unchanged}>
            {unchanged ? "Change something first" : "Send request"}
          </Button>
          <Button type="button" variant="ghost" onClick={() => router.back()}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}
