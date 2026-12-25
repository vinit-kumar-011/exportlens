import { describe, it, expect } from "vitest";
import { parseClassificationResponse, classifyWithRules, leadStatusForEffectiveType } from "@/lib/classification";

const valid = {
  buyer_type: "B2B",
  confidence: 0.92,
  business_category: "Home & Living",
  product_relevance: "High",
  reasoning: "Bulk importer of home decor",
  signals: ["importer"],
  recommendation: "Approve",
};

describe("structured response parsing (Gemini contract)", () => {
  it("accepts a clean JSON object", () => {
    const out = parseClassificationResponse(valid);
    expect(out).toBeTruthy();
    expect(out!.buyer_type).toBe("B2B");
    expect(out!.confidence).toBe(0.92);
    expect(out!.product_relevance).toBe("High");
  });

  it("accepts a JSON string wrapped in markdown fences/prose", () => {
    const out = parseClassificationResponse(
      '```json\n' + JSON.stringify(valid) + "\n```",
    );
    expect(out?.buyer_type).toBe("B2B");
    const prose = parseClassificationResponse('Result: {"buyer_type":"INDIVIDUAL","confidence":0.8,"reasoning":"x"} done');
    expect(prose?.buyer_type).toBe("INDIVIDUAL");
  });

  it("normalises buyer type spellings", () => {
    expect(parseClassificationResponse({ ...valid, buyer_type: "individual_consumer" })?.buyer_type).toBe("INDIVIDUAL");
    expect(parseClassificationResponse({ ...valid, buyer_type: "potential business" })?.buyer_type).toBe("POTENTIAL_BUSINESS");
  });

  it("rejects out-of-range or missing confidence", () => {
    expect(parseClassificationResponse({ ...valid, confidence: 1.4 })).toBeNull();
    expect(parseClassificationResponse({ ...valid, confidence: -0.2 })).toBeNull();
    expect(parseClassificationResponse({ ...valid, confidence: "high" })).toBeNull();
    expect(parseClassificationResponse({ buyer_type: "B2B" })).toBeNull();
  });

  it("rejects unknown buyer types", () => {
    expect(parseClassificationResponse({ ...valid, buyer_type: "ROBOT" })).toBeNull();
    expect(parseClassificationResponse("not json at all")).toBeNull();
    expect(parseClassificationResponse(null)).toBeNull();
  });

  it("defaults optional fields sensibly", () => {
    const out = parseClassificationResponse({ buyer_type: "UNCERTAIN", confidence: 0.5 });
    expect(out!.business_category).toBe("Unknown");
    expect(out!.signals).toEqual([]);
    expect(out!.product_relevance).toBe("Medium");
    expect(out!.recommendation).toBeTruthy();
  });
});

describe("rules-based fallback (clearly labelled, conservative)", () => {
  it("scores importers/distributors as B2B with bounded confidence", () => {
    const out = classifyWithRules({
      companyName: "Acme Imports Pvt Ltd",
      website: "acmeimports.com",
      jobTitle: "Head of Sourcing",
      buyerCategory: "Importer",
    });
    expect(out.buyer_type).toBe("B2B");
    expect(out.confidence).toBeLessThanOrEqual(0.85);
    expect(out.confidence).toBeGreaterThanOrEqual(0.7);
    expect(out.reasoning).toMatch(/Rules-based/);
    expect(out.recommendation).toMatch(/review/i); // never auto-approve
  });

  it("flags low-confidence results for manual review", () => {
    const out = classifyWithRules({ companyName: "Zzz", website: "", notes: "nothing" });
    expect(["UNCERTAIN", "POTENTIAL_BUSINESS"]).toContain(out.buyer_type);
    expect(out.confidence).toBeLessThan(0.7);
    expect(out.recommendation).toMatch(/manual review/i);
  });

  it("detects individual consumers", () => {
    const out = classifyWithRules({
      companyName: "Personal Gift Buyer",
      notes: "individual consumer, personal use, gift for family",
    });
    expect(out.buyer_type).toBe("INDIVIDUAL");
    expect(out.confidence).toBeGreaterThan(0.5);
  });
});

describe("review status transitions (regression)", () => {
  it("potential/uncertain leads go to needs_review — never auto-disqualified", () => {
    expect(leadStatusForEffectiveType("POTENTIAL_BUSINESS")).toBe("needs_review");
    expect(leadStatusForEffectiveType("UNCERTAIN")).toBe("needs_review");
  });

  it("only B2B qualifies and only INDIVIDUAL disqualifies", () => {
    expect(leadStatusForEffectiveType("B2B")).toBe("qualified");
    expect(leadStatusForEffectiveType("INDIVIDUAL")).toBe("disqualified");
  });
});
