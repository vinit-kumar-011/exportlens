import { z } from "zod";
import { FREE_EMAIL_DOMAINS, domainFromWebsite } from "@/lib/leads-core";

export const classificationSchema = z.object({
  buyer_type: z.enum(["B2B", "INDIVIDUAL", "POTENTIAL_BUSINESS", "UNCERTAIN"]),
  confidence: z.number().min(0).max(1),
  business_category: z.string().max(120),
  product_relevance: z.enum(["High", "Medium", "Low", "None"]),
  reasoning: z.string().max(1500),
  signals: z.array(z.string().max(200)).max(12),
  recommendation: z.string().max(300),
});
export type Classification = z.infer<typeof classificationSchema>;
export type ClassificationResult = Classification & { source: "gemini" | "rules_fallback"; model: string | null };

export const LOW_CONFIDENCE = 0.65;
export const needsReviewFor = (c: Pick<Classification, "buyer_type" | "confidence">) =>
  c.confidence < LOW_CONFIDENCE || c.buyer_type === "UNCERTAIN" || c.buyer_type === "POTENTIAL_BUSINESS";

export type ClassifiableLead = {
  companyName: string;
  contactName?: string | null;
  jobTitle?: string | null;
  website?: string | null;
  email?: string | null;
  buyerCategory?: string | null;
  productInterest?: string | null;
  sourcePlatform?: string | null;
  sourceUrl?: string | null;
  notes?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
};

