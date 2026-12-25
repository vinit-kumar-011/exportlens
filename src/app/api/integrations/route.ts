import { eq } from "drizzle-orm";
import { db } from "@/db";
import { providerIntegrations } from "@/db/schema";
import { route } from "@/lib/api";
import { geminiConfigured } from "@/lib/gemini";
import { emailProviderConfigured } from "@/lib/outreach";

type ProviderDef = {
  kind: string;
  provider: string;
  label: string;
  env: string[];
  configured: boolean;
  note: string;
};

function defs(): ProviderDef[] {
  const gse = !!process.env.GOOGLE_CSE_API_KEY && !process.env.GOOGLE_CSE_API_KEY.startsWith("your-") &&
    !!process.env.GOOGLE_CSE_ID && !process.env.GOOGLE_CSE_ID.startsWith("your-");
  const email = emailProviderConfigured();
  return [
    { kind: "ai", provider: "gemini", label: "Google Gemini classification", env: ["GEMINI_API_KEY", "GEMINI_MODEL"], configured: geminiConfigured(), note: geminiConfigured() ? "AI classification enabled" : "Rules-based fallback in use (clearly labelled)" },
    { kind: "verification", provider: "zerobounce", label: "ZeroBounce mailbox verification", env: ["ZEROBOUNCE_API_KEY"], configured: !!process.env.ZEROBOUNCE_API_KEY && !process.env.ZEROBOUNCE_API_KEY.startsWith("your-"), note: "Without it: syntax + DNS/MX only (domain_level_only)" },
    { kind: "email", provider: email.provider || "smtp", label: "Email delivery", env: ["EMAIL_FROM", "SMTP_HOST", "SMTP_USER", "SMTP_PASS", "RESEND_API_KEY"], configured: !!email.provider, note: email.reason },
    { kind: "discovery", provider: "google_cse", label: "Google Programmable Search", env: ["GOOGLE_CSE_API_KEY", "GOOGLE_CSE_ID"], configured: gse, note: gse ? "Automated discovery enabled" : "Requires configuration; manual research + CSV available" },
    { kind: "discovery", provider: "linkedin", label: "LinkedIn search", env: [], configured: false, note: "No approved public API — manual research workspace only (no scraping)" },
    { kind: "discovery", provider: "importyeti", label: "ImportYeti", env: [], configured: false, note: "No public API — manual research or licensed exports" },
  ];
}

/** GET /api/integrations — provider status from environment (never exposes secret values). */
export const GET = route(async ({ auth }) => {
  const stored = await db
    .select()
    .from(providerIntegrations)
    .where(eq(providerIntegrations.workspaceId, auth.workspace.id));

  const items = defs().map((d) => {
    const rec = stored.find((s) => s.kind === d.kind && s.provider === d.provider);
    return {
      ...d,
      status: d.configured ? "connected" : "not_configured",
      lastSuccessAt: rec?.lastSuccessAt || null,
      lastError: rec?.lastError || null,
    };
  });
  return { items };
});
