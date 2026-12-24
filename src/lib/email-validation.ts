import { promises as dns } from "dns";
import { validateEmailSyntax, type EmailStatus } from "@/lib/email-syntax";

export { validateEmailSyntax, validateDomain, isSendableEmailStatus, EMAIL_STATUS_LABEL, type EmailStatus } from "@/lib/email-syntax";

export type VerifyLevel = "syntax" | "domain" | "mailbox" | "simulated";

export type VerificationResult = {
  status: Exclude<EmailStatus, "pending">;
  level: VerifyLevel;
  provider: "basic_dns" | "zerobounce" | "demo_simulation";
  details: Record<string, unknown>;
};

const DISPOSABLE = new Set([
  "mailinator.com", "guerrillamail.com", "10minutemail.com", "tempmail.com", "temp-mail.org", "yopmail.com",
  "trashmail.com", "sharklasers.com", "getnada.com", "dispostable.com", "throwawaymail.com", "maildrop.cc", "fakeinbox.com",
]);
const ROLE = new Set(["info", "sales", "contact", "admin", "office", "support", "hello", "enquiries", "inquiries", "orders", "purchasing", "procurement"]);

export type MxLookup = (domain: string) => Promise<{ mx: string[]; aRecord: boolean; error?: string }>;

export const dnsLookup: MxLookup = async (domain) => {
  const withTimeout = <T,>(p: Promise<T>) =>
    Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(Object.assign(new Error("DNS timeout"), { code: "ETIMEOUT" })), 4000))]);
  try {
    const mx = await withTimeout(dns.resolveMx(domain));
    if (mx.length) return { mx: mx.sort((a, b) => a.priority - b.priority).map((m) => m.exchange), aRecord: false };
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code !== "ENODATA" && code !== "ENOTFOUND") return { mx: [], aRecord: false, error: code ?? "DNS error" };
  }
  try {
    const a = await withTimeout(dns.resolve4(domain));
    return { mx: [], aRecord: a.length > 0 };
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "ENODATA" || code === "ENOTFOUND") return { mx: [], aRecord: false };
    return { mx: [], aRecord: false, error: code ?? "DNS error" };
  }
};

/**
 * Basic verification: syntax + domain + DNS/MX. This is NOT mailbox verification –
 * `level` is "domain" at best, and `details.mailboxVerified` is always false.
 */
export async function basicVerify(email: string, lookup: MxLookup = dnsLookup): Promise<VerificationResult> {
  const base = { provider: "basic_dns" as const };
  const syntax = validateEmailSyntax(email);
  if (!syntax.ok) {
    return { ...base, status: "invalid", level: "syntax", details: { syntax: false, reason: syntax.reason, mailboxVerified: false } };
  }
  const { local, domain } = syntax;
  const notes: string[] = [];
  if (DISPOSABLE.has(domain)) {
    return { ...base, status: "disposable", level: "domain", details: { syntax: true, domain, disposable: true, reason: "Domain is a known disposable email provider", mailboxVerified: false } };
  }
  const r = await lookup(domain);
  const details: Record<string, unknown> = { syntax: true, domain, mx: r.mx, mailboxVerified: false };
  if (ROLE.has(local.toLowerCase())) {
    details.roleBased = true;
    notes.push("Role-based mailbox (shared inbox)");
  }
  if (r.error) {
    return { ...base, status: "unknown", level: "syntax", details: { ...details, reason: `DNS lookup could not complete (${r.error}). Syntax is valid but the domain was not checked.` } };
  }
  if (!r.mx.length && !r.aRecord) {
    return { ...base, status: "invalid", level: "domain", details: { ...details, reason: "Domain has no MX or A records and cannot receive email" } };
  }
  if (!r.mx.length && r.aRecord) {
    return { ...base, status: "risky", level: "domain", details: { ...details, reason: "No MX records; only an A record exists (implicit MX). Delivery is uncertain.", notes } };
  }
  return {
    ...base,
    status: "valid",
    level: "domain",
    details: { ...details, reason: "Syntax valid and the domain publishes MX records. The mailbox itself was NOT verified.", notes },
  };
}

/** Optional third-party verification (ZeroBounce). Requires ZEROBOUNCE_API_KEY. */
export async function zeroBounceVerify(email: string, apiKey: string): Promise<VerificationResult> {
  const url = `https://api.zerobounce.net/v2/validate?api_key=${encodeURIComponent(apiKey)}&email=${encodeURIComponent(email)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`ZeroBounce HTTP ${res.status}`);
  const j = (await res.json()) as { status?: string; sub_status?: string; error?: string };
  if (j.error) throw new Error(`ZeroBounce: ${j.error}`);
  const s = (j.status ?? "unknown").toLowerCase();
  const sub = (j.sub_status ?? "").toLowerCase();
  let status: VerificationResult["status"] = "unknown";
  if (s === "valid") status = "valid";
  else if (s === "invalid") status = "invalid";
  else if (s === "catch-all" || s === "spamtrap" || s === "abuse") status = "risky";
  else if (s === "do_not_mail") status = sub.includes("disposable") ? "disposable" : "risky";
  return { status, level: "mailbox", provider: "zerobounce", details: { providerStatus: s, providerSubStatus: sub, mailboxVerified: s === "valid" } };
}

/** Deterministic simulation for clearly-labelled demo records. Never queries DNS. */
export function simulateVerify(email: string): VerificationResult {
  const e = email.toLowerCase();
  const syntax = validateEmailSyntax(e);
  const d = { simulated: true, mailboxVerified: false };
  const mk = (status: VerificationResult["status"], reason: string): VerificationResult => ({
    status, level: "simulated", provider: "demo_simulation", details: { ...d, reason: `[DEMO SIMULATION] ${reason}` },
  });
  if (!syntax.ok) return mk("invalid", syntax.reason);
  if (/invalid|bounce|nouser/.test(e)) return mk("invalid", "Demo address pattern marked as undeliverable");
  if (DISPOSABLE.has(syntax.domain) || /temp|disposable/.test(e)) return mk("disposable", "Demo address uses a disposable-style domain");
  if (/risky|catchall/.test(e)) return mk("risky", "Demo address pattern marked as catch-all / risky");
  if (/unknown/.test(e)) return mk("unknown", "Demo address could not be determined");
  return mk("valid", "Demo address simulated as deliverable (no real check was performed)");
}

