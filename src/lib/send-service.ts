/**
 * Centralized send-eligibility service for ALL outgoing mail (single sends
 * from Outreach Studio and campaign batch sends share this exact path).
 *
 * Flow: evaluateSendEligibility (read-only, collects every blocker)
 *     → claim*ForSend (atomic draft/failed → queued transition, campaign-row
 *       lock + quota recount inside the transaction)
 *     → executeProviderSend (provider call; only accepted mail becomes "sent")
 *
 * Failed or unaccepted sends are recorded as "failed" with the provider
 * error — never as sent. Blockers are returned to the caller so the UI can
 * show them *before* anything is attempted.
 */
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  aiClassifications, emailVerifications, leads, outreachCampaigns, outreachMessages,
  productFiles, products, suppressionContacts,
  type Lead, type OutreachCampaign, type OutreachMessage, type Workspace,
} from "@/db/schema";
import { ApiError } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { checkEmailSyntax, normalizeEmail } from "@/lib/email-syntax";
import { sendEmail, emailProviderConfigured, resolveSender, type EmailAttachmentInput } from "@/lib/outreach";
import { canSendTo, createUnsubscribeToken, buildUnsubscribeUrl, unsubscribeBaseUrl } from "@/lib/safeguards";
import { readFile } from "@/lib/storage";

export type SendBlocker = { code: string; message: string; hard?: boolean };

export type Eligibility = {
  ok: boolean;
  blockers: SendBlocker[];
  warnings: string[];
  provider: "smtp" | "resend" | null;
  attachments: EmailAttachmentInput[];
};

export const COOLDOWN_DAYS = 30;
const STALE_CLAIM_MS = 15 * 60_000;
export const MAX_ATTACHMENTS = 5;
export const MAX_ATTACHMENT_TOTAL_BYTES = 25 * 1024 * 1024;

export function startOfTodayUtc(d = new Date()): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

const APPROVED_LEAD_STATUSES = new Set(["qualified", "interested", "replied"]);

/**
 * A lead is approved for outreach when a human (or the lead lifecycle) says so:
 * status qualified/interested/replied, or the LATEST classification is an
 * approved/overridden B2B decision. POTENTIAL_BUSINESS/UNCERTAIN never count
 * as approval here, but they also never auto-disqualify (see review route).
 */
export async function isLeadApprovedForOutreach(lead: Lead): Promise<boolean> {
  if (APPROVED_LEAD_STATUSES.has(lead.status)) return true;
  const [latest] = await db
    .select()
    .from(aiClassifications)
    .where(and(eq(aiClassifications.workspaceId, lead.workspaceId), eq(aiClassifications.leadId, lead.id)))
    .orderBy(desc(aiClassifications.createdAt))
    .limit(1);
  if (!latest) return false;
  return (
    (latest.status === "approved" && latest.buyerType === "B2B") ||
    (latest.status === "overridden" && latest.overrideType === "B2B")
  );
}

