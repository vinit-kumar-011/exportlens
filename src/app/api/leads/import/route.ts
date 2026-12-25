import { eq, and } from "drizzle-orm";
import { db } from "@/db";
import { leads } from "@/db/schema";
import { ApiError, route } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { buildPreviewRows, parseCsv, parsePaste, parseJsonLeads, applyMapping, suggestMapping, type LeadField, rawLeadSchema, leadFields } from "@/lib/import";
import { normalizeEmail } from "@/lib/email-syntax";
import { companyLocationKey } from "@/lib/leads-core";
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
  const mergeDetails: { row: number; intoId: string; filledFields: string[] }[] = [];

  // Key → leadId indexes so "merge" rows can resolve a target even when the
  // duplicate is another row created earlier in this same import batch.
  const byEmail = new Map<string, string>();
  const byLocation = new Map<string, string>();
  const indexLead = (id: string, l: { email?: string | null; companyName?: string | null; city?: string | null; state?: string | null; country?: string | null }) => {
    const e = normalizeEmail(l.email || "");
    if (e && !byEmail.has(e)) byEmail.set(e, id);
    const loc = companyLocationKey({ companyName: l.companyName ?? null, city: l.city ?? null, state: l.state ?? null, country: l.country ?? null });
    if (l.companyName && !byLocation.has(loc)) byLocation.set(loc, id);
  };
  for (const e of existing) indexLead(e.id, e);

  const resolveMergeTarget = (row: (typeof preview.rows)[number]): string | null => {
    if (row.duplicateOfId) return row.duplicateOfId;
    const e = normalizeEmail(row.data.email || "");
    if (e && byEmail.has(e)) return byEmail.get(e)!;
    const loc = companyLocationKey({
      companyName: row.data.companyName ?? null, city: row.data.city ?? null,
      state: row.data.state ?? null, country: row.data.country ?? null,
    });
    if (row.data.companyName && byLocation.has(loc)) return byLocation.get(loc)!;
    return null;
  };

  for (const row of preview.rows) {
    const decision = decisionByRow.get(row.rowNumber);
    if (row.errors.length) {
      rejected++;
      errors.push({ row: row.rowNumber, message: row.errors.join("; ") });
      continue;
    }
    const action = decision?.action || (row.duplicateReasons.length && input.skipDuplicates ? "skip" : "create");
    if (action === "skip") { skipped++; continue; }

    if (action === "merge") {
      const targetId = decision?.mergeIntoId || resolveMergeTarget(row);
      if (!targetId) {
        rejected++;
        errors.push({
          row: row.rowNumber,
          message:
            "Merge requested but no existing lead matches this row. " +
            "Create it first, or merge manually from the Duplicates page.",
        });
        continue;
      }
      // Data-preserving merge in a transaction: fill only empty fields,
      // keep every existing non-empty value (including notes), append provenance.
      const filledFields = await db.transaction(async (tx) => {
        const [target] = await tx
          .select()
          .from(leads)
          .where(and(eq(leads.id, targetId), eq(leads.workspaceId, auth.workspace.id)))
          .for("update");
        if (!target) return null;
        const patch: Record<string, unknown> = { updatedAt: new Date() };
        const filled: string[] = [];
        for (const f of leadFields) {
          if (f === "notes") continue;
          const incoming = row.data[f];
          if (!target[f] && incoming) {
            patch[f] = incoming;
            filled.push(f);
          }
        }
        if (row.data.notes) {
          const combined = [target.notes, `[import merge row ${row.rowNumber}]\n${row.data.notes}`]
            .filter(Boolean)
            .join("\n---\n");
          if (combined !== target.notes) patch.notes = combined;
        }
        if (Object.keys(patch).length > 1) {
          await tx.update(leads).set(patch).where(eq(leads.id, targetId));
        }
        return filled;
      });
      if (filledFields === null) {
        errors.push({ row: row.rowNumber, message: "Merge target not found" });
        rejected++;
        continue;
      }
      merged++;
      mergeDetails.push({ row: row.rowNumber, intoId: targetId, filledFields });
      continue;
    }

    const parsed = rawLeadSchema.safeParse(row.data);
    if (!parsed.success) {
      rejected++;
      errors.push({ row: row.rowNumber, message: "Invalid row data" });
      continue;
    }
    const [inserted] = await db.insert(leads).values({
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
    }).returning({ id: leads.id });
    if (inserted) indexLead(inserted.id, row.data);
    created++;
  }

  await logActivity(
    auth.workspace.id,
    "lead.imported",
    `Import: ${created} created, ${skipped} skipped, ${merged} merged, ${rejected} rejected`,
    { mergeDetails },
  );
  return {
    summary: { created, skipped, merged, rejected, total: preview.total, duplicateCount: preview.duplicateCount },
    mergeDetails,
    errors: errors.slice(0, 50),
  };
});
