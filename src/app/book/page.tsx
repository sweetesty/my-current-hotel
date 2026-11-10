import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";

import { Checkout } from "@/components/booking/checkout";
import { SiteHeader } from "@/components/layout/site-header";
import { checkUnitAvailability } from "@/lib/availability";
import { getPropertyBySlug } from "@/lib/data/properties";
import { quote } from "@/lib/pricing";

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

  const property = getPropertyBySlug(slug);
  if (!property || property.status !== "published") notFound();

  const unit = property.units.find((u) => u.id === unitId) ?? property.units[0];
  if (!unit) notFound();

  const adults = Math.max(1, Number(one(sp.adults) ?? 2) || 2);
  const children = Math.max(0, Number(one(sp.children) ?? 0) || 0);
  const rooms = Math.max(1, Number(one(sp.rooms) ?? 1) || 1);

  /**
   * Availability and price are recomputed here from trusted listing data. The
   * client never supplies an amount — anything it sends is treated purely as
   * search intent. In production this step also creates the hold row, which is
   * what the exclusion constraint checks.
   */
  const availability = checkUnitAvailability(
    property,
    unit,
    { checkIn, checkOut },
    { adults, children },
    rooms,
  );

  if (!availability.available) {
    redirect(`/rooms/${property.slug}?unavailable=${availability.reason}`);
  }

  const breakdown = quote({ property, unit, checkIn, checkOut, adults, children, rooms });

  return (
    <>
      <SiteHeader />
      <main id="main">
        <Checkout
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
