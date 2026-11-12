"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";
import { describeDbError } from "@/lib/db-error";

/**
 * Writing the host calendar.
 *
 * Every button on the availability calendar used to call a local function
 * that cleared the selection and showed "applied to N nights". Nothing was
 * stored. A host who closed a fortnight for maintenance was told it had
 * worked and went on taking bookings for those nights.
 *
 * Runs as the CALLER. set_calendar_nights checks that the signed-in user owns
 * the property this unit belongs to, and that check only means something if
 * this action cannot escalate past it.
 */

const Input = z
  .object({
    unitId: z.uuid(),
    // ISO dates, as the calendar grid keys them.
    dates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).min(1).max(400),
    available: z.boolean().optional(),
    /** Major units from the form; converted to minor before it goes near the DB. */
    nightly: z.number().positive().optional(),
    minNights: z.number().int().min(1).max(365).optional(),
    note: z.string().max(200).optional(),
  })
  .refine(
    (v) => v.available !== undefined || v.nightly !== undefined || v.minNights !== undefined,
    { message: "Nothing to change" },
  );

export type CalendarResult = { ok: true; nights: number } | { ok: false; error: string };

export async function setCalendarNightsAction(
  input: z.input<typeof Input>,
): Promise<CalendarResult> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check that and try again." };
  }

  const supabase = await createClient();

  const { data, error } = await supabase.rpc("set_calendar_nights", {
    p_unit_id: parsed.data.unitId,
    p_dates: parsed.data.dates,
    p_available: parsed.data.available,
    // Major → minor here, in one place. Letting the client send minor units
    // would mean trusting a number that decides what guests are charged.
    p_nightly_minor: parsed.data.nightly === undefined
      ? undefined
      : Math.round(parsed.data.nightly * 100),
    p_min_nights: parsed.data.minNights,
    p_note: parsed.data.note?.trim() || undefined,
  });

  if (error) {
    console.error("setCalendarNightsAction:", describeDbError(error));

    if (error.message.includes("insufficient_privilege")) {
      return { ok: false, error: "That listing is not yours." };
    }
    return { ok: false, error: describeDbError(error) };
  }

  revalidatePath("/host/calendar");

  return { ok: true, nights: Number(data ?? 0) };
}
