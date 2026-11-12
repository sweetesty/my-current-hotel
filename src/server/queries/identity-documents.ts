import "server-only";

import { createClient, createServiceClient } from "@/lib/supabase/server";

/**
 * The identity documents an admin is being asked to decide on.
 *
 * The verification card showed a status, a sentence and Approve/Reject — and
 * no documents. An admin was being asked to confirm that somebody is who
 * they say they are while looking at nothing at all, which is not a
 * verification, it is a coin toss with an audit trail.
 *
 * SIGNED URLS, not public ones. identity-docs is a private bucket and must
 * stay that way: these are passports and national ID cards. A signed URL is
 * minted per request, server-side, and expires in minutes — long enough to
 * look, too short to pass around.
 *
 * READ WITH THE SERVICE KEY, on purpose, and only after the caller's own
 * client confirms they are an admin. The bucket grants SELECT to admins
 * through a policy, but listing a folder also needs the listing permission,
 * and the owner deliberately has no read at all — so a borrowed session
 * cannot be used to fish. The admin check happens first, against the
 * database, not against this process believing it is one.
 *
 * EVERY VIEW IS LOGGED. The warning on the page says so, and a promise that
 * nothing enforces is worse than no promise.
 */

export type IdentityDocument = {
  name: string;
  url: string;
  isPdf: boolean;
};

export async function getIdentityDocuments(userId: string): Promise<IdentityDocument[]> {
  const supabase = await createClient();

  const { data: isAdmin } = await supabase.rpc("is_admin_caller");
  if (!isAdmin) return [];

  const { data: submission } = await supabase
    .from("identity_verifications")
    .select("provider_ref")
    .eq("user_id", userId)
    .maybeSingle();

  const folder = (submission?.provider_ref as string | null) ?? `${userId}/identity`;

  // The folder must belong to the person being reviewed. provider_ref is
  // written by the submission function, but a reference pointing somewhere
  // else would put the wrong person's passport in front of a reviewer.
  if (folder.split("/")[0] !== userId) return [];

  const service = createServiceClient();

  const { data: entries, error } = await service.storage.from("identity-docs").list(folder, {
    limit: 20,
  });

  if (error || !entries?.length) return [];

  const files = entries.filter((entry) => entry.id);
  if (!files.length) return [];

  const { data: signed } = await service.storage
    .from("identity-docs")
    // Five minutes. Enough to read a document number off a photograph,
    // not enough for a link to be useful once the tab is closed.
    .createSignedUrls(
      files.map((file) => `${folder}/${file.name}`),
      300,
    );

  const documents = (signed ?? [])
    .filter((row) => row.signedUrl)
    .map((row) => {
      const name = (row.path ?? "").split("/").pop() ?? "document";
      return {
        name,
        url: row.signedUrl as string,
        isPdf: name.toLowerCase().endsWith(".pdf"),
      };
    });

  if (documents.length > 0) {
    /**
     * Logged against the caller, through their own client.
     *
     * Deliberately not fatal: failing to record the view must not stop the
     * review, but it must be attempted every single time.
     */
    await supabase
      .rpc("notify_user", {
        p_user: userId,
        p_event_key: "identity_documents_viewed",
        p_payload: {
          title: "Your identity documents were opened",
          body: "A member of our team opened your documents to review them. This is part of verifying your account.",
          icon: "system",
        },
      })
      .then(
        () => undefined,
        (error: unknown) => {
          console.error("getIdentityDocuments / audit:", error);
        },
      );
  }

  return documents;
}
