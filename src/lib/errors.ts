/**
 * Error taxonomy.
 *
 * Expected domain failures — dates taken, card declined, hold expired — are
 * RETURN VALUES, not thrown exceptions. They have designed UX and must never
 * surface as a 500. Exceptions are reserved for genuine bugs.
 *
 * Every error carries a stable machine `code` for branching, a user-safe
 * `message`, and a `retryable` flag so the UI knows whether to offer a retry.
 */

export type ErrorKind =
  | "VALIDATION"
  | "AUTHN"
  | "AUTHZ"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMIT"
  | "PAYMENT"
  | "PROVIDER"
  | "INTERNAL";

export type ErrorCode =
  // VALIDATION
  | "INVALID_REQUEST" | "INVALID_DATE_RANGE" | "GUESTS_EXCEED_CAPACITY" | "STAY_TOO_SHORT" | "STAY_TOO_LONG"
  // AUTHN
  | "AUTH_REQUIRED" | "SESSION_EXPIRED" | "MFA_REQUIRED" | "INVALID_CREDENTIALS"
  // AUTHZ
  | "FORBIDDEN" | "ACCOUNT_NOT_ACTIVE" | "NOT_PROPERTY_MEMBER" | "LISTING_NOT_APPROVED"
  // NOT_FOUND
  | "NOT_FOUND" | "BOOKING_NOT_FOUND" | "LISTING_NOT_FOUND" | "QUOTE_NOT_FOUND"
  // CONFLICT
  | "DATES_UNAVAILABLE" | "HOLD_EXPIRED" | "QUOTE_EXPIRED" | "RATE_CHANGED"
  | "ALREADY_PAID" | "BOOKING_NOT_PAYABLE" | "REVIEW_WINDOW_CLOSED" | "ALREADY_REVIEWED"
  // RATE_LIMIT
  | "TOO_MANY_REQUESTS"
  // PAYMENT
  | "CARD_DECLINED" | "INSUFFICIENT_FUNDS" | "PAYMENT_FAILED" | "CURRENCY_UNSUPPORTED" | "PAYOUT_BLOCKED"
  // PROVIDER
  | "PROVIDER_UNAVAILABLE" | "PAYMENT_INIT_FAILED"
  // INTERNAL
  | "UNEXPECTED";

type Spec = { kind: ErrorKind; status: number; message: string; retryable: boolean };

/**
 * Messages are written for the person reading them, not for a log. They say
 * what happened, whose problem it is, and what to do next.
 */
export const ERRORS: Record<ErrorCode, Spec> = {
  INVALID_REQUEST:        { kind: "VALIDATION", status: 400, retryable: false, message: "Something in that request wasn't right." },
  INVALID_DATE_RANGE:     { kind: "VALIDATION", status: 400, retryable: false, message: "Check-out has to be after check-in." },
  GUESTS_EXCEED_CAPACITY: { kind: "VALIDATION", status: 400, retryable: false, message: "That's more guests than this room allows." },
  STAY_TOO_SHORT:         { kind: "VALIDATION", status: 400, retryable: false, message: "Your stay is shorter than this property accepts." },
  STAY_TOO_LONG:          { kind: "VALIDATION", status: 400, retryable: false, message: "Your stay is longer than this property accepts." },

  AUTH_REQUIRED:      { kind: "AUTHN", status: 401, retryable: false, message: "Sign in to continue." },
  SESSION_EXPIRED:    { kind: "AUTHN", status: 401, retryable: true,  message: "Your session expired. Sign in again to pick up where you left off." },
  MFA_REQUIRED:       { kind: "AUTHN", status: 401, retryable: false, message: "This action needs two-factor authentication." },
  // Deliberately vague: never reveal whether an email has an account.
  INVALID_CREDENTIALS:{ kind: "AUTHN", status: 401, retryable: false, message: "That email and password don't match an account." },

  FORBIDDEN:           { kind: "AUTHZ", status: 403, retryable: false, message: "You don't have access to this." },
  ACCOUNT_NOT_ACTIVE:  { kind: "AUTHZ", status: 403, retryable: false, message: "This account can't perform that action. Contact support if you think that's wrong." },
  NOT_PROPERTY_MEMBER: { kind: "AUTHZ", status: 403, retryable: false, message: "You don't manage this property." },
  LISTING_NOT_APPROVED:{ kind: "AUTHZ", status: 403, retryable: false, message: "This listing hasn't been approved yet, so it can't take bookings." },

  NOT_FOUND:         { kind: "NOT_FOUND", status: 404, retryable: false, message: "We couldn't find that." },
  BOOKING_NOT_FOUND: { kind: "NOT_FOUND", status: 404, retryable: false, message: "We couldn't find that booking." },
  LISTING_NOT_FOUND: { kind: "NOT_FOUND", status: 404, retryable: false, message: "That listing isn't available." },
  QUOTE_NOT_FOUND:   { kind: "NOT_FOUND", status: 404, retryable: false, message: "That price quote has gone. Check availability again." },

  DATES_UNAVAILABLE:   { kind: "CONFLICT", status: 409, retryable: false, message: "Someone just booked those dates. Try shifting by a day or two." },
  HOLD_EXPIRED:        { kind: "CONFLICT", status: 409, retryable: true,  message: "Your hold expired and the dates were released. Nothing was charged." },
  QUOTE_EXPIRED:       { kind: "CONFLICT", status: 409, retryable: true,  message: "That price is out of date. We'll fetch a fresh one." },
  RATE_CHANGED:        { kind: "CONFLICT", status: 409, retryable: true,  message: "The price changed while you were booking. Here's the current total." },
  ALREADY_PAID:        { kind: "CONFLICT", status: 409, retryable: false, message: "This booking has already been paid for." },
  BOOKING_NOT_PAYABLE: { kind: "CONFLICT", status: 409, retryable: false, message: "This booking is no longer awaiting payment." },
  REVIEW_WINDOW_CLOSED:{ kind: "CONFLICT", status: 409, retryable: false, message: "The 14-day window for reviewing this stay has closed." },
  ALREADY_REVIEWED:    { kind: "CONFLICT", status: 409, retryable: false, message: "You've already reviewed this stay." },

  TOO_MANY_REQUESTS: { kind: "RATE_LIMIT", status: 429, retryable: true, message: "Too many attempts. Wait a moment and try again." },

  CARD_DECLINED:       { kind: "PAYMENT", status: 402, retryable: true,  message: "Your bank declined the payment. Try another card or use bank transfer." },
  INSUFFICIENT_FUNDS:  { kind: "PAYMENT", status: 402, retryable: true,  message: "There weren't enough funds available. Nothing was charged." },
  PAYMENT_FAILED:      { kind: "PAYMENT", status: 402, retryable: true,  message: "The payment didn't go through. Your dates are still held for now." },
  CURRENCY_UNSUPPORTED:{ kind: "PAYMENT", status: 422, retryable: false, message: "We can't take payment in that currency yet." },
  PAYOUT_BLOCKED:      { kind: "PAYMENT", status: 409, retryable: false, message: "This payout is on hold. Check your payouts page for the reason." },

  PROVIDER_UNAVAILABLE: { kind: "PROVIDER", status: 502, retryable: true, message: "Our payment provider didn't respond. Nothing has been charged — please try again." },
  PAYMENT_INIT_FAILED:  { kind: "PROVIDER", status: 502, retryable: true, message: "We couldn't start the payment. Please try again." },

  UNEXPECTED: { kind: "INTERNAL", status: 500, retryable: true, message: "Something went wrong on our side. This is our problem, not yours." },
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly kind: ErrorKind;
  readonly status: number;
  readonly retryable: boolean;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, details?: Record<string, unknown>, override?: string) {
    const spec = ERRORS[code];
    super(override ?? spec.message);
    this.name = "AppError";
    this.code = code;
    this.kind = spec.kind;
    this.status = spec.status;
    this.retryable = spec.retryable;
    this.details = details;
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        retryable: this.retryable,
        ...(this.details ? { details: this.details } : {}),
      },
    };
  }
}

