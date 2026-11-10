import Link from "next/link";
import type { Metadata } from "next";

import { AuthShell } from "@/components/auth/auth-shell";
import { SignInForm } from "@/components/auth/sign-in-form";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false, follow: false },
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;

  /**
   * The demo password, handed to the form ONLY in development.
   *
   * SEED_DEMO_PASSWORD is a server-only variable — no NEXT_PUBLIC_ prefix — so
   * it is not inlined into the bundle at build time. This page is a Server
   * Component, so reading it here is safe; passing it as a prop sends it to the
   * client, which is why the NODE_ENV check is not decoration.
   *
   * In a production build this is undefined, the fill buttons populate only the
   * email, and no credential for the live project ever reaches a browser.
   */
  const demoPassword =
    process.env.NODE_ENV === "development" ? process.env.SEED_DEMO_PASSWORD : undefined;

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to see your trips, messages and saved places."
      footer={
        <>
          New here?{" "}
          <Link href="/sign-up" className="font-semibold text-brand underline underline-offset-4">
            Create an account
          </Link>
        </>
      }
    >
      <SignInForm next={next} demoPassword={demoPassword} />
    </AuthShell>
  );
}
