import "server-only";

/**
 * Email delivery.
 *
 * There was none. app.enqueue_notification() has been writing rows to
 * notification_outbox since migration 0008 and nothing ever drained it, so no
 * booking confirmation, payment receipt or host alert has ever been sent.
 *
 * Deliberately a thin adapter over Resend rather than a framework. Everything
 * that matters — retries, deduplication, ordering — is already handled by the
 * outbox table and its dedupe_key. A queue library on top would be a second
 * source of truth for the same thing.
 *
 * The outbox pattern is the reason this is reliable: notification rows are
 * written in the SAME transaction as the state change they describe. A
 * booking that committed has a confirmation row by construction, so an email
 * cannot be silently skipped because a send failed mid-request.
 */

const RESEND_ENDPOINT = "https://api.resend.com/emails";

export type EmailMessage = {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Threads replies in the recipient's client. Usually the booking ref. */
  replyTo?: string;
};

export type SendResult = { ok: true; id: string } | { ok: false; error: string; retryable: boolean };

/**
 * Is the sender actually configured?
 *
 * Callers check this rather than discovering a placeholder key at send time.
 * `.env.example` ships `re_xx…`, so a truthy check alone would pass on a
 * project that cannot send anything.
 */
export function emailConfigured(): boolean {
  const key = process.env.RESEND_API_KEY;
  return Boolean(key) && !key!.startsWith("re_xx") && key !== "your-resend-key";
}

export async function sendEmail(message: EmailMessage): Promise<SendResult> {
  if (!emailConfigured()) {
    /**
     * Not an error in development — it is the expected state before a Resend
     * account exists. Logged loudly, and reported as NON-retryable so the
     * dispatcher does not spin on a configuration problem that retrying
     * cannot fix.
     */
    console.warn(`[email] not configured; would have sent "${message.subject}" to ${message.to}`);
    return { ok: false, error: "Email is not configured.", retryable: false };
  }

  const from = process.env.EMAIL_FROM ?? "My Current Hotel <noreply@mycurrenthotel.com>";

  try {
    const res = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
        ...(process.env.EMAIL_REPLY_TO ? { reply_to: process.env.EMAIL_REPLY_TO } : {}),
      }),
      // A hung provider must not hold a request open indefinitely.
      signal: AbortSignal.timeout(10_000),
    });

    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };

    if (!res.ok) {
      /**
       * 4xx is our fault — a malformed address, an unverified domain, a bad
       * key. Retrying sends the same broken request again.
       * 429 and 5xx are theirs, and are worth retrying.
       */
      const retryable = res.status === 429 || res.status >= 500;
      return {
        ok: false,
        error: body.message ?? `Resend responded ${res.status}`,
        retryable,
      };
    }

    return { ok: true, id: body.id ?? "unknown" };
  } catch (err) {
    // Network failure or timeout — transient by nature.
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Network error",
      retryable: true,
    };
  }
}
