import { afterEach, describe, expect, it, vi } from "vitest";
import { classifyWithGemini, needsReviewFor, parseGeminiResponse, rulesBasedClassify } from "@/lib/classification";
import { buildFinalEmail, renderTemplate, leadVars } from "@/lib/templates";
import { evaluateSend, type SendCheckInput } from "@/lib/safeguards";
import { computeReport, rate } from "@/lib/reports";

const good = {
  buyer_type: "B2B", confidence: 0.93, business_category: "Importer", product_relevance: "High",
  reasoning: "Wholesale import activity.", signals: ["Wholesale business model"], recommendation: "Prioritize for manual review",
};

describe("Gemini response parsing", () => {
  it("parses valid JSON and fenced JSON", () => {
    expect(parseGeminiResponse(JSON.stringify(good)).buyer_type).toBe("B2B");
    expect(parseGeminiResponse("```json\n" + JSON.stringify(good) + "\n```").confidence).toBe(0.93);
  });
  it("rejects non-JSON, bad enums and out-of-range confidence", () => {
    expect(() => parseGeminiResponse("hello")).toThrow(/not valid JSON/);
    expect(() => parseGeminiResponse(JSON.stringify({ ...good, buyer_type: "MAYBE" }))).toThrow(/schema/);
    expect(() => parseGeminiResponse(JSON.stringify({ ...good, confidence: 1.4 }))).toThrow(/schema/);
    expect(() => parseGeminiResponse(JSON.stringify({ ...good, signals: undefined }))).toThrow(/schema/);
  });
  it("flags low confidence / uncertain for manual review", () => {
    expect(needsReviewFor({ buyer_type: "B2B", confidence: 0.5 })).toBe(true);
    expect(needsReviewFor({ buyer_type: "UNCERTAIN", confidence: 0.9 })).toBe(true);
    expect(needsReviewFor({ buyer_type: "B2B", confidence: 0.9 })).toBe(false);
  });
});

describe("Gemini client", () => {
  afterEach(() => { delete process.env.GEMINI_API_KEY; });
  const resp = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const ok = () => resp(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(good) }] } }] });
  it("throws without an API key", async () => {
    await expect(classifyWithGemini({ companyName: "A" })).rejects.toThrow(/GEMINI_API_KEY/);
  });
  it("retries transient failures then succeeds, labelling the source as gemini", async () => {
    process.env.GEMINI_API_KEY = "test";
    const f = vi.fn().mockResolvedValueOnce(resp(503, {})).mockResolvedValueOnce(resp(429, {})).mockResolvedValueOnce(ok());
    const r = await classifyWithGemini({ companyName: "A" }, { fetchImpl: f as unknown as typeof fetch, baseDelayMs: 1 });
    expect(f).toHaveBeenCalledTimes(3);
    expect(r.source).toBe("gemini");
  });
  it("does not retry non-transient errors or schema violations", async () => {
    process.env.GEMINI_API_KEY = "test";
    const f400 = vi.fn().mockResolvedValue(resp(400, { error: "bad" }));
    await expect(classifyWithGemini({ companyName: "A" }, { fetchImpl: f400 as unknown as typeof fetch, baseDelayMs: 1 })).rejects.toThrow(/400/);
    expect(f400).toHaveBeenCalledTimes(1);
    const fBad = vi.fn().mockResolvedValue(resp(200, { candidates: [{ content: { parts: [{ text: '{"buyer_type":"B2B"}' }] } }] }));
    await expect(classifyWithGemini({ companyName: "A" }, { fetchImpl: fBad as unknown as typeof fetch })).rejects.toThrow(/schema/);
  });
  it("gives up after exhausting retries", async () => {
    process.env.GEMINI_API_KEY = "test";
    const f = vi.fn().mockResolvedValue(resp(500, {}));
    await expect(classifyWithGemini({ companyName: "A" }, { fetchImpl: f as unknown as typeof fetch, baseDelayMs: 1, retries: 2 })).rejects.toThrow(/500/);
    expect(f).toHaveBeenCalledTimes(2);
  });
});

