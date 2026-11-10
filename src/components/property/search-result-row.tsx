"use client";

import * as React from "react";
import Link from "next/link";
import { Bath, BedDouble, Check, Heart, MapPin, Maximize2, Users, Zap } from "lucide-react";

import { Badge, SuperhostBadge } from "@/components/ui/badge";
import { RatingScore } from "@/components/ui/rating";
import { SafeImage } from "@/components/ui/safe-image";
import { AMENITY_BY_KEY, CANCELLATION_POLICIES, PROPERTY_TYPE_BY_KEY } from "@/lib/data/taxonomy";
import type { Property } from "@/lib/data/types";
import { usersById } from "@/lib/data/users";
import { formatDate, formatMoney, nightsBetween } from "@/lib/format";
import { freeCancellationUntil, quote } from "@/lib/pricing";
import { cn } from "@/lib/utils";

const HIGHLIGHT_ORDER = [
  "pool", "wifi", "generator", "breakfast", "free_parking",
  "air_conditioning", "beach_access", "workspace",
];

/**
 * Search result row.
 *
 * Layout responds to the ROW's own width via container queries, not the
 * viewport. That matters because this component sits in a column whose width
 * changes when the map is toggled — a viewport-based layout ends up squeezing
 * text to one word per line in the narrow case.
 *
 *   under 32rem : fully stacked
 *   32rem+      : image beside content
 *   48rem+      : dedicated price column on the right
 */
