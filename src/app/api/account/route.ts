import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users, workspaces } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { cookies } from "next/headers";
import {
  SESSION_COOKIE, hashPassword, sessionCookieOptions, signSession, verifyPassword,
} from "@/lib/auth";

/** GET /api/account — current user + workspace settings. */
export const GET = route(async ({ auth }) => ({
  user: { id: auth.user.id, email: auth.user.email, name: auth.user.name, createdAt: auth.user.createdAt },
  workspace: {
    id: auth.workspace.id,
    name: auth.workspace.name,
    senderName: auth.workspace.senderName,
    senderEmail: auth.workspace.senderEmail,
  },
}));

const updateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  workspaceName: z.string().trim().min(1).max(100).optional(),
  senderName: z.string().trim().max(100).optional(),
  senderEmail: z.string().email().max(254).optional().or(z.literal("")),
  currentPassword: z.string().max(200).optional(),
  newPassword: z.string().min(8).max(200).optional(),
});

/** PUT /api/account — account/workspace settings, password change requires current password. */
export const PUT = route(async ({ req, auth }) => {
  const input = await parseBody(req, updateSchema);

  let freshToken: string | null = null;
  if (input.newPassword) {
    if (!input.currentPassword) throw new ApiError(400, "Current password required", "validation");
    const ok = await verifyPassword(input.currentPassword, auth.user.passwordHash);
    if (!ok) throw new ApiError(403, "Current password is incorrect", "bad_password");
    // Advance the session epoch: every other outstanding session is revoked.
    // This caller receives a fresh token at the new epoch (cookie + body, the
    // client captures body tokens automatically) so they stay signed in.
    const newVersion = (auth.user.sessionVersion ?? 0) + 1;
    await db
      .update(users)
      .set({ passwordHash: await hashPassword(input.newPassword), sessionVersion: newVersion })
      .where(eq(users.id, auth.user.id));
    freshToken = await signSession({
      userId: auth.user.id, workspaceId: auth.workspace.id, sessionVersion: newVersion,
    });
    const store = await cookies();
    store.set(SESSION_COOKIE, freshToken, sessionCookieOptions(req));
  }

  if (input.name) {
    await db.update(users).set({ name: input.name }).where(eq(users.id, auth.user.id));
  }
  if (input.workspaceName || input.senderName !== undefined || input.senderEmail !== undefined) {
    await db
      .update(workspaces)
      .set({
        ...(input.workspaceName ? { name: input.workspaceName } : {}),
        ...(input.senderName !== undefined ? { senderName: input.senderName || null } : {}),
        ...(input.senderEmail !== undefined ? { senderEmail: input.senderEmail || null } : {}),
      })
      .where(eq(workspaces.id, auth.workspace.id));
  }

  return freshToken ? { ok: true, token: freshToken } : { ok: true };
});
