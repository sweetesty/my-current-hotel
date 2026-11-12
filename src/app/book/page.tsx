import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";

import { Checkout } from "@/components/booking/checkout";
import { SiteHeader } from "@/components/layout/site-header";
import { quote } from "@/lib/pricing";
import { getUnitAvailability } from "@/server/queries/availability";
import { getPropertyBySlug } from "@/server/queries/properties";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = {
  title: "Checkout",
  robots: { index: false, follow: false },
};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function BookPage({ searchParams }: Props) {
  const sp = await searchParams;

  const slug = one(sp.property);
  const unitId = one(sp.unit);
  const checkIn = one(sp.from);
  const checkOut = one(sp.to);

  if (!slug || !checkIn || !checkOut) redirect("/search");

  /**
   * The signed-in guest, for the "Who is staying" form.
   *
   * requireMyProfile rather than an optional read: checkout collects the
   * contact details the HOST will use to reach whoever arrives, and a
   * half-filled booking by nobody in particular is not a thing this page
   * should be able to produce.
   */
  const me = await requireMyProfile();
  const guest = {
    givenName: me.givenName,
    familyName: me.familyName,
    email: me.email,
    phone: me.phone,
  };

  const property = await getPropertyBySlug(slug);
  if (!property || property.status !== "published") notFound();

  const unit = property.units.find((u) => u.id === unitId);

  if (!unit) {
    /**
     * Back to the listing with the dates preserved, rather than a silent
     * fallback to the first room.
     *
     * Falling back looked helpful and was not: the page then priced a room
     * the guest had not chosen, and the mismatch only surfaced as a rejected
     * hold at the final click — after the contact form had been filled in.
     */
    const back = new URLSearchParams({ from: checkIn, to: checkOut });
    if (sp.adults) back.set("adults", String(one(sp.adults)));
    if (sp.children) back.set("children", String(one(sp.children)));
    redirect(`/rooms/${slug}?${back.toString()}#rooms`);
  }
  if (!unit) notFound();

  const adults = Math.max(1, Number(one(sp.adults) ?? 2) || 2);
  const children = Math.max(0, Number(one(sp.children) ?? 0) || 0);
  const rooms = Math.max(1, Number(one(sp.rooms) ?? 1) || 1);

  /**
   * Availability and price are recomputed here from trusted listing data. The
   * client never supplies an amount — anything it sends is treated purely as
   * search intent.
   *
   * This used to call checkUnitAvailability(), which read the fixture map and
   * invented host blocks from a seeded RNG. It refused free dates on real
   * listings and let taken ones through, which is what "could not hold the
   * dates when the dates are very much free" was. It now asks Postgres, next
   * to the exclusion constraint that actually arbitrates overlap.
   */
  const availability = await getUnitAvailability(unit.id, checkIn, checkOut, rooms);

  if (!availability.available) {
    redirect(`/rooms/${property.slug}?unavailable=no_inventory`);
  }

  const breakdown = quote({ property, unit, checkIn, checkOut, adults, children, rooms });

  return (
    <>
      <SiteHeader />
      <main id="main">
        <Checkout
          guest={guest}
          property={property}
          unit={unit}
          breakdown={breakdown}
          checkIn={checkIn}
          checkOut={checkOut}
          adults={adults}
          childrenCount={children}
          rooms={rooms}
        />
      </main>
    </>
  );
}
