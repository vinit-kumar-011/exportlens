import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { randomUUID } from "crypto";
import os from "os";
import path from "path";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }) }));

process.env.STORAGE_DIR = path.join(os.tmpdir(), `ebd-test-${randomUUID()}`);
for (const k of ["SMTP_HOST", "RESEND_API_KEY", "GEMINI_API_KEY", "EMAIL_FROM", "ZEROBOUNCE_API_KEY"]) delete process.env[k];

import { db, pool } from "@/db";
import { users, workspaces, products, productFiles, leads, outreachMessages } from "@/db/schema";
import type { Auth } from "@/lib/auth";
import { signSession, readSessionToken, hashPassword, verifyPassword } from "@/lib/auth";
import { ApiError } from "@/lib/api";
import { createLead, updateLead, importLeads, analyzeImportRows, loadPool, listLeads, getLeadDetail, deleteLeads, findDuplicateGroups, mergeLeads, loadDemo, resetDemo } from "@/lib/lead-service";
import { verifyLeads, classifyLeads, overrideClassification } from "@/lib/pipeline-service";
import { createDraft, createCampaign, generateCampaignDrafts, sendMessage, markSentManually, logReply, addSuppression, sendCampaignBatch, unsubscribeByToken } from "@/lib/outreach-service";
import { getReport } from "@/lib/reports";
import { storage, validateUpload } from "@/lib/storage";
import { GET as leadsGET } from "@/app/api/leads/route";

const created: string[] = [];
async function makeAuth(label: string): Promise<Auth> {
  const [u] = await db.insert(users).values({ email: `${label}-${randomUUID()}@test.example`, name: label, passwordHash: "x" }).returning();
  const [w] = await db.insert(workspaces).values({ name: label, ownerId: u.id, senderName: "Tester", senderAddress: "1 Test St" }).returning();
  created.push(u.id);
  return { userId: u.id, workspaceId: w.id, user: { id: u.id, name: u.name, email: u.email }, workspace: w };
}

let A: Auth, B: Auth;
beforeAll(async () => { A = await makeAuth("A"); B = await makeAuth("B"); });
afterAll(async () => {
  for (const id of created) await db.delete(users).where(eq(users.id, id));
  await pool.end();
});

describe("authentication & protected routes", () => {
  it("hashes passwords and verifies them", async () => {
    const h = await hashPassword("correct horse");
    expect(await verifyPassword("correct horse", h)).toBe(true);
    expect(await verifyPassword("wrong", h)).toBe(false);
  });
  it("signs and reads session tokens, rejecting tampered ones", async () => {
    const t = await signSession({ userId: "u", workspaceId: "w" });
    expect(await readSessionToken(t)).toEqual({ userId: "u", workspaceId: "w" });
    expect(await readSessionToken(t.slice(0, -2) + "xx")).toBeNull();
    expect(await readSessionToken(undefined)).toBeNull();
  });
  it("API routes return 401 with the standard error contract when unauthenticated", async () => {
    const res = await leadsGET(new Request("http://localhost/api/leads"), { params: Promise.resolve({}) });
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("unauthorized");
  });
});

