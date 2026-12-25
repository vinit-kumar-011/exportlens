import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import {
  evaluateSendEligibility, claimMessageForSend, executeProviderSend,
} from "@/lib/send-service";
import { storeFile, deleteFile } from "@/lib/storage";

/**
 * Centralized send-safeguard regressions: eligibility blockers (suppression,
 * verification, qualification, cooldown from REAL history, quota, unresolved
 * variables, catalogue attachments), atomic claiming under concurrency, and
 * honest provider outcome recording. Provider HTTP is mocked — no real mail.
 */

const runId = Math.random().toString(36).slice(2, 8);
let seq = 0;
let userId = "";
let wsId = "";
let workspace: typeof schema.workspaces.$inferSelect;

const savedEnv = {
  EMAIL_PROVIDER: process.env.EMAIL_PROVIDER,
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  EMAIL_FROM: process.env.EMAIL_FROM,
};
const storedNames: string[] = [];

function uniqEmail() {
  seq += 1;
  return `buyer-${runId}-${seq}@acme-trading.com`;
}

async function makeLead(overrides: Partial<typeof schema.leads.$inferInsert> = {}) {
  const [lead] = await db
    .insert(schema.leads)
    .values({
      workspaceId: wsId,
      companyName: `Buyer ${runId}-${seq}`,
      email: uniqEmail(),
      status: "qualified",
      ...overrides,
    })
    .returning();
  return lead;
}

async function makeMessage(leadId: string, overrides: Partial<typeof schema.outreachMessages.$inferInsert> = {}) {
  const [msg] = await db
    .insert(schema.outreachMessages)
    .values({
      workspaceId: wsId,
      leadId,
      subject: "Hello",
      body: "A perfectly ordinary introduction.",
      status: "draft",
      ...overrides,
    })
    .returning();
  return msg;
}

async function verify(lead: { id: string; email: string | null }, status = "valid", level = "mailbox") {
  await db.insert(schema.emailVerifications).values({
    workspaceId: wsId,
    leadId: lead.id,
    email: lead.email || "",
    status: status as never,
    provider: status === "valid" && level === "mailbox" ? "zerobounce" : "basic_dns_mx",
    level,
  });
}

beforeAll(async () => {
  process.env.EMAIL_PROVIDER = "resend";
  process.env.RESEND_API_KEY = "re_testkeyfortests1234567890";
  process.env.EMAIL_FROM = "Test Sender <sender@acme-trading.com>";

  const [u] = await db
    .insert(schema.users)
    .values({ email: `send-svc-${runId}@example.com`, name: "Send Tester", passwordHash: "x" })
    .returning();
  userId = u.id;
  const [w] = await db
    .insert(schema.workspaces)
    .values({ ownerId: userId, name: `Send WS ${runId}`, senderName: "Acme Exports", senderEmail: "sales@acme-trading.com" })
    .returning();
  wsId = w.id;
  workspace = w;
});

afterAll(async () => {
  vi.restoreAllMocks();
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  for (const name of storedNames) await deleteFile(wsId, name).catch(() => {});
  if (userId) await db.delete(schema.users).where(eq(schema.users.id, userId));
});

const codes = (e: Awaited<ReturnType<typeof evaluateSendEligibility>>) => e.blockers.map((b) => b.code);

