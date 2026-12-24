import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { leads, emailVerifications, aiClassifications, products, providerIntegrations } from "@/db/schema";
import { ApiError, notFound } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { basicVerify, simulateVerify, zeroBounceVerify, type VerificationResult } from "@/lib/email-validation";
import { classifyWithGemini, geminiConfigured, needsReviewFor, rulesBasedClassify, type ClassificationResult } from "@/lib/classification";
import type { Auth } from "@/lib/auth";

export async function mapLimit<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]);
      }
    }),
  );
  return out;
}

export async function recordProvider(ws: string, key: string, ok: boolean, error?: string) {
  const now = new Date();
  await db
    .insert(providerIntegrations)
    .values({ workspaceId: ws, providerKey: key, lastTestedAt: now, lastSuccessAt: ok ? now : null, lastError: ok ? null : (error ?? "Unknown error") })
    .onConflictDoUpdate({
      target: [providerIntegrations.workspaceId, providerIntegrations.providerKey],
      set: ok ? { lastSuccessAt: now, lastTestedAt: now, lastError: null, updatedAt: now } : { lastError: error ?? "Unknown error", lastTestedAt: now, updatedAt: now },
    });
}

export async function verifyLeads(auth: Auth, leadIds: string[]) {
  const ws = auth.workspaceId;
  const rows = await db.select().from(leads).where(and(eq(leads.workspaceId, ws), inArray(leads.id, leadIds)));
  if (!rows.length) throw notFound("Leads");
  const zbKey = process.env.ZEROBOUNCE_API_KEY;
  const results = await mapLimit(rows, 5, async (lead) => {
    if (!lead.email) return { id: lead.id, skipped: true as const };
    let r: VerificationResult;
    if (lead.isDemo) r = simulateVerify(lead.email);
    else if (zbKey) {
      try {
        r = await zeroBounceVerify(lead.email, zbKey);
        await recordProvider(ws, "zerobounce", true);
      } catch (e) {
        await recordProvider(ws, "zerobounce", false, (e as Error).message);
        r = await basicVerify(lead.email);
        r.details = { ...r.details, providerError: (e as Error).message, note: "Third-party provider failed; fell back to basic DNS check." };
      }
    } else r = await basicVerify(lead.email);
    await db.insert(emailVerifications).values({ workspaceId: ws, leadId: lead.id, email: lead.email, status: r.status, level: r.level, provider: r.provider, details: r.details });
    const advance = ["newly_discovered", "pending_validation"].includes(lead.status);
    await db.update(leads).set({
      emailStatus: r.status, updatedAt: new Date(),
      ...(advance ? { status: lead.buyerType ? "needs_review" : "pending_classification" } : {}),
    }).where(eq(leads.id, lead.id));
    return { id: lead.id, status: r.status, level: r.level, provider: r.provider };
  });
  const done = results.filter((r) => !("skipped" in r));
  await logActivity(db, { workspaceId: ws, userId: auth.userId }, "email", "verified", `Verified ${done.length} email(s); ${results.length - done.length} lead(s) had no email`, { count: done.length });
  return { checked: done.length, skippedNoEmail: results.length - done.length, results };
}

async function applyClassification(auth: Auth, lead: typeof leads.$inferSelect, c: ClassificationResult) {
  const review = needsReviewFor(c);
  await db.insert(aiClassifications).values({
    workspaceId: auth.workspaceId, leadId: lead.id, buyerType: c.buyer_type, confidence: c.confidence, businessCategory: c.business_category,
    productRelevance: c.product_relevance, reasoning: c.reasoning, signals: c.signals, recommendation: c.recommendation, source: c.source,
    model: c.model, needsReview: review, createdBy: auth.userId,
  });
  const early = ["newly_discovered", "pending_validation", "pending_classification"].includes(lead.status);
  await db.update(leads).set({
    buyerType: c.buyer_type, classificationSource: c.source, classificationConfidence: c.confidence, needsReview: review,
    reviewedAt: null, updatedAt: new Date(), ...(early ? { status: "needs_review" } : {}),
  }).where(eq(leads.id, lead.id));
}

export async function classifyLeads(auth: Auth, leadIds: string[], engine: "auto" | "rules") {
  const ws = auth.workspaceId;
  const rows = await db.select().from(leads).where(and(eq(leads.workspaceId, ws), inArray(leads.id, leadIds)));
  if (!rows.length) throw notFound("Leads");
  const prods = await db.select({ name: products.name }).from(products).where(eq(products.workspaceId, ws));
  const exportProducts = prods.map((p) => p.name).join(", ");
  const keywords = prods.flatMap((p) => p.name.toLowerCase().split(/\s+/));
  const useGemini = engine === "auto" && geminiConfigured();
  const results = await mapLimit(rows, 3, async (lead) => {
    try {
      const c = useGemini ? await classifyWithGemini(lead, { exportProducts }) : rulesBasedClassify(lead, keywords);
      await applyClassification(auth, lead, c);
      return { id: lead.id, ok: true as const, buyerType: c.buyer_type, confidence: c.confidence, source: c.source };
    } catch (e) {
      return { id: lead.id, ok: false as const, error: (e as Error).message };
    }
  });
  const ok = results.filter((r) => r.ok).length;
  if (useGemini) {
    const firstErr = results.find((r) => !r.ok);
    await recordProvider(ws, "gemini", ok > 0 || !firstErr, firstErr && "error" in firstErr ? firstErr.error : undefined);
  }
  await logActivity(db, { workspaceId: ws, userId: auth.userId }, "classification", "ran",
    `Classified ${ok}/${results.length} lead(s) using ${useGemini ? "Gemini" : "rules-based fallback"}`, { engine: useGemini ? "gemini" : "rules_fallback", ok, failed: results.length - ok });
  return { engine: useGemini ? "gemini" : "rules_fallback", processed: results.length, succeeded: ok, failed: results.length - ok, results };
}

export async function overrideClassification(
  auth: Auth, leadId: string, input: { buyerType: string; decision: "qualify" | "disqualify" | "none"; note?: string },
) {
  const ws = auth.workspaceId;
  const [lead] = await db.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.workspaceId, ws)));
  if (!lead) throw notFound("Lead");
  if (input.decision === "qualify" && !["B2B", "POTENTIAL_BUSINESS"].includes(input.buyerType)) {
    throw new ApiError(400, "Only business buyers can be qualified", "invalid_decision");
  }
  await db.insert(aiClassifications).values({
    workspaceId: ws, leadId, buyerType: input.buyerType, confidence: 1, businessCategory: lead.buyerCategory, productRelevance: null,
    reasoning: input.note || "Manual review decision by user", signals: ["Human review"], recommendation: input.decision === "none" ? "Classification updated manually" : `User decision: ${input.decision}`,
    source: "manual", model: null, needsReview: false, createdBy: auth.userId,
  });
  const status = input.decision === "qualify" ? "qualified" : input.decision === "disqualify" ? "disqualified" : lead.status;
  await db.update(leads).set({
    buyerType: input.buyerType, classificationSource: "manual", classificationConfidence: 1, needsReview: false, reviewedAt: new Date(), status, updatedAt: new Date(),
  }).where(eq(leads.id, leadId));
  await logActivity(db, { workspaceId: ws, userId: auth.userId, leadId }, "classification", "overridden",
    `Manual review: ${input.buyerType}${input.decision !== "none" ? `, ${input.decision}d` : ""}`, { previous: lead.buyerType, decision: input.decision });
  return { id: leadId, status, buyerType: input.buyerType };
}
