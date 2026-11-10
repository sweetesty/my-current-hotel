"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight, BedDouble, Car, type LucideIcon } from "lucide-react";

import { PRODUCTS } from "@/lib/partners";
import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = { BedDouble, Car };

/**
 * Product strip — Stays, Car rentals.
 *
 * Sits in the header the way Booking.com's product tabs do. The difference is
 * that "Car rentals" leaves this site, and it says so: an arrow glyph, a
 * "opens autogo.ng" hint in the accessible name, and target="_blank".
 *
 * Styling the external tab identically to the internal one WITHOUT that
 * signal would be the dishonest version — someone taps expecting a tab and
 * gets a new site with a different account and a different basket.
 */
export function ProductTabs({ overlay }: { overlay?: boolean }) {
  const pathname = usePathname();

  return (
    <nav aria-label="Products" className="hidden items-center gap-1 md:flex">
      {PRODUCTS.map((product) => {
        const Icon = ICONS[product.icon] ?? BedDouble;

        // "Stays" is current for every route on this site that is not a
        // sister product — which today is all of them.
        const isCurrent = !product.external && !pathname.startsWith("/host") && !pathname.startsWith("/admin");

        const className = cn(
          "flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-body-sm font-medium transition-colors",
          overlay
            ? isCurrent
              ? "bg-white/20 text-white"
              : "text-white/90 hover:bg-white/15"
            : isCurrent
              ? "bg-bg-muted text-fg"
              : "text-fg-muted hover:bg-bg-muted hover:text-fg",
        );

        if (product.external) {
          return (
            <a
              key={product.key}
              href={product.href}
              target="_blank"
              rel="noopener noreferrer"
              className={className}
              // The visible label says "Car rentals"; the accessible name says
              // where it goes, so a screen-reader user is not surprised either.
              aria-label={`${product.label} — opens autogo.ng in a new tab`}
            >
              <Icon className="size-4 shrink-0" aria-hidden />
              {product.label}
              <ArrowUpRight className="size-3 shrink-0 opacity-60" aria-hidden />
            </a>
          );
        }

        return (
          <Link
            key={product.key}
            href={product.href}
            aria-current={isCurrent ? "page" : undefined}
            className={className}
          >
            <Icon className="size-4 shrink-0" aria-hidden />
            {product.label}
          </Link>
        );
      })}
    </nav>
  );
}