describe("send eligibility", () => {
  it("passes a fully eligible recipient (mailbox-verified, qualified, no history)", async () => {
    const lead = await makeLead();
    await verify(lead);
    const msg = await makeMessage(lead.id);
    const out = await evaluateSendEligibility({ workspace, lead, message: msg, campaign: null });
    expect(out.ok).toBe(true);
    expect(out.blockers).toEqual([]);
    expect(out.provider).toBe("resend");
  });

  it("allows domain-level verification but warns that the mailbox is unconfirmed", async () => {
    const lead = await makeLead();
    await verify(lead, "valid", "domain_level_only");
    const msg = await makeMessage(lead.id);
    const out = await evaluateSendEligibility({ workspace, lead, message: msg, campaign: null });
    expect(out.ok).toBe(true);
    expect(out.warnings.join(" ")).toMatch(/domain-level only/i);
  });

  it("collects not-qualified and unverified blockers together", async () => {
    const lead = await makeLead({ status: "newly_discovered" });
    const msg = await makeMessage(lead.id);
    const out = await evaluateSendEligibility({ workspace, lead, message: msg, campaign: null });
    expect(out.ok).toBe(false);
    expect(codes(out)).toContain("not_qualified");
    expect(codes(out)).toContain("unverified");
  });

  it("hard-blocks suppressed addresses", async () => {
    const lead = await makeLead();
    await verify(lead);
    await db.insert(schema.suppressionContacts).values({ workspaceId: wsId, email: lead.email!, reason: "unsubscribe" });
    const msg = await makeMessage(lead.id);
    const out = await evaluateSendEligibility({ workspace, lead, message: msg, campaign: null });
    expect(codes(out)).toContain("suppressed");
    expect(out.blockers.find((b) => b.code === "suppressed")?.hard).toBe(true);
  });

  it("blocks re-contact inside the 30-day cooldown using real send history", async () => {
    const lead = await makeLead();
    await verify(lead);
    const priorLead = await makeLead({ email: lead.email });
    await makeMessage(priorLead.id, {
      status: "sent",
      sentAt: new Date(Date.now() - 5 * 86_400_000),
    });
    const msg = await makeMessage(lead.id);
    const out = await evaluateSendEligibility({ workspace, lead, message: msg, campaign: null });
    expect(codes(out)).toContain("cooldown");
  });

  it("blocks unresolved template variables", async () => {
    const lead = await makeLead();
    await verify(lead);
    const msg = await makeMessage(lead.id, { body: "Dear {{contact_name}}, hello." });
    const out = await evaluateSendEligibility({ workspace, lead, message: msg, campaign: null });
    expect(codes(out)).toContain("unresolved_variables");
  });

  it("blocks when the daily campaign quota is exhausted", async () => {
    const [campaign] = await db
      .insert(schema.outreachCampaigns)
      .values({ workspaceId: wsId, name: `Quota ${runId}`, status: "running", dailyLimit: 1 })
      .returning();
    const sentLead = await makeLead();
    await makeMessage(sentLead.id, {
      campaignId: campaign.id,
      status: "sent",
      sentAt: new Date(),
    });
    const lead = await makeLead();
    await verify(lead);
    const msg = await makeMessage(lead.id, { campaignId: campaign.id });
    const out = await evaluateSendEligibility({ workspace, lead, message: msg, campaign });
    expect(codes(out)).toContain("quota_exceeded");
  });

  it("blocks a paused campaign", async () => {
    const [campaign] = await db
      .insert(schema.outreachCampaigns)
      .values({ workspaceId: wsId, name: `Paused ${runId}`, status: "paused", dailyLimit: 10 })
      .returning();
    const lead = await makeLead();
    await verify(lead);
    const msg = await makeMessage(lead.id, { campaignId: campaign.id });
    const out = await evaluateSendEligibility({ workspace, lead, message: msg, campaign });
    expect(codes(out)).toContain("campaign_not_running");
  });

  it("blocks attachment promises with nothing attached, and products without a catalogue", async () => {
    const lead = await makeLead();
    await verify(lead);
    const promised = await makeMessage(lead.id, { body: "Please find our product catalogue attached." });
    let out = await evaluateSendEligibility({ workspace, lead, message: promised, campaign: null });
    expect(codes(out)).toContain("attachment_promised_none");

    const [product] = await db
      .insert(schema.products)
      .values({ workspaceId: wsId, name: `NoCat ${runId}` })
      .returning();
    const withProduct = await makeMessage(lead.id, { productId: product.id });
    out = await evaluateSendEligibility({ workspace, lead, message: withProduct, campaign: null });
    expect(codes(out)).toContain("missing_catalogue");
  });
});

