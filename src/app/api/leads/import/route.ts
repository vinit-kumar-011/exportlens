import { eq, and } from "drizzle-orm";
import { db } from "@/db";
import { leads } from "@/db/schema";
import { ApiError, route } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { buildPreviewRows, parseCsv, parsePaste, parseJsonLeads, applyMapping, suggestMapping, type LeadField, rawLeadSchema } from "@/lib/import";
import { z } from "zod";

const previewSchema = z.object({
  format: z.enum(["csv", "paste", "json"]),
  content: z.string().max(5_000_000),
  mapping: z.record(z.string(), z.string().nullable()).optional(),
});

const saveSchema = z.object({
  format: z.enum(["csv", "paste", "json"]),
  content: z.string().max(5_000_000),
  mapping: z.record(z.string(), z.string().nullable()).optional(),
  decisions: z.array(
    z.object({
      rowNumber: z.number().int(),
      action: z.enum(["create", "skip", "merge"]),
      mergeIntoId: z.string().uuid().optional(),
    }),
  ).optional(),
  skipDuplicates: z.boolean().optional(),
});

async function parseInput(format: string, content: string) {
  if (format === "csv") return parseCsv(content);
  if (format === "paste") return parsePaste(content);
  const records = parseJsonLeads(content);
  const headers = [...new Set(records.flatMap((r) => Object.keys(r)))];
  return { headers, records: records as unknown as Record<string, string>[] };
}

async function loadExisting(workspaceId: string) {
  const rows = await db
    .select({
      email: leads.email, website: leads.website, companyName: leads.companyName,
      city: leads.city, state: leads.state, country: leads.country, id: leads.id,
    })
    .from(leads)
    .where(eq(leads.workspaceId, workspaceId));
  return rows;
}

/** POST /api/leads/import { phase: implicit — preview via `mode` } */
export const POST = route(async ({ req, auth }) => {
  const body = await req.json();
  const mode = body.mode === "save" ? "save" : "preview";

  if (mode === "preview") {
    const input = previewSchema.parse(body);
    const { headers, records } = await parseInput(input.format, input.content);
    if (!records.length) throw new ApiError(400, "No rows found in input", "empty");
    const mapping = (input.mapping as Record<string, LeadField | null> | undefined) || suggestMapping(headers);
    const existing = await loadExisting(auth.workspace.id);
    const preview = buildPreviewRows(records, mapping, existing);
    return preview;
  }

  // ---- save ----
  const input = saveSchema.parse(body);
  const { headers, records } = await parseInput(input.format, input.content);
  if (!records.length) throw new ApiError(400, "No rows found in input", "empty");
  const mapping = (input.mapping as Record<string, LeadField | null> | undefined) || suggestMapping(headers);
  const existing = await loadExisting(auth.workspace.id);
  const preview = buildPreviewRows(records, mapping, existing);

  const decisionByRow = new Map((input.decisions || []).map((d) => [d.rowNumber, d]));
  let created = 0;
  let skipped = 0;
  let merged = 0;
  let rejected = 0;
  const errors: { row: number; message: string }[] = [];

  for (const row of preview.rows) {
    const decision = decisionByRow.get(row.rowNumber);
    if (row.errors.length) {
      rejected++;
      errors.push({ row: row.rowNumber, message: row.errors.join("; ") });
      continue;
    }
    const action = decision?.action || (row.duplicateReasons.length && input.skipDuplicates ? "skip" : "create");
    if (action === "skip") { skipped++; continue; }

    if (action === "merge" && decision?.mergeIntoId) {
      const [target] = await db
        .update(leads)
        .set({
          notes: [null, row.data.notes].filter(Boolean).join("\n---\n") || null,
          updatedAt: new Date(),
        })
        .where(and(eq(leads.id, decision.mergeIntoId), eq(leads.workspaceId, auth.workspace.id)))
        .returning({ id: leads.id });
      if (target) { merged++; continue; }
      errors.push({ row: row.rowNumber, message: "Merge target not found" });
      rejected++;
      continue;
    }

    const parsed = rawLeadSchema.safeParse(row.data);
    if (!parsed.success) {
      rejected++;
      errors.push({ row: row.rowNumber, message: "Invalid row data" });
      continue;
    }
    await db.insert(leads).values({
      workspaceId: auth.workspace.id,
      companyName: row.data.companyName || null,
      contactName: row.data.contactName || null,
      jobTitle: row.data.jobTitle || null,
      website: row.data.website || null,
      email: row.data.email || null,
      phone: row.data.phone || null,
      country: row.data.country || null,
      state: row.data.state || null,
      city: row.data.city || null,
      productInterest: row.data.productInterest || null,
      buyerCategory: row.data.buyerCategory || null,
      sourcePlatform: row.data.sourcePlatform || "csv",
      sourceUrl: row.data.sourceUrl || null,
      notes: row.data.notes || null,
      status: "newly_discovered",
      origin: "imported",
    });
    created++;
  }

  await logActivity(auth.workspace.id, "lead.imported", `Import: ${created} created, ${skipped} skipped, ${merged} merged, ${rejected} rejected`);
  return {
    summary: { created, skipped, merged, rejected, total: preview.total, duplicateCount: preview.duplicateCount },
    errors: errors.slice(0, 50),
  };
});
