import { describe, it, expect } from "vitest";
import {
  canSendTo, isSuppressed, remainingDailyQuota, unsubscribePayload, parseUnsubscribePayload,
} from "@/lib/safeguards";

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

describe("unsubscribe tokens", () => {
  const WS = "17c9f510-8b6e-4928-b008-1e07de9dc607";
  const LEAD = "d1a71de3-78b4-4606-89a9-e80cc8bc7c97";

  it("round-trips workspace+lead and rejects tampering", () => {
    const token = unsubscribePayload(WS, LEAD);
    expect(parseUnsubscribePayload(token)).toEqual({ workspaceId: WS, leadId: LEAD });
    expect(parseUnsubscribePayload(token.slice(0, -2))).toBeNull();
    expect(parseUnsubscribePayload("garbage")).toBeNull();
    expect(parseUnsubscribePayload("")).toBeNull();
  });

  it("rejects non-UUID payloads (would otherwise 500 in Postgres)", () => {
    const bad = Buffer.from("not-a-uuid:lead-1:unsub").toString("base64url");
    expect(parseUnsubscribePayload(bad)).toBeNull();
    const bad2 = Buffer.from("not-a-uuid:also-bad:unsub").toString("base64url");
    expect(parseUnsubscribePayload(bad2)).toBeNull();
  });

  it("is URL-safe (base64url)", () => {
    const token = unsubscribePayload("ws-1", "lead-1");
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
  });
});
