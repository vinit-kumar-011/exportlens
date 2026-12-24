import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { randomBytes } from "crypto";
import { z } from "zod";
import { db } from "@/db";
import { leads, products, productFiles, outreachMessages, outreachCampaigns, suppressionContacts, workspaces, emailTemplates } from "@/db/schema";
import { ApiError, notFound } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { evaluateSend, DUPLICATE_WINDOW_DAYS, MAX_BATCH_SIZE, SENDABLE_LEAD_STATUSES } from "@/lib/safeguards";
import { buildFinalEmail, leadVars, renderTemplate, unsubscribeUrl } from "@/lib/templates";
import { getActiveEmailProvider } from "@/lib/email-providers";
import { storage } from "@/lib/storage";
import { recordProvider } from "@/lib/pipeline-service";
import type { Auth } from "@/lib/auth";

type Message = typeof outreachMessages.$inferSelect;

async function latestCatalogue(ws: string, productId: string | null | undefined) {
  if (!productId) return null;
  const [f] = await db.select().from(productFiles).where(and(eq(productFiles.productId, productId), eq(productFiles.workspaceId, ws), eq(productFiles.kind, "catalogue_pdf"))).orderBy(desc(productFiles.createdAt)).limit(1);
  return f ?? null;
}

const token = () => randomBytes(24).toString("hex");

export const draftSchema = z.object({
  leadId: z.string().uuid(),
  productId: z.string().uuid().nullable().optional(),
  campaignId: z.string().uuid().nullable().optional(),
  subject: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(20000),
});

export async function createDraft(auth: Auth, input: z.infer<typeof draftSchema>) {
  const ws = auth.workspaceId;
  const [lead] = await db.select().from(leads).where(and(eq(leads.id, input.leadId), eq(leads.workspaceId, ws)));
  if (!lead) throw notFound("Lead");
  if (!lead.email) throw new ApiError(400, "This lead has no email address", "no_email");
  let productId = input.productId ?? null;
  if (productId) {
    const [p] = await db.select({ id: products.id }).from(products).where(and(eq(products.id, productId), eq(products.workspaceId, ws)));
    if (!p) throw notFound("Product");
  }
  if (input.campaignId) {
    const [c] = await db.select({ id: outreachCampaigns.id }).from(outreachCampaigns).where(and(eq(outreachCampaigns.id, input.campaignId), eq(outreachCampaigns.workspaceId, ws)));
    if (!c) throw notFound("Campaign");
    productId = productId;
  }
  const file = await latestCatalogue(ws, productId);
  try {
    const [m] = await db.insert(outreachMessages).values({
      workspaceId: ws, campaignId: input.campaignId ?? null, leadId: lead.id, productId, attachmentFileId: file?.id ?? null,
      toEmail: lead.email, subject: input.subject, body: input.body, unsubscribeToken: token(),
    }).returning();
    await logActivity(db, { workspaceId: ws, userId: auth.userId, leadId: lead.id }, "outreach", "draft_saved", `Email draft saved for ${lead.companyName}`, { messageId: m.id });
    return m;
  } catch (e) {
    if ((e as { code?: string }).code === "23505" || /messages_campaign_lead_idx/.test(String(e))) throw new ApiError(409, "This lead already has a message in this campaign", "duplicate_message");
    throw e;
  }
}

export async function updateDraft(auth: Auth, id: string, input: { subject?: string; body?: string; productId?: string | null }) {
  const ws = auth.workspaceId;
  const [m] = await db.select().from(outreachMessages).where(and(eq(outreachMessages.id, id), eq(outreachMessages.workspaceId, ws)));
  if (!m) throw notFound("Message");
  if (m.status === "sent") throw new ApiError(409, "Sent messages cannot be edited", "already_sent");
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (input.subject !== undefined) patch.subject = input.subject;
  if (input.body !== undefined) patch.body = input.body;
  if (input.productId !== undefined) {
    patch.productId = input.productId;
    patch.attachmentFileId = (await latestCatalogue(ws, input.productId))?.id ?? null;
  }
  if (m.status === "failed") patch.status = "draft";
  const [row] = await db.update(outreachMessages).set(patch).where(eq(outreachMessages.id, id)).returning();
  return row;
}

