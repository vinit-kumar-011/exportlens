import { db } from "@/db";
import { activityLogs } from "@/db/schema";

type Executor = Pick<typeof db, "insert">;

export async function logActivity(
  e: Executor,
  a: { workspaceId: string; userId?: string | null; leadId?: string | null },
  entity: string,
  action: string,
  message: string,
  details: Record<string, unknown> = {},
) {
  await e.insert(activityLogs).values({
    workspaceId: a.workspaceId,
    userId: a.userId ?? null,
    leadId: a.leadId ?? null,
    entity,
    action,
    message,
    details,
  });
}
