import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  leads, leadProducts, emailVerifications, aiClassifications, outreachMessages, activityLogs, products,
} from "@/db/schema";
import { ApiError, notFound } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import {
  derivedLeadColumns, findDuplicates, validateLeadRow, normalizeEmail, STATUS_KEYS,
  type DupCandidate, type DupMatch, type LeadInput, type DupReason,
} from "@/lib/leads-core";
import { DEMO_PROSPECTS } from "@/lib/demo-data";
import type { Auth } from "@/lib/auth";

export type LeadRow = typeof leads.$inferSelect;
export type Origin = "manual" | "manual_research" | "csv_import" | "json_import" | "bulk_paste" | "api" | "demo";
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const MERGEABLE = ["contactName", "jobTitle", "website", "email", "phone", "country", "state", "city", "productInterest", "buyerCategory", "sourceUrl"] as const;

export type PoolLead = DupCandidate & { id: string; status?: string };
const poolCols = {
  id: leads.id, companyName: leads.companyName, email: leads.email, emailNormalized: leads.emailNormalized,
  website: leads.website, domain: leads.domain, city: leads.city, state: leads.state, status: leads.status,
};
export const loadPool = (workspaceId: string, e: Pick<typeof db, "select"> = db) =>
  e.select(poolCols).from(leads).where(eq(leads.workspaceId, workspaceId)) as Promise<PoolLead[]>;

export const serializeMatch = (m: DupMatch<PoolLead>) => ({
  id: m.lead.id, companyName: m.lead.companyName, email: m.lead.email, website: m.lead.website,
  city: m.lead.city, state: m.lead.state, status: m.lead.status, reasons: m.reasons,
});

function insertValues(ws: string, d: LeadInput, origin: Origin) {
  return {
    workspaceId: ws,
    companyName: d.companyName,
    contactName: d.contactName ?? null,
    jobTitle: d.jobTitle ?? null,
    website: d.website ?? null,
    email: d.email ?? null,
    phone: d.phone ?? null,
    country: d.country ?? null,
    state: d.state ?? null,
    city: d.city ?? null,
    productInterest: d.productInterest ?? null,
    buyerCategory: d.buyerCategory ?? null,
    sourcePlatform: origin === "demo" ? "demo" : d.sourcePlatform || "manual",
    sourceUrl: d.sourceUrl ?? null,
    notes: d.notes ?? null,
    discoveredAt: d.discoveredAt ?? new Date(),
    dataOrigin: origin,
    isDemo: origin === "demo",
    emailStatus: "pending",
    status: d.email ? "pending_validation" : "newly_discovered",
    ...derivedLeadColumns(d),
  };
}

function fillBlanksPatch(existing: LeadRow, d: LeadInput) {
  const patch: Record<string, unknown> = {};
  for (const k of MERGEABLE) {
    if (!existing[k] && d[k]) patch[k] = d[k];
  }
  if (d.notes && !(existing.notes ?? "").includes(d.notes)) patch.notes = [existing.notes, d.notes].filter(Boolean).join("\n---\n");
  if (patch.email) {
    patch.emailStatus = "pending";
  }
  const merged = { ...existing, ...patch } as LeadRow;
  Object.assign(patch, derivedLeadColumns(merged), { updatedAt: new Date() });
  return patch;
}

export async function createLead(auth: Auth, input: unknown, origin: Origin, decision?: "create" | "merge" | "skip", mergeIntoId?: string) {
  const v = validateLeadRow(input as Record<string, unknown>);
  if (!v.ok) throw new ApiError(400, v.errors.join("; "), "validation_error", v.errors);
  const ws = auth.workspaceId;
  const matches = findDuplicates(v.data, await loadPool(ws));
  if (matches.length && !decision) {
    throw new ApiError(409, "Possible duplicate lead found. Review before saving.", "duplicate_found", matches.map(serializeMatch));
  }
  if (matches.length && decision === "skip") return { action: "skipped" as const };
  if (matches.length && decision === "merge") {
    const target = mergeIntoId ?? matches[0].lead.id;
    const [existing] = await db.select().from(leads).where(and(eq(leads.id, target), eq(leads.workspaceId, ws)));
    if (!existing) throw notFound("Lead");
    await db.update(leads).set(fillBlanksPatch(existing, v.data)).where(eq(leads.id, target));
    await logActivity(db, { workspaceId: ws, userId: auth.userId, leadId: target }, "lead", "merged", `Merged new details into ${existing.companyName}`);
    return { action: "merged" as const, id: target };
  }
  const [row] = await db.insert(leads).values(insertValues(ws, v.data, origin)).returning();
  await logActivity(db, { workspaceId: ws, userId: auth.userId, leadId: row.id }, "lead", "created", `Lead created: ${row.companyName} (${origin})`, { origin });
  return { action: "created" as const, id: row.id, lead: row };
}

