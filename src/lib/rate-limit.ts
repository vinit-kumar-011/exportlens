/**
 * Shared, DB-backed fixed-window rate limiter (PostgreSQL).
 *
 * Why DB-backed: the previous in-memory limiter was per-process, so on
 * multi-instance deployments the effective limit was max × instances and
 * counters reset on every restart — unsafe for auth endpoints. Counters now
 * live in the `rate_limits` table and are updated with a single atomic
 * upsert, which is race-safe under concurrency and shared by all instances
 * using the same database. No new infrastructure (Redis etc.) is required.
 *
 * Semantics: fixed window (previously sliding). A key's window starts at its
 * first hit; once `now - window_start >= windowMs` the next hit starts a new
 * window. Blocked attempts still increment the counter but never extend the
 * window. Expired rows are deleted opportunistically (~1% of calls) with a
 * retention of max(windowMs, 24h).
 *
 * Failure mode: if the database is unreachable the error propagates and the
 * request fails (closed). The endpoints using this limiter (login/register/
 * send) require the database anyway, so this does not reduce availability.
 */
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { rateLimits } from "@/db/schema";

export class RateLimitError extends Error {
  readonly status = 429;
  readonly code = "rate_limited";
  constructor(message = "Too many requests, please try again later.") {
    super(message);
    this.name = "RateLimitError";
  }
}

/**
 * Record one hit for `key`; throws RateLimitError (HTTP 429) when more than
 * `max` hits occur within `windowMs`.
 */
export async function rateLimit(key: string, max: number, windowMs: number): Promise<void> {
  const windowMsInt = Math.max(1, Math.floor(windowMs));
  const rows = await db.execute<{ count: number }>(sql`
    INSERT INTO ${rateLimits} (key, window_start, count)
    VALUES (${key}, now(), 1)
    ON CONFLICT (key) DO UPDATE SET
      window_start = CASE
        WHEN ${rateLimits.windowStart} <= now() - (${windowMsInt} * INTERVAL '1 millisecond')
        THEN now()
        ELSE ${rateLimits.windowStart}
      END,
      count = CASE
        WHEN ${rateLimits.windowStart} <= now() - (${windowMsInt} * INTERVAL '1 millisecond')
        THEN 1
        ELSE ${rateLimits.count} + 1
      END
    RETURNING count
  `);
  const count = Number(rows.rows?.[0]?.count ?? 0);

  // Opportunistic retention cleanup (~1% of calls) so the table cannot grow
  // without bound as keys rotate.
  if (Math.random() < 0.01) {
    const retentionMs = Math.max(windowMsInt, 86_400_000);
    await db.execute(sql`
      DELETE FROM ${rateLimits}
      WHERE ${rateLimits.windowStart} < now() - (${retentionMs} * INTERVAL '1 millisecond')
    `).catch(() => { /* cleanup is best-effort */ });
  }

  if (count > max) throw new RateLimitError();
}

/** Test/maintenance helper: forget all counters. */
export async function resetRateLimits(): Promise<void> {
  await db.delete(rateLimits);
}
