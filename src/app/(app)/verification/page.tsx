"use client";
import Link from "next/link";
import { useState } from "react";
import { MailCheck, ShieldCheck } from "lucide-react";
import { api, fmtDateTime, useApi } from "@/lib/client";
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, Notice, PageHeader, Pagination, Stat, Tabs, TableSkeleton, Td, Th, useUi } from "@/components/ui";
import { EmailBadge } from "@/components/badges";
import type { LeadRow } from "@/lib/lead-service";
import type { getReport } from "@/lib/reports";

type Ver = { id: string; leadId: string; email: string; status: string; level: string; provider: string; details: { reason?: string }; checkedAt: string; companyName: string; isDemo: boolean };
const LEVEL: Record<string, [string, "ok" | "neutral" | "warn"]> = { mailbox: ["Mailbox-level", "ok"], domain: ["Domain-level only", "neutral"], syntax: ["Syntax only", "neutral"], simulated: ["Demo simulation", "warn"] };

export default function Verification() {
  const { toast } = useUi();
  const [tab, setTab] = useState<"leads" | "history">("leads");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const { data, error, reload, loading } = useApi<{ rows: LeadRow[]; total: number; page: number; pageSize: number }>(`/api/leads?${status ? `emailStatus=${status}&` : ""}page=${page}&pageSize=25&sort=company&dir=asc`);
  const { data: hist, reload: reloadHist, loading: hl } = useApi<Ver[]>(tab === "history" ? "/api/verification" : null);
  const { data: rep, reload: reloadRep } = useApi<Awaited<ReturnType<typeof getReport>>>("/api/reports");
  const { data: acct } = useApi<{ capabilities: { zerobounce: boolean } }>("/api/account");
  const run = async (ids: string[]) => {
    if (!ids.length) return;
    setBusy(true);
    try {
      let checked = 0, skipped = 0;
      for (let i = 0; i < ids.length; i += 50) {
        const r = await api<{ checked: number; skippedNoEmail: number }>("/api/leads/bulk", { body: { action: "verify", ids: ids.slice(i, i + 50) } });
        checked += r.checked; skipped += r.skippedNoEmail;
      }
      toast("success", `Verified ${checked} email(s)${skipped ? `; ${skipped} lead(s) had no email` : ""}`); setSel(new Set()); reload(); reloadHist(); reloadRep();
    } catch (e) { toast("error", (e as Error).message); } finally { setBusy(false); }
  };
  const allPending = async () => { const r = await api<{ rows: LeadRow[] }>("/api/leads?emailStatus=pending&pageSize=200"); if (!r.rows.length) { toast("info", "No pending emails"); return; } await run(r.rows.map((x) => x.id)); };
  const k = rep?.kpis;
  return (
    <div>
      <PageHeader title="Email Verification" subtitle="Syntax, domain and DNS/MX validation, plus optional third-party mailbox verification."
        actions={<Button variant="primary" loading={busy} onClick={allPending}><ShieldCheck className="size-4" />Verify all pending</Button>} />
      <div className="mb-4"><Notice tone={acct?.capabilities.zerobounce ? "ok" : "info"} title={acct?.capabilities.zerobounce ? "ZeroBounce mailbox verification is active" : "Basic validation mode (no mailbox verification)"}>
        {acct?.capabilities.zerobounce ? "Results from ZeroBounce are mailbox-level. If the provider fails, the app falls back to basic checks and says so." : "Without a verification provider, “Valid” means the syntax is correct and the domain publishes MX records. It does NOT prove the mailbox exists. Set ZEROBOUNCE_API_KEY for mailbox-level checks. Demo leads use a labelled simulation."}</Notice></div>
      {k && <div className="mb-4 grid grid-cols-3 gap-3 md:grid-cols-6"><Stat label="Valid" value={k.validEmails} tone="ok" /><Stat label="Invalid" value={k.invalidEmails} tone="bad" /><Stat label="Risky" value={k.riskyEmails} tone="warn" /><Stat label="Disposable" value={k.disposableEmails} tone="bad" /><Stat label="Unknown" value={k.unknownEmails} /><Stat label="Pending" value={k.pendingEmails} tone="warn" /></div>}
      <Tabs value={tab} onChange={setTab} tabs={[["leads", "Leads"], ["history", "Verification history"]]} />
      {tab === "leads" ? (
        <Card>
          <div className="flex flex-wrap items-center gap-2 border-b p-3">
            <select aria-label="Filter by email status" className="input !w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option>{["pending", "valid", "invalid", "risky", "disposable", "unknown"].map((s) => <option key={s} value={s}>{s}</option>)}</select>
            <Button size="sm" variant="primary" disabled={!sel.size} loading={busy} onClick={() => run([...sel])}><MailCheck className="size-3.5" />Verify {sel.size || ""} selected</Button>
          </div>
          {error ? <ErrorState message={error} onRetry={reload} /> : loading && !data ? <TableSkeleton /> : !data?.rows.length ? <EmptyState title="No leads" text={<>Add leads first from <Link className="text-accent underline" href="/leads">Lead Database</Link>.</>} /> : (
            <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b"><Th className="w-8"><input type="checkbox" aria-label="Select all" checked={data.rows.every((r) => sel.has(r.id))} onChange={() => setSel((s) => { const all = data.rows.every((r) => s.has(r.id)); const n = new Set(s); data.rows.forEach((r) => (all ? n.delete(r.id) : n.add(r.id))); return n; })} /></Th><Th>Company</Th><Th>Email</Th><Th>Status</Th><Th /></tr></thead>
              <tbody>{data.rows.map((l) => <tr key={l.id} className="border-b last:border-0"><Td><input type="checkbox" aria-label={`Select ${l.companyName}`} checked={sel.has(l.id)} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(l.id)) n.delete(l.id); else n.add(l.id); return n; })} /></Td>
                <Td><Link href={`/leads/${l.id}`} className="font-medium hover:text-accent">{l.companyName}</Link>{l.isDemo && <> <Badge tone="warn">DEMO</Badge></>}</Td><Td className="text-muted">{l.email ?? "— no email —"}</Td><Td>{l.email ? <EmailBadge status={l.emailStatus} /> : "—"}</Td>
                <Td className="text-right"><Button size="sm" disabled={!l.email || busy} onClick={() => run([l.id])}>Verify</Button></Td></tr>)}</tbody></table></div>
          )}
          {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
        </Card>
      ) : (
        <Card><CardHeader title="Verification history" subtitle="Every check is stored with provider, level and details" />
          {hl || !hist ? <TableSkeleton /> : !hist.length ? <EmptyState title="No verifications yet" text="Run a verification to build history." /> : (
            <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b"><Th>Email</Th><Th>Status</Th><Th>Level</Th><Th>Provider</Th><Th>Date</Th><Th>Details</Th></tr></thead>
              <tbody>{hist.map((v) => <tr key={v.id} className="border-b align-top last:border-0"><Td><p>{v.email}</p><p className="text-xs text-muted">{v.companyName}</p></Td><Td><EmailBadge status={v.status} /></Td><Td><Badge tone={LEVEL[v.level]?.[1]}>{LEVEL[v.level]?.[0] ?? v.level}</Badge></Td><Td className="text-xs">{v.provider}</Td><Td className="whitespace-nowrap text-xs text-muted">{fmtDateTime(v.checkedAt)}</Td><Td className="max-w-sm text-xs text-muted">{v.details.reason}</Td></tr>)}</tbody></table></div>
          )}</Card>
      )}
    </div>
  );
}
