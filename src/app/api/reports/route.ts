import { route } from "@/lib/api";
import { buildReport, type ReportFilters } from "@/lib/reports";

/** GET /api/reports?from&to&source&country&productCategory — all metrics computed from persisted rows. */
export const GET = route(async ({ req, auth }) => {
  const url = new URL(req.url);
  const filters: ReportFilters = {
    from: url.searchParams.get("from") || undefined,
    to: url.searchParams.get("to") || undefined,
    source: url.searchParams.get("source") || undefined,
    country: url.searchParams.get("country") || undefined,
    productCategory: url.searchParams.get("productCategory") || undefined,
  };
  return buildReport(auth.workspace.id, filters);
});
