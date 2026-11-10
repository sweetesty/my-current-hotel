"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

/**
 * Calendar sync.
 *
 * The form appended the new feed to local React state and showed it in the
 * list, so it looked connected until the page was reloaded. `ical_feeds` had
 * RLS forced and no policies at all, so nothing could have been written
 * anyway.
 *
 * This is the control that stops a property being double-booked across
 * Airbnb, Booking.com and here. A host who believes sync is on and finds it
 * is not learns about it as two guests arriving for the same room.
 */

/**
 * An import URL is a SERVER-SIDE FETCH TARGET.
 *
 * Whatever is stored here, a sync job will later request from inside our
 * network. Left unchecked that is a server-side request forgery primitive: a
 * host could point a "calendar" at cloud instance metadata, at localhost, or
 * at a private address and have the platform fetch it on their behalf.
 *
 * Checked here because this is where the value enters the system. The fetch
 * itself must re-check after DNS resolution — a hostname that resolves to a
 * private address today can resolve differently tomorrow, and only the
 * resolved address is authoritative.
 */
function describeUrlProblem(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "That doesn't look like a valid calendar link.";
  }

  if (url.protocol !== "https:") {
    // webcal:// is what the calendar apps hand out, but it is http in a hat.
    return "Calendar links must start with https://. Replace webcal:// with https:// — it is the same feed.";
  }

  const host = url.hostname.toLowerCase();

  if (
    host === "localhost" ||
    host === "::1" ||
    host.endsWith(".localhost") ||
    host.endsWith(".internal") ||
    host.endsWith(".local")
  ) {
    return "That address is not reachable from the internet.";
  }

  // Literal private and link-local ranges. 169.254.169.254 is the cloud
  // metadata endpoint and the reason this check exists at all.
  if (
    /^10\./.test(host) ||
    /^127\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^0\./.test(host) ||
    host.startsWith("[")
  ) {
    return "That address is not reachable from the internet.";
  }

  return null;
}

const ImportInput = z.object({
  unitId: z.uuid(),
  label: z.string().trim().min(1, "Name this calendar").max(80),
  url: z.string().trim().min(8).max(2000),
});

export type FeedResult =
  | { ok: true; feed: { id: string; label: string | null; url: string | null } }
  | { ok: false; error: string };

export async function addImportFeedAction(
  input: z.infer<typeof ImportInput>,
): Promise<FeedResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to connect a calendar." };

  const parsed = ImportInput.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the details and try again." };
  }

  const problem = describeUrlProblem(parsed.data.url);
  if (problem) return { ok: false, error: problem };

  const limit = await rateLimit("listing:save", session.userId);
  if (!limit.success) return { ok: false, error: "Too many changes just now. Give it a moment." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ical_feeds")
    .insert({
      unit_id: parsed.data.unitId,
      direction: "import",
      label: parsed.data.label,
      url: parsed.data.url,
      is_active: true,
    })
    // Named columns: export_token must never be returned to a client that did
    // not need it, and `select()` with no argument asks for every column.
    .select("id, label, url")
    .single();

  if (error) {
    console.error("addImportFeedAction:", error.message);
    if (/duplicate key|ical_feeds_unit_url_key/i.test(error.message)) {
      return { ok: false, error: "That calendar is already connected to this room type." };
    }
    if (/42501|row-level security/i.test(error.message)) {
      return { ok: false, error: "You don't have permission to change this calendar." };
    }
    return { ok: false, error: "We couldn't connect that calendar. Check the link and try again." };
  }

  revalidatePath("/host/calendar");
  return { ok: true, feed: data };
}

export async function removeFeedAction(feedId: string): Promise<{ ok: boolean; error?: string }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to change this." };
  if (!z.uuid().safeParse(feedId).success) return { ok: false, error: "Unknown calendar." };

  const supabase = await createClient();
  const { error } = await supabase.from("ical_feeds").delete().eq("id", feedId);

  if (error) {
    console.error("removeFeedAction:", error.message);
    return { ok: false, error: "We couldn't disconnect that calendar." };
  }

  revalidatePath("/host/calendar");
  return { ok: true };
}

export type ExportFeedResult =
  | { ok: true; url: string }
  | { ok: false; error: string };

/**
 * The outgoing feed other platforms subscribe to.
 *
 * Returns the full URL rather than the bare token so the token is never
 * something the UI has to assemble a link from — and so it is obvious in one
 * place that this string is a credential.
 */
export async function getExportFeedAction(unitId: string): Promise<ExportFeedResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to view this." };
  if (!z.uuid().safeParse(unitId).success) return { ok: false, error: "Unknown room type." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_export_feed", {
    p_unit_id: unitId,
  });

  if (error) {
    console.error("getExportFeedAction:", error.message);
    if (/42501|insufficient_privilege/i.test(error.message)) {
      return { ok: false, error: "You don't have permission to view this calendar." };
    }
    return { ok: false, error: "We couldn't create an export link." };
  }

  const token = (data as { export_token?: string } | null)?.export_token;
  if (!token) return { ok: false, error: "We couldn't create an export link." };

  const base = process.env.NEXT_PUBLIC_SITE_URL ?? "";
  return { ok: true, url: `${base}/api/calendar/${token}.ics` };
}