export const leadPatchSchema = z.object({
  companyName: z.string().trim().min(1).max(200).optional(),
  contactName: z.string().trim().max(150).nullable().optional(),
  jobTitle: z.string().trim().max(150).nullable().optional(),
  website: z.string().trim().max(300).nullable().optional(),
  email: z.string().trim().max(254).nullable().optional(),
  phone: z.string().trim().max(50).nullable().optional(),
  country: z.string().trim().max(80).nullable().optional(),
  state: z.string().trim().max(80).nullable().optional(),
  city: z.string().trim().max(80).nullable().optional(),
  productInterest: z.string().trim().max(300).nullable().optional(),
  buyerCategory: z.string().trim().max(100).nullable().optional(),
  sourcePlatform: z.string().trim().max(50).optional(),
  sourceUrl: z.string().trim().max(500).nullable().optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
  status: z.enum(STATUS_KEYS).optional(),
});

export async function updateLead(auth: Auth, id: string, input: z.infer<typeof leadPatchSchema>) {
  const ws = auth.workspaceId;
  const [existing] = await db.select().from(leads).where(and(eq(leads.id, id), eq(leads.workspaceId, ws)));
  if (!existing) throw notFound("Lead");
  const clean: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(input)) if (val !== undefined) clean[k] = val === "" ? null : val;
  const merged = { ...existing, ...clean } as LeadRow;
  const check = validateLeadRow({
    companyName: merged.companyName, email: merged.email, website: merged.website, phone: merged.phone, sourceUrl: merged.sourceUrl,
  });
  if (!check.ok) throw new ApiError(400, check.errors.join("; "), "validation_error", check.errors);
  const patch: Record<string, unknown> = { ...clean, ...derivedLeadColumns(merged), updatedAt: new Date() };
  if (clean.email !== undefined && normalizeEmail(clean.email as string | null) !== existing.emailNormalized) patch.emailStatus = "pending";
  await db.update(leads).set(patch).where(eq(leads.id, id));
  const changed = Object.keys(clean);
  await logActivity(db, { workspaceId: ws, userId: auth.userId, leadId: id }, "lead", clean.status ? "status_changed" : "updated",
    clean.status ? `Status changed to ${String(clean.status)}` : `Lead edited (${changed.join(", ")})`, { fields: changed });
  const [row] = await db.select().from(leads).where(eq(leads.id, id));
  return row;
}

export async function deleteLeads(auth: Auth, ids: string[]) {
  const rows = await db.delete(leads).where(and(eq(leads.workspaceId, auth.workspaceId), inArray(leads.id, ids))).returning({ id: leads.id });
  await logActivity(db, { workspaceId: auth.workspaceId, userId: auth.userId }, "lead", "deleted", `Deleted ${rows.length} lead(s)`);
  return rows.length;
}

export type ListFilters = {
  q?: string; status?: string; emailStatus?: string; buyerType?: string; source?: string; origin?: string;
  country?: string; state?: string; city?: string; productId?: string; sort?: string; dir?: string; page?: number; pageSize?: number;
};

