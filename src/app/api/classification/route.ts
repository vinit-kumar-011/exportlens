import { eq, and, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { leads, aiClassifications, type ClassificationType } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { classifyProspect } from "@/lib/gemini";
import { logActivity } from "@/lib/activity";

const runSchema = z.object({
  leadIds: z.array(z.string().uuid()).min(1).max(100),
});

/** POST /api/classification — batch classify (Gemini or labelled fallback). */
export const POST = route(async ({ req, auth }) => {
  const { leadIds } = await parseBody(req, runSchema);
  const rows = await db
    .select()
    .from(leads)
    .where(and(inArray(leads.id, leadIds), eq(leads.workspaceId, auth.workspace.id)));
  if (!rows.length) throw new ApiError(404, "No matching leads", "not_found");

  const results: { leadId: string; buyerType: string; confidence: number; provider: string; fallbackReason?: string }[] = [];
  for (const row of rows) {
    const out = await classifyProspect(row);
    await db.insert(aiClassifications).values({
      workspaceId: auth.workspace.id,
      leadId: row.id,
      buyerType: out.result.buyer_type,
      confidence: String(out.result.confidence),
      businessCategory: out.result.business_category,
      productRelevance: out.result.product_relevance,
      reasoning: out.fallbackReason ? `${out.result.reasoning} [Fallback: ${out.fallbackReason}]` : out.result.reasoning,
      signals: out.result.signals,
      recommendation: out.result.recommendation,
      provider: out.provider,
      model: out.model,
    });
    if (row.status === "newly_discovered" || row.status === "pending_classification") {
      await db.update(leads).set({ status: "needs_review" }).where(eq(leads.id, row.id));
    }
    results.push({
      leadId: row.id,
      buyerType: out.result.buyer_type,
      confidence: out.result.confidence,
      provider: out.provider,
      fallbackReason: out.fallbackReason,
    });
  }

  const geminiCount = results.filter((r) => r.provider === "gemini").length;
  await logActivity(auth.workspace.id, "ai.classified", `Classified ${results.length} lead(s) — ${geminiCount} via Gemini, ${results.length - geminiCount} via rules fallback`);
  return { results };
});

/** GET /api/classification — classification history (latest per lead by default). */
export const GET = route(async ({ req, auth }) => {
  const url = new URL(req.url);
  const all = url.searchParams.get("all") === "1";

  // Raw SQL rows come back snake_case; normalise to the camelCase shape the UI
  // expects (same shape as the drizzle branch) and attach the related lead.
  type RawRow = Record<string, unknown>;
  const rows: RawRow[] = all
    ? (
        await db
          .select()
          .from(aiClassifications)
          .where(eq(aiClassifications.workspaceId, auth.workspace.id))
          .orderBy(sql`${aiClassifications.createdAt} DESC`)
          .limit(300)
      ).map((r) => ({ ...r }) as RawRow)
    : (
        await db.execute(sql`
          SELECT DISTINCT ON (lead_id) *
          FROM ${aiClassifications}
          WHERE workspace_id = ${auth.workspace.id}
          ORDER BY lead_id, created_at DESC
          LIMIT 500
        `)
      ).rows as RawRow[];

  const leadIds = [...new Set(rows.map((r) => String(r.leadId ?? r.lead_id)).filter(Boolean))];
  const leadRows = leadIds.length
    ? await db.select().from(leads).where(inArray(leads.id, leadIds))
    : [];
  const leadMap = new Map(leadRows.map((l) => [l.id, l]));

  const items = rows.map((r) => {
    const isRaw = "lead_id" in r; // raw SQL row vs drizzle object
    const leadId = String(isRaw ? r.lead_id : r.leadId);
    return {
      id: String(isRaw ? r.id : r.id),
      workspaceId: String(isRaw ? r.workspace_id : r.workspaceId),
      leadId,
      buyerType: String(isRaw ? r.buyer_type : r.buyerType),
      confidence: String(isRaw ? r.confidence : r.confidence),
      businessCategory: (isRaw ? r.business_category : r.businessCategory) ?? null,
      productRelevance: (isRaw ? r.product_relevance : r.productRelevance) ?? null,
      reasoning: (isRaw ? r.reasoning : r.reasoning) ?? null,
      signals: (isRaw ? r.signals : r.signals) ?? null,
      recommendation: (isRaw ? r.recommendation : r.recommendation) ?? null,
      provider: String(isRaw ? r.provider : r.provider),
      model: (isRaw ? r.model : r.model) ?? null,
      status: String(isRaw ? r.status : r.status),
      overrideType: (isRaw ? r.override_type : r.overrideType) ?? null,
      reviewedAt: (isRaw ? r.reviewed_at : r.reviewedAt) ?? null,
      createdAt: (isRaw ? r.created_at : r.createdAt) ?? null,
      lead: leadMap.get(leadId) ?? undefined,
    };
  });

  return { items };
});

