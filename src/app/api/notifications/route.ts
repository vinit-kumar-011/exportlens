import { and, eq, ilike, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { leads, outreachMessages, products } from "@/db/schema";
import { parseQuery, route } from "@/lib/api";

export const GET = route(async ({ req, auth }) => {
  const ws = auth.workspaceId;
  const { q } = parseQuery(req, z.object({ q: z.string().max(100).optional() }));
  if (q && q.length >= 2) {
    const p = `%${q.replace(/[%_]/g, "\\$&")}%`;
    const [ls, ps] = await Promise.all([
      db.select({ id: leads.id, name: leads.companyName, sub: leads.city }).from(leads).where(and(eq(leads.workspaceId, ws), or(ilike(leads.companyName, p), ilike(leads.email, p), ilike(leads.contactName, p)))).limit(6),
      db.select({ id: products.id, name: products.name, sub: products.category }).from(products).where(and(eq(products.workspaceId, ws), ilike(products.name, p))).limit(4),
    ]);
    return { leads: ls, products: ps };
  }
  const [[a], [b], [c]] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(leads).where(and(eq(leads.workspaceId, ws), eq(leads.needsReview, true))),
    db.select({ n: sql<number>`count(*)::int` }).from(outreachMessages).where(and(eq(outreachMessages.workspaceId, ws), eq(outreachMessages.status, "failed"))),
    db.select({ n: sql<number>`count(*)::int` }).from(leads).where(and(eq(leads.workspaceId, ws), eq(leads.status, "needs_review"))),
  ]);
  const items: { text: string; href: string }[] = [];
  if (a.n) items.push({ text: `${a.n} lead(s) flagged for manual review (low confidence)`, href: "/classification" });
  if (c.n) items.push({ text: `${c.n} lead(s) awaiting approval`, href: "/leads?status=needs_review" });
  if (b.n) items.push({ text: `${b.n} email(s) failed to send`, href: "/campaigns" });
  return { items };
});