/** Parse + strictly validate a Gemini JSON payload. Throws on any violation. */
export function parseGeminiResponse(text: string): Classification {
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  let json: unknown;
  try {
    json = JSON.parse(t);
  } catch {
    throw new Error("Gemini response was not valid JSON");
  }
  const r = classificationSchema.safeParse(json);
  if (!r.success) throw new Error("Gemini response failed schema validation: " + r.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; "));
  return r.data;
}

const B2B_WORDS = ["wholesale", "wholesaler", "import", "importer", "imports", "distribut", "trading", "supply", "supplier", "sourcing", "export", "merchant", "emporium", "outlet", "stores", "boutique", "gallery", "retail", "furnish", "interiors", "interior", "wellness", "studio", "gifts", "gift shop", "home goods", "furniture", "decor"];
const STRONG_B2B = ["wholesale", "importer", "import", "distribut", "trading", "sourcing", "supply"];
const BIZ_SUFFIX = /\b(llc|inc|corp|ltd|co\.|company|pvt|llp|gmbh|group|enterprises|traders|imports|exports|supply|distributors|wholesale|stores?|shop|market|boutique)\b/i;
const BUYER_TITLES = ["buyer", "purchas", "procurement", "sourcing", "merchandis", "owner", "founder", "director", "manager", "ceo", "president", "category"];
const INDIVIDUAL_HINTS = ["personal use", "for myself", "hobby", "gift for", "my home", "my house", "student", "individual", "consumer", "home use", "one-time", "single piece"];

/**
 * Deterministic rules-based classifier. Used ONLY when Gemini is unavailable and always labelled
 * `rules_fallback`. Confidence is capped at 0.8 since heuristics cannot match model judgement.
 */
export function rulesBasedClassify(lead: ClassifiableLead, productKeywords: string[] = []): ClassificationResult {
  const text = [lead.companyName, lead.buyerCategory, lead.notes, lead.productInterest, lead.website, lead.sourceUrl].filter(Boolean).join(" ").toLowerCase();
  const title = (lead.jobTitle ?? "").toLowerCase();
  const signals: string[] = [];
  let score = 0; // positive => business
  const strong = STRONG_B2B.filter((w) => text.includes(w));
  if (strong.length) { score += 2.5; signals.push(`Trade keywords in profile: ${strong.slice(0, 3).join(", ")}`); }
  const soft = B2B_WORDS.filter((w) => !STRONG_B2B.includes(w) && text.includes(w));
  if (soft.length) { score += 1; signals.push(`Retail/business keywords: ${soft.slice(0, 3).join(", ")}`); }
  if (BIZ_SUFFIX.test(lead.companyName)) { score += 1; signals.push("Company name has a business-entity form"); }
  const domain = domainFromWebsite(lead.website);
  if (domain && !FREE_EMAIL_DOMAINS.has(domain)) { score += 1; signals.push("Has a company website"); }
  const emailDomain = lead.email?.split("@")[1]?.toLowerCase();
  const freeEmail = !!emailDomain && FREE_EMAIL_DOMAINS.has(emailDomain);
  if (emailDomain && !freeEmail) { score += 0.5; signals.push("Uses a company email domain"); }
  if (freeEmail) { score -= 1; signals.push("Uses a free personal email provider"); }
  if (BUYER_TITLES.some((w) => title.includes(w))) { score += 1; signals.push(`Buying-relevant job title: ${lead.jobTitle}`); }
  const indiv = INDIVIDUAL_HINTS.filter((w) => text.includes(w) || title.includes(w));
  if (indiv.length) { score -= 3; signals.push(`Consumer indicators: ${indiv.join(", ")}`); }
  const looksLikePerson = /^[a-z]+ [a-z]+$/i.test(lead.companyName.trim()) && !BIZ_SUFFIX.test(lead.companyName) && soft.length + strong.length === 0;
  if (looksLikePerson) { score -= 1.5; signals.push("Company name looks like a personal name"); }
  if (!lead.website && !lead.jobTitle && !lead.notes && !lead.buyerCategory) { score -= 0.5; signals.push("Very little profile information"); }

  const kws = [...productKeywords, ...(lead.productInterest ? lead.productInterest.toLowerCase().split(/[,/;]+/).map((s) => s.trim()) : [])].filter(Boolean);
  const defaultKw = ["decor", "singing bowl", "handicraft", "home", "interior", "gift", "furnish", "wellness", "meditation", "brass", "artisan"];
  const relHits = [...new Set([...kws, ...defaultKw])].filter((k) => k.length > 2 && text.includes(k));
  const relevance: Classification["product_relevance"] = relHits.length >= 3 ? "High" : relHits.length >= 1 ? "Medium" : (kws.length ? "Low" : "None");
  if (relHits.length) signals.push(`Product relevance keywords: ${relHits.slice(0, 4).join(", ")}`);
  else signals.push("No product-relevance keywords found");

  let buyer_type: Classification["buyer_type"];
  let confidence: number;
  if (relevance === "None" || (relevance === "Low" && score < 3)) {
    buyer_type = score >= 2 ? "POTENTIAL_BUSINESS" : "UNCERTAIN";
    confidence = 0.4;
  } else if (score >= 4) { buyer_type = "B2B"; confidence = Math.min(0.8, 0.6 + (score - 4) * 0.05); }
  else if (score >= 2) { buyer_type = "POTENTIAL_BUSINESS"; confidence = 0.55; }
  else if (score <= -1.5) { buyer_type = "INDIVIDUAL"; confidence = Math.min(0.8, 0.6 + Math.abs(score) * 0.04); }
  else { buyer_type = "UNCERTAIN"; confidence = 0.35; }
  confidence = Math.round(confidence * 100) / 100;

  const category = strong.includes("import") || strong.includes("importer") ? "Importer" : strong.includes("wholesale") ? "Wholesaler" : strong.includes("distribut") ? "Distributor" : soft.some((w) => ["boutique", "gallery", "retail", "stores", "outlet", "gift shop"].includes(w)) ? "Retailer" : buyer_type === "INDIVIDUAL" ? "Individual" : "Unknown";
  const recommendation = buyer_type === "B2B" && confidence >= LOW_CONFIDENCE ? "Review and approve as a qualified lead" : buyer_type === "INDIVIDUAL" ? "Likely disqualify after review" : "Needs manual review before outreach";
  return {
    buyer_type, confidence, business_category: category, product_relevance: relevance,
    reasoning: `Rules-based fallback score ${score.toFixed(1)} (not AI-generated). ${signals.length} heuristic signal(s) matched.`,
    signals: signals.slice(0, 10), recommendation, source: "rules_fallback", model: null,
  };
}

export function buildPrompt(lead: ClassifiableLead, ctx: { exportProducts?: string } = {}) {
  const profile = {
    company_name: lead.companyName, website: lead.website, contact_designation: lead.jobTitle, contact_name: lead.contactName,
    email_domain: lead.email?.split("@")[1], business_category: lead.buyerCategory, product_interest: lead.productInterest,
    location: [lead.city, lead.state, lead.country].filter(Boolean).join(", "), source: lead.sourcePlatform, source_url: lead.sourceUrl,
    research_notes: lead.notes,
  };
  return `You are an export-sales analyst helping an Indian exporter${ctx.exportProducts ? ` of ${ctx.exportProducts}` : ""} qualify international prospects.
Classify this prospect strictly using ONLY the information provided. Do not invent facts. If information is thin, choose UNCERTAIN with low confidence.
buyer_type: B2B (importer, wholesaler, distributor, retailer or sourcing company that buys goods in commercial quantities), INDIVIDUAL (private consumer), POTENTIAL_BUSINESS (possibly a business but evidence is incomplete), UNCERTAIN (insufficient information).
Consider: company name, website, description/notes, contact designation, business category, product relevance, import/export indicators, wholesale/distribution activity, source.
Return JSON only, matching: {"buyer_type","confidence"(0-1),"business_category","product_relevance"("High"|"Medium"|"Low"|"None"),"reasoning","signals"(string[]),"recommendation"}.

Prospect:
${JSON.stringify(profile, null, 2)}`;
}

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    buyer_type: { type: "STRING", enum: ["B2B", "INDIVIDUAL", "POTENTIAL_BUSINESS", "UNCERTAIN"] },
    confidence: { type: "NUMBER" },
    business_category: { type: "STRING" },
    product_relevance: { type: "STRING", enum: ["High", "Medium", "Low", "None"] },
    reasoning: { type: "STRING" },
    signals: { type: "ARRAY", items: { type: "STRING" } },
    recommendation: { type: "STRING" },
  },
  required: ["buyer_type", "confidence", "business_category", "product_relevance", "reasoning", "signals", "recommendation"],
};

