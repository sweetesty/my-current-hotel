import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";

/**
 * Availability, asked of the database.
 *
 * The previous implementation lived in src/lib/availability.ts and never
 * reached Postgres at all. It looked the property up in the fixture map and,
 * failing that, generated blocks from a seeded RNG — so a listing's calendar
 * showed an "Owner stay" that no host had created, and a real listing showed
 * no blocks whatever. See 0043 for the full account.
 *
 * Everything here resolves through two SECURITY DEFINER functions that return
 * counts and dates, never booking rows. A guest learns that a room is taken
 * without learning who took it.
 */

export type UnitAvailability = {
  available: boolean;
  instancesLeft: number;
  totalInstances: number;
};

/**
 * Free instances of one unit over one stay.
 *
 * `rooms` is compared against what is left rather than assumed to be 1: a
 * family booking three rooms in a unit with two free is not available, and
 * discovering that at the payment step is exactly the failure that was
 * reported.
 */
export const getUnitAvailability = cache(
  async (
    unitId: string,
    checkIn: string,
    checkOut: string,
    rooms = 1,
  ): Promise<UnitAvailability> => {
    const supabase = await createClient();

    const { data, error } = await supabase
      .rpc("unit_availability", {
        p_unit_id: unitId,
        p_check_in: checkIn,
        p_check_out: checkOut,
      })
      .maybeSingle();

    if (error) {
      /**
       * Fail closed.
       *
       * An unavailable room that is actually free costs a booking. A room sold
       * twice because a lookup errored costs a guest their arrival, and the
       * exclusion constraint would reject the second one anyway — after the
       * guest had paid.
       */
      console.error("getUnitAvailability:", error.message);
      return { available: false, instancesLeft: 0, totalInstances: 0 };
    }

    const row = data as { instances_left: number; total_instances: number } | null;
    const instancesLeft = row?.instances_left ?? 0;
    const totalInstances = row?.total_instances ?? 0;

    return {
      available: instancesLeft >= rooms && rooms > 0,
      instancesLeft,
      totalInstances,
    };
  },
);

/**
 * Dates on which every instance of a unit is taken — what the picker greys out.
 *
 * Returned as ISO `YYYY-MM-DD` strings because that is what the calendar
 * compares against, and because a Date would be re-interpreted in the
 * browser's timezone and could shade the wrong night.
 */
export const getUnitBlockedDates = cache(
  async (unitId: string, from: string, to: string, rooms = 1): Promise<string[]> => {
    const supabase = await createClient();

    const { data, error } = await supabase.rpc("unit_blocked_dates", {
      p_unit_id: unitId,
      p_from: from,
      p_to: to,
      // How many rooms this guest wants. A night with one room left is not
      // available to a party needing three, and showing it as free means a
      // refusal at checkout after they have chosen everything.
      p_rooms: rooms,
    });

    if (error) {
      /**
       * Here the safe direction is the opposite one: shading nothing leaves a
       * taken date clickable, and the booking is still refused by the server.
       * Shading everything on a transient error would make a healthy listing
       * look fully booked.
       */
      console.error("getUnitBlockedDates:", error.message);
      return [];
    }

    /**
     * A `setof date` arrives as a bare array of ISO strings. The object form
     * is tolerated because PostgREST wraps scalar returns differently across
     * versions, and a shape change here would silently shade nothing rather
     * than fail loudly.
     */
    const rows = (data ?? []) as unknown as (string | { unit_blocked_dates: string })[];
    return rows.map((d) => (typeof d === "string" ? d : d.unit_blocked_dates));
  },
);

/** Blocked dates for every unit of a property, keyed by unit id. */
export async function getPropertyBlockedDates(
  unitIds: string[],
  from: string,
  to: string,
): Promise<Record<string, string[]>> {
  const entries = await Promise.all(
    unitIds.map(async (id) => [id, await getUnitBlockedDates(id, from, to)] as const),
  );
  return Object.fromEntries(entries);
}
