import { describe, it, expect } from "vitest";
import {
  parseCsv, parsePaste, parseJsonLeads, suggestMapping, applyMapping, buildPreviewRows,
} from "@/lib/import";
import { checkEmailSyntax, normalizeEmail } from "@/lib/email-syntax";
import { domainOf, findDuplicates } from "@/lib/leads-core";

const CSV = `company_name,email,country,city
Acme Decor Ltd,info@acme.example,United States,Houston
,NoEmail,,Chicago
Globex,globex@example.com,India,,`;

describe("CSV import", () => {
  it("parses CSV with headers", () => {
    const { headers, records } = parseCsv(CSV);
    expect(headers).toEqual(["company_name", "email", "country", "city"]);
    expect(records.length).toBe(3);
    expect(records[0]["company_name"]).toBe("Acme Decor Ltd");
  });

  it("parses tab-separated paste", () => {
    const { headers, records } = parsePaste("name\temail\nAcme\ta@b.com");
    expect(headers).toEqual(["name", "email"]);
    expect(records[0]["email"]).toBe("a@b.com");
  });

  it("maps common header aliases to canonical fields", () => {
    const mapping = suggestMapping(["Company", "E-Mail", "City", "bogus_column"]);
    expect(mapping["Company"]).toBe("companyName");
    expect(mapping["E-Mail"]).toBe("email");
    expect(mapping["City"]).toBe("city");
    expect(mapping["bogus_column"]).toBeNull();

    const applied = applyMapping({ Company: "X", "E-Mail": "a@b.com", City: "NY" }, mapping);
    expect(applied).toMatchObject({ companyName: "X", email: "a@b.com", city: "NY" });
  });

  it("maps snake_case and kebab-case headers (regression)", () => {
    const mapping = suggestMapping(["company_name", "contact_name", "source_platform", "product_interest", "buyer_category", "source-url"]);
    expect(mapping).toMatchObject({
      company_name: "companyName",
      contact_name: "contactName",
      source_platform: "sourcePlatform",
      product_interest: "productInterest",
      buyer_category: "buyerCategory",
      "source-url": "sourceUrl",
    });
    // hyphen alias still resolves before normalisation
    expect(suggestMapping(["E-Mail"])["E-Mail"]).toBe("email");
    expect(suggestMapping(["e-mail"])["e-mail"]).toBe("email");
    // unknown stays null
    expect(suggestMapping(["favorite_color"])["favorite_color"]).toBeNull();
  });

  it("parses JSON lead arrays with alias keys", () => {
    const out = parseJsonLeads('[{"company":"Acme","email":"a@b.com","phone":"123"}]');
    expect(out[0]).toMatchObject({ companyName: "Acme", email: "a@b.com", phone: "123" });
  });

  it("rejects rows with invalid emails and keeps valid ones", () => {
    const mapping = suggestMapping(["company_name", "email"]);
    const preview = buildPreviewRows(
      [
        { company_name: "Bad Email Co", email: "not-an-email" },
        { company_name: "Good Co", email: "ok@example.com" },
        { company_name: "", email: "" },
      ],
      mapping,
      [],
    );
    expect(preview.total).toBe(3);
    expect(preview.rows[0].errors.length).toBeGreaterThan(0);
    expect(preview.rows[1].errors).toEqual([]);
    expect(preview.rows[2].errors.length).toBeGreaterThan(0); // no identity at all
    expect(preview.validCount).toBe(1);
    expect(preview.errorCount).toBe(2);
  });

  it("detects duplicates inside the batch and against existing leads", () => {
    const mapping = suggestMapping(["company_name", "email", "city"]);
    const preview = buildPreviewRows(
      [
        { company_name: "Acme", email: "same@example.com", city: "Houston" },
        { company_name: "Acme Again", email: "SAME@example.com", city: "Houston" },
        { company_name: "Other", email: "other@example.com", city: "Dallas" },
      ],
      mapping,
      [{ email: "existing@example.com" }],
    );
    expect(preview.rows[0].duplicateReasons).toEqual([]);
    expect(preview.rows[1].duplicateReasons).toContain("email");
    expect(preview.rows[2].duplicateReasons).toEqual([]);
    expect(preview.duplicateCount).toBe(1);

    // against existing
    const p2 = buildPreviewRows([{ company_name: "E", email: "existing@example.com" }], mapping, [
      { email: "existing@example.com" },
    ]);
    expect(p2.rows[0].duplicateReasons).toContain("email");
  });

  it("exposes the existing lead id as the merge target for duplicate rows", () => {
    const mapping = suggestMapping(["company_name", "email"]);
    const existingId = "17c9f510-8b6e-4928-b008-1e07de9dc607";
    const preview = buildPreviewRows(
      [{ company_name: "E", email: "existing@example.com" }],
      mapping,
      [{ id: existingId, email: "existing@example.com" }],
    );
    expect(preview.rows[0].duplicateOfId).toBe(existingId);
  });
});

describe("duplicate keys & syntax helpers", () => {
  it("normalizes emails", () => {
    expect(normalizeEmail("  John.Doe@Example.COM ")).toBe("john.doe@example.com");
  });
  it("extracts domains", () => {
    expect(domainOf("https://www.Acme.com/path")).toBe("acme.com");
    expect(domainOf("acme.com")).toBe("acme.com");
    expect(domainOf("")).toBe("");
    expect(domainOf(null)).toBe("");
  });
  it("finds company+location duplicates", () => {
    const dupes = findDuplicates(
      { companyName: "Acme", city: "Houston", country: "US" },
      [{ companyName: "acme", city: "houston", country: "us" }],
    );
    expect(dupes.length).toBeGreaterThan(0);
    expect(dupes[0].reasons).toContain("company_location");
  });
  it("syntax check flags role accounts and disposables", () => {
    expect(checkEmailSyntax("buyer@example.com").valid).toBe(true);
    expect(checkEmailSyntax("info@example.com").isRoleAccount).toBe(true);
    expect(checkEmailSyntax("temp@mailinator.com").isDisposable).toBe(true);
    expect(checkEmailSyntax("no-at-sign").valid).toBe(false);
  });
});
