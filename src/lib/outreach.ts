import nodemailer from "nodemailer";
import { checkEmailSyntax } from "@/lib/email-syntax";

/**
 * Email delivery provider adapters (SMTP via nodemailer, Resend via HTTPS).
 * Without genuinely configured credentials, sends are blocked honestly —
 * placeholder values from .env.example never count as configuration.
 */

export type EmailAttachmentInput = {
  filename: string;
  content: Buffer;
  contentType?: string;
};

export type SendInput = {
  to: string;
  subject: string;
  body: string;
  fromName?: string | null;
  fromEmail?: string | null;
  /** When set, a footer opt-out line is appended and List-Unsubscribe headers are sent. */
  unsubscribeUrl?: string;
  attachments?: EmailAttachmentInput[];
};

export type SendResult =
  | { ok: true; provider: "smtp" | "resend"; messageId: string }
  | { ok: false; provider: "smtp" | "resend"; error: string };

function isPlaceholder(v: string | undefined): boolean {
  if (!v) return true;
  const s = v.trim();
  return (
    /^your[-_]/i.test(s) ||
    s.startsWith("smtp.example") ||
    s === "smtp-username" ||
    s === "smtp-password" ||
    s === "re_xxxxxxxxx" ||
    /^re_x+$/i.test(s) ||
    s.includes("example.com") && s.startsWith("smtp")
  );
}

export type ProviderStatus = {
  provider: "smtp" | "resend" | null;
  reason: string;
  /** Names of missing/invalid settings (never values) for diagnostics. */
  issues: string[];
};

function smtpIssues(): string[] {
  const issues: string[] = [];
  if (isPlaceholder(process.env.SMTP_HOST)) issues.push("SMTP_HOST");
  const port = Number(process.env.SMTP_PORT || 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) issues.push("SMTP_PORT (must be 1-65535)");
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (isPlaceholder(user) !== isPlaceholder(pass)) issues.push("SMTP_USER and SMTP_PASS must be set together");
  if (user && isPlaceholder(user)) issues.push("SMTP_USER (placeholder value)");
  if (pass && isPlaceholder(pass)) issues.push("SMTP_PASS (placeholder value)");
  return issues;
}

function resendIssues(): string[] {
  const issues: string[] = [];
  const key = process.env.RESEND_API_KEY;
  if (!key || isPlaceholder(key) || !key.startsWith("re_") || key.length <= 10) issues.push("RESEND_API_KEY");
  return issues;
}

/** Which provider would be used, and — if none — exactly what is missing. */
export function emailProviderConfigured(): ProviderStatus {
  const want = (process.env.EMAIL_PROVIDER || "").trim().toLowerCase();
  const sIssues = smtpIssues();
  const rIssues = resendIssues();
  const smtpOk = sIssues.length === 0;
  const resendOk = rIssues.length === 0;

  if (want === "smtp") {
    return smtpOk
      ? { provider: "smtp", reason: "SMTP configured", issues: [] }
      : { provider: null, reason: `EMAIL_PROVIDER=smtp but SMTP is incomplete: missing/invalid ${sIssues.join(", ")}.`, issues: sIssues };
  }
  if (want === "resend") {
    return resendOk
      ? { provider: "resend", reason: "Resend configured", issues: [] }
      : { provider: null, reason: `EMAIL_PROVIDER=resend but Resend is incomplete: missing/invalid ${rIssues.join(", ")}.`, issues: rIssues };
  }
  if (smtpOk) return { provider: "smtp", reason: "SMTP configured", issues: [] };
  if (resendOk) return { provider: "resend", reason: "Resend configured", issues: [] };
  return {
    provider: null,
    reason:
      `No usable email provider configured. SMTP needs: ${sIssues.join(", ") || "—"}. ` +
      `Resend needs: ${rIssues.join(", ") || "—"}. Drafts only until then.`,
    issues: [...sIssues.map((i) => `SMTP:${i}`), ...rIssues.map((i) => `RESEND:${i}`)],
  };
}

const PLACEHOLDER_DOMAINS = new Set(["example.com", "your-verified-domain.com", "example.org", "yourdomain.com"]);

/** Parse an EMAIL_FROM value ("Name <a@b.com>" or bare address) into its address part. */
export function parseFromAddress(value: string | undefined | null): string | null {
  if (!value) return null;
  const m = value.match(/<([^>]+)>/);
  const addr = (m ? m[1] : value).trim().toLowerCase();
  if (!checkEmailSyntax(addr).valid) return null;
  const domain = addr.split("@")[1] || "";
  if (PLACEHOLDER_DOMAINS.has(domain) || domain === "example.com" || domain.endsWith(".example.com")) return null;
  return addr;
}

