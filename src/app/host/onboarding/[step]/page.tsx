import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";

import { OnboardingWizard } from "@/components/host/onboarding-wizard";
import { STEPS, STEP_KEYS, type StepKey } from "@/lib/onboarding";

export const metadata: Metadata = {
  title: "List your property",
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return STEP_KEYS.map((step) => ({ step }));
}

export default async function OnboardingStepPage({
  params,
}: {
  params: Promise<{ step: string }>;
}) {
  const { step } = await params;

  /**
   * `start` is an alias, not a step.
   *
   * The homepage and /account both link to /host/onboarding/start — the
   * primary "list your property" call to action — and `start` is not a
   * StepKey, so every prospective host hit notFound(). This route sits
   * OUTSIDE the (dashboard) group on purpose, so that somebody who is not yet
   * a host can begin; a 404 here closed the only door into becoming one.
   *
   * Treated as an alias rather than fixing the two links, because `start` is
   * the obvious name for "begin" and anything already pointing at it —
   * bookmarks, emails, the five other places a CTA might appear later —
   * should keep working.
   */
  if (step === "start") redirect("/host/onboarding/about-you");

  if (!STEPS.some((s) => s.key === step)) notFound();

  return <OnboardingWizard step={step as StepKey} />;
}
