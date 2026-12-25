import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq, and } from "drizzle-orm";
import { db, schema } from "@/db";
import { loadDemoData, resetDemoData, DEMO_LEADS } from "@/lib/demo-data";
import { buildReport } from "@/lib/reports";

let userId = "";
let wsId = "";
const runId = Math.random().toString(36).slice(2, 8);

beforeAll(async () => {
  const u = await db
    .insert(schema.users)
    .values({ email: `demo-test-${runId}@example.com`, name: "Demo Tester", passwordHash: "x" })
    .returning();
  userId = u[0].id;
  const w = await db
    .insert(schema.workspaces)
    .values({ ownerId: userId, name: `Demo WS ${runId}` })
    .returning();
  wsId = w[0].id;
});

afterAll(async () => {
  if (userId) await db.delete(schema.users).where(eq(schema.users.id, userId));
});

describe("demo data", () => {
  it("loads exactly 18 clearly-labelled synthetic prospects", async () => {
    const res = await loadDemoData(wsId);
    expect(res.created).toBe(18);
    expect(DEMO_LEADS.length).toBe(18);

    const rows = await db.query.leads.findMany({ where: eq(schema.leads.workspaceId, wsId) });
    expect(rows).toHaveLength(18);
    expect(rows.every((r) => r.isDemo)).toBe(true);
    expect(rows.every((r) => r.origin === "demo")).toBe(true);
    expect(rows.every((r) => r.email?.includes(".example"))).toBe(true);
    expect(rows.every((r) => r.status === "pending_classification")).toBe(true);
    // Houston TX is the acceptance-path core; a few other states keep geography reports meaningful
    const states = new Set(rows.map((r) => r.state).filter(Boolean));
    expect(states.size).toBeGreaterThanOrEqual(4);
    const cities = new Set(rows.map((r) => r.city).filter(Boolean));
    expect(cities.size).toBeGreaterThanOrEqual(5);
    expect(cities.has("Houston")).toBe(true);
    expect(rows.filter((r) => r.city === "Houston").length).toBeGreaterThanOrEqual(5);
  });

  it("is idempotent", async () => {
    const res = await loadDemoData(wsId);
    expect(res.created).toBe(0);
    expect(res.alreadyLoaded).toBe(true);
  });

  it("resets only demo records, never real ones", async () => {
    await db.insert(schema.leads).values({
      workspaceId: wsId,
      companyName: "Real Lead",
      email: `real-${runId}@example.com`,
      origin: "manual",
    });
    const res = await resetDemoData(wsId);
    expect(res.deleted).toBe(18);
    const rows = await db.query.leads.findMany({ where: eq(schema.leads.workspaceId, wsId) });
    expect(rows).toHaveLength(1);
    expect(rows[0].companyName).toBe("Real Lead");
    expect(rows[0].isDemo).toBe(false);
  });
});

