import { eq } from "drizzle-orm";
import { z } from "zod";
import { cookies } from "next/headers";
import { db } from "@/db";
import { users, workspaces } from "@/db/schema";
import { ApiError, clientIp, parseBody, publicRoute } from "@/lib/api";
import {
  SESSION_COOKIE, hashPassword, readSessionToken, revokeUserSessions, sessionCookieOptions,
  signSession, tokenFromRequest, verifyPassword,
} from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { ensureDefaultTemplates } from "@/lib/template-service";

const registerSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
  workspaceName: z.string().trim().max(100).optional(),
});
const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(200),
});

export const POST = publicRoute(async ({ req, params }) => {
  const store = await cookies();
  const action = params.action;

  if (action === "logout") {
    // Revoke server-side too: bump the user's session epoch so any copied or
    // still-cached JWT stops working immediately, not just at cookie expiry.
    const presented = tokenFromRequest(req) || store.get(SESSION_COOKIE)?.value || null;
    if (presented) {
      const session = await readSessionToken(presented).catch(() => null);
      if (session) await revokeUserSessions(session.userId);
    }
    // Expire with the SAME attributes the cookie was set with (Secure/
    // SameSite=None/Partitioned on https) — a bare delete() may not match
    // and leave the old cookie in place.
    store.set(SESSION_COOKIE, "", { ...sessionCookieOptions(req), maxAge: 0, expires: new Date(0) });
    return { ok: true };
  }

  if (action === "register") {
    await rateLimit(`register:${clientIp(req)}`, 10, 10 * 60_000);
    const input = await parseBody(req, registerSchema);
    const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, input.email));
    if (exists) throw new ApiError(409, "An account with this email already exists", "email_taken");
    const passwordHash = await hashPassword(input.password);
    const result = await db.transaction(async (tx) => {
      const [u] = await tx.insert(users).values({ email: input.email, name: input.name, passwordHash }).returning();
      const [w] = await tx
        .insert(workspaces)
        .values({
          name: input.workspaceName || `${input.name}'s Export Workspace`,
          ownerId: u.id,
          senderName: input.name,
        })
        .returning();
      return { u, w };
    });
    await ensureDefaultTemplates(result.w.id);
    const token = await signSession({ userId: result.u.id, workspaceId: result.w.id, sessionVersion: result.u.sessionVersion ?? 0 });
    store.set(SESSION_COOKIE, token, sessionCookieOptions(req));
    return { token, user: { id: result.u.id, name: result.u.name, email: result.u.email }, workspace: { id: result.w.id, name: result.w.name } };
  }

  if (action === "login") {
    await rateLimit(`login:${clientIp(req)}`, 20, 5 * 60_000);
    const input = await parseBody(req, loginSchema);
    await rateLimit(`login:${input.email}`, 8, 5 * 60_000);
    const [row] = await db
      .select({ u: users, w: workspaces })
      .from(users)
      .innerJoin(workspaces, eq(workspaces.ownerId, users.id))
      .where(eq(users.email, input.email));
    const ok = await verifyPassword(
      input.password,
      row?.u.passwordHash || "$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinv",
    );
    if (!row || !ok) throw new ApiError(401, "Invalid email or password", "invalid_credentials");
    const token = await signSession({ userId: row.u.id, workspaceId: row.w.id, sessionVersion: row.u.sessionVersion ?? 0 });
    store.set(SESSION_COOKIE, token, sessionCookieOptions(req));
    return { token, user: { id: row.u.id, name: row.u.name, email: row.u.email }, workspace: { id: row.w.id, name: row.w.name } };
  }

  throw new ApiError(404, "Unknown auth action", "not_found");
});
