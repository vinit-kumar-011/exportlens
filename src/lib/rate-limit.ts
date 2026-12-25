/**
 * Simple in-memory sliding-window rate limiter (per server process).
 *
 * LIMITATION: counters live in process memory, so limits are per-instance.
 * On multi-instance serverless deployments each instance counts separately
 * (effective limit ≈ max × instances) and counters reset on cold starts.
 * That is acceptable for the current single-instance deployment; a shared
 * store (e.g. Redis/Upstash or a DB-backed table) would be needed before
 * claiming strict global limits. The auth routes using this are additionally
 * protected by bcrypt-cost login attempts and account lockout via 401s.
 */
export class RateLimitError extends Error {
  readonly status = 429;
  readonly code = "rate_limited";
  constructor(message = "Too many requests, please try again later.") {
    super(message);
    this.name = "RateLimitError";
  }
}

const buckets = new Map<string, number[]>();

export function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const hits = (buckets.get(key) || []).filter((t) => now - t < windowMs);
  if (hits.length >= max) {
    buckets.set(key, hits);
    throw new RateLimitError();
  }
  hits.push(now);
  buckets.set(key, hits);
  if (buckets.size > 5000) buckets.clear(); // safety valve against unbounded growth
}

/** Test helper: forget all counters. */
export function resetRateLimits() {
  buckets.clear();
}
