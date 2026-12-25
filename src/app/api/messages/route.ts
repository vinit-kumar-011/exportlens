import { eq, and, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { outreachMessages, leads, products } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { logActivity } from "@/lib/activity";

export const GET = route(async ({ req, auth }) => {
  const url = new URL(req.url);
  const status = url.searchParams.get("status") || undefined;
  const conds = [eq(outreachMessages.workspaceId, auth.workspace.id)];
  if (status) conds.push(eq(outreachMessages.status, status as never));

  const rows = await db
    .select({ message: outreachMessages, lead: leads, product: products })
    .from(outreachMessages)
    .innerJoin(leads, eq(leads.id, outreachMessages.leadId))
    .leftJoin(products, eq(products.id, outreachMessages.productId))
    .where(and(...conds))
    .orderBy(sql`${outreachMessages.createdAt} DESC`)
    .limit(200);

  return { items: rows };
});

const createSchema = z.object({
  leadId: z.string().uuid(),
  productId: z.string().uuid().optional().nullable(),
  subject: z.string().trim().min(1).max(500),
  body: z.string().trim().min(1).max(50_000),
});

/** POST /api/messages — compose a single draft (recipient preview available client-side). */
export const POST = route(async ({ req, auth }) => {
  const input = await parseBody(req, createSchema);

  const [lead] = await db
    .select()
    .from(leads)
    .where(and(eq(leads.id, input.leadId), eq(leads.workspaceId, auth.workspace.id)))
    .limit(1);
  if (!lead) throw new ApiError(404, "Lead not found", "not_found");

  if (input.productId) {
    const [product] = await db
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.id, input.productId), eq(products.workspaceId, auth.workspace.id)))
      .limit(1);
    if (!product) throw new ApiError(404, "Product not found", "not_found");
  }

  const [row] = await db
    .insert(outreachMessages)
    .values({
      workspaceId: auth.workspace.id,
      leadId: lead.id,
      productId: input.productId || null,
      subject: input.subject,
      body: input.body,
      status: "draft",
    })
    .returning();
  await logActivity(auth.workspace.id, "outreach.draft", `Draft created for ${lead.companyName || lead.email}`, {}, lead.id);
  return row;
});

