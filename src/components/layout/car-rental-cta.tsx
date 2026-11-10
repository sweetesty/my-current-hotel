import { ArrowUpRight, Car } from "lucide-react";

import { Button } from "@/components/ui/button";
import { autogoSearchUrl } from "@/lib/partners";

/**
 * Car rental cross-sell.
 *
 * Placed where a car is actually on someone's mind: the homepage, and a
 * confirmed booking, where they now know the dates and the city.
 *
 * Deliberately shows NO prices and NO vehicle cards. We have no car inventory
 * and no quote API — any price here would be invented, and a guest who
 * mentally commits to "₦15,000/day" before being handed to another site with
 * different numbers has been misled by us, not by AutoGo.
 *
 * When the dates and city are known they are passed through, so the guest
 * lands on a search that is already filled in rather than a cold homepage.
 */
export function CarRentalCta({
  city,
  pickUp,
  dropOff,
  variant = "panel",
}: {
  city?: string;
  /** ISO date. Usually the booking's check-in. */
  pickUp?: string;
  /** ISO date. Usually the booking's check-out. */
  dropOff?: string;
  variant?: "panel" | "inline";
}) {
  const href = autogoSearchUrl({ city, pickUp, dropOff });

  const where = city ? ` in ${city}` : "";
  const dated = pickUp && dropOff ? " for your dates" : "";

  if (variant === "inline") {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="group flex items-center gap-3 rounded-xl border border-border bg-surface p-4 transition-colors hover:border-border-strong hover:bg-bg-subtle"
        aria-label={`Rent a car${where} on AutoGo — opens autogo.ng in a new tab`}
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-subtle text-brand">
          <Car className="size-5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-body font-semibold text-fg">
            Need a car{where}?
          </span>
          <span className="block text-body-sm text-fg-muted">
            Self-drive and chauffeur hire on AutoGo, our sister site.
          </span>
        </span>
        <ArrowUpRight
          className="size-4 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
          aria-hidden
        />
      </a>
    );
  }

  return (
    <section className="rounded-2xl border border-border bg-bg-subtle p-6 sm:p-8">
      <div className="flex flex-wrap items-center gap-6">
        <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-brand text-brand-fg">
          <Car className="size-7" aria-hidden />
        </span>

        <div className="min-w-56 flex-1">
          <h2 className="text-h3 text-fg">Getting around{where}</h2>
          <p className="mt-1 max-w-[52ch] text-body text-fg-muted">
            Rent a car{dated} through AutoGo — self-drive or with a driver, across Nigeria. Same
            owners, separate booking.
          </p>
        </div>

        <Button asChild trailingIcon={<ArrowUpRight aria-hidden />}>
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Browse cars on AutoGo — opens autogo.ng in a new tab"
          >
            Browse cars
          </a>
        </Button>
      </div>
    </section>
  );
}
