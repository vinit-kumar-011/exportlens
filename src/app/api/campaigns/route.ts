import { eq, and, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { outreachCampaigns, outreachMessages, emailTemplates, products } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { logActivity } from "@/lib/activity";

export const GET = route(async ({ auth }) => {
  const items = await db
    .select()
    .from(outreachCampaigns)
    .where(eq(outreachCampaigns.workspaceId, auth.workspace.id))
    .orderBy(sql`${outreachCampaigns.createdAt} DESC`);

  const stats = await db
    .select({
      campaignId: outreachMessages.campaignId,
      status: outreachMessages.status,
      count: sql<number>`count(*)::int`,
    })
    .from(outreachMessages)
    .where(eq(outreachMessages.workspaceId, auth.workspace.id))
    .groupBy(outreachMessages.campaignId, outreachMessages.status);

  return {
    items: items.map((c) => {
      const mine = stats.filter((s) => s.campaignId === c.id);
      const map = Object.fromEntries(mine.map((s) => [s.status, s.count]));
      return {
        ...c,
        stats: {
          draft: map.draft || 0,
          sent: (map.sent || 0) + (map.replied || 0),
          failed: map.failed || 0,
          replied: map.replied || 0,
          total: mine.reduce((a, b) => a + b.count, 0),
        },
      };
    }),
  };
});

const campaignSchema = z.object({
  name: z.string().trim().min(1).max(200),
  productId: z.string().uuid().optional().nullable(),
  templateId: z.string().uuid().optional().nullable(),
  dailyLimit: z.number().int().min(1).max(500).optional(),
});

export const POST = route(async ({ req, auth }) => {
  const input = await parseBody(req, campaignSchema);
  if (input.templateId) {
    const [t] = await db.select().from(emailTemplates)
      .where(and(eq(emailTemplates.id, input.templateId), eq(emailTemplates.workspaceId, auth.workspace.id)));
    if (!t) throw new ApiError(404, "Template not found", "not_found");
  }
  if (input.productId) {
    const [p] = await db.select().from(products)
      .where(and(eq(products.id, input.productId), eq(products.workspaceId, auth.workspace.id)));
    if (!p) throw new ApiError(404, "Product not found", "not_found");
  }
  const [row] = await db
    .insert(outreachCampaigns)
    .values({
      workspaceId: auth.workspace.id,
      name: input.name,
      productId: input.productId || null,
      templateId: input.templateId || null,
      dailyLimit: input.dailyLimit ?? 20,
    })
    .returning();
  await logActivity(auth.workspace.id, "campaign.created", `Campaign created: ${row.name}`);
  return row;
});
