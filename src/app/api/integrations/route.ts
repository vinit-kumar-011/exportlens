import { z } from "zod";
import { ApiError, parseBody, route } from "@/lib/api";
import { listProviders, testProvider } from "@/lib/integrations";
import { rateLimit } from "@/lib/rate-limit";

export const GET = route(async ({ auth }) => listProviders(auth.workspaceId));
export const POST = route(async ({ req, auth }) => {
  rateLimit(`test:${auth.workspaceId}`, 15, 60_000);
  const { key } = await parseBody(req, z.object({ key: z.string().min(1).max(50) }));
  try {
    return { ok: true, message: await testProvider(auth.workspaceId, key) };
  } catch (e) {
    throw new ApiError(422, (e as Error).message, "test_failed");
  }
});
