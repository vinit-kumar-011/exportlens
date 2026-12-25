/** Outreach safety rails: suppression, duplicate-send prevention, pacing, unsubscribe tokens. */
import { SignJWT, jwtVerify } from "jose";
import { authSecretBytes } from "@/lib/auth-secret";

export function isSuppressed(email: string, suppression: { email: string }[]): boolean {
  const e = email.trim().toLowerCase();
  return suppression.some((s) => s.email.trim().toLowerCase() === e);
}

/**
 * Duplicate-send guard: an address may not receive the same campaign twice,
 * and a 30-day cooldown applies across campaigns.
 */
export function canSendTo(args: {
  email: string;
  suppression: { email: string }[];
  priorSends: { email: string | null; sentAt: Date | null }[];
  cooldownDays?: number;
}): { ok: boolean; reason?: string } {
  const { email, suppression, priorSends, cooldownDays = 30 } = args;
  const e = email.trim().toLowerCase();

  if (isSuppressed(e, suppression)) {
    return { ok: false, reason: "Address is on the suppression list (unsubscribe/bounce)." };
  }
  const duplicate = priorSends.find(
    (p) => (p.email || "").trim().toLowerCase() === e && p.sentAt !== null,
  );
  if (duplicate && duplicate.sentAt) {
    const days = (Date.now() - duplicate.sentAt.getTime()) / 86_400_000;
    if (days < cooldownDays) {
      return { ok: false, reason: `Already contacted within the last ${cooldownDays} days.` };
    }
  }
  return { ok: true };
}

export function remainingDailyQuota(sentToday: number, dailyLimit: number): number {
  return Math.max(0, dailyLimit - sentToday);
}

// ---------------------------------------------------------------------------
// Unsubscribe tokens — genuinely signed (HS256 JWT), workspace-scoped and
// expiring. The previous scheme (base64 of `workspaceId:leadId:unsub`) was
// forgeable by anyone who could guess two UUIDs. Tokens here cannot be
// minted or altered without AUTH_SECRET, and verification enforces both the
// signature and the expiry. A token is long-lived (5 years) because it lives
// in already-delivered mail; it can be superseded by rotating AUTH_SECRET.
// ---------------------------------------------------------------------------

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const UNSUBSCRIBE_TOKEN_TTL_SECONDS = 5 * 365 * 86_400;

export type UnsubscribePayload = { workspaceId: string; leadId: string };

export async function createUnsubscribeToken(workspaceId: string, leadId: string): Promise<string> {
  if (!UUID_RE.test(workspaceId) || !UUID_RE.test(leadId)) {
    throw new Error("Unsubscribe tokens require workspace and lead UUIDs");
  }
  return new SignJWT({ purpose: "unsubscribe", workspaceId, leadId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + UNSUBSCRIBE_TOKEN_TTL_SECONDS)
    .sign(authSecretBytes());
}

/** Verify signature + expiry + purpose; returns null for any tampered/expired/garbage token. */
export async function parseUnsubscribeToken(token: string): Promise<UnsubscribePayload | null> {
  try {
    const { payload } = await jwtVerify(token, authSecretBytes(), { algorithms: ["HS256"] });
    if (payload.purpose !== "unsubscribe") return null;
    const { workspaceId, leadId } = payload as { workspaceId?: unknown; leadId?: unknown };
    if (typeof workspaceId === "string" && typeof leadId === "string" && UUID_RE.test(workspaceId) && UUID_RE.test(leadId)) {
      return { workspaceId, leadId };
    }
    return null;
  } catch {
    return null; // bad signature, expired, malformed, or misconfigured secret — deny uniformly
  }
}

/** Public base URL for unsubscribe links: APP_URL when set, else the request origin. */
export function unsubscribeBaseUrl(req?: Request | null): string {
  const fromEnv = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (fromEnv) return fromEnv;
  if (req) {
    try {
      return new URL(req.url).origin;
    } catch {
      /* fall through */
    }
  }
  return "";
}

export function buildUnsubscribeUrl(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/unsubscribe/${token}`;
}