describe("atomic claiming + provider execution", () => {
  it("lets exactly one of two concurrent claims win", async () => {
    const lead = await makeLead();
    await verify(lead);
    const msg = await makeMessage(lead.id);
    const results = await Promise.allSettled([
      claimMessageForSend(msg, null),
      claimMessageForSend(msg, null),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
  });

  it("eligibility accepts a message claimed by the caller (batch flow) but blocks foreign claims", async () => {
    const lead = await makeLead();
    await verify(lead);
    const msg = await makeMessage(lead.id);
    const claimed = await claimMessageForSend(msg, null);
    expect(claimed.status).toBe("queued");
    const foreign = await evaluateSendEligibility({ workspace, lead, message: claimed, campaign: null });
    expect(foreign.blockers.map((b) => b.code)).toContain("send_in_progress");
    const own = await evaluateSendEligibility({ workspace, lead, message: claimed, campaign: null, claimedByCaller: true });
    expect(own.ok).toBe(true);
  });

  it("sends via provider with unsubscribe headers/footer and catalogue attachment, then records sent", async () => {
    const lead = await makeLead();
    await verify(lead);
    const [product] = await db
      .insert(schema.products)
      .values({ workspaceId: wsId, name: `Catalogued ${runId}` })
      .returning();
    const pdfBytes = Buffer.from("%PDF-1.4\n% test catalogue\n");
    const stored = await storeFile(wsId, "catalogue.pdf", "application/pdf", pdfBytes);
    storedNames.push(stored.storedName);
    await db.insert(schema.productFiles).values({
      productId: product.id,
      filename: "catalogue.pdf",
      storedName: stored.storedName,
      mimeType: "application/pdf",
      size: stored.size,
      kind: "pdf",
    });
    const msg = await makeMessage(lead.id, {
      productId: product.id,
      body: "Please find our product catalogue attached.",
    });

    const eligibility = await evaluateSendEligibility({ workspace, lead, message: msg, campaign: null });
    expect(eligibility.ok).toBe(true);
    expect(eligibility.attachments).toHaveLength(1);
    expect(eligibility.attachments[0].filename).toBe("catalogue.pdf");

    const claimed = await claimMessageForSend(msg, null);
    let seenBody: Record<string, unknown> | null = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      seenBody = JSON.parse(String((init as RequestInit)?.body || "{}"));
      return new Response(JSON.stringify({ id: "resend-msg-123" }), { status: 200 });
    });
    const result = await executeProviderSend({ workspace, lead, message: claimed, eligibility });
    expect(result).toEqual({ ok: true, provider: "resend", providerMessageId: "resend-msg-123" });

    const captured = seenBody as Record<string, unknown> | null;
    expect(captured).not.toBeNull();
    const headers = (captured?.headers || {}) as Record<string, string>;
    expect(headers["List-Unsubscribe"]).toMatch(/\/unsubscribe\//);
    expect(headers["List-Unsubscribe-Post"]).toMatch(/One-Click/);
    expect(String(captured?.text)).toContain("/unsubscribe/");
    const atts = (captured?.attachments || []) as { filename: string; content: string }[];
    expect(atts).toHaveLength(1);
    expect(Buffer.from(atts[0].content, "base64").toString()).toContain("%PDF");

    const [row] = await db.select().from(schema.outreachMessages).where(eq(schema.outreachMessages.id, msg.id));
    expect(row.status).toBe("sent");
    expect(row.providerMessageId).toBe("resend-msg-123");
    expect(row.sentAt).not.toBeNull();
  });

  it("records provider failures as failed — never sent — with the error kept", async () => {
    const lead = await makeLead();
    await verify(lead);
    const msg = await makeMessage(lead.id);
    const eligibility = await evaluateSendEligibility({ workspace, lead, message: msg, campaign: null });
    expect(eligibility.ok).toBe(true);
    const claimed = await claimMessageForSend(msg, null);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("boom", { status: 500 }));
    const result = await executeProviderSend({ workspace, lead, message: claimed, eligibility });
    expect(result.ok).toBe(false);
    const [row] = await db.select().from(schema.outreachMessages).where(eq(schema.outreachMessages.id, msg.id));
    expect(row.status).toBe("failed");
    expect(row.sentAt).toBeNull();
    expect(row.error).toMatch(/Resend HTTP 500/);
  });
});
