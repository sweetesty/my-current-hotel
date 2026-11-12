import { BLOCKING_STATUSES, bookingsForProperty } from "@/lib/data/bookings";
import { propertiesById } from "@/lib/data/properties";
import type { Booking, Property, Unit } from "@/lib/data/types";
import { addDays, nightsBetween, parseDate, toISODate } from "@/lib/format";
import { seededRandom } from "@/lib/utils";

/**
 * Availability engine.
 *
 * In production this is server-only and reads from `bookings`, `unit_blocks`
 * and `unit_calendar`, with the final guarantee provided by a PostgreSQL
 * exclusion constraint (see docs/DATA-MODEL.md §6). The constraint — not this
 * code — is what makes double-booking impossible under concurrency. This module
 * exists to answer "can I show these dates as bookable?", not to authorise a
 * booking.
 */

export type DateRange = { checkIn: string; checkOut: string };

/** Half-open comparison: a stay ending on the day another begins does NOT overlap. */
export function rangesOverlap(a: DateRange, b: DateRange) {
  return a.checkIn < b.checkOut && b.checkIn < a.checkOut;
}

/* --------------------------------------------------------------- blocks */

export type Block = {
  unitId: string;
  checkIn: string;
  checkOut: string;
  reason: "booking" | "host_block" | "maintenance" | "ical";
  label?: string;
  bookingRef?: string;
};

/**
 * Host-applied blocks. Deterministically derived from the property id so the
 * calendar renders identically on server and client — no hydration mismatch.
 */
function syntheticBlocks(property: Property): Block[] {
  const blocks: Block[] = [];
  const today = new Date();

  property.units.forEach((unit, unitIndex) => {
    const seed = seededRandom(`${unit.id}-blocks`);
    const count = unit.instanceCount > 1 ? 1 : 2;

    for (let i = 0; i < count; i++) {
      const offset = Math.floor(seed * 40) + 12 + i * 33 + unitIndex * 5;
      const length = i === 0 ? 3 : 2;
      const start = addDays(today, offset);
      blocks.push({
        unitId: unit.id,
        checkIn: toISODate(start),
        checkOut: toISODate(addDays(start, length)),
        reason: i === 0 ? "host_block" : "maintenance",
        label: i === 0 ? "Owner stay" : "Deep clean & servicing",
      });
    }
  });

  return blocks;
}

const blockCache = new Map<string, Block[]>();

export function blocksForProperty(propertyId: string): Block[] {
  if (!blockCache.has(propertyId)) {
    const property = propertiesById[propertyId];
    blockCache.set(propertyId, property ? syntheticBlocks(property) : []);
  }
  return blockCache.get(propertyId)!;
}

/** Everything holding inventory for a unit: live bookings plus host blocks. */
export function unitBlocks(propertyId: string, unitId: string): Block[] {
  const fromBookings: Block[] = bookingsForProperty(propertyId)
    .filter((b) => b.unitId === unitId && BLOCKING_STATUSES.includes(b.status))
    .map((b) => ({
      unitId,
      checkIn: b.checkIn,
      checkOut: b.checkOut,
      reason: "booking" as const,
      label: b.instanceLabel,
      bookingRef: b.ref,
    }));

  return [...fromBookings, ...blocksForProperty(propertyId).filter((b) => b.unitId === unitId)];
}

/* --------------------------------------------------------- availability */

export type AvailabilityResult =
  | { available: true; instancesLeft: number; totalInstances: number }
  | { available: false; reason: AvailabilityFailure; instancesLeft: 0; totalInstances: number };

export type AvailabilityFailure =
  | "dates_taken"
  | "min_nights"
  | "max_nights"
  | "over_capacity"
  | "unit_inactive"
  | "not_published"
  | "in_past";

export const AVAILABILITY_MESSAGES: Record<AvailabilityFailure, string> = {
  dates_taken: "These dates are already booked",
  min_nights: "Your stay is shorter than this property allows",
  max_nights: "Your stay is longer than this property allows",
  over_capacity: "Too many guests for this room",
  unit_inactive: "This room is not currently bookable",
  not_published: "This listing is not accepting bookings",
  in_past: "Check-in cannot be in the past",
};

