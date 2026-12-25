import { eq, and, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { suppressionContacts } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";

export const GET = route(async ({ auth }) => {
  const items = await db
    .select()
    .from(suppressionContacts)
    .where(eq(suppressionContacts.workspaceId, auth.workspace.id))
    .orderBy(sql`${suppressionContacts.createdAt} DESC`)
    .limit(500);
  return { items };
});

const addSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  reason: z.enum(["unsubscribe", "bounce", "complaint", "manual"]).default("manual"),
});

export const POST = route(async ({ req, auth }) => {
  const input = await parseBody(req, addSchema);
  const [row] = await db
    .insert(suppressionContacts)
    .values({ workspaceId: auth.workspace.id, ...input })
    .onConflictDoUpdate({
      target: [suppressionContacts.workspaceId, suppressionContacts.email],
      set: { reason: input.reason },
    })
    .returning();
  return row;
});

export const DELETE = route(async ({ req, auth }) => {
  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id) throw new ApiError(400, "id query param required", "validation");
  const [row] = await db
    .delete(suppressionContacts)
    .where(and(eq(suppressionContacts.id, id), eq(suppressionContacts.workspaceId, auth.workspace.id)))
    .returning({ id: suppressionContacts.id });
  if (!row) throw new ApiError(404, "Not found", "not_found");
  return { deleted: true };
});
