import { z } from "zod";
import { route } from "@/lib/api";
import { loadDemo, resetDemo } from "@/lib/lead-service";

export const POST = route(async ({ auth }) => loadDemo(auth));
const schema = z.object({ reload: z.boolean().default(false) });
export const DELETE = route(async ({ req, auth }) => {
  const b = await req.json().then((j) => schema.parse(j)).catch(() => ({ reload: false }));
  return resetDemo(auth, b.reload);
});
