import { eq, and } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { providerIntegrations } from "@/db/schema";
import { ApiError, parseBody, route } from "@/lib/api";
import { geminiConfigured } from "@/lib/gemini";
import { emailProviderConfigured, verifySmtpConnection } from "@/lib/outreach";

type ProviderDef = {
  kind: string;
  provider: string;
  label: string;
  env: string[];
  configured: boolean;
  testable: boolean;
  note: string;
};

function defs(): ProviderDef[] {
  const gse = !!process.env.GOOGLE_CSE_API_KEY && !process.env.GOOGLE_CSE_API_KEY.startsWith("your-") &&
    !!process.env.GOOGLE_CSE_ID && !process.env.GOOGLE_CSE_ID.startsWith("your-");
  const email = emailProviderConfigured();
  return [
    { kind: "ai", provider: "gemini", label: "Google Gemini classification", env: ["GEMINI_API_KEY", "GEMINI_MODEL"], configured: geminiConfigured(), testable: true, note: geminiConfigured() ? "AI classification enabled" : "Rules-based fallback in use (clearly labelled)" },
    { kind: "verification", provider: "zerobounce", label: "ZeroBounce mailbox verification", env: ["ZEROBOUNCE_API_KEY"], configured: !!process.env.ZEROBOUNCE_API_KEY && !process.env.ZEROBOUNCE_API_KEY.startsWith("your-"), testable: true, note: "Without it: syntax + DNS/MX only (domain_level_only)" },
    { kind: "email", provider: email.provider === "resend" ? "resend" : "smtp", label: "Email delivery", env: ["EMAIL_FROM", "SMTP_HOST", "SMTP_USER", "SMTP_PASS", "RESEND_API_KEY"], configured: !!email.provider, testable: true, note: email.reason },
    { kind: "discovery", provider: "google_cse", label: "Google Programmable Search", env: ["GOOGLE_CSE_API_KEY", "GOOGLE_CSE_ID"], configured: gse, testable: true, note: gse ? "Automated discovery enabled" : "Requires configuration; manual research + CSV available" },
    { kind: "discovery", provider: "linkedin", label: "LinkedIn search", env: [], configured: false, testable: false, note: "No approved public API — manual research workspace only (no scraping)" },
    { kind: "discovery", provider: "importyeti", label: "ImportYeti", env: [], configured: false, testable: false, note: "No public API — manual research or licensed exports" },
  ];
}

/**
 * GET /api/integrations — provider status from environment (never exposes
 * secret values). Presence of credentials alone is reported as
 * "not_tested", NOT "connected": that status is only earned by a successful
 * connection test (POST below), whose result is persisted per workspace.
 */
export const GET = route(async ({ auth }) => {
  const stored = await db
    .select()
    .from(providerIntegrations)
    .where(eq(providerIntegrations.workspaceId, auth.workspace.id));

  const items = defs().map((d) => {
    const rec = stored.find((s) => s.kind === d.kind && s.provider === d.provider);
    const status = !d.configured
      ? "not_configured"
      : rec?.status === "connected"
        ? "connected"
        : rec?.status === "error"
          ? "error"
          : "not_tested";
    return {
      ...d,
      status,
      note: status === "not_tested"
        ? `${d.note} Credentials are present but untested — use “Test connection”.`
        : d.note,
      lastSuccessAt: rec?.lastSuccessAt || null,
      lastError: rec?.lastError || null,
    };
  });
  return { items };
});

/** Actually exercise a provider's credentials (no secrets are returned or stored). */
async function testProvider(def: ProviderDef): Promise<{ ok: boolean; error?: string }> {
  try {
    if (def.provider === "smtp") return verifySmtpConnection();
    if (def.provider === "resend") {
      const res = await fetch("https://api.resend.com/domains", {
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
        signal: AbortSignal.timeout(10_000),
      });
      return res.ok ? { ok: true } : { ok: false, error: `Resend HTTP ${res.status}: ${(await res.text()).slice(0, 200)}` };
    }
    if (def.provider === "gemini") {
      const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(process.env.GEMINI_API_KEY!)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      return res.ok ? { ok: true } : { ok: false, error: `Gemini HTTP ${res.status}: ${(await res.text()).slice(0, 200)}` };
    }
    if (def.provider === "zerobounce") {
      const url = `https://api.zerobounce.net/v2/getcredits?api_key=${encodeURIComponent(process.env.ZEROBOUNCE_API_KEY!)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) return { ok: false, error: `ZeroBounce HTTP ${res.status}` };
      const json = (await res.json().catch(() => null)) as { success?: boolean } | null;
      return json?.success === false ? { ok: false, error: "ZeroBounce rejected the API key" } : { ok: true };
    }
    if (def.provider === "google_cse") {
      const url =
        `https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(process.env.GOOGLE_CSE_API_KEY!)}` +
        `&cx=${encodeURIComponent(process.env.GOOGLE_CSE_ID!)}&q=test&num=1`;
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      return res.ok ? { ok: true } : { ok: false, error: `Google CSE HTTP ${res.status}: ${(await res.text()).slice(0, 200)}` };
    }
    return { ok: false, error: "Provider has no testable API" };
  } catch (e) {
    return { ok: false, error: (e as Error).message.slice(0, 300) };
  }
}

const testSchema = z.object({
  kind: z.string().min(1).max(50),
  provider: z.string().min(1).max(50),
});

/**
 * POST /api/integrations {kind, provider} — run a live connection test and
 * persist the outcome (status/lastSuccessAt/lastError) for this workspace.
 */
export const POST = route(async ({ req, auth }) => {
  const input = await parseBody(req, testSchema);
  const defsNow = defs();
  let def = defsNow.find((d) => d.kind === input.kind && d.provider === input.provider);
  // Email kind may be recorded under either smtp/resend depending on current config.
  if (!def && input.kind === "email") def = defsNow.find((d) => d.kind === "email");
  if (!def) throw new ApiError(404, "Unknown provider", "not_found");
  if (!def.testable) {
    throw new ApiError(400, `${def.label} has no approved API to test; it remains a manual-research connector.`, "not_testable");
  }
  if (!def.configured) {
    throw new ApiError(400, `${def.label} is not configured (missing: ${def.env.join(", ")}).`, "not_configured");
  }

  const result = await testProvider(def);
  const status = result.ok ? "connected" : "error";
  await db
    .insert(providerIntegrations)
    .values({
      workspaceId: auth.workspace.id,
      kind: def.kind,
      provider: def.provider,
      status,
      lastSuccessAt: result.ok ? new Date() : null,
      lastError: result.ok ? null : result.error || "Connection test failed",
    })
    .onConflictDoUpdate({
      target: [providerIntegrations.workspaceId, providerIntegrations.kind, providerIntegrations.provider],
      set: {
        status,
        lastSuccessAt: result.ok ? new Date() : undefined,
        lastError: result.ok ? null : result.error || "Connection test failed",
        updatedAt: new Date(),
      },
    });

  return { kind: def.kind, provider: def.provider, status, ok: result.ok, error: result.error || null };
});
