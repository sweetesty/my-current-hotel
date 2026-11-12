import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BadgeCheck, Clock, ShieldCheck } from "lucide-react";

import { ApplyForm } from "@/components/host/apply-form";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/lib/auth/session";

export const metadata: Metadata = {
  title: "Apply to host",
  robots: { index: false, follow: false },
};

/**
 * Where a guest asks to become a host.
 *
 * Until 0092 there was no such thing: become_host() granted the role to
 * anyone who called it, so "applying" meant pressing Submit at the end of a
 * twelve-step wizard and the platform reviewed the listing but never the
 * person.
 *
 * The page shows the application's state rather than a form that forgets
 * it was sent — somebody who applied yesterday wants to know where it got
 * to, not an empty form implying it never happened.
 */
export default async function HostApplyPage() {
  const session = await requireSession("/host/apply");

  // Already a host: this page has nothing to offer them.
  if (session.isHost) redirect("/host");

  const supabase = await createClient();

  const { data: application } = await supabase
    .from("host_applications")
    .select("status, submitted_at, decided_at, decision_note")
    .order("submitted_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const pending = application?.status === "pending";
  const rejected = application?.status === "rejected";

  return (
    <>
      <SiteHeader />

      <main id="main" className="mx-auto max-w-[720px] px-4 py-10 sm:px-6 sm:py-14">
        <h1 className="text-h1 text-fg">Host on My Current Hotel</h1>
        <p className="mt-2 text-body-lg text-fg-muted">
          Anyone can apply. A person reviews every application before a listing can go live.
        </p>

        {pending ? (
          <Alert tone="info" icon={Clock} title="Your application is with us" className="mt-8">
            Sent {new Date(application!.submitted_at as string).toLocaleDateString("en-GB", {
              day: "numeric",
              month: "long",
            })}
            . We will email you when it has been reviewed — usually within two working days. There
            is nothing else to do in the meantime.
          </Alert>
        ) : (
          <>
            {rejected && (
              <Alert
                tone="warning"
                title="Your last application was not approved"
                className="mt-8"
              >
                {application?.decision_note ??
                  "No reason was recorded."}{" "}
                You can apply again — address the point above and we will look at it fresh.
              </Alert>
            )}

            <Card className="mt-8">
              <CardHeader
                title={rejected ? "Apply again" : "Apply to host"}
                description="Two short questions. Neither is a test."
              />
              <div className="px-5 pb-5">
                <ApplyForm />
              </div>
            </Card>
          </>
        )}

        {/* ------------------------------------------------- what happens */}
        <Card className="mt-5">
          <CardHeader title="What happens next" />
          <ol className="space-y-4 px-5 pb-5">
            {[
              {
                icon: ShieldCheck,
                title: "We review who you are",
                body: "A person reads your application. We may ask for identity documents before approving.",
              },
              {
                icon: BadgeCheck,
                title: "You get the host tools",
                body: "Approval opens your host dashboard: listings, calendar, reservations and payouts.",
              },
              {
                icon: Clock,
                title: "Your first listing is reviewed too",
                body: "Approving you is not approving a property. Each listing is checked before it goes live.",
              },
            ].map((step) => (
              <li key={step.title} className="flex gap-3">
                <step.icon className="mt-0.5 size-4.5 shrink-0 text-fg-muted" aria-hidden />
                <div>
                  <p className="text-body font-medium text-fg">{step.title}</p>
                  <p className="text-body-sm text-fg-muted">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </Card>

        <p className="mt-6 text-body-sm text-fg-muted">
          Changed your mind?{" "}
          <Button variant="ghost" size="sm" asChild>
            <Link href="/search">Keep browsing stays</Link>
          </Button>
        </p>
      </main>

      <SiteFooter />
    </>
  );
}
