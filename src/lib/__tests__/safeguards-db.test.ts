import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";

/**
 * DB-level duplicate-send prevention: the unique index on (campaign_id, lead_id)
 * must reject a second message for the same lead in the same campaign.
 */
let userId = "";
let wsId = "";
let campaignId = "";
let leadId = "";
const runId = Math.random().toString(36).slice(2, 8);

beforeAll(async () => {
  const u = await db
    .insert(schema.users)
    .values({ email: `dup-send-${runId}@example.com`, name: "Dup Tester", passwordHash: "x" })
    .returning();
  userId = u[0].id;
  const w = await db
    .insert(schema.workspaces)
    .values({ ownerId: userId, name: `Dup WS ${runId}` })
    .returning();
  wsId = w[0].id;
  const c = await db
    .insert(schema.outreachCampaigns)
    .values({ workspaceId: wsId, name: `Campaign ${runId}` })
    .returning();
  campaignId = c[0].id;
  const l = await db
    .insert(schema.leads)
    .values({
      workspaceId: wsId,
      companyName: `DupLead ${runId}`,
      email: `dup-${runId}@example.com`,
    })
    .returning();
  leadId = l[0].id;
});

afterAll(async () => {
  if (userId) await db.delete(schema.users).where(eq(schema.users.id, userId));
});

describe("duplicate-send prevention (DB constraint)", () => {
  it("allows the first message", async () => {
    await db.insert(schema.outreachMessages).values({
      workspaceId: wsId,
      campaignId,
      leadId,
      status: "draft",
      subject: "First",
      body: "First body",
    });
    const rows = await db.query.outreachMessages.findMany({
      where: eq(schema.outreachMessages.campaignId, campaignId),
    });
    expect(rows).toHaveLength(1);
  });

  it("rejects a second message for the same lead+campaign", async () => {
    await expect(
      db.insert(schema.outreachMessages).values({
        workspaceId: wsId,
        campaignId,
        leadId,
        status: "draft",
        subject: "Second",
        body: "Second body",
      }),
    ).rejects.toThrow();
  });

  it("allows the same lead in a DIFFERENT campaign", async () => {
    const [c2] = await db
      .insert(schema.outreachCampaigns)
      .values({ workspaceId: wsId, name: `Campaign 2 ${runId}` })
      .returning();
    await db.insert(schema.outreachMessages).values({
      workspaceId: wsId,
      campaignId: c2.id,
      leadId,
      status: "draft",
      subject: "Other campaign",
      body: "b",
    });
    const rows = await db.query.outreachMessages.findMany({
      where: eq(schema.outreachMessages.campaignId, c2.id),
    });
    expect(rows).toHaveLength(1);
  });
});
