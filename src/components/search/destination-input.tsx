"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Building2, Clock, Globe, Map, MapPin, Search, X } from "lucide-react";

import { suggestDestinations, type Suggestion } from "@/lib/data/destinations";
import { removeRecentSearch, useRecentSearches } from "@/lib/recent-searches";
import { cn } from "@/lib/utils";

const ICONS = { MapPin, Globe, Building2, Map } as const;

/**
 * Destination combobox with keyboard-complete behaviour.
 *
 * Implements the WAI-ARIA combobox pattern directly rather than through a
 * library: the listbox must be reachable by arrow keys, announce its option
 * count, and commit on Enter without submitting the surrounding form.
 */
export function DestinationInput({
  value,
  onChange,
  onSelect,
  placeholder = "Where are you going?",
  autoFocus,
  className,
  inputClassName,
  id = "destination",
  showIcon = true,
  align = "start",
  icon: Icon = Search,
}: {
  value: string;
  onChange: (value: string) => void;
  onSelect?: (suggestion: Suggestion) => void;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
  inputClassName?: string;
  id?: string;
  /** Hidden in the compact header bar, where the submit button already carries a magnifier. */
  showIcon?: boolean;
  /**
   * Leading icon, when a caller wants something other than the magnifier.
   *
   * Exists so the component can own the ENTIRE field rather than being
   * dropped inside somebody else's box next to their own icon — the
   * suggestions panel anchors to this component's root, so anything
   * sitting outside it pushes the panel out of alignment with the field.
   */
  icon?: React.ComponentType<{ className?: string }>;
  /** Which edge the suggestion panel hangs from. */
  align?: "start" | "center";
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(-1);
  const rootRef = React.useRef<HTMLDivElement>(null);
  /**
   * The panel lives in a PORTAL, so it is not a DOM descendant of rootRef.
   *
   * Without its own ref the outside-click check below treats every press on
   * a suggestion as a press outside, closes the panel on pointerdown, and
   * the click never lands on the button that was there a moment ago. On a
   * mouse this is occasionally survivable; on touch it never is, which is
   * why tapping a destination did nothing at all on a phone.
   */
  const panelRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const suggestions = React.useMemo(() => suggestDestinations(value), [value]);
  const recent = useRecentSearches();

  // Recent searches only make sense on an empty query — once the visitor starts
  // typing, matches are more useful than history.
  const showRecent = !value.trim() && recent.length > 0;

  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      const insideField = rootRef.current?.contains(target);
      const insidePanel = panelRef.current?.contains(target);
      if (!insideField && !insidePanel) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  /**
   * Fit the panel to the space that actually exists.
   *
   * It was a flat `max-h-[70vh]` hanging below the field, which is a fraction
   * of the WINDOW and says nothing about how much room is left BELOW THE
   * FIELD. On the homepage the search card sits low, so the list ran off the
   * bottom of the screen and the last few destinations could only be reached
   * by scrolling the page behind an open dropdown.
   *
   * Measured rather than guessed, and flipped above the field when there is
   * meaningfully more room up there — which is what makes it usable on a
   * short window or a phone in landscape.
   */
  const [panel, setPanel] = React.useState<{
    maxHeight: number;
    top: number;
    left: number;
    width: number;
  } | null>(null);

  React.useEffect(() => {
    if (!open) return;

    const measure = () => {
      const field = rootRef.current;
      if (!field) return;

      const rect = field.getBoundingClientRect();
      const GAP = 10;
      // Keep a little clear of the viewport edge so the panel never looks
      // welded to the bottom of the screen.
      const MARGIN = 16;

      const below = window.innerHeight - rect.bottom - GAP - MARGIN;
      const above = rect.top - GAP - MARGIN;

      /**
       * Flip only when it is clearly worth it.
       *
       * A small advantage upward is not worth the disorientation of the list
       * jumping to the other side of the field, so flipping requires both
       * that below is cramped AND that above is genuinely roomier.
       */
      const flip = below < 240 && above > below;
      const space = flip ? above : below;
      const maxHeight = Math.max(180, Math.min(space, 460));

      /**
       * Width follows the FIELD, clamped to the viewport.
       *
       * A floor of 240 keeps it usable when the field itself is very narrow —
       * the compact header bar — without the old min-w-18rem that made it
       * overhang the hero card.
       */
      const width = Math.min(Math.max(rect.width, 240), window.innerWidth - 2 * MARGIN);
      const left = Math.min(Math.max(MARGIN, rect.left), window.innerWidth - width - MARGIN);

      setPanel({
        maxHeight,
        width,
        left,
        top: flip ? rect.top - GAP - maxHeight : rect.bottom + GAP,
      });
    };

    measure();
    window.addEventListener("resize", measure);
    // `true` to catch scrolls in any ancestor, not just the window — the card
    // can sit inside its own scrolling region.
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open]);

  // Reset the active option during render when the query changes.
  const [lastValue, setLastValue] = React.useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    setActiveIndex(-1);
  }

  function commit(s: Suggestion) {
    /**
     * The whole label, as shown.
     *
     * This stored only the part before the comma, so choosing
     * "Lagos, Nigeria" left "Lagos" in the box — the country silently
     * dropped from the thing the guest had just picked. It was done to make
     * resolvePlace find the city; that function now understands the fuller
     * form, so the display and the search agree.
     */
    onChange(s.label);
    onSelect?.(s);
    setOpen(false);
    inputRef.current?.blur();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return setOpen(true);
      const delta = e.key === "ArrowDown" ? 1 : -1;
      setActiveIndex((i) => (i + delta + suggestions.length) % suggestions.length);
      return;
    }
    if (e.key === "Enter" && open && activeIndex >= 0) {
      e.preventDefault();
      commit(suggestions[activeIndex]!);
      return;
    }
    if (e.key === "Escape") {
      setOpen(false);
    }
  }

  const listboxId = `${id}-listbox`;

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      {/* Fills the root so the input spans whatever box the caller styled. */}
      <div className="relative h-full">
        {showIcon && (
          <Icon
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
            aria-hidden
          />
        )}
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={activeIndex >= 0 ? `${id}-opt-${activeIndex}` : undefined}
          autoComplete="off"
          autoFocus={autoFocus}
          value={value}
          placeholder={placeholder}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          /*
           * Inline, because the class versions lose.
           *
           * globals.css ends with one focus treatment for everything:
           *
           *     :focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px }
           *
           * `outline-none` is specificity (0,1,0) — a tie with that rule,
           * decided by source order, and the base rule comes later in the
           * file than the Tailwind import. `focus-visible:outline-none` ought
           * to win at (0,2,0), but Tailwind v4 did not emit it here. An
           * inline style outranks every stylesheet rule regardless, which is
           * the right tool for a declaration that must not be overridden.
           *
           * This is the green pill: an outline drawn around the INPUT, inset
           * from the bordered box it sits in, so it never matched the field.
           * Focus is not lost — the field box carries the ring via
           * `focus-within`, at the control's real size.
           */
          style={{ outline: "none" }}
          className={cn(
            /*
             * `focus-visible:outline-none`, not plain `outline-none`.
             *
             * globals.css applies one focus treatment to everything:
             *
             *     :focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px }
             *
             * Both that and `outline-none` have specificity (0,1,0), and the
             * base rule sits AFTER the Tailwind import in the same file — so
             * it wins the tie and repaints the outline the instant the input
             * takes focus. That is the green pill: an outline drawn around the
             * INPUT, inset from the bordered field it sits inside, so it never
             * lined up with the box the eye reads as the control.
             *
             * The variant compiles to `.focus-visible\\:outline-none:focus-visible`
             * — specificity (0,2,0) — which outranks it.
             *
             * Focus is NOT being removed: the field box now carries the ring
             * via `focus-within`, so the indicator is still there and now
             * matches the control's real size.
             */
            "h-full w-full rounded-md bg-transparent pr-8 text-body text-fg",
            showIcon ? "pl-10" : "pl-0",
            "placeholder:text-fg-subtle",
            inputClassName,
          )}
        />
        {value && (
          <button
            type="button"
            onClick={() => {
              onChange("");
              inputRef.current?.focus();
            }}
            className="absolute right-1 top-1/2 -translate-y-1/2 rounded-full p-1 text-fg-subtle transition-colors hover:bg-bg-muted hover:text-fg"
            aria-label="Clear destination"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        )}
      </div>

      {open &&
        panel &&
        (suggestions.length > 0 || showRecent) &&
        createPortal(
        /**
         * Rendered into document.body, not beside the input.
         *
         * As an absolutely-positioned child it was at the mercy of every
         * ancestor: the hero card's `.stagger` animation gives each field its
         * own stacking context, so a z-50 panel still painted UNDER the fields
         * below it, and any ancestor with overflow could clip it. Chasing that
         * with z-index on each wrapper works until the next container appears.
         *
         * A portal escapes all of it at once — the same thing Radix does for
         * the date and guest popovers in that card. The cost is that position
         * must be supplied rather than inherited, which is what the measuring
         * effect above is for.
         */
        <div
          ref={panelRef}
          className={cn(
            "fixed z-[100] overflow-y-auto overscroll-contain rounded-xl border border-border",
            "bg-surface-overlay shadow-e4 animate-scale-in",
          )}
          style={{
            top: panel.top,
            left: panel.left,
            width: panel.width,
            maxHeight: panel.maxHeight,
          }}
        >
          {showRecent && (
            <section className="border-b border-border-subtle pb-2">
              <p className="px-4 pb-2 pt-3 text-overline text-fg-subtle">Recent searches</p>
              <ul>
                {recent.map((r) => (
                  <li key={r.id} className="group/recent relative">
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        router.push(r.href);
                      }}
                      className="flex w-full items-center gap-3 px-4 py-2.5 pr-11 text-left transition-colors hover:bg-bg-subtle"
                    >
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-bg-muted text-fg-muted">
                        <Clock className="size-4" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-body text-fg">{r.label}</span>
                        <span className="block truncate text-body-sm text-fg-muted tnum">
                          {r.adults + r.children} guest
                          {r.adults + r.children === 1 ? "" : "s"} · {r.rooms} room
                          {r.rooms === 1 ? "" : "s"}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeRecentSearch(r.id);
                      }}
                      aria-label={`Remove ${r.label} from recent searches`}
                      className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-fg-subtle opacity-0 transition-opacity hover:bg-bg-muted hover:text-fg focus-visible:opacity-100 group-hover/recent:opacity-100"
                    >
                      <X className="size-3.5" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <p className="px-4 pb-2 pt-3 text-overline text-fg-subtle">
            {value ? "Matches" : "Popular destinations"}
          </p>
          <ul id={listboxId} role="listbox" aria-label="Destination suggestions" className="pb-2">
            {suggestions.map((s, i) => {
              const Icon = ICONS[s.icon];
              return (
                <li key={s.id} id={`${id}-opt-${i}`} role="option" aria-selected={i === activeIndex}>
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(i)}
                    onClick={() => commit(s)}
                    className={cn(
                      "flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors",
                      i === activeIndex ? "bg-bg-muted" : "hover:bg-bg-subtle",
                    )}
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-bg-muted text-fg-muted">
                      <Icon className="size-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body text-fg">{s.label}</span>
                      <span className="block truncate text-body-sm text-fg-muted">{s.sublabel}</span>
                    </span>
                    {s.count != null && s.count > 0 && (
                      <span className="shrink-0 text-caption text-fg-subtle tnum">
                        {s.count} {s.count === 1 ? "stay" : "stays"}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>,
          document.body,
        )}
    </div>
  );
}
