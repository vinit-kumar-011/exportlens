import { z } from "zod";
import { ApiError, parseBody, route } from "@/lib/api";
import { baseUrl } from "@/lib/http";
import { generateCampaignDrafts, sendCampaignBatch, setCampaignStatus } from "@/lib/outreach-service";
import { rateLimit } from "@/lib/rate-limit";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("generate_drafts"), leadIds: z.array(z.string().uuid()).min(1).max(200) }),
  z.object({ action: z.literal("send_batch"), messageIds: z.array(z.string().uuid()).max(25).optional(), approved: z.boolean() }),
  z.object({ action: z.enum(["pause", "resume", "complete"]) }),
]);

export const POST = route<{ id: string }>(async ({ req, auth, params }) => {
  const b = await parseBody(req, schema);
  switch (b.action) {
    case "generate_drafts": return generateCampaignDrafts(auth, params.id, b.leadIds);
    case "send_batch":
      rateLimit(`batch:${auth.workspaceId}`, 10, 60_000);
      return sendCampaignBatch(auth, params.id, b.messageIds, b.approved, baseUrl(req));
    case "pause": return setCampaignStatus(auth, params.id, "paused");
    case "resume": return setCampaignStatus(auth, params.id, "active");
    case "complete": return setCampaignStatus(auth, params.id, "completed");
    default: throw new ApiError(400, "Unknown action");
  }
});
