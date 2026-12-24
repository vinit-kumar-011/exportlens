import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { discoverySearches } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { ADAPTERS, demoSearch, getAdapter, ProviderNotConfiguredError } from "@/lib/discovery";
import { rateLimit } from "@/lib/rate-limit";
import { recordProvider } from "@/lib/pipeline-service";

export const GET = route(async ({ auth }) => db.select().from(discoverySearches).where(eq(discoverySearches.workspaceId, auth.workspaceId)).orderBy(desc(discoverySearches.createdAt)).limit(25));

const schema = z.object({
  mode: z.enum(["live", "demo"]),
  product: z.string().trim().min(1, "Product category is required").max(150),
  keywords: z.string().trim().max(200).optional(),
  country: z.string().trim().min(1).max(80),
  state: z.string().trim().max(80).optional(),
  city: z.string().trim().max(80).optional(),
  buyerType: z.string().trim().max(100).optional(),
  companyType: z.string().trim().max(100).optional(),
  source: z.string().trim().min(1).max(50),
});

export const POST = route(async ({ req, auth }) => {
  rateLimit(`discovery:${auth.workspaceId}`, 20, 60_000);
  const p = await parseBody(req, schema);
  const log = (status: string, count: number, error?: string) =>
    db.insert(discoverySearches).values({ workspaceId: auth.workspaceId, userId: auth.userId, params: p, mode: p.mode, sourcePlatform: p.source, status, resultCount: count, error: error ?? null });
  if (p.mode === "demo") {
    const results = demoSearch(p);
    await log("success", results.length);
    return { mode: "demo", label: "Demonstration dataset – synthetic prospects, not live data", results };
  }
  const adapter = getAdapter(p.source);
  if (!adapter) throw new ApiError(400, `Unknown source. Available: ${ADAPTERS.map((a) => a.key).join(", ")}`);
  try {
    const results = await adapter.search(p);
    await recordProvider(auth.workspaceId, adapter.key, true);
    await log("success", results.length);
    return { mode: "live", label: `Live results from ${adapter.name}. Candidates require manual review.`, results };
  } catch (e) {
    if (e instanceof ProviderNotConfiguredError) {
      await log("requires_configuration", 0, e.message);
      return { mode: "live", requiresConfiguration: true, provider: adapter.name, missing: e.missing, message: e.message, results: [] };
    }
    await recordProvider(auth.workspaceId, adapter.key, false, (e as Error).message);
    await log("error", 0, (e as Error).message);
    throw new ApiError(502, `${adapter.name} request failed: ${(e as Error).message}`, "provider_error");
  }
});
