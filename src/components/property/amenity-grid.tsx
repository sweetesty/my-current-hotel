"use client";

import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as Icons from "lucide-react";
import { Check, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { AMENITIES, AMENITY_BY_KEY, AMENITY_GROUPS } from "@/lib/data/taxonomy";
import { cn } from "@/lib/utils";

/** Resolve a lucide icon by name, falling back to a tick so nothing renders blank. */
function AmenityIcon({ name, className }: { name?: string; className?: string }) {
  const Icon = (name && (Icons as unknown as Record<string, React.ElementType>)[name]) || Check;
  return <Icon className={className} aria-hidden />;
}

export function AmenityGrid({
  amenityKeys,
  previewCount = 10,
}: {
  amenityKeys: string[];
  previewCount?: number;
}) {
  const [open, setOpen] = React.useState(false);
  const owned = new Set(amenityKeys);

  // Highlights first, then everything else in taxonomy order.
  const ordered = [...amenityKeys].sort((a, b) => {
    const ha = AMENITY_BY_KEY[a]?.isHighlight ? 0 : 1;
    const hb = AMENITY_BY_KEY[b]?.isHighlight ? 0 : 1;
    return ha - hb;
  });

  const preview = ordered.slice(0, previewCount);

  return (
    <>
      <ul className="grid gap-x-8 gap-y-3.5 sm:grid-cols-2">
        {preview.map((key) => {
          const a = AMENITY_BY_KEY[key];
          return (
            <li key={key} className="flex items-center gap-3 text-body text-fg">
              <AmenityIcon name={a?.icon} className="size-4.5 shrink-0 text-fg-muted" />
              {a?.label ?? key}
            </li>
          );
        })}
      </ul>

      {ordered.length > previewCount && (
        <Dialog.Root open={open} onOpenChange={setOpen}>
          <Dialog.Trigger asChild>
            <Button variant="secondary" className="mt-6">
              Show all {ordered.length} amenities
            </Button>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/45 animate-fade-in" />
            <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 flex max-h-[88vh] flex-col rounded-t-2xl border-t border-border bg-surface animate-slide-up sm:inset-0 sm:m-auto sm:h-fit sm:max-h-[82vh] sm:max-w-2xl sm:rounded-2xl sm:border">
              <div className="flex items-center justify-between border-b border-border-subtle px-6 py-4">
                <Dialog.Title className="text-h2">What this place offers</Dialog.Title>
                <Dialog.Close asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="Close">
                    <X aria-hidden />
                  </Button>
                </Dialog.Close>
              </div>

              <div className="flex-1 space-y-7 overflow-y-auto px-6 py-5">
                {AMENITY_GROUPS.map((group) => {
                  const inGroup = AMENITIES.filter((a) => a.group === group.key);
                  const present = inGroup.filter((a) => owned.has(a.key));
                  const absent = inGroup.filter((a) => !owned.has(a.key) && a.isFilterable);
                  if (!present.length && !absent.length) return null;

                  return (
                    <section key={group.key}>
                      <h3 className="mb-3 text-h3">{group.label}</h3>
                      <ul className="space-y-2.5">
                        {present.map((a) => (
                          <li key={a.key} className="flex items-center gap-3 text-body text-fg">
                            <AmenityIcon name={a.icon} className="size-4.5 shrink-0 text-fg-muted" />
                            {a.label}
                          </li>
                        ))}
                        {/* Showing what is NOT offered prevents the single most common
                            arrival complaint: an assumption the listing never made. */}
                        {absent.map((a) => (
                          <li
                            key={a.key}
                            className="flex items-center gap-3 text-body text-fg-subtle line-through decoration-fg-subtle/40"
                          >
                            <AmenityIcon name={a.icon} className="size-4.5 shrink-0" />
                            {a.label}
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })}
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </>
  );
}

/** The six headline amenities shown above the fold. */
export function AmenityHighlights({ amenityKeys }: { amenityKeys: string[] }) {
  const highlights = amenityKeys
    .map((k) => AMENITY_BY_KEY[k])
    .filter((a): a is NonNullable<typeof a> => !!a?.isHighlight)
    .slice(0, 6);

  if (!highlights.length) return null;

  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {highlights.map((a) => (
        <li key={a.key} className="flex items-start gap-3">
          <span className={cn("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-bg-muted text-fg-muted")}>
            <AmenityIcon name={a.icon} className="size-4.5" />
          </span>
          <span className="text-body text-fg">{a.label}</span>
        </li>
      ))}
    </ul>
  );
}