describe("rules-based fallback classifier", () => {
  it("is always labelled as the rules fallback and never as gemini", () => {
    const r = rulesBasedClassify({ companyName: "Bayou Wholesale Gifts LLC", jobTitle: "Purchasing Manager", website: "https://bayou.example", notes: "Wholesale distributor of home decor", productInterest: "Home Decor" });
    expect(r.source).toBe("rules_fallback");
    expect(r.model).toBeNull();
    expect(r.reasoning).toMatch(/not AI-generated/);
    expect(r.confidence).toBeLessThanOrEqual(0.8);
  });
  it("classifies a clear importer as B2B", () => {
    expect(rulesBasedClassify({ companyName: "Lone Star Home Decor Imports", jobTitle: "Head Buyer", website: "https://lonestar.example", email: "m@lonestar.example", notes: "Wholesale importer of handcrafted home decor", productInterest: "Home Decor" }).buyer_type).toBe("B2B");
  });
  it("classifies a personal-use consumer as INDIVIDUAL", () => {
    expect(rulesBasedClassify({ companyName: "Tom Henderson", email: "tom@gmail.com", jobTitle: "Student", notes: "singing bowl for personal use at home", productInterest: "Singing Bowls" }).buyer_type).toBe("INDIVIDUAL");
  });
  it("does not call unrelated or empty prospects a genuine buyer", () => {
    const a = rulesBasedClassify({ companyName: "Northside Accounting Group", website: "https://n.example", notes: "Accounting and tax services firm." });
    expect(a.buyer_type).not.toBe("B2B");
    expect(needsReviewFor(a)).toBe(true);
    expect(rulesBasedClassify({ companyName: "Riverwalk Collectibles" }).buyer_type).toBe("UNCERTAIN");
  });
});

describe("email template rendering", () => {
  it("replaces all personalisation variables", () => {
    const v = leadVars({ companyName: "Acme", contactName: "Jo" }, { name: "Brass Bowls", description: "Hand-hammered" }, "Priya");
    const r = renderTemplate("Dear {{contact_name}}, {{company_name}} / {{ product_name }} / {{product_description}} / {{sender_name}}", v);
    expect(r.text).toBe("Dear Jo, Acme / Brass Bowls / Hand-hammered / Priya");
    expect(r.unresolved).toEqual([]);
  });
  it("leaves unresolved variables visible and reports them", () => {
    const r = renderTemplate("Hi {{contact_name}} {{product_name}}", { contact_name: "Jo" });
    expect(r.text).toBe("Hi Jo {{product_name}}");
    expect(r.unresolved).toEqual(["product_name"]);
  });
  it("falls back to a neutral greeting without a contact name", () => {
    expect(leadVars({ companyName: "A" }, null).contact_name).toBe("Sir/Madam");
  });
  it("final email always carries sender identification and an unsubscribe link", () => {
    const t = buildFinalEmail("Body", { name: "Priya", company: "Jaipur Exports", address: "1 MI Road, Jaipur" }, "https://app/unsubscribe/abc");
    expect(t).toContain("Priya, Jaipur Exports");
    expect(t).toContain("1 MI Road, Jaipur");
    expect(t).toContain("https://app/unsubscribe/abc");
  });
});

describe("campaign send safeguards", () => {
  const base: SendCheckInput = {
    approved: true, providerConfigured: true, senderAddressSet: true,
    message: { toEmail: "a@b.com", subject: "S", body: "B", status: "draft", campaignId: "c" },
    lead: { status: "qualified", emailStatus: "valid", email: "a@b.com" },
    campaign: { status: "active", dailyLimit: 5 }, suppressed: false, sentTodayInCampaign: 0, recentSendsToAddress: 0,
  };
  const blockers = (o: Partial<SendCheckInput>) => evaluateSend({ ...base, ...o }).blockers.join("|");
  it("allows a fully compliant message", () => expect(evaluateSend(base).ok).toBe(true));
  it("requires explicit approval", () => expect(blockers({ approved: false })).toMatch(/approval/));
  it("blocks when no provider is configured", () => expect(blockers({ providerConfigured: false })).toMatch(/provider/));
  it("blocks without sender identification", () => expect(blockers({ senderAddressSet: false })).toMatch(/postal address/));
  it("blocks suppressed recipients", () => expect(blockers({ suppressed: true })).toMatch(/suppression/));
  it("blocks invalid, disposable and unverified emails", () => {
    expect(blockers({ lead: { ...base.lead, emailStatus: "invalid" } })).toMatch(/invalid/);
    expect(blockers({ lead: { ...base.lead, emailStatus: "disposable" } })).toMatch(/disposable/);
    expect(blockers({ lead: { ...base.lead, emailStatus: "pending" } })).toMatch(/not been verified/);
  });
  it("blocks unapproved (non-qualified) leads", () => expect(blockers({ lead: { ...base.lead, status: "needs_review" } })).toMatch(/Qualified/));
  it("blocks paused campaigns and daily-limit overruns", () => {
    expect(blockers({ campaign: { status: "paused", dailyLimit: 5 } })).toMatch(/paused/);
    expect(blockers({ sentTodayInCampaign: 5 })).toMatch(/Daily sending limit/);
  });
  it("blocks duplicate sends and already-sent messages", () => {
    expect(blockers({ recentSendsToAddress: 1 })).toMatch(/already sent/);
    expect(blockers({ message: { ...base.message, status: "sent" } })).toMatch(/already sent/i);
  });
  it("blocks unresolved template variables", () => expect(blockers({ message: { ...base.message, body: "Hi {{contact_name}}" } })).toMatch(/Unresolved/));
});

