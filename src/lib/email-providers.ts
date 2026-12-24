import nodemailer from "nodemailer";

export type OutgoingEmail = {
  to: string;
  subject: string;
  text: string;
  replyTo?: string | null;
  unsubscribeUrl: string;
  attachment?: { filename: string; content: Buffer; contentType: string } | null;
};
export type SendOutcome = { messageId?: string };

export interface EmailProvider {
  key: "smtp" | "resend";
  name: string;
  isConfigured(): boolean;
  send(m: OutgoingEmail): Promise<SendOutcome>;
  test(): Promise<string>;
}

const from = () => process.env.EMAIL_FROM || process.env.SMTP_FROM || "";

const smtp: EmailProvider = {
  key: "smtp",
  name: "SMTP",
  isConfigured: () => !!(process.env.SMTP_HOST && from()),
  async send(m) {
    const t = smtpTransport();
    const info = await t.sendMail({
      from: from(),
      to: m.to,
      subject: m.subject,
      text: m.text,
      replyTo: m.replyTo || undefined,
      headers: { "List-Unsubscribe": `<${m.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      attachments: m.attachment ? [{ filename: m.attachment.filename, content: m.attachment.content, contentType: m.attachment.contentType }] : [],
    });
    return { messageId: info.messageId };
  },
  async test() {
    await smtpTransport().verify();
    return "SMTP connection and authentication succeeded";
  },
};

function smtpTransport() {
  const port = Number(process.env.SMTP_PORT || 587);
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    connectionTimeout: 10000,
  });
}

const resend: EmailProvider = {
  key: "resend",
  name: "Resend",
  isConfigured: () => !!(process.env.RESEND_API_KEY && from()),
  async send(m) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: from(),
        to: [m.to],
        subject: m.subject,
        text: m.text,
        reply_to: m.replyTo || undefined,
        headers: { "List-Unsubscribe": `<${m.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
        attachments: m.attachment ? [{ filename: m.attachment.filename, content: m.attachment.content.toString("base64") }] : undefined,
      }),
      signal: AbortSignal.timeout(20000),
    });
    const j = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok) throw Object.assign(new Error(`Resend error ${res.status}: ${j.message ?? "request failed"}`), { transient: res.status === 429 || res.status >= 500 });
    return { messageId: j.id };
  },
  async test() {
    const res = await fetch("https://api.resend.com/domains", { headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` }, signal: AbortSignal.timeout(10000) });
    if (res.status === 401) throw new Error("Resend rejected the API key (401)");
    if (!res.ok && res.status !== 403) throw new Error(`Resend responded HTTP ${res.status}`);
    return "Resend API key accepted";
  },
};

export const EMAIL_PROVIDERS: EmailProvider[] = [smtp, resend];

export function getActiveEmailProvider(): EmailProvider | null {
  const pref = process.env.EMAIL_PROVIDER;
  const preferred = EMAIL_PROVIDERS.find((p) => p.key === pref && p.isConfigured());
  return preferred ?? EMAIL_PROVIDERS.find((p) => p.isConfigured()) ?? null;
}
