import dns from "dns/promises";
import { checkEmailSyntax, type SyntaxResult } from "@/lib/email-syntax";

export type VerificationDetail = {
  status: "valid" | "invalid" | "risky" | "disposable" | "unknown" | "pending";
  provider: string;
  level: "mailbox" | "domain_level_only" | "syntax_only";
  details: Record<string, unknown>;
};

const DISPOSABLE_NOTE = "Domain is a known disposable/temporary email provider.";

/**
 * Basic verification: syntax → DNS/MX → (optional) ZeroBounce mailbox check.
 * Never claims mailbox-level validity without a configured provider.
 */
export async function verifyEmail(email: string): Promise<VerificationDetail> {
  const syn: SyntaxResult = checkEmailSyntax(email);
  if (!syn.valid) {
    return {
      status: "invalid",
      provider: "basic_syntax",
      level: "syntax_only",
      details: { reason: syn.reason },
    };
  }
  if (syn.isDisposable) {
    return {
      status: "disposable",
      provider: "basic_disposable_list",
      level: "domain_level_only",
      details: { domain: syn.domain, note: DISPOSABLE_NOTE },
    };
  }

  const details: Record<string, unknown> = { domain: syn.domain, roleAccount: !!syn.isRoleAccount };
  let mx = false;
  let dnsOk = false;
  try {
    const records = await dns.resolveMx(syn.domain!);
    mx = records.length > 0;
    details.mxRecords = records.slice(0, 5).map((r) => `${r.exchange}:${r.priority}`);
  } catch (e) {
    details.mxDnsError = (e as Error).message.slice(0, 200);
  }
  try {
    await dns.resolve4(syn.domain!);
    dnsOk = true;
    details.aRecord = true;
  } catch (e) {
    details.aDnsError = (e as Error).message.slice(0, 200);
  }

  const zerobounce = process.env.ZEROBOUNCE_API_KEY;
  if (zerobounce && !zerobounce.startsWith("your-")) {
    try {
      const zb = await runZeroBounce(zerobounce, email);
      if (zb) return zb;
    } catch (e) {
      details.zerobounceError = (e as Error).message.slice(0, 200);
    }
  }

  if (!dnsOk && !mx) {
    return { status: "invalid", provider: "basic_dns_mx", level: "domain_level_only", details };
  }
  if (!mx) {
    return { status: "risky", provider: "basic_dns_mx", level: "domain_level_only", details };
  }
  if (syn.isRoleAccount) {
    return { status: "risky", provider: "basic_dns_mx", level: "domain_level_only", details };
  }
  // Domain accepts mail — mailbox itself NOT verified.
  return { status: "valid", provider: "basic_dns_mx", level: "domain_level_only", details };
}

async function runZeroBounce(key: string, email: string): Promise<VerificationDetail | null> {
  const url = `https://api.zerobounce.net/v2/validate?api_key=${encodeURIComponent(key)}&email=${encodeURIComponent(email)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`ZeroBounce HTTP ${res.status}`);
  const json = (await res.json()) as { status?: string; sub_status?: string; reason?: string };
  const map: Record<string, VerificationDetail["status"]> = {
    valid: "valid", invalid: "invalid", catch_all: "risky", unknown: "unknown", spamtrap: "invalid", role_based: "risky",
  };
  const status = map[(json.status || "").toLowerCase()] || "unknown";
  return {
    status,
    provider: "zerobounce",
    level: "mailbox",
    details: { providerStatus: json.status, subStatus: json.sub_status, reason: json.reason },
  };
}
