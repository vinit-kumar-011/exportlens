import { z } from "zod";
import { ApiError, parseBody, route } from "@/lib/api";
import { baseUrl } from "@/lib/http";
import { deleteDraft, logReply, markSentManually, previewMessage, sendMessage, updateDraft } from "@/lib/outreach-service";
import { rateLimit } from "@/lib/rate-limit";

export const GET = route<{ id: string }>(async ({ req, auth, params }) => previewMessage(auth, params.id, baseUrl(req)));

const patch = z.object({ subject: z.string().trim().min(1).max(300).optional(), body: z.string().trim().min(1).max(20000).optional(), productId: z.string().uuid().nullable().optional() });
export const PATCH = route<{ id: string }>(async ({ req, auth, params }) => updateDraft(auth, params.id, await parseBody(req, patch)));
export const DELETE = route<{ id: string }>(async ({ auth, params }) => {
  await deleteDraft(auth, params.id);
  return { ok: true };
});

const action = z.object({ action: z.enum(["send", "mark_sent", "log_reply"]), approved: z.boolean().optional() });
export const POST = route<{ id: string }>(async ({ req, auth, params }) => {
  const b = await parseBody(req, action);
  if (b.action === "send") {
    rateLimit(`send:${auth.workspaceId}`, 30, 60_000);
    return sendMessage(auth, params.id, b.approved === true, baseUrl(req));
  }
  if (b.action === "mark_sent") return markSentManually(auth, params.id).then(() => ({ ok: true }));
  if (b.action === "log_reply") return logReply(auth, params.id).then(() => ({ ok: true }));
  throw new ApiError(400, "Unknown action");
});
