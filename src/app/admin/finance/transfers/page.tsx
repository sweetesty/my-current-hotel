import type { Metadata } from "next";
import { Banknote } from "lucide-react";

import { TransferReviewCard } from "@/components/admin/transfer-review";
import { adminNav } from "@/components/layout/admin-nav";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { adminTabs } from "@/components/layout/mobile-tabs";
import { Alert } from "@/components/ui/feedback";
import { EmptyState } from "@/components/ui/feedback";
import { requireMyProfile } from "@/server/queries/profiles";
import { getProofUrl, getTransferClaims } from "@/server/queries/transfers";

export const metadata: Metadata = {
  title: "Bank transfers",
  robots: { index: false, follow: false },
};

/**
 * The bank-transfer review queue.
 *
 * A guest paying by transfer uploads a receipt; nothing is confirmed until
 * somebody here matches it to the bank statement. Approving is not an
 * administrative formality — it settles the booking, writes the ledger and
 * makes the host payout eligible — so this page is built to support the
 * actual decision rather than to tidy a list.
 *
 * Access is enforced by the admin layout's requireAdmin() and, independently,
 * by decide_transfer_claim refusing anybody without an admin role. The RLS
 * policy on booking_transfer_claims is what makes the query below return the
 * whole queue rather than one person's claims.
 */
export default async function TransferReviewPage() {
  const admin = await requireMyProfile();
  const claims = await getTransferClaims();

  /**
   * Signed URLs are minted per claim, here on the server.
   *
   * transfer-proofs is private with no public URL, and the signing key must
   * never reach the browser. Five-minute links, created only for the claims
   * actually on screen.
   */
  const withProofs = await Promise.all(
    claims.map(async (claim) => ({
      claim,
      proofUrl: await getProofUrl(claim.proofPath),
    })),
  );

  const pending = withProofs.filter((c) => c.claim.status === "pending");
  const decided = withProofs.filter((c) => c.claim.status !== "pending");

  return (
    <DashboardShell
      user={admin}
      role="admin"
      tabs={adminTabs()}
      groups={await adminNav()}
      title="Bank transfers"
      subtitle={
        pending.length > 0
          ? `${pending.length} awaiting review`
          : "Nothing waiting on you"
      }
    >
      <div className="max-w-5xl space-y-6">
        <Alert tone="info" icon={Banknote} title="What approving does">
          Confirming marks the booking paid at its <strong>full total</strong>, writes the ledger
          entries and makes the host payout eligible — exactly as a card payment would. The amount
          the guest typed is only a claim; it never changes what is settled. Check the money is in
          our account first.
        </Alert>

        <section>
          <h2 className="mb-3 text-h2">Awaiting review</h2>
          {pending.length === 0 ? (
            <EmptyState
              icon={Banknote}
              size="sm"
              title="No transfers to check"
              description="Receipts uploaded by guests paying by bank transfer appear here."
            />
          ) : (
            <ul className="space-y-4">
              {pending.map(({ claim, proofUrl }) => (
                <li key={claim.id}>
                  <TransferReviewCard claim={claim} proofUrl={proofUrl} />
                </li>
              ))}
            </ul>
          )}
        </section>

        {decided.length > 0 && (
          <section className="border-t border-border-subtle pt-6">
            <h2 className="mb-1 text-h2">Already decided</h2>
            <p className="mb-3 text-body text-fg-muted">
              Kept so a decision can be explained later. A verified claim cannot be undone here —
              reversing a settled payment is a refund, not an edit.
            </p>
            <ul className="space-y-4">
              {decided.map(({ claim, proofUrl }) => (
                <li key={claim.id}>
                  <TransferReviewCard claim={claim} proofUrl={proofUrl} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </DashboardShell>
  );
}
