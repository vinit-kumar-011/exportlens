import { publicRoute, clientIp } from "@/lib/api";
import { unsubscribeByToken } from "@/lib/outreach-service";
import { rateLimit } from "@/lib/rate-limit";

// Public by design (recipient opt-out). Token is an unguessable 192-bit value; only a masked address is returned.
export const POST = publicRoute<{ token: string }>(async ({ req, params }) => {
  rateLimit(`unsub:${clientIp(req)}`, 20, 60_000);
  return unsubscribeByToken(params.token);
});
