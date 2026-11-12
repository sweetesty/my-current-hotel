"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Heart, ImageOff, MapPin, Users, Zap } from "lucide-react";

import { Badge, SuperhostBadge } from "@/components/ui/badge";
import { Rating } from "@/components/ui/rating";
import { SafeImage } from "@/components/ui/safe-image";
import { PROPERTY_TYPE_BY_KEY } from "@/lib/data/taxonomy";
import type { Property } from "@/lib/data/types";
import { usersById } from "@/lib/data/users";
import { formatMoney, nightsBetween } from "@/lib/format";
import { freeCancellationUntil } from "@/lib/pricing";
import { cn } from "@/lib/utils";

/** In-card gallery: arrows on hover, dots always, swipe on touch. */
function CardGallery({ property, priority }: { property: Property; priority?: boolean }) {
  const [index, setIndex] = React.useState(0);
  const photos = property.photos.slice(0, 6);
  const touchStart = React.useRef<number | null>(null);

  const go = (delta: number) => (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIndex((i) => (i + delta + photos.length) % photos.length);
  };

  /**
   * A listing with no photos still occupies its box.
   *
   * This returned null, and the badges are absolutely positioned siblings of
   * the gallery inside the same relative wrapper. With the gallery gone the
   * wrapper collapsed to nothing and "Instant book" landed on top of the
   * title — the card read "B⚡Instant bookommon problem". The overlap was the
   * visible symptom; the missing photo was the actual fault.
   *
   * Reserving the same 4:3 box keeps the card the right shape in a grid of
   * cards, and says plainly that a photo is missing rather than drawing a
   * broken one.
   */
  if (!photos.length) {
    return (
      <div className="flex aspect-[4/3] items-center justify-center rounded-xl bg-bg-muted">
        <ImageOff className="size-6 text-fg-subtle" aria-hidden />
        <span className="sr-only">No photo yet</span>
      </div>
    );
  }

  return (
    <div
      className="group/gallery relative aspect-[4/3] overflow-hidden rounded-xl bg-bg-muted hover-lift"
      onTouchStart={(e) => (touchStart.current = e.touches[0]!.clientX)}
      onTouchEnd={(e) => {
        if (touchStart.current == null) return;
        const dx = e.changedTouches[0]!.clientX - touchStart.current;
        if (Math.abs(dx) > 40) setIndex((i) => (i + (dx < 0 ? 1 : -1) + photos.length) % photos.length);
        touchStart.current = null;
      }}
    >
      {photos.map((photo, i) => (
        <SafeImage
          key={photo.id}
          src={photo.url}
          alt={i === 0 ? `${property.title} — ${photo.alt}` : photo.alt}
          fill
          sizes="(max-width: 480px) 100vw, (max-width: 1024px) 50vw, 25vw"
          priority={priority && i === 0}
          className={cn(
            "object-cover transition-opacity duration-300",
            i === index ? "opacity-100" : "opacity-0",
          )}
          wrapperClassName="absolute inset-0"
        />
      ))}

      {photos.length > 1 && (
        <>
          <button
            type="button"
            onClick={go(-1)}
            aria-label="Previous photo"
            className="absolute left-2 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-full bg-surface/90 text-fg opacity-0 shadow-e2 transition-opacity duration-150 after:absolute after:-inset-2.5 after:content-[''] group-hover/gallery:opacity-100 focus-visible:opacity-100"
          >
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            onClick={go(1)}
            aria-label="Next photo"
            className="absolute right-2 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-full bg-surface/90 text-fg opacity-0 shadow-e2 transition-opacity duration-150 after:absolute after:-inset-2.5 after:content-[''] group-hover/gallery:opacity-100 focus-visible:opacity-100"
          >
            <ChevronRight className="size-4" aria-hidden />
          </button>

          <div className="absolute inset-x-0 bottom-2.5 flex justify-center gap-1.5" aria-hidden>
            {photos.map((_, i) => (
              <span
                key={i}
                className={cn(
                  "size-1.5 rounded-full transition-all duration-200",
                  i === index ? "w-4 bg-white" : "bg-white/60",
                )}
              />
            ))}
          </div>
          <p className="sr-only" aria-live="polite">
            Photo {index + 1} of {photos.length}
          </p>
        </>
      )}
    </div>
  );
}