export function leadWhere(ws: string, f: ListFilters): SQL {
  const c: (SQL | undefined)[] = [eq(leads.workspaceId, ws)];
  if (f.q) {
    const p = `%${f.q.replace(/[%_]/g, "\\$&")}%`;
    c.push(or(ilike(leads.companyName, p), ilike(leads.contactName, p), ilike(leads.email, p), ilike(leads.website, p), ilike(leads.city, p), ilike(leads.productInterest, p)));
  }
  if (f.status) c.push(eq(leads.status, f.status));
  if (f.emailStatus) c.push(eq(leads.emailStatus, f.emailStatus));
  if (f.buyerType) c.push(f.buyerType === "unclassified" ? sql`${leads.buyerType} is null` : eq(leads.buyerType, f.buyerType));
  if (f.source) c.push(eq(leads.sourcePlatform, f.source));
  if (f.origin === "demo") c.push(eq(leads.isDemo, true));
  if (f.origin === "real") c.push(eq(leads.isDemo, false));
  if (f.country) c.push(eq(leads.country, f.country));
  if (f.state) c.push(eq(leads.state, f.state));
  if (f.city) c.push(eq(leads.city, f.city));
  if (f.productId) c.push(sql`exists (select 1 from ${leadProducts} lp where lp.lead_id = ${leads.id} and lp.product_id = ${f.productId})`);
  return and(...c) as SQL;
}

const SORTS = {
  company: leads.companyName, created: leads.createdAt, discovered: leads.discoveredAt, status: leads.status,
  confidence: leads.classificationConfidence, city: leads.city,
} as const;

export async function listLeads(ws: string, f: ListFilters) {
  const page = Math.max(1, f.page ?? 1);
  const pageSize = Math.min(200, Math.max(1, f.pageSize ?? 25));
  const where = leadWhere(ws, f);
  const col = SORTS[(f.sort as keyof typeof SORTS) ?? "created"] ?? leads.createdAt;
  const order = f.dir === "asc" ? asc(col) : desc(col);
  const [rows, [{ count }]] = await Promise.all([
    db.select().from(leads).where(where).orderBy(order, desc(leads.id)).limit(pageSize).offset((page - 1) * pageSize),
    db.select({ count: sql<number>`count(*)::int` }).from(leads).where(where),
  ]);
  return { rows, total: count, page, pageSize };
}

export async function getLeadDetail(ws: string, id: string) {
  const [lead] = await db.select().from(leads).where(and(eq(leads.id, id), eq(leads.workspaceId, ws)));
  if (!lead) throw notFound("Lead");
  const [verifications, classifications, messages, activity, prods] = await Promise.all([
    db.select().from(emailVerifications).where(eq(emailVerifications.leadId, id)).orderBy(desc(emailVerifications.checkedAt)),
    db.select().from(aiClassifications).where(eq(aiClassifications.leadId, id)).orderBy(desc(aiClassifications.createdAt)),
    db.select().from(outreachMessages).where(eq(outreachMessages.leadId, id)).orderBy(desc(outreachMessages.createdAt)),
    db.select().from(activityLogs).where(eq(activityLogs.leadId, id)).orderBy(desc(activityLogs.createdAt)).limit(50),
    db.select({ id: products.id, name: products.name, category: products.category }).from(leadProducts).innerJoin(products, eq(products.id, leadProducts.productId)).where(eq(leadProducts.leadId, id)),
  ]);
  const matches = findDuplicates(lead, await loadPool(ws));
  return { lead, verifications, classifications, messages, activity, products: prods, duplicates: matches.map(serializeMatch) };
}

export type ImportRowResult = {
  index: number;
  state: "new" | "duplicate" | "rejected";
  data?: LeadInput;
  raw: Record<string, unknown>;
  errors?: string[];
  matches?: ReturnType<typeof serializeMatch>[];
};

export function analyzeImportRows(rows: Record<string, unknown>[], pool: PoolLead[]): ImportRowResult[] {
  const working: PoolLead[] = [...pool];
  return rows.map((raw, index) => {
    const v = validateLeadRow(raw);
    if (!v.ok) return { index, state: "rejected", raw, errors: v.errors };
    const matches = findDuplicates(v.data, working);
    working.push({ id: `file:${index}`, companyName: v.data.companyName, email: v.data.email, website: v.data.website, city: v.data.city, state: v.data.state, ...derivedLeadColumns(v.data) });
    if (matches.length) return { index, state: "duplicate", raw, data: v.data, matches: matches.map(serializeMatch) };
    return { index, state: "new", raw, data: v.data };
  });
}

export type ImportDecision = "skip" | "merge" | "create";

