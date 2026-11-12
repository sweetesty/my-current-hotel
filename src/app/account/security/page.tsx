import type { Metadata } from "next";

import { AccountSecurity } from "@/components/account/account-security";
import { requireMyProfile } from "@/server/queries/profiles";
import { getMySessions } from "@/server/queries/sessions";

export const metadata: Metadata = {
  title: "Security",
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
  const [user, sessions] = await Promise.all([requireMyProfile(), getMySessions()]);

  return <AccountSecurity user={user} sessions={sessions} />;
}
