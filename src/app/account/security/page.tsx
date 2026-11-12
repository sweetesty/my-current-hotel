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
/**
 * Why somebody arrived here matters.
 *
 * requireAdmin() sends an admin without a second factor to
 * /account/security?enrol=mfa&reason=admin — a deliberate rule, since an
 * admin account can refund money and suspend people. But the page ignored
 * the parameters entirely, so tapping "Admin console" silently produced
 * "Login and security" with no explanation. It reads as a broken link, and
 * the person has no idea what to do to get where they were going.
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ enrol?: string; reason?: string }>;
}) {
  const [{ enrol, reason }, user, sessions] = await Promise.all([
    searchParams,
    requireMyProfile(),
    getMySessions(),
  ]);

  return (
    <AccountSecurity
      user={user}
      sessions={sessions}
      mfaRequiredFor={enrol === "mfa" && reason === "admin" ? "admin" : undefined}
    />
  );
}