describe("report calculations", () => {
  const d = (s: string) => new Date(s);
  const lead = (o: Partial<Parameters<typeof computeReport>[0][number]>) => ({
    id: Math.random().toString(), companyName: "Co", sourcePlatform: "manual", country: "US", state: "TX", city: "Houston", productInterest: "Home Decor",
    status: "newly_discovered", emailStatus: "pending", buyerType: null, createdAt: d("2025-01-10T10:00:00Z"), isDemo: false, ...o,
  });
  const leads = [
    lead({ companyName: "A Inc", emailStatus: "valid", buyerType: "B2B", status: "qualified" }),
    lead({ companyName: "A, Inc.", emailStatus: "invalid", buyerType: "INDIVIDUAL" }),
    lead({ companyName: "B", emailStatus: "valid", buyerType: "B2B", status: "interested", sourcePlatform: "linkedin" }),
    lead({ companyName: "C" }),
  ];
  const msg = (o: object) => ({ status: "sent", deliveryStatus: "accepted", provider: "smtp", repliedAt: null, leadId: "x", ...o });
  const ms = [msg({}), msg({ repliedAt: new Date() }), msg({ deliveryStatus: "bounced" }), msg({ provider: "manual", deliveryStatus: "manual_unconfirmed" }), { ...msg({}), status: "draft", provider: null }, { ...msg({}), status: "failed", deliveryStatus: "failed" }];
  const r = computeReport(leads, ms, { now: d("2025-01-12T00:00:00Z"), days: 5 });
  it("counts leads, unique companies and classification", () => {
    expect(r.kpis.totalLeads).toBe(4);
    expect(r.kpis.uniqueCompanies).toBe(3);
    expect(r.kpis.b2b).toBe(2);
    expect(r.kpis.unclassified).toBe(1);
    expect(r.kpis.qualified).toBe(2);
    expect(r.kpis.interested).toBe(1);
  });
  it("verification rate excludes pending", () => {
    expect(r.kpis.pendingEmails).toBe(1);
    expect(r.kpis.emailVerificationRate).toBe(66.7);
  });
  it("drafted is never counted as sent", () => {
    expect(r.kpis.drafted).toBe(1);
    expect(r.kpis.sent).toBe(4);
    expect(r.kpis.failed).toBe(1);
  });
  it("delivery rate uses provider sends only; response rate uses all sent", () => {
    expect(r.kpis.deliverySuccessRate).toBe(50); // 2 ok / (3 provider-sent + 1 failed)
    expect(r.kpis.responseRate).toBe(25); // 1 reply / 4 sent
  });
  it("trend buckets leads by day and groups by source", () => {
    expect(r.trend).toHaveLength(5);
    expect(r.trend.find((t) => t.date === "2025-01-10")?.leads).toBe(4);
    expect(r.bySource[0]).toEqual({ name: "manual", value: 3 });
  });
  it("rate() returns null for an empty denominator", () => {
    expect(rate(1, 0)).toBeNull();
    expect(computeReport([], []).kpis.responseRate).toBeNull();
  });
});
