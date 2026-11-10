import "server-only";

/**
 * Rate limiting.
 *
 * Backed by Upstash Redis when configured. Without it, falls back to an
 * in-memory counter that works for local development and is explicitly NOT
 * safe in production: serverless instances do not share memory, so the real
 * limit becomes (configured limit × number of warm instances).
 *
 * Fail posture differs by environment on purpose:
 *   development → fail OPEN, so a missing Redis does not block local work
 *   production  → fail CLOSED on auth and payment routes, because an
 *                 unprotected sign-in endpoint is worse than a broken one
 */

export type RateLimitRule = {
  /** Requests permitted per window. */
  limit: number;
  /** Window length in seconds. */
  window: number;
  /** What to key on. `ip` for unauthenticated routes, `user` once signed in. */
  by: "ip" | "user";
  /** Fail closed in production when the backing store is unavailable. */
  critical?: boolean;
};

export const RULES = {
  "auth:sign-in":        { limit: 5,   window: 900,  by: "ip",   critical: true },
  "auth:sign-up":        { limit: 3,   window: 3600, by: "ip",   critical: true },
  "auth:reset":          { limit: 3,   window: 3600, by: "ip",   critical: true },
  "auth:magic-link":     { limit: 5,   window: 3600, by: "ip",   critical: true },
  "payment:initialize":  { limit: 10,  window: 300,  by: "user", critical: true },
  "booking:quote":       { limit: 30,  window: 60,   by: "user" },
  "booking:hold":        { limit: 10,  window: 300,  by: "user", critical: true },
  "message:send":        { limit: 20,  window: 60,   by: "user" },
  "listing:save":        { limit: 30,  window: 60,   by: "user" },
  "booking:cancel":      { limit: 10,  window: 300,  by: "user" },
  // Far tighter than sending: opening conversations with many hosts at once
  // is the shape of a scraping or spam run, not of someone booking a trip.
  "message:start":       { limit: 8,   window: 300,  by: "user" },
  "search":              { limit: 120, window: 60,   by: "ip" },
  "search:suggest":      { limit: 300, window: 60,   by: "ip" },
  "upload:sign":         { limit: 40,  window: 300,  by: "user" },
  "review:submit":       { limit: 5,   window: 3600, by: "user" },
  "support:ticket":      { limit: 5,   window: 3600, by: "user" },
} as const satisfies Record<string, RateLimitRule>;

export type RuleKey = keyof typeof RULES;

export type RateLimitResult = {
  success: boolean;
  limit: number;
  remaining: number;
  /** Unix ms when the window resets. */
  reset: number;
};

/* ------------------------------------------------------------ in-memory */

const buckets = new Map<string, { count: number; reset: number }>();

function memoryLimit(key: string, rule: RateLimitRule): RateLimitResult {
  const now = Date.now();
  const existing = buckets.get(key);

  if (!existing || existing.reset < now) {
    const reset = now + rule.window * 1000;
    buckets.set(key, { count: 1, reset });
    return { success: true, limit: rule.limit, remaining: rule.limit - 1, reset };
  }

  existing.count += 1;
  return {
    success: existing.count <= rule.limit,
    limit: rule.limit,
    remaining: Math.max(0, rule.limit - existing.count),
    reset: existing.reset,
  };
}

// Stop the map growing without bound in a long-lived dev process.
if (typeof setInterval !== "undefined") {
  setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (bucket.reset < now) buckets.delete(key);
    }
  }, 60_000).unref?.();
}

/* ---------------------------------------------------------------- redis */

const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const hasRedis = Boolean(REDIS_URL && REDIS_TOKEN);

/**
 * Fixed-window counter via INCR + EXPIRE, pipelined into one round trip.
 *
 * Fixed rather than sliding: it permits a burst at a window boundary, which is
 * an acceptable trade for a single network call and no stored request log.
 */
