import { eq, and, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { leads } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { companyLocationKey, domainOf } from "@/lib/leads-core";
import { normalizeEmail } from "@/lib/email-syntax";
import { logActivity } from "@/lib/activity";

/**
 * GET  → duplicate groups (pairs/groups sharing email, domain, or company+location)
 * POST → merge: keep `keepId`, fold `mergeIds` into it.
 */
export const GET = route(async ({ auth }) => {
  const rows = await db.select().from(leads).where(eq(leads.workspaceId, auth.workspace.id));

  type Key = { id: string };
  const byEmail = new Map<string, string[]>();
  const byDomain = new Map<string, string[]>();
  const byLoc = new Map<string, string[]>();

  for (const l of rows) {
    const e = normalizeEmail(l.email || "");
    if (e) byEmail.set(e, [...(byEmail.get(e) || []), l.id]);
    const d = domainOf(l.website);
    if (d) byDomain.set(d, [...(byDomain.get(d) || []), l.id]);
    if (l.companyName) {
      const loc = companyLocationKey(l);
      byLoc.set(loc, [...(byLoc.get(loc) || []), l.id]);
    }
  }

  // Union-find over shared ids so overlapping keys form single groups.
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    if (parent.get(x) !== x) parent.set(x, find(parent.get(x)!));
    return parent.get(x)!;
  };
  const union = (a: string, b: string) => parent.set(find(a), find(b));
  rows.forEach((l) => parent.set(l.id, l.id));
  for (const map of [byEmail, byDomain, byLoc]) {
    for (const ids of map.values()) {
      for (let i = 1; i < ids.length; i++) union(ids[0], ids[i]);
    }
  }

  const groupsMap = new Map<string, typeof rows>();
  for (const l of rows) {
    const root = find(l.id);
    groupsMap.set(root, [...(groupsMap.get(root) || []), l]);
  }

  const groups = [...groupsMap.values()]
    .filter((g) => g.length > 1)
    .map((g) => ({
      leads: g,
      reasons: reasonsFor(g),
    }));

  return { groups, totalLeads: rows.length };
});

function reasonsFor(group: (typeof leads.$inferSelect)[]): string[] {
  const reasons = new Set<string>();
  const emails = group.map((l) => normalizeEmail(l.email || "")).filter(Boolean);
  if (new Set(emails).size < emails.length) reasons.add("email");
  const domains = group.map((l) => domainOf(l.website)).filter(Boolean);
  if (new Set(domains).size < domains.length) reasons.add("domain");
  const locs = group.map((l) => (l.companyName ? companyLocationKey(l) : ""));
  if (new Set(locs).size < locs.length) reasons.add("company_location");
  return [...reasons];
}

const mergeSchema = z.object({
  keepId: z.string().uuid(),
  mergeIds: z.array(z.string().uuid()).min(1),
});

export const POST = route(async ({ req, auth }) => {
  const { keepId, mergeIds } = await parseBody(req, mergeSchema);
  const all = await db
    .select()
    .from(leads)
    .where(and(eq(leads.workspaceId, auth.workspace.id), inArray(leads.id, [keepId, ...mergeIds])));
  const keep = all.find((l) => l.id === keepId);
  if (!keep) throw new ApiError(404, "Merge target not found", "not_found");

  const mergedIds = mergeIds.filter((id) => all.some((l) => l.id === id));
  if (!mergedIds.length) throw new ApiError(400, "No mergeable leads found", "validation");

  // Fill empty fields on the kept lead from the merged ones, concatenate notes.
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  const fill = ["contactName", "jobTitle", "website", "email", "phone", "country", "state", "city", "productInterest", "buyerCategory", "sourceUrl"] as const;
  for (const m of all.filter((l) => mergedIds.includes(l.id))) {
    for (const f of fill) {
      if (!keep[f] && m[f]) patch[f] = m[f];
    }
  }
  const notes = [keep.notes, ...all.filter((l) => mergedIds.includes(l.id)).map((l) => l.notes)]
    .filter(Boolean)
    .join("\n--- merged ---\n");
  if (notes) patch.notes = notes;

  await db.transaction(async (tx) => {
    if (Object.keys(patch).length > 1) {
      await tx.update(leads).set(patch).where(eq(leads.id, keepId));
    }
    await tx.delete(leads).where(inArray(leads.id, mergedIds));
  });

  await logActivity(auth.workspace.id, "lead.merged", `Merged ${mergedIds.length} duplicate(s) into ${keep.companyName || keep.email || keep.id}`, { mergedIds }, keepId);
  return { kept: keepId, merged: mergedIds };
});
