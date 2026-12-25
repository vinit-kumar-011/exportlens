import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * DNS-failure honesty: transient resolver failures (SERVFAIL/timeout) must
 * yield "unknown", never a definitive "invalid". Only authoritative NXDOMAIN
 * proves a domain does not exist. DNS is mocked — no network involved.
 */

type DnsMode = "mx-ok" | "nxdomain" | "no-mx" | "transient" | "servfail";

const state = vi.hoisted(() => ({ mode: "mx-ok" as DnsMode }));

function dnsError(code: string) {
  const e = new Error(`query failed ${code}`) as Error & { code: string };
  e.code = code;
  return e;
}

vi.mock("dns/promises", () => ({
  default: {
    resolveMx: vi.fn(async () => {
      switch (state.mode) {
        case "mx-ok": return [{ exchange: "mx.example.net", priority: 10 }];
        case "nxdomain": throw dnsError("ENOTFOUND");
        case "no-mx": throw dnsError("ENODATA");
        case "transient": throw dnsError("ETIMEOUT");
        case "servfail": throw dnsError("ESERVFAIL");
      }
    }),
    resolve4: vi.fn(async () => {
      switch (state.mode) {
        case "mx-ok": return ["203.0.113.10"];
        case "nxdomain": throw dnsError("ENOTFOUND");
        case "no-mx": return ["203.0.113.10"];
        case "transient": throw dnsError("7231"); // resolver timeout shape without a code
        case "servfail": throw dnsError("ESERVFAIL");
      }
    }),
  },
}));

import { verifyEmail, dnsErrorKind } from "@/lib/email-validation";

beforeEach(() => {
  delete process.env.ZEROBOUNCE_API_KEY;
});

describe("DNS error classification", () => {
  it("classifies resolver error codes", () => {
    expect(dnsErrorKind(dnsError("ENOTFOUND"))).toBe("nxdomain");
    expect(dnsErrorKind(dnsError("ENODATA"))).toBe("no_data");
    expect(dnsErrorKind(dnsError("ESERVFAIL"))).toBe("transient");
    expect(dnsErrorKind(dnsError("ETIMEOUT"))).toBe("transient");
    expect(dnsErrorKind(dnsError("EAI_AGAIN"))).toBe("transient");
    expect(dnsErrorKind(new Error("boom"))).toBe("other");
  });
});

describe("verifyEmail under DNS failure modes", () => {
  it("MX present → valid at domain level only (never mailbox)", async () => {
    state.mode = "mx-ok";
    const r = await verifyEmail("buyer@acme-trading.com");
    expect(r.status).toBe("valid");
    expect(r.level).toBe("domain_level_only");
  });

  it("authoritative NXDOMAIN on both lookups → invalid", async () => {
    state.mode = "nxdomain";
    const r = await verifyEmail("buyer@does-not-exist-xyz.com");
    expect(r.status).toBe("invalid");
    expect(r.details.mxDnsErrorKind).toBe("nxdomain");
  });

  it("existing domain without MX → risky", async () => {
    state.mode = "no-mx";
    const r = await verifyEmail("buyer@web-only.example.net");
    expect(r.status).toBe("risky");
  });

  it("transient timeouts → unknown, NOT invalid", async () => {
    state.mode = "transient";
    const r = await verifyEmail("buyer@acme-trading.com");
    expect(r.status).toBe("unknown");
    expect(r.details.dnsVerdict).toBe("inconclusive");
  });

  it("SERVFAIL → unknown, NOT invalid", async () => {
    state.mode = "servfail";
    const r = await verifyEmail("buyer@acme-trading.com");
    expect(r.status).toBe("unknown");
  });
});
