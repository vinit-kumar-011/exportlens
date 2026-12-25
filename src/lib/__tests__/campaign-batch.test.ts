import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { claimCampaignBatch, countCampaignToday } from "@/lib/send-service";

/**
 * Campaign batch-send claiming: daily quota must hold under concurrent
 * batches, paused campaigns must refuse, and claimed drafts must be unique.
 * (The route-level send loop is mocked-fetch tested in send-service.test.ts
 * and exercised end-to-end via HTTP in the final verification.)
 */

const runId = Math.random().toString(36).slice(2, 8);
let seq = 0;
let userId = "";
let wsId = "";

async function makeCampaign(status: string, dailyLimit: number) {
  seq += 1;
  const [c] = await db
    .insert(schema.outreachCampaigns)
    .values({ workspaceId: wsId, name: `Batch ${runId}-${seq}`, status: status as never, dailyLimit })
    .returning();
  return c;
}

async function makeDraft(campaignId: string) {
  seq += 1;
  const [lead] = await db
    .insert(schema.leads)
    .values({ workspaceId: wsId, companyName: `B ${runId}-${seq}`, email: `b-${runId}-${seq}@acme-trading.com`, status: "qualified" })
    .returning();
  const [msg] = await db
    .insert(schema.outreachMessages)
    .values({ workspaceId: wsId, campaignId, leadId: lead.id, subject: "Hi", body: "Body", status: "draft" })
    .returning();
  return msg;
}

beforeAll(async () => {
  const [u] = await db
    .insert(schema.users)
    .values({ email: `batch-${runId}@example.com`, name: "Batch Tester", passwordHash: "x" })
    .returning();
  userId = u.id;
  const [w] = await db
    .insert(schema.workspaces)
    .values({ ownerId: userId, name: `Batch WS ${runId}` })
    .returning();
  wsId = w.id;
});

afterAll(async () => {
  vi.restoreAllMocks();
  if (userId) await db.delete(schema.users).where(eq(schema.users.id, userId));
});

describe("campaign batch claiming", () => {
  it("claims at most the daily quota", async () => {
    const campaign = await makeCampaign("running", 2);
    await makeDraft(campaign.id);
    await makeDraft(campaign.id);
    await makeDraft(campaign.id);

    const first = await claimCampaignBatch(campaign.id, wsId, 10);
    expect(first.claimed).toHaveLength(2);
    expect(first.quotaRemaining).toBe(2);

    // Quota fully reserved by in-flight claims: a second batch gets nothing.
    const second = await claimCampaignBatch(campaign.id, wsId, 10);
    expect(second.claimed).toHaveLength(0);
    expect(second.quotaRemaining).toBe(0);
  });

  it("concurrent batches cannot over-claim or double-claim", async () => {
    const campaign = await makeCampaign("running", 3);
    for (let i = 0; i < 5; i++) await makeDraft(campaign.id);

    const [a, b] = await Promise.all([
      claimCampaignBatch(campaign.id, wsId, 10),
      claimCampaignBatch(campaign.id, wsId, 10),
    ]);
    const ids = [...a.claimed, ...b.claimed].map((m) => m.id);
    expect(ids.length).toBeLessThanOrEqual(3);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("refuses paused and completed campaigns", async () => {
    const paused = await makeCampaign("paused", 5);
    await makeDraft(paused.id);
    await expect(claimCampaignBatch(paused.id, wsId, 5)).rejects.toMatchObject({ code: "campaign_not_running" });

    const done = await makeCampaign("completed", 5);
    await makeDraft(done.id);
    await expect(claimCampaignBatch(done.id, wsId, 5)).rejects.toMatchObject({ code: "campaign_not_running" });
  });

  it("counts accepted sends toward today's quota", async () => {
    const campaign = await makeCampaign("running", 5);
    const draft = await makeDraft(campaign.id);
    await db
      .update(schema.outreachMessages)
      .set({ status: "sent", sentAt: new Date() })
      .where(eq(schema.outreachMessages.id, draft.id));
    expect(await countCampaignToday(campaign.id)).toBe(1);
    const claim = await claimCampaignBatch(campaign.id, wsId, 5);
    expect(claim.quotaRemaining).toBe(4);
  });
});