/** Load the product's catalogue PDFs as attachments; blockers when the catalogue cannot be delivered as promised. */
async function loadCatalogueAttachments(
  workspaceId: string,
  productId: string | null,
  subject: string,
  body: string,
): Promise<{ attachments: EmailAttachmentInput[]; blockers: SendBlocker[]; warnings: string[] }> {
  const blockers: SendBlocker[] = [];
  const warnings: string[] = [];
  const promisesAttachment = /\battach(ed|ment|ments)?\b|\benclosed\b/i.test(`${subject}\n${body}`);

  if (!productId) {
    if (promisesAttachment) {
      blockers.push({
        code: "attachment_promised_none",
        message:
          "The message mentions an attachment, but no product catalogue is attached to it. " +
          "Select a product with an uploaded catalogue PDF, or remove the attachment wording.",
        hard: true,
      });
    }
    return { attachments: [], blockers, warnings };
  }

  const [product] = await db
    .select()
    .from(products)
    .where(and(eq(products.id, productId), eq(products.workspaceId, workspaceId)))
    .limit(1);
  if (!product) {
    blockers.push({ code: "product_not_found", message: "Attached product not found in this workspace.", hard: true });
    return { attachments: [], blockers, warnings };
  }

  const files = await db
    .select()
    .from(productFiles)
    .where(and(eq(productFiles.productId, productId), eq(productFiles.kind, "pdf")))
    .orderBy(productFiles.createdAt);
  if (!files.length) {
    blockers.push({
      code: "missing_catalogue",
      message: `Product "${product.name}" has no catalogue PDF uploaded, so no catalogue can be attached. Upload one on the Products page or remove the product from this message.`,
      hard: true,
    });
    return { attachments: [], blockers, warnings };
  }
  if (files.length > MAX_ATTACHMENTS) {
    warnings.push(`Product has ${files.length} catalogue PDFs; only the first ${MAX_ATTACHMENTS} will be attached.`);
  }

  const attachments: EmailAttachmentInput[] = [];
  let total = 0;
  for (const f of files.slice(0, MAX_ATTACHMENTS)) {
    total += f.size;
    try {
      const content = await readFile(workspaceId, f.storedName);
      attachments.push({ filename: f.filename, content, contentType: f.mimeType });
    } catch {
      blockers.push({
        code: "catalogue_file_missing",
        message: `Catalogue file "${f.filename}" is recorded but missing from storage; it cannot be attached. Re-upload it on the Products page.`,
        hard: true,
      });
    }
  }
  if (total > MAX_ATTACHMENT_TOTAL_BYTES) {
    blockers.push({
      code: "catalogue_too_large",
      message: `Catalogue attachments total ${Math.round(total / 1024 / 1024)} MB, exceeding the 25 MB send limit.`,
      hard: true,
    });
  }
  return { attachments, blockers, warnings };
}

/**
 * Evaluate every send rule for one message. Read-only: safe to call for the
 * UI preview. The actual send still re-checks quota atomically at claim time.
 */