export async function deleteDraft(auth: Auth, id: string) {
  const [m] = await db.select().from(outreachMessages).where(and(eq(outreachMessages.id, id), eq(outreachMessages.workspaceId, auth.workspaceId)));
  if (!m) throw notFound("Message");
  if (m.status === "sent") throw new ApiError(409, "Sent messages are part of the sending history and cannot be deleted", "already_sent");
  await db.delete(outreachMessages).where(eq(outreachMessages.id, id));
}

export async function isSuppressed(ws: string, email: string) {
  const [s] = await db.select({ id: suppressionContacts.id }).from(suppressionContacts).where(and(eq(suppressionContacts.workspaceId, ws), eq(suppressionContacts.email, email.toLowerCase())));
  return !!s;
}

export async function addSuppression(ws: string, email: string, reason: string) {
  await db.insert(suppressionContacts).values({ workspaceId: ws, email: email.trim().toLowerCase(), reason }).onConflictDoNothing();
}

async function loadContext(ws: string, m: Message) {
  const [lead] = await db.select().from(leads).where(eq(leads.id, m.leadId));
  const [campaign] = m.campaignId ? await db.select().from(outreachCampaigns).where(eq(outreachCampaigns.id, m.campaignId)) : [undefined];
  const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, ws));
  const startOfDay = new Date(); startOfDay.setUTCHours(0, 0, 0, 0);
  const sentToday = m.campaignId
    ? (await db.select({ c: sql<number>`count(*)::int` }).from(outreachMessages).where(and(eq(outreachMessages.campaignId, m.campaignId), eq(outreachMessages.status, "sent"), gte(outreachMessages.sentAt, startOfDay))))[0].c
    : 0;
  const windowStart = new Date(Date.now() - DUPLICATE_WINDOW_DAYS * 86400000);
  const recent = (await db.select({ c: sql<number>`count(*)::int` }).from(outreachMessages).where(and(
    eq(outreachMessages.workspaceId, ws), eq(outreachMessages.status, "sent"), eq(outreachMessages.toEmail, m.toEmail), gte(outreachMessages.sentAt, windowStart), sql`${outreachMessages.id} <> ${m.id}`,
  )))[0].c;
  return { lead, campaign, workspace, sentToday, recent, suppressed: await isSuppressed(ws, m.toEmail) };
}

export async function previewMessage(auth: Auth, id: string, baseUrl: string) {
  const ws = auth.workspaceId;
  const [m] = await db.select().from(outreachMessages).where(and(eq(outreachMessages.id, id), eq(outreachMessages.workspaceId, ws)));
  if (!m) throw notFound("Message");
  const ctx = await loadContext(ws, m);
  const provider = getActiveEmailProvider();
  const check = evaluateSend({
    approved: true, providerConfigured: !!provider, senderAddressSet: !!(ctx.workspace.senderName && ctx.workspace.senderAddress),
    message: m, lead: ctx.lead, campaign: ctx.campaign, suppressed: ctx.suppressed, sentTodayInCampaign: ctx.sentToday, recentSendsToAddress: ctx.recent,
  });
  const final = buildFinalEmail(m.body, { name: ctx.workspace.senderName, company: ctx.workspace.senderCompany, address: ctx.workspace.senderAddress, replyTo: ctx.workspace.replyToEmail }, unsubscribeUrl(baseUrl, m.unsubscribeToken));
  const file = m.attachmentFileId ? (await db.select().from(productFiles).where(eq(productFiles.id, m.attachmentFileId)))[0] : null;
  return { message: m, finalBody: final, blockers: check.blockers, canSend: check.ok, provider: provider?.name ?? null, attachment: file ? { id: file.id, filename: file.filename } : null };
}

