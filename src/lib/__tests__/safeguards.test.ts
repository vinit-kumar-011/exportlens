import { describe, it, expect } from "vitest";
import {
  canSendTo, isSuppressed, remainingDailyQuota, createUnsubscribeToken, parseUnsubscribeToken,
} from "@/lib/safeguards";
import { SignJWT } from "jose";
import { authSecretBytes } from "@/lib/auth-secret";

const clean = { suppression: [], priorSends: [] };

describe("send safeguards", () => {
  it("allows a clean send", () => {
    expect(canSendTo({ email: "buyer@example.com", ...clean })).toEqual({ ok: true });
  });

  it("blocks suppressed addresses with an explicit reason", () => {
    const out = canSendTo({
      email: "buyer@example.com",
      suppression: [{ email: "BUYER@example.com" }],
      priorSends: [],
    });
    expect(out.ok).toBe(false);
    expect(out.reason).toMatch(/suppression/i);
    expect(isSuppressed("buyer@example.com", [{ email: "buyer@example.com" }])).toBe(true);
    expect(isSuppressed("other@example.com", [{ email: "buyer@example.com" }])).toBe(false);
  });

  it("blocks duplicate sends within the 30-day cooldown", () => {
    const out = canSendTo({
      email: "buyer@example.com",
      suppression: [],
      priorSends: [{ email: "buyer@example.com", sentAt: new Date(Date.now() - 5 * 86_400_000) }],
    });
    expect(out.ok).toBe(false);
    expect(out.reason).toMatch(/30 days/);
  });

  it("allows re-contact after the cooldown expires", () => {
    const out = canSendTo({
      email: "buyer@example.com",
      suppression: [],
      priorSends: [{ email: "buyer@example.com", sentAt: new Date(Date.now() - 31 * 86_400_000) }],
    });
    expect(out.ok).toBe(true);
  });

  it("treats unsent (draft) rows as non-duplicates", () => {
    const out = canSendTo({
      email: "buyer@example.com",
      suppression: [],
      priorSends: [{ email: "buyer@example.com", sentAt: null }],
    });
    expect(out.ok).toBe(true);
  });

  it("enforces daily quota arithmetic", () => {
    expect(remainingDailyQuota(0, 20)).toBe(20);
    expect(remainingDailyQuota(20, 20)).toBe(0);
    expect(remainingDailyQuota(25, 20)).toBe(0);
  });
});

describe("unsubscribe tokens (signed, expiring)", () => {
  const WS = "17c9f510-8b6e-4928-b008-1e07de9dc607";
  const LEAD = "d1a71de3-78b4-4606-89a9-e80cc8bc7c97";

  it("round-trips workspace+lead and rejects tampering", async () => {
    const token = await createUnsubscribeToken(WS, LEAD);
    expect(await parseUnsubscribeToken(token)).toEqual({ workspaceId: WS, leadId: LEAD });
    expect(await parseUnsubscribeToken(token.slice(0, -2))).toBeNull();
    expect(await parseUnsubscribeToken("garbage")).toBeNull();
    expect(await parseUnsubscribeToken("")).toBeNull();
  });

  it("rejects the old forgeable base64 scheme and hand-forged JWTs", async () => {
    const legacy = Buffer.from(`${WS}:${LEAD}:unsub`).toString("base64url");
    expect(await parseUnsubscribeToken(legacy)).toBeNull();
    const forged = await new SignJWT({ purpose: "unsubscribe", workspaceId: WS, leadId: LEAD })
      .setProtectedHeader({ alg: "HS256" })
      .sign(new TextEncoder().encode("attacker-guessed-secret-value-0123456789abcdef"));
    expect(await parseUnsubscribeToken(forged)).toBeNull();
  });

  it("rejects expired tokens and tokens minted for another purpose", async () => {
    const now = Math.floor(Date.now() / 1000);
    const expired = await new SignJWT({ purpose: "unsubscribe", workspaceId: WS, leadId: LEAD })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt(now - 120)
      .setExpirationTime(now - 60)
      .sign(authSecretBytes());
    expect(await parseUnsubscribeToken(expired)).toBeNull();

    // A valid session-shaped JWT must not work as an unsubscribe token.
    const session = await new SignJWT({ userId: LEAD, workspaceId: WS })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(authSecretBytes());
    expect(await parseUnsubscribeToken(session)).toBeNull();
  });

  it("cannot be minted for non-UUID identifiers", async () => {
    await expect(createUnsubscribeToken("ws-1", "lead-1")).rejects.toThrow();
    await expect(createUnsubscribeToken(WS, "lead-1")).rejects.toThrow();
  });

  it("is URL-safe", async () => {
    const token = await createUnsubscribeToken(WS, LEAD);
    expect(token).toMatch(/^[A-Za-z0-9_.-]+$/);
    expect(token.split(".")).toHaveLength(3);
  });
});