export function checkUnitAvailability(
  property: Property,
  unit: Unit,
  range: DateRange,
  guests = { adults: 2, children: 0 },
  rooms = 1,
  now = new Date(),
  /**
   * Real taken nights, from public.unit_blocked_dates (0043).
   *
   * When supplied, these REPLACE the synthetic block lookup below. The
   * synthetic path manufactures "Owner stay" and "Deep clean" blocks from a
   * seeded RNG and looks the property up in the fixture map — which is why a
   * real listing showed no blocks at all and a fixture one showed blocks its
   * host never created.
   *
   * Optional rather than required because this module is still imported by
   * fixture-backed search screens; those are being migrated route by route.
   * Anything reached from a real listing page passes this.
   */
  blockedDates?: string[],
): AvailabilityResult {
  const total = unit.instanceCount;
  const fail = (reason: AvailabilityFailure): AvailabilityResult => ({
    available: false,
    reason,
    instancesLeft: 0,
    totalInstances: total,
  });

  if (property.status !== "published") return fail("not_published");
  if (!unit.isActive) return fail("unit_inactive");
  if (parseDate(range.checkIn) < new Date(now.getFullYear(), now.getMonth(), now.getDate())) {
    return fail("in_past");
  }

  const nights = nightsBetween(range.checkIn, range.checkOut);
  if (nights < property.minNights) return fail("min_nights");
  if (nights > property.maxNights) return fail("max_nights");

  if (guests.adults + guests.children > unit.maxOccupancy * rooms) return fail("over_capacity");

  let left: number;

  if (blockedDates) {
    /**
     * A night in `blockedDates` is one where EVERY instance is taken, so a
     * single overlapping night makes the stay impossible regardless of how
     * many instances the unit has.
     *
     * Check-out is exclusive: leaving on a blocked morning is fine, because
     * the night of the 4th being full does not stop a stay that ends on the
     * 4th. Getting this wrong refuses a legitimate booking, which is the
     * complaint this whole change answers.
     */
    const taken = new Set(blockedDates);
    let hit = false;
    for (let d = parseDate(range.checkIn); toISODate(d) < range.checkOut; d = addDays(d, 1)) {
      if (taken.has(toISODate(d))) {
        hit = true;
        break;
      }
    }
    left = hit ? 0 : total;
  } else {
    const overlapping = unitBlocks(property.id, unit.id).filter((b) => rangesOverlap(b, range)).length;
    left = total - overlapping;
  }

  if (left < rooms) return fail("dates_taken");

  return { available: true, instancesLeft: left, totalInstances: total };
}

/** Does any unit in this property work for these dates? Drives search filtering. */
export function propertyHasAvailability(
  property: Property,
  range: DateRange | null,
  guests = { adults: 2, children: 0 },
  rooms = 1,
) {
  if (!range?.checkIn || !range?.checkOut) {
    return property.units.some(
      (u) => u.isActive && u.maxOccupancy * rooms >= guests.adults + guests.children,
    );
  }
  return property.units.some((u) => checkUnitAvailability(property, u, range, guests, rooms).available);
}

export function availableUnits(
  property: Property,
  range: DateRange | null,
  guests = { adults: 2, children: 0 },
  rooms = 1,
) {
  return property.units
    .filter((u) => u.isActive)
    .map((unit) => ({
      unit,
      availability: range?.checkIn && range?.checkOut
        ? checkUnitAvailability(property, unit, range, guests, rooms)
        : ({ available: true, instancesLeft: unit.instanceCount, totalInstances: unit.instanceCount } as AvailabilityResult),
    }));
}

/* ------------------------------------------------------------- calendar */

export type CalendarDay = {
  date: string;
  inMonth: boolean;
  isPast: boolean;
  isToday: boolean;
  /** 0 = fully booked. */
  instancesLeft: number;
  totalInstances: number;
  priceMinor: number;
  blocks: Block[];
};

