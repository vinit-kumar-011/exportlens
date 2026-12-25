/**
 * Data-preserving duplicate-lead merge.
 *
 * Deleting a lead would cascade away its verification history, classifications
 * and outreach messages (and null its activity-log links). Instead, inside one
 * transaction we REASSIGN all history to the surviving lead first:
 *  - email_verifications / ai_classifications / activity_logs → leadId = keep
 *  - lead_products → copied to keep (conflicts ignored), then removed
 *  - outreach_messages → reassigned, except where keep already has a message
 *    in the same campaign (unique index): those keep their full history but
 *    are detached from the campaign (campaignId = null) — nothing is deleted
 * Only then are the duplicate lead rows themselves deleted.
 */
import { eq, and, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  leads, emailVerifications, aiClassifications, outreachMessages, leadProducts, activityLogs,
} from "@/db/schema";
import { ApiError } from "@/lib/api";

const FILL_FIELDS = [
  "contactName", "jobTitle", "website", "email", "phone", "country", "state",
  "city", "productInterest", "buyerCategory", "sourceUrl", "sourcePlatform",
] as const;

export type MergeSummary = {
  verifications: number;
  classifications: number;
  activityLogs: number;
  productsCopied: number;
  messagesReassigned: number;
  messagesDetachedFromCampaign: number;
};

export async function mergeDuplicateLeads(args: {
  workspaceId: string;
  keepId: string;
  mergeIds: string[];
}): Promise<{ mergedIds: string[]; reassigned: MergeSummary }> {
  const { workspaceId, keepId } = args;
  const mergeIds = [...new Set(args.mergeIds)].filter((id) => id !== keepId);
  if (!mergeIds.length) {
    throw new ApiError(400, "mergeIds must contain at least one lead other than keepId", "validation");
  }

  return db.transaction(async (tx) => {
    const all = await tx
      .select()
      .from(leads)
      .where(and(eq(leads.workspaceId, workspaceId), inArray(leads.id, [keepId, ...mergeIds])))
      .for("update");
    const keep = all.find((l) => l.id === keepId);
    if (!keep) throw new ApiError(404, "Merge target not found", "not_found");
    const mergedRows = all.filter((l) => mergeIds.includes(l.id));
    if (!mergedRows.length) throw new ApiError(400, "No mergeable leads found in this workspace", "validation");
    const mergedIds = mergedRows.map((l) => l.id);

    // 1) Fill empty fields on the kept lead; concatenate notes with provenance.
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    for (const m of mergedRows) {
      for (const f of FILL_FIELDS) {
        if (!keep[f] && m[f]) patch[f] = m[f];
      }
    }
    const notes = [
      keep.notes,
      ...mergedRows.map((m) => (m.notes ? `[merged from lead ${m.id}]\n${m.notes}` : null)),
    ].filter(Boolean).join("\n--- merged ---\n");
    if (notes && notes !== keep.notes) patch.notes = notes;
    if (Object.keys(patch).length > 1) {
      await tx.update(leads).set(patch).where(eq(leads.id, keepId));
    }

    // 2) Reassign history (nothing cascades).
    const verifications = await tx
      .update(emailVerifications)
      .set({ leadId: keepId })
      .where(inArray(emailVerifications.leadId, mergedIds))
      .returning({ id: emailVerifications.id });
    const classifications = await tx
      .update(aiClassifications)
      .set({ leadId: keepId })
      .where(inArray(aiClassifications.leadId, mergedIds))
      .returning({ id: aiClassifications.id });
    const activities = await tx
      .update(activityLogs)
      .set({ leadId: keepId })
      .where(inArray(activityLogs.leadId, mergedIds))
      .returning({ id: activityLogs.id });

    // 3) Product associations: copy to keep (idempotent), then drop the merged rows.
    const associations = await tx
      .select()
      .from(leadProducts)
      .where(inArray(leadProducts.leadId, mergedIds));
    let productsCopied = 0;
    for (const a of associations) {
      const inserted = await tx
        .insert(leadProducts)
        .values({ leadId: keepId, productId: a.productId })
        .onConflictDoNothing()
        .returning({ productId: leadProducts.productId });
      productsCopied += inserted.length;
    }
    if (associations.length) {
      await tx.delete(leadProducts).where(inArray(leadProducts.leadId, mergedIds));
    }

    // 4) Messages: reassign; detach on (campaignId, leadId) unique conflicts rather than deleting history.
    const mergedMessages = await tx
      .select({ id: outreachMessages.id, campaignId: outreachMessages.campaignId })
      .from(outreachMessages)
      .where(inArray(outreachMessages.leadId, mergedIds));
    const keepMessages = await tx
      .select({ campaignId: outreachMessages.campaignId })
      .from(outreachMessages)
      .where(eq(outreachMessages.leadId, keepId));
    const keepCampaignIds = new Set(keepMessages.map((m) => m.campaignId).filter(Boolean));
    let messagesReassigned = 0;
    let messagesDetached = 0;
    for (const m of mergedMessages) {
      if (m.campaignId && keepCampaignIds.has(m.campaignId)) {
        // Detach from the campaign AND reassign to the survivor — leaving
        // leadId on the duplicate would cascade-delete it with the lead row.
        await tx.update(outreachMessages).set({ leadId: keepId, campaignId: null }).where(eq(outreachMessages.id, m.id));
        messagesDetached += 1;
      } else {
        await tx.update(outreachMessages).set({ leadId: keepId }).where(eq(outreachMessages.id, m.id));
        messagesReassigned += 1;
        if (m.campaignId) keepCampaignIds.add(m.campaignId);
      }
    }

    // 5) Only now remove the duplicate lead rows.
    await tx.delete(leads).where(inArray(leads.id, mergedIds));

    return {
      mergedIds,
      reassigned: {
        verifications: verifications.length,
        classifications: classifications.length,
        activityLogs: activities.length,
        productsCopied,
        messagesReassigned,
        messagesDetachedFromCampaign: messagesDetached,
      },
    };
  });
}
