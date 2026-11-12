import { Info } from "lucide-react";

import type { PriceBreakdown as Breakdown } from "@/lib/data/types";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * The complete price, itemised.
 *
 * Every line that contributes to the total is shown, including the ones that
 * other platforms reveal only at the final step. The total here is the number
 * the guest is charged — nothing is added later.
 */
export function PriceBreakdown({
  breakdown,
  className,
  showPayoutSplit = false,
}: {
  breakdown: Breakdown;
  className?: string;
  /** Host-facing view: also shows commission and net payout. */
  showPayoutSplit?: boolean;
}) {
  const { currency } = breakdown;

  /**
   * Defensive, because this is money on a page somebody has already paid for.
   *
   * `breakdown.lines.filter(...)` threw on a real booking whose stored
   * price_breakdown used the pricing RPC's shape and had no `lines` key at
   * all — taking the whole trip page down rather than omitting one card.
   * server/queries/bookings now normalises both shapes, which is the actual
   * fix; this is the backstop, because a booking the guest cannot open is
   * much worse than a breakdown they cannot see.
   */
  const lines = (breakdown.lines ?? []).filter((l) => l.kind !== "total");

  return (
    <div className={cn("space-y-3", className)}>
      <dl className="space-y-2.5">
        {lines.map((line) => (
          <div key={line.key} className="flex items-start justify-between gap-4">
            <dt className="min-w-0 text-body text-fg-muted">
              <span className={cn(line.kind === "discount" && "text-success-fg")}>{line.label}</span>
              {line.detail && <span className="block text-body-sm text-fg-subtle">{line.detail}</span>}
            </dt>
            <dd
              className={cn(
                "shrink-0 text-body tnum",
                line.kind === "discount" ? "font-medium text-success-fg" : "text-fg",
              )}
            >
              {line.amountMinor < 0 ? "−" : ""}
              {formatMoney(Math.abs(line.amountMinor), currency)}
            </dd>
          </div>
        ))}
      </dl>

      <div className="flex items-baseline justify-between gap-4 border-t border-border pt-3">
        <dt className="text-body-lg font-semibold text-fg">Total</dt>
        <dd className="text-h2 text-fg tnum">{formatMoney(breakdown.totalMinor, currency)}</dd>
      </div>

      <p className="flex items-start gap-2 text-body-sm text-fg-muted">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        This is the full amount. Taxes and fees are already included — nothing is added at checkout
        or on arrival.
      </p>

      {showPayoutSplit && (
        <dl className="space-y-2 rounded-lg bg-bg-subtle p-3">
          <div className="flex items-center justify-between gap-4">
            <dt className="text-body-sm text-fg-muted">Platform commission</dt>
            <dd className="text-body-sm text-fg tnum">
              −{formatMoney(breakdown.platformRevenueMinor, currency)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-border-subtle pt-2">
            <dt className="text-body font-semibold text-fg">Your payout</dt>
            <dd className="text-body font-semibold text-success-fg tnum">
              {formatMoney(breakdown.hostPayoutMinor, currency)}
            </dd>
          </div>
        </dl>
      )}
    </div>
  );
}
