"use client";
import { useState } from "react";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend,
} from "recharts";
import { Download, Printer } from "lucide-react";
import { api, useApi, toast, download } from "@/lib/client";
import { Card, CardHeader, Button, SelectField, TextField, PageHeader, Notice, Skeleton, EmptyState } from "@/components/ui";

type Report = {
  totals: { leads: number; uniqueCompanies: number; withEmail: number; qualified: number; interested: number };
  bySource: { source: string | null; count: number }[];
  byCountry: { country: string | null; count: number }[];
  byStatus: { status: string; count: number }[];
  byProductCategory: { category: string | null; count: number }[];
  verification: { status: string; count: number }[];
  classification: { buyerType: string; count: number }[];
  outreach: {
    byStatus: { status: string; count: number }[];
    drafted: number; sent: number; deliveredProviderAccepted: number;
    failed: number; replied: number; responseRate: number; deliveryRate: number;
  };
  definitions: Record<string, string>;
};

const COLORS = ["#0e7c6b", "#0ea5e9", "#f59e0b", "#8b5cf6", "#ef4444", "#64748b", "#ec4899", "#14b8a6", "#84cc16"];

export default function ReportsPage() {
  const [filters, setFilters] = useState({ from: "", to: "", source: "", country: "" });
  const [qs, setQs] = useState("");

  const { data, loading, error } = useApi<Report>(`/api/reports${qs}`);

  const apply = () => {
    const p = new URLSearchParams();
    if (filters.from) p.set("from", filters.from);
    if (filters.to) p.set("to", filters.to);
    if (filters.source) p.set("source", filters.source);
    if (filters.country) p.set("country", filters.country);
    setQs(p.toString() ? `?${p.toString()}` : "");
  };

  const exportCsv = () => {
    if (!data) return;
    const rows: string[][] = [["metric", "value"]];
    const push = (m: string, v: string | number) => rows.push([m, String(v)]);
    push("total_leads", data.totals.leads);
    push("unique_companies", data.totals.uniqueCompanies);
    push("leads_with_email", data.totals.withEmail);
    push("qualified_leads", data.totals.qualified);
    push("interested_or_replied", data.totals.interested);
    data.bySource.forEach((s) => push(`leads_by_source:${s.source || "unknown"}`, s.count));
    data.byCountry.forEach((s) => push(`leads_by_country:${s.country || "unknown"}`, s.count));
    data.byStatus.forEach((s) => push(`leads_by_status:${s.status}`, s.count));
    data.verification.forEach((v) => push(`verification:${v.status}`, v.count));
    data.classification.forEach((c) => push(`classification:${c.buyerType}`, c.count));
    push("emails_drafted", data.outreach.drafted);
    push("emails_sent", data.outreach.sent);
    push("provider_accepted", data.outreach.deliveredProviderAccepted);
    push("send_failures", data.outreach.failed);
    push("replies", data.outreach.replied);
    push("response_rate_pct", data.outreach.responseRate);
    push("provider_acceptance_rate_pct", data.outreach.deliveryRate);
    const csv = rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n");
    download("exportlens-report.csv", csv);
    toast("ok", "Report exported");
  };

  if (error) return <Notice tone="bad">{error}</Notice>;

  return (
    <div className={typeof window !== "undefined" && window.location.search.includes("print") ? "" : ""}>
      <PageHeader
        title="Reports & Analytics"
        subtitle="Every metric is computed from persisted records with an explicit definition — drafts are never counted as sends."
        action={
          <div className="flex gap-2 print:hidden">
            <Button onClick={exportCsv} disabled={!data}><Download className="size-4" /> Export CSV</Button>
            <Button onClick={() => window.print()}><Printer className="size-4" /> Print</Button>
          </div>
        }
      />

      {/* Filters */}
      <Card className="mb-4 p-3 print:hidden">
        <div className="flex flex-wrap items-end gap-3">
          <TextField label="From" type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} className="w-40" />
          <TextField label="To" type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} className="w-40" />
          <SelectField label="Source" value={filters.source} onChange={(e) => setFilters({ ...filters, source: e.target.value })} className="w-44">
            <option value="">All sources</option>
            {["linkedin", "google", "importyeti", "trade_show", "exhibitor", "alibaba", "indiamart", "csv", "manual", "demo"].map((s) => <option key={s} value={s}>{s}</option>)}
          </SelectField>
          <TextField label="Country" value={filters.country} onChange={(e) => setFilters({ ...filters, country: e.target.value })} placeholder="United States" className="w-44" />
          <Button variant="primary" onClick={apply}>Apply filters</Button>
        </div>
      </Card>

      {loading && <div className="space-y-4"><Skeleton className="h-28" /><Skeleton className="h-72" /><Skeleton className="h-72" /></div>}

      {!loading && data && data.totals.leads === 0 && (
        <Card><EmptyState title="No data to report" text="Add or import leads first — reports appear as soon as records exist." /></Card>
      )}

      {!loading && data && data.totals.leads > 0 && (
        <>
          {/* Headline metrics */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6 print:grid-cols-6">
            <Metric label="Total leads" value={data.totals.leads} />
            <Metric label="Unique companies" value={data.totals.uniqueCompanies} />
            <Metric label="Qualified buyers" value={data.totals.qualified} tone="good" />
            <Metric label="Interested / replied" value={data.totals.interested} tone="good" />
            <Metric label="Emails sent" value={data.outreach.sent} />
            <Metric label="Response rate" value={`${data.outreach.responseRate}%`} tone="good" />
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-2 print:grid-cols-2">
            <Card>
              <CardHeader title="Leads by source" />
              <ChartPie data={data.bySource.map((s) => ({ name: s.source || "unknown", value: s.count }))} />
            </Card>
            <Card>
              <CardHeader title="Leads by geography" />
              <ChartBars data={data.byCountry.map((s) => ({ name: s.country || "unknown", value: s.count }))} />
            </Card>
            <Card>
              <CardHeader title="Buyer classification distribution" />
              <ChartPie data={data.classification.map((c) => ({ name: c.buyerType.replace(/_/g, " "), value: c.count }))} />
            </Card>
            <Card>
              <CardHeader title="Email verification success rate" subtitle={`${data.verification.filter((v) => v.status === "valid").length} valid status(es) recorded`} />
              <ChartBars data={data.verification.map((v) => ({ name: v.status, value: v.count }))} />
            </Card>
            <Card>
              <CardHeader title="Pipeline by status" />
              <ChartBars data={data.byStatus.map((v) => ({ name: v.status.replace(/_/g, " "), value: v.count }))} />
            </Card>
            <Card>
              <CardHeader title="Outreach volume & outcomes" />
              <ChartBars data={[
                { name: "drafted", value: data.outreach.drafted },
                { name: "sent", value: data.outreach.sent },
                { name: "provider-accepted", value: data.outreach.deliveredProviderAccepted },
                { name: "replies", value: data.outreach.replied },
                { name: "failed", value: data.outreach.failed },
              ]} />
            </Card>
          </div>

          {/* Product categories */}
          {!!data.byProductCategory.length && (
            <Card className="mt-4">
              <CardHeader title="Products by category" />
              <ChartBars data={data.byProductCategory.map((p) => ({ name: p.category || "uncategorised", value: p.count }))} horizontal />
            </Card>
          )}

          {/* Definitions */}
          <Card className="mt-4">
            <CardHeader title="Metric definitions" subtitle="Accuracy matters — here is exactly what each number means" />
            <div className="space-y-2 p-4 text-xs text-[var(--color-muted)]">
              <p><b className="text-[var(--color-ink)]">Drafted:</b> {data.definitions.drafted}</p>
              <p><b className="text-[var(--color-ink)]">Sent:</b> {data.definitions.sent}</p>
              <p><b className="text-[var(--color-ink)]">Response rate:</b> {data.definitions.responseRate}</p>
              <p><b className="text-[var(--color-ink)]">Delivery rate:</b> {data.definitions.deliveryRate}</p>
              <p><b className="text-[var(--color-ink)]">Verified:</b> results are labelled mailbox vs domain_level_only vs syntax_only on every record.</p>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

function Metric({ label, value, tone }: { label: string; value: string | number; tone?: "good" | "bad" }) {
  return (
    <Card className="p-4 print:p-2">
      <p className="text-xs text-[var(--color-muted)]">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tracking-tight ${tone === "good" ? "text-[var(--color-accent)]" : tone === "bad" ? "text-[var(--color-danger)]" : ""}`}>{value}</p>
    </Card>
  );
}

function ChartBars({ data, horizontal }: { data: { name: string; value: number }[]; horizontal?: boolean }) {
  if (!data.length) return <div className="flex h-56 items-center justify-center text-xs text-[var(--color-muted)]">No data</div>;
  return (
    <div className="h-56 p-4">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout={horizontal ? "vertical" : undefined}>
          <XAxis type={horizontal ? "number" : "category"} dataKey={horizontal ? undefined : "name"} tick={{ fontSize: 10 }} stroke="var(--color-muted)" hide={horizontal} />
          <YAxis type={horizontal ? "category" : "number"} dataKey={horizontal ? "name" : undefined} tick={{ fontSize: 10 }} stroke="var(--color-muted)" width={horizontal ? 100 : 30} allowDecimals={false} />
          <Tooltip contentStyle={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: 8, fontSize: 12 }} />
          <Bar dataKey="value" fill="var(--color-accent)" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function ChartPie({ data }: { data: { name: string; value: number }[] }) {
  if (!data.length) return <div className="flex h-56 items-center justify-center text-xs text-[var(--color-muted)]">No data</div>;
  return (
    <div className="h-56 p-4">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={40} outerRadius={70} paddingAngle={2}>
            {data.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
          </Pie>
          <Tooltip contentStyle={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: 8, fontSize: 12 }} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
