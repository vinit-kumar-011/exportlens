import { describe, it, expect } from "vitest";
import { renderTemplate, findMissingVars, DEFAULT_TEMPLATES, TEMPLATE_VARS } from "@/lib/templates";

describe("template rendering", () => {
  it("substitutes known variables", () => {
    expect(
      renderTemplate("Hi {{contact_name}}, from {{sender_name}}", {
        contact_name: "John",
        sender_name: "Ramesh",
      }),
    ).toBe("Hi John, from Ramesh");
  });

  it("leaves unknown/unfilled variables visible (no silent blanks)", () => {
    expect(renderTemplate("Dear {{contact_name}}, sell {{product_name}}.", {})).toBe(
      "Dear {{contact_name}}, sell {{product_name}}.",
    );
  });

  it("reports missing variables for the composer", () => {
    const vars = { contact_name: "John", company_name: "  ", sender_name: "R" };
    const missing = findMissingVars("{{contact_name}} {{company_name}} {{product_name}} {{sender_name}}", vars);
    expect(missing.sort()).toEqual(["company_name", "product_name"]);
  });

  it("ships default templates using the supported variable set", () => {
    expect(DEFAULT_TEMPLATES.length).toBeGreaterThanOrEqual(2);
    for (const t of DEFAULT_TEMPLATES) {
      expect(t.subject).toBeTruthy();
      expect(t.body).toBeTruthy();
      const used = [...(t.subject + t.body).matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);
      for (const v of used) {
        expect(TEMPLATE_VARS as readonly string[]).toContain(v);
      }
    }
  });

  it("renders a realistic personalised message", () => {
    const t = DEFAULT_TEMPLATES[0];
    const out = renderTemplate(t.body, {
      contact_name: "Martha",
      company_name: "Lone Star Home Imports",
      sender_name: "Ramesh Kumar",
    });
    expect(out).toContain("Martha");
    expect(out).toContain("Lone Star Home Imports");
    expect(out).toContain("Ramesh Kumar");
    expect(out).not.toContain("{{");
  });
});
