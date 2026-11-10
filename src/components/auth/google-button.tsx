"use client";

import * as React from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";

/**
 * Continue with Google.
 *
 * Shared between sign-in and sign-up deliberately: with OAuth there is no
 * difference between the two. Google tells us who they are, and Supabase
 * either finds that account or creates it. Two buttons calling the same
 * provider with different copy would imply a distinction that does not exist,
 * and someone who signed up with Google and later clicks "sign in with
 * Google" must land in the same account rather than being told they already
 * have one.
 */

/**
 * Google's mark, inline.
 *
 * Inline SVG rather than a file or a CDN image: the strict CSP blocks remote
 * images, and an <img> that fails to load leaves a button reading "Continue
 * with" beside empty space. The fills are Google's own brand colours and are
 * fixed rather than currentColor — their guidelines require the mark be shown
 * unaltered, so it must not take on the theme.
 */
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden focusable="false" className="size-[1.125rem]">
      <path
        fill="#4285F4"
        d="M45.12 24.5c0-1.56-.14-3.06-.4-4.5H24v8.51h11.84c-.51 2.75-2.06 5.08-4.39 6.64v5.52h7.11c4.16-3.83 6.56-9.47 6.56-16.17z"
      />
      <path
        fill="#34A853"
        d="M24 46c5.94 0 10.92-1.97 14.56-5.33l-7.11-5.52c-1.97 1.32-4.49 2.1-7.45 2.1-5.73 0-10.58-3.87-12.31-9.07H4.34v5.7C7.96 41.07 15.4 46 24 46z"
      />
      <path
        fill="#FBBC05"
        d="M11.69 28.18c-.44-1.32-.69-2.73-.69-4.18s.25-2.86.69-4.18v-5.7H4.34A21.99 21.99 0 0 0 2 24c0 3.55.85 6.91 2.34 9.88l7.35-5.7z"
      />
      <path
        fill="#EA4335"
        d="M24 10.75c3.23 0 6.13 1.11 8.41 3.29l6.31-6.31C34.91 4.18 29.93 2 24 2 15.4 2 7.96 6.93 4.34 14.12l7.35 5.7c1.73-5.2 6.58-9.07 12.31-9.07z"
      />
    </svg>
  );
}

export function GoogleButton({ next, label = "Continue with Google" }: { next?: string; label?: string }) {
  const [redirecting, setRedirecting] = React.useState(false);

  async function start() {
    setRedirecting(true);

    /**
     * `next` is forwarded to our callback, which re-validates it.
     *
     * The open-redirect guard belongs on the server: this value reaches it
     * from a URL anyone can craft and put in front of a user, and the moment
     * just after authentication is the worst possible time to send someone
     * off-site carrying our domain's trust.
     */
    const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "";
    const redirectTo = `${window.location.origin}/auth/callback${
      safeNext ? `?next=${encodeURIComponent(safeNext)}` : ""
    }`;

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo },
    });

    // On success Supabase navigates away, so nothing below runs. Only
    // failures return here.
    if (error) {
      setRedirecting(false);
      const unsupported = /unsupported provider|not enabled/i.test(error.message);
      toast.error(unsupported ? "Google sign-in isn't switched on yet" : "Could not continue", {
        description: unsupported
          ? "Use your email and password for now."
          : error.message,
      });
    }
  }

  return (
    <Button
      type="button"
      variant="secondary"
      block
      loading={redirecting}
      loadingText="Redirecting…"
      disabled={redirecting}
      onClick={start}
      leadingIcon={<GoogleMark />}
    >
      {label}
    </Button>
  );
}
