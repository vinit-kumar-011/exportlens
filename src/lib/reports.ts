import { and, desc, eq, gte, lte, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { leads, outreachMessages, activityLogs, products, leadProducts } from "@/db/schema";

export type ReportFilters = { from?: string; to?: string; productId?: string; country?: string; state?: string; city?: string; source?: string; origin?: string };

export type ReportLead = {
  id: string; companyName: string; sourcePlatform: string; country: string | null; state: string | null; city: string | null;
  productInterest: string | null; status: string; emailStatus: string; buyerType: string | null; createdAt: Date; isDemo: boolean;
};
export type ReportMessage = { status: string; deliveryStatus: string; provider: string | null; repliedAt: Date | null; leadId: string };

export const rate = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 1000) / 10 : null);
const tally = <T,>(items: T[], key: (t: T) => string | null | undefined) => {
  const m = new Map<string, number>();
  for (const i of items) { const k = key(i) || "Unspecified"; m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
};
const QUALIFIED = ["qualified", "contacted", "replied", "interested"];

/** Pure aggregation over already-filtered rows. All metric definitions live here. */
export function computeReport(ls: ReportLead[], ms: ReportMessage[], opts: { days?: number; now?: Date } = {}) {
  const email = { valid: 0, invalid: 0, risky: 0, disposable: 0, unknown: 0, pending: 0 } as Record<string, number>;
  for (const l of ls) email[l.emailStatus] = (email[l.emailStatus] ?? 0) + 1;
  const checked = ls.length - email.pending;
  const cls = { B2B: 0, INDIVIDUAL: 0, POTENTIAL_BUSINESS: 0, UNCERTAIN: 0, unclassified: 0 } as Record<string, number>;
  for (const l of ls) cls[l.buyerType ?? "unclassified"] = (cls[l.buyerType ?? "unclassified"] ?? 0) + 1;
  const drafted = ms.filter((m) => m.status === "draft").length;
  const sent = ms.filter((m) => m.status === "sent");
  const failed = ms.filter((m) => m.status === "failed").length;
  const providerSent = sent.filter((m) => m.provider && m.provider !== "manual");
  const providerOk = providerSent.filter((m) => !["bounced", "failed"].includes(m.deliveryStatus)).length;
  const providerAttempts = providerSent.length + ms.filter((m) => m.status === "failed").length;
  const replies = ms.filter((m) => m.repliedAt).length;
  const now = opts.now ?? new Date();
  const days = opts.days ?? 30;
  const trend: { date: string; leads: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now); d.setUTCDate(d.getUTCDate() - i);
    trend.push({ date: d.toISOString().slice(0, 10), leads: 0 });
  }
  for (const l of ls) { const t = trend.find((x) => x.date === l.createdAt.toISOString().slice(0, 10)); if (t) t.leads++; }
  const pipeline = ["newly_discovered", "pending_validation", "pending_classification", "needs_review", "qualified", "contacted", "replied", "interested", "not_interested", "disqualified"]
    .map((s) => ({ status: s, count: ls.filter((l) => l.status === s).length }));
  return {
    kpis: {
      totalLeads: ls.length,
      uniqueCompanies: new Set(ls.map((l) => l.companyName.toLowerCase().replace(/[^a-z0-9]/g, ""))).size,
      validEmails: email.valid, invalidEmails: email.invalid, riskyEmails: email.risky, disposableEmails: email.disposable, unknownEmails: email.unknown,
      pendingEmails: email.pending,
      b2b: cls.B2B, individual: cls.INDIVIDUAL, potentialBusiness: cls.POTENTIAL_BUSINESS, uncertain: cls.UNCERTAIN, unclassified: cls.unclassified,
      qualified: ls.filter((l) => QUALIFIED.includes(l.status)).length,
      interested: ls.filter((l) => l.status === "interested").length,
      drafted, sent: sent.length, failed, replies,
      emailVerificationRate: rate(email.valid, checked),
      deliverySuccessRate: rate(providerOk, providerAttempts),
      responseRate: rate(replies, sent.length),
    },
    bySource: tally(ls, (l) => l.sourcePlatform),
    byCountry: tally(ls, (l) => l.country),
    byState: tally(ls, (l) => l.state),
    byCity: tally(ls, (l) => l.city),
    byProduct: tally(ls, (l) => l.productInterest?.split(",")[0].trim()),
    classification: [
      { name: "B2B Buyer", key: "B2B", value: cls.B2B }, { name: "Individual", key: "INDIVIDUAL", value: cls.INDIVIDUAL },
      { name: "Potential Business", key: "POTENTIAL_BUSINESS", value: cls.POTENTIAL_BUSINESS }, { name: "Uncertain", key: "UNCERTAIN", value: cls.UNCERTAIN },
      { name: "Unclassified", key: "unclassified", value: cls.unclassified },
    ],
    emailStatus: Object.entries(email).map(([name, value]) => ({ name, value })),
    outreach: [
      { name: "Drafted", value: drafted }, { name: "Sent", value: sent.length }, { name: "Failed", value: failed }, { name: "Replied", value: replies },
    ],
    trend,
    pipeline,
  };
}

