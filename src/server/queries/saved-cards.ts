import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import { describeDbError } from "@/lib/db-error";

/**
 * The caller's reusable card authorizations.
 *
 * Real ones, from payments.authorization_code — what a repeat charge would
 * actually use. The payments page previously showed one entry per CURRENCY
 * the guest had ever paid in, labelled as a card.
 */

export type SavedCard = {
  authorizationCode: string;
  brand: string | null;
  last4: string | null;
  bank: string | null;
  lastUsedAt: string | null;
};

export const getMySavedCards = cache(async (): Promise<SavedCard[]> => {
  const supabase = await createClient();

  const { data, error } = await supabase.rpc("my_saved_cards");

  if (error) {
    console.error("getMySavedCards:", describeDbError(error));
    return [];
  }

  /* eslint-disable @typescript-eslint/no-explicit-any */
  return ((data ?? []) as any[]).map((row) => ({
    authorizationCode: row.authorization_code as string,
    brand: (row.brand as string) ?? null,
    last4: (row.last4 as string) ?? null,
    bank: (row.bank as string) ?? null,
    lastUsedAt: (row.last_used_at as string) ?? null,
  }));
});
