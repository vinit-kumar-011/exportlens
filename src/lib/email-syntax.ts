/** Email syntax validation + disposable-domain detection (no network). */

const DISPOSABLE = new Set([
  "mailinator.com", "guerrillamail.com", "tempmail.com", "temp-mail.org", "10minutemail.com",
  "yopmail.com", "trashmail.com", "sharklasers.com", "getnada.com", "throwawaymail.com",
  "fakeinbox.com", "discard.email", "maildrop.cc", "guerrillamailblock.com", "tmail.ws",
]);

const ROLE_ACCOUNTS = new Set([
  "info", "sales", "support", "admin", "contact", "hello", "office", "billing",
  "help", "team", "service", "noreply", "no-reply", "marketing", "jobs", "careers",
]);

export type SyntaxResult = {
  valid: boolean;
  reason?: string;
  local?: string;
  domain?: string;
  isRoleAccount?: boolean;
  isDisposable?: boolean;
};

export function checkEmailSyntax(email: string): SyntaxResult {
  const trimmed = (email || "").trim().toLowerCase();
  if (!trimmed) return { valid: false, reason: "Empty address" };
  if (trimmed.length > 254) return { valid: false, reason: "Address too long" };
  if (trimmed.includes("..")) return { valid: false, reason: "Consecutive dots" };
  const m = /^([a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*)@([a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+)$/.exec(trimmed);
  if (!m) return { valid: false, reason: "Invalid syntax" };
  const [, local, domain] = m;
  if (local.length > 64) return { valid: false, reason: "Local part too long" };
  return {
    valid: true,
    local,
    domain,
    isRoleAccount: ROLE_ACCOUNTS.has(local),
    isDisposable: DISPOSABLE.has(domain),
  };
}

export function normalizeEmail(email: string): string {
  return (email || "").trim().toLowerCase();
}
