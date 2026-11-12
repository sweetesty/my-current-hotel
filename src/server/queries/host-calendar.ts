import "server-only";

import { createClient } from "@/lib/supabase/server";
import { describeDbError } from "@/lib/db-error";
import type { NightState } from "@/lib/availability";

/**
 * The real state of every night, per unit.
 *
 * The host calendar drew its grid from the unit's base price and a set of
 * blocks derived deterministically from the property id — a fixture. So it
 * showed every night available, at one rate, regardless of what was sold or
 * what the host had closed. A host checking whether next weekend was free
 * was reading a pattern, not their business.
 */

export type UnitNights = Record<string, Record<string, NightState>>;

/** How far ahead to load. Six months covers the grid plus comfortable paging. */
const HORIZON_DAYS = 190;

export async function getHostCalendar(unitIds: string[]): Promise<UnitNights> {
  if (unitIds.length === 0) return {};

  const supabase = await createClient();

  const from = new Date();
  const to = new Date(from.getTime() + HORIZON_DAYS * 86_400_000);

  const iso = (d: Date) => d.toISOString().slice(0, 10);

  const out: UnitNights = {};

  /**
   * One call per unit, in parallel.
   *
   * host_calendar is per-unit by design — it checks that the caller owns the
   * property this unit belongs to, and an ownership check that takes a list
   * is an ownership check with a loophole in it.
   */
  await Promise.all(
    unitIds.map(async (unitId) => {
      const { data, error } = await supabase.rpc("host_calendar", {
        p_unit_id: unitId,
        p_from: iso(from),
        p_to: iso(to),
      });

      if (error) {
        console.error(`getHostCalendar(${unitId}):`, describeDbError(error));
        return;
      }

      const nights: Record<string, NightState> = {};

      /* eslint-disable @typescript-eslint/no-explicit-any */
      for (const row of (data ?? []) as any[]) {
        nights[row.date as string] = {
          isAvailable: Boolean(row.is_available),
          nightlyMinor: Number(row.nightly_minor ?? 0),
          bookedCount: Number(row.booked_count ?? 0),
          totalInstances: Number(row.total_instances ?? 0),
          note: (row.note as string | null) ?? null,
        };
      }

      out[unitId] = nights;
    }),
  );

  return out;
}
