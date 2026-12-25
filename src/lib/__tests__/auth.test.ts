import { describe, it, expect, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import {
  hashPassword, verifyPassword, signSession, readSessionToken, SESSION_COOKIE,
} from "@/lib/auth";
import { ensureDefaultTemplates } from "@/lib/template-service";
import { SignJWT } from "jose";
import { authSecretBytes, AuthConfigError } from "@/lib/auth-secret";
import { rateLimit, resetRateLimits, RateLimitError } from "@/lib/rate-limit";

const runId = Math.random().toString(36).slice(2, 8);
const EMAIL = `auth-test-${runId}@example.com`;

afterAll(async () => {
  const u = await db.query.users.findFirst({ where: eq(schema.users.email, EMAIL) });
  if (u) await db.delete(schema.users).where(eq(schema.users.id, u.id));
});

describe("auth: passwords", () => {
  it("hashes and verifies (bcrypt, never plaintext)", async () => {
    const hash = await hashPassword("password123");
    expect(hash).not.toBe("password123");
    expect(hash).toMatch(/^\$2/);
    expect(await verifyPassword("password123", hash)).toBe(true);
    expect(await verifyPassword("wrong-password", hash)).toBe(false);
  });
});

describe("auth: session tokens", () => {
  it("signs and reads a session payload", async () => {
    const token = await signSession({ userId: "u-1", workspaceId: "w-1" });
    expect(token.split(".")).toHaveLength(3); // JWT
    const payload = await readSessionToken(token);
    expect(payload).toEqual({ userId: "u-1", workspaceId: "w-1" });
  });

  it("rejects tampered or garbage tokens", async () => {
    expect(await readSessionToken("not-a-jwt")).toBeNull();
    expect(await readSessionToken("")).toBeNull();
    const token = await signSession({ userId: "u-1", workspaceId: "w-1" });
    expect(await readSessionToken(token + "x")).toBeNull();
  });

  it("exposes the agreed cookie name", () => {
    expect(SESSION_COOKIE).toBe("el_session");
  });

  it("rejects expired tokens", async () => {
    const expired = await new SignJWT({ userId: "u-1", workspaceId: "w-1" })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt(Math.floor(Date.now() / 1000) - 120)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(authSecretBytes());
    expect(await readSessionToken(expired)).toBeNull();
  });

  it("rejects tokens signed with a different secret", async () => {
    const foreign = await new SignJWT({ userId: "u-1", workspaceId: "w-1" })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode("a-completely-different-signing-secret-0123456789"));
    expect(await readSessionToken(foreign)).toBeNull();
  });
});

describe("auth: secret configuration fails safely", () => {
  const original = process.env.AUTH_SECRET;
  const restore = () => {
    if (original === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = original;
  };

  it("rejects a missing AUTH_SECRET instead of using a fallback", async () => {
    delete process.env.AUTH_SECRET;
    try {
      expect(() => authSecretBytes()).toThrow(AuthConfigError);
      await expect(signSession({ userId: "u", workspaceId: "w" })).rejects.toThrow(AuthConfigError);
      // Verification denies rather than trusting anything.
      expect(await readSessionToken("whatever.token.here")).toBeNull();
    } finally {
      restore();
    }
  });

  it("rejects short and placeholder secrets", () => {
    for (const weak of ["short", "dev-secret-change-me", "replace-with-a-long-random-string", "your-auth-secret"]) {
      process.env.AUTH_SECRET = weak;
      try {
        expect(() => authSecretBytes(), weak).toThrow(AuthConfigError);
      } finally {
        restore();
      }
    }
  });
});

describe("auth: registration side-effects (user + workspace + templates)", () => {
  it("creates a user with workspace and default outreach templates exactly once", async () => {
    // Mirrors POST /api/auth/register (route wraps this in a transaction).
    const passwordHash = await hashPassword("password123");
    const [u] = await db
      .insert(schema.users)
      .values({ email: EMAIL, name: "Auth Tester", passwordHash })
      .returning();
    expect(u.email).toBe(EMAIL);

    const [w] = await db
      .insert(schema.workspaces)
      .values({ name: `WS ${runId}`, ownerId: u.id, senderName: u.name })
      .returning();
    expect(w.ownerId).toBe(u.id);

    await ensureDefaultTemplates(w.id);
    await ensureDefaultTemplates(w.id); // idempotent

    const templates = await db.query.emailTemplates.findMany({
      where: eq(schema.emailTemplates.workspaceId, w.id),
    });
    expect(templates.length).toBeGreaterThanOrEqual(2);
    expect(templates.filter((t) => t.isDefault).length).toBe(1);

    // Duplicate email must fail at the DB level too.
    await expect(
      db.insert(schema.users).values({ email: EMAIL, name: "Dup", passwordHash }),
    ).rejects.toThrow();
  });
});

describe("rate limiting", () => {
  it("throws a 429 RateLimitError past the window limit (not a generic 500)", () => {
    resetRateLimits();
    const key = `test:${Math.random().toString(36).slice(2, 8)}`;
    rateLimit(key, 2, 60_000);
    rateLimit(key, 2, 60_000);
    try {
      rateLimit(key, 2, 60_000);
      expect.unreachable("third call should be limited");
    } catch (e) {
      expect(e).toBeInstanceOf(RateLimitError);
      expect((e as RateLimitError).status).toBe(429);
      expect((e as RateLimitError).code).toBe("rate_limited");
    }
    resetRateLimits();
  });
});
