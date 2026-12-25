import { db } from "@/db";
import { activityLogs } from "@/db/schema";

export async function logActivity(
  workspaceId: string,
  kind: string,
  message: string,
  meta?: Record<string, unknown>,
  leadId?: string,
) {
  try {
    await db.insert(activityLogs).values({ workspaceId, kind, message, meta: meta ?? {}, leadId });
  } catch (e) {
    console.error("activity log failed:", (e as Error).message);
  }
}
