/**
 * Which onboarding steps does a given host already satisfy?
 *
 * "New listing" kept opening on step 1 for a verified host with a payout
 * account, and two attempts to explain it from reading the code were wrong.
 * This runs the real schemas against the real profile values instead of
 * reasoning about them, and prints the first step it would land on.
 *
 *   node scripts/check-onboarding-skip.mts <email>
 */
import { readFileSync } from "node:fs";

import { STEPS, completedSteps, type Draft } from "../src/lib/onboarding.ts";

const env: Record<string, string> = {};
for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n\r]*)"?\s*$/);
  if (m) env[m[1]!] = m[2]!;
}

const email = process.argv[2] ?? "queenestherajanaku@gmail.com";

const headers = {
  apikey: env.SUPABASE_SERVICE_ROLE_KEY!,
  Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
};

const users = await (
  await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/admin/users?per_page=200`, { headers })
).json();

const user = (users.users ?? []).find(
  (u: { email?: string }) => u.email?.toLowerCase() === email.toLowerCase(),
);

if (!user) {
  console.error("no such account:", email);
  process.exit(1);
}

const [profile] = await (
  await fetch(
    `${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/profiles?id=eq.${user.id}&select=given_name,family_name,display_name,phone_e164,country_code,identity_status`,
    { headers },
  )
).json();

const payouts = await (
  await fetch(
    `${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/payout_accounts?host_id=eq.${user.id}&select=id`,
    { headers },
  )
).json();

/** Exactly what hostProfileFactsAction returns. */
const facts = {
  legalFirstName: profile?.given_name ?? undefined,
  legalLastName: profile?.family_name ?? undefined,
  displayName: profile?.display_name ?? undefined,
  phone: profile?.phone_e164 ?? undefined,
  countryCode: profile?.country_code ?? undefined,
  identityVerified: profile?.identity_status === "verified",
  hasPayoutAccount: (payouts?.length ?? 0) > 0,
};

console.log("facts:", facts, "\n");

/** Exactly what the new-listing page builds. */
const prefilled = {
  aboutYou: {
    hostType: "individual",
    countryCode: facts.countryCode ?? "NG",
    legalFirstName: facts.legalFirstName,
    legalLastName: facts.legalLastName,
    displayName: facts.displayName,
    phone: facts.phone,
  },
  verification: facts.identityVerified
    ? {
        documentType: "national_id",
        documentCountry: facts.countryCode ?? "NG",
        documentNumber: "on file",
        alreadyVerified: true,
        consent: true,
      }
    : { documentCountry: "NG" },
  propertyType: { isRegisteredBusiness: false },
  location: { countryCode: "NG", lat: 6.4281, lng: 3.4219 },
  capacity: { maxAdults: 2, maxChildren: 0, bedrooms: 1, beds: 1, bathrooms: 1, roomCount: 1 },
  amenities: { amenities: [] },
  photos: { files: [] },
  description: {},
  pricing: { currency: "NGN", cleaningFee: 0 },
  availability: {
    minNights: 2, maxNights: 90, advanceNoticeHours: 24, bookingWindowDays: 365,
    bookingMode: "instant", checkInFrom: "15:00", checkOutBy: "11:00", cancellationTier: "moderate",
  },
  payout: facts.hasPayoutAccount
    ? { method: "bank_transfer", currency: "NGN", alreadyOnFile: true }
    : { method: "bank_transfer", currency: "NGN" },
  visited: ["about-you", "verification", "payout"],
} as unknown as Draft;

const done = completedSteps(prefilled);

for (const step of STEPS) {
  console.log(`${done[step.key] ? "\x1b[32mdone\x1b[0m" : "\x1b[31mTODO\x1b[0m"}  ${step.key}`);
}

const first = STEPS.find((s) => !done[s.key]) ?? STEPS[0]!;
console.log(`\nwould land on: \x1b[1m${first.key}\x1b[0m`);
