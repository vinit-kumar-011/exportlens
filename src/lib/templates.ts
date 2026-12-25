export const TEMPLATE_VARS = [
  "contact_name",
  "company_name",
  "product_name",
  "product_description",
  "sender_name",
] as const;

export const DEFAULT_TEMPLATES: { name: string; subject: string; body: string }[] = [
  {
    name: "Intro – Home Decor",
    subject: "Exploring Business Opportunities – Indian Home Decor Products",
    body: `Dear {{contact_name}},

I came across {{company_name}} while researching businesses in the home decor sector.

We are exploring opportunities to introduce our Indian home decor collection to relevant international distributors and retailers.

I would be glad to share our product catalogue and discuss whether there could be a potential business fit.

Please find our product catalogue attached.

Best regards,
{{sender_name}}`,
  },
  {
    name: "Follow-up",
    subject: "Following up – {{product_name}} from India",
    body: `Dear {{contact_name}},

I wanted to follow up on my previous note about {{product_name}}.

{{product_description}}

If this is relevant to your sourcing plans, I would be happy to share our catalogue and pricing.

Best regards,
{{sender_name}}`,
  },
];

export type TemplateVars = {
  contact_name?: string | null;
  company_name?: string | null;
  product_name?: string | null;
  product_description?: string | null;
  sender_name?: string | null;
};

/** Replace {{var}} placeholders. Unknown variables are left as-is for visibility. */
export function renderTemplate(text: string, vars: TemplateVars): string {
  return text.replace(/\{\{(\w+)\}\}/g, (m, key: string) => {
    const v = vars[key as keyof TemplateVars];
    return v != null && String(v).trim() ? String(v) : m;
  });
}

export function findMissingVars(text: string, vars: TemplateVars): string[] {
  const missing = new Set<string>();
  for (const m of text.matchAll(/\{\{(\w+)\}\}/g)) {
    const key = m[1];
    const v = vars[key as keyof TemplateVars];
    if (v == null || !String(v).trim()) missing.add(key);
  }
  return [...missing];
}