export function leadFilterSql(ws: string, f: ReportFilters): SQL {
  const c: (SQL | undefined)[] = [eq(leads.workspaceId, ws)];
  if (f.from) c.push(gte(leads.createdAt, new Date(f.from)));
  if (f.to) { const t = new Date(f.to); t.setUTCHours(23, 59, 59, 999); c.push(lte(leads.createdAt, t)); }
  if (f.country) c.push(eq(leads.country, f.country));
  if (f.state) c.push(eq(leads.state, f.state));
  if (f.city) c.push(eq(leads.city, f.city));
  if (f.source) c.push(eq(leads.sourcePlatform, f.source));
  if (f.origin === "demo") c.push(eq(leads.isDemo, true));
  if (f.origin === "real") c.push(eq(leads.isDemo, false));
  if (f.productId) c.push(sql`exists (select 1 from ${leadProducts} lp where lp.lead_id = ${leads.id} and lp.product_id = ${f.productId})`);
  return and(...c) as SQL;
}

export async function getReport(ws: string, f: ReportFilters) {
  const where = leadFilterSql(ws, f);
  const ls = await db.select({
    id: leads.id, companyName: leads.companyName, sourcePlatform: leads.sourcePlatform, country: leads.country, state: leads.state, city: leads.city,
    productInterest: leads.productInterest, status: leads.status, emailStatus: leads.emailStatus, buyerType: leads.buyerType, createdAt: leads.createdAt, isDemo: leads.isDemo,
  }).from(leads).where(where);
  const ids = new Set(ls.map((l) => l.id));
  const allMs = await db.select({
    status: outreachMessages.status, deliveryStatus: outreachMessages.deliveryStatus, provider: outreachMessages.provider, repliedAt: outreachMessages.repliedAt, leadId: outreachMessages.leadId,
  }).from(outreachMessages).where(eq(outreachMessages.workspaceId, ws));
  const ms = allMs.filter((m) => ids.has(m.leadId));
  const report = computeReport(ls, ms);
  const filterOptions = await db.select({ country: leads.country, state: leads.state, city: leads.city, source: leads.sourcePlatform }).from(leads).where(eq(leads.workspaceId, ws));
  const uniq = (k: "country" | "state" | "city" | "source") => [...new Set(filterOptions.map((r) => r[k]).filter(Boolean) as string[])].sort();
  const prods = await db.select({ id: products.id, name: products.name }).from(products).where(eq(products.workspaceId, ws));
  return { ...report, options: { countries: uniq("country"), states: uniq("state"), cities: uniq("city"), sources: uniq("source"), products: prods } };
}

export async function recentActivity(ws: string, limit = 12) {
  return db.select().from(activityLogs).where(eq(activityLogs.workspaceId, ws)).orderBy(desc(activityLogs.createdAt)).limit(limit);
}
