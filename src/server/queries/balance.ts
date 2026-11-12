import "server-only";

import { cache } from "react";

import { describeDbError } from "@/lib/db-error";
import { createClient } from "@/lib/supabase/server";

/**
 * What a guest still owes on one booking.
 *
 * Asked of the database rather than worked out here, because the same figure
 * decides what /api/payments/initialize is allowed to charge. Two
 * implementations of "what is owed" — one for display, one for charging —
 * would eventually disagree, and the disagreement would show up as a guest
 * being charged something other than the number they were shown.
 *
 * RLS is enforced inside the function by an explicit party check, so this is
 * safe to call with the caller's own client.
 */
export const getBalanceDue = cache(async (bookingRef: string): Promise<number> => {
  const supabase = await createClient();

  const { data, error } = await supabase.rpc("booking_balance_due", {
    p_booking_ref: bookingRef,
  });

  if (error) {
    console.error("getBalanceDue:", describeDbError(error));
    return 0;
  }

  return Number(data ?? 0);
});
