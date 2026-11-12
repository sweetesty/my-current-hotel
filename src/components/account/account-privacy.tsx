"use client";

import * as React from "react";

import type { User } from "@/lib/data/types";
import Link from "next/link";
import { AlertTriangle, Download, Eye, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { exportMyDataAction, requestAccountDeletionAction } from "@/server/actions/privacy";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Switch } from "@/components/ui/form";

/**
 * Privacy controls — the GDPR rights, made operable rather than described.
 *
 * Deletion is deliberately a two-step with a typed confirmation. It is
 * irreversible and it is the one control on this page that cannot be undone by
 * toggling it back.
 */
export function AccountPrivacy({ user }: { user: User }) {
  const router = useRouter();

  const [visibility, setVisibility] = React.useState({
    profilePublic: true,
    showCity: true,
    showTrips: false,
    allowIndexing: false,
  });
  const [exporting, setExporting] = React.useState(false);
  const [confirmText, setConfirmText] = React.useState("");
  const [deleting, setDeleting] = React.useState(false);

  /**
   * Hands over the file now.
   *
   * This waited 600ms and said a link would be emailed within 30 days. It
   * emailed nothing. Everything about a person lives in one database, so the
   * export is a query and the browser saves the result — the 30-day figure
   * was the legal maximum being quoted as if it were a lead time.
   */
  async function requestExport() {
    setExporting(true);
    const result = await exportMyDataAction();
    setExporting(false);

    if (!result.ok) {
      toast.error(result.error);
      return;
    }

    /**
     * A blob and an object URL, revoked immediately after the click.
     *
     * Leaving it un-revoked keeps the whole export — every booking, payment
     * and message — alive in memory for the life of the tab.
     */
    const blob = new Blob([result.json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = result.filename;
    link.click();
    URL.revokeObjectURL(url);

    toast.success("Your data has been downloaded", {
      description: "Everything we hold about you, as JSON.",
    });
  }

  async function deleteAccount() {
    setDeleting(true);
    const result = await requestAccountDeletionAction();
    setDeleting(false);

    if (!result.ok) {
      toast.error(result.error, { duration: 8000 });
      return;
    }

    setConfirmText("");
    toast.success("Deletion scheduled", {
      description: result.scheduledFor
        ? `Your account closes on ${new Date(result.scheduledFor).toLocaleDateString("en-GB", {
            day: "numeric",
            month: "long",
            year: "numeric",
          })}. Sign in before then to cancel.`
        : "Your account closes in 30 days. Sign in before then to cancel.",
    });
    router.refresh();
  }

  return (
    <DashboardShell
      user={user}
      role="guest"
      tabs={guestTabs(user.id)}
      groups={guestNav(user.id)}
      title="Privacy and data"
      subtitle="What others can see, and what you can take with you or delete."
    >
      <div className="space-y-5">
        {/* ------------------------------------------------------ visibility */}
        <Card>
          <CardHeader
            title="Profile visibility"
            description="What a host or another guest can see about you."
          />
          <ul className="divide-y divide-border-subtle">
            {[
              {
                key: "profilePublic" as const,
                label: "Public profile",
                description: "Your name, photo and bio are visible on reviews you leave.",
              },
              {
                key: "showCity" as const,
                label: "Show my city",
                description: "Hosts see the city you live in, never your address.",
              },
              {
                key: "showTrips" as const,
                label: "Show past trips",
                description: "The cities you have stayed in appear on your profile. Off by default.",
              },
              {
                key: "allowIndexing" as const,
                label: "Allow search engines",
                description: "Let your public profile appear in search results.",
              },
            ].map((row) => (
              <li key={row.key} className="flex flex-wrap items-center gap-4 p-5">
                <div className="min-w-48 flex-1">
                  <p className="text-body font-medium text-fg">{row.label}</p>
                  <p className="text-body-sm text-fg-muted">{row.description}</p>
                </div>
                <Switch
                  checked={visibility[row.key]}
                  onCheckedChange={(v) => setVisibility((s) => ({ ...s, [row.key]: v }))}
                  aria-label={row.label}

                />
              </li>
            ))}
          </ul>
        </Card>

        {/* ---------------------------------------------------------- export */}
        <Card>
          <CardHeader
            title="Download your data"
            description="Everything we hold about you, as machine-readable JSON."
          />
          <div className="space-y-4 p-5 pt-0">
            <p className="text-body-sm text-fg-muted">
              Includes your profile, bookings, messages, reviews and saved properties. Excludes
              anything that would expose another person&apos;s data — a host&apos;s payout details do not
              become yours because you stayed with them.
            </p>
            <Button
              variant="secondary"
              leadingIcon={<Download aria-hidden />}
              loading={exporting}
              loadingText="Preparing…"
              onClick={requestExport}
            >
              Request export
            </Button>
          </div>
        </Card>

        {/* -------------------------------------------------------- deletion */}
        <Card>
          <CardHeader title="Delete your account" description="Irreversible after 30 days." />
          <div className="space-y-4 p-5 pt-0">
            <Alert tone="warning" icon={AlertTriangle} title="What deletion does and does not remove">
              <ul className="ml-5 list-disc space-y-1">
                <li>Your profile, saved properties and messages are anonymised after 30 days.</li>
                <li>
                  Booking and payment records are kept for seven years. Tax law requires it and we
                  cannot shorten it — see the{" "}
                  <Link href="/legal/privacy" className="underline underline-offset-4">
                    privacy policy
                  </Link>
                  .
                </li>
                <li>Reviews you wrote stay published, with your name removed.</li>
                <li>You cannot delete while you have an upcoming confirmed booking.</li>
              </ul>
            </Alert>

            <Field
              label="Type DELETE to confirm"
              htmlFor="confirm-delete"
              hint="A deliberate speed bump. This is the one control here you cannot undo by flipping it back."
            >
              <Input
                id="confirm-delete"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="DELETE"
                autoComplete="off"
              />
            </Field>

            <Button
              variant="secondary"
              className="text-danger-fg"
              leadingIcon={<Trash2 aria-hidden />}
              disabled={confirmText !== "DELETE"}
              loading={deleting}
              loadingText="Scheduling…"
              onClick={deleteAccount}
            >
              Delete my account
            </Button>
          </div>
        </Card>

        <Card>
          <div className="flex items-start gap-3 p-5">
            <Eye className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden />
            <p className="text-body-sm text-fg-muted">
              Full detail of what we collect, why, and how long we keep each category is in the{" "}
              <Link href="/legal/privacy" className="text-brand underline underline-offset-4">
                privacy policy
              </Link>
              . Questions go to privacy@mycurrenthotel.com.
            </p>
          </div>
        </Card>
      </div>
    </DashboardShell>
  );
}