export async function evaluateSendEligibility(args: {
  workspace: Workspace;
  lead: Lead;
  message: OutreachMessage;
  campaign: OutreachCampaign | null;
  /**
   * Set when the caller has already atomically claimed this message
   * (batch flow): the claim itself proves no other sender has it, so the
   * "queued = in progress" blocker must not fire against our own claim.
   */
  claimedByCaller?: boolean;
}): Promise<Eligibility> {
  const { workspace, lead, message, campaign } = args;
  const blockers: SendBlocker[] = [];
  const warnings: string[] = [];
  const cfg = emailProviderConfigured();

  const push = (code: string, message: string, hard = false) => blockers.push({ code, message, hard });

  // Message state
  if (message.status === "sent" || message.status === "replied") {
    push("already_sent", "This message has already been sent.", true);
  } else if (message.status === "queued" && !args.claimedByCaller) {
    push("send_in_progress", "This message is currently being sent by another request.", true);
  }

  // Recipient address
  const email = normalizeEmail(lead.email || "");
  if (!email) {
    push("no_email", "Lead has no email address.", true);
  } else if (!checkEmailSyntax(email).valid) {
    push("no_email_syntax", `Lead email "${lead.email}" is not a syntactically valid address.`, true);
  }

  if (email) {
    // Qualification / human approval
    if (!(await isLeadApprovedForOutreach(lead))) {
      push(
        "not_qualified",
        `Lead status is "${lead.status}" — not qualified/approved for outreach. Classify it and approve it as a B2B buyer first.`,
      );
    }

    // Verification trustworthiness (latest record for this lead + address)
    const [latestVerification] = await db
      .select()
      .from(emailVerifications)
      .where(and(eq(emailVerifications.workspaceId, workspace.id), eq(emailVerifications.leadId, lead.id)))
      .orderBy(desc(emailVerifications.verifiedAt))
      .limit(1);
    if (!latestVerification) {
      push("unverified", "This email has never been verified. Run verification on the Verification page first.");
    } else if (normalizeEmail(latestVerification.email) !== email) {
      push("stale_verification", "The latest verification was for a different address. Re-verify the current email first.");
    } else if (latestVerification.status === "valid" && latestVerification.level === "mailbox") {
      // Strongest level — no warning.
    } else if (latestVerification.status === "valid" && latestVerification.level === "domain_level_only") {
      warnings.push("Verification is domain-level only (DNS/MX): the mailbox itself was not confirmed by a provider.");
    } else if (latestVerification.status === "valid") {
      push("weak_verification", "Verification is syntax-only; run DNS/MX or provider verification before sending.");
    } else {
      push(
        "email_not_valid",
        `Latest verification status is "${latestVerification.status}" (${latestVerification.provider}/${latestVerification.level}). Only valid addresses may be mailed.`,
      );
    }

    // Suppression (hard block — no override exists, by design)
    const [suppressed] = await db
      .select({ id: suppressionContacts.id })
      .from(suppressionContacts)
      .where(and(eq(suppressionContacts.workspaceId, workspace.id), sql`lower(${suppressionContacts.email}) = ${email}`))
      .limit(1);
    if (suppressed) {
      push("suppressed", "Address is on the suppression list (unsubscribed/bounced). It must never be mailed again.", true);
    }

    // 30-day cooldown from REAL send history (this was previously passed an empty array)
    const cooldownSince = new Date(Date.now() - COOLDOWN_DAYS * 86_400_000);
    const priorSends = await db
      .select({ email: leads.email, sentAt: outreachMessages.sentAt })
      .from(outreachMessages)
      .innerJoin(leads, eq(leads.id, outreachMessages.leadId))
      .where(
        and(
          eq(outreachMessages.workspaceId, workspace.id),
          sql`lower(${leads.email}) = ${email}`,
          inArray(outreachMessages.status, ["sent", "replied"]),
          sql`${outreachMessages.sentAt} >= ${cooldownSince}`,
          ne(outreachMessages.id, message.id),
        ),
      )
      .limit(50);
    const guard = canSendTo({ email, suppression: [], priorSends });
    if (!guard.ok) push("cooldown", guard.reason || "Blocked by send safeguards.");

    // Same lead already successfully mailed within this campaign
    if (message.campaignId) {
      const [dup] = await db
        .select({ id: outreachMessages.id })
        .from(outreachMessages)
        .where(
          and(
            eq(outreachMessages.campaignId, message.campaignId),
            eq(outreachMessages.leadId, lead.id),
            inArray(outreachMessages.status, ["sent", "replied"]),
            ne(outreachMessages.id, message.id),
          ),
        )
        .limit(1);
      if (dup) push("duplicate_send", "This lead has already been sent a message in this campaign.", true);
    }

    // Unresolved template variables
    const unresolved = new Set<string>();
    for (const m of `${message.subject}\n${message.body}`.matchAll(/\{\{(\w+)\}\}/g)) unresolved.add(m[1]);
    if (unresolved.size) {
      push("unresolved_variables", `Unresolved template variables remain: ${[...unresolved].join(", ")}. Fill them in before sending.`);
    }
    if (/\[Missing variables:/.test(message.body)) {
      push("missing_variables_marker", "This draft was generated with missing template variables (see its body). Regenerate or edit it before sending.");
    }
  }

  // Sender identity
  const sender = resolveSender({ fromName: workspace.senderName, fromEmail: workspace.senderEmail });
  if ("error" in sender) push("sender_not_configured", sender.error, true);

  // Provider genuinely configured
  if (!cfg.provider) push("no_provider", cfg.reason, true);

  // Campaign state + quota snapshot (atomic re-check happens at claim time)
  if (message.campaignId) {
    if (!campaign) {
      push("campaign_not_found", "The campaign for this message no longer exists.", true);
    } else if (campaign.status !== "running") {
      push("campaign_not_running", `Campaign is "${campaign.status}". Resume it (status must be "running") before sending.`);
    } else {
      // Advisory snapshot counts accepted sends only; the atomic claim path
      // reserves quota for in-flight sends, so counting queued here would
      // make a batch block itself.
      const sentToday = await countCampaignToday(campaign.id, false);
      if (sentToday >= (campaign.dailyLimit ?? 20)) {
        push("quota_exceeded", `Daily campaign limit reached (${sentToday}/${campaign.dailyLimit ?? 20} sent today).`);
      }
    }
  }

  // Catalogue attachments (also catches "attached catalogue" promises with nothing attached)
  const cat = await loadCatalogueAttachments(workspace.id, message.productId, message.subject, message.body);
  blockers.push(...cat.blockers);
  warnings.push(...cat.warnings);

  return { ok: blockers.length === 0, blockers, warnings, provider: cfg.provider, attachments: cat.attachments };
}

/** Sends accepted today (UTC) for a campaign, optionally including in-flight claims as reserved quota. */
export async function countCampaignToday(
  campaignId: string,
  includeQueuedClaims = false,
): Promise<number> {
  const dayStart = startOfTodayUtc();
  const staleBefore = new Date(Date.now() - STALE_CLAIM_MS);
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(outreachMessages)
    .where(
      and(
        eq(outreachMessages.campaignId, campaignId),
        includeQueuedClaims
          ? sql`((${outreachMessages.status} in ('sent','replied') and ${outreachMessages.sentAt} >= ${dayStart})
              or (${outreachMessages.status} = 'queued' and ${outreachMessages.updatedAt} >= ${dayStart} and ${outreachMessages.updatedAt} >= ${staleBefore}))`
          : sql`(${outreachMessages.status} in ('sent','replied') and ${outreachMessages.sentAt} >= ${dayStart})`,
      ),
    );
  return row?.n ?? 0;
}

/**
 * Atomically claim one message for sending: draft/failed → queued.
 * When the message belongs to a campaign, the campaign row is locked and the
 * daily quota re-counted inside the same transaction, so concurrent senders
 * cannot exceed the limit or double-send the same message.
 */
export async function claimMessageForSend(
  message: OutreachMessage,
  campaign: OutreachCampaign | null,
): Promise<OutreachMessage> {
  const doClaim = async (tx: { update: (typeof db)["update"] }): Promise<OutreachMessage> => {
    const [claimed] = await tx
      .update(outreachMessages)
      .set({ status: "queued", updatedAt: new Date() })
      .where(
        and(
          eq(outreachMessages.id, message.id),
          inArray(outreachMessages.status, ["draft", "failed"]),
        ),
      )
      .returning();
    if (!claimed) {
      throw new ApiError(409, "Message was already sent or is being sent by another request.", "already_claimed");
    }
    return claimed;
  };

  if (!campaign) return doClaim(db);

  return db.transaction(async (tx) => {
    const [locked] = await tx
      .select()
      .from(outreachCampaigns)
      .where(eq(outreachCampaigns.id, campaign.id))
      .for("update");
    if (!locked || locked.status !== "running") {
      throw new ApiError(409, "Campaign is not running.", "campaign_not_running");
    }
    const dayStart = startOfTodayUtc();
    const staleBefore = new Date(Date.now() - STALE_CLAIM_MS);
    const [row] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(outreachMessages)
      .where(
        and(
          eq(outreachMessages.campaignId, campaign.id),
          sql`((${outreachMessages.status} in ('sent','replied') and ${outreachMessages.sentAt} >= ${dayStart})
            or (${outreachMessages.status} = 'queued' and ${outreachMessages.updatedAt} >= ${dayStart} and ${outreachMessages.updatedAt} >= ${staleBefore}))`,
        ),
      );
    if ((row?.n ?? 0) >= (locked.dailyLimit ?? 20)) {
      throw new ApiError(429, "Daily campaign quota exhausted.", "quota_exceeded");
    }
    return doClaim(tx);
  });
}

/**
 * Atomically claim up to `maxCount` campaign drafts for a batch send.
 * The campaign row lock serializes batch requests for the same campaign;
 * quota counts both accepted sends and fresh in-flight claims, so parallel
 * batches cannot overrun the daily limit.
 */
export async function claimCampaignBatch(
  campaignId: string,
  workspaceId: string,
  maxCount: number,
): Promise<{ claimed: OutreachMessage[]; quotaRemaining: number }> {
  return db.transaction(async (tx) => {
    const [campaign] = await tx
      .select()
      .from(outreachCampaigns)
      .where(and(eq(outreachCampaigns.id, campaignId), eq(outreachCampaigns.workspaceId, workspaceId)))
      .for("update");
    if (!campaign) throw new ApiError(404, "Campaign not found.", "not_found");
    if (campaign.status !== "running") {
      throw new ApiError(409, `Campaign is "${campaign.status}"; only a running campaign can send.`, "campaign_not_running");
    }
    const dayStart = startOfTodayUtc();
    const staleBefore = new Date(Date.now() - STALE_CLAIM_MS);
    const [row] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(outreachMessages)
      .where(
        and(
          eq(outreachMessages.campaignId, campaignId),
          sql`((${outreachMessages.status} in ('sent','replied') and ${outreachMessages.sentAt} >= ${dayStart})
            or (${outreachMessages.status} = 'queued' and ${outreachMessages.updatedAt} >= ${dayStart} and ${outreachMessages.updatedAt} >= ${staleBefore}))`,
        ),
      );
    const quotaRemaining = Math.max(0, (campaign.dailyLimit ?? 20) - (row?.n ?? 0));
    const take = Math.min(maxCount, quotaRemaining);
    if (take <= 0) return { claimed: [], quotaRemaining: 0 };

    const candidates = await tx
      .select({ id: outreachMessages.id })
      .from(outreachMessages)
      .where(
        and(
          eq(outreachMessages.campaignId, campaignId),
          sql`(${outreachMessages.status} = 'draft' or (${outreachMessages.status} = 'queued' and ${outreachMessages.updatedAt} < ${staleBefore}))`,
        ),
      )
      .orderBy(outreachMessages.createdAt)
      .limit(take)
      .for("update");
    if (!candidates.length) return { claimed: [], quotaRemaining };
    const claimed = await tx
      .update(outreachMessages)
      .set({ status: "queued", updatedAt: new Date() })
      .where(inArray(outreachMessages.id, candidates.map((c) => c.id)))
      .returning();
    return { claimed, quotaRemaining };
  });
}

/** Release a claim back to draft (used when post-claim eligibility fails). */
export async function releaseClaim(messageId: string) {
  await db
    .update(outreachMessages)
    .set({ status: "draft", updatedAt: new Date() })
    .where(and(eq(outreachMessages.id, messageId), eq(outreachMessages.status, "queued")));
}

export type ExecuteResult =
  | { ok: true; provider: string; providerMessageId: string }
  | { ok: false; error: string };

/**
 * Perform the actual provider send for a previously claimed message.
 * Only provider-accepted mail is marked "sent"; failures become "failed"
 * with the provider error recorded.
 */
export async function executeProviderSend(args: {
  workspace: Workspace;
  lead: Lead;
  message: OutreachMessage;
  eligibility: Eligibility;
  req?: Request | null;
}): Promise<ExecuteResult> {
  const { workspace, lead, message, eligibility } = args;
  const email = normalizeEmail(lead.email || "");

  const token = await createUnsubscribeToken(workspace.id, lead.id);
  const unsubscribeUrl = buildUnsubscribeUrl(unsubscribeBaseUrl(args.req), token);

  const result = await sendEmail({
    to: email,
    subject: message.subject,
    body: message.body,
    fromName: workspace.senderName,
    fromEmail: workspace.senderEmail,
    unsubscribeUrl,
    attachments: eligibility.attachments,
  });

  if (!result.ok) {
    await db
      .update(outreachMessages)
      .set({ status: "failed", error: result.error, updatedAt: new Date() })
      .where(and(eq(outreachMessages.id, message.id), eq(outreachMessages.status, "queued")));
    await logActivity(
      workspace.id,
      "outreach.failed",
      `Send failed for ${lead.companyName || email}: ${result.error.slice(0, 120)}`,
      { messageId: message.id, provider: result.provider },
      lead.id,
    );
    return { ok: false, error: result.error };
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
    .where(and(eq(outreachMessages.id, message.id), eq(outreachMessages.status, "queued")))
    .returning();
  if (!sent) {
    // Claim was lost (e.g. reclaimed after a crash timeout) — do not pretend otherwise.
    return { ok: false, error: "Message claim was lost before the send could be recorded." };
  }
  if (!["replied", "interested", "not_interested", "disqualified"].includes(lead.status)) {
    await db.update(leads).set({ status: "contacted", updatedAt: new Date() }).where(eq(leads.id, lead.id));
  }
  await logActivity(
    workspace.id,
    "outreach.sent",
    `Sent to ${lead.companyName || email} via ${result.provider}`,
    {
      messageId: message.id,
      providerMessageId: result.messageId,
      attachments: eligibility.attachments.map((a) => a.filename),
      warnings: eligibility.warnings,
    },
    lead.id,
  );
  return { ok: true, provider: result.provider, providerMessageId: result.messageId };
}