export async function importLeads(auth: Auth, rows: Record<string, unknown>[], origin: Origin, decisions: Record<string, ImportDecision> = {}, defaultDecision: ImportDecision = "skip") {
  const ws = auth.workspaceId;
  const analysis = analyzeImportRows(rows, await loadPool(ws));
  const summary = { total: rows.length, imported: 0, merged: 0, skippedDuplicates: 0, rejected: 0 };
  const rejected: { index: number; raw: Record<string, unknown>; errors: string[] }[] = [];
  const skippedDupes: ImportRowResult[] = [];
  await db.transaction(async (tx: Tx) => {
    for (const r of analysis) {
      if (r.state === "rejected") { summary.rejected++; rejected.push({ index: r.index, raw: r.raw, errors: r.errors ?? [] }); continue; }
      const data = r.data as LeadInput;
      if (r.state === "new") {
        await tx.insert(leads).values(insertValues(ws, data, origin));
        summary.imported++;
        continue;
      }
      const decision = decisions[String(r.index)] ?? defaultDecision;
      const dbMatch = r.matches?.find((m) => !m.id.startsWith("file:"));
      if (decision === "create") {
        await tx.insert(leads).values(insertValues(ws, data, origin));
        summary.imported++;
      } else if (decision === "merge" && dbMatch) {
        const [existing] = await tx.select().from(leads).where(and(eq(leads.id, dbMatch.id), eq(leads.workspaceId, ws)));
        if (existing) {
          await tx.update(leads).set(fillBlanksPatch(existing, data)).where(eq(leads.id, existing.id));
          summary.merged++;
        }
      } else {
        summary.skippedDuplicates++;
        skippedDupes.push(r);
      }
    }
    await logActivity(tx, { workspaceId: ws, userId: auth.userId }, "import", "completed",
      `Import (${origin}): ${summary.imported} added, ${summary.merged} merged, ${summary.skippedDuplicates} duplicates skipped, ${summary.rejected} rejected`, summary);
  });
  return { summary, rejected, skippedDuplicates: skippedDupes.map((r) => ({ index: r.index, raw: r.raw, matches: r.matches })) };
}

export async function findDuplicateGroups(ws: string) {
  const all = await db.select().from(leads).where(eq(leads.workspaceId, ws)).limit(5000);
  const parent = new Map<string, string>();
  const find = (x: string): string => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(x, r); return r; };
  all.forEach((l) => parent.set(l.id, l.id));
  const reasons = new Map<string, Set<DupReason>>();
  const buckets = new Map<string, { id: string; reason: DupReason }[]>();
  for (const l of all) {
    const keys: [string, DupReason][] = [];
    if (l.emailNormalized) keys.push([`e:${l.emailNormalized}`, "email"]);
    if (l.domain) keys.push([`d:${l.domain}`, "domain"]);
    const [name, city, st] = l.companyKey.split("|");
    if (name && (city || st)) keys.push([`c:${l.companyKey}`, "company_location"]);
    for (const [k, reason] of keys) buckets.set(k, [...(buckets.get(k) ?? []), { id: l.id, reason }]);
  }
  for (const [k, list] of buckets) {
    if (list.length < 2) continue;
    if (k.startsWith("d:") && findDuplicates({ companyName: "x", domain: k.slice(2) }, [{ companyName: "y", domain: k.slice(2) }]).length === 0) continue; // generic domains
    for (let i = 1; i < list.length; i++) parent.set(find(list[i].id), find(list[0].id));
    const r = list[0].reason;
    for (const x of list) { const root = x.id; reasons.set(root, (reasons.get(root) ?? new Set()).add(r)); }
  }
  const groups = new Map<string, LeadRow[]>();
  for (const l of all) groups.set(find(l.id), [...(groups.get(find(l.id)) ?? []), l]);
  return [...groups.values()].filter((g) => g.length > 1).map((g) => ({
    leads: g,
    reasons: [...new Set(g.flatMap((l) => [...(reasons.get(l.id) ?? [])]))],
  }));
}

