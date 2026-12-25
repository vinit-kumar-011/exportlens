import { describe, it, expect } from "vitest";
import { checkEmailSyntax, normalizeEmail } from "@/lib/email-syntax";
import { verifyEmail } from "@/lib/email-validation";

describe("email syntax (offline)", () => {
  it("accepts valid addresses", () => {
    expect(checkEmailSyntax("buyer@example.com").valid).toBe(true);
    expect(checkEmailSyntax("first.last+tag@sub.example.co.uk").valid).toBe(true);
  });
  it("rejects malformed addresses with a reason", () => {
    for (const bad of ["", "no-at", "a@b", "@example.com", "a b@example.com", "a@.com", "a@b."]) {
      const r = checkEmailSyntax(bad);
      expect(r.valid, bad).toBe(false);
      expect(r.reason).toBeTruthy();
    }
  });
  it("normalizes input", () => {
    expect(normalizeEmail("  User@EXAMPLE.com ")).toBe("user@example.com");
  });
});

describe("verifyEmail honesty rules", () => {
  it("marks syntax failures as invalid at syntax_only level (never 'valid')", async () => {
    const r = await verifyEmail("definitely-not-an-address");
    expect(r.status).toBe("invalid");
    expect(r.level).toBe("syntax_only");
    expect(r.provider).toBe("basic_syntax");
  });

  it("flags disposable providers locally", async () => {
    const r = await verifyEmail("temp@mailinator.com");
    expect(r.status).toBe("disposable");
    expect(r.level).toBe("domain_level_only");
  });

  it("does not claim validity for a non-existent domain (.invalid TLD)", async () => {
    const r = await verifyEmail("someone@no-such-domain.invalid");
    // NXDOMAIN → no A and no MX → honest "invalid" at domain level, not mailbox-level
    expect(r.status).toBe("invalid");
    expect(r.level).toBe("domain_level_only");
  });

  it("reports valid ONLY at domain_level_only without a mailbox provider", async () => {
    const r = await verifyEmail("someone@gmail.com");
    expect(["valid", "risky", "invalid"]).toContain(r.status); // tolerate offline DNS
    if (r.status === "valid") {
      expect(r.level).toBe("domain_level_only"); // never claims mailbox proof
      expect(r.provider).toBe("basic_dns_mx");
      expect(r.details.mxRecords).toBeTruthy();
    }
  }, 15000);

  it("treats role accounts on real domains as risky, not valid", async () => {
    const r = await verifyEmail("admin@gmail.com");
    if (r.status === "risky" || r.status === "valid") {
      // role account path must never return plain "valid"
      expect(r.status).toBe("risky");
      expect(r.details.roleAccount).toBe(true);
    }
  }, 15000);
});
