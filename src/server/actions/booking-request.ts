"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";
import { describeDbError } from "@/lib/db-error";
import { dispatchNotificationsNow } from "@/server/notifications/dispatch-now";

/**
 * A host answering a request to book.
 *
 * The host screen had "Accept request" and "Decline" as buttons with no
 * handler at all — and no function behind them to call. A guest could send a
 * request and nobody could ever answer it.
 *
 * Runs as the CALLER, not the service role: decide_booking_request checks
 * that the signed-in user is this booking's host, and that check is worth
 * nothing if this process can bypass it by escalating first.
 */

const Input = z.object({
  bookingRef: z.string().regex(/^MCH-[A-Z0-9]{3}-[A-Z0-9]{4}$/, "Invalid booking reference"),
  accept: z.boolean(),
  note: z.string().max(500).optional(),
});

export type DecideRequestResult =
  | { ok: true; accepted: boolean; message: string }
  | { ok: false; error: string };

export async function decideBookingRequestAction(
  input: z.input<typeof Input>,
): Promise<DecideRequestResult> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "That request is not valid." };
  }

  const supabase = await createClient();

  const { error } = await supabase.rpc("decide_booking_request", {
    p_booking_ref: parsed.data.bookingRef,
    p_accept: parsed.data.accept,
    p_note: parsed.data.note?.trim() || undefined,
  });

  if (error) {
    console.error("decideBookingRequestAction:", describeDbError(error));

    /**
     * The two cases a host can act on are named; everything else is reported
     * as-is rather than flattened into "something went wrong", which tells a
     * host nothing about whether to try again.
     */
    if (error.message.includes("not awaiting a host decision")) {
      return {
        ok: false,
        error: "This request has already been answered or has expired.",
      };
    }
    if (error.message.includes("insufficient_privilege")) {
      return { ok: false, error: "This is not your reservation." };
    }

    return { ok: false, error: describeDbError(error) };
  }

  // The guest is waiting on this answer — send it now rather than on the next
  // sweep.
  await dispatchNotificationsNow();

  revalidatePath("/host/reservations");
  revalidatePath(`/host/reservations/${parsed.data.bookingRef}`);
  revalidatePath(`/trips/${parsed.data.bookingRef}`);

  return {
    ok: true,
    accepted: parsed.data.accept,
    message: parsed.data.accept
      ? "Accepted. The guest has 24 hours to pay — the dates stay held until then."
      : "Declined. The guest has been told, and the dates are free again.",
  };
}
