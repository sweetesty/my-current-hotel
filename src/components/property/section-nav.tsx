"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

const SECTIONS = [
  { id: "overview", label: "Overview" },
  { id: "rooms", label: "Rooms & prices" },
  { id: "facilities", label: "Facilities" },
  { id: "location", label: "Location" },
  { id: "reviews", label: "Reviews" },
  { id: "policies", label: "Policies" },
] as const;

/**
 * Sticky in-page navigation.
 *
 * A listing page is long — on a hotel with several room types it can be four or
 * five screens — and the thing a guest actually wants is usually "prices" or
 * "cancellation". Making them scroll past everything to find it is a tax on the
 * people closest to booking.
 *
 * Uses IntersectionObserver rather than scroll offsets so the active state
 * stays correct regardless of section height or sticky header overlap.
 */
export function SectionNav({ available }: { available?: string[] }) {
  const [active, setActive] = React.useState<string>("overview");

  const sections = React.useMemo(
    () => (available ? SECTIONS.filter((s) => available.includes(s.id)) : [...SECTIONS]),
    [available],
  );

  React.useEffect(() => {
    const elements = sections
      .map((s) => document.getElementById(s.id))
      .filter((el): el is HTMLElement => el !== null);

    if (!elements.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        // Pick the entry nearest the top of the viewport that is actually
        // intersecting — "most visible" alone flickers between tall sections.
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);

        if (visible[0]) setActive(visible[0].target.id);
      },
      {
        // Top offset accounts for the sticky header plus this bar.
        rootMargin: "-140px 0px -60% 0px",
        threshold: 0,
      },
    );

    for (const el of elements) observer.observe(el);
    return () => observer.disconnect();
  }, [sections]);

  function jump(event: React.MouseEvent<HTMLAnchorElement>, id: string) {
    event.preventDefault();
    const el = document.getElementById(id);
    if (!el) return;

    // Offset for the sticky chrome so the heading isn't hidden underneath it.
    const top = el.getBoundingClientRect().top + window.scrollY - 128;
    window.scrollTo({ top, behavior: "smooth" });

    // Move focus for keyboard and screen-reader users — scrolling alone leaves
    // focus stranded at the top of the document.
    el.setAttribute("tabindex", "-1");
    el.focus({ preventScroll: true });
    setActive(id);
  }

  return (
    <nav
      aria-label="Sections of this listing"
      className="sticky top-16 z-30 -mx-4 border-b border-border-subtle bg-surface/90 backdrop-blur-xl sm:-mx-6"
    >
      <ul className="scrollbar-none mx-auto flex max-w-[1320px] gap-1 overflow-x-auto px-4 sm:px-6">
        {sections.map((section) => {
          const isActive = active === section.id;
          return (
            <li key={section.id} className="shrink-0">
              <a
                href={`#${section.id}`}
                onClick={(e) => jump(e, section.id)}
                aria-current={isActive ? "true" : undefined}
                className={cn(
                  "block border-b-2 px-4 py-3 text-body-sm font-medium transition-colors",
                  isActive
                    ? "border-brand text-brand"
                    : "border-transparent text-fg-muted hover:border-border-strong hover:text-fg",
                )}
              >
                {section.label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