/**
 * One night as the database describes it.
 *
 * Supplied by the host calendar, which reads public.host_calendar — real
 * bookings, real host blocks, real per-night rates. Without it monthGrid
 * falls back to the fixture blocks and the unit base price, which is what
 * the host calendar did: it showed every night available at one rate no
 * matter what was actually sold.
 */
export type NightState = {
  isAvailable: boolean;
  nightlyMinor: number;
  bookedCount: number;
  totalInstances: number;
  note?: string | null;
};

/** A month grid for one unit, Monday-first, padded to whole weeks. */
export function monthGrid(
  property: Property,
  unit: Unit,
  year: number,
  month: number,
  now = new Date(),
  /** date (ISO) → the real state of that night, when it has been loaded. */
  nights?: Record<string, NightState>,
): CalendarDay[] {
  const first = new Date(year, month, 1);
  const startOffset = (first.getDay() + 6) % 7; // Monday-first
  const gridStart = addDays(first, -startOffset);

  const todayIso = toISODate(now);
  const blocks = unitBlocks(property.id, unit.id);

  return Array.from({ length: 42 }, (_, i) => {
    const d = addDays(gridStart, i);
    const iso = toISODate(d);
    const dayRange = { checkIn: iso, checkOut: toISODate(addDays(d, 1)) };
    const dayBlocks = blocks.filter((b) => rangesOverlap(b, dayRange));

    /**
     * Real data wins outright where it exists.
     *
     * A night the host has closed is rendered as a block so it reads the
     * same as any other unavailable night, and a sold-out night reports no
     * instances left — which is also what makes it unselectable.
     */
    const real = nights?.[iso];

    if (real) {
      const realBlocks: Block[] = [];

      if (real.bookedCount > 0) {
        realBlocks.push({
          unitId: unit.id,
          checkIn: iso,
          checkOut: dayRange.checkOut,
          reason: 'booking',
          label: real.bookedCount + ' of ' + real.totalInstances + ' sold',
        });
      }

      if (!real.isAvailable) {
        realBlocks.push({
          unitId: unit.id,
          checkIn: iso,
          checkOut: dayRange.checkOut,
          reason: 'host_block',
          label: real.note ?? 'Closed by you',
        });
      }

      return {
        date: iso,
        inMonth: d.getMonth() === month,
        isPast: iso < todayIso,
        isToday: iso === todayIso,
        instancesLeft: real.isAvailable
          ? Math.max(0, real.totalInstances - real.bookedCount)
          : 0,
        totalInstances: real.totalInstances,
        priceMinor: real.nightlyMinor,
        blocks: realBlocks,
      };
    }

    return {
      date: iso,
      inMonth: d.getMonth() === month,
      isPast: iso < todayIso,
      isToday: iso === todayIso,
      instancesLeft: Math.max(0, unit.instanceCount - dayBlocks.length),
      totalInstances: unit.instanceCount,
      priceMinor:
        unit.weekendNightlyMinor && (d.getDay() === 5 || d.getDay() === 6)
          ? unit.weekendNightlyMinor
          : unit.baseNightlyMinor,
      blocks: dayBlocks,
    };
  });
}

/* ------------------------------------------------------- host occupancy */

/** Occupancy over a window: booked nights ÷ available nights across all instances. */
export function occupancyRate(bookings: Booking[], properties: Property[], from: string, to: string) {
  const totalInstanceNights = properties.reduce((sum, p) => {
    const instances = p.units.reduce((n, u) => n + (u.isActive ? u.instanceCount : 0), 0);
    return sum + instances * nightsBetween(from, to);
  }, 0);

  if (totalInstanceNights === 0) return 0;

  const bookedNights = bookings
    .filter((b) => ["confirmed", "in_stay", "completed"].includes(b.status))
    .reduce((sum, b) => {
      const start = b.checkIn > from ? b.checkIn : from;
      const end = b.checkOut < to ? b.checkOut : to;
      return sum + Math.max(0, nightsBetween(start, end)) * b.rooms;
    }, 0);

  return Math.min(1, bookedNights / totalInstanceNights);
}
