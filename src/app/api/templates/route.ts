import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { emailTemplates } from "@/db/schema";
import { notFound, parseBody, route } from "@/lib/api";

const schema = z.object({ name: z.string().trim().min(1).max(120), subject: z.string().trim().min(1).max(300), body: z.string().trim().min(1).max(20000) });

export const GET = route(async ({ auth }) => db.select().from(emailTemplates).where(eq(emailTemplates.workspaceId, auth.workspaceId)).orderBy(desc(emailTemplates.createdAt)));
export const POST = route(async ({ req, auth }) => {
  const [t] = await db.insert(emailTemplates).values({ ...(await parseBody(req, schema)), workspaceId: auth.workspaceId }).returning();
  return t;
});
export const PATCH = route(async ({ req, auth }) => {
  const { id, ...rest } = await parseBody(req, schema.extend({ id: z.string().uuid() }));
  const [t] = await db.update(emailTemplates).set({ ...rest, updatedAt: new Date() }).where(and(eq(emailTemplates.id, id), eq(emailTemplates.workspaceId, auth.workspaceId))).returning();
  if (!t) throw notFound("Template");
  return t;
});
export const DELETE = route(async ({ req, auth }) => {
  const { id } = await parseBody(req, z.object({ id: z.string().uuid() }));
  const r = await db.delete(emailTemplates).where(and(eq(emailTemplates.id, id), eq(emailTemplates.workspaceId, auth.workspaceId))).returning();
  if (!r.length) throw notFound("Template");
  return { ok: true };
});
