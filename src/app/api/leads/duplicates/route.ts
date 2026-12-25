import { eq, and, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { leads } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { companyLocationKey, domainOf } from "@/lib/leads-core";
import { normalizeEmail } from "@/lib/email-syntax";
import { logActivity } from "@/lib/activity";
import { mergeDuplicateLeads } from "@/lib/lead-merge";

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

/**
 * POST /api/leads/duplicates — data-preserving merge (see lib/lead-merge.ts):
 * history is reassigned to the surviving lead in one transaction; only the
 * duplicate lead rows themselves are deleted.
 */
export const POST = route(async ({ req, auth }) => {
  const { keepId, mergeIds } = await parseBody(req, mergeSchema);
  const { mergedIds, reassigned } = await mergeDuplicateLeads({ workspaceId: auth.workspace.id, keepId, mergeIds });
  await logActivity(
    auth.workspace.id,
    "lead.merged",
    `Merged ${mergedIds.length} duplicate(s) into ${keepId} (history preserved: ${JSON.stringify(reassigned)})`,
    { mergedIds, ...reassigned },
    keepId,
  );
  return { kept: keepId, merged: mergedIds, reassigned };
});