const isTransient = (e: unknown) => {
  const x = e as { transient?: boolean; code?: string; responseCode?: number };
  return !!x.transient || ["ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "ESOCKET", "EDNS"].includes(x.code ?? "") || (!!x.responseCode && x.responseCode >= 400 && x.responseCode < 500);
};

export async function sendMessage(auth: Auth, id: string, approved: boolean, baseUrl: string) {
  const ws = auth.workspaceId;
  const [m] = await db.select().from(outreachMessages).where(and(eq(outreachMessages.id, id), eq(outreachMessages.workspaceId, ws)));
  if (!m) throw notFound("Message");
  const ctx = await loadContext(ws, m);
  const provider = getActiveEmailProvider();
  const check = evaluateSend({
    approved, providerConfigured: !!provider, senderAddressSet: !!(ctx.workspace.senderName && ctx.workspace.senderAddress),
    message: m, lead: ctx.lead, campaign: ctx.campaign, suppressed: ctx.suppressed, sentTodayInCampaign: ctx.sentToday, recentSendsToAddress: ctx.recent,
  });
  if (!check.ok || !provider) throw new ApiError(422, check.blockers[0] ?? "Send blocked", "send_blocked", check.blockers);
  // Atomic claim prevents concurrent duplicate sends of the same message.
  const claimed = await db.update(outreachMessages).set({ status: "sending", attempts: sql`${outreachMessages.attempts} + 1`, updatedAt: new Date() })
    .where(and(eq(outreachMessages.id, id), inArray(outreachMessages.status, ["draft", "failed"]))).returning({ id: outreachMessages.id });
  if (!claimed.length) throw new ApiError(409, "Message is already being sent or was sent", "already_sent");
  const file = m.attachmentFileId ? (await db.select().from(productFiles).where(eq(productFiles.id, m.attachmentFileId)))[0] : null;
  let attachment: { filename: string; content: Buffer; contentType: string } | null = null;
  try {
    attachment = file ? { filename: file.filename, content: await storage.get(file.storageKey), contentType: file.mimeType } : null;
  } catch {
    await db.update(outreachMessages).set({ status: "failed", deliveryStatus: "failed", error: "Catalogue attachment could not be read from storage", updatedAt: new Date() }).where(eq(outreachMessages.id, id));
    throw new ApiError(500, "Catalogue attachment could not be read from storage. Re-upload the PDF and retry.", "attachment_missing");
  }
  const unsub = unsubscribeUrl(baseUrl, m.unsubscribeToken);
  const text = buildFinalEmail(m.body, { name: ctx.workspace.senderName, company: ctx.workspace.senderCompany, address: ctx.workspace.senderAddress, replyTo: ctx.workspace.replyToEmail }, unsub);
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const out = await provider.send({ to: m.toEmail, subject: m.subject, text, replyTo: ctx.workspace.replyToEmail, unsubscribeUrl: unsub, attachment });
      await db.update(outreachMessages).set({ status: "sent", deliveryStatus: "accepted", provider: provider.key, providerMessageId: out.messageId ?? null, sentAt: new Date(), error: null, updatedAt: new Date() }).where(eq(outreachMessages.id, id));
      if (ctx.lead.status === "qualified") await db.update(leads).set({ status: "contacted", updatedAt: new Date() }).where(eq(leads.id, ctx.lead.id));
      await recordProvider(ws, provider.key, true);
      await logActivity(db, { workspaceId: ws, userId: auth.userId, leadId: ctx.lead.id }, "outreach", "sent", `Email accepted by ${provider.name} for ${ctx.lead.companyName}`, { messageId: id });
      return { id, status: "sent", deliveryStatus: "accepted", provider: provider.key };
    } catch (e) {
      lastErr = e;
      if (!isTransient(e) || attempt === 2) break;
      await new Promise((r) => setTimeout(r, 800 * 2 ** attempt));
    }
  }
  const msg = (lastErr as Error)?.message ?? "Send failed";
  await db.update(outreachMessages).set({ status: "failed", deliveryStatus: "failed", error: msg.slice(0, 500), provider: provider.key, updatedAt: new Date() }).where(eq(outreachMessages.id, id));
  await recordProvider(ws, provider.key, false, msg);
  await logActivity(db, { workspaceId: ws, userId: auth.userId, leadId: ctx.lead.id }, "outreach", "failed", `Send failed for ${ctx.lead.companyName}: ${msg}`, { messageId: id });
  throw new ApiError(502, `Sending failed: ${msg}`, "send_failed");
}

