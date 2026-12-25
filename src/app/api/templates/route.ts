import { eq, and, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { emailTemplates } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { ensureDefaultTemplates } from "@/lib/template-service";

export const GET = route(async ({ auth }) => {
  await ensureDefaultTemplates(auth.workspace.id);
  const items = await db
    .select()
    .from(emailTemplates)
    .where(eq(emailTemplates.workspaceId, auth.workspace.id))
    .orderBy(sql`${emailTemplates.createdAt} ASC`);
  return { items };
});

const templateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  subject: z.string().trim().min(1).max(500),
  body: z.string().trim().min(1).max(20_000),
});

export const POST = route(async ({ req, auth }) => {
  const input = await parseBody(req, templateSchema);
  const [row] = await db
    .insert(emailTemplates)
    .values({ workspaceId: auth.workspace.id, ...input })
    .returning();
  return row;
});

const updateSchema = templateSchema.partial().extend({ id: z.string().uuid() });

export const PUT = route(async ({ req, auth }) => {
  const { id, ...patch } = await parseBody(req, updateSchema);
  const [row] = await db
    .update(emailTemplates)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(emailTemplates.id, id), eq(emailTemplates.workspaceId, auth.workspace.id)))
    .returning();
  if (!row) throw new ApiError(404, "Template not found", "not_found");
  return row;
});

export const DELETE = route(async ({ req, auth }) => {
  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id) throw new ApiError(400, "id query param required", "validation");
  const [row] = await db
    .delete(emailTemplates)
    .where(and(eq(emailTemplates.id, id), eq(emailTemplates.workspaceId, auth.workspace.id)))
    .returning({ id: emailTemplates.id });
  if (!row) throw new ApiError(404, "Template not found", "not_found");
  return { deleted: true };
});
