"use client";

import * as React from "react";

/**
 * Recent searches.
 *
 * Stored in localStorage, not on the server: a search history is a privacy
 * liability with little upside in storing it centrally, and it has to work for
 * signed-out visitors anyway. Signed-in users get server-side *saved searches*
 * with alerts, which is a different, explicitly opted-in feature.
 */

const KEY = "mch-recent-searches";
const MAX = 6;

export type RecentSearch = {
  id: string;
  place: string;
  label: string;
  checkIn?: string;
  checkOut?: string;
  adults: number;
  children: number;
  rooms: number;
  href: string;
  at: number;
};

function read(): RecentSearch[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RecentSearch[]) : [];
  } catch {
    return [];
  }
}

function write(list: RecentSearch[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
  } catch {
    // Private browsing or a full quota — recent searches are not worth throwing over.
  }
  window.dispatchEvent(new Event("mch:recent-searches"));
}

export function recordSearch(entry: Omit<RecentSearch, "id" | "at">) {
  if (!entry.place) return;
  const existing = read();
  // Same place + same dates collapses rather than stacking duplicates.
  const dedupeKey = `${entry.place}|${entry.checkIn ?? ""}|${entry.checkOut ?? ""}`;
  const filtered = existing.filter(
    (e) => `${e.place}|${e.checkIn ?? ""}|${e.checkOut ?? ""}` !== dedupeKey,
  );
  write([{ ...entry, id: dedupeKey, at: Date.now() }, ...filtered]);
}

export function clearRecentSearches() {
  write([]);
}

export function removeRecentSearch(id: string) {
  write(read().filter((e) => e.id !== id));
}

/** Subscribes to changes so every mounted search bar stays in sync. */
export function useRecentSearches() {
  const [items, setItems] = React.useState<RecentSearch[]>([]);

  React.useEffect(() => {
    const sync = () => setItems(read());
    sync();
    window.addEventListener("mch:recent-searches", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("mch:recent-searches", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  return items;
}
