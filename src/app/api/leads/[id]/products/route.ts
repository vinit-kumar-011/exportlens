import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { assignProducts, unassignProduct } from "@/lib/lead-service";

const schema = z.object({ productId: z.string().uuid() });
export const POST = route<{ id: string }>(async ({ req, auth, params }) => assignProducts(auth, [params.id], [(await parseBody(req, schema)).productId]));
export const DELETE = route<{ id: string }>(async ({ req, auth, params }) => {
  await unassignProduct(auth, params.id, (await parseBody(req, schema)).productId);
  return { ok: true };
});