/**
 * Resolve the effective sender: workspace identity wins, then EMAIL_FROM.
 * Returns an error string when neither yields a syntactically valid address.
 */
export function resolveSender(input: { fromName?: string | null; fromEmail?: string | null }): { from: string; email: string } | { error: string } {
  const wsEmail = (input.fromEmail || "").trim().toLowerCase();
  if (wsEmail) {
    if (!checkEmailSyntax(wsEmail).valid) {
      return { error: `Workspace sender email "${wsEmail}" is not a valid address. Fix it in Settings.` };
    }
    const from = input.fromName?.trim() ? `${input.fromName.trim()} <${wsEmail}>` : wsEmail;
    return { from, email: wsEmail };
  }
  const envFrom = process.env.EMAIL_FROM || "";
  const parsed = parseFromAddress(envFrom);
  if (!parsed) {
    return { error: "No sender identity configured: set a workspace sender email in Settings or EMAIL_FROM in the server environment." };
  }
  return { from: envFrom.trim(), email: parsed };
}

/** Append the opt-out footer (idempotent) — every real send carries a working unsubscribe link. */
export function withUnsubscribeFooter(body: string, unsubscribeUrl?: string): string {
  if (!unsubscribeUrl) return body;
  if (body.includes(unsubscribeUrl)) return body;
  return (
    `${body}\n\n---\n` +
    `You are receiving this email because your business was identified as a potential buyer. ` +
    `To stop receiving outreach from us, unsubscribe here: ${unsubscribeUrl}`
  );
}

export function listUnsubscribeHeaders(unsubscribeUrl?: string): Record<string, string> {
  if (!unsubscribeUrl) return {};
  return {
    "List-Unsubscribe": `<${unsubscribeUrl}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

/** Exact JSON sent to the Resend API (exported so tests can verify payloads without sending). */
export function buildResendPayload(input: SendInput, from: string) {
  const headers = listUnsubscribeHeaders(input.unsubscribeUrl);
  return {
    from,
    to: [input.to],
    subject: input.subject,
    text: withUnsubscribeFooter(input.body, input.unsubscribeUrl),
    ...(Object.keys(headers).length ? { headers } : {}),
    ...(input.attachments?.length
      ? {
          attachments: input.attachments.map((a) => ({
            filename: a.filename,
            content: a.content.toString("base64"),
          })),
        }
      : {}),
  };
}

/** Exact mail options handed to nodemailer (exported for payload tests). */
export function buildSmtpMail(input: SendInput, from: string) {
  const headers = listUnsubscribeHeaders(input.unsubscribeUrl);
  return {
    from,
    to: input.to,
    subject: input.subject,
    text: withUnsubscribeFooter(input.body, input.unsubscribeUrl),
    ...(Object.keys(headers).length ? { headers } : {}),
    ...(input.attachments?.length
      ? {
          attachments: input.attachments.map((a) => ({
            filename: a.filename,
            content: a.content,
            ...(a.contentType ? { contentType: a.contentType } : {}),
          })),
        }
      : {}),
  };
}

export async function sendEmail(input: SendInput): Promise<SendResult> {
  const cfg = emailProviderConfigured();
  if (!cfg.provider) return { ok: false, provider: "smtp", error: cfg.reason };

  const sender = resolveSender({ fromName: input.fromName, fromEmail: input.fromEmail });
  if ("error" in sender) return { ok: false, provider: cfg.provider, error: sender.error };

  if (cfg.provider === "resend") {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(buildResendPayload(input, sender.from)),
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
    const info = await transport.sendMail(buildSmtpMail(input, sender.from));
    return { ok: true, provider: "smtp", messageId: info.messageId || "smtp-unknown" };
  } catch (e) {
    return { ok: false, provider: "smtp", error: (e as Error).message.slice(0, 300) };
  }
}

/** Verify SMTP credentials actually authenticate (used by the integrations "Test connection" action). */
export async function verifySmtpConnection(): Promise<{ ok: boolean; error?: string }> {
  try {
    const port = Number(process.env.SMTP_PORT || 587);
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 10_000,
    });
    await transport.verify();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message.slice(0, 300) };
  }
}
