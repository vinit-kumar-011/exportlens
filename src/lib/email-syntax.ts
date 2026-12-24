export type EmailStatus = "valid" | "invalid" | "risky" | "disposable" | "unknown" | "pending";

export function validateEmailSyntax(email: string): { ok: true; local: string; domain: string } | { ok: false; reason: string } {
  const e = email.trim();
  if (!e) return { ok: false, reason: "Email is empty" };
  if (e.length > 254) return { ok: false, reason: "Email is longer than 254 characters" };
  const at = e.lastIndexOf("@");
  if (at < 1 || e.indexOf("@") !== at) return { ok: false, reason: "Email must contain exactly one @ with text before it" };
  const local = e.slice(0, at);
  const domain = e.slice(at + 1).toLowerCase();
  if (local.length > 64) return { ok: false, reason: "Local part is longer than 64 characters" };
  if (!/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local)) return { ok: false, reason: "Local part contains invalid characters" };
  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) return { ok: false, reason: "Local part has misplaced dots" };
  const domainCheck = validateDomain(domain);
  if (!domainCheck.ok) return domainCheck;
  return { ok: true, local, domain };
}

export function validateDomain(domain: string): { ok: true } | { ok: false; reason: string } {
  if (!domain || domain.length > 253) return { ok: false, reason: "Domain is missing or too long" };
  const labels = domain.split(".");
  if (labels.length < 2) return { ok: false, reason: "Domain must include a top-level domain" };
  for (const l of labels) {
    if (!l || l.length > 63 || !/^[a-z0-9-]+$/i.test(l) || l.startsWith("-") || l.endsWith("-")) {
      return { ok: false, reason: `Domain label "${l}" is invalid` };
    }
  }
  if (!/^[a-z]{2,}$/i.test(labels[labels.length - 1]) && !/^xn--/i.test(labels[labels.length - 1])) {
    return { ok: false, reason: "Top-level domain is invalid" };
  }
  return { ok: true };
}

export const isSendableEmailStatus = (s: string) => s === "valid" || s === "risky" || s === "unknown";
export const EMAIL_STATUS_LABEL: Record<string, string> = {
  valid: "Valid", invalid: "Invalid", risky: "Risky", disposable: "Disposable", unknown: "Unknown", pending: "Pending verification",
};
