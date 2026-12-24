import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { findDuplicateGroups, mergeLeads } from "@/lib/lead-service";

export const GET = route(async ({ auth }) => ({ groups: await findDuplicateGroups(auth.workspaceId) }));

const schema = z.object({ keepId: z.string().uuid(), mergeIds: z.array(z.string().uuid()).min(1).max(50) });
export const POST = route(async ({ req, auth }) => {
  const b = await parseBody(req, schema);
  return mergeLeads(auth, b.keepId, b.mergeIds);
});
