import { eq } from "drizzle-orm";
import { db } from "@/db";
import { providerIntegrations } from "@/db/schema";
import { ADAPTERS } from "@/lib/discovery";
import { EMAIL_PROVIDERS, getActiveEmailProvider } from "@/lib/email-providers";
import { geminiConfigured, geminiModel } from "@/lib/classification";
import { recordProvider } from "@/lib/pipeline-service";

export type ProviderInfo = {
  key: string; name: string; category: "Discovery" | "Email verification" | "AI classification" | "Email delivery" | "File storage";
  envVars: string[]; configured: boolean; implemented: boolean; mode: string; description: string; testable: boolean;
  lastSuccessAt: Date | null; lastTestedAt: Date | null; lastError: string | null; active?: boolean;
};

export async function listProviders(ws: string): Promise<ProviderInfo[]> {
  const state = await db.select().from(providerIntegrations).where(eq(providerIntegrations.workspaceId, ws));
  const st = (k: string) => state.find((s) => s.providerKey === k);
  const active = getActiveEmailProvider();
  const base: Omit<ProviderInfo, "lastSuccessAt" | "lastTestedAt" | "lastError">[] = [
    ...ADAPTERS.map((a) => ({
      key: a.key, name: a.name, category: "Discovery" as const, envVars: a.envVars, configured: a.isConfigured(), implemented: a.implemented,
      mode: a.isConfigured() ? "Live API" : a.implemented ? "Requires configuration" : "No API adapter – manual / CSV only", description: a.description, testable: a.implemented,
    })),
    {
      key: "basic_dns", name: "Basic DNS / MX validation", category: "Email verification", envVars: [], configured: true, implemented: true,
      mode: "Built-in (domain-level only, not mailbox verification)", description: "Syntax, domain and MX record checks. Cannot confirm a mailbox exists.", testable: false,
    },
    {
      key: "zerobounce", name: "ZeroBounce", category: "Email verification", envVars: ["ZEROBOUNCE_API_KEY"], configured: !!process.env.ZEROBOUNCE_API_KEY, implemented: true,
      mode: process.env.ZEROBOUNCE_API_KEY ? "Live API (mailbox-level)" : "Requires configuration", description: "Optional third-party mailbox verification.", testable: true,
    },
    {
      key: "gemini", name: `Google Gemini (${geminiModel()})`, category: "AI classification", envVars: ["GEMINI_API_KEY", "GEMINI_MODEL (optional)"], configured: geminiConfigured(), implemented: true,
      mode: geminiConfigured() ? "Live API" : "Not configured – rules-based fallback is used and labelled", description: "Structured buyer classification with strict response validation.", testable: true,
    },
    ...EMAIL_PROVIDERS.map((p) => ({
      key: p.key, name: p.name, category: "Email delivery" as const,
      envVars: p.key === "smtp" ? ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "EMAIL_FROM"] : ["RESEND_API_KEY", "EMAIL_FROM"],
      configured: p.isConfigured(), implemented: true, active: active?.key === p.key,
      mode: p.isConfigured() ? (active?.key === p.key ? "Live – active sender" : "Configured (inactive)") : "Not configured – drafts only", description: "Used for approved outreach sends with List-Unsubscribe header.", testable: true,
    })),
    { key: "local_storage", name: "Local private file storage", category: "File storage", envVars: ["STORAGE_DIR (optional)"], configured: true, implemented: true, mode: "Private disk storage, served only via authenticated API", description: "Catalogue PDFs and images. Swap StorageService for S3/Supabase in production.", testable: false },
  ];
  return base.map((b) => ({ ...b, lastSuccessAt: st(b.key)?.lastSuccessAt ?? null, lastTestedAt: st(b.key)?.lastTestedAt ?? null, lastError: st(b.key)?.lastError ?? null }));
}

export async function testProvider(ws: string, key: string): Promise<string> {
  try {
    let msg: string;
    if (key === "gemini") {
      if (!geminiConfigured()) throw new Error("GEMINI_API_KEY is not set");
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${geminiModel()}`, { headers: { "x-goog-api-key": process.env.GEMINI_API_KEY! }, signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error(`Gemini API responded HTTP ${r.status}`);
      msg = "Gemini API key accepted and model is reachable";
    } else if (key === "zerobounce") {
      if (!process.env.ZEROBOUNCE_API_KEY) throw new Error("ZEROBOUNCE_API_KEY is not set");
      const r = await fetch(`https://api.zerobounce.net/v2/getcredits?api_key=${encodeURIComponent(process.env.ZEROBOUNCE_API_KEY)}`, { signal: AbortSignal.timeout(10000) });
      const j = (await r.json().catch(() => ({}))) as { Credits?: string };
      if (!r.ok || j.Credits === undefined || j.Credits === "-1") throw new Error("ZeroBounce rejected the API key");
      msg = `ZeroBounce key accepted (${j.Credits} credits)`;
    } else if (key === "smtp" || key === "resend") {
      const p = EMAIL_PROVIDERS.find((e) => e.key === key)!;
      if (!p.isConfigured()) throw new Error("Provider is not configured (missing environment variables)");
      msg = await p.test();
    } else if (key === "google_search") {
      const a = ADAPTERS.find((x) => x.key === key)!;
      await a.search({ product: "test", country: "United States", source: key });
      msg = "Google Programmable Search responded successfully";
    } else throw new Error("This provider has no testable live connection");
    await recordProvider(ws, key, true);
    return msg;
  } catch (e) {
    await recordProvider(ws, key, false, (e as Error).message);
    throw e;
  }
}
