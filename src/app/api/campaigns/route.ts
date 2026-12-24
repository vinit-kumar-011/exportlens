import { parseBody, route } from "@/lib/api";
import { campaignSchema, createCampaign, listCampaigns } from "@/lib/outreach-service";

export const GET = route(async ({ auth }) => listCampaigns(auth.workspaceId));
export const POST = route(async ({ req, auth }) => createCampaign(auth, await parseBody(req, campaignSchema)));
