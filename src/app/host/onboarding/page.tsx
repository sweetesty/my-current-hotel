import { redirect } from "next/navigation";

/** `/host/onboarding` always lands on the first step. */
export default function OnboardingIndex() {
  redirect("/host/onboarding/about-you");
}
