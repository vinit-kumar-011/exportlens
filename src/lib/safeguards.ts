import { isSendableEmailStatus } from "@/lib/email-syntax";

export type SendCheckInput = {
  approved: boolean;
  providerConfigured: boolean;
  senderAddressSet: boolean;
  message: { toEmail: string; subject: string; body: string; status: string; campaignId?: string | null };
  lead: { status: string; emailStatus: string; email: string | null };
  campaign?: { status: string; dailyLimit: number } | null;
  suppressed: boolean;
  sentTodayInCampaign: number;
  /** Count of sent messages to this address (any campaign) in the duplicate window. */
  recentSendsToAddress: number;
};

export const DUPLICATE_WINDOW_DAYS = 30;
export const MAX_BATCH_SIZE = 25;
export const SENDABLE_LEAD_STATUSES = ["qualified", "contacted"];

/** Pure evaluation of every rule that must pass before an email can be sent. */
export function evaluateSend(i: SendCheckInput): { ok: boolean; blockers: string[] } {
  const b: string[] = [];
  if (!i.approved) b.push("Sending requires explicit user approval");
  if (!i.providerConfigured) b.push("No email delivery provider is configured (save as draft or mark as sent manually)");
  if (!i.senderAddressSet) b.push("Sender name and postal address must be set in Settings (required for sender identification)");
  if (i.message.status === "sent") b.push("Message was already sent");
  if (!i.message.subject.trim() || !i.message.body.trim()) b.push("Subject and body are required");
  if (/\{\{[^}]+\}\}/.test(i.message.subject + i.message.body)) b.push("Unresolved {{variables}} remain in the message");
  if (!i.message.toEmail) b.push("Lead has no email address");
  if (i.suppressed) b.push("Recipient is on the suppression list (unsubscribed or blocked)");
  if (i.lead.emailStatus === "pending") b.push("Email address has not been verified yet");
  else if (!isSendableEmailStatus(i.lead.emailStatus)) b.push(`Email status is "${i.lead.emailStatus}" and cannot be used`);
  if (!SENDABLE_LEAD_STATUSES.includes(i.lead.status)) b.push("Lead must be approved as Qualified before outreach");
  if (i.campaign) {
    if (i.campaign.status === "paused") b.push("Campaign is paused");
    if (i.campaign.status === "completed") b.push("Campaign is completed");
    if (i.sentTodayInCampaign >= i.campaign.dailyLimit) b.push(`Daily sending limit (${i.campaign.dailyLimit}) reached for this campaign`);
  }
  if (i.recentSendsToAddress > 0) b.push(`An email was already sent to this address in the last ${DUPLICATE_WINDOW_DAYS} days`);
  return { ok: b.length === 0, blockers: b };
}
