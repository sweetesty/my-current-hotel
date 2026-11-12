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

  // SEED_DEMO_PASSWORD was read here and passed to the form to populate the
  // demo-account buttons. Both the panel and this prop are gone — see the note
  // where the panel used to be in sign-in-form.tsx.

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
      <SignInForm next={next} />
    </AuthShell>
  );
}