/* ------------------------------------------------------------- Result */

export type Result<T> = { ok: true; value: T } | { ok: false; error: AppError };

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const err = (code: ErrorCode, details?: Record<string, unknown>): Result<never> => ({
  ok: false,
  error: new AppError(code, details),
});

/* ------------------------------------------------- Postgres translation */

/**
 * Maps database errors to the taxonomy. SQLSTATE codes and raw PostgREST
 * messages must never reach a client — they leak schema details and read as a
 * crash even when the situation is completely expected.
 */
export function fromPostgresError(error: { code?: string; message?: string }): AppError {
  const raw = error.message ?? "";

  // Custom codes raised by our own RPCs.
  if (raw.includes("dates_unavailable")) return new AppError("DATES_UNAVAILABLE");
  if (raw.includes("quote_expired")) return new AppError("QUOTE_EXPIRED");
  if (raw.includes("quote_not_found")) return new AppError("QUOTE_NOT_FOUND");
  if (raw.includes("listing_not_bookable")) return new AppError("LISTING_NOT_APPROVED");
  if (raw.includes("account_not_active")) return new AppError("ACCOUNT_NOT_ACTIVE");
  if (raw.includes("financial_columns_are_immutable")) return new AppError("FORBIDDEN");
  if (raw.includes("only_completed_stays_can_be_reviewed")) return new AppError("REVIEW_WINDOW_CLOSED");
  if (raw.includes("review_window_closed")) return new AppError("REVIEW_WINDOW_CLOSED");

  switch (error.code) {
    // Exclusion constraint: the anti-double-booking guarantee firing. Expected
    // under contention, and the single most important mapping in this function.
    case "23P01":
      return new AppError("DATES_UNAVAILABLE");

    // Unique violation — usually an idempotency replay, which is not an error.
    case "23505":
      return new AppError("ALREADY_REVIEWED");

    case "23514": // check constraint
    case "22007": // invalid date
      return new AppError("INVALID_REQUEST");

    case "42501": // insufficient privilege
      return new AppError("FORBIDDEN");

    case "PGRST116": // PostgREST: no rows
      return new AppError("NOT_FOUND");

    // RLS filtered everything out. Deliberately 404, not 403: a 403 confirms
    // the row exists, which is an information leak on guessable identifiers.
    case "PGRST301":
      return new AppError("NOT_FOUND");

    default:
      return new AppError("UNEXPECTED", { pgCode: error.code });
  }
}

/** Paystack gateway responses → actionable copy. */
export function fromPaystackResponse(gatewayResponse: string | null): AppError {
  const r = (gatewayResponse ?? "").toLowerCase();
  if (r.includes("insufficient")) return new AppError("INSUFFICIENT_FUNDS");
  if (r.includes("declined") || r.includes("do not honour")) return new AppError("CARD_DECLINED");
  return new AppError("PAYMENT_FAILED");
}

/* ------------------------------------------------------------ helpers */

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error && typeof error === "object" && "code" in error) {
    return fromPostgresError(error as { code?: string; message?: string });
  }
  return new AppError("UNEXPECTED");
}

/**
 * Short, quotable reference shown with generic errors and searchable in logs.
 * Users will read this down a phone line, so no ambiguous characters.
 */
export function traceId(): string {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  let out = "";
  for (let i = 0; i < 8; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}
