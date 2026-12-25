import { eq, and, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { outreachMessages, leads, outreachCampaigns } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import {
  claimMessageForSend, evaluateSendEligibility, executeProviderSend, type SendBlocker,
} from "@/lib/send-service";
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
  /**
   * Explicit, audited override for "mark as sent" ONLY (recording mail the
   * user sent manually outside ExportLens). It can never bypass suppression,
   * a missing/invalid address, or an already-sent/in-flight message.
   * Provider sends have no override at all.
   */
  override: z.boolean().optional(),
  overrideReason: z.string().trim().max(500).optional(),
});

function blockerError(blockers: SendBlocker[]): ApiError {
  const codes = blockers.map((b) => b.code);
  const message = `Cannot send: ${blockers.map((b) => b.message).join(" ")}`;
  if (codes.includes("no_provider")) return new ApiError(403, message, "no_provider", { blockers });
  if (codes.includes("suppressed")) return new ApiError(409, message, "suppressed", { blockers });
  if (codes.includes("quota_exceeded")) return new ApiError(429, message, "quota_exceeded", { blockers });
  if (codes.includes("already_sent") || codes.includes("send_in_progress") || codes.includes("already_claimed")) {
    return new ApiError(409, message, "already_sent", { blockers });
  }
  return new ApiError(409, message, "send_blocked", { blockers });
}

const actionHandler = route(async ({ req, params, auth }) => {
  const input = await parseBody(req, updateSchema);
  const row = await loadMessage(params.id, auth.workspace.id);
  if (!row) throw new ApiError(404, "Message not found", "not_found");
  const { message, lead, campaign } = row;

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
    // Manual-send recording still goes through eligibility, minus provider-only
    // concerns (the mail was sent from the user's own mailbox). Hard blockers
    // (suppression, no/invalid address, in-flight provider send) can never be
    // overridden; everything else needs an explicit, audited override.
    const eligibility = await evaluateSendEligibility({ workspace: auth.workspace, lead, message, campaign });
    const providerOnly = new Set([
      "no_provider", "sender_not_configured", "missing_catalogue", "catalogue_file_missing",
      "catalogue_too_large", "product_not_found", "attachment_promised_none",
    ]);
    const blockers = eligibility.blockers.filter((b) => !providerOnly.has(b.code));
    const hard = blockers.filter((b) => b.hard);
    if (hard.length) {
      throw new ApiError(409, `Cannot mark as sent: ${hard.map((b) => b.message).join(" ")}`, "send_blocked", { blockers });
    }
    if (blockers.length && !input.override) {
      throw new ApiError(
        409,
        `Cannot mark as sent yet: ${blockers.map((b) => b.message).join(" ")} ` +
          `If you already sent this manually, confirm the override to record it.`,
        "send_blocked",
        { blockers, requiresOverride: true },
      );
    }
    const [updated] = await db
      .update(outreachMessages)
      .set({ status: "sent", provider: "manual_mark_sent", sentAt: new Date(), updatedAt: new Date(), error: null })
      .where(and(eq(outreachMessages.id, message.id), sql`${outreachMessages.status} not in ('sent','replied','queued')`))
      .returning();
    if (!updated) throw new ApiError(409, "Message was already sent or is being sent.", "already_sent");
    if (!["replied", "interested", "not_interested", "disqualified"].includes(lead.status)) {
      await db.update(leads).set({ status: "contacted" }).where(eq(leads.id, lead.id));
    }
    await logActivity(
      auth.workspace.id,
      blockers.length ? "outreach.marked_sent_override" : "outreach.marked_sent",
      `Manually marked sent to ${lead.companyName || lead.email}` +
        (blockers.length ? ` (override: ${blockers.map((b) => b.code).join(", ")})` : ""),
      {
        messageId: message.id,
        override: blockers.length > 0,
        overrideReason: input.overrideReason || null,
        overriddenBlockers: blockers.map((b) => b.code),
      },
      lead.id,
    );
    return updated;
  }

  // ---- send through configured provider (centralized safeguards) ----
  if (input.action === "send") {
    await rateLimit(`send:${auth.workspace.id}`, 30, 60_000);
    const eligibility = await evaluateSendEligibility({ workspace: auth.workspace, lead, message, campaign });
    if (!eligibility.ok) throw blockerError(eligibility.blockers);

    const claimed = await claimMessageForSend(message, campaign);
    const result = await executeProviderSend({
      workspace: auth.workspace,
      lead,
      message: claimed,
      eligibility,
      req,
    });
    if (!result.ok) {
      // executeProviderSend already recorded status=failed + provider error.
      throw new ApiError(502, `Send failed: ${result.error}`, "send_failed", { blockers: [] });
    }
    const [sent] = await db.select().from(outreachMessages).where(eq(outreachMessages.id, message.id));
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
