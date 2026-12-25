import { eq, and } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { aiClassifications, leads, type ClassificationType, type LeadStatus } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { leadStatusForEffectiveType } from "@/lib/classification";

const reviewSchema = z.object({
  status: z.enum(["approved", "overridden"]),
  overrideType: z.enum(["B2B", "INDIVIDUAL", "POTENTIAL_BUSINESS", "UNCERTAIN"]).optional(),
});

/** Statuses that represent real engagement; a classification review must not rewind them. */
const ENGAGED_STATUSES = new Set<LeadStatus>(["contacted", "replied", "interested"]);

/** POST /api/classification/[id]/review — human review / manual override. */
export const POST = route(async ({ req, params, auth }) => {
  const input = await parseBody(req, reviewSchema);
  if (input.status === "overridden" && !input.overrideType) {
    throw new ApiError(400, "overrideType required when overriding", "validation");
  }
  const [row] = await db
    .update(aiClassifications)
    .set({
      status: input.status,
      overrideType: input.overrideType as ClassificationType | undefined,
      reviewedAt: new Date(),
    })
    .where(and(eq(aiClassifications.id, params.id), eq(aiClassifications.workspaceId, auth.workspace.id)))
    .returning();
  if (!row) throw new ApiError(404, "Classification not found", "not_found");

  const effectiveType = (input.status === "overridden" ? input.overrideType : row.buyerType) as ClassificationType;
  const [lead] = await db
    .select({ status: leads.status })
    .from(leads)
    .where(eq(leads.id, row.leadId))
    .limit(1);
  if (lead && !ENGAGED_STATUSES.has(lead.status)) {
    await db
      .update(leads)
      .set({ status: leadStatusForEffectiveType(effectiveType) })
      .where(eq(leads.id, row.leadId));
  }
  await logActivity(
    auth.workspace.id,
    "ai.review",
    `${input.status} classification (${effectiveType}) for lead`,
    { classificationId: row.id, effectiveType },
    row.leadId,
  );
  return row;
});