export function SearchResultRow({
  property,
  checkIn,
  checkOut,
  adults,
  childrenCount,
  rooms = 1,
  saved,
  onToggleSave,
  onHover,
  isActive,
  priority,
}: {
  property: Property;
  checkIn?: string;
  checkOut?: string;
  adults: number;
  /** Named to avoid colliding with React's reserved `children` prop. */
  childrenCount: number;
  rooms?: number;
  saved?: boolean;
  onToggleSave?: (id: string) => void;
  onHover?: (id: string | null) => void;
  isActive?: boolean;
  priority?: boolean;
}) {
  const host = usersById[property.hostId];
  const unit = property.units[0]!;
  const nights = checkIn && checkOut ? nightsBetween(checkIn, checkOut) : 0;
  const typeLabel = PROPERTY_TYPE_BY_KEY[property.propertyType]?.label ?? property.propertyType;

  const breakdown =
    checkIn && checkOut
      ? quote({ property, unit, checkIn, checkOut, adults, children: childrenCount, rooms })
      : null;

  const freeCancel = checkIn ? freeCancellationUntil(property.cancellationTier, checkIn) : null;
  const policy = CANCELLATION_POLICIES[property.cancellationTier];
  const highlights = HIGHLIGHT_ORDER.filter((k) => property.amenityKeys.includes(k)).slice(0, 4);

  return (
    <article
      onMouseEnter={() => onHover?.(property.id)}
      onMouseLeave={() => onHover?.(null)}
      className={cn(
        "@container group relative rounded-xl border bg-surface p-3 transition-[border-color,box-shadow] duration-180",
        isActive
          ? "border-fg-muted shadow-e2"
          : "border-border-subtle shadow-e1 hover:border-border hover:shadow-e2",
      )}
    >
      <div className="flex flex-col gap-3 @lg:flex-row @lg:gap-4">
        {/* ------------------------------------------------------------ photo */}
        <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden rounded-lg bg-bg-muted @lg:aspect-[4/3] @lg:w-48 @3xl:w-56">
          {property.photos[0] && (
            <SafeImage
              src={property.photos[0].url}
              alt={`${property.title} — ${property.photos[0].alt}`}
              fill
              sizes="(max-width: 640px) 100vw, 240px"
              priority={priority}
              className="hover-zoom object-cover"
              wrapperClassName="absolute inset-0"
            />
          )}
          {host?.isSuperhost && (
            <div className="absolute left-2 top-2">
              <SuperhostBadge />
            </div>
          )}
          {onToggleSave && (
            <button
              type="button"
              onClick={() => onToggleSave(property.id)}
              aria-pressed={saved}
              aria-label={saved ? `Remove ${property.title} from saved` : `Save ${property.title}`}
              className="absolute right-2 top-2 z-10 rounded-full p-2 transition-transform duration-150 hover:scale-110"
            >
              <Heart
                className={cn(
                  "size-5 drop-shadow-[0_1px_2px_rgb(0_0_0/0.35)]",
                  saved ? "fill-danger text-danger" : "fill-black/25 text-white",
                )}
                aria-hidden
              />
            </button>
          )}
        </div>

        {/* ------------------------------------------------------------- body */}
        <div className="flex min-w-0 flex-1 flex-col gap-3 @3xl:flex-row">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-caption font-medium uppercase tracking-wide text-fg-subtle">
                {typeLabel}
              </span>
              {property.bookingMode === "instant" && (
                <Badge tone="brand" size="sm">
                  <Zap aria-hidden />
                  Instant book
                </Badge>
              )}
            </div>

            <h3 className="text-h3 leading-snug transition-colors duration-150 group-hover:text-brand">
              <Link
                href={`/rooms/${property.slug}`}
                className="after:absolute after:inset-0 hover:text-brand"
              >
                <span className="line-clamp-2">{property.title}</span>
              </Link>
            </h3>

            <p className="flex flex-wrap items-center gap-x-1.5 text-body-sm text-fg-muted">
              <MapPin className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">
                {property.neighbourhood ? `${property.neighbourhood}, ` : ""}
                {property.city}
              </span>
              {property.distanceToCentreKm != null && (
                <span className="whitespace-nowrap tnum">· {property.distanceToCentreKm} km from centre</span>
              )}
            </p>

            {/* Summary is the first thing to go when the column is narrow. */}
            <p className="hidden line-clamp-2 text-body-sm text-fg-muted @lg:block">
              {property.summary}
            </p>

            <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-body-sm text-fg-muted">
              <li className="inline-flex items-center gap-1 whitespace-nowrap tnum">
                <Users className="size-3.5" aria-hidden /> {property.maxOccupancy}
              </li>
              {unit.bedrooms > 0 && (
                <li className="inline-flex items-center gap-1 whitespace-nowrap tnum">
                  <BedDouble className="size-3.5" aria-hidden /> {unit.bedrooms} bed
                  {unit.bedrooms === 1 ? "" : "s"}
                </li>
              )}
              <li className="inline-flex items-center gap-1 whitespace-nowrap tnum">
                <Bath className="size-3.5" aria-hidden /> {unit.bathrooms}
              </li>
              {unit.sizeSqm && (
                <li className="hidden items-center gap-1 whitespace-nowrap tnum @lg:inline-flex">
                  <Maximize2 className="size-3.5" aria-hidden /> {unit.sizeSqm} m²
                </li>
              )}
            </ul>

            <ul className="hidden flex-wrap gap-1.5 pt-1 @xl:flex">
              {highlights.map((key) => (
                <li key={key}>
                  <Badge tone="outline" size="sm">
                    {AMENITY_BY_KEY[key]?.label ?? key}
                  </Badge>
                </li>
              ))}
            </ul>

            {freeCancel && (
              <p className="flex items-center gap-1.5 pt-0.5 text-body-sm font-medium text-success-fg">
                <Check className="size-3.5 shrink-0" aria-hidden />
                <span className="truncate">
                  Free cancellation until {formatDate(freeCancel, "en-GB", "short")}
                </span>
              </p>
            )}
          </div>

          {/* --------------------------------------------------- price column */}
          <div
            className={cn(
              "flex shrink-0 items-end justify-between gap-3 border-t border-border-subtle pt-3",
              "@3xl:w-40 @3xl:flex-col @3xl:items-end @3xl:border-l @3xl:border-t-0 @3xl:pl-4 @3xl:pt-0",
            )}
          >
            {property.ratingCount > 0 ? (
              <RatingScore value={property.ratingAvg} count={property.ratingCount} />
            ) : (
              <p className="text-body-sm text-fg-subtle">New listing</p>
            )}

            <div className="text-right">
              {breakdown ? (
                <>
                  <p className="text-body-sm text-fg-muted tnum">
                    {nights} night{nights === 1 ? "" : "s"}
                    {rooms > 1 ? `, ${rooms} rooms` : ""}
                  </p>
                  <p className="text-h2 leading-tight text-fg tnum">
                    {formatMoney(breakdown.totalMinor, property.currency)}
                  </p>
                  <p className="text-body-sm text-fg-muted">includes taxes &amp; fees</p>
                </>
              ) : (
                <>
                  <p className="text-h2 leading-tight text-fg tnum">
                    {formatMoney(property.minNightlyMinor, property.currency)}
                  </p>
                  <p className="text-body-sm text-fg-muted">per night</p>
                </>
              )}
              <p className="mt-1 hidden text-caption text-fg-subtle @lg:block">
                {policy.label} cancellation
              </p>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
