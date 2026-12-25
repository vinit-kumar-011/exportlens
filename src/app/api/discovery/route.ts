import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { discoverySearches, leads } from "@/db/schema";
import { parseBody, route } from "@/lib/api";
import { getAdapter, researchLinks, type DiscoveryQuery } from "@/lib/discovery";
import { logActivity } from "@/lib/activity";
import { DEMO_LEADS } from "@/lib/demo-data";

const searchSchema = z.object({
  mode: z.enum(["automated", "manual", "demo"]).default("manual"),
  provider: z.string().max(50).default("other"),
  product: z.string().max(200).optional(),
  keywords: z.string().max(300).optional(),
  country: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  city: z.string().max(100).optional(),
  buyerType: z.string().max(100).optional(),
  companyType: z.string().max(100).optional(),
  saveDemo: z.boolean().optional(),
});

/** POST /api/discovery — run a search (automated adapter / manual links / demo dataset). */
export const POST = route(async ({ req, auth }) => {
  const q = await parseBody(req, searchSchema);
  const query: DiscoveryQuery = {
    product: q.product, keywords: q.keywords, country: q.country, state: q.state,
    city: q.city, buyerType: q.buyerType, companyType: q.companyType, source: q.provider,
  };

  if (q.mode === "demo") {
    const needle = [q.product, q.keywords, q.city, q.state, q.country]
      .filter(Boolean).join(" ").toLowerCase();
    const results = DEMO_LEADS.filter((d) => {
      if (!needle) return true;
      const hay = `${d.productInterest} ${d.companyName} ${d.city} ${d.state} ${d.country} ${d.buyerCategory} ${d.notes}`.toLowerCase();
      return needle.split(/\s+/).every((w) => hay.includes(w));
    }).slice(0, 20);

    let saved = 0;
    if (q.saveDemo && results.length) {
      for (const d of results) {
        const [row] = await db
          .select({ id: leads.id })
          .from(leads)
          .where(sql`${leads.workspaceId} = ${auth.workspace.id} AND ${leads.email} = ${d.email}`)
          .limit(1);
        if (row) continue;
        await db.insert(leads).values({
          workspaceId: auth.workspace.id,
          ...d,
          status: "pending_classification",
          isDemo: true,
          origin: "demo",
          sourcePlatform: d.sourcePlatform || "demo",
        });
        saved++;
      }
    }

    const record = await db
      .insert(discoverySearches)
      .values({
        workspaceId: auth.workspace.id,
        mode: "demo",
        provider: "demo",
        query: q as never,
        status: "completed",
        resultCount: results.length,
        message: saved ? `${results.length} demo result(s), ${saved} saved` : `${results.length} demo result(s)`,
      })
      .returning();
    await logActivity(auth.workspace.id, "discovery.demo", `Demo search returned ${results.length} result(s)`);
    return { search: record, results, savedCount: saved, links: [] };
  }

  if (q.mode === "automated") {
    const adapter = getAdapter(q.provider);
    const result = await adapter.search(query);
    await db.insert(discoverySearches).values({
      workspaceId: auth.workspace.id,
      mode: "automated",
      provider: adapter.id,
      query: q as never,
      status: result.status,
      resultCount: result.results.length,
      message: result.message,
    });
    return { result, links: result.links || researchLinks(query) };
  }

  // Manual research: generated shortcuts only — no extraction is claimed.
  const links = researchLinks(query);
  await db.insert(discoverySearches).values({
    workspaceId: auth.workspace.id,
    mode: "manual",
    provider: q.provider,
    query: q as never,
    status: "completed",
    resultCount: 0,
    message: "Manual research shortcuts generated",
  });
  return { links, results: [] };
});

/** GET /api/discovery — search history + provider status list. */
export const GET = route(async ({ auth }) => {
  const history = await db
    .select()
    .from(discoverySearches)
    .where(eq(discoverySearches.workspaceId, auth.workspace.id))
    .orderBy(sql`${discoverySearches.createdAt} DESC`)
    .limit(30);
  return { history };
});
