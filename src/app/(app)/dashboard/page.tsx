"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Compass, Database, FileUp, Sparkles } from "lucide-react";
import { api, fmtPct, timeAgo, useApi } from "@/lib/client";
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, PageHeader, Skeleton, Stat, TableSkeleton, Td, Th, useUi } from "@/components/ui";
import { Bars, ChartEmpty, Donut, TrendChart } from "@/components/charts";
import { BuyerBadge, EmailBadge, SourceBadge, StatusBadge } from "@/components/badges";
import { sourceLabel, statusLabel } from "@/lib/leads-core";
import type { getReport } from "@/lib/reports";
import type { LeadRow } from "@/lib/lead-service";

type Report = Awaited<ReturnType<typeof getReport>> & { activity: { id: string; message: string; entity: string; createdAt: string }[] };

export default function Dashboard() {
  const { data: r, error, loading, reload } = useApi<Report>("/api/reports?withActivity=1");
  const { data: recent, loading: l2 } = useApi<{ rows: LeadRow[] }>("/api/leads?pageSize=8");
  const { toast } = useUi();
  const [busy, setBusy] = useState(false);
  const loadDemo = async () => {
    setBusy(true);
    try { await api("/api/demo", { method: "POST", body: {} }); toast("success", "Loaded 18 synthetic demo prospects (labelled DEMO)"); reload(); } catch (e) { toast("error", (e as Error).message); } finally { setBusy(false); }
  };
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading || !r) return <div><PageHeader title="Overview" /><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-[88px]" />)}</div><Skeleton className="mt-4 h-64" /></div>;
  const k = r.kpis;
  const cards: [string, number | string, string?, ("ok" | "bad" | "warn" | "info" | "violet")?][] = [
    ["Prospects discovered", k.totalLeads], ["Unique companies", k.uniqueCompanies], ["Valid emails", k.validEmails, "Domain-level unless mailbox provider used", "ok"], ["Invalid emails", k.invalidEmails, undefined, "bad"],
    ["Pending verification", k.pendingEmails, undefined, "warn"], ["B2B buyers", k.b2b, `${k.potentialBusiness} potential business`, "ok"], ["Individual consumers", k.individual], ["Unclassified", k.unclassified, undefined, "warn"],
    ["Emails drafted", k.drafted, "Currently in draft"], ["Emails sent", k.sent, "Accepted by provider or marked sent"], ["Replies received", k.replies, `Response rate ${fmtPct(k.responseRate)}`, "info"],
    ["Qualified buyers", k.qualified, "Qualified → Interested", "violet"],
  ];
  const hasPipeline = r.pipeline.some((p) => p.count > 0);
  const maxPipe = Math.max(1, ...r.pipeline.map((p) => p.count));
  return (
    <div>
      <PageHeader title="Overview" subtitle="Live state of your export buyer discovery pipeline. Every figure is calculated from your database records."
        actions={<><Link href="/discover"><Button variant="primary"><Compass className="size-4" />Discover buyers</Button></Link><Link href="/leads?import=1"><Button><FileUp className="size-4" />Import leads</Button></Link></>} />
      {k.totalLeads === 0 ? (
        <Card><EmptyState icon={<Database className="size-5" />} title="No prospects yet" text="Capture prospects through manual research, import a CSV, or load the clearly-labelled synthetic demo dataset to explore the whole workflow."
          action={<div className="flex gap-2"><Button variant="primary" loading={busy} onClick={loadDemo}><Sparkles className="size-4" />Load demo data</Button><Link href="/discover"><Button>Start discovery</Button></Link></div>} /></Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">{cards.map(([l, v, s, t]) => <Stat key={l} label={l} value={v} sub={s} tone={t} />)}</div>
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2"><CardHeader title="Buyer discovery trend" subtitle="Leads added per day (last 30 days)" /><div className="p-3">{k.totalLeads ? <TrendChart data={r.trend} /> : <ChartEmpty />}</div></Card>
            <Card><CardHeader title="Buyer classification" subtitle="Current classification of all leads" /><div className="p-3">{r.classification.some((c) => c.value) ? <Donut data={r.classification} /> : <ChartEmpty />}</div></Card>
            <Card><CardHeader title="Lead sources" /><div className="p-3">{r.bySource.length ? <Bars horizontal data={r.bySource.map((s) => ({ ...s, name: sourceLabel(s.name) }))} /> : <ChartEmpty />}</div></Card>
            <Card><CardHeader title="Outreach performance" subtitle="Drafted ≠ sent. Sent excludes drafts." /><div className="p-3">{r.outreach.some((o) => o.value) ? <Bars data={r.outreach} /> : <ChartEmpty text="No outreach activity yet" />}</div></Card>
            <Card>
              <CardHeader title="Pipeline status" subtitle="Leads per stage" />
              <div className="space-y-2 p-4">
                {!hasPipeline ? <p className="text-xs text-muted">No leads yet</p> : r.pipeline.filter((p) => p.count > 0).map((p) => (
                  <div key={p.status}><div className="mb-1 flex justify-between text-xs"><span>{statusLabel(p.status)}</span><span className="tabular text-muted">{p.count}</span></div>
                    <div className="h-1.5 rounded-full bg-surface-2"><div className="h-full rounded-full bg-accent transition-all" style={{ width: `${(p.count / maxPipe) * 100}%` }} /></div></div>
                ))}
              </div>
            </Card>
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader title="Recent prospects" action={<Link href="/leads" className="flex items-center gap-1 text-xs font-medium text-accent hover:underline">View all <ArrowRight className="size-3" /></Link>} />
              {l2 || !recent ? <TableSkeleton rows={5} cols={4} /> : (
                <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b"><Th>Company</Th><Th>Location</Th><Th>Email</Th><Th>Buyer type</Th><Th>Status</Th><Th>Source</Th></tr></thead>
                  <tbody>{recent.rows.map((l) => (
                    <tr key={l.id} className="border-b last:border-0 hover:bg-surface-2/60"><Td><Link href={`/leads/${l.id}`} className="font-medium hover:text-accent">{l.companyName}</Link><div className="text-xs text-muted">{l.contactName}</div></Td>
                      <Td className="text-muted">{[l.city, l.state].filter(Boolean).join(", ") || "—"}</Td><Td><EmailBadge status={l.emailStatus} /></Td><Td><BuyerBadge type={l.buyerType} /></Td><Td><StatusBadge status={l.status} /></Td><Td><SourceBadge origin={l.dataOrigin} source={l.sourcePlatform} /></Td></tr>
                  ))}</tbody></table></div>
              )}
            </Card>
            <Card>
              <CardHeader title="Recent activity" />
              <ol className="max-h-[360px] space-y-0 overflow-y-auto p-4">
                {r.activity.length === 0 ? <p className="text-xs text-muted">No activity yet</p> : r.activity.map((a) => (
                  <li key={a.id} className="relative border-l pb-4 pl-4 last:pb-0"><span className="absolute -left-[5px] top-1.5 size-2.5 rounded-full border-2 border-surface bg-accent" />
                    <p className="text-[13px]">{a.message}</p><p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted"><Badge>{a.entity}</Badge>{timeAgo(a.createdAt)}</p></li>
                ))}
              </ol>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
