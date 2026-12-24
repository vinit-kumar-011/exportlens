import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { leads } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { assignProducts, deleteLeads } from "@/lib/lead-service";
import { classifyLeads, verifyLeads } from "@/lib/pipeline-service";
import { STATUS_KEYS } from "@/lib/leads-core";
import { logActivity } from "@/lib/activity";
import { rateLimit } from "@/lib/rate-limit";

const schema = z.object({
  action: z.enum(["delete", "status", "verify", "classify", "assign_products"]),
  ids: z.array(z.string().uuid()).min(1).max(200),
  status: z.enum(STATUS_KEYS).optional(),
  productIds: z.array(z.string().uuid()).optional(),
  engine: z.enum(["auto", "rules"]).default("auto"),
});

export const POST = route(async ({ req, auth }) => {
  const b = await parseBody(req, schema);
  switch (b.action) {
    case "delete":
      return { deleted: await deleteLeads(auth, b.ids) };
    case "status": {
      if (!b.status) throw new ApiError(400, "status is required");
      const rows = await db.update(leads).set({ status: b.status, updatedAt: new Date() }).where(and(eq(leads.workspaceId, auth.workspaceId), inArray(leads.id, b.ids))).returning({ id: leads.id });
      await logActivity(db, { workspaceId: auth.workspaceId, userId: auth.userId }, "lead", "bulk_status", `Set status "${b.status}" on ${rows.length} lead(s)`);
      return { updated: rows.length };
    }
    case "verify":
      rateLimit(`verify:${auth.workspaceId}`, 30, 60_000);
      return verifyLeads(auth, b.ids);
    case "classify":
      if (b.ids.length > 25) throw new ApiError(400, "Classify at most 25 leads per request");
      rateLimit(`classify:${auth.workspaceId}`, 20, 60_000);
      return classifyLeads(auth, b.ids, b.engine);
    case "assign_products":
      if (!b.productIds?.length) throw new ApiError(400, "productIds is required");
      return assignProducts(auth, b.ids, b.productIds);
  }
});
