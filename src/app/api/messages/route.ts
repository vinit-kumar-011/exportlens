import { z } from "zod";
import { parseBody, parseQuery, route } from "@/lib/api";
import { createDraft, draftSchema, listMessages } from "@/lib/outreach-service";

const q = z.object({ campaignId: z.string().uuid().optional(), leadId: z.string().uuid().optional(), status: z.string().optional() });
export const GET = route(async ({ req, auth }) => listMessages(auth.workspaceId, parseQuery(req, q)));
export const POST = route(async ({ req, auth }) => createDraft(auth, await parseBody(req, draftSchema)));
