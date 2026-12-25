import { route } from "@/lib/api";
import { DEMO_LEADS, loadDemoData, resetDemoData } from "@/lib/demo-data";
import { logActivity } from "@/lib/activity";

/** POST /api/demo — load the clearly-labelled synthetic demo dataset. */
export const POST = route(async ({ auth }) => {
  const res = await loadDemoData(auth.workspace.id);
  if (res.created > 0) {
    await logActivity(auth.workspace.id, "demo.loaded", `Loaded ${res.created} DEMO-labelled prospects`);
  }
  return { ...res, total: DEMO_LEADS.length };
});

/** DELETE /api/demo — remove demo rows (Settings → Reset demo). */
export const DELETE = route(async ({ auth }) => {
  const res = await resetDemoData(auth.workspace.id);
  await logActivity(auth.workspace.id, "demo.reset", `Removed ${res.deleted} demo prospect(s)`);
  return res;
});
