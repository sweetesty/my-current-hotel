import Link from "next/link";
import type { Metadata } from "next";

import { AuthShell } from "@/components/auth/auth-shell";
import { MagicLinkForm } from "@/components/auth/magic-link-form";

export const metadata: Metadata = {
  title: "Email sign-in link",
  robots: { index: false, follow: false },
};

export default async function MagicLinkPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;

  return (
    <AuthShell
      title="Sign in with a link"
      subtitle="Enter your email and we'll send you a link that signs you straight in."
      footer={
        <>
          No account yet?{" "}
          <Link href="/sign-up" className="font-semibold text-brand underline underline-offset-4">
            Create one
          </Link>
        </>
      }
    >
      <MagicLinkForm next={next} />
    </AuthShell>
  );
}
