import { ApiError } from "@/lib/api";

const buckets = new Map<string, number[]>();

/** In-memory sliding-window limiter (per server process). Throws 429 when exceeded. */
export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const hits = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= limit) {
    buckets.set(key, hits);
    const retry = Math.ceil((windowMs - (now - hits[0])) / 1000);
    throw new ApiError(429, `Too many requests. Try again in ${retry}s.`, "rate_limited");
  }
  hits.push(now);
  buckets.set(key, hits);
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (!v.some((t) => now - t < windowMs)) buckets.delete(k);
  }
}

export function resetRateLimits() {
  buckets.clear();
}
