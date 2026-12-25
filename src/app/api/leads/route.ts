import { and, desc, ilike, or, sql, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { leads, LEAD_STATUSES, type LeadStatus } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { findDuplicates } from "@/lib/leads-core";

const listQuerySchema = z.object({
  q: z.string().max(200).optional(),
  status: z.string().max(50).optional(),
  source: z.string().max(50).optional(),
  origin: z.string().max(50).optional(),
  demo: z.enum(["all", "demo", "real"]).optional(),
  sort: z.enum(["created", "company", "status", "discovered"]).optional(),
  dir: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const GET = route(async ({ req, auth }) => {
  const url = new URL(req.url);
  const q = listQuerySchema.parse(Object.fromEntries(url.searchParams));

  const conds = [eq(leads.workspaceId, auth.workspace.id)];
  if (q.q) {
    const like = `%${q.q}%`;
    conds.push(
      or(
        ilike(leads.companyName, like),
        ilike(leads.contactName, like),
        ilike(leads.email, like),
        ilike(leads.city, like),
        ilike(leads.website, like),
      )!,
    );
  }
  if (q.status) conds.push(eq(leads.status, q.status as LeadStatus));
  if (q.source) conds.push(eq(leads.sourcePlatform, q.source));
  if (q.origin) conds.push(eq(leads.origin, q.origin));
  if (q.demo === "demo") conds.push(eq(leads.isDemo, true));
  if (q.demo === "real") conds.push(eq(leads.isDemo, false));
  const where = and(...conds);

  const orderBy =
    q.sort === "company" ? leads.companyName
    : q.sort === "status" ? leads.status
    : q.sort === "discovered" ? leads.discoveredAt
    : leads.createdAt;
  const order = q.dir === "asc" ? sql`${orderBy} ASC` : sql`${orderBy} DESC`;

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(leads)
    .where(where);

  const items = await db
    .select()
    .from(leads)
    .where(where)
    .orderBy(order)
    .limit(q.pageSize)
    .offset((q.page - 1) * q.pageSize);

  return { items, total: count, page: q.page, pageSize: q.pageSize };
});

const createSchema = z.object({
  companyName: z.string().max(300).optional().or(z.literal("")),
  contactName: z.string().max(200).optional().or(z.literal("")),
  jobTitle: z.string().max(200).optional().or(z.literal("")),
  website: z.string().max(500).optional().or(z.literal("")),
  email: z.string().max(320).optional().or(z.literal("")),
  phone: z.string().max(60).optional().or(z.literal("")),
  country: z.string().max(100).optional().or(z.literal("")),
  state: z.string().max(100).optional().or(z.literal("")),
  city: z.string().max(100).optional().or(z.literal("")),
  productInterest: z.string().max(200).optional().or(z.literal("")),
  buyerCategory: z.string().max(100).optional().or(z.literal("")),
  sourcePlatform: z.string().max(50).optional().or(z.literal("")),
  sourceUrl: z.string().max(1000).optional().or(z.literal("")),
  notes: z.string().max(5000).optional().or(z.literal("")),
  status: z.enum(LEAD_STATUSES).optional(),
  allowDuplicate: z.boolean().optional(),
});

export const POST = route(async ({ req, auth }) => {
  const input = await parseBody(req, createSchema);
  const clean = Object.fromEntries(
    Object.entries(input).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v]),
  ) as z.infer<typeof createSchema>;

  if (!clean.companyName && !clean.email && !clean.contactName) {
    throw new ApiError(400, "Provide at least a company name, contact name or email", "missing_identity");
  }

  if (!clean.allowDuplicate) {
    const existing = await db
      .select()
      .from(leads)
      .where(eq(leads.workspaceId, auth.workspace.id))
      .limit(5000);
    const dups = findDuplicates(clean, existing);
    if (dups.length) {
      const reasons = [...new Set(dups.flatMap((d) => d.reasons))].join(", ");
      throw new ApiError(
        409,
        `Possible duplicate found (${reasons}). Review the existing lead or confirm to create anyway.`,
        "duplicate",
      );
    }
  }

  const [row] = await db
    .insert(leads)
    .values({
      workspaceId: auth.workspace.id,
      companyName: clean.companyName || null,
      contactName: clean.contactName || null,
      jobTitle: clean.jobTitle || null,
      website: clean.website || null,
      email: clean.email || null,
      phone: clean.phone || null,
      country: clean.country || null,
      state: clean.state || null,
      city: clean.city || null,
      productInterest: clean.productInterest || null,
      buyerCategory: clean.buyerCategory || null,
      sourcePlatform: clean.sourcePlatform || "manual",
      sourceUrl: clean.sourceUrl || null,
      notes: clean.notes || null,
      status: clean.status || "newly_discovered",
      origin: "manual",
    })
    .returning();

  await logActivity(auth.workspace.id, "lead.created", `Added ${row.companyName || row.email || row.contactName}`, {}, row.id);
  return row;
}, { public: false });
