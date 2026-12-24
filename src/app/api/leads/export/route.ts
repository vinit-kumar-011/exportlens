import { z } from "zod";
import { desc } from "drizzle-orm";
import { db } from "@/db";
import { leads } from "@/db/schema";
import { parseQuery, route } from "@/lib/api";
import { leadWhere } from "@/lib/lead-service";
import { toCsv } from "@/lib/leads-core";

const q = z.object({
  q: z.string().optional(), status: z.string().optional(), emailStatus: z.string().optional(), buyerType: z.string().optional(),
  source: z.string().optional(), origin: z.string().optional(), country: z.string().optional(), state: z.string().optional(), city: z.string().optional(),
  productId: z.string().uuid().optional(),
});

const COLUMNS = ["companyName", "contactName", "jobTitle", "website", "email", "phone", "country", "state", "city", "productInterest", "buyerCategory", "sourcePlatform", "sourceUrl", "notes", "discoveredAt", "dataOrigin", "isDemo", "status", "emailStatus", "buyerType", "classificationSource", "classificationConfidence"];

export const GET = route(async ({ req, auth }) => {
  const rows = await db.select().from(leads).where(leadWhere(auth.workspaceId, parseQuery(req, q))).orderBy(desc(leads.createdAt)).limit(10000);
  return new Response(toCsv(rows, COLUMNS), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
});
