import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users, workspaces } from "@/db/schema";
import { ApiError, clientIp, parseBody, publicRoute } from "@/lib/api";
import { SESSION_COOKIE, hashPassword, sessionCookieOptions, signSession, verifyPassword } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { ensureDefaultTemplates } from "@/lib/outreach-service";
import { DEFAULT_TEMPLATES } from "@/lib/templates";

const registerSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
  workspaceName: z.string().trim().max(100).optional(),
});
const loginSchema = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(200) });

export const POST = publicRoute<{ action: string }>(async ({ req, params }) => {
  const store = await cookies();
  if (params.action === "logout") {
    store.delete(SESSION_COOKIE);
    return { ok: true };
  }
  if (params.action === "register") {
    rateLimit(`register:${clientIp(req)}`, 10, 10 * 60_000);
    const input = await parseBody(req, registerSchema);
    const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, input.email));
    if (exists) throw new ApiError(409, "An account with this email already exists", "email_taken");
    const passwordHash = await hashPassword(input.password);
    const result = await db.transaction(async (tx) => {
      const [u] = await tx.insert(users).values({ email: input.email, name: input.name, passwordHash }).returning();
      const [w] = await tx.insert(workspaces).values({ name: input.workspaceName || `${input.name}'s Export Workspace`, ownerId: u.id, senderName: input.name }).returning();
      return { u, w };
    });
    await ensureDefaultTemplates(result.w.id, DEFAULT_TEMPLATES);
    store.set(SESSION_COOKIE, await signSession({ userId: result.u.id, workspaceId: result.w.id }), sessionCookieOptions(req));
    return { user: { id: result.u.id, name: result.u.name, email: result.u.email } };
  }
  if (params.action === "login") {
    rateLimit(`login:${clientIp(req)}`, 20, 5 * 60_000);
    const input = await parseBody(req, loginSchema);
    rateLimit(`login:${input.email}`, 8, 5 * 60_000);
    const [row] = await db.select({ u: users, w: workspaces }).from(users).innerJoin(workspaces, eq(workspaces.ownerId, users.id)).where(eq(users.email, input.email));
    // Constant-ish behaviour: always run a bcrypt compare.
    const ok = await verifyPassword(input.password, row?.u.passwordHash ?? "$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinv");
    if (!row || !ok) throw new ApiError(401, "Invalid email or password", "invalid_credentials");
    store.set(SESSION_COOKIE, await signSession({ userId: row.u.id, workspaceId: row.w.id }), sessionCookieOptions(req));
    return { user: { id: row.u.id, name: row.u.name, email: row.u.email } };
  }
  throw new ApiError(404, "Unknown auth action", "not_found");
});
