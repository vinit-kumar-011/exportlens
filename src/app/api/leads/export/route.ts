import { eq, and, sql, desc } from "drizzle-orm";
import { db } from "@/db";
import { leads } from "@/db/schema";
import { route } from "@/lib/api";
import { domainOf, companyLocationKey } from "@/lib/leads-core";
import { normalizeEmail } from "@/lib/email-syntax";

/** GET /api/leads/export → CSV download of the workspace's leads. */
export const GET = route(async ({ req, auth }) => {
  const url = new URL(req.url);
  const status = url.searchParams.get("status") || undefined;
  const conds = [eq(leads.workspaceId, auth.workspace.id)];
  if (status) conds.push(eq(leads.status, status as never));

  const rows = await db.select().from(leads).where(and(...conds)).orderBy(desc(leads.createdAt)).limit(10_000);

  const cols = [
    "companyName", "contactName", "jobTitle", "website", "email", "phone",
    "country", "state", "city", "productInterest", "buyerCategory",
    "sourcePlatform", "sourceUrl", "status", "origin", "isDemo", "notes", "discoveredAt",
  ] as const;

  const esc = (v: unknown) => {
    const s = v == null ? "" : v instanceof Date ? v.toISOString() : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => esc((r as Record<string, unknown>)[c])).join(","))].join("\n");

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="leads-export-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
});

/** Helper used by duplicate groups — exported for reuse in the duplicates route. */
export async function loadLeadKeys(workspaceId: string) {
  const rows = await db.select().from(leads).where(eq(leads.workspaceId, workspaceId));
  return rows.map((l) => ({
    id: l.id,
    email: normalizeEmail(l.email || ""),
    domain: domainOf(l.website),
    loc: companyLocationKey(l),
    lead: l,
  }));
}
