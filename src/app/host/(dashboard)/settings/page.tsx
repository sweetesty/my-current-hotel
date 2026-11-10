import type { Metadata } from "next";

import { HostSettings } from "@/components/host/host-settings";
import { getMyProperties } from "@/server/queries/properties";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = {
  title: "Settings",
  robots: { index: false, follow: false },
};

/**
 * Host settings.
 *
 * A Server Component that fetches, wrapping a client component that is
 * interactive. The page used to be "use client" in its entirety and read the
 * host from a fixture constant — which meant every host saw the same
 * fictional person's details.
 *
 * The tabs need useState, so they stay on the client; the data needs a
 * session and a database, so it is read here and passed down.
 */
export default async function HostSettingsPage() {
  const [host, properties] = await Promise.all([requireMyProfile(), getMyProperties()]);

  return <HostSettings host={host} properties={properties} />;
}
