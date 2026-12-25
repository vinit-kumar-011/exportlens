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
 * Classify a DNS failure:
 *  - nxdomain: authoritative "name does not exist" (ENOTFOUND)
 *  - no_data:  name exists but has no records of this type (ENODATA)
 *  - transient: SERVFAIL/timeout/refused/network — retry may succeed
 *  - other:    anything else (treat as inconclusive, never as proof)
 */
export type DnsKind = "ok" | "nxdomain" | "no_data" | "transient" | "other";

export function dnsErrorKind(e: unknown): DnsKind {
  const code = (e as { code?: string } | null)?.code || "";
  if (code === "ENOTFOUND") return "nxdomain";
  if (code === "ENODATA") return "no_data";
  if (["ESERVFAIL", "ETIMEOUT", "EAI_AGAIN", "ECONNREFUSED", "ECONNRESET", "REFUSED"].includes(code)) return "transient";
  const msg = (e as Error | null)?.message || "";
  if (/timeout|timed out/i.test(msg) && /query|dns|ETIMEDOUT|EAI_AGAIN/i.test(msg)) return "transient";
  if (/\bSERVFAIL\b/i.test(msg)) return "transient";
  return "other";
}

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
  let aOk = false;
  let mxKind: DnsKind = "other";
  let aKind: DnsKind = "other";
  try {
    const records = await dns.resolveMx(syn.domain!);
    mx = records.length > 0;
    mxKind = mx ? "ok" : "no_data";
    details.mxRecords = records.slice(0, 5).map((r) => `${r.exchange}:${r.priority}`);
  } catch (e) {
    mxKind = dnsErrorKind(e);
    details.mxDnsError = (e as Error).message.slice(0, 200);
    details.mxDnsErrorKind = mxKind;
  }
  try {
    await dns.resolve4(syn.domain!);
    aOk = true;
    aKind = "ok";
    details.aRecord = true;
  } catch (e) {
    aKind = dnsErrorKind(e);
    details.aDnsError = (e as Error).message.slice(0, 200);
    details.aDnsErrorKind = aKind;
  }

  const zerobounce = process.env.ZEROBOUNCE_API_KEY;
  if (zerobounce && !zerobounce.startsWith("your-")) {
    try {
      const zb = await runZeroBounce(zerobounce, email);
      if (zb) return zb;
    } catch (e) {
      details.zerobounceError = (e as Error).message.slice(0, 200);
      // Provider failure must not silently downgrade to a confident DNS verdict:
      // fall through to the DNS evidence below, which yields "unknown" when
      // the DNS picture is also inconclusive.
    }
  }

  if (mx) {
    // MX present — domain can receive mail (mailbox itself still unverified).
  } else if (mxKind === "nxdomain" && aKind === "nxdomain") {
    // Authoritative "does not exist" from both lookups → genuinely invalid.
    return { status: "invalid", provider: "basic_dns_mx", level: "domain_level_only", details };
  } else if (mxKind === "no_data" && aOk) {
    // Domain exists (A resolves) but publishes no MX → risky, not definitively invalid.
    return { status: "risky", provider: "basic_dns_mx", level: "domain_level_only", details };
  } else if (mxKind === "no_data" && aKind === "no_data") {
    return { status: "risky", provider: "basic_dns_mx", level: "domain_level_only", details };
  } else {
    // Transient failures (SERVFAIL/timeout/refused) or mixed signals: we do
    // not know. Reporting "invalid" here would manufacture false negatives.
    details.dnsVerdict = "inconclusive";
    return { status: "unknown", provider: "basic_dns_mx", level: "domain_level_only", details };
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
