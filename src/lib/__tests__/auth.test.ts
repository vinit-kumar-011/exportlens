import { describe, it, expect, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import {
  hashPassword, verifyPassword, signSession, readSessionToken, SESSION_COOKIE,
} from "@/lib/auth";
import { ensureDefaultTemplates } from "@/lib/template-service";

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
