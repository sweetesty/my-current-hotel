import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BadgeCheck, Clock, ShieldCheck } from "lucide-react";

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
    /**
     * Whose application. The filter is not optional.
     *
     * RLS lets an admin read every row — correctly, that is how the queue
     * works — so without this, an admin opening "apply to host" was shown
     * the most recent application on the PLATFORM as though it were theirs.
     * Exactly the mistake getMyProperties made: a policy answering "may I
     * read this row" was treated as answering "is this row mine".
     */
    .eq("user_id", session.userId)
    .order("submitted_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const pending = application?.status === "pending";
  const rejected = application?.status === "rejected";

  /**
   * Approved, and still looking at this page.
   *
   * The redirect above is the usual exit, and it depends on session.isHost —
   * which is read from the access token first. A role granted a minute ago is
   * not in a token minted an hour ago, so an applicant who had just been
   * approved fell past the redirect, matched neither `pending` nor
   * `rejected`, and was shown the blank application form again. After being
   * approved. With no explanation.
   *
   * The application row is the authority on what was decided — it is what the
   * admin acted on — so it answers here rather than the token.
   */
  const approved = application?.status === "approved";

  return (
    <>
      <SiteHeader />

      <main id="main" className="mx-auto max-w-[720px] px-4 py-10 sm:px-6 sm:py-14">
        <h1 className="text-h1 text-fg">Host on My Current Hotel</h1>
        <p className="mt-2 text-body-lg text-fg-muted">
          Anyone can apply. A person reviews every application before a listing can go live.
        </p>

        {approved ? (
          <Alert tone="success" icon={BadgeCheck} title="You are approved to host" className="mt-8">
            <p>
              Everything you entered is still saved. Open your dashboard to finish putting your
              listing up — it picks up exactly where you left off.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              {/*
                * Explicit variants: inside a success-toned Alert the default
                * brand green sat on a green panel and read as disabled. The
                * accent colour separates it from the panel it sits on.
                */}
              <Button variant="accent" asChild>
                <Link href="/host/listings/new">Finish your listing</Link>
              </Button>
              <Button variant="secondary" asChild>
                <Link href="/host">Host dashboard</Link>
              </Button>
            </div>
          </Alert>
        ) : pending ? (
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

            {/*
              * No second form here.
              *
              * There used to be a two-question "Apply to host" form on this
              * page, separate from the onboarding. That made two front doors
              * to the same decision: one asking for a sentence, the other
              * asking for identity documents and a property — and an
              * application raised through the short form gave the reviewer
              * nothing to verify anybody against.
              *
              * Completing the onboarding IS the application. One door.
              */}
            <Card className="mt-8">
              <CardHeader
                title={rejected ? "Apply again" : "Start your application"}
                description="Tell us about yourself once, add your documents and your first property. We review the lot together."
              />
              <div className="px-5 pb-5">
                <Button asChild>
                  <Link href="/host/listings/new">
                    {rejected ? "Go through it again" : "Begin"}
                  </Link>
                </Button>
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
                body: "A person checks the identity documents you uploaded against who you say you are. Nothing goes live until that is done.",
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
