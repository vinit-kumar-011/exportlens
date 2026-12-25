import { route } from "@/lib/api";
import { overviewKpis } from "@/lib/reports";

/** GET /api/overview — dashboard KPIs, all derived from database rows. */
export const GET = route(async ({ auth }) => overviewKpis(auth.workspace.id));
