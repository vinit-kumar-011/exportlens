import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  leads, emailVerifications, aiClassifications, outreachMessages, products, activityLogs,
} from "@/db/schema";

export type ReportFilters = {
  from?: string;
  to?: string;
  source?: string;
  country?: string;
  productCategory?: string;
};

/** Build a WHERE fragment for lead-scoped filters shared by report queries. */
export function leadFilter(workspaceId: string, f: ReportFilters): SQL | undefined {
  const conds: SQL[] = [sql`${leads.workspaceId} = ${workspaceId}`];
  if (f.from) conds.push(sql`${leads.discoveredAt} >= ${new Date(f.from)}`);
  if (f.to) conds.push(sql`${leads.discoveredAt} <= ${new Date(f.to)}`);
  if (f.source) conds.push(sql`${leads.sourcePlatform} = ${f.source}`);
  if (f.country) conds.push(sql`lower(${leads.country}) = lower(${f.country})`);
  return sql.join(conds, sql` AND `);
}

export async function buildReport(workspaceId: string, f: ReportFilters) {
  const where = leadFilter(workspaceId, f);

  const [counts] = await db
    .select({
      total: sql<number>`count(*)::int`,
      companies: sql<number>`count(distinct lower(coalesce(nullif(${leads.companyName},''), ${leads.email})))::int`,
      withEmail: sql<number>`count(*) filter (where ${leads.email} is not null and ${leads.email} <> '')::int`,
    })
    .from(leads)
    .where(where);

  const bySource = await db
    .select({ source: leads.sourcePlatform, count: sql<number>`count(*)::int` })
    .from(leads)
    .where(where)
    .groupBy(leads.sourcePlatform);

  const byCountry = await db
    .select({ country: leads.country, count: sql<number>`count(*)::int` })
    .from(leads)
    .where(where)
    .groupBy(leads.country);

  const byStatus = await db
    .select({ status: leads.status, count: sql<number>`count(*)::int` })
    .from(leads)
    .where(where)
    .groupBy(leads.status);

  // Latest verification per lead
  // NOTE: select fields must be plain SQL expressions — column objects only work
  // when their table is the query's FROM, not a raw subquery alias.
  const verification = await db
    .select({
      status: sql<string>`v.status`,
      count: sql<number>`count(*)::int`,
    })
    .from(
      sql`(
        SELECT DISTINCT ON (lead_id) lead_id, status
        FROM ${emailVerifications}
        WHERE workspace_id = ${workspaceId}
          AND lead_id IN (SELECT id FROM ${leads} WHERE ${where})
        ORDER BY lead_id, verified_at DESC
      ) v`,
    )
    .groupBy(sql`v.status`);

  const classification = await db
    .select({
      buyerType: sql<string>`c.buyer_type`,
      count: sql<number>`count(*)::int`,
    })
    .from(
      sql`(
        SELECT DISTINCT ON (lead_id) lead_id, buyer_type
        FROM ${aiClassifications}
        WHERE workspace_id = ${workspaceId}
          AND lead_id IN (SELECT id FROM ${leads} WHERE ${where})
        ORDER BY lead_id, created_at DESC
      ) c`,
    )
    .groupBy(sql`c.buyer_type`);

  const outreach = await db
    .select({
      status: outreachMessages.status,
      count: sql<number>`count(*)::int`,
    })
    .from(outreachMessages)
    .where(sql`${outreachMessages.workspaceId} = ${workspaceId} AND ${outreachMessages.leadId} IN (SELECT id FROM ${leads} WHERE ${where})`)
    .groupBy(outreachMessages.status);

  const interested = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(leads)
    .where(sql`${where} AND ${leads.status} IN ('interested','replied')`);

  const byProductCategory = await db
    .select({ category: products.category, count: sql<number>`count(*)::int` })
    .from(products)
    .where(
      f.productCategory
        ? sql`${products.workspaceId} = ${workspaceId} AND ${products.category} = ${f.productCategory}`
        : sql`${products.workspaceId} = ${workspaceId}`,
    )
    .groupBy(products.category);

  const qualifiedRows = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(leads)
    .where(sql`${where} AND ${leads.status} = 'qualified'`);

  const outreachMap = Object.fromEntries(outreach.map((o) => [o.status, o.count]));
  const sent = (outreachMap.sent || 0) + (outreachMap.replied || 0);
  const delivered = outreachMap.sent || 0; // provider-accepted (delivery not confirmed)
  const replied = outreachMap.replied || 0;

  return {
    totals: {
      leads: counts?.total || 0,
      uniqueCompanies: counts?.companies || 0,
      withEmail: counts?.withEmail || 0,
      qualified: qualifiedRows[0]?.c || 0,
      interested: interested[0]?.count || 0,
    },
    bySource,
    byCountry,
    byStatus,
    byProductCategory,
    verification: verification.map((v) => ({ status: v.status, count: v.count })),
    classification: classification.map((c) => ({ buyerType: c.buyerType, count: c.count })),
    outreach: {
      byStatus: outreach,
      drafted: outreachMap.draft || 0,
      sent,
      deliveredProviderAccepted: delivered,
      failed: outreachMap.failed || 0,
      replied,
      responseRate: sent > 0 ? Math.round((replied / sent) * 1000) / 10 : 0,
      deliveryRate: sent > 0 ? Math.round((delivered / sent) * 1000) / 10 : 0,
    },
    definitions: {
      scope: "All lead-derived breakdowns (verification, classification, outreach) count only leads matching the active filters; product-category counts reflect the catalogue, narrowed when productCategory is given.",
      drafted: "Messages saved but never submitted to a provider.",
      sent: "Provider accepted the send (or manually marked sent). Delivery is not confirmed without webhooks.",
      responseRate: "replied / (sent + replied-marked messages).",
      deliveryRate: "provider-accepted / total attempts with a provider result.",
    },
  };
}

