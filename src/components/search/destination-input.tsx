"use client";

import * as React from "react";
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
  /** Which edge the suggestion panel hangs from. */
  align?: "start" | "center";
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(-1);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const suggestions = React.useMemo(() => suggestDestinations(value), [value]);
  const recent = useRecentSearches();

  // Recent searches only make sense on an empty query — once the visitor starts
  // typing, matches are more useful than history.
  const showRecent = !value.trim() && recent.length > 0;

  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  // Reset the active option during render when the query changes.
  const [lastValue, setLastValue] = React.useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    setActiveIndex(-1);
  }

  function commit(s: Suggestion) {
    onChange(s.kind === "property" ? s.label : s.label.split(",")[0]!.trim());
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
      <div className="relative">
        {showIcon && (
          <Search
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
          className={cn(
            "h-full w-full rounded-md bg-transparent pr-8 text-body text-fg outline-none",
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

      {open && (suggestions.length > 0 || showRecent) && (
        <div
          className={cn(
            /*
             * Width follows the FIELD, with a floor for the narrow hero card.
             *
             * It was a flat `w-[min(92vw,22rem)]` — 22rem regardless of the
             * input it belongs to. Inside the homepage hero, whose card is
             * narrower than that, the panel spilled out past the card's right
             * edge and read as a detached, scattered list rather than as a
             * dropdown attached to the box above it.
             *
             * `min-w` keeps it usable when the field itself is very narrow;
             * `max-w-[92vw]` keeps it on screen on a phone.
             */
            "absolute top-[calc(100%+10px)] z-50 max-h-[70vh] w-full min-w-[min(92vw,18rem)] max-w-[92vw] overflow-y-auto rounded-xl border border-border bg-surface-overlay shadow-e4 animate-scale-in",
            align === "center" ? "left-1/2 -translate-x-1/2" : "left-0",
          )}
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
        </div>
      )}
    </div>
  );
}
