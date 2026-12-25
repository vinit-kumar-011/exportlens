import { eq, and } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { aiClassifications, leads, type ClassificationType } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { logActivity } from "@/lib/activity";

const reviewSchema = z.object({
  status: z.enum(["approved", "overridden"]),
  overrideType: z.enum(["B2B", "INDIVIDUAL", "POTENTIAL_BUSINESS", "UNCERTAIN"]).optional(),
});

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

  if (input.status === "approved" && row.buyerType === "B2B") {
    await db.update(leads).set({ status: "qualified" }).where(eq(leads.id, row.leadId));
  }
  if (input.status === "overridden" && input.overrideType) {
    await db.update(leads)
      .set({ status: input.overrideType === "B2B" ? "qualified" : "disqualified" })
      .where(eq(leads.id, row.leadId));
  }
  await logActivity(auth.workspace.id, "ai.review", `${input.status} classification for lead`, { classificationId: row.id }, row.leadId);
  return row;
});
