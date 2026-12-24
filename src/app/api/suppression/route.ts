import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { suppressionContacts } from "@/db/schema";
import { notFound, parseBody, route } from "@/lib/api";
import { addSuppression } from "@/lib/outreach-service";

export const GET = route(async ({ auth }) => db.select().from(suppressionContacts).where(eq(suppressionContacts.workspaceId, auth.workspaceId)).orderBy(desc(suppressionContacts.createdAt)));
export const POST = route(async ({ req, auth }) => {
  const b = await parseBody(req, z.object({ email: z.string().trim().email().max(254), reason: z.enum(["manual", "bounced", "complaint"]).default("manual") }));
  await addSuppression(auth.workspaceId, b.email, b.reason);
  return { ok: true };
});
export const DELETE = route(async ({ req, auth }) => {
  const { id } = await parseBody(req, z.object({ id: z.string().uuid() }));
  const r = await db.delete(suppressionContacts).where(and(eq(suppressionContacts.id, id), eq(suppressionContacts.workspaceId, auth.workspaceId))).returning();
  if (!r.length) throw notFound("Suppression entry");
  return { ok: true };
});
