import nodemailer from "nodemailer";

/** Email delivery provider adapters. Without credentials, sends are blocked honestly. */

export type SendInput = {
  to: string;
  subject: string;
  body: string;
  fromName?: string | null;
  fromEmail?: string | null;
};

export type SendResult =
  | { ok: true; provider: "smtp" | "resend"; messageId: string }
  | { ok: false; provider: "smtp" | "resend"; error: string };

export function emailProviderConfigured(): { provider: "smtp" | "resend" | null; reason: string } {
  const want = process.env.EMAIL_PROVIDER;
  const smtp = process.env.SMTP_HOST && !process.env.SMTP_HOST.startsWith("smtp.example");
  const resend = process.env.RESEND_API_KEY && process.env.RESEND_API_KEY.startsWith("re_");
  if ((want === "smtp" || !want) && smtp) return { provider: "smtp", reason: "SMTP configured" };
  if (want === "resend" && resend) return { provider: "resend", reason: "Resend configured" };
  if (!want && resend) return { provider: "resend", reason: "Resend configured" };
  return { provider: null, reason: "No email sending credentials configured (EMAIL_FROM/SMTP_* or RESEND_API_KEY). Drafts only." };
}

export async function sendEmail(input: SendInput): Promise<SendResult> {
  const cfg = emailProviderConfigured();
  if (!cfg.provider) return { ok: false, provider: "smtp", error: cfg.reason };

  const from = input.fromEmail
    ? `${input.fromName || ""} <${input.fromEmail}>`.trim()
    : process.env.EMAIL_FROM || "";

  if (cfg.provider === "resend") {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from, to: [input.to], subject: input.subject, text: input.body }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) return { ok: false, provider: "resend", error: `Resend HTTP ${res.status}: ${(await res.text()).slice(0, 200)}` };
      const json = (await res.json()) as { id?: string };
      return { ok: true, provider: "resend", messageId: json.id || "resend-unknown" };
    } catch (e) {
      return { ok: false, provider: "resend", error: (e as Error).message.slice(0, 300) };
    }
  }

  // SMTP
  try {
    const port = Number(process.env.SMTP_PORT || 587);
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      connectionTimeout: 15_000,
    });
    const info = await transport.sendMail({ from, to: input.to, subject: input.subject, text: input.body });
    return { ok: true, provider: "smtp", messageId: info.messageId || "smtp-unknown" };
  } catch (e) {
    return { ok: false, provider: "smtp", error: (e as Error).message.slice(0, 300) };
  }
}
