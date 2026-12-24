import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { emailVerifications, leads } from "@/db/schema";
import { parseQuery, route } from "@/lib/api";

const q = z.object({ status: z.string().optional(), limit: z.coerce.number().int().min(1).max(500).default(200) });

export const GET = route(async ({ req, auth }) => {
  const f = parseQuery(req, q);
  const rows = await db.select({
    v: emailVerifications, companyName: leads.companyName, contactName: leads.contactName, isDemo: leads.isDemo,
  }).from(emailVerifications).innerJoin(leads, eq(leads.id, emailVerifications.leadId))
    .where(and(eq(emailVerifications.workspaceId, auth.workspaceId), f.status ? eq(emailVerifications.status, f.status) : undefined))
    .orderBy(desc(emailVerifications.checkedAt)).limit(f.limit);
  return rows.map((r) => ({ ...r.v, companyName: r.companyName, contactName: r.contactName, isDemo: r.isDemo }));
});
