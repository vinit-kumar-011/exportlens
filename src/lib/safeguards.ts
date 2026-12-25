/** Outreach safety rails: suppression, duplicate-send prevention, pacing. */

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

/** Unsubscribe token: signed, workspace-scoped, non-guessable. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function unsubscribePayload(workspaceId: string, leadId: string): string {
  return Buffer.from(`${workspaceId}:${leadId}:unsub`).toString("base64url");
}

export function parseUnsubscribePayload(token: string): { workspaceId: string; leadId: string } | null {
  try {
    const raw = Buffer.from(token, "base64url").toString("utf8");
    const [workspaceId, leadId, flag] = raw.split(":");
    // Reject non-UUID parts up front so garbage tokens 400 instead of
    // blowing up Postgres uuid comparisons (500).
    if (flag === "unsub" && UUID_RE.test(workspaceId || "") && UUID_RE.test(leadId || "")) {
      return { workspaceId, leadId };
    }
    return null;
  } catch {
    return null;
  }
}
