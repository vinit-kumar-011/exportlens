import { z } from "zod";
import { ApiError, parseBody, route } from "@/lib/api";
import { analyzeImportRows, importLeads, loadPool } from "@/lib/lead-service";
import { rateLimit } from "@/lib/rate-limit";

const schema = z.object({
  rows: z.array(z.record(z.string(), z.unknown())).min(1).max(2000),
  origin: z.enum(["csv_import", "json_import", "bulk_paste", "api", "demo"]),
  dryRun: z.boolean().default(false),
  decisions: z.record(z.string(), z.enum(["skip", "merge", "create"])).default({}),
  defaultDecision: z.enum(["skip", "merge", "create"]).default("skip"),
});

export const POST = route(async ({ req, auth }) => {
  rateLimit(`import:${auth.workspaceId}`, 20, 60_000);
  const b = await parseBody(req, schema);
  if (b.dryRun) {
    const analysis = analyzeImportRows(b.rows, await loadPool(auth.workspaceId));
    return {
      summary: {
        total: analysis.length,
        new: analysis.filter((a) => a.state === "new").length,
        duplicates: analysis.filter((a) => a.state === "duplicate").length,
        rejected: analysis.filter((a) => a.state === "rejected").length,
      },
      rows: analysis,
    };
  }
  if (b.origin === "demo") throw new ApiError(400, "Use the demo loader to add demo data");
  return importLeads(auth, b.rows, b.origin, b.decisions, b.defaultDecision);
});
