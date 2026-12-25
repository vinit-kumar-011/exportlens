import { eq, and, inArray, sql, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  outreachCampaigns, outreachMessages, leads, emailTemplates, products, suppressionContacts,
} from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { renderTemplate, findMissingVars } from "@/lib/templates";
import { canSendTo } from "@/lib/safeguards";
import { logActivity } from "@/lib/activity";

export const GET = route(async ({ params, auth }) => {
  const [campaign] = await db
    .select()
    .from(outreachCampaigns)
    .where(and(eq(outreachCampaigns.id, params.id), eq(outreachCampaigns.workspaceId, auth.workspace.id)))
    .limit(1);
  if (!campaign) throw new ApiError(404, "Campaign not found", "not_found");

  const messages = await db
    .select()
    .from(outreachMessages)
    .where(eq(outreachMessages.campaignId, campaign.id))
    .orderBy(sql`${outreachMessages.createdAt} DESC`)
    .limit(500);

  return { campaign, messages };
});

const updateSchema = z.object({
  action: z.enum(["pause", "resume", "complete"]),
  dailyLimit: z.number().int().min(1).max(500).optional(),
  name: z.string().trim().min(1).max(200).optional(),
});

export const PUT = route(async ({ req, params, auth }) => {
  const input = await parseBody(req, updateSchema);
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (input.action === "pause") patch.status = "paused";
  if (input.action === "resume") patch.status = "running";
  if (input.action === "complete") patch.status = "completed";
  if (input.dailyLimit) patch.dailyLimit = input.dailyLimit;
  if (input.name) patch.name = input.name;

  const [row] = await db
    .update(outreachCampaigns)
    .set(patch)
    .where(and(eq(outreachCampaigns.id, params.id), eq(outreachCampaigns.workspaceId, auth.workspace.id)))
    .returning();
  if (!row) throw new ApiError(404, "Campaign not found", "not_found");
  await logActivity(auth.workspace.id, "campaign.status", `Campaign "${row.name}" → ${row.status}`);
  return row;
});

const generateSchema = z.object({
  leadIds: z.array(z.string().uuid()).min(1).max(200),
});

/**
 * POST /api/campaigns/[id] {action:"generate_drafts"} — create draft messages for
 * selected leads, applying template + product vars and send safeguards.
 */
export const POST = route(async ({ req, params, auth }) => {
  const body = await req.json();
  const action = body.action || "generate_drafts";
  if (action !== "generate_drafts") throw new ApiError(400, `Unknown action ${action}`, "validation");
  const { leadIds } = generateSchema.parse(body);

  const [campaign] = await db
    .select()
    .from(outreachCampaigns)
    .where(and(eq(outreachCampaigns.id, params.id), eq(outreachCampaigns.workspaceId, auth.workspace.id)))
    .limit(1);
  if (!campaign) throw new ApiError(404, "Campaign not found", "not_found");

  const template = campaign.templateId
    ? (await db.select().from(emailTemplates).where(eq(emailTemplates.id, campaign.templateId)))[0]
    : // No template pinned to the campaign → fall back to the workspace default.
      (
        await db
          .select()
          .from(emailTemplates)
          .where(and(eq(emailTemplates.workspaceId, auth.workspace.id), eq(emailTemplates.isDefault, true)))
          .limit(1)
      )[0];
  if (!template) throw new ApiError(400, "No template available for this campaign", "no_template");

  const product = campaign.productId
    ? (await db.select().from(products).where(eq(products.id, campaign.productId)))[0]
    : undefined;

  const targetLeads = await db
    .select()
    .from(leads)
    .where(and(inArray(leads.id, leadIds), eq(leads.workspaceId, auth.workspace.id)));
  if (!targetLeads.length) throw new ApiError(404, "No matching leads", "not_found");

  const suppression = await db
    .select()
    .from(suppressionContacts)
    .where(eq(suppressionContacts.workspaceId, auth.workspace.id));

  const priorSends = await db
    .select({ email: leads.email, sentAt: outreachMessages.sentAt })
    .from(outreachMessages)
    .innerJoin(leads, eq(leads.id, outreachMessages.leadId))
    .where(and(eq(outreachMessages.workspaceId, auth.workspace.id), ne(outreachMessages.status, "draft")))
    .limit(1000);

  let created = 0;
  const skipped: { leadId: string; reason: string }[] = [];

  for (const lead of targetLeads) {
    if (!lead.email) {
      skipped.push({ leadId: lead.id, reason: "No email address" });
      continue;
    }
    const guard = canSendTo({ email: lead.email, suppression, priorSends });
    if (!guard.ok) {
      skipped.push({ leadId: lead.id, reason: guard.reason || "Blocked" });
      continue;
    }
    const [existing] = await db
      .select({ id: outreachMessages.id })
      .from(outreachMessages)
      .where(and(eq(outreachMessages.campaignId, campaign.id), eq(outreachMessages.leadId, lead.id)))
      .limit(1);
    if (existing) {
      skipped.push({ leadId: lead.id, reason: "Message already exists for this campaign" });
      continue;
    }

    const vars = {
      contact_name: lead.contactName,
      company_name: lead.companyName,
      product_name: product?.name,
      product_description: product?.description?.slice(0, 400) || undefined,
      sender_name: auth.workspace.senderName || auth.user.name,
    };
    const subject = renderTemplate(template.subject, vars);
    const renderedBody = renderTemplate(template.body, vars);
    const missing = findMissingVars(template.body, vars);

    await db.insert(outreachMessages).values({
      workspaceId: auth.workspace.id,
      campaignId: campaign.id,
      leadId: lead.id,
      productId: product?.id || null,
      subject,
      body: missing.length ? `${renderedBody}\n\n[Missing variables: ${missing.join(", ")}]` : renderedBody,
      status: "draft",
    });
    created++;
  }

  await logActivity(auth.workspace.id, "campaign.drafts", `Generated ${created} draft(s) for "${campaign.name}" (${skipped.length} skipped)`);
  return { created, skipped };
});

export const DELETE = route(async ({ params, auth }) => {
  const [row] = await db
    .delete(outreachCampaigns)
    .where(and(eq(outreachCampaigns.id, params.id), eq(outreachCampaigns.workspaceId, auth.workspace.id)))
    .returning({ id: outreachCampaigns.id });
  if (!row) throw new ApiError(404, "Campaign not found", "not_found");
  return { deleted: true };
});