describe("report calculations (real queries)", () => {
  it("computes totals, breakdowns and honest rates for the workspace", async () => {
    // seed a few leads with known properties
    await db.insert(schema.leads).values([
      { workspaceId: wsId, companyName: "Rpt A", country: "United States", status: "qualified", origin: "manual", sourcePlatform: "google" },
      { workspaceId: wsId, companyName: "Rpt B", country: "India", status: "contacted", origin: "manual", sourcePlatform: "linkedin" },
      { workspaceId: wsId, companyName: "Rpt C", country: "United States", status: "replied", origin: "imported", sourcePlatform: "csv", email: `c-${runId}@example.com` },
    ]);
    // one drafted + one failed message (unique: one message per lead per campaign)
    const msgLeads = await db
      .insert(schema.leads)
      .values([
        { workspaceId: wsId, companyName: "Msg Owner 1", email: `m1-${runId}@example.com` },
        { workspaceId: wsId, companyName: "Msg Owner 2", email: `m2-${runId}@example.com` },
      ])
      .returning();
    const [camp] = await db
      .insert(schema.outreachCampaigns)
      .values({ workspaceId: wsId, name: `Rep Camp ${runId}` })
      .returning();
    await db.insert(schema.outreachMessages).values([
      { workspaceId: wsId, campaignId: camp.id, leadId: msgLeads[0].id, status: "draft", subject: "s", body: "b" },
      { workspaceId: wsId, campaignId: camp.id, leadId: msgLeads[1].id, status: "failed", subject: "s", body: "b" },
    ]);

    const r = await buildReport(wsId, {});
    expect(r.totals.leads).toBeGreaterThanOrEqual(4);
    expect(r.totals.withEmail).toBeGreaterThanOrEqual(2);
    expect(r.totals.qualified).toBeGreaterThanOrEqual(1);
    expect(r.totals.interested).toBeGreaterThanOrEqual(1);
    expect(r.byCountry.some((c) => c.country === "United States")).toBe(true);
    expect(r.bySource.some((s) => s.source === "google")).toBe(true);
    expect(r.outreach.drafted).toBe(1);
    expect(r.outreach.failed).toBe(1);
    expect(r.outreach.sent).toBe(0);
    expect(r.outreach.responseRate).toBe(0); // nothing sent → 0%, never NaN
    expect(r.definitions.drafted).toBeTruthy();
    expect(r.definitions.sent).toMatch(/provider/i);
  });

  it("filters by date and country", async () => {
    const future = await buildReport(wsId, { from: "2099-01-01" });
    expect(future.totals.leads).toBe(0);
    const us = await buildReport(wsId, { country: "United States" });
    expect(us.totals.leads).toBeGreaterThanOrEqual(2);
    expect(us.byCountry.every((c) => c.country === "United States")).toBe(true);
  });
});

describe("workspace isolation", () => {
  it("never returns another workspace's leads", async () => {
    const [other] = await db
      .insert(schema.workspaces)
      .values({ ownerId: userId, name: `Other WS ${runId}` })
      .returning();

    // lead exists in wsId only
    const [mine] = await db
      .insert(schema.leads)
      .values({ workspaceId: wsId, companyName: `Iso ${runId}`, email: `iso-${runId}@example.com` })
      .returning();

    const visibleInOther = await db.query.leads.findMany({
      where: and(eq(schema.leads.id, mine.id), eq(schema.leads.workspaceId, other.id)),
    });
    expect(visibleInOther).toHaveLength(0);

    const visibleInMine = await db.query.leads.findMany({
      where: and(eq(schema.leads.id, mine.id), eq(schema.leads.workspaceId, wsId)),
    });
    expect(visibleInMine).toHaveLength(1);

    // report totals must not mix
    const otherReport = await buildReport(other.id, {});
    expect(otherReport.totals.leads).toBe(0);

    await db.delete(schema.workspaces).where(eq(schema.workspaces.id, other.id));
  });

  it("scopes files through their product's workspace", async () => {
    const [product] = await db
      .insert(schema.products)
      .values({ workspaceId: wsId, name: `Iso Product ${runId}` })
      .returning();
    const [file] = await db
      .insert(schema.productFiles)
      .values({
        productId: product.id,
        filename: "iso.pdf",
        storedName: "iso-store.pdf",
        mimeType: "application/pdf",
        size: 10,
        kind: "pdf",
      })
      .returning();

    // File is reachable only through its product; a foreign workspace id finds nothing.
    const foreign = await db
      .select({ id: schema.productFiles.id })
      .from(schema.productFiles)
      .innerJoin(schema.products, eq(schema.products.id, schema.productFiles.productId))
      .where(
        and(
          eq(schema.productFiles.id, file.id),
          eq(schema.products.workspaceId, "00000000-0000-0000-0000-000000000000"),
        ),
      );
    expect(foreign).toHaveLength(0);

    const own = await db
      .select({ id: schema.productFiles.id })
      .from(schema.productFiles)
      .innerJoin(schema.products, eq(schema.products.id, schema.productFiles.productId))
      .where(and(eq(schema.productFiles.id, file.id), eq(schema.products.workspaceId, wsId)));
    expect(own).toHaveLength(1);

    await db.delete(schema.products).where(eq(schema.products.id, product.id));
  });
});
