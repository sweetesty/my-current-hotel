import Link from "next/link";
import { ChevronDown, ShieldCheck, Sparkles, Star, Wallet } from "lucide-react";

import { HeroSearchCard } from "@/components/search/hero-search-card";
import { SafeImage } from "@/components/ui/safe-image";
import { featuredDestinations } from "@/lib/data/destinations";
import { photoUrl } from "@/lib/data/photos";
import { publishedProperties } from "@/lib/data/properties";
import { formatMoney, formatNumber, formatRating } from "@/lib/format";

/**
 * Homepage hero.
 *
 * One photograph, held. A rotating backdrop pulls attention away from the
 * search card every few seconds and makes the first impression feel like a
 * screensaver — the job here is to get someone into the search box, not to
 * show them a gallery.
 *
 * Composition: image behind, headline left, floating search card right. On
 * narrow screens the card moves BELOW the headline rather than over it, because
 * covering your own value proposition with a form is the usual way this layout
 * fails on a phone.
 *
 * Motion is CSS keyframes, not a library: nothing added to the bundle, it starts
 * at first paint rather than after hydration, and it inherits the global
 * `prefers-reduced-motion` rule for free.
 */
export function HomeHero() {
  const totalListings = publishedProperties.length;
  const countries = new Set(publishedProperties.map((p) => p.country)).size;

  const cheapestNgn = Math.min(
    ...publishedProperties.filter((p) => p.currency === "NGN").map((p) => p.minNightlyMinor),
  );

  // Real ratings, weighted by review volume — not a marketing number.
  const rated = publishedProperties.filter((p) => p.ratingCount > 0);
  const reviewCount = rated.reduce((sum, p) => sum + p.ratingCount, 0);
  const averageRating = reviewCount
    ? rated.reduce((sum, p) => sum + p.ratingAvg * p.ratingCount, 0) / reviewCount
    : 0;

  const trustPoints = [
    { Icon: ShieldCheck, label: "Every host identity-verified" },
    { Icon: Wallet, label: "Payment held until 24h after check-in" },
    { Icon: Sparkles, label: "Taxes and fees always included" },
  ];

  return (
    <section className="relative -mt-16 overflow-hidden">
      {/* ------------------------------------------------------- background */}
      <div className="absolute inset-0" aria-hidden>
        {/*
          A single slow push-in: 20 seconds, 5% of scale. Long and shallow
          enough that the eye registers depth without ever catching the motion.
          Anything faster reads as a slideshow and competes with the headline.
        */}
        <div className="animate-ken-burns absolute inset-0 [animation-duration:20s]">
          <SafeImage
            src={photoUrl("1545324418-cc1a3fa10c00", 2400)}
            alt=""
            fill
            priority
            sizes="100vw"
            className="object-cover"
            wrapperClassName="absolute inset-0"
          />
        </div>

        {/*
          Two gradients, not one. The vertical pass guarantees contrast for the
          header and the bottom edge; the horizontal pass darkens behind the
          headline specifically, so the text stays legible regardless of what
          the photograph happens to be doing on the left.
        */}
        <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-black/40 to-black/80" />
        <div className="absolute inset-0 bg-gradient-to-r from-black/65 via-black/25 to-transparent" />
      </div>

      {/* ---------------------------------------------------------- content */}
      <div className="relative mx-auto max-w-[1320px] px-4 pb-24 pt-28 sm:px-6 lg:pb-28 lg:pt-36">
        <div className="grid items-center gap-10 lg:grid-cols-[1.1fr_minmax(0,430px)] lg:gap-16">
          {/* ------------------------------------------------------- copy */}
          <div
            className="stagger max-w-2xl"
            style={{ "--stagger-base": "80ms", "--stagger-step": "100ms" } as React.CSSProperties}
          >
            <p
              style={{ "--i": 0 } as React.CSSProperties}
              className="mb-5 inline-flex w-fit items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3.5 py-1.5 text-body-sm font-medium text-white backdrop-blur-sm"
            >
              <Sparkles className="size-4" aria-hidden />
              {formatNumber(totalListings)} verified stays across {countries} countries
            </p>

            <h1 style={{ "--i": 1 } as React.CSSProperties} className="text-display-1 text-white">
              Somewhere to land.
            </h1>

            <p
              style={{ "--i": 2 } as React.CSSProperties}
              className="mt-4 max-w-lg text-body-lg text-white/85"
            >
              Apartments, hotels, cabins and one-off places to stay — with complete prices,
              verified hosts, and cancellation terms you can actually read.
            </p>

            {/* ------------------------------------------------ quick picks */}
            <nav
              style={{ "--i": 3 } as React.CSSProperties}
              aria-label="Popular destinations"
              className="mt-6"
            >
              <ul className="flex flex-wrap gap-2">
                {featuredDestinations.slice(0, 5).map((destination) => (
                  <li key={destination.slug}>
                    <Link
                      href={`/search?place=${destination.slug}`}
                      className="inline-flex items-center rounded-full border border-white/25 bg-white/10 px-3.5 py-1.5 text-body-sm text-white backdrop-blur-sm transition-[background-color,border-color,transform] duration-200 hover:-translate-y-0.5 hover:border-white/50 hover:bg-white/20"
                    >
                      {destination.city}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>

            {/* ----------------------------------------------- social proof */}
            {reviewCount > 0 && (
              <p
                style={{ "--i": 4 } as React.CSSProperties}
                className="mt-7 flex items-center gap-2 text-body-sm text-white"
              >
                <span className="flex items-center gap-0.5" aria-hidden>
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star
                      key={i}
                      className={
                        i < Math.round(averageRating)
                          ? "size-3.5 fill-accent text-accent"
                          : "size-3.5 fill-transparent text-white/40"
                      }
                    />
                  ))}
                </span>
                <span className="tnum">
                  <strong className="font-semibold">{formatRating(averageRating)}</strong>
                  <span className="text-white/70">
                    {" "}
                    from {formatNumber(reviewCount)} verified reviews
                  </span>
                </span>
              </p>
            )}

            <ul
              style={{ "--i": 5 } as React.CSSProperties}
              className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:gap-x-6"
            >
              {trustPoints.map(({ Icon, label }) => (
                <li key={label} className="flex items-center gap-2 text-body-sm text-white/80">
                  <Icon className="size-4 shrink-0 text-white/70" aria-hidden />
                  {label}
                </li>
              ))}
            </ul>

            <p
              style={{ "--i": 6 } as React.CSSProperties}
              className="mt-6 text-body-sm text-white/70 tnum"
            >
              Stays in Nigeria from {formatMoney(cheapestNgn, "NGN")} a night
            </p>
          </div>

          {/* -------------------------------------------------- floating card */}
          <div className="lg:justify-self-end">
            <HeroSearchCard />
          </div>
        </div>
      </div>

      {/* -------------------------------------------------------- scroll cue */}
      <a
        href="#destinations"
        className="group absolute bottom-8 left-1/2 z-10 hidden -translate-x-1/2 flex-col items-center gap-1 text-white/60 transition-colors hover:text-white lg:flex"
      >
        <span className="text-caption uppercase tracking-wide">Explore</span>
        <ChevronDown
          className="size-4 transition-transform duration-300 group-hover:translate-y-1"
          aria-hidden
        />
      </a>
    </section>
  );
}