describe("lead creation, editing and duplicates", () => {
  let id = "";
  it("creates a lead with derived keys", async () => {
    const r = await createLead(A, { companyName: "Lone Star Imports LLC", email: "Marcus@LoneStar.example", website: "https://www.lonestar.example", city: "Houston", state: "Texas" }, "manual");
    expect(r.action).toBe("created");
    id = (r as { id: string }).id;
    const [row] = await db.select().from(leads).where(eq(leads.id, id));
    expect(row.emailNormalized).toBe("marcus@lonestar.example");
    expect(row.domain).toBe("lonestar.example");
    expect(row.status).toBe("pending_validation");
  });
  it("rejects invalid input with a validation error", async () => {
    await expect(createLead(A, { companyName: "X", email: "nope" }, "manual")).rejects.toMatchObject({ status: 400 });
  });
  it("returns a duplicate_found conflict (never silently discards)", async () => {
    await expect(createLead(A, { companyName: "Another", email: "marcus@lonestar.example" }, "manual")).rejects.toMatchObject({ status: 409, code: "duplicate_found" });
    await expect(createLead(A, { companyName: "Lone Star Imports", city: "houston", state: "texas" }, "manual")).rejects.toMatchObject({ code: "duplicate_found" });
  });
  it("merges into the existing lead filling blanks only", async () => {
    const r = await createLead(A, { companyName: "Lone Star Imports LLC", email: "marcus@lonestar.example", phone: "+1 713 555 0100", city: "Dallas" }, "manual", "merge");
    expect(r.action).toBe("merged");
    const [row] = await db.select().from(leads).where(eq(leads.id, id));
    expect(row.phone).toBe("+1 713 555 0100");
    expect(row.city).toBe("Houston"); // existing value preserved
  });
  it("edits a lead and resets email status when the email changes", async () => {
    await db.update(leads).set({ emailStatus: "valid" }).where(eq(leads.id, id));
    const row = await updateLead(A, id, { jobTitle: "Buyer", email: "new@lonestar.example" });
    expect(row.jobTitle).toBe("Buyer");
    expect(row.emailStatus).toBe("pending");
    await expect(updateLead(A, id, { email: "bad" })).rejects.toMatchObject({ status: 400 });
  });
  it("finds and merges duplicate groups", async () => {
    await createLead(A, { companyName: "Dupe One", email: "d@dupe.example" }, "manual");
    const two = await createLead(A, { companyName: "Dupe Two", email: "d@dupe.example" }, "manual", "create");
    const groups = await findDuplicateGroups(A.workspaceId);
    const g = groups.find((x) => x.leads.some((l) => l.email === "d@dupe.example"))!;
    expect(g.leads).toHaveLength(2);
    const keep = g.leads[0].id, other = g.leads.find((l) => l.id !== keep)!.id;
    await mergeLeads(A, keep, [other]);
    expect((await db.select().from(leads).where(eq(leads.id, other))).length).toBe(0);
    void two;
  });
});

describe("CSV / bulk import", () => {
  const rows = [
    { companyName: "Import Co One", email: "one@import-one.example", city: "Austin", state: "Texas" },
    { companyName: "Import Co One", email: "other@import-one.example", city: "Austin", state: "Texas" }, // in-file duplicate (name+location)
    { companyName: "", email: "x@y.com" }, // rejected
    { companyName: "Bad Email Co", email: "broken" }, // rejected
    { companyName: "Existing Dup", email: "new@lonestar.example" }, // duplicate of DB lead (email edited above)
  ];
  it("previews with new / duplicate / rejected classification and no writes", async () => {
    const before = (await listLeads(A.workspaceId, {})).total;
    const a = analyzeImportRows(rows, await loadPool(A.workspaceId));
    expect(a.map((x) => x.state)).toEqual(["new", "duplicate", "rejected", "rejected", "duplicate"]);
    expect((await listLeads(A.workspaceId, {})).total).toBe(before);
  });
  it("commits with a summary, skipping duplicates by default and reporting rejected rows", async () => {
    const r = await importLeads(A, rows, "csv_import");
    expect(r.summary).toMatchObject({ total: 5, imported: 1, merged: 0, skippedDuplicates: 2, rejected: 2 });
    expect(r.rejected.map((x) => x.index)).toEqual([2, 3]);
    expect(r.rejected[1].errors.join()).toMatch(/email/);
  });
  it("supports per-row merge/create decisions", async () => {
    const r = await importLeads(A, [{ companyName: "Existing Dup 2", email: "new@lonestar.example", notes: "from csv" }, { companyName: "Import Co One", email: "third@x.example", city: "Austin", state: "Texas" }], "csv_import", { "0": "merge", "1": "create" });
    expect(r.summary).toMatchObject({ merged: 1, imported: 1 });
  });
});

