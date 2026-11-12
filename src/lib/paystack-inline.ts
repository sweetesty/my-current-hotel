/**
 * Paystack Inline, loaded on demand.
 *
 * The guest pays in a modal over our own page instead of being redirected to
 * Paystack's hosted checkout. Three reasons that is better here:
 *
 *   * the site's header, colours and context stay on screen — the hop to
 *     another domain and back is the least trustworthy-feeling moment in a
 *     booking, which is exactly when trust matters most
 *   * there is no callback redirect, so there is no callback URL to get wrong.
 *     A missing /processing route is what left a paying guest on a 404.
 *   * it works the same on a dev machine as in production, with no public URL
 *     involved
 *
 * SECURITY IS UNCHANGED, and that is the point. This RESUMES a transaction
 * the server already created and priced. The other Inline entry point —
 * `PaystackPop.setup({ amount, email, ... })` — takes its figures from the
 * browser and must never be used here: it would let a guest name their own
 * price. Confirmation still comes only from the webhook or our own
 * server-side verify call; the popup's success callback is a hint to go and
 * check, never proof.
 */

type PaystackPopup = {
  resumeTransaction: (
    accessCode: string,
    callbacks?: {
      onSuccess?: (tx: { reference: string }) => void;
      onCancel?: () => void;
      onError?: (err: { message?: string }) => void;
      onLoad?: () => void;
    },
  ) => void;
};

declare global {
  interface Window {
    PaystackPop?: new () => PaystackPopup;
  }
}

const SCRIPT_SRC = "https://js.paystack.co/v2/inline.js";

let loader: Promise<void> | null = null;

/**
 * Loads the script once, however many times this is called.
 *
 * The promise is cached rather than the boolean: two components mounting
 * together would otherwise both see "not loaded" and inject two tags.
 */
export function loadPaystackInline(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Paystack Inline is browser-only"));
  }
  if (window.PaystackPop) return Promise.resolve();
  if (loader) return loader;

  loader = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_SRC}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("Paystack failed to load")));
      return;
    }

    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      // Allow a later attempt: a failed load is usually a flaky network, and
      // caching the rejection would make the retry button useless.
      loader = null;
      reject(new Error("Paystack failed to load"));
    };
    document.head.appendChild(script);
  });

  return loader;
}

export type InlineOutcome =
  | { kind: "success"; reference: string }
  | { kind: "cancelled" }
  | { kind: "error"; message: string };

/**
 * Opens the modal for an already-created transaction.
 *
 * Resolves on whichever outcome happens first. `success` means the guest
 * finished at Paystack — NOT that the booking is confirmed. The caller must
 * still verify server-side.
 */
export async function payWithInline(accessCode: string): Promise<InlineOutcome> {
  await loadPaystackInline();

  const Popup = window.PaystackPop;
  if (!Popup) throw new Error("Paystack Inline is unavailable");

  return new Promise<InlineOutcome>((resolve) => {
    /**
     * Resolve at most once.
     *
     * Paystack has been known to fire both onSuccess and onClose for a single
     * payment; a second resolve would be ignored by the promise, but the
     * guard makes that explicit rather than relying on it.
     */
    let settled = false;
    const once = (outcome: InlineOutcome) => {
      if (settled) return;
      settled = true;
      resolve(outcome);
    };

    new Popup().resumeTransaction(accessCode, {
      onSuccess: (tx) => once({ kind: "success", reference: tx?.reference ?? "" }),
      onCancel: () => once({ kind: "cancelled" }),
      onError: (err) => once({ kind: "error", message: err?.message ?? "Payment failed" }),
    });
  });
}
