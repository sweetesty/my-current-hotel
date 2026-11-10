import Link from "next/link";
import {
  BadgeCheck, CalendarCheck, Compass, CreditCard, Headphones, ShieldCheck, TrendingUp,
} from "lucide-react";

import { SiteFooter } from "@/components/layout/site-footer";
import { HomeHero } from "@/components/layout/home-hero";
import { SiteHeader } from "@/components/layout/site-header";
import { CarRentalCta } from "@/components/layout/car-rental-cta";
import { PropertyCard } from "@/components/property/property-card";
import { Button } from "@/components/ui/button";
import { SectionHeader } from "@/components/ui/card";
import { SafeImage } from "@/components/ui/safe-image";
import { brand } from "@/lib/brand";
import { destinations, featuredDestinations } from "@/lib/data/destinations";
import { getPublishedProperties } from "@/server/queries/properties";
import { PROPERTY_TYPES } from "@/lib/data/taxonomy";
import { photoUrl } from "@/lib/data/photos";

export const metadata = {
  title: `${brand.name} — ${brand.tagline}`,
  description: brand.description,
};

const TRUST_POINTS = [
  {
    Icon: ShieldCheck,
    title: "Verified hosts, always",
    body: "Every host completes identity verification before a single listing goes live. Properties are reviewed by our team, not published automatically.",
  },
  {
    Icon: CreditCard,
    title: "The price you see is the price you pay",
    body: "Cleaning, service fees and local taxes are included in every total before you reach checkout. No surprises on arrival.",
  },
  {
    Icon: CalendarCheck,
    title: "Cancellation terms up front",
    body: "Each listing shows exactly what you get back and until when — before you book, not buried in a confirmation email.",
  },
  {
    Icon: Headphones,
    title: "Support that answers",
    body: "Real people, in your timezone, reachable during your stay. If a property is not as described, we move you or refund you.",
  },
];

