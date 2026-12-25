"use client";
import { useState } from "react";
import Link from "next/link";
import { MailCheck, Play } from "lucide-react";
import { api, useApi, toast, fmtDateTime } from "@/lib/client";
import { Card, CardHeader, Button, Badge, EmptyState, PageHeader, Notice, Skeleton } from "@/components/ui";

type Verif = {
  id: string; leadId: string | null; email: string; status: string; provider: string;
  level: string; details: Record<string, unknown>; verifiedAt: string;
};
type LeadRow = { id: string; companyName: string | null; email: string | null; status: string };

export default function VerificationPage() {
  const [busy, setBusy] = useState("");
  const records = useApi<{ items: Verif[] }>("/api/verification");
  const leads = useApi<{ items: LeadRow[]; total: number }>("/api/leads?pageSize=100&sort=created&dir=desc");

  const runOne = async (leadId: string) => {
    setBusy(leadId);
    try {
      const res = await api<{ results: { status: string; level: string }[] }>("/api/verification", { body: { leadIds: [leadId] } });
      toast("ok", `Result: ${res.results[0]?.status} (${res.results[0]?.level?.replace(/_/g, " ")})`);
      records.reload();
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const runAll = async () => {
    setBusy("all");
    try {
      const res = await api<{ results: { status: string }[] }>("/api/verification", { body: { allPending: true } });
      const ok = res.results.filter((r) => r.status !== "skipped").length;
      toast("ok", `Verified ${ok} pending email(s)`);
      records.reload();
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const items = records.data?.items || [];
  const byStatus = items.reduce<Record<string, number>>((acc, v) => ({ ...acc, [v.status]: (acc[v.status] || 0) + 1 }), {});
  const leadsWithEmail = (leads.data?.items || []).filter((l) => l.email);
  const verifiedIds = new Set(items.map((v) => v.leadId).filter(Boolean));
  const unverified = leadsWithEmail.filter((l) => !verifiedIds.has(l.id));

  return (
    <div>
      <PageHeader
        title="Verify buyer emails"
        subtitle="Syntax → DNS/MX → disposable detection, with optional ZeroBounce mailbox verification when configured."
        action={<Button variant="primary" onClick={runAll} loading={busy === "all"} disabled={!unverified.length}>
          <Play className="size-4" /> Verify all pending ({unverified.length})
        </Button>}
      />

      <Card className="mb-4 px-4 py-3 text-sm text-[var(--color-muted)]">
        <span className="font-semibold text-[var(--color-ink)]">{items.length}</span> checks recorded —{" "}
        <span className="font-medium text-[var(--color-accent-strong)] dark:text-[var(--color-accent)]">{byStatus.valid || 0} valid</span> ·{" "}
        {byStatus.invalid || 0} invalid · {byStatus.risky || 0} risky · {byStatus.disposable || 0} disposable · {byStatus.unknown || 0} unknown ·{" "}
        <span className={unverified.length ? "font-medium text-[var(--color-warn)]" : ""}>{unverified.length} awaiting verification</span>
      </Card>

      <div className="mb-4">
        <Notice tone="info">
          Without <code>ZEROBOUNCE_API_KEY</code>, results are <b>domain-level only</b>: “valid” means the domain accepts
          mail (MX present) — it does <b>not</b> mean the mailbox exists. Syntax-only and disposable results are labelled
          with their provider and level on every record.
        </Notice>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Buyers with email addresses" subtitle="Verify individually, or use “Verify all pending” above" />
          <div className="max-h-[28rem] overflow-y-auto">
            {leads.loading && <div className="space-y-2 p-4"><Skeleton className="h-10" /><Skeleton className="h-10" /></div>}
            {!leadsWithEmail.length && <EmptyState title="No leads with email addresses" text="Import or add leads first." />}
            {leadsWithEmail.map((l) => (
              <div key={l.id} className="flex items-center justify-between gap-2 border-b border-[var(--color-border)]/60 px-4 py-2.5 text-sm last:border-0">
                <div className="min-w-0">
                  <Link href={`/buyers/${l.id}`} className="block truncate font-medium hover:text-[var(--color-accent)]">
                    {l.companyName || "—"}
                  </Link>
                  <span className="block truncate text-xs text-[var(--color-muted)]">{l.email}</span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {verifiedIds.has(l.id) && <Badge value="valid" />}
                  <Button size="sm" onClick={() => runOne(l.id)} loading={busy === l.id}>
                    <MailCheck className="size-3.5" /> Verify
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader title="Verification records" subtitle="Newest first — status, provider, level, details" />
          <div className="max-h-[28rem] overflow-y-auto">
            {records.loading && <div className="space-y-2 p-4"><Skeleton className="h-10" /><Skeleton className="h-10" /></div>}
            {!items.length && <EmptyState title="No verification runs yet" text="Press Verify to run checks; results are stored with provider, level and details." />}
            {items.map((v) => (
              <div key={v.id} className="border-b border-[var(--color-border)]/60 px-4 py-2.5 text-sm last:border-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium">{v.email}</span>
                  <Badge value={v.status} />
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--color-muted)]">
                  <span>{v.provider}</span>
                  <span>·</span>
                  <span className={v.level === "mailbox" ? "text-[var(--color-accent)]" : "text-[var(--color-warn)]"}>
                    {v.level.replace(/_/g, " ")}
                  </span>
                  <span>·</span>
                  <span>{fmtDateTime(v.verifiedAt)}</span>
                  {v.details && typeof v.details === "object" && (
                    <span className="truncate">· {Object.entries(v.details as Record<string, unknown>).slice(0, 3).map(([k, val]) => `${k}=${String(val).slice(0, 30)}`).join(" ")}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
