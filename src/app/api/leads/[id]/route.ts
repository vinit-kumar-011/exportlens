import { eq, and } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { leads, emailVerifications, aiClassifications, outreachMessages, activityLogs, leadProducts, products, LEAD_STATUSES } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { logActivity } from "@/lib/activity";

export const GET = route(async ({ params, auth }) => {
  const id = params.id;
  const [lead] = await db
    .select()
    .from(leads)
    .where(and(eq(leads.id, id), eq(leads.workspaceId, auth.workspace.id)))
    .limit(1);
  if (!lead) throw new ApiError(404, "Lead not found", "not_found");

  const [verifications, classifications, messages, associated] = await Promise.all([
    db.select().from(emailVerifications)
      .where(and(eq(emailVerifications.leadId, id), eq(emailVerifications.workspaceId, auth.workspace.id)))
      .orderBy(emailVerifications.verifiedAt),
    db.select().from(aiClassifications)
      .where(and(eq(aiClassifications.leadId, id), eq(aiClassifications.workspaceId, auth.workspace.id)))
      .orderBy(aiClassifications.createdAt),
    db.select().from(outreachMessages)
      .where(and(eq(outreachMessages.leadId, id), eq(outreachMessages.workspaceId, auth.workspace.id)))
      .orderBy(outreachMessages.createdAt),
    db.select({ product: products, createdAt: leadProducts.createdAt })
      .from(leadProducts)
      .innerJoin(products, eq(products.id, leadProducts.productId))
      .where(eq(leadProducts.leadId, id)),
  ]);

  const activity = await db
    .select()
    .from(activityLogs)
    .where(and(eq(activityLogs.leadId, id), eq(activityLogs.workspaceId, auth.workspace.id)))
    .orderBy(activityLogs.createdAt)
    .limit(50);

  return { lead, verifications, classifications, messages, products: associated, activity };
});

const updateSchema = z.object({
  companyName: z.string().max(300).optional(),
  contactName: z.string().max(200).optional(),
  jobTitle: z.string().max(200).optional(),
  website: z.string().max(500).optional(),
  email: z.string().max(320).optional(),
  phone: z.string().max(60).optional(),
  country: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  city: z.string().max(100).optional(),
  productInterest: z.string().max(200).optional(),
  buyerCategory: z.string().max(100).optional(),
  sourcePlatform: z.string().max(50).optional(),
  sourceUrl: z.string().max(1000).optional(),
  notes: z.string().max(5000).optional(),
  status: z.enum(LEAD_STATUSES).optional(),
});

export const PUT = route(async ({ req, params, auth }) => {
  const input = await parseBody(req, updateSchema);
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  for (const [k, v] of Object.entries(input)) {
    if (v !== undefined) patch[k] = typeof v === "string" ? v.trim() : v;
  }
  const [row] = await db
    .update(leads)
    .set(patch)
    .where(and(eq(leads.id, params.id), eq(leads.workspaceId, auth.workspace.id)))
    .returning();
  if (!row) throw new ApiError(404, "Lead not found", "not_found");
  if (input.status) {
    await logActivity(auth.workspace.id, "lead.status", `Status of ${row.companyName || row.email} → ${input.status}`, { status: input.status }, row.id);
  }
  return row;
});

export const DELETE = route(async ({ params, auth }) => {
  const [row] = await db
    .delete(leads)
    .where(and(eq(leads.id, params.id), eq(leads.workspaceId, auth.workspace.id)))
    .returning({ id: leads.id });
  if (!row) throw new ApiError(404, "Lead not found", "not_found");
  return { deleted: true };
});
