import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { mergeDuplicateLeads } from "@/lib/lead-merge";

/**
 * Regression: duplicate merging must preserve verification history, AI
 * classifications, outreach messages, product associations and activity
 * records — the old implementation deleted the duplicate lead and let FK
 * cascades erase that history.
 */

const runId = Math.random().toString(36).slice(2, 8);
let userId = "";
let wsId = "";

beforeAll(async () => {
  const [u] = await db
    .insert(schema.users)
    .values({ email: `merge-${runId}@example.com`, name: "Merge Tester", passwordHash: "x" })
    .returning();
  userId = u.id;
  const [w] = await db
    .insert(schema.workspaces)
    .values({ ownerId: userId, name: `Merge WS ${runId}` })
    .returning();
  wsId = w.id;
});

afterAll(async () => {
  if (userId) await db.delete(schema.users).where(eq(schema.users.id, userId));
});

describe("data-preserving duplicate merge", () => {
  it("reassigns all history to the survivor and detaches campaign conflicts without deleting messages", async () => {
    const [p1] = await db.insert(schema.products).values({ workspaceId: wsId, name: `P1 ${runId}` }).returning();
    const [p2] = await db.insert(schema.products).values({ workspaceId: wsId, name: `P2 ${runId}` }).returning();
    const [campA] = await db.insert(schema.outreachCampaigns).values({ workspaceId: wsId, name: `A ${runId}` }).returning();
    const [campB] = await db.insert(schema.outreachCampaigns).values({ workspaceId: wsId, name: `B ${runId}` }).returning();

    const [keep] = await db
      .insert(schema.leads)
      .values({
        workspaceId: wsId, companyName: "Keep Co", email: `keep-${runId}@example.com`,
        phone: null, notes: "keep notes",
      })
      .returning();
    const [dup] = await db
      .insert(schema.leads)
      .values({
        workspaceId: wsId, companyName: "Keep Co", email: `dup-${runId}@example.com`,
        phone: "+1-555-0100", notes: "dup notes",
      })
      .returning();

    // History hanging off the duplicate:
    await db.insert(schema.emailVerifications).values({
      workspaceId: wsId, leadId: dup.id, email: dup.email!, status: "valid",
      provider: "basic_dns_mx", level: "domain_level_only",
    });
    await db.insert(schema.aiClassifications).values({
      workspaceId: wsId, leadId: dup.id, buyerType: "B2B", confidence: "0.9000", provider: "gemini",
    });
    await db.insert(schema.activityLogs).values({
      workspaceId: wsId, leadId: dup.id, kind: "lead.created", message: "dup created",
    });
    await db.insert(schema.leadProducts).values({ leadId: dup.id, productId: p1.id });
    await db.insert(schema.leadProducts).values({ leadId: keep.id, productId: p2.id });

    // Messages: keep in campA; dup in campA (conflict), campB, and standalone.
    const [keepMsg] = await db.insert(schema.outreachMessages).values({
      workspaceId: wsId, campaignId: campA.id, leadId: keep.id, subject: "keep A", body: "b", status: "sent", sentAt: new Date(),
    }).returning();
    const [conflictMsg] = await db.insert(schema.outreachMessages).values({
      workspaceId: wsId, campaignId: campA.id, leadId: dup.id, subject: "dup A", body: "b", status: "sent", sentAt: new Date(),
    }).returning();
    const [campBMsg] = await db.insert(schema.outreachMessages).values({
      workspaceId: wsId, campaignId: campB.id, leadId: dup.id, subject: "dup B", body: "b", status: "draft",
    }).returning();
    const [soloMsg] = await db.insert(schema.outreachMessages).values({
      workspaceId: wsId, leadId: dup.id, subject: "dup solo", body: "b", status: "draft",
    }).returning();

    const { mergedIds, reassigned } = await mergeDuplicateLeads({ workspaceId: wsId, keepId: keep.id, mergeIds: [dup.id] });
    expect(mergedIds).toEqual([dup.id]);
    expect(reassigned.verifications).toBe(1);
    expect(reassigned.classifications).toBe(1);
    expect(reassigned.activityLogs).toBe(1);
    expect(reassigned.productsCopied).toBe(1);
    expect(reassigned.messagesReassigned).toBe(2);
    expect(reassigned.messagesDetachedFromCampaign).toBe(1);

    // Duplicate lead is gone; survivor got the filled phone and both notes.
    const [survivor] = await db.select().from(schema.leads).where(eq(schema.leads.id, keep.id));
    expect(survivor.phone).toBe("+1-555-0100");
    expect(survivor.notes).toContain("keep notes");
    expect(survivor.notes).toContain("dup notes");
    const dupNow = await db.select().from(schema.leads).where(eq(schema.leads.id, dup.id));
    expect(dupNow).toHaveLength(0);

    // History survived, re-pointed at the survivor.
    const verifications = await db.select().from(schema.emailVerifications).where(eq(schema.emailVerifications.leadId, keep.id));
    expect(verifications).toHaveLength(1);
    const classifications = await db.select().from(schema.aiClassifications).where(eq(schema.aiClassifications.leadId, keep.id));
    expect(classifications).toHaveLength(1);
    const activities = await db.select().from(schema.activityLogs).where(eq(schema.activityLogs.leadId, keep.id));
    expect(activities).toHaveLength(1);

    const products = await db.select().from(schema.leadProducts).where(eq(schema.leadProducts.leadId, keep.id));
    expect(products.map((p) => p.productId).sort()).toEqual([p1.id, p2.id].sort());

    // All four messages still exist; conflict detached from campA, others reassigned.
    const allMessages = await db
      .select()
      .from(schema.outreachMessages)
      .where(inArray(schema.outreachMessages.id, [keepMsg.id, conflictMsg.id, campBMsg.id, soloMsg.id]));
    expect(allMessages).toHaveLength(4);
    const byId = Object.fromEntries(allMessages.map((m) => [m.id, m]));
    expect(byId[conflictMsg.id].campaignId).toBeNull();
    expect(byId[conflictMsg.id].leadId).toBe(keep.id);
    expect(byId[campBMsg.id].campaignId).toBe(campB.id);
    expect(byId[campBMsg.id].leadId).toBe(keep.id);
    expect(byId[soloMsg.id].leadId).toBe(keep.id);
  });

  it("rejects merging into a lead that does not exist in the workspace", async () => {
    const [keep] = await db
      .insert(schema.leads)
      .values({ workspaceId: wsId, companyName: "X", email: `x-${runId}@example.com` })
      .returning();
    await expect(
      mergeDuplicateLeads({ workspaceId: wsId, keepId: keep.id, mergeIds: [keep.id] }),
    ).rejects.toMatchObject({ code: "validation" });
  });
});
