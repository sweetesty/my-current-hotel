"use client";

import * as React from "react";
import { Clock } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Counts down the inventory hold.
 *
 * The authoritative expiry lives on the booking row and is enforced server-side
 * by the hold-expiry job — this is a display of that deadline, not the deadline
 * itself. A guest who lets it lapse gets a re-quote, never a silent failure.
 */
export function HoldTimer({
  expiresAt,
  onExpire,
  className,
}: {
  expiresAt: number;
  onExpire?: () => void;
  className?: string;
}) {
  const [remaining, setRemaining] = React.useState(() => Math.max(0, expiresAt - Date.now()));

  React.useEffect(() => {
    const id = setInterval(() => {
      const next = Math.max(0, expiresAt - Date.now());
      setRemaining(next);
      if (next === 0) {
        clearInterval(id);
        onExpire?.();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [expiresAt, onExpire]);

  const minutes = Math.floor(remaining / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1000);
  const urgent = remaining < 3 * 60_000;
  const expired = remaining === 0;

  return (
    <p
      className={cn(
        "inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-body-sm font-medium",
        expired
          ? "bg-danger-bg text-danger-fg"
          : urgent
            ? "bg-warning-bg text-warning-fg"
            : "bg-bg-muted text-fg-muted",
        className,
      )}
      // Announced once a minute rather than every tick, so screen readers aren't flooded.
      aria-live={urgent ? "assertive" : "off"}
    >
      <Clock className="size-3.5" aria-hidden />
      {expired ? (
        "Your hold has expired"
      ) : (
        <>
          We&apos;re holding these dates for{" "}
          <span className="tnum font-semibold">
            {minutes}:{String(seconds).padStart(2, "0")}
          </span>
        </>
      )}
    </p>
  );
}
