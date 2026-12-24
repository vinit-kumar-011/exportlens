import { z } from "zod";
import { parseBody, route } from "@/lib/api";
import { overrideClassification } from "@/lib/pipeline-service";

const schema = z.object({
  buyerType: z.enum(["B2B", "INDIVIDUAL", "POTENTIAL_BUSINESS", "UNCERTAIN"]),
  decision: z.enum(["qualify", "disqualify", "none"]).default("none"),
  note: z.string().trim().max(1000).optional(),
});

export const POST = route<{ id: string }>(async ({ req, auth, params }) => overrideClassification(auth, params.id, await parseBody(req, schema)));
