import type { Metadata } from "next";

import { AdminConfigScreen } from "@/components/admin/config-screen";
import { adminNav } from "@/components/layout/admin-nav";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = {
  title: "Platform configuration",
  robots: { index: false, follow: false },
};

/**
 * Fetches, then hands off to the interactive half.
 *
 * The whole page was "use client" and read  — one hardcoded
 * fixture person — so the shell greeted every admin as Emeka Nwosu.
 */
export default async function AdminConfigPage() {
  const admin = await requireMyProfile();

  return <AdminConfigScreen admin={admin} groups={await adminNav()} />;
}
