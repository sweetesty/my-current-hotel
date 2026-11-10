import type { Metadata } from "next";

import { AccountPrivacy } from "@/components/account/account-privacy";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = {
  title: "Privacy",
  robots: { index: false, follow: false },
};

/**
 * Fetches, then hands off to the interactive half.
 *
 * The page used to be "use client" in its entirety and read `currentGuest` —
 * one hardcoded fixture person — so every signed-in user saw the same name,
 * email and preferences regardless of who they actually were.
 */
export default async function Page() {
  const user = await requireMyProfile();

  return <AccountPrivacy user={user} />;
}
