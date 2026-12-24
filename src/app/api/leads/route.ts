import { z } from "zod";
import { parseBody, parseQuery, route } from "@/lib/api";
import { createLead, listLeads } from "@/lib/lead-service";

const q = z.object({
  q: z.string().optional(), status: z.string().optional(), emailStatus: z.string().optional(), buyerType: z.string().optional(),
  source: z.string().optional(), origin: z.string().optional(), country: z.string().optional(), state: z.string().optional(), city: z.string().optional(),
  productId: z.string().uuid().optional(), sort: z.string().optional(), dir: z.string().optional(),
  page: z.coerce.number().int().min(1).optional(), pageSize: z.coerce.number().int().min(1).max(200).optional(),
});

export const GET = route(async ({ req, auth }) => listLeads(auth.workspaceId, parseQuery(req, q)));

const create = z.object({
  lead: z.record(z.string(), z.unknown()),
  origin: z.enum(["manual", "manual_research", "api", "demo"]).default("manual"),
  duplicateDecision: z.enum(["create", "merge", "skip"]).optional(),
  mergeIntoId: z.string().uuid().optional(),
});

export const POST = route(async ({ req, auth }) => {
  const b = await parseBody(req, create);
  // Demo origin is only allowed through the dedicated demo loader / explicit demo-result save.
  return createLead(auth, b.lead, b.origin, b.duplicateDecision, b.mergeIntoId);
});
