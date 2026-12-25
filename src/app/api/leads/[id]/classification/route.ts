import { eq, and } from "drizzle-orm";
import { db } from "@/db";
import { leads, aiClassifications } from "@/db/schema";
import { ApiError, route } from "@/lib/api";
import { classifyProspect } from "@/lib/gemini";
import { logActivity } from "@/lib/activity";

/** POST /api/leads/[id]/classification — classify a single lead (Gemini or labelled fallback). */
export const POST = route(async ({ params, auth }) => {
  const [lead] = await db
    .select()
    .from(leads)
    .where(and(eq(leads.id, params.id), eq(leads.workspaceId, auth.workspace.id)))
    .limit(1);
  if (!lead) throw new ApiError(404, "Lead not found", "not_found");

  const out = await classifyProspect(lead);
  const [row] = await db
    .insert(aiClassifications)
    .values({
      workspaceId: auth.workspace.id,
      leadId: lead.id,
      buyerType: out.result.buyer_type,
      confidence: String(out.result.confidence),
      businessCategory: out.result.business_category,
      productRelevance: out.result.product_relevance,
      reasoning: out.fallbackReason ? `${out.result.reasoning} [Fallback: ${out.fallbackReason}]` : out.result.reasoning,
      signals: out.result.signals,
      recommendation: out.result.recommendation,
      provider: out.provider,
      model: out.model,
    })
    .returning();

  if (lead.status === "newly_discovered" || lead.status === "pending_classification") {
    await db.update(leads).set({ status: "needs_review" }).where(eq(leads.id, lead.id));
  }
  await logActivity(auth.workspace.id, "ai.classified", `Classified ${lead.companyName || lead.email} → ${out.result.buyer_type} (${out.provider})`, {}, lead.id);
  return { classification: row, fallbackReason: out.fallbackReason };
});
