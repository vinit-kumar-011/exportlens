import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { activityLogs, leads, outreachMessages, emailVerifications } from "@/db/schema";
import { route } from "@/lib/api";

/** GET /api/notifications — recent activity + attention counts for the top bar. */
export const GET = route(async ({ auth }) => {
  const [activity, pendingClass, drafts] = await Promise.all([
    db.select().from(activityLogs)
      .where(eq(activityLogs.workspaceId, auth.workspace.id))
      .orderBy(sql`${activityLogs.createdAt} DESC`)
      .limit(15),
    db.select({ c: sql<number>`count(*)::int` }).from(leads)
      .where(sql`${leads.workspaceId} = ${auth.workspace.id} AND ${leads.status} IN ('needs_review','pending_classification')`),
    db.select({ c: sql<number>`count(*)::int` }).from(outreachMessages)
      .where(sql`${outreachMessages.workspaceId} = ${auth.workspace.id} AND ${outreachMessages.status} = 'draft'`),
  ]);

  return {
    activity,
    counts: {
      needsAttention: (pendingClass[0]?.c || 0) + (drafts[0]?.c || 0),
      pendingClassification: pendingClass[0]?.c || 0,
      drafts: drafts[0]?.c || 0,
    },
  };
});