export const geminiModel = () => process.env.GEMINI_MODEL || "gemini-2.5-flash";
export const geminiConfigured = () => !!process.env.GEMINI_API_KEY;

class TransientError extends Error {}

/** Call Gemini with structured JSON output, strict validation and retry for transient failures. */
export async function classifyWithGemini(
  lead: ClassifiableLead,
  opts: { exportProducts?: string; fetchImpl?: typeof fetch; retries?: number; baseDelayMs?: number } = {},
): Promise<ClassificationResult> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not configured");
  const f = opts.fetchImpl ?? fetch;
  const model = geminiModel();
  const retries = opts.retries ?? 3;
  let lastErr: unknown;
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const res = await f(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: buildPrompt(lead, opts) }] }],
          generationConfig: { temperature: 0.1, responseMimeType: "application/json", responseSchema: RESPONSE_SCHEMA },
        }),
        signal: AbortSignal.timeout(30000),
      }).catch((e) => { throw new TransientError(`Network error: ${(e as Error).message}`); });
      if (res.status === 429 || res.status >= 500) throw new TransientError(`Gemini HTTP ${res.status}`);
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`Gemini HTTP ${res.status}: ${body.slice(0, 200)}`);
      }
      const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const text = j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
      if (!text) throw new TransientError("Gemini returned an empty response");
      const parsed = parseGeminiResponse(text);
      return { ...parsed, source: "gemini", model };
    } catch (e) {
      lastErr = e;
      if (!(e instanceof TransientError) || attempt === retries - 1) break;
      await new Promise((r) => setTimeout(r, (opts.baseDelayMs ?? 600) * 2 ** attempt));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Gemini classification failed");
}
