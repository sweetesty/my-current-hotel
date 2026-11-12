"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { createClient } from "@/lib/supabase/client";

/**
 * Tells the server what this browser actually is.
 *
 * 0048 records the browser's user agent during the OAuth callback, which
 * fixes every sign-in from then on. It cannot fix a session that already
 * exists — and the whole point of the Active sessions card is the sessions
 * you already have. Without this, somebody who signed in with Google before
 * the migration keeps seeing their own laptop described as "Server or script"
 * until they sign out and back in, which is a strange thing to ask of
 * somebody who came to this screen worried about an intruder.
 *
 * Rendered invisibly beside the card. `navigator.userAgent` here is genuinely
 * this browser's; the session id is taken from the JWT inside the function,
 * so this cannot describe anybody else's session — see 0048.
 */
export function RecordThisDevice({ needsRecording }: { needsRecording: boolean }) {
  const router = useRouter();

  React.useEffect(() => {
    /**
     * Only when the server says the label is missing or stale.
     *
     * The parent compares what it rendered against what the browser would
     * report, so the common case — already recorded — costs nothing. Writing
     * on every visit would be a round trip per page view for a value that
     * changes about once a year.
     */
    if (!needsRecording) return;

    let cancelled = false;

    (async () => {
      const supabase = createClient();
      const { error } = await supabase.rpc("record_session_device", {
        p_user_agent: navigator.userAgent,
        // The IP is the server's to observe, not the browser's to claim.
        p_ip: undefined,
      });

      if (error) {
        console.warn("record_session_device:", error.message);
        return;
      }

      /**
       * Refresh so the card re-renders with the real name.
       *
       * Guarded by `cancelled` because router.refresh() on an unmounted
       * component is a React warning and, worse, a refresh nobody is waiting
       * for.
       */
      if (!cancelled) router.refresh();
    })();

    return () => {
      cancelled = true;
    };
  }, [needsRecording, router]);

  return null;
}
