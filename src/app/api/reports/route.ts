import { z } from "zod";
import { parseQuery, route } from "@/lib/api";
import { getReport, recentActivity } from "@/lib/reports";
import { toCsv } from "@/lib/leads-core";

const q = z.object({
  from: z.string().optional(), to: z.string().optional(), productId: z.string().uuid().optional(), country: z.string().optional(),
  state: z.string().optional(), city: z.string().optional(), source: z.string().optional(), origin: z.string().optional(),
  format: z.enum(["json", "csv"]).default("json"), withActivity: z.string().optional(),
});

export const GET = route(async ({ req, auth }) => {
  const { format, withActivity, ...f } = parseQuery(req, q);
  const clean = Object.fromEntries(Object.entries(f).filter(([, v]) => v)) as typeof f;
  const r = await getReport(auth.workspaceId, clean);
  if (format === "csv") {
    const rows: Record<string, unknown>[] = [
      ...Object.entries(r.kpis).map(([metric, value]) => ({ section: "kpi", name: metric, value })),
      ...r.bySource.map((x) => ({ section: "leads_by_source", name: x.name, value: x.value })),
      ...r.byCountry.map((x) => ({ section: "leads_by_country", name: x.name, value: x.value })),
      ...r.byState.map((x) => ({ section: "leads_by_state", name: x.name, value: x.value })),
      ...r.byCity.map((x) => ({ section: "leads_by_city", name: x.name, value: x.value })),
      ...r.byProduct.map((x) => ({ section: "leads_by_product", name: x.name, value: x.value })),
      ...r.classification.map((x) => ({ section: "classification", name: x.name, value: x.value })),
      ...r.outreach.map((x) => ({ section: "outreach", name: x.name, value: x.value })),
    ];
    return new Response(toCsv(rows, ["section", "name", "value"]), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="report-${new Date().toISOString().slice(0, 10)}.csv"` },
    });
  }
  return withActivity ? { ...r, activity: await recentActivity(auth.workspaceId, 12) } : r;
});
