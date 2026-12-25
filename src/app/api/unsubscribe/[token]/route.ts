import { eq, and } from "drizzle-orm";
import { db } from "@/db";
import { suppressionContacts, leads } from "@/db/schema";
import { ApiError, route } from "@/lib/api";
import { parseUnsubscribeToken } from "@/lib/safeguards";
import { logActivity } from "@/lib/activity";

/** GET /api/unsubscribe/[token] — resolve who the link belongs to (public, token-authenticated). */
export const GET = route(async ({ params }) => {
  const payload = await parseUnsubscribeToken(params.token);
  if (!payload) throw new ApiError(400, "Invalid unsubscribe token", "bad_token");
  const [lead] = await db
    .select({ id: leads.id, email: leads.email, companyName: leads.companyName })
    .from(leads)
    .where(and(eq(leads.id, payload.leadId), eq(leads.workspaceId, payload.workspaceId)))
    .limit(1);
  if (!lead) throw new ApiError(404, "Subscription not found", "not_found");
  const [existing] = await db
    .select({ id: suppressionContacts.id })
    .from(suppressionContacts)
    .where(and(
      eq(suppressionContacts.workspaceId, payload.workspaceId),
      eq(suppressionContacts.email, lead.email || ""),
    ))
    .limit(1);
  return { email: lead.email, company: lead.companyName, alreadyUnsubscribed: !!existing };
}, { public: true });

/** POST /api/unsubscribe/[token] — add to suppression list (public, token-authenticated). */
export const POST = route(async ({ params }) => {
  const payload = await parseUnsubscribeToken(params.token);
  if (!payload) throw new ApiError(400, "Invalid unsubscribe token", "bad_token");
  const [lead] = await db
    .select()
    .from(leads)
    .where(and(eq(leads.id, payload.leadId), eq(leads.workspaceId, payload.workspaceId)))
    .limit(1);
  if (!lead || !lead.email) throw new ApiError(404, "Subscription not found", "not_found");

  await db
    .insert(suppressionContacts)
    .values({ workspaceId: payload.workspaceId, email: lead.email, reason: "unsubscribe" })
    .onConflictDoNothing();
  await logActivity(payload.workspaceId, "suppression.unsubscribe", `${lead.email} unsubscribed`, {}, lead.id);
  return { ok: true };
}, { public: true });
