import { classifyWithRules, parseClassificationResponse, type ClassificationResult, type ProspectInput } from "@/lib/classification";

const SYSTEM = `You are a B2B buyer-intelligence classifier for an Indian export platform.
Classify the prospect into exactly one buyer_type:
- B2B: an operating business that buys/resells/distributes products (importer, wholesaler, distributor, retailer, sourcing company).
- POTENTIAL_BUSINESS: plausibly commercial but evidence is thin.
- INDIVIDUAL: a private consumer with no commercial purchasing intent.
- UNCERTAIN: insufficient or contradictory information.
Respond with ONLY a JSON object with keys: buyer_type, confidence (0..1), business_category,
product_relevance (High|Medium|Low), reasoning, signals (array of strings), recommendation.
Never invent facts. Lower confidence when information is thin.`;

export function geminiConfigured(): boolean {
  const k = process.env.GEMINI_API_KEY;
  return !!k && !k.startsWith("your-") && k.length > 10;
}

async function callGemini(prompt: string, signal?: AbortSignal): Promise<string> {
  const key = process.env.GEMINI_API_KEY!;
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.1, responseMimeType: "application/json" },
    }),
    signal,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Gemini HTTP ${res.status}: ${body.slice(0, 300)}`);
  }
  const json = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
  if (!text) throw new Error("Gemini returned an empty response");
  return text;
}

function buildPrompt(input: ProspectInput): string {
  return [
    `Company: ${input.companyName || "unknown"}`,
    `Website: ${input.website || "unknown"}`,
    `Contact: ${input.contactName || "unknown"} (${input.jobTitle || "no title"})`,
    `Buyer category: ${input.buyerCategory || "unknown"}`,
    `Product interest: ${input.productInterest || "unknown"}`,
    `Source: ${input.sourcePlatform || "unknown"}`,
    `Notes: ${input.notes || "none"}`,
  ].join("\n");
}

export type ClassificationOutcome = {
  result: ClassificationResult;
  provider: "gemini" | "rules_fallback";
  model: string | null;
  fallbackReason?: string;
};

/**
 * Classify with Gemini when configured, with retries for transient failures;
 * otherwise use the clearly-labelled rules-based fallback.
 */
export async function classifyProspect(input: ProspectInput): Promise<ClassificationOutcome> {
  if (!geminiConfigured()) {
    return {
      result: classifyWithRules(input),
      provider: "rules_fallback",
      model: null,
      fallbackReason: "GEMINI_API_KEY not configured",
    };
  }
  const prompt = buildPrompt(input);
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const text = await callGemini(prompt, AbortSignal.timeout(30_000));
      const parsed = parseClassificationResponse(text);
      if (parsed) {
        return { result: parsed, provider: "gemini", model: process.env.GEMINI_MODEL || "gemini-2.5-flash" };
      }
      lastErr = new Error("Gemini response failed schema validation");
    } catch (e) {
      lastErr = e as Error;
      const msg = (e as Error).message || "";
      const transient = /429|500|502|503|504|timeout|fetch failed|ECONNRESET/i.test(msg);
      if (!transient) break; // auth/bad-request: no point retrying
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
  // Gemini attempted but failed → fall back, carrying the reason (never claim it was AI).
  return {
    result: classifyWithRules(input),
    provider: "rules_fallback",
    model: null,
    fallbackReason: `Gemini unavailable: ${(lastErr?.message || "unknown error").slice(0, 200)}`,
  };
}
