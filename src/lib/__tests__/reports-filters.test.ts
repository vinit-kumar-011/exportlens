import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { buildReport } from "@/lib/reports";

/**
 * Stage I regression: report breakdowns must honor the active lead filters.
 * Verification/classification/outreach breakdowns previously counted the
 * whole workspace regardless of source/country/date filters, so filtered
 * reports disagreed with their own totals.
 */
let userId = "";
let wsId = "";
const runId = Math.random().toString(36).slice(2, 8);

beforeAll(async () => {
  const u = await db
    .insert(schema.users)
    .values({ email: `reports-test-${runId}@example.com`, name: "Reports Tester", passwordHash: "x" })
    .returning();
  userId = u[0].id;
  const w = await db
    .insert(schema.workspaces)
    .values({ ownerId: userId, name: `Reports WS ${runId}` })
    .returning();
  wsId = w[0].id;

  // Lead A: google / US — valid email, B2B, one sent message.
  const [a] = await db.insert(schema.leads).values({
    workspaceId: wsId, companyName: "Alpha US", email: `a-${runId}@alpha.example.com`,
    sourcePlatform: "google", country: "US",
  }).returning();
  // Lead B: manual / DE — invalid email, INDIVIDUAL, one draft message.
  const [b] = await db.insert(schema.leads).values({
    workspaceId: wsId, companyName: "Beta DE", email: `b-${runId}@beta.example.com`,
    sourcePlatform: "manual", country: "DE",
  }).returning();

  await db.insert(schema.emailVerifications).values([
    { workspaceId: wsId, leadId: a.id, email: a.email!, status: "valid", provider: "basic_dns_mx", level: "domain_level_only" },
    { workspaceId: wsId, leadId: b.id, email: b.email!, status: "invalid", provider: "basic_dns_mx", level: "domain_level_only" },
  ]);
  await db.insert(schema.aiClassifications).values([
    { workspaceId: wsId, leadId: a.id, buyerType: "B2B", confidence: "0.9000", provider: "rules_fallback" },
    { workspaceId: wsId, leadId: b.id, buyerType: "INDIVIDUAL", confidence: "0.8000", provider: "rules_fallback" },
  ]);
  await db.insert(schema.outreachMessages).values([
    { workspaceId: wsId, leadId: a.id, subject: "Hi A", body: "Body A", status: "sent" },
    { workspaceId: wsId, leadId: b.id, subject: "Hi B", body: "Body B", status: "draft" },
  ]);
  await db.insert(schema.products).values([
    { workspaceId: wsId, name: "Textile Product", category: "Textiles" },
    { workspaceId: wsId, name: "Electronic Product", category: "Electronics" },
  ]);
});

afterAll(async () => {
  if (userId) await db.delete(schema.users).where(eq(schema.users.id, userId));
});

describe("buildReport lead-filter consistency (Stage I)", () => {
  it("unfiltered report counts every lead in all breakdowns", async () => {
    const r = await buildReport(wsId, {});
    expect(r.totals.leads).toBe(2);
    expect(Object.fromEntries(r.verification.map((v) => [v.status, v.count]))).toEqual({ valid: 1, invalid: 1 });
    expect(Object.fromEntries(r.classification.map((c) => [c.buyerType, c.count]))).toEqual({ B2B: 1, INDIVIDUAL: 1 });
    expect(r.outreach.sent).toBe(1);
    expect(r.outreach.drafted).toBe(1);
  });

  it("source filter narrows verification, classification and outreach breakdowns", async () => {
    const r = await buildReport(wsId, { source: "manual" });
    expect(r.totals.leads).toBe(1);
    expect(Object.fromEntries(r.verification.map((v) => [v.status, v.count]))).toEqual({ invalid: 1 });
    expect(Object.fromEntries(r.classification.map((c) => [c.buyerType, c.count]))).toEqual({ INDIVIDUAL: 1 });
    expect(r.outreach.drafted).toBe(1);
    expect(r.outreach.sent).toBe(0);
    expect(r.outreach.failed).toBe(0);
  });

  it("country filter narrows breakdowns the same way", async () => {
    const r = await buildReport(wsId, { country: "US" });
    expect(r.totals.leads).toBe(1);
    expect(Object.fromEntries(r.verification.map((v) => [v.status, v.count]))).toEqual({ valid: 1 });
    expect(Object.fromEntries(r.classification.map((c) => [c.buyerType, c.count]))).toEqual({ B2B: 1 });
    expect(r.outreach.sent).toBe(1);
    expect(r.outreach.drafted).toBe(0);
  });

  it("productCategory filter narrows the catalogue breakdown only", async () => {
    const all = await buildReport(wsId, {});
    expect(all.byProductCategory).toHaveLength(2);
    const r = await buildReport(wsId, { productCategory: "Textiles" });
    expect(r.byProductCategory).toEqual([{ category: "Textiles", count: 1 }]);
    // Lead totals are unaffected by the catalogue filter.
    expect(r.totals.leads).toBe(2);
  });
});
