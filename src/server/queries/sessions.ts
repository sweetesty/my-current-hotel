import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";

/**
 * Active sessions, for the security screen.
 *
 * The card used to render one hardcoded row reading "This device / Active —".
 * It could not name the device and could not list any other session, which
 * makes it useless for the one question it exists to answer: is somebody else
 * signed in to my account? See 0044.
 */

export type ActiveSession = {
  id: string;
  /** "Chrome on Windows" — derived, see describeDevice. */
  device: string;
  ip: string | null;
  createdAt: string;
  lastSeenAt: string;
  isCurrent: boolean;
  /** False when the label came from GoTrue rather than from the browser. */
  deviceRecorded: boolean;
};

/**
 * A user-agent string, as a person would describe it.
 *
 * Deliberately not a UA-parsing library. This renders one line on one screen,
 * the full strings are long and change constantly, and a wrong-but-plausible
 * answer ("Safari on Windows") is worse than a vague one. Anything unrecognised
 * falls through to "Unknown device" rather than being guessed at.
 *
 * Order matters throughout: Edge's UA contains "Chrome", Chrome's contains
 * "Safari", and almost every mobile UA contains "Mozilla".
 */
export function describeDevice(ua: string | null): string {
  if (!ua) return "Unknown device";

  // Server-side tooling, not a person's browser. Worth naming plainly so a
  // session created by a script is not mistaken for a stranger's laptop.
  if (/^node(\.js)?$/i.test(ua.trim())) return "Server or script";

  const browser =
    /\bEdg[A-Z]?\//.test(ua) ? "Edge"
    : /\bOPR\/|\bOpera\b/.test(ua) ? "Opera"
    : /\bSamsungBrowser\//.test(ua) ? "Samsung Internet"
    : /\bFirefox\/|\bFxiOS\//.test(ua) ? "Firefox"
    : /\bCriOS\//.test(ua) ? "Chrome"
    : /\bChrome\//.test(ua) ? "Chrome"
    : /\bSafari\//.test(ua) ? "Safari"
    : null;

  const os =
    /\bWindows NT\b/.test(ua) ? "Windows"
    : /\biPhone\b/.test(ua) ? "iPhone"
    : /\biPad\b/.test(ua) ? "iPad"
    // "like Mac OS X" appears in iOS UAs, so Apple mobile is tested first.
    : /\bMac OS X\b|\bMacintosh\b/.test(ua) ? "Mac"
    : /\bAndroid\b/.test(ua) ? "Android"
    : /\bCrOS\b/.test(ua) ? "ChromeOS"
    : /\bLinux\b/.test(ua) ? "Linux"
    : null;

  if (browser && os) return `${browser} on ${os}`;
  if (browser) return browser;
  if (os) return os;
  return "Unknown device";
}

export const getMySessions = cache(async (): Promise<ActiveSession[]> => {
  const supabase = await createClient();

  const { data, error } = await supabase.rpc("my_sessions");

  if (error) {
    /**
     * An empty list, not a thrown error.
     *
     * The rest of the security screen — password, MFA, sign out everywhere —
     * still works and still matters. Taking the whole page down because one
     * informational card could not load would remove the controls somebody
     * came here to use.
     */
    console.error("getMySessions:", error.message);
    return [];
  }

  return (data ?? []).map((row) => ({
    id: row.id as string,
    device: describeDevice(row.user_agent as string | null),
    ip: (row.ip as string | null) ?? null,
    createdAt: row.created_at as string,
    lastSeenAt: row.last_seen_at as string,
    isCurrent: Boolean(row.is_current),
    deviceRecorded: Boolean(row.device_recorded),
  }));
});
