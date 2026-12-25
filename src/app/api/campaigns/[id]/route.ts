import { eq, and, inArray, sql, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  outreachCampaigns, outreachMessages, leads, emailTemplates, products, suppressionContacts,
} from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { renderTemplate, findMissingVars } from "@/lib/templates";
import { canSendTo } from "@/lib/safeguards";
import { emailProviderConfigured } from "@/lib/outreach";
import {
  claimCampaignBatch, evaluateSendEligibility, executeProviderSend, isLeadApprovedForOutreach, releaseClaim,
} from "@/lib/send-service";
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

const statusSchema = z.object({
  action: z.enum(["pause", "resume", "complete"]),
  dailyLimit: z.number().int().min(1).max(500).optional(),
  name: z.string().trim().min(1).max(200).optional(),
});

async function applyCampaignStatus(
  campaignId: string,
  workspaceId: string,
  input: z.infer<typeof statusSchema>,
) {
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (input.action === "pause") patch.status = "paused";
  if (input.action === "resume") patch.status = "running";
  if (input.action === "complete") patch.status = "completed";
  if (input.dailyLimit) patch.dailyLimit = input.dailyLimit;
  if (input.name) patch.name = input.name;

  const [row] = await db
    .update(outreachCampaigns)
    .set(patch)
    .where(and(eq(outreachCampaigns.id, campaignId), eq(outreachCampaigns.workspaceId, workspaceId)))
    .returning();
  if (!row) throw new ApiError(404, "Campaign not found", "not_found");
  await logActivity(workspaceId, "campaign.status", `Campaign "${row.name}" → ${row.status}`);
  return row;
}

export const PUT = route(async ({ req, params, auth }) => {
  const input = await parseBody(req, statusSchema);
  return applyCampaignStatus(params.id, auth.workspace.id, input);
});

const generateSchema = z.object({
  leadIds: z.array(z.string().uuid()).min(1).max(200),
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * POST /api/campaigns/[id]
 *  {action:"generate_drafts", leadIds} — create draft messages (never sends)
 *  {action:"send_drafts", limit?}      — send eligible drafts through the provider, respecting quota/pacing
 *  {action:"pause"|"resume"|"complete"}— same lifecycle actions as PUT (accepted here for client compat)
 */
export const POST = route(async ({ req, params, auth }) => {
  const body = await req.json().catch(() => ({}));
  const action = body.action || "generate_drafts";

  if (action === "pause" || action === "resume" || action === "complete") {
    const input = statusSchema.parse(body);
    return applyCampaignStatus(params.id, auth.workspace.id, input);
  }

  const [campaign] = await db
    .select()
    .from(outreachCampaigns)
    .where(and(eq(outreachCampaigns.id, params.id), eq(outreachCampaigns.workspaceId, auth.workspace.id)))
    .limit(1);
  if (!campaign) throw new ApiError(404, "Campaign not found", "not_found");

  // ---------- batch send ----------
  if (action === "send_drafts") {
    const limit = body.limit === undefined ? undefined : z.number().int().min(1).max(500).parse(body.limit);
    const cfg = emailProviderConfigured();
    if (!cfg.provider) throw new ApiError(403, `Sending unavailable: ${cfg.reason}`, "no_provider");

    // Atomic claim under the campaign-row lock: respects the daily quota and
    // makes concurrent batches unable to claim (and send) the same drafts.
    const { claimed, quotaRemaining } = await claimCampaignBatch(
      campaign.id,
      auth.workspace.id,
      limit ?? campaign.dailyLimit ?? 20,
    );
    if (!claimed.length) {
      return {
        attempted: 0, sent: 0, failed: [], skipped: [], quotaRemaining,
        note: quotaRemaining === 0 ? "Daily campaign quota exhausted." : "No draft messages ready to send.",
      };
    }

    const pacingMs = Math.max(0, Number(process.env.OUTREACH_PACING_MS || 200));
    const sent: string[] = [];
    const failed: { messageId: string; error: string }[] = [];
    const skipped: { messageId: string; leadId: string; reasons: string[] }[] = [];

    for (let i = 0; i < claimed.length; i++) {
      const message = claimed[i];
      const [lead] = await db.select().from(leads).where(eq(leads.id, message.leadId)).limit(1);
      if (!lead) {
        await releaseClaim(message.id).catch(() => {});
        skipped.push({ messageId: message.id, leadId: message.leadId, reasons: ["Lead no longer exists"] });
        continue;
      }
      const eligibility = await evaluateSendEligibility({ workspace: auth.workspace, lead, message, campaign, claimedByCaller: true });
      if (!eligibility.ok) {
        await releaseClaim(message.id);
        skipped.push({
          messageId: message.id,
          leadId: lead.id,
          reasons: eligibility.blockers.map((b) => b.message),
        });
        continue;
      }
      const result = await executeProviderSend({ workspace: auth.workspace, lead, message, eligibility, req });
      if (result.ok) sent.push(message.id);
      else failed.push({ messageId: message.id, error: result.error });
      if (i < claimed.length - 1 && pacingMs > 0) await sleep(pacingMs);
    }

    await logActivity(
      auth.workspace.id,
      "campaign.sent",
      `Campaign "${campaign.name}": sent ${sent.length}, failed ${failed.length}, skipped ${skipped.length}`,
    );
    return { attempted: claimed.length, sent: sent.length, sentIds: sent, failed, skipped, quotaRemaining };
  }

  // ---------- draft generation ----------
  if (action !== "generate_drafts") throw new ApiError(400, `Unknown action ${action}`, "validation");
  if (campaign.status === "completed") {
    throw new ApiError(409, "Campaign is completed; drafts can no longer be generated.", "campaign_completed");
  }
  const { leadIds } = generateSchema.parse(body);

  const template = campaign.templateId
    ? (
        await db
          .select()
          .from(emailTemplates)
          .where(and(eq(emailTemplates.id, campaign.templateId), eq(emailTemplates.workspaceId, auth.workspace.id)))
      )[0]
    : (
        await db
          .select()
          .from(emailTemplates)
          .where(and(eq(emailTemplates.workspaceId, auth.workspace.id), eq(emailTemplates.isDefault, true)))
          .limit(1)
      )[0];
  if (!template) throw new ApiError(400, "No template available for this campaign", "no_template");

  const product = campaign.productId
    ? (
        await db
          .select()
          .from(products)
          .where(and(eq(products.id, campaign.productId), eq(products.workspaceId, auth.workspace.id)))
      )[0]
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
    if (!(await isLeadApprovedForOutreach(lead))) {
      skipped.push({ leadId: lead.id, reason: "Lead is not qualified/approved for outreach" });
      continue;
    }
    const guard = canSendTo({ email: lead.email, suppression, priorSends });
    if (!guard.ok) {
      skipped.push({ leadId: lead.id, reason: guard.reason || "Blocked" });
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

    // The unique (campaign_id, lead_id) index makes this race-safe:
    // a concurrent duplicate insert is ignored and reported as skipped.
    const inserted = await db
      .insert(outreachMessages)
      .values({
        workspaceId: auth.workspace.id,
        campaignId: campaign.id,
        leadId: lead.id,
        productId: product?.id || null,
        subject,
        body: missing.length ? `${renderedBody}\n\n[Missing variables: ${missing.join(", ")}]` : renderedBody,
        status: "draft",
      })
      .onConflictDoNothing()
      .returning({ id: outreachMessages.id });
    if (!inserted.length) {
      skipped.push({ leadId: lead.id, reason: "Message already exists for this campaign" });
      continue;
    }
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