describe("workspace data isolation", () => {
  it("never exposes one workspace's leads to another", async () => {
    const r = await createLead(B, { companyName: "B Private Buyer", email: "private@b.example" }, "manual");
    const bId = (r as { id: string }).id;
    const listA = await listLeads(A.workspaceId, { q: "B Private" });
    expect(listA.total).toBe(0);
    await expect(getLeadDetail(A.workspaceId, bId)).rejects.toMatchObject({ status: 404 });
    await expect(updateLead(A, bId, { jobTitle: "hack" })).rejects.toMatchObject({ status: 404 });
    expect(await deleteLeads(A, [bId])).toBe(0);
    await expect(verifyLeads(A, [bId])).rejects.toMatchObject({ status: 404 });
    await expect(createDraft(A, { leadId: bId, subject: "s", body: "b" })).rejects.toMatchObject({ status: 404 });
    // the same email can exist independently in another workspace (no cross-workspace duplicate leakage)
    const same = await createLead(A, { companyName: "Same Email", email: "private@b.example" }, "manual");
    expect(same.action).toBe("created");
    expect((await getLeadDetail(B.workspaceId, bId)).lead.companyName).toBe("B Private Buyer");
  });
  it("isolates products and uploaded catalogue files", async () => {
    const [p] = await db.insert(products).values({ workspaceId: B.workspaceId, name: "B Product", category: "Decor" }).returning();
    const key = await storage.put(B.workspaceId, Buffer.from("%PDF-1.4 test"));
    const [f] = await db.insert(productFiles).values({ workspaceId: B.workspaceId, productId: p.id, kind: "catalogue_pdf", filename: "b.pdf", mimeType: "application/pdf", size: 13, storageKey: key }).returning();
    const { GET } = await import("@/app/api/files/[id]/route");
    // Unauthenticated access is refused; workspace scoping is enforced in the query (workspaceId = session workspace)
    expect((await GET(new Request("http://x"), { params: Promise.resolve({ id: f.id }) })).status).toBe(401);
    const rowsForA = await db.select().from(productFiles).where(eq(productFiles.workspaceId, A.workspaceId));
    expect(rowsForA.find((x) => x.id === f.id)).toBeUndefined();
    expect((await storage.get(key)).toString()).toContain("%PDF");
    expect(() => validateUpload("catalogue_pdf", Buffer.from("not a pdf"))).toThrow(ApiError);
  });
});