export async function markSentManually(auth: Auth, id: string) {
  const ws = auth.workspaceId;
  const [m] = await db.select().from(outreachMessages).where(and(eq(outreachMessages.id, id), eq(outreachMessages.workspaceId, ws)));
  if (!m) throw notFound("Message");
  if (m.status === "sent") throw new ApiError(409, "Message already marked as sent", "already_sent");
  if (await isSuppressed(ws, m.toEmail)) throw new ApiError(422, "Recipient is on the suppression list", "send_blocked");
  await db.update(outreachMessages).set({ status: "sent", provider: "manual", deliveryStatus: "manual_unconfirmed", sentAt: new Date(), updatedAt: new Date() }).where(eq(outreachMessages.id, id));
  const [lead] = await db.select().from(leads).where(eq(leads.id, m.leadId));
  if (lead.status === "qualified") await db.update(leads).set({ status: "contacted", updatedAt: new Date() }).where(eq(leads.id, lead.id));
  await logActivity(db, { workspaceId: ws, userId: auth.userId, leadId: lead.id }, "outreach", "marked_sent", `Marked as sent manually (sent outside the app) for ${lead.companyName}`, { messageId: id });
}

export async function logReply(auth: Auth, id: string) {
  const ws = auth.workspaceId;
  const [m] = await db.select().from(outreachMessages).where(and(eq(outreachMessages.id, id), eq(outreachMessages.workspaceId, ws)));
  if (!m) throw notFound("Message");
  if (m.status !== "sent") throw new ApiError(409, "Only sent messages can have replies", "not_sent");
  await db.update(outreachMessages).set({ repliedAt: new Date(), updatedAt: new Date() }).where(eq(outreachMessages.id, id));
  await db.update(leads).set({ status: "replied", updatedAt: new Date() }).where(and(eq(leads.id, m.leadId), inArray(leads.status, ["qualified", "contacted"])));
  await logActivity(db, { workspaceId: ws, userId: auth.userId, leadId: m.leadId }, "outreach", "reply_logged", "Reply logged by user (automatic reply tracking is not enabled)", { messageId: id });
}

export async function listMessages(ws: string, f: { campaignId?: string; leadId?: string; status?: string }) {
  const rows = await db.select({
    m: outreachMessages, companyName: leads.companyName, contactName: leads.contactName, leadStatus: leads.status, productName: products.name,
  }).from(outreachMessages).innerJoin(leads, eq(leads.id, outreachMessages.leadId)).leftJoin(products, eq(products.id, outreachMessages.productId))
    .where(and(
      eq(outreachMessages.workspaceId, ws),
      f.campaignId ? eq(outreachMessages.campaignId, f.campaignId) : undefined,
      f.leadId ? eq(outreachMessages.leadId, f.leadId) : undefined,
      f.status ? eq(outreachMessages.status, f.status) : undefined,
    )).orderBy(desc(outreachMessages.createdAt)).limit(300);
  return rows.map((r) => ({ ...r.m, unsubscribeToken: undefined, companyName: r.companyName, contactName: r.contactName, leadStatus: r.leadStatus, productName: r.productName }));
}

// ---- Campaigns ----
export const campaignSchema = z.object({
  name: z.string().trim().min(1).max(150),
  productId: z.string().uuid().nullable().optional(),
  subject: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(20000),
  dailyLimit: z.coerce.number().int().min(1).max(100).default(20),
});