export async function mergeLeads(auth: Auth, keepId: string, mergeIds: string[]) {
  const ws = auth.workspaceId;
  const ids = mergeIds.filter((i) => i !== keepId);
  if (!ids.length) throw new ApiError(400, "Select at least one record to merge");
  await db.transaction(async (tx: Tx) => {
    const [keep] = await tx.select().from(leads).where(and(eq(leads.id, keepId), eq(leads.workspaceId, ws)));
    const others = await tx.select().from(leads).where(and(eq(leads.workspaceId, ws), inArray(leads.id, ids)));
    if (!keep || others.length !== ids.length) throw notFound("Lead");
    let current = keep;
    for (const o of others) {
      const patch = fillBlanksPatch(current, { companyName: o.companyName, notes: o.notes ?? undefined, ...Object.fromEntries(MERGEABLE.map((k) => [k, o[k] ?? undefined])) } as LeadInput);
      if (!current.buyerType && o.buyerType) Object.assign(patch, { buyerType: o.buyerType, classificationSource: o.classificationSource, classificationConfidence: o.classificationConfidence, needsReview: o.needsReview });
      await tx.update(leads).set(patch).where(eq(leads.id, keepId));
      current = { ...current, ...patch } as LeadRow;
    }
    for (const t of [emailVerifications, aiClassifications, activityLogs]) {
      await tx.update(t).set({ leadId: keepId }).where(inArray(t.leadId, ids));
    }
    await tx.update(outreachMessages).set({ leadId: keepId }).where(inArray(outreachMessages.leadId, ids));
    await tx.execute(sql`insert into lead_products (lead_id, product_id) select ${keepId}::uuid, product_id from lead_products where lead_id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)}) on conflict do nothing`);
    await tx.delete(leads).where(inArray(leads.id, ids));
    await logActivity(tx, { workspaceId: ws, userId: auth.userId, leadId: keepId }, "lead", "merged", `Merged ${ids.length} duplicate record(s) into ${keep.companyName}`);
  });
  return { kept: keepId, merged: ids.length };
}

export async function assignProducts(auth: Auth, leadIds: string[], productIds: string[]) {
  const ws = auth.workspaceId;
  const ls = await db.select({ id: leads.id }).from(leads).where(and(eq(leads.workspaceId, ws), inArray(leads.id, leadIds)));
  const ps = await db.select({ id: products.id }).from(products).where(and(eq(products.workspaceId, ws), inArray(products.id, productIds)));
  const values = ls.flatMap((l) => ps.map((p) => ({ leadId: l.id, productId: p.id })));
  if (values.length) await db.insert(leadProducts).values(values).onConflictDoNothing();
  await logActivity(db, { workspaceId: ws, userId: auth.userId }, "lead", "products_assigned", `Associated ${ps.length} product(s) with ${ls.length} lead(s)`);
  return { leads: ls.length, products: ps.length };
}

export async function unassignProduct(auth: Auth, leadId: string, productId: string) {
  const [l] = await db.select({ id: leads.id }).from(leads).where(and(eq(leads.id, leadId), eq(leads.workspaceId, auth.workspaceId)));
  if (!l) throw notFound("Lead");
  await db.delete(leadProducts).where(and(eq(leadProducts.leadId, leadId), eq(leadProducts.productId, productId)));
}

export async function loadDemo(auth: Auth) {
  const pool = await loadPool(auth.workspaceId);
  const existingDemo = (await db.select({ c: sql<number>`count(*)::int` }).from(leads).where(and(eq(leads.workspaceId, auth.workspaceId), eq(leads.isDemo, true))))[0].c;
  if (existingDemo) throw new ApiError(409, "Demo data is already loaded. Reset it to reload.", "demo_exists");
  void pool;
  const rows = DEMO_PROSPECTS.map((p) => insertValues(auth.workspaceId, p, "demo"));
  await db.transaction(async (tx: Tx) => {
    await tx.insert(leads).values(rows);
    await logActivity(tx, { workspaceId: auth.workspaceId, userId: auth.userId }, "demo", "loaded", `Loaded ${rows.length} synthetic demo prospects`);
  });
  return { loaded: rows.length };
}

export async function resetDemo(auth: Auth, reload: boolean) {
  const del = await db.delete(leads).where(and(eq(leads.workspaceId, auth.workspaceId), eq(leads.isDemo, true))).returning({ id: leads.id });
  await logActivity(db, { workspaceId: auth.workspaceId, userId: auth.userId }, "demo", "reset", `Removed ${del.length} demo leads`);
  if (reload) await loadDemo(auth);
  return { removed: del.length, reloaded: reload };
}
