import { describe, it, expect, afterAll, vi } from "vitest";

// next/headers cookies() requires a Next request store, which does not exist
// under Vitest. Mock only the cookie jar (signing/hashing/DB stay real):
// tokens are asserted via response bodies and DB state instead.
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => undefined,
    set: () => undefined,
  }),
}));
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { users } from "@/db/schema";
import {
  getCurrentAuth, hashPassword, verifyPassword, signSession, readSessionToken, SESSION_COOKIE,
} from "@/lib/auth";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/auth/[action]/route";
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
    expect(payload).toEqual({ userId: "u-1", workspaceId: "w-1", sessionVersion: 0 });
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
  it("throws a 429 RateLimitError past the window limit (not a generic 500)", async () => {
    await resetRateLimits();
    const key = `test:${Math.random().toString(36).slice(2, 8)}`;
    await rateLimit(key, 2, 60_000);
    await rateLimit(key, 2, 60_000);
    await expect(rateLimit(key, 2, 60_000)).rejects.toBeInstanceOf(RateLimitError);
    await expect(rateLimit(key, 2, 60_000)).rejects.toMatchObject({ status: 429, code: "rate_limited" });
    // Window expiry: after windowMs elapses the next hit starts a fresh window.
    await rateLimit(key, 2, 1);
    await resetRateLimits();
  });
});

describe("session revocation (Stage I)", () => {
  it("logout revokes outstanding tokens server-side", async () => {
    const email = `revoke-${crypto.randomUUID()}@example.com`;
    const res = await POST(new NextRequest("http://test/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Revoke Tester", email, password: "secret123" }),
    }), { params: Promise.resolve({ action: "register" }) });
    expect(res.status).toBe(200);
    const token = (await res.clone().json())?.data?.token as string;
    expect(token).toBeTruthy();

    const authed = () => getCurrentAuth(new Request("http://test/", { headers: { authorization: `Bearer ${token}` } }));
    expect(await authed()).not.toBeNull();

    // Logout with the same token: server bumps the epoch.
    const logoutRes = await POST(new NextRequest("http://test/api/auth/logout", {
      method: "POST", headers: { authorization: `Bearer ${token}` },
    }), { params: Promise.resolve({ action: "logout" }) });
    expect(logoutRes.status).toBe(200);

    // The copied token is now dead (this is the shadow-token defect fixed).
    expect(await authed()).toBeNull();

    // A fresh login mints a working token at the new epoch.
    const loginRes = await POST(new NextRequest("http://test/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: "secret123" }),
    }), { params: Promise.resolve({ action: "login" }) });
    expect(loginRes.status).toBe(200);
    const token2 = (await loginRes.clone().json())?.data?.token as string;
    const state2 = await getCurrentAuth(new Request("http://test/", { headers: { authorization: `Bearer ${token2}` } }));
    expect(state2).not.toBeNull();

    // Cleanup (after counters reset so the test run stays isolated).
    const [row] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (row) await db.delete(users).where(eq(users.id, row.id));
  });
});

describe("password-change session revocation (Stage I)", () => {
  it("changing password kills other sessions and keeps the caller signed in", async () => {
    const { PUT } = await import("@/app/api/account/route");
    const email = `pwchange-${crypto.randomUUID()}@example.com`;
    const regRes = await POST(new NextRequest("http://test/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Pw Tester", email, password: "secret123" }),
    }), { params: Promise.resolve({ action: "register" }) });
    expect(regRes.status).toBe(200);
    const token1 = (await regRes.clone().json())?.data?.token as string;
    expect(await getCurrentAuth(new Request("http://test/", { headers: { authorization: `Bearer ${token1}` } }))).not.toBeNull();

    // Wrong current password is rejected and changes nothing.
    const badRes = await PUT(new NextRequest("http://test/api/account", {
      method: "PUT",
      headers: { "content-type": "application/json", authorization: `Bearer ${token1}` },
      body: JSON.stringify({ currentPassword: "wrong-password", newPassword: "new-secret456" }),
    }), { params: Promise.resolve({}) });
    expect(badRes.status).toBe(403);
    expect(await getCurrentAuth(new Request("http://test/", { headers: { authorization: `Bearer ${token1}` } }))).not.toBeNull();

    // Correct change: caller gets a fresh token at the new epoch.
    const putRes = await PUT(new NextRequest("http://test/api/account", {
      method: "PUT",
      headers: { "content-type": "application/json", authorization: `Bearer ${token1}` },
      body: JSON.stringify({ currentPassword: "secret123", newPassword: "new-secret456" }),
    }), { params: Promise.resolve({}) });
    expect(putRes.status).toBe(200);
    const token2 = (await putRes.clone().json())?.data?.token as string;
    expect(token2).toBeTruthy();
    expect(token2).not.toBe(token1);

    // Old token dead, fresh token works.
    expect(await getCurrentAuth(new Request("http://test/", { headers: { authorization: `Bearer ${token1}` } }))).toBeNull();
    expect(await getCurrentAuth(new Request("http://test/", { headers: { authorization: `Bearer ${token2}` } }))).not.toBeNull();

    // Old password no longer logs in; new password does.
    const oldLogin = await POST(new NextRequest("http://test/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: "secret123" }),
    }), { params: Promise.resolve({ action: "login" }) });
    expect(oldLogin.status).toBe(401);

    const [row] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (row) await db.delete(users).where(eq(users.id, row.id));
  });
});