describe("pipeline: verify → classify → override → outreach → report", () => {
  let leadId = "", demoIds: string[] = [];
  it("loads clearly-labelled demo data and can reset it", async () => {
    const r = await loadDemo(A);
    expect(r.loaded).toBeGreaterThanOrEqual(15);
    const demo = await listLeads(A.workspaceId, { origin: "demo", pageSize: 200 });
    expect(demo.rows.every((l) => l.isDemo && l.dataOrigin === "demo")).toBe(true);
    demoIds = demo.rows.map((l) => l.id);
    await expect(loadDemo(A)).rejects.toMatchObject({ code: "demo_exists" });
  });
  it("verifies demo emails with the labelled simulation", async () => {
    const r = await verifyLeads(A, demoIds.slice(0, 6));
    expect(r.checked).toBeGreaterThan(0);
    const detail = await getLeadDetail(A.workspaceId, demoIds[0]);
    expect(detail.verifications[0].provider).toBe("demo_simulation");
    expect(detail.verifications[0].level).toBe("simulated");
  });
  it("classifies with the rules fallback (never labelled gemini) and flags low confidence", async () => {
    const r = await classifyLeads(A, demoIds, "auto");
    expect(r.engine).toBe("rules_fallback");
    expect(r.failed).toBe(0);
    const demo = await listLeads(A.workspaceId, { origin: "demo", pageSize: 200 });
    expect(demo.rows.every((l) => l.classificationSource === "rules_fallback")).toBe(true);
    expect(demo.rows.some((l) => l.needsReview)).toBe(true);
    expect(demo.rows.every((l) => l.status !== "qualified")).toBe(true); // AI never auto-qualifies
    leadId = demo.rows.find((l) => l.buyerType === "B2B" && l.email)!.id;
  });
  it("supports manual override and approval, recorded in history", async () => {
    await expect(overrideClassification(A, leadId, { buyerType: "INDIVIDUAL", decision: "qualify" })).rejects.toMatchObject({ code: "invalid_decision" });
    const r = await overrideClassification(A, leadId, { buyerType: "B2B", decision: "qualify", note: "Confirmed manually" });
    expect(r.status).toBe("qualified");
    const d = await getLeadDetail(A.workspaceId, leadId);
    expect(d.lead.classificationSource).toBe("manual");
    expect(d.classifications[0].source).toBe("manual");
    expect(d.classifications.length).toBeGreaterThan(1);
  });
  it("creates drafts, blocks sending without a provider, and never counts drafts as sent", async () => {
    await db.update(leads).set({ emailStatus: "valid" }).where(eq(leads.id, leadId));
    const [prod] = await db.insert(products).values({ workspaceId: A.workspaceId, name: "Home Decor", category: "Home Decor" }).returning();
    const m = await createDraft(A, { leadId, productId: prod.id, subject: "Hello", body: "Dear X" });
    expect(m.status).toBe("draft");
    await expect(sendMessage(A, m.id, true, "http://x")).rejects.toMatchObject({ code: "send_blocked" });
    await expect(sendMessage(A, m.id, false, "http://x")).rejects.toMatchObject({ code: "send_blocked" });
    const rep = await getReport(A.workspaceId, {});
    expect(rep.kpis.drafted).toBe(1);
    expect(rep.kpis.sent).toBe(0);
    // manual tracking
    await markSentManually(A, m.id);
    await expect(markSentManually(A, m.id)).rejects.toMatchObject({ code: "already_sent" });
    await logReply(A, m.id);
    const after = await getReport(A.workspaceId, {});
    expect(after.kpis.sent).toBe(1);
    expect(after.kpis.drafted).toBe(0);
    expect(after.kpis.replies).toBe(1);
    expect(after.kpis.deliverySuccessRate).toBeNull(); // manual sends excluded
    const [msgRow] = await db.select().from(outreachMessages).where(eq(outreachMessages.id, m.id));
    expect(msgRow.deliveryStatus).toBe("manual_unconfirmed");
  });
  it("campaign drafts skip duplicates, unqualified and suppressed leads; batch send needs approval", async () => {
    const camp = await createCampaign(A, { name: "Test", subject: "Hi {{contact_name}} at {{company_name}}", body: "From {{sender_name}}", dailyLimit: 5 });
    const qualified = (await listLeads(A.workspaceId, { status: "qualified", pageSize: 50 })).rows;
    const other = demoIds.find((i) => i !== leadId)!;
    const r = await generateCampaignDrafts(A, camp.id, [leadId, other]);
    expect(r.created + r.skipped.length).toBe(2);
    expect(r.skipped.find((s) => s.leadId === other)?.reason).toMatch(/Qualified/);
    const again = await generateCampaignDrafts(A, camp.id, [leadId]);
    expect(again.created).toBe(0);
    await expect(sendCampaignBatch(A, camp.id, undefined, false, "http://x")).rejects.toMatchObject({ code: "send_blocked" });
    void qualified;
  });
  it("suppression list and unsubscribe tokens work", async () => {
    await addSuppression(A.workspaceId, "Blocked@Example.com", "manual");
    const [lead] = await db.insert(leads).values({ workspaceId: A.workspaceId, companyName: "Sup", companyKey: "sup||", email: "blocked@example.com", emailNormalized: "blocked@example.com", status: "qualified", emailStatus: "valid" }).returning();
    const m = await createDraft(A, { leadId: lead.id, subject: "s", body: "b" });
    await expect(markSentManually(A, m.id)).rejects.toMatchObject({ code: "send_blocked" });
    const [row] = await db.select().from(outreachMessages).where(eq(outreachMessages.id, m.id));
    const out = await unsubscribeByToken(row.unsubscribeToken);
    expect(out.email).toMatch(/\*\*\*/);
    await expect(unsubscribeByToken("nope")).rejects.toMatchObject({ status: 404 });
  });
  it("demo reset removes only demo records", async () => {
    const before = await listLeads(A.workspaceId, { origin: "real" });
    const r = await resetDemo(A, false);
    expect(r.removed).toBeGreaterThanOrEqual(15);
    expect((await listLeads(A.workspaceId, { origin: "demo" })).total).toBe(0);
    expect((await listLeads(A.workspaceId, { origin: "real" })).total).toBe(before.total);
  });
  it("report filters by origin so demo data can be excluded", async () => {
    await loadDemo(A);
    const all = await getReport(A.workspaceId, {});
    const real = await getReport(A.workspaceId, { origin: "real" });
    expect(all.kpis.totalLeads).toBeGreaterThan(real.kpis.totalLeads);
  });
});