export async function createCampaign(auth: Auth, input: z.infer<typeof campaignSchema>) {
  if (input.productId) {
    const [p] = await db.select({ id: products.id }).from(products).where(and(eq(products.id, input.productId), eq(products.workspaceId, auth.workspaceId)));
    if (!p) throw notFound("Product");
  }
  const [c] = await db.insert(outreachCampaigns).values({ workspaceId: auth.workspaceId, name: input.name, productId: input.productId ?? null, subject: input.subject, body: input.body, dailyLimit: input.dailyLimit }).returning();
  await logActivity(db, { workspaceId: auth.workspaceId, userId: auth.userId }, "campaign", "created", `Campaign created: ${c.name}`, { campaignId: c.id });
  return c;
}

export async function generateCampaignDrafts(auth: Auth, campaignId: string, leadIds: string[]) {
  const ws = auth.workspaceId;
  const [c] = await db.select().from(outreachCampaigns).where(and(eq(outreachCampaigns.id, campaignId), eq(outreachCampaigns.workspaceId, ws)));
  if (!c) throw notFound("Campaign");
  const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, ws));
  const [product] = c.productId ? await db.select().from(products).where(eq(products.id, c.productId)) : [null];
  const ls = await db.select().from(leads).where(and(eq(leads.workspaceId, ws), inArray(leads.id, leadIds)));
  const existing = new Set((await db.select({ l: outreachMessages.leadId }).from(outreachMessages).where(eq(outreachMessages.campaignId, campaignId))).map((r) => r.l));
  const file = await latestCatalogue(ws, c.productId);
  const created: string[] = [];
  const skipped: { leadId: string; company: string; reason: string }[] = [];
  for (const l of ls) {
    const skip = (reason: string) => skipped.push({ leadId: l.id, company: l.companyName, reason });
    if (!l.email) { skip("No email address"); continue; }
    if (!SENDABLE_LEAD_STATUSES.includes(l.status)) { skip("Lead is not approved as Qualified"); continue; }
    if (existing.has(l.id)) { skip("Already has a message in this campaign"); continue; }
    if (await isSuppressed(ws, l.email)) { skip("On suppression list"); continue; }
    const vars = leadVars(l, product ?? null, workspace.senderName);
    const subject = renderTemplate(c.subject, vars).text;
    const body = renderTemplate(c.body, vars).text;
    await db.insert(outreachMessages).values({ workspaceId: ws, campaignId, leadId: l.id, productId: c.productId, attachmentFileId: file?.id ?? null, toEmail: l.email, subject, body, unsubscribeToken: token() });
    created.push(l.id);
  }
  if (created.length) await logActivity(db, { workspaceId: ws, userId: auth.userId }, "campaign", "drafts_generated", `Generated ${created.length} draft(s) for campaign ${c.name}`, { campaignId });
  return { created: created.length, skipped };
}

