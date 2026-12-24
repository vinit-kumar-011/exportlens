import { parseBody, route } from "@/lib/api";
import { deleteLeads, getLeadDetail, leadPatchSchema, updateLead } from "@/lib/lead-service";

export const GET = route<{ id: string }>(async ({ auth, params }) => getLeadDetail(auth.workspaceId, params.id));
export const PATCH = route<{ id: string }>(async ({ req, auth, params }) => updateLead(auth, params.id, await parseBody(req, leadPatchSchema)));
export const DELETE = route<{ id: string }>(async ({ auth, params }) => ({ deleted: await deleteLeads(auth, [params.id]) }));
