import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { leads, LEAD_STATUSES, type LeadStatus } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { verifyEmail } from "@/lib/email-validation";
import { classifyProspect } from "@/lib/gemini";
import { emailVerifications, aiClassifications } from "@/db/schema";

const bulkSchema = z.object({
  action: z.enum(["classify", "validate", "setStatus", "delete"]),
  ids: z.array(z.string().uuid()).min(1).max(500),
  status: z.enum(LEAD_STATUSES).optional(),
});

/** Bulk operations with per-item results — partial failures are reported, not hidden. */
export const POST = route(async ({ req, auth }) => {
  const input = await parseBody(req, bulkSchema);
  if (input.action === "setStatus" && !input.status) {
    throw new ApiError(400, "status is required for setStatus", "validation");
  }

  const rows = await db
    .select()
    .from(leads)
    .where(and(inArray(leads.id, input.ids), eq(leads.workspaceId, auth.workspace.id)));
  if (!rows.length) throw new ApiError(404, "No matching leads", "not_found");

  const results: { id: string; ok: boolean; message?: string }[] = [];

  if (input.action === "delete") {
    await db.delete(leads).where(and(inArray(leads.id, rows.map((r) => r.id)), eq(leads.workspaceId, auth.workspace.id)));
    await logActivity(auth.workspace.id, "lead.bulk", `Deleted ${rows.length} lead(s)`);
    return { results: rows.map((r) => ({ id: r.id, ok: true })) };
  }

  if (input.action === "setStatus") {
    await db
      .update(leads)
      .set({ status: input.status as LeadStatus, updatedAt: new Date() })
      .where(and(inArray(leads.id, rows.map((r) => r.id)), eq(leads.workspaceId, auth.workspace.id)));
    await logActivity(auth.workspace.id, "lead.bulk", `Set status ${input.status} on ${rows.length} lead(s)`);
    return { results: rows.map((r) => ({ id: r.id, ok: true })) };
  }

  for (const row of rows) {
    try {
      if (input.action === "validate") {
        if (!row.email) {
          results.push({ id: row.id, ok: false, message: "No email address" });
          continue;
        }
        const v = await verifyEmail(row.email);
        await db.insert(emailVerifications).values({
          workspaceId: auth.workspace.id,
          leadId: row.id,
          email: row.email,
          status: v.status,
          provider: v.provider,
          level: v.level,
          details: v.details,
        });
        if (row.status === "newly_discovered") {
          await db.update(leads).set({ status: "pending_classification" }).where(eq(leads.id, row.id));
        }
        results.push({ id: row.id, ok: true, message: v.status });
      } else if (input.action === "classify") {
        const out = await classifyProspect(row);
        await db.insert(aiClassifications).values({
          workspaceId: auth.workspace.id,
          leadId: row.id,
          buyerType: out.result.buyer_type,
          confidence: String(out.result.confidence),
          businessCategory: out.result.business_category,
          productRelevance: out.result.product_relevance,
          reasoning: out.fallbackReason
            ? `${out.result.reasoning} [Fallback: ${out.fallbackReason}]`
            : out.result.reasoning,
          signals: out.result.signals,
          recommendation: out.result.recommendation,
          provider: out.provider,
          model: out.model,
        });
        if (row.status === "pending_classification" || row.status === "newly_discovered") {
          await db.update(leads)
            .set({ status: out.result.buyer_type === "B2B" && out.result.confidence >= 0.7 ? "needs_review" : "needs_review" })
            .where(eq(leads.id, row.id));
        }
        results.push({ id: row.id, ok: true, message: `${out.result.buyer_type} (${out.provider})` });
      }
    } catch (e) {
      results.push({ id: row.id, ok: false, message: (e as Error).message.slice(0, 200) });
    }
  }

  const okCount = results.filter((r) => r.ok).length;
  await logActivity(auth.workspace.id, "lead.bulk", `${input.action}: ${okCount}/${results.length} succeeded`);
  return { results, succeeded: okCount, failed: results.length - okCount };
});
