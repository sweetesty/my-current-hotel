import Link from "next/link";

import { brand } from "@/lib/brand";
import { cn } from "@/lib/utils";

/**
 * The mark: a horizontal bar with a rounded form resting on it — a bird on a
 * branch, a pillow on a bed, a pin on a horizon. One path, legible at 16px.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={cn("size-8", className)}
      fill="none"
      aria-hidden
      focusable="false"
    >
      <rect x="3" y="21" width="26" height="3.2" rx="1.6" fill="currentColor" />
      <path
        d="M10.5 21c0-4.6 2.7-8.2 6.2-8.2 2.9 0 4.6 1.9 4.6 4.2 0 1.6-.9 2.8-2.2 3.3l3.1 .7"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="19.4" cy="10.2" r="2" fill="currentColor" />
    </svg>
  );
}

export function Logo({
  className,
  markClassName,
  href = "/",
  showWordmark = true,
}: {
  className?: string;
  markClassName?: string;
  href?: string;
  showWordmark?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn("inline-flex items-center gap-2 rounded-md text-brand", className)}
      aria-label={`${brand.name} — home`}
    >
      <LogoMark className={cn("size-7 shrink-0", markClassName)} />
      {showWordmark && (
        <span className="font-display text-[19px] leading-none tracking-tight text-fg">
          <span className="font-normal">{brand.wordmark.lead}</span>
          <span className="font-semibold">{brand.wordmark.trail}</span>
        </span>
      )}
    </Link>
  );
}