export function PropertyCard({
  property,
  checkIn,
  checkOut,
  saved = false,
  onToggleSave,
  priority,
  className,
}: {
  property: Property;
  checkIn?: string;
  checkOut?: string;
  saved?: boolean;
  onToggleSave?: (propertyId: string) => void;
  priority?: boolean;
  className?: string;
}) {
  const host = usersById[property.hostId];
  const typeLabel = PROPERTY_TYPE_BY_KEY[property.propertyType]?.label ?? property.propertyType;
  const nights = checkIn && checkOut ? nightsBetween(checkIn, checkOut) : 0;
  const freeCancel = checkIn ? freeCancellationUntil(property.cancellationTier, checkIn) : null;

  return (
    <article className={cn("group relative", className)}>
      <div className="relative">
        <CardGallery property={property} priority={priority} />

        <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-1.5">
          {host?.isSuperhost && <SuperhostBadge />}
          {property.bookingMode === "instant" && (
            <Badge tone="neutral" size="sm" className="bg-surface/95 text-fg">
              <Zap aria-hidden />
              Instant book
            </Badge>
          )}
        </div>

        {onToggleSave && (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              onToggleSave(property.id);
            }}
            aria-pressed={saved}
            aria-label={saved ? `Remove ${property.title} from saved` : `Save ${property.title}`}
            className="absolute right-3 top-3 rounded-full p-1.5 transition-transform duration-150 hover:scale-110"
          >
            <Heart
              className={cn(
                "size-6 drop-shadow-[0_1px_2px_rgb(0_0_0/0.35)] transition-colors",
                saved ? "fill-danger text-danger" : "fill-black/25 text-white",
              )}
              aria-hidden
            />
          </button>
        )}
      </div>

      <div className="mt-3 space-y-1">
        <div className="flex items-start justify-between gap-3">
          <h3 className="min-w-0 text-h3 leading-snug transition-colors duration-150 group-hover:text-brand">
            <Link href={`/rooms/${property.slug}`} className="after:absolute after:inset-0">
              <span className="line-clamp-2">{property.title}</span>
            </Link>
          </h3>
          {property.ratingCount > 0 && (
            <Rating value={property.ratingAvg} count={property.ratingCount} size="sm" showCount={false} />
          )}
        </div>

        <p className="flex items-center gap-1.5 text-body-sm text-fg-muted">
          <MapPin className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">
            {property.neighbourhood ? `${property.neighbourhood}, ` : ""}
            {property.city}
          </span>
          {property.distanceToCentreKm != null && (
            <span className="shrink-0 text-fg-subtle tnum">· {property.distanceToCentreKm} km from centre</span>
          )}
        </p>

        <p className="flex items-center gap-1.5 text-body-sm text-fg-muted">
          <span>{typeLabel}</span>
          <span aria-hidden>·</span>
          <Users className="size-3.5 shrink-0" aria-hidden />
          <span className="tnum">
            Sleeps {property.maxOccupancy}
            {property.units[0] && property.units[0].bedrooms > 0 &&
              ` · ${property.units[0].bedrooms} bedroom${property.units[0].bedrooms === 1 ? "" : "s"}`}
          </span>
        </p>

        {freeCancel && (
          <p className="text-body-sm font-medium text-success-fg">Free cancellation available</p>
        )}

        <p className="pt-1.5 text-body">
          <span className="font-semibold text-fg tnum">
            {formatMoney(property.minNightlyMinor, property.currency)}
          </span>{" "}
          <span className="text-fg-muted">night</span>
          {nights > 0 && (
            <span className="block text-body-sm text-fg-muted tnum">
              {formatMoney(property.minNightlyMinor * nights, property.currency)} for {nights}{" "}
              {nights === 1 ? "night" : "nights"} before fees
            </span>
          )}
        </p>
      </div>
    </article>
  );
}
