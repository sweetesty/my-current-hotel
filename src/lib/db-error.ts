import "server-only";

/**
 * A Supabase error, with the parts that actually identify it.
 *
 * PostgREST often returns an empty `message` — the diagnosis lives in
 * `code`, `details` and `hint`. Logging `error.message` alone printed a
 * bare `""`, which is how a stale schema cache (a column added by migration
 * that PostgREST had not reloaded) looked exactly like no error at all.
 */
export function describeDbError(error: {
  message?: string;
  code?: string;
  details?: string;
  hint?: string;
}): string {
  const parts = [
    error.code ? `[${error.code}]` : null,
    error.message || null,
    error.details || null,
    error.hint ? `hint: ${error.hint}` : null,
  ].filter(Boolean);

  return parts.length ? parts.join(" · ") : "unknown database error (empty response)";
}
