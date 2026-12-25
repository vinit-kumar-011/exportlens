import { eq, and, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { outreachMessages, leads, outreachCampaigns, suppressionContacts, LEAD_STATUSES } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { sendEmail, emailProviderConfigured } from "@/lib/outreach";
import { canSendTo } from "@/lib/safeguards";
import { rateLimit } from "@/lib/rate-limit";

async function loadMessage(id: string, workspaceId: string) {
  const [row] = await db
    .select({ message: outreachMessages, lead: leads, campaign: outreachCampaigns })
    .from(outreachMessages)
    .innerJoin(leads, eq(leads.id, outreachMessages.leadId))
    .leftJoin(outreachCampaigns, eq(outreachCampaigns.id, outreachMessages.campaignId))
    .where(and(eq(outreachMessages.id, id), eq(outreachMessages.workspaceId, workspaceId)))
    .limit(1);
  return row;
}

const updateSchema = z.object({
  action: z.enum(["update", "send", "mark_sent", "log_reply", "delete"]),
  subject: z.string().trim().min(1).max(500).optional(),
  body: z.string().trim().min(1).max(50_000).optional(),
});

const actionHandler = route(async ({ req, params, auth }) => {
  const input = await parseBody(req, updateSchema);
  const row = await loadMessage(params.id, auth.workspace.id);
  if (!row) throw new ApiError(404, "Message not found", "not_found");
  const { message, lead } = row;

  if (input.action === "delete") {
    await db.delete(outreachMessages).where(eq(outreachMessages.id, message.id));
    return { deleted: true };
  }

  if (input.action === "update") {
    if (message.status !== "draft") throw new ApiError(409, "Only drafts can be edited", "not_draft");
    const [updated] = await db
      .update(outreachMessages)
      .set({
        subject: input.subject ?? message.subject,
        body: input.body ?? message.body,
        updatedAt: new Date(),
      })
      .where(eq(outreachMessages.id, message.id))
      .returning();
    return updated;
  }

  if (input.action === "log_reply") {
    const [updated] = await db
      .update(outreachMessages)
      .set({ status: "replied", repliedAt: new Date(), updatedAt: new Date() })
      .where(eq(outreachMessages.id, message.id))
      .returning();
    if (lead.status === "contacted") {
      await db.update(leads).set({ status: "replied" }).where(eq(leads.id, lead.id));
    }
    await logActivity(auth.workspace.id, "outreach.reply", `Reply logged from ${lead.companyName || lead.email}`, {}, lead.id);
    return updated;
  }

  if (input.action === "mark_sent") {
    if (message.status === "sent" || message.status === "replied") {
      throw new ApiError(409, "Already marked as sent", "already_sent");
    }
    const [updated] = await db
      .update(outreachMessages)
      .set({ status: "sent", provider: "manual_mark_sent", sentAt: new Date(), updatedAt: new Date() })
      .where(eq(outreachMessages.id, message.id))
      .returning();
    await db.update(leads).set({ status: "contacted" }).where(eq(leads.id, lead.id));
    await logActivity(auth.workspace.id, "outreach.marked_sent", `Manually marked sent to ${lead.companyName || lead.email}`, {}, lead.id);
    return updated;
  }

  // ---- send through configured provider ----
  if (input.action === "send") {
    rateLimit(`send:${auth.workspace.id}`, 30, 60_000);
    if (message.status === "sent" || message.status === "replied") {
      throw new ApiError(409, "Message already sent", "already_sent");
    }
    const cfg = emailProviderConfigured();
    if (!cfg.provider) {
      throw new ApiError(
        403,
        `Sending unavailable: ${cfg.reason} You can still save drafts or use "Mark as sent" after sending manually.`,
        "no_provider",
      );
    }
    if (!lead.email) throw new ApiError(400, "Lead has no email address", "no_email");

    const suppression = await db.select().from(suppressionContacts).where(eq(suppressionContacts.workspaceId, auth.workspace.id));
    const guard = canSendTo({ email: lead.email, suppression, priorSends: [] });
    if (!guard.ok) throw new ApiError(409, guard.reason || "Send blocked", "suppressed");

    const result = await sendEmail({
      to: lead.email,
      subject: message.subject,
      body: message.body,
      fromName: auth.workspace.senderName,
      fromEmail: auth.workspace.senderEmail,
    });

    if (!result.ok) {
      const [failed] = await db
        .update(outreachMessages)
        .set({ status: "failed", error: result.error, updatedAt: new Date() })
        .where(eq(outreachMessages.id, message.id))
        .returning();
      await logActivity(auth.workspace.id, "outreach.failed", `Send failed for ${lead.companyName || lead.email}: ${result.error.slice(0, 120)}`, {}, lead.id);
      throw new ApiError(502, `Send failed: ${result.error}`, "send_failed");
      return failed;
    }

    const [sent] = await db
      .update(outreachMessages)
      .set({
        status: "sent",
        provider: result.provider,
        providerMessageId: result.messageId,
        sentAt: new Date(),
        updatedAt: new Date(),
        error: null,
      })
      .where(eq(outreachMessages.id, message.id))
      .returning();
    await db.update(leads).set({ status: "contacted" }).where(eq(leads.id, lead.id));
    await logActivity(auth.workspace.id, "outreach.sent", `Sent to ${lead.companyName || lead.email} via ${result.provider}`, {}, lead.id);
    return sent;
  }

  throw new ApiError(400, "Unknown action", "validation");
});

// The client posts actions; PUT kept for REST-style callers.
export const PUT = actionHandler;
export const POST = actionHandler;

export const DELETE = route(async ({ params, auth }) => {
  const [row] = await db
    .delete(outreachMessages)
    .where(and(eq(outreachMessages.id, params.id), eq(outreachMessages.workspaceId, auth.workspace.id)))
    .returning({ id: outreachMessages.id });
  if (!row) throw new ApiError(404, "Message not found", "not_found");
  return { deleted: true };
});
