import { describe, expect, it } from "vitest";
import { basicVerify, simulateVerify, validateEmailSyntax, type MxLookup } from "@/lib/email-validation";
import { applyMapping, autoMapColumns, companyKey, domainFromWebsite, findDuplicates, normalizeCompanyName, parseBulkPaste, toCsv, validateLeadRow } from "@/lib/leads-core";
import { validateUpload } from "@/lib/storage";

describe("email syntax validation", () => {
  it("accepts well-formed addresses", () => {
    expect(validateEmailSyntax("jane.doe+tag@sub.example.co.uk").ok).toBe(true);
  });
  it.each(["", "plain", "a@b", "a@@b.com", "a..b@x.com", ".a@x.com", "a b@x.com", "a@-x.com", "a@x.c0m"])("rejects %j", (e) => {
    expect(validateEmailSyntax(e).ok).toBe(false);
  });
});

describe("domain / MX validation handling", () => {
  const mx = (m: string[], a = false, error?: string): MxLookup => async () => ({ mx: m, aRecord: a, error });
  it("valid format + MX is 'valid' but only domain-level, mailbox not verified", async () => {
    const r = await basicVerify("buyer@example.com", mx(["mx.example.com"]));
    expect(r.status).toBe("valid");
    expect(r.level).toBe("domain");
    expect(r.details.mailboxVerified).toBe(false);
  });
  it("no MX and no A record is invalid", async () => {
    expect((await basicVerify("a@nodomain.example", mx([]))).status).toBe("invalid");
  });
  it("A record only is risky", async () => {
    expect((await basicVerify("a@x.example", mx([], true))).status).toBe("risky");
  });
  it("DNS outage yields unknown, never valid", async () => {
    const r = await basicVerify("a@x.example", mx([], false, "ETIMEOUT"));
    expect(r.status).toBe("unknown");
  });
  it("detects disposable domains without DNS", async () => {
    expect((await basicVerify("a@mailinator.com", mx(["m"]))).status).toBe("disposable");
  });
  it("syntax failure is invalid at syntax level", async () => {
    const r = await basicVerify("nope", mx(["m"]));
    expect(r.status).toBe("invalid");
    expect(r.level).toBe("syntax");
  });
  it("demo simulation is labelled and deterministic", () => {
    const r = simulateVerify("x@invalid-demo.example");
    expect(r.provider).toBe("demo_simulation");
    expect(r.status).toBe("invalid");
    expect(String(r.details.reason)).toContain("DEMO SIMULATION");
  });
});

describe("lead normalisation and duplicate detection", () => {
  const existing = [
    { id: "1", companyName: "Lone Star Home Decor Imports", email: "Marcus@LoneStar.com", website: "https://www.lonestar.com/about", city: "Houston", state: "Texas" },
    { id: "2", companyName: "Other Co", email: null, website: "https://linkedin.com/company/other", city: "Dallas", state: "Texas" },
  ];
  it("normalises company names and domains", () => {
    expect(normalizeCompanyName("Acme & Sons, L.L.C.")).toBe("acme and sons");
    expect(domainFromWebsite("HTTPS://www.Example.com/path")).toBe("example.com");
    expect(domainFromWebsite("not a url")).toBeNull();
    expect(companyKey("Acme Inc", "Houston", "TX")).toBe("acme|houston|texas");
  });
  it("detects by normalised email", () => {
    const m = findDuplicates({ companyName: "X", email: " marcus@lonestar.com " }, existing);
    expect(m[0].reasons).toContain("email");
  });
  it("detects by website domain", () => {
    expect(findDuplicates({ companyName: "Different", website: "lonestar.com" }, existing)[0].reasons).toContain("domain");
  });
  it("detects company + location but not company alone in another city", () => {
    expect(findDuplicates({ companyName: "Lone Star Home Decor Imports Inc.", city: "houston", state: "TX" }, existing)).toHaveLength(1);
    expect(findDuplicates({ companyName: "Lone Star Home Decor Imports", city: "Austin", state: "Texas" }, existing)).toHaveLength(0);
  });
  it("ignores generic platform domains such as linkedin.com", () => {
    expect(findDuplicates({ companyName: "Z", website: "https://linkedin.com/company/z" }, existing)).toHaveLength(0);
  });
});

describe("lead field validation & CSV import helpers", () => {
  it("requires a company name and valid email", () => {
    expect(validateLeadRow({ companyName: "" }).ok).toBe(false);
    const bad = validateLeadRow({ companyName: "A", email: "bad@" });
    expect(bad.ok).toBe(false);
    expect(validateLeadRow({ companyName: "A", email: "a@b.com", website: "b.com" }).ok).toBe(true);
  });
  it("auto-maps CSV headers and applies mapping", () => {
    const m = autoMapColumns(["Company", "Contact Name", "Title", "E-mail", "Website", "Weird"]);
    expect(m).toMatchObject({ companyName: "Company", contactName: "Contact Name", jobTitle: "Title", email: "E-mail", website: "Website" });
    expect(applyMapping({ Company: " Acme ", "E-mail": "", Weird: "x" }, m)).toEqual({ companyName: "Acme" });
  });
  it("parses bulk paste lines", () => {
    const rows = parseBulkPaste("Acme, Jo, jo@acme.com, acme.com, Houston, Texas\n\nBeta|Sam", { country: "US" });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ companyName: "Acme", email: "jo@acme.com", city: "Houston", country: "US" });
  });
  it("CSV export escapes quotes and neutralises formula injection", () => {
    const csv = toCsv([{ a: 'He said "hi"', b: "=cmd()" }], ["a", "b"]);
    expect(csv).toContain('"He said ""hi"""');
    expect(csv).toContain("'=cmd()");
  });
});

describe("upload validation (product PDFs)", () => {
  const pdf = Buffer.from("%PDF-1.7\n%…");
  it("accepts a real PDF and rejects other content", () => {
    expect(validateUpload("catalogue_pdf", pdf).mimeType).toBe("application/pdf");
    expect(() => validateUpload("catalogue_pdf", Buffer.from("<html>"))).toThrow();
    expect(() => validateUpload("catalogue_pdf", Buffer.alloc(0))).toThrow();
  });
  it("rejects a PDF uploaded as an image and vice versa", () => {
    expect(() => validateUpload("image", pdf)).toThrow();
    expect(validateUpload("image", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])).mimeType).toBe("image/png");
  });
});