export async function overviewKpis(workspaceId: string) {
  const leadStats = await db
    .select({
      total: sql<number>`count(*)::int`,
      companies: sql<number>`count(distinct lower(coalesce(nullif(${leads.companyName},''), ${leads.email})))::int`,
      demo: sql<number>`count(*) filter (where ${leads.isDemo})::int`,
    })
    .from(leads)
    .where(sql`${leads.workspaceId} = ${workspaceId}`);

  const emailStats = await db
    .select({
      status: sql<string>`v.status`,
      count: sql<number>`count(*)::int`,
    })
    .from(
      sql`(
        SELECT DISTINCT ON (lead_id) lead_id, status
        FROM ${emailVerifications}
        WHERE workspace_id = ${workspaceId}
        ORDER BY lead_id, verified_at DESC
      ) v`,
    )
    .groupBy(sql`v.status`);

  const classStats = await db
    .select({ buyerType: sql<string>`c.buyer_type`, count: sql<number>`count(*)::int` })
    .from(
      sql`(
        SELECT DISTINCT ON (lead_id) lead_id, buyer_type
        FROM ${aiClassifications}
        WHERE workspace_id = ${workspaceId}
        ORDER BY lead_id, created_at DESC
      ) c`,
    )
    .groupBy(sql`c.buyer_type`);

  const msgStats = await db
    .select({ status: outreachMessages.status, count: sql<number>`count(*)::int` })
    .from(outreachMessages)
    .where(sql`${outreachMessages.workspaceId} = ${workspaceId}`)
    .groupBy(outreachMessages.status);

  const trend = await db
    .select({
      day: sql<string>`to_char(${leads.discoveredAt}, 'YYYY-MM-DD')`,
      count: sql<number>`count(*)::int`,
    })
    .from(leads)
    .where(sql`${leads.workspaceId} = ${workspaceId}`)
    .groupBy(sql`1`)
    .orderBy(sql`1`)
    .limit(30);

  const recentLeads = await db
    .select()
    .from(leads)
    .where(sql`${leads.workspaceId} = ${workspaceId}`)
    .orderBy(sql`${leads.createdAt} DESC`)
    .limit(8);

  const recentActivity = await db
    .select()
    .from(activityLogs)
    .where(sql`${activityLogs.workspaceId} = ${workspaceId}`)
    .orderBy(sql`${activityLogs.createdAt} DESC`)
    .limit(12);

  const verMap = Object.fromEntries(emailStats.map((v) => [v.status, v.count]));
  const clsMap = Object.fromEntries(classStats.map((c) => [c.buyerType, c.count]));
  const msgMap = Object.fromEntries(msgStats.map((m) => [m.status, m.count]));

  return {
    totalProspects: leadStats[0]?.total || 0,
    uniqueCompanies: leadStats[0]?.companies || 0,
    demoProspects: leadStats[0]?.demo || 0,
    validEmails: verMap.valid || 0,
    invalidEmails: verMap.invalid || 0,
    riskyEmails: verMap.risky || 0,
    pendingVerification: (leadStats[0]?.total || 0) - emailStats.reduce((a, b) => a + b.count, 0),
    b2b: clsMap.B2B || 0,
    individual: clsMap.INDIVIDUAL || 0,
    potentialBusiness: clsMap.POTENTIAL_BUSINESS || 0,
    uncertain: clsMap.UNCERTAIN || 0,
    unclassified: Math.max(0, (leadStats[0]?.total || 0) - classStats.reduce((a, b) => a + b.count, 0)),
    drafted: msgMap.draft || 0,
    sent: (msgMap.sent || 0) + (msgMap.replied || 0),
    replies: msgMap.replied || 0,
    failed: msgMap.failed || 0,
    trend,
    recentLeads,
    recentActivity,
  };
}
