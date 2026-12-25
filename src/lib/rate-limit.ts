/** Simple in-memory sliding-window rate limiter (per server process). */
const buckets = new Map<string, number[]>();

export function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const hits = (buckets.get(key) || []).filter((t) => now - t < windowMs);
  if (hits.length >= max) {
    const err = new Error("Too many requests, please try again later.");
    (err as Error & { status: number; code: string }).status = 429;
    (err as Error & { status: number; code: string }).code = "rate_limited";
    throw err;
  }
  hits.push(now);
  buckets.set(key, hits);
  if (buckets.size > 5000) buckets.clear(); // safety valve
}
