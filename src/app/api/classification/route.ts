import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { aiClassifications, leads } from "@/db/schema";
import { route } from "@/lib/api";

export const GET = route(async ({ auth }) => {
  const rows = await db.select({ c: aiClassifications, companyName: leads.companyName, isDemo: leads.isDemo })
    .from(aiClassifications).innerJoin(leads, eq(leads.id, aiClassifications.leadId))
    .where(eq(aiClassifications.workspaceId, auth.workspaceId)).orderBy(desc(aiClassifications.createdAt)).limit(200);
  return rows.map((r) => ({ ...r.c, companyName: r.companyName, isDemo: r.isDemo }));
});
