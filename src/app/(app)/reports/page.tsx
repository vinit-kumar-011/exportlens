"use client";
import { useMemo, useState } from "react";
import { Download, Printer } from "lucide-react";
import { fmtPct, useApi } from "@/lib/client";
import { Button, Card, CardHeader, ErrorState, Notice, PageHeader, SelectField, Skeleton, Stat, TextField } from "@/components/ui";
import { Bars, ChartEmpty, Donut, TrendChart } from "@/components/charts";
import { sourceLabel } from "@/lib/leads-core";
import type { getReport } from "@/lib/reports";

type Report = Awaited<ReturnType<typeof getReport>>;
const DEFS: [string, string][] = [
  ["Email verification rate", "Valid ÷ (all leads with a completed check). Pending excluded. Valid at domain level means MX exists – not a confirmed mailbox unless a provider was used."],
  ["Delivery success rate", "Provider-sent messages not marked bounced/failed ÷ (provider-sent + failed). Drafts and manually-logged sends are excluded."],
  ["Response rate", "Messages with a logged reply ÷ messages sent. Replies are logged manually (no inbox integration)."],
  ["Qualified buyers", "Leads whose status is Qualified, Contacted, Replied or Interested."],
  ["Emails sent", "Messages accepted by an email provider, or manually marked as sent. Drafts are never counted as sent."],
];

export default function Reports() {
  const [f, setF] = useState({ from: "", to: "", productId: "", country: "", state: "", city: "", source: "", origin: "" });
  const qs = useMemo(() => { const p = new URLSearchParams(); Object.entries(f).forEach(([k, v]) => v && p.set(k, v)); return p.toString(); }, [f]);
  const { data: r, error, reload } = useApi<Report>(`/api/reports?${qs}`);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((s) => ({ ...s, [k]: e.target.value }));
  const opts = (arr: string[], all: string): readonly (readonly [string, string])[] => [["", all], ...arr.map((x) => [x, x] as const)];
  const k = r?.kpis;
  return (
    <div>
      <PageHeader title="Reports & Analytics" subtitle="All figures are computed from persisted records with the filters below."
        actions={<><a href={`/api/reports?format=csv&${qs}`}><Button><Download className="size-4" />Export CSV</Button></a><Button onClick={() => window.print()}><Printer className="size-4" />Print report</Button></>} />
      <Card className="mb-4 no-print"><div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
        <TextField label="From" type="date" value={f.from} onChange={set("from")} /><TextField label="To" type="date" value={f.to} onChange={set("to")} />
        <SelectField label="Product" value={f.productId} onChange={set("productId")} options={[["", "All products"], ...(r?.options.products.map((p) => [p.id, p.name] as const) ?? [])]} />
        <SelectField label="Country" value={f.country} onChange={set("country")} options={opts(r?.options.countries ?? [], "All countries")} />
        <SelectField label="State" value={f.state} onChange={set("state")} options={opts(r?.options.states ?? [], "All states")} />
        <SelectField label="City" value={f.city} onChange={set("city")} options={opts(r?.options.cities ?? [], "All cities")} />
        <SelectField label="Source" value={f.source} onChange={set("source")} options={[["", "All sources"], ...(r?.options.sources.map((s) => [s, sourceLabel(s)] as const) ?? [])]} />
        <SelectField label="Data origin" value={f.origin} onChange={set("origin")} options={[["", "Real + demo"], ["real", "Real data only"], ["demo", "Demo data only"]]} />
      </div></Card>
      {error ? <ErrorState message={error} onRetry={reload} /> : !r || !k ? <Skeleton className="h-96" /> : (
        <>
          {f.origin !== "real" && <div className="mb-4"><Notice tone="warn" title="Demo data may be included">Switch &quot;Data origin&quot; to &quot;Real data only&quot; to exclude synthetic demo prospects from every figure.</Notice></div>}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
            <Stat label="Total leads" value={k.totalLeads} /><Stat label="Unique companies" value={k.uniqueCompanies} />
            <Stat label="Email verification rate" value={fmtPct(k.emailVerificationRate)} sub={`${k.validEmails} valid of ${k.totalLeads - k.pendingEmails} checked`} tone="ok" />
            <Stat label="Qualified buyers" value={k.qualified} tone="violet" /><Stat label="B2B classified" value={k.b2b} /><Stat label="Interested buyers" value={k.interested} tone="ok" />
            <Stat label="Emails drafted" value={k.drafted} /><Stat label="Outreach volume (sent)" value={k.sent} /><Stat label="Failed sends" value={k.failed} tone="bad" />
            <Stat label="Delivery success rate" value={fmtPct(k.deliverySuccessRate)} sub="Provider sends only" /><Stat label="Response rate" value={fmtPct(k.responseRate)} sub={`${k.replies} repl${k.replies === 1 ? "y" : "ies"}`} tone="info" /><Stat label="Pending verification" value={k.pendingEmails} tone="warn" />
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2"><CardHeader title="Leads added per day" /><div className="p-3"><TrendChart data={r.trend} /></div></Card>
            <Card><CardHeader title="Buyer classification" /><div className="p-3">{r.classification.some((c) => c.value) ? <Donut data={r.classification} /> : <ChartEmpty />}</div></Card>
            <Card><CardHeader title="Leads by source" /><div className="p-3">{r.bySource.length ? <Bars horizontal data={r.bySource.map((s) => ({ ...s, name: sourceLabel(s.name) }))} /> : <ChartEmpty />}</div></Card>
            <Card><CardHeader title="Leads by state / region" /><div className="p-3">{r.byState.length ? <Bars horizontal data={r.byState.slice(0, 8)} /> : <ChartEmpty />}</div></Card>
            <Card><CardHeader title="Leads by product category" /><div className="p-3">{r.byProduct.length ? <Bars horizontal data={r.byProduct.slice(0, 8)} /> : <ChartEmpty />}</div></Card>
            <Card><CardHeader title="Email verification status" /><div className="p-3">{r.emailStatus.some((e) => e.value) ? <Donut data={r.emailStatus} /> : <ChartEmpty />}</div></Card>
            <Card><CardHeader title="Outreach funnel" /><div className="p-3">{r.outreach.some((e) => e.value) ? <Bars data={r.outreach} /> : <ChartEmpty text="No outreach yet" />}</div></Card>
            <Card><CardHeader title="Leads by city" /><div className="p-3">{r.byCity.length ? <Bars horizontal data={r.byCity.slice(0, 8)} /> : <ChartEmpty />}</div></Card>
          </div>
          <Card className="mt-4"><CardHeader title="Metric definitions" /><dl className="grid gap-x-8 gap-y-3 p-4 text-sm md:grid-cols-2">{DEFS.map(([t, d]) => <div key={t}><dt className="font-medium">{t}</dt><dd className="text-xs text-muted">{d}</dd></div>)}</dl></Card>
        </>
      )}
    </div>
  );
}
