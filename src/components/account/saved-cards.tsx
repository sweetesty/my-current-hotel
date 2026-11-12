"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CreditCard } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { forgetSavedCardAction } from "@/server/actions/saved-cards";
import type { SavedCard } from "@/server/queries/saved-cards";

/**
 * The cards a guest can be charged on again, and a Remove that removes.
 *
 * The list this replaces was one row per CURRENCY the guest had ever paid in,
 * each labelled "Card ending ••••" with no digits, beside a Remove button
 * with no handler. Nothing about it was true.
 */
export function SavedCards({ cards }: { cards: SavedCard[] }) {
  const router = useRouter();
  const [removing, setRemoving] = React.useState<string | null>(null);

  if (cards.length === 0) {
    return (
      <div className="p-5 pt-0">
        <p className="text-body-sm text-fg-muted">
          Nothing saved. A card is kept only after a successful payment, and only so you can use it
          again.
        </p>
      </div>
    );
  }

  function remove(card: SavedCard) {
    setRemoving(card.authorizationCode);

    void (async () => {
      const result = await forgetSavedCardAction({
        authorizationCode: card.authorizationCode,
      });
      setRemoving(null);

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      toast.success("Card removed", {
        description: "It will not be offered for a repeat payment again.",
      });
      router.refresh();
    })();
  }

  return (
    <ul className="divide-y divide-border-subtle">
      {cards.map((card) => (
        <li key={card.authorizationCode} className="flex flex-wrap items-center gap-4 p-5">
          <CreditCard className="size-5 shrink-0 text-fg-subtle" aria-hidden />
          <div className="min-w-40 flex-1">
            <p className="text-body font-medium text-fg">
              {card.brand ? `${card.brand} ` : "Card "}
              ending •••• {card.last4 ?? "????"}
            </p>
            <p className="text-body-sm text-fg-muted">
              {card.bank ? `${card.bank} · ` : ""}
              {card.lastUsedAt
                ? `last used ${formatDate(card.lastUsedAt.slice(0, 10), "en-GB")}`
                : "not used yet"}
            </p>
          </div>
          <Button
            size="sm"
            variant="ghost"
            className="text-danger-fg"
            disabled={removing === card.authorizationCode}
            onClick={() => remove(card)}
          >
            {removing === card.authorizationCode ? "Removing…" : "Remove"}
          </Button>
        </li>
      ))}
    </ul>
  );
}
