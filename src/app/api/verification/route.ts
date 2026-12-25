import { eq, and, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { leads, emailVerifications } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { verifyEmail } from "@/lib/email-validation";
import { logActivity } from "@/lib/activity";

const runSchema = z.object({
  leadIds: z.array(z.string().uuid()).min(1).max(200).optional(),
  allPending: z.boolean().optional(),
});

/**
 * POST /api/verification — run verification for selected leads or all pending.
 * Each result is stored with provider, level and details.
 */
export const POST = route(async ({ req, auth }) => {
  const input = await parseBody(req, runSchema);

  let targets: (typeof leads.$inferSelect)[] = [];
  if (input.leadIds?.length) {
    targets = await db
      .select()
      .from(leads)
      .where(and(inArray(leads.id, input.leadIds), eq(leads.workspaceId, auth.workspace.id)));
    if (!targets.length) throw new ApiError(404, "No matching leads", "not_found");
  } else if (input.allPending) {
    // Leads without any verification record
    targets = await db
      .select()
      .from(leads)
      .where(and(
        eq(leads.workspaceId, auth.workspace.id),
        sql`exists (select 1 from ${emailVerifications} v where v.lead_id = ${leads.id}) = false`,
      ))
      .limit(200);
  } else {
    throw new ApiError(400, "Provide leadIds or allPending", "validation");
  }

  const results: { leadId: string; email: string; status: string; provider: string; level: string }[] = [];
  for (const lead of targets) {
    if (!lead.email) {
      results.push({ leadId: lead.id, email: "", status: "skipped", provider: "-", level: "-" });
      continue;
    }
    const v = await verifyEmail(lead.email);
    await db.insert(emailVerifications).values({
      workspaceId: auth.workspace.id,
      leadId: lead.id,
      email: lead.email,
      status: v.status,
      provider: v.provider,
      level: v.level,
      details: v.details,
    });
    if (lead.status === "newly_discovered") {
      await db.update(leads).set({ status: "pending_classification" }).where(eq(leads.id, lead.id));
    }
    results.push({ leadId: lead.id, email: lead.email, status: v.status, provider: v.provider, level: v.level });
  }

  await logActivity(auth.workspace.id, "email.verified", `Verified ${results.filter((r) => r.status !== "skipped").length} email(s)`);
  return { results };
});

/** GET /api/verification — recent verification records. */
export const GET = route(async ({ req, auth }) => {
  const url = new URL(req.url);
  const limit = Math.min(200, Number(url.searchParams.get("limit") || 100));
  const items = await db
    .select()
    .from(emailVerifications)
    .where(eq(emailVerifications.workspaceId, auth.workspace.id))
    .orderBy(sql`${emailVerifications.verifiedAt} DESC`)
    .limit(limit);
  return { items };
});
