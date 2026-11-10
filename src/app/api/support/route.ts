import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { getSession } from "@/lib/auth/session";
import { clientIp, rateLimit, rateLimitHeaders } from "@/lib/rate-limit";
import { createServiceClient } from "@/lib/supabase/server";

/**
 * Support contact form.
 *
 * Open to signed-out visitors by design — somebody who cannot sign in is
 * exactly the person who most needs to reach support. That makes rate limiting
 * the only thing standing between this endpoint and being a spam relay.
 */

const SupportSchema = z.object({
  topic: z.enum(["booking", "payment", "listing", "hosting", "account", "safety", "other"]),
  email: z.string().trim().email().max(320),
  reference: z.string().trim().max(32).optional(),
  // Capped: a support message is not a file upload, and an unbounded text
  // column is an easy way to fill a database.
  message: z.string().trim().min(20).max(5000),
});

export async function POST(request: NextRequest) {
  // Keyed by IP, not by user: the endpoint is reachable signed out, so a user
  // id is not always available and would be trivially avoided if it were the
  // only key.
  const limit = await rateLimit("support:ticket", clientIp(request.headers));
  if (!limit.success) {
    return NextResponse.json(
      { error: "Too many messages. Try again shortly." },
      { status: 429, headers: rateLimitHeaders(limit) },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Malformed request." }, { status: 400 });
  }

  const parsed = SupportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Please check the form and try again." }, { status: 400 });
  }

  // Attach the signed-in user when there is one. Never trust an email in the
  // body as proof of identity — it is a reply address, nothing more.
  const session = await getSession();

  const db = createServiceClient();
  const { error } = await db.from("support_tickets").insert({
    user_id: session?.userId ?? null,
    topic: parsed.data.topic,
    // 0006 made category and subject NOT NULL for in-app tickets; the contact
    // form fills them from the topic and the first line of the message.
    category: parsed.data.topic,
    subject: parsed.data.message.slice(0, 80).replace(/s+/g, " "),
    reply_to: parsed.data.email.toLowerCase(),
    booking_ref: parsed.data.reference || null,
    message: parsed.data.message,
    // Safety reports jump the queue. This is set server-side from the topic,
    // not accepted from the client, so it cannot be used to skip the line.
    priority: parsed.data.topic === "safety" ? "urgent" : "normal",
  });

  if (error) {
    // Logged server-side; the caller gets a generic message rather than a
    // Postgres error that describes our schema.
    console.error("support_tickets insert failed", error);
    return NextResponse.json(
      { error: "We could not save that. Email support@mycurrenthotel.com." },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true }, { status: 201 });
}
