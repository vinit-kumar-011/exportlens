import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users, workspaces } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { hashPassword, verifyPassword } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { geminiConfigured } from "@/lib/classification";
import { getActiveEmailProvider } from "@/lib/email-providers";

export const GET = route(async ({ auth }) => ({
  user: auth.user,
  workspace: auth.workspace,
  capabilities: {
    gemini: geminiConfigured(),
    emailProvider: getActiveEmailProvider()?.name ?? null,
    zerobounce: !!process.env.ZEROBOUNCE_API_KEY,
  },
}));

const patchSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  workspaceName: z.string().trim().min(1).max(100).optional(),
  exportCountry: z.string().trim().max(80).optional(),
  senderName: z.string().trim().max(120).nullable().optional(),
  senderCompany: z.string().trim().max(150).nullable().optional(),
  senderAddress: z.string().trim().max(300).nullable().optional(),
  replyToEmail: z.string().trim().email().max(254).nullable().optional().or(z.literal("").transform(() => null)),
  currentPassword: z.string().max(200).optional(),
  newPassword: z.string().min(8).max(200).optional(),
});

export const PATCH = route(async ({ req, auth }) => {
  const i = await parseBody(req, patchSchema);
  if (i.newPassword) {
    const [u] = await db.select().from(users).where(eq(users.id, auth.userId));
    if (!i.currentPassword || !(await verifyPassword(i.currentPassword, u.passwordHash))) throw new ApiError(400, "Current password is incorrect", "invalid_credentials");
    await db.update(users).set({ passwordHash: await hashPassword(i.newPassword) }).where(eq(users.id, auth.userId));
  }
  if (i.name) await db.update(users).set({ name: i.name }).where(eq(users.id, auth.userId));
  const w: Record<string, unknown> = {};
  if (i.workspaceName) w.name = i.workspaceName;
  for (const k of ["exportCountry", "senderName", "senderCompany", "senderAddress", "replyToEmail"] as const) {
    if (i[k] !== undefined) w[k] = i[k] === "" ? null : i[k];
  }
  if (Object.keys(w).length) await db.update(workspaces).set(w).where(eq(workspaces.id, auth.workspaceId));
  await logActivity(db, { workspaceId: auth.workspaceId, userId: auth.userId }, "account", "updated", "Account / workspace settings updated");
  return { ok: true };
});