async function redisLimit(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
  const res = await fetch(`${REDIS_URL}/pipeline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${REDIS_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify([
      ["INCR", key],
      ["EXPIRE", key, String(rule.window), "NX"],
      ["TTL", key],
    ]),
    signal: AbortSignal.timeout(2_000),
    cache: "no-store",
  });

  if (!res.ok) throw new Error(`Upstash responded ${res.status}`);

  const [incr, , ttl] = (await res.json()) as { result: number }[];
  const count = incr.result;
  const seconds = ttl.result > 0 ? ttl.result : rule.window;

  return {
    success: count <= rule.limit,
    limit: rule.limit,
    remaining: Math.max(0, rule.limit - count),
    reset: Date.now() + seconds * 1000,
  };
}

/* ----------------------------------------------------------------- api */

/**
 * Postgres-backed limiter.
 *
 * consume_rate_limit() increments and tests in ONE statement, so two
 * concurrent requests cannot both read 4 and both write 5. A read-then-write
 * limiter is one an attacker simply races.
 *
 * Slower than Redis — a round trip to the database rather than to an edge
 * cache — but every instance shares it, which is the property that actually
 * matters. An in-memory counter on serverless gives an effective limit of
 * (limit × warm instances), which is not a limit.
 */
async function postgresLimit(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
  // Imported lazily: this module is pulled into middleware, and loading the
  // service client eagerly would drag the whole Supabase SDK into the edge
  // bundle for requests that never touch the limiter.
  const { createServiceClient } = await import("@/lib/supabase/server");
  const db = createServiceClient();

  const { data, error } = await db
    .rpc("consume_rate_limit", {
      p_key: key,
      p_limit: rule.limit,
      p_window_seconds: rule.window,
    })
    .maybeSingle<{ allowed: boolean; remaining: number; reset_at: string }>();

  if (error || !data) throw new Error(error?.message ?? "no rate limit row returned");

  return {
    success: data.allowed,
    limit: rule.limit,
    remaining: data.remaining,
    reset: new Date(data.reset_at).getTime(),
  };
}

export async function rateLimit(
  ruleKey: RuleKey,
  identifier: string,
): Promise<RateLimitResult> {
  // Widen from the `as const` literal union so optional members are visible.
  const rule: RateLimitRule = RULES[ruleKey];
  const key = `rl:${ruleKey}:${identifier}`;

  const denied: RateLimitResult = {
    success: false,
    limit: rule.limit,
    remaining: 0,
    reset: Date.now() + rule.window * 1000,
  };

  /**
   * Redis, then Postgres, then memory.
   *
   * Postgres in the middle is what removes Redis from the critical path. The
   * limiter used to be Upstash-or-deny, so deploying without it returned 429
   * to every sign-in and every checkout — a launch blocker caused by an
   * optional dependency. There is already a shared database; using it is
   * strictly better than refusing to work.
   */
  if (hasRedis) {
    try {
      return await redisLimit(key, rule);
    } catch (err) {
      console.error(`[rate-limit] Redis unavailable for ${ruleKey}, falling back:`, err);
    }
  }

  try {
    return await postgresLimit(key, rule);
  } catch (err) {
    console.error(`[rate-limit] Postgres limiter unavailable for ${ruleKey}:`, err);

    // Both shared stores are gone. An outage must not take the site down, but
    // it must not silently disable protection on auth and payments either —
    // an unprotected sign-in endpoint is worse than a broken one.
    if (process.env.NODE_ENV === "production" && rule.critical) return denied;

    return memoryLimit(key, rule);
  }
}

/**
 * Best-effort client IP.
 *
 * Only trust these headers behind a proxy that overwrites them (Vercel does).
 * On a directly exposed origin they are attacker-controlled and useless.
 */
export function clientIp(headers: Headers): string {
  return (
    headers.get("x-vercel-forwarded-for") ??
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    headers.get("x-real-ip") ??
    "unknown"
  );
}

/** Standard headers so clients can back off intelligently rather than hammering. */
export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  return {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(Math.ceil(result.reset / 1000)),
    ...(result.success ? {} : { "Retry-After": String(Math.ceil((result.reset - Date.now()) / 1000)) }),
  };
}
