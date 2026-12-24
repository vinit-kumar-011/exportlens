export const TEMPLATE_VARIABLES = ["contact_name", "company_name", "product_name", "product_description", "sender_name"] as const;

export type TemplateVars = Partial<Record<(typeof TEMPLATE_VARIABLES)[number], string | null | undefined>>;

/** Replace {{variables}}. Unknown/empty variables are left visible so the user can fix them before sending. */
export function renderTemplate(tpl: string, vars: TemplateVars): { text: string; unresolved: string[] } {
  const unresolved = new Set<string>();
  const text = tpl.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (m, k: string) => {
    const v = (vars as Record<string, string | null | undefined>)[k.toLowerCase()];
    if (v === undefined || v === null || v === "") {
      unresolved.add(k.toLowerCase());
      return m;
    }
    return v;
  });
  return { text, unresolved: [...unresolved] };
}

export function leadVars(
  lead: { contactName?: string | null; companyName: string },
  product: { name: string; description?: string | null } | null,
  senderName?: string | null,
): TemplateVars {
  return {
    contact_name: lead.contactName?.trim() || "Sir/Madam",
    company_name: lead.companyName,
    product_name: product?.name,
    product_description: product?.description,
    sender_name: senderName,
  };
}

export const DEFAULT_TEMPLATES = [
  {
    name: "Home decor – introduction",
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
    name: "Singing bowls – introduction",
    subject: "Handcrafted Himalayan Singing Bowls for {{company_name}}",
    body: `Dear {{contact_name}},

I am reaching out from India regarding {{product_name}}. {{product_description}}

Given {{company_name}}'s focus, I thought our range might be relevant to your customers. I would be happy to share pricing and minimum order details if this is of interest.

The catalogue is attached for your review.

Kind regards,
{{sender_name}}`,
  },
];

export type SenderInfo = { name?: string | null; company?: string | null; address?: string | null; replyTo?: string | null };

export function unsubscribeUrl(baseUrl: string, token: string) {
  return `${baseUrl.replace(/\/$/, "")}/unsubscribe/${token}`;
}

/** Final email text including mandatory sender identification and opt-out line. */
export function buildFinalEmail(body: string, sender: SenderInfo, unsubUrl: string) {
  const ident = [sender.name, sender.company].filter(Boolean).join(", ");
  const footer = [
    "--",
    `Sent by ${ident || "the sender"}${sender.address ? ` · ${sender.address}` : ""}`,
    sender.replyTo ? `Reply to: ${sender.replyTo}` : "",
    `If you do not wish to receive further emails from us, unsubscribe here: ${unsubUrl}`,
  ].filter(Boolean).join("\n");
  return `${body.trimEnd()}\n\n${footer}`;
}
