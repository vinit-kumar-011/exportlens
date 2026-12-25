import type { ClassificationType, LeadStatus } from "@/db/schema";

export type ClassificationResult = {
  buyer_type: ClassificationType;
  confidence: number;
  business_category: string;
  product_relevance: "High" | "Medium" | "Low";
  reasoning: string;
  signals: string[];
  recommendation: string;
};

export type ProspectInput = {
  companyName?: string | null;
  website?: string | null;
  contactName?: string | null;
  jobTitle?: string | null;
  buyerCategory?: string | null;
  productInterest?: string | null;
  notes?: string | null;
  sourcePlatform?: string | null;
};

const WHOLESALE_KEYWORDS = /\b(wholesale|wholesaler|distributor|distributorship|importer|import|bulk|supply|supplies|trading|trade| sourcing|istributor)\b/i;
const B2B_KEYWORDS = /\b(import|export|wholesale|distribut|retail chain|sourcing|procurement|purchasing|buyer|merchandis|supply)\b/i;
const CONSUMER_KEYWORDS = /\b(individual|personal use|gift for|home use|one-time|student|hobbyist)\b/i;
const BUSINESS_TITLES = /\b(purchas|buyer|procurement|sourc|merchandis|supply chain|vendor|product manager|category manager|owner|founder|ceo|director|manager)\b/i;
const UNRELATED = /\b(residential|apartment|personal|family|individual consumer)\b/i;

/**
 * Deterministic rules-based classification fallback.
 * Clearly labelled by callers as "rules fallback (not AI)".
 */
export function classifyWithRules(input: ProspectInput): ClassificationResult {
  const hay = [
    input.companyName, input.website, input.jobTitle, input.buyerCategory,
    input.productInterest, input.notes, input.sourcePlatform,
  ].filter(Boolean).join(" ");

  const signals: string[] = [];
  let score = 0;

  const isRole = input.buyerCategory && !/consumer|other/i.test(input.buyerCategory);
  if (input.buyerCategory) {
    signals.push(`Buyer category set: ${input.buyerCategory}`);
    if (isRole) score += 2;
    else score -= 2;
  }
  if (WHOLESALE_KEYWORDS.test(hay)) { signals.push("Wholesale / distribution language"); score += 2; }
  if (B2B_KEYWORDS.test(hay)) { signals.push("Import/export or B2B indicators"); score += 2; }
  if (BUSINESS_TITLES.test(input.jobTitle || "")) { signals.push(`Business role: ${input.jobTitle}`); score += 2; }
  if (input.website) { signals.push("Company website present"); score += 1; }
  if (input.companyName && /\b(llc|inc|corp|ltd|gmbh|co\.|company|traders|enterprises|stores|interiors|decor)\b/i.test(input.companyName)) {
    signals.push("Legal/business entity naming"); score += 1;
  }
  if (CONSUMER_KEYWORDS.test(hay)) { signals.push("Consumer-style language"); score -= 3; }
  if (UNRELATED.test(hay)) { signals.push("Residential/individual context"); score -= 2; }
  if (!input.companyName && !input.website) { signals.push("No company identity available"); score -= 2; }

  let buyer_type: ClassificationType;
  let confidence: number;
  if (score >= 3) {
    buyer_type = "B2B";
    confidence = Math.min(0.85, 0.6 + score * 0.05);
  } else if (score >= 1) {
    buyer_type = "POTENTIAL_BUSINESS";
    confidence = Math.min(0.7, 0.5 + score * 0.05);
  } else if (score <= -2) {
    buyer_type = "INDIVIDUAL";
    confidence = Math.min(0.8, 0.6 + Math.abs(score) * 0.05);
  } else {
    buyer_type = "UNCERTAIN";
    confidence = 0.4;
  }

  // Low confidence → flag for manual review; never auto-qualify.
  const recommendation =
    confidence < 0.7 || buyer_type === "UNCERTAIN"
      ? "Flagged for manual review"
      : buyer_type === "B2B"
        ? "Approve after human review"
        : "Review before outreach";

  return {
    buyer_type,
    confidence: Math.round(confidence * 100) / 100,
    business_category: input.buyerCategory || (buyer_type === "B2B" ? "Business (category unknown)" : "Unknown"),
    product_relevance: input.productInterest ? "High" : "Medium",
    reasoning: signals.length
      ? `Rules-based assessment from ${signals.length} signal(s): ${signals.join("; ")}.`
      : "Insufficient signals for a confident classification.",
    signals,
    recommendation,
  };
}

/** Strict validation of a Gemini (or any) structured response. */
export function parseClassificationResponse(raw: unknown): ClassificationResult | null {
  const obj = typeof raw === "string" ? safeJson(raw) : raw;
  if (!obj || typeof obj !== "object") return null;
  const o = obj as Record<string, unknown>;
  const allowed: ClassificationType[] = ["B2B", "INDIVIDUAL", "POTENTIAL_BUSINESS", "UNCERTAIN"];
  const buyerType = String(o.buyer_type || "").toUpperCase().replace(/[\s-]+/g, "_");
  const normalized = buyerType === "INDIVIDUAL_CONSUMER" ? "INDIVIDUAL" : buyerType;
  if (!allowed.includes(normalized as ClassificationType)) return null;
  const confidence = Number(o.confidence);
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) return null;
  return {
    buyer_type: normalized as ClassificationType,
    confidence: Math.round(confidence * 100) / 100,
    business_category: str(o.business_category, "Unknown"),
    product_relevance: (["High", "Medium", "Low"].includes(String(o.product_relevance)) ? String(o.product_relevance) : "Medium") as "High" | "Medium" | "Low",
    reasoning: str(o.reasoning, ""),
    signals: Array.isArray(o.signals) ? o.signals.map((s) => String(s)).slice(0, 12) : [],
    recommendation: str(o.recommendation, "Manual review recommended"),
  };
}

function str(v: unknown, d: string): string {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, 2000) : d;
}

function safeJson(s: string): unknown {
  try {
    // Gemini sometimes wraps JSON in fences or prose; extract the outermost braces.
    const m = s.match(/\{[\s\S]*\}/);
    return m ? JSON.parse(m[0]) : null;
  } catch {
    return null;
  }
}

/**
 * Effective buyer type → lead status. POTENTIAL_BUSINESS and UNCERTAIN map to
 * needs_review — a lead is only disqualified when classified INDIVIDUAL.
 */
export function leadStatusForEffectiveType(type: ClassificationType): LeadStatus {
  switch (type) {
    case "B2B": return "qualified";
    case "INDIVIDUAL": return "disqualified";
    case "POTENTIAL_BUSINESS":
    case "UNCERTAIN": return "needs_review";
  }
}
