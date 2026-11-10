import * as Icons from "lucide-react";
import { Info, MapPin } from "lucide-react";

import { CATEGORY_META, formatDistance, type AreaInfo } from "@/lib/data/area-info";

function CategoryIcon({ name, className }: { name: string; className?: string }) {
  const Icon = (Icons as unknown as Record<string, React.ElementType>)[name] ?? MapPin;
  return <Icon className={className} aria-hidden />;
}

/**
 * What's around the property.
 *
 * Guests choosing between two listings in the same city are really choosing
 * between two *locations*, and "15 minutes from the centre" means nothing
 * without knowing the centre of what. Distances are straight-line and labelled
 * as such — quoting a walking time we have not computed is the kind of small
 * dishonesty that gets noticed on arrival.
 */
export function AreaInfoSection({ info }: { info: AreaInfo }) {
  return (
    <div className="space-y-6">
      <div className="grid gap-x-10 gap-y-7 sm:grid-cols-2 lg:grid-cols-3">
        {CATEGORY_META.map((category) => {
          const places = info[category.key];
          if (!places?.length) return null;

          return (
            <section key={category.key}>
              <h3 className="mb-3 flex items-center gap-2 text-body font-semibold text-fg">
                <CategoryIcon name={category.icon} className="size-4 text-fg-muted" />
                {category.label}
              </h3>

              <dl className="space-y-2">
                {places.map((place) => (
                  <div
                    key={place.name}
                    className="flex items-baseline justify-between gap-4 border-b border-border-subtle pb-2 last:border-0"
                  >
                    <dt className="min-w-0 text-body-sm text-fg">
                      {place.mode && (
                        <span className="mr-1.5 text-fg-subtle capitalize">{place.mode}</span>
                      )}
                      {place.name}
                    </dt>
                    <dd className="shrink-0 text-body-sm text-fg-muted tnum">
                      {formatDistance(place.distanceKm)}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          );
        })}
      </div>

      <p className="flex items-start gap-2 text-body-sm text-fg-subtle">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        Straight-line distances from the property&apos;s approximate location. Actual travel
        distance will be longer, and in heavy traffic considerably so.
      </p>
    </div>
  );
}
