"use client";

import * as React from "react";

type Theme = "light" | "dark" | "system";

type ThemeContextValue = {
  theme: Theme;
  resolvedTheme: "light" | "dark";
  setTheme: (theme: Theme) => void;
};

const ThemeContext = React.createContext<ThemeContextValue | null>(null);

export const STORAGE_KEY = "mch-theme";

/**
 * Light, not "system".
 *
 * Following the operating system meant roughly half of first-time visitors
 * landed on the dark palette and never saw the brand at full strength — the
 * deep green becomes a muted #4fa183 on near-black, which reads as grey at a
 * glance. For a marketplace whose identity a stranger is meant to remember
 * after one visit, that is a real cost.
 *
 * Dark mode is a preference worth honouring once somebody has EXPRESSED it:
 * the toggle still offers light, dark and system, and the choice persists in
 * a cookie for a year. What changed is only the assumption made before
 * anyone has chosen — inferring it from an OS setting is not the same as
 * being asked.
 */
const DEFAULT_THEME: Theme = "light";

/**
 * The preference lives in a COOKIE, not localStorage.
 *
 * It used to be localStorage plus an inline <script> in <head> that applied the
 * class before first paint. React 19 rejects inline scripts inside a component
 * ("Encountered a script tag while rendering React component"), and there is no
 * way to keep the script and silence only that warning.
 *
 * A cookie is readable on the SERVER, so the root layout can put the class on
 * <html> before the HTML is ever sent. No script, no flash, nothing to
 * hydrate. See src/app/layout.tsx.
 *
 * Cost: reading cookies() makes every route dynamic. That was a deliberate
 * trade — on a booking site the room and search pages depend on live
 * availability anyway.
 */
function readCookie(): Theme {
  /**
   * `;\s*` — the backslash matters.
   *
   * It was `;s*` for a while, which matches a literal "s", so the pattern only
   * ever matched when mch-theme happened to be the FIRST cookie. With a
   * Supabase session cookie present it never matched, readCookie always
   * returned "system", and the toggle appeared to forget the choice on every
   * refresh.
   */
  const m = document.cookie.match(/(?:^|;\s*)mch-theme=(light|dark|system)/);
  return (m?.[1] as Theme) ?? "system";
}

function writeCookie(theme: Theme) {
  // One year, site-wide, Lax. Not httpOnly: the client must read it to drive
  // the toggle, and a theme preference is not a secret.
  document.cookie = `${STORAGE_KEY}=${theme};path=/;max-age=31536000;samesite=lax`;
}

/* ------------------------------------------------------- external store */

/**
 * Theme preference lives in a cookie and the OS media query — both are
 * external stores, so `useSyncExternalStore` is the correct primitive rather
 * than mirroring them into state inside an effect.
 *
 * Using an effect here would mean rendering the wrong theme once and then
 * correcting it, which is both a cascading render and a visible flicker.
 * `getServerSnapshot` returns the neutral default so SSR and the first client
 * render agree and hydration stays clean.
 */
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(callback: () => void) {
  listeners.add(callback);

  // Cookies fire no storage event, so cross-tab sync uses BroadcastChannel.
  // Guarded: it is absent in some older WebViews, where the preference simply
  // does not propagate between tabs until reload.
  const channel =
    typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(STORAGE_KEY) : null;
  if (channel) channel.onmessage = () => emit();

  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", emit);

  return () => {
    listeners.delete(callback);
    channel?.close();
    media.removeEventListener("change", emit);
  };
}

function getStoredTheme(): Theme {
  return readCookie();
}

function getServerTheme(): Theme {
  return DEFAULT_THEME;
}

/**
 * The OS colour-scheme preference is its own external store. Reading it with
 * useSyncExternalStore means `resolvedTheme` is DERIVED rather than mirrored
 * into state, which removes the last effect-driven render from this component.
 */
function subscribeSystem(callback: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

function getSystemDark(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function getServerSystemDark(): boolean {
  return false;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = React.useSyncExternalStore(subscribe, getStoredTheme, getServerTheme);

  const systemDark = React.useSyncExternalStore(
    subscribeSystem,
    getSystemDark,
    getServerSystemDark,
  );

  const dark = theme === "dark" || (theme === "system" && systemDark);
  const resolvedTheme: "light" | "dark" = dark ? "dark" : "light";

  /**
   * Writing to <html> is a side effect on an external system — exactly what an
   * effect is for. No state is set here, so there is no cascading render.
   *
   * BOTH classes are managed, not just `dark`.
   *
   * The CSS resolves "no explicit choice" as `html:not(.light):not(.dark)`,
   * which the prefers-color-scheme block then darkens. So merely REMOVING
   * `dark` is not the same as choosing light: on a dark-OS device it lands
   * back in that media query and stays dark. Picking "Light" appeared to do
   * nothing at all until the next reload, which is exactly how this read as
   * "the theme toggle doesn't work".
   *
   * `theme`, not `dark`, drives this — "system" has to clear both classes so
   * the media query can take over again.
   */
  React.useEffect(() => {
    const root = document.documentElement;

    root.classList.toggle("dark", theme === "dark");
    root.classList.toggle("light", theme === "light");

    // Tells the browser which form controls and scrollbars to render.
    root.style.colorScheme = dark ? "dark" : "light";
  }, [theme, dark]);

  const setTheme = React.useCallback((next: Theme) => {
    writeCookie(next);
    emit();
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel(STORAGE_KEY);
      ch.postMessage(next);
      ch.close();
    }
  }, []);

  const value = React.useMemo(
    () => ({ theme, resolvedTheme, setTheme }),
    [theme, resolvedTheme, setTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = React.useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside <ThemeProvider>");
  return ctx;
}
