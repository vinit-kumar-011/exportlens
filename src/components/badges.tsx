"use client";
import { Badge, type Tone } from "@/components/ui";
import { ORIGIN_LABEL, buyerTypeLabel, sourceLabel, statusLabel } from "@/lib/leads-core";
import { EMAIL_STATUS_LABEL } from "@/lib/email-syntax";

const STATUS_TONE: Record<string, Tone> = {
  newly_discovered: "neutral", pending_validation: "warn", pending_classification: "warn", qualified: "ok", needs_review: "violet",
  contacted: "info", replied: "accent", interested: "ok", not_interested: "neutral", disqualified: "bad",
};
export const StatusBadge = ({ status }: { status: string }) => <Badge tone={STATUS_TONE[status] ?? "neutral"}>{statusLabel(status)}</Badge>;

const EMAIL_TONE: Record<string, Tone> = { valid: "ok", invalid: "bad", risky: "warn", disposable: "bad", unknown: "neutral", pending: "warn" };
export const EmailBadge = ({ status }: { status: string }) => <Badge tone={EMAIL_TONE[status] ?? "neutral"}>{EMAIL_STATUS_LABEL[status] ?? status}</Badge>;

const BUYER_TONE: Record<string, Tone> = { B2B: "ok", INDIVIDUAL: "bad", POTENTIAL_BUSINESS: "warn", UNCERTAIN: "neutral" };
export const BuyerBadge = ({ type }: { type?: string | null }) => (type ? <Badge tone={BUYER_TONE[type] ?? "neutral"}>{buyerTypeLabel(type)}</Badge> : <Badge>Unclassified</Badge>);

export const SourceBadge = ({ source, origin }: { source?: string; origin: string }) => (
  <Badge tone={origin === "demo" ? "warn" : origin === "api" ? "ok" : "neutral"} title={source ? sourceLabel(source) : undefined}>
    {origin === "demo" ? "DEMO" : ORIGIN_LABEL[origin] ?? origin}
  </Badge>
);

export const ClassSourceBadge = ({ source }: { source?: string | null }) =>
  source === "gemini" ? <Badge tone="info">Gemini AI</Badge> : source === "rules_fallback" ? <Badge tone="warn" title="Deterministic heuristics – not AI">Rules-based fallback</Badge> : source === "manual" ? <Badge tone="accent">Manual review</Badge> : null;