export async function sendCampaignBatch(auth: Auth, campaignId: string, messageIds: string[] | undefined, approved: boolean, baseUrl: string) {
  const ws = auth.workspaceId;
  if (!approved) throw new ApiError(422, "Sending requires explicit user approval", "send_blocked");
  const [c] = await db.select().from(outreachCampaigns).where(and(eq(outreachCampaigns.id, campaignId), eq(outreachCampaigns.workspaceId, ws)));
  if (!c) throw notFound("Campaign");
  if (c.status === "paused") throw new ApiError(422, "Campaign is paused. Resume it to send.", "send_blocked");
  let msgs = await db.select().from(outreachMessages).where(and(eq(outreachMessages.campaignId, campaignId), inArray(outreachMessages.status, ["draft", "failed"]))).orderBy(asc(outreachMessages.createdAt));
  if (messageIds?.length) msgs = msgs.filter((m) => messageIds.includes(m.id));
  msgs = msgs.slice(0, MAX_BATCH_SIZE);
  if (!msgs.length) throw new ApiError(400, "No unsent drafts to send");
  if (c.status === "draft") await db.update(outreachCampaigns).set({ status: "active", updatedAt: new Date() }).where(eq(outreachCampaigns.id, campaignId));
  const results: { id: string; ok: boolean; error?: string }[] = [];
  for (const m of msgs) {
    try {
      await sendMessage(auth, m.id, true, baseUrl);
      results.push({ id: m.id, ok: true });
    } catch (e) {
      const err = e as ApiError;
      results.push({ id: m.id, ok: false, error: err.message });
      if (err.code === "send_blocked" && /provider|Daily sending limit|paused/i.test(err.message)) break;
    }
    await new Promise((r) => setTimeout(r, 400)); // pacing between sends
  }
  const remaining = (await db.select({ c: sql<number>`count(*)::int` }).from(outreachMessages).where(and(eq(outreachMessages.campaignId, campaignId), inArray(outreachMessages.status, ["draft", "failed"]))))[0].c;
  if (!remaining) await db.update(outreachCampaigns).set({ status: "completed", updatedAt: new Date() }).where(eq(outreachCampaigns.id, campaignId));
  return { attempted: results.length, sent: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results };
}

export async function setCampaignStatus(auth: Auth, id: string, status: "active" | "paused" | "completed") {
  const [c] = await db.update(outreachCampaigns).set({ status, updatedAt: new Date() }).where(and(eq(outreachCampaigns.id, id), eq(outreachCampaigns.workspaceId, auth.workspaceId))).returning();
  if (!c) throw notFound("Campaign");
  await logActivity(db, { workspaceId: auth.workspaceId, userId: auth.userId }, "campaign", status, `Campaign ${c.name} ${status === "paused" ? "paused" : status === "active" ? "resumed" : "marked completed"}`, { campaignId: id });
  return c;
}

export async function listCampaigns(ws: string) {
  const cs = await db.select().from(outreachCampaigns).where(eq(outreachCampaigns.workspaceId, ws)).orderBy(desc(outreachCampaigns.createdAt));
  const stats = await db.select({
    campaignId: outreachMessages.campaignId,
    total: sql<number>`count(*)::int`,
    drafts: sql<number>`count(*) filter (where ${outreachMessages.status} = 'draft')::int`,
    sent: sql<number>`count(*) filter (where ${outreachMessages.status} = 'sent')::int`,
    failed: sql<number>`count(*) filter (where ${outreachMessages.status} = 'failed')::int`,
    replied: sql<number>`count(*) filter (where ${outreachMessages.repliedAt} is not null)::int`,
  }).from(outreachMessages).where(eq(outreachMessages.workspaceId, ws)).groupBy(outreachMessages.campaignId);
  return cs.map((c) => ({ ...c, stats: stats.find((s) => s.campaignId === c.id) ?? { total: 0, drafts: 0, sent: 0, failed: 0, replied: 0 } }));
}

export async function unsubscribeByToken(tokenValue: string) {
  const [m] = await db.select().from(outreachMessages).where(eq(outreachMessages.unsubscribeToken, tokenValue));
  if (!m) throw notFound("Unsubscribe link");
  await addSuppression(m.workspaceId, m.toEmail, "unsubscribed");
  await logActivity(db, { workspaceId: m.workspaceId, leadId: m.leadId }, "outreach", "unsubscribed", `${m.toEmail} unsubscribed via link`);
  return { email: m.toEmail.replace(/^(.).*(@.*)$/, "$1***$2") };
}

export async function ensureDefaultTemplates(ws: string, defaults: { name: string; subject: string; body: string }[]) {
  const [{ c }] = await db.select({ c: sql<number>`count(*)::int` }).from(emailTemplates).where(eq(emailTemplates.workspaceId, ws));
  if (c === 0) await db.insert(emailTemplates).values(defaults.map((d) => ({ ...d, workspaceId: ws })));
}