export default async function HomePage() {
  const published = await getPublishedProperties();

  const popular = [...published]
    .sort((a, b) => b.popularityScore - a.popularityScore)
    .slice(0, 8);

  /**
   * Listing counts per city, derived from the catalogue already fetched.
   *
   * propertyCountFor() used to filter the fixture array on every call, once
   * per destination tile. Counting once into a Map keeps it to a single pass
   * and, more importantly, means the tiles cannot disagree with the search
   * results they link to.
   */
  const countByCity = new Map<string, number>();
  for (const property of published) {
    countByCity.set(property.city, (countByCity.get(property.city) ?? 0) + 1);
  }
  const propertyCountFor = (city: string) => countByCity.get(city) ?? 0;


  return (
    <>
      <SiteHeader variant="transparent" />

      <main id="main">
        <HomeHero />

        {/* -------------------------------------------- featured destinations */}
        <section id="destinations" className="mx-auto max-w-[1320px] scroll-mt-20 px-4 py-16 sm:px-6 lg:py-20">
          <SectionHeader
            title="Where people are going"
            description="Seven cities our guests book most, with real listing counts."
            action={
              <Button variant="secondary" size="sm" asChild>
                <Link href="/search">Browse everywhere</Link>
              </Button>
            }
          />

          <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
            {featuredDestinations.map((d, i) => {
              const count = propertyCountFor(d.city);
              return (
                <li key={d.slug} className={i === 0 ? "col-span-2 md:row-span-2" : ""}>
                  <Link
                    href={`/search?place=${d.slug}`}
                    className="group relative block h-full overflow-hidden rounded-xl hover-lift"
                  >
                    <div
                      className={
                        i === 0
                          ? "relative aspect-[4/3] md:aspect-auto md:h-full md:min-h-[340px]"
                          : "relative aspect-[3/4]"
                      }
                    >
                      <SafeImage
                        src={d.photo}
                        alt={`${d.city}, ${d.country}`}
                        fill
                        sizes={i === 0 ? "(max-width: 768px) 100vw, 50vw" : "(max-width: 768px) 50vw, 25vw"}
                        className="hover-zoom object-cover"
                        wrapperClassName="absolute inset-0"
                      />
                    </div>
                    <div className="img-scrim absolute inset-0" aria-hidden />
                    <div className="absolute inset-x-0 bottom-0 p-4">
                      <p className="text-overline text-white/75">{d.highlight}</p>
                      <p className={i === 0 ? "text-h2 text-white" : "text-h3 text-white"}>{d.city}</p>
                      <p className="text-body-sm text-white/80 tnum">
                        {d.country} · {count} {count === 1 ? "stay" : "stays"}
                      </p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        {/* --------------------------------------------- browse by type */}
        <section className="border-y border-border-subtle bg-bg-subtle">
          <div className="mx-auto max-w-[1320px] px-4 py-14 sm:px-6">
            <SectionHeader
              title="Browse by kind of place"
              description="From a dorm bed to a whole villa — the same complete pricing on every one."
            />
            <ul className="scrollbar-none -mx-4 flex gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:flex-wrap sm:px-0">
              {PROPERTY_TYPES.map((t) => (
                <li key={t.key} className="shrink-0">
                  <Link
                    href={`/search?type=${t.key}`}
                    className="hover-lift flex w-44 flex-col gap-1 rounded-xl border border-border-subtle bg-surface px-4 py-3.5 shadow-e1 sm:w-52"
                  >
                    <span className="text-body font-semibold text-fg">{t.label}</span>
                    <span className="text-body-sm text-fg-muted">{t.description}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ------------------------------------------- popular accommodation */}
        <section className="mx-auto max-w-[1320px] px-4 py-16 sm:px-6 lg:py-20">
          <SectionHeader
            title="Popular right now"
            description="The places guests are booking and rebooking this month."
            action={
              <Button variant="secondary" size="sm" asChild>
                <Link href="/search?sort=recommended">See all stays</Link>
              </Button>
            }
          />
          <div className="grid grid-cols-1 gap-x-5 gap-y-9 xs:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {popular.map((property, i) => (
              <PropertyCard key={property.id} property={property} priority={i < 4} />
            ))}
          </div>
        </section>

        {/* ------------------------------------------------------ trust */}
        <section className="border-y border-border-subtle bg-bg-subtle">
          <div className="mx-auto max-w-[1320px] px-4 py-16 sm:px-6 lg:py-20">
            <SectionHeader
              title="Why book here"
              description="Booking somewhere you have never seen requires trust. These are the four things we hold ourselves to."
            />
            <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {TRUST_POINTS.map(({ Icon, title, body }) => (
                <li key={title} className="hover-lift rounded-xl border border-border-subtle bg-surface p-5 shadow-e1">
                  <span className="mb-4 flex size-10 items-center justify-center rounded-lg bg-brand-subtle text-brand-subtle-fg">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <h3 className="text-h3 text-fg">{title}</h3>
                  <p className="mt-1.5 text-body-sm text-fg-muted">{body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ----------------------------------------------------- host CTA */}
        <section className="mx-auto max-w-[1320px] px-4 py-16 sm:px-6 lg:py-20">
          <div className="grid overflow-hidden rounded-2xl border border-border-subtle bg-surface shadow-e2 lg:grid-cols-2">
            <div className="order-2 flex flex-col justify-center gap-5 p-8 lg:order-1 lg:p-12">
              <p className="inline-flex w-fit items-center gap-2 rounded-full bg-accent-subtle px-3 py-1.5 text-body-sm font-semibold text-accent-subtle-fg">
                <TrendingUp className="size-4" aria-hidden />
                For property owners
              </p>
              <h2 className="text-h1">Your place, earning, by next week</h2>
              <p className="text-body-lg text-fg-muted prose-measure">
                List a spare room, a serviced flat or a forty-room hotel. You set the rates and the
                rules; we handle discovery, payment, payouts and the awkward conversations.
              </p>
              <ul className="space-y-2.5">
                {[
                  "12% commission — no listing or subscription fees",
                  "Payouts 24 hours after your guest checks in",
                  "Every guest identity-checked before they can book",
                  "Calendar sync with the channels you already use",
                ].map((point) => (
                  <li key={point} className="flex items-start gap-2.5 text-body text-fg">
                    <BadgeCheck className="mt-0.5 size-4.5 shrink-0 text-success" aria-hidden />
                    {point}
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex flex-wrap gap-3">
                <Button size="lg" asChild><Link href="/host/onboarding/start">Start listing</Link></Button>
                <Button size="lg" variant="secondary" asChild>
                  <Link href="/host/calculator">Estimate your earnings</Link>
                </Button>
              </div>
            </div>
            <div className="relative order-1 min-h-[280px] lg:order-2 lg:min-h-full">
              <SafeImage
                src={photoUrl("1613490493576-7fde63acd811", 1600)}
                alt="A host welcoming guests to a villa courtyard"
                fill
                sizes="(max-width: 1024px) 100vw, 50vw"
                className="object-cover"
                wrapperClassName="absolute inset-0"
              />
            </div>
          </div>
        </section>

        {/* ------------------------------------------------ destination list */}
        <section className="mx-auto max-w-[1320px] px-4 pb-20 sm:px-6">
          <SectionHeader
            title="Every destination"
            description="We are live in these markets today, with more opening each quarter."
            level={2}
          />
          <ul className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-4">
            {destinations.map((d) => (
              <li key={d.slug}>
                <Link
                  href={`/search?place=${d.slug}`}
                  className="group flex items-baseline justify-between gap-3 border-b border-border-subtle py-2.5 transition-colors hover:border-border-strong"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-body text-fg transition-colors group-hover:translate-x-0.5 group-hover:text-brand">
                      {d.city}
                    </span>
                    <span className="block truncate text-body-sm text-fg-muted">{d.country}</span>
                  </span>
                  <span className="shrink-0 text-body-sm text-fg-subtle tnum">
                    {propertyCountFor(d.city)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-6 flex items-center gap-2 text-body-sm text-fg-muted">
            <Compass className="size-4" aria-hidden />
            Somewhere missing? <Link href="/help/contact" className="font-medium text-brand underline-offset-4 hover:underline">Tell us where to go next.</Link>
          </p>
        </section>
        {/* Sister product. See src/lib/partners.ts for why this shows no prices. */}
        <section className="mx-auto max-w-[1440px] px-4 pb-16 sm:px-6">
          <CarRentalCta />
        </section>

      </main>

      <SiteFooter />
    </>
  );
}
