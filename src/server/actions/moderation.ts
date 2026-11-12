"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";
import { describeDbError } from "@/lib/db-error";
import { dispatchNotificationsNow } from "@/server/notifications/dispatch-now";

/**
 * Moderating a listing.
 *
 * "Approve and publish", "Request changes" and "Reject" were three buttons
 * with no handlers — a listing submitted for review could never leave the
 * queue, and a host waiting on approval waited forever.
 *
 * No new database function: app.enforce_property_transition (0003) already
 * owns the rules. It checks the caller is a moderator and that the move is
 * legal, so this is an ordinary UPDATE that the trigger either allows or
 * refuses. Adding an RPC that re-stated those rules would give two places to
 * disagree about what "approved" means.
 */

const Input = z.object({
  propertyId: z.uuid(),
  decision: z.enum(["publish", "changes", "reject"]),
  note: z.string().trim().max(500).optional(),
});

export type ModerationResult = { ok: true; status: string } | { ok: false; error: string };

export async function moderateListingAction(
  input: z.input<typeof Input>,
): Promise<ModerationResult> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check that and try again." };
  }

  const supabase = await createClient();

  const { data: property, error: readError } = await supabase
    .from("properties")
    .select("id, slug, status, host_id")
    .eq("id", parsed.data.propertyId)
    .single();

  if (readError || !property) {
    return { ok: false, error: "We couldn't find that listing." };
  }

  /**
   * Approving is TWO transitions, and the trigger insists on both.
   *
   * pending_review → approved → published. The intermediate state is not
   * ceremony: it is the difference between "a human has checked this" and "it
   * is visible to guests", and a listing can legitimately sit approved but
   * unpublished while a host finishes their calendar.
   */
  type PropertyStatus = "draft" | "pending_review" | "changes_requested" | "approved" | "published" | "unpublished" | "suspended" | "archived";

  const path: PropertyStatus[] =
    parsed.data.decision === "publish"
      ? property.status === "approved"
        ? ["published"]
        : ["approved", "published"]
      : parsed.data.decision === "changes"
        ? ["changes_requested"]
        : ["archived"];

  let status = property.status as string;

  for (const next of path) {
    const { error } = await supabase
      .from("properties")
      .update({ status: next })
      .eq("id", property.id);

    if (error) {
      console.error("moderateListingAction:", describeDbError(error));

      if (error.message.includes("moderation_requires_admin")) {
        return { ok: false, error: "Only a moderator can decide listings." };
      }
      if (error.message.includes("illegal_property_transition")) {
        return {
          ok: false,
          error: `A listing that is "${status}" cannot move to "${next}".`,
        };
      }
      return { ok: false, error: describeDbError(error) };
    }

    status = next;
  }

  /**
   * Telling the host.
   *
   * 0075's trigger writes the audit entry whatever happens; this is the
   * message to the person whose listing it is. A decision they are not told
   * about is one they cannot act on.
   */
  const { error: notifyError } = await supabase.rpc("notify_user", {
    p_user: property.host_id,
    p_event_key:
      parsed.data.decision === "publish"
        ? "listing_published"
        : parsed.data.decision === "changes"
          ? "listing_changes_requested"
          : "listing_rejected",
    p_payload: {
      title:
        parsed.data.decision === "publish"
          ? "Your listing is live"
          : parsed.data.decision === "changes"
            ? "Changes needed on your listing"
            : "Your listing was not approved",
      body: parsed.data.note ?? "",
      link: `/host/listings/${property.id}`,
    },
  });

  // A notification that fails must not undo a decision that succeeded.
  if (notifyError) console.error("moderateListingAction notify:", notifyError.message);

  await dispatchNotificationsNow();

  revalidatePath("/admin/moderation/listings");
  revalidatePath(`/admin/moderation/listings/${property.id}`);

  return { ok: true, status };
}
