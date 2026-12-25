"use client";
import { useState } from "react";
import Link from "next/link";
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, BarChart, Bar, PieChart, Pie, Cell, Legend,
} from "recharts";
import { Users, Building2, MailCheck, MailX, Clock, Briefcase, UserX, HelpCircle, FileEdit, Send, Reply, Sparkles } from "lucide-react";
import { useApi, api, toast, timeAgo, fmtDate } from "@/lib/client";
import { Card, CardHeader, KpiCard, Badge, DemoBadge, EmptyState, Button, Skeleton, PageHeader, Notice, LinkButton } from "@/components/ui";

type Overview = {
  totalProspects: number;
  uniqueCompanies: number;
  demoProspects: number;
  validEmails: number;
  invalidEmails: number;
  riskyEmails: number;
  pendingVerification: number;
  b2b: number;
  individual: number;
  potentialBusiness: number;
  uncertain: number;
  unclassified: number;
  drafted: number;
  sent: number;
  replies: number;
  failed: number;
  trend: { day: string; count: number }[];
  recentLeads: { id: string; companyName: string | null; contactName: string | null; email: string | null; city: string | null; state: string | null; status: string; isDemo: boolean; createdAt: string }[];
  recentActivity: { id: string; kind: string; message: string; createdAt: string }[];
};

const PIE_COLORS = ["#0e7c6b", "#0ea5e9", "#f59e0b", "#8b5cf6", "#ef4444", "#64748b", "#ec4899", "#14b8a6"];

export default function DashboardPage() {
  const { data, loading, error, reload } = useApi<Overview>("/api/overview");
  const [loadingDemo, setLoadingDemo] = useState(false);

  const loadDemo = async () => {
    setLoadingDemo(true);
    try {
      const res = await api<{ created: number; alreadyLoaded: boolean }>("/api/demo", { method: "POST", body: {} });
      toast("ok", res.alreadyLoaded ? "Demo data already loaded" : `Loaded ${res.created} DEMO-labelled prospects`);
      reload();
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setLoadingDemo(false);
    }
  };

  if (error) return <Notice tone="bad">{error}</Notice>;
  if (loading || !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-24" />)}
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
        </div>
      </div>
    );
  }

  const trendData = data.trend.map((t) => ({ ...t, day: t.day.slice(5) }));
  const sourceData = data.recentLeads.length ? null : null; // source distribution comes from reports; overview shows classification + outreach
  const classData = [
    { name: "B2B buyers", value: data.b2b },
    { name: "Potential business", value: data.potentialBusiness },
    { name: "Individual", value: data.individual },
    { name: "Uncertain", value: data.uncertain },
    { name: "Unclassified", value: data.unclassified },
  ].filter((d) => d.value > 0);

  const outreachData = [
    { name: "Drafted", value: data.drafted },
    { name: "Sent", value: data.sent },
    { name: "Replies", value: data.replies },
    { name: "Failed", value: data.failed },
  ];

  const empty = data.totalProspects === 0;

  return (
    <div>
      <PageHeader
        title="Overview"
        subtitle="Current state of your export buyer discovery pipeline — all metrics from your database."
        action={
          <div className="flex gap-2">
            <Button variant="primary" onClick={loadDemo} loading={loadingDemo}>
              <Sparkles className="size-4" /> Load demo data
            </Button>
            <LinkButton href="/discover">Start discovery</LinkButton>
          </div>
        }
      />

      {empty && (
        <div className="mb-5">
          <Card>
            <EmptyState
              title="No prospects yet"
              text="Capture prospects through manual research, import a CSV, or load the clearly-labelled synthetic demo dataset to explore the whole workflow."
              action={
                <div className="flex gap-2">
                  <Button variant="primary" onClick={loadDemo} loading={loadingDemo}>
                    <Sparkles className="size-4" /> Load demo data
                  </Button>
                  <LinkButton href="/discover">Start discovery</LinkButton>
                </div>
              }
            />
          </Card>
        </div>
      )}

      {!!data.demoProspects && (
        <div className="mb-4">
          <Notice tone="info">
            {data.demoProspects} prospect(s) are clearly-labelled DEMO records on reserved <code>.example</code> domains.
            Remove them anytime from Settings → Reset demo.
          </Notice>
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <KpiCard label="Total prospects" value={data.totalProspects} sub={`${data.uniqueCompanies} unique companies`} />
        <KpiCard label="Valid emails" value={data.validEmails} sub="syntax+DNS verified" tone="good" />
        <KpiCard label="Invalid emails" value={data.invalidEmails} tone="bad" />
        <KpiCard label="Pending verification" value={data.pendingVerification} tone="warn" />
        <KpiCard label="Classified B2B" value={data.b2b} sub={`${data.unclassified} unclassified`} tone="good" />
        <KpiCard label="Individual consumers" value={data.individual} tone="warn" />
        <KpiCard label="Emails drafted" value={data.drafted} />
        <KpiCard label="Emails sent" value={data.sent} sub="provider-accepted" />
        <KpiCard label="Replies received" value={data.replies} tone="good" />
        <KpiCard label="Send failures" value={data.failed} tone={data.failed ? "bad" : undefined} />
        <KpiCard label="Potential business" value={data.potentialBusiness} />
        <KpiCard label="Uncertain" value={data.uncertain} sub="flagged for review" tone="warn" />
      </div>

      {/* Charts */}
      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Buyer discovery trend" subtitle="Prospects discovered per day (last 30 active days)" />
          <div className="h-64 p-4">
            {trendData.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData}>
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} stroke="var(--color-muted)" />
                  <YAxis tick={{ fontSize: 11 }} stroke="var(--color-muted)" allowDecimals={false} width={30} />
                  <Tooltip
                    contentStyle={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: 8, fontSize: 12 }}
                  />
                  <Line type="monotone" dataKey="count" stroke="var(--color-accent)" strokeWidth={2} dot={false} name="Prospects" />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState title="No discovery activity yet" text="Add prospects to see the trend." />
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Buyer classification" subtitle="Latest classification per lead" />
          <div className="h-64 p-4">
            {classData.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={classData} dataKey="value" nameKey="name" innerRadius={45} outerRadius={75} paddingAngle={2}>
                    {classData.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                  </Pie>
                  <Tooltip
                    contentStyle={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: 8, fontSize: 12 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState title="Nothing classified yet" text="Run AI classification from the Lead Database." />
            )}
          </div>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title="Outreach performance" subtitle="Drafted vs sent vs replied" />
          <div className="h-56 p-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={outreachData}>
                <XAxis dataKey="name" tick={{ fontSize: 11 }} stroke="var(--color-muted)" />
                <YAxis tick={{ fontSize: 11 }} stroke="var(--color-muted)" allowDecimals={false} width={30} />
                <Tooltip
                  contentStyle={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: 8, fontSize: 12 }}
                />
                <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                  {outreachData.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <CardHeader title="Pipeline status" subtitle="Leads by pipeline stage" />
          <div className="space-y-2 p-4">
            {data.recentLeads.length === 0 && <p className="text-xs text-[var(--color-muted)]">No leads yet.</p>}
            <PipelineBar label="Prospects discovered" value={data.totalProspects} max={data.totalProspects} icon={<Users className="size-3.5" />} />
            <PipelineBar label="With verified email" value={data.validEmails} max={data.totalProspects} icon={<MailCheck className="size-3.5" />} />
            <PipelineBar label="Classified" value={data.totalProspects - data.unclassified} max={data.totalProspects} icon={<Briefcase className="size-3.5" />} />
            <PipelineBar label="Emails sent" value={data.sent} max={Math.max(data.sent, 1)} icon={<Send className="size-3.5" />} />
            <PipelineBar label="Replies" value={data.replies} max={Math.max(data.sent, 1)} icon={<Reply className="size-3.5" />} />
          </div>
        </Card>

        <Card>
          <CardHeader title="Recent activity" subtitle="Audit trail of important operations" />
          <div className="max-h-64 overflow-y-auto p-2">
            {!data.recentActivity.length && <p className="px-2 py-4 text-xs text-[var(--color-muted)]">No activity recorded yet.</p>}
            {data.recentActivity.map((a) => (
              <div key={a.id} className="flex items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-[var(--color-surface-2)]">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[var(--color-accent)]" />
                <div className="min-w-0">
                  <p className="truncate text-xs">{a.message}</p>
                  <p className="text-[10px] text-[var(--color-muted)]">{a.kind} · {timeAgo(a.createdAt)}</p>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Recent prospects */}
      <Card className="mt-4">
        <CardHeader
          title="Recent prospects"
          subtitle="Latest records added to your workspace"
          action={<LinkButton href="/leads">View all</LinkButton>}
        />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--color-border)] text-left text-xs text-[var(--color-muted)]">
                <th className="px-4 py-2 font-medium">Company</th>
                <th className="px-4 py-2 font-medium">Contact</th>
                <th className="px-4 py-2 font-medium">Location</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 font-medium">Added</th>
              </tr>
            </thead>
            <tbody>
              {data.recentLeads.map((l) => (
                <tr key={l.id} className="border-b border-[var(--color-border)]/60 last:border-0 hover:bg-[var(--color-surface-2)]/50">
                  <td className="px-4 py-2.5">
                    <Link href={`/leads/${l.id}`} className="flex items-center gap-2 font-medium hover:text-[var(--color-accent)]">
                      {l.companyName || l.email || "—"} {l.isDemo && <DemoBadge />}
                    </Link>
                  </td>
                  <td className="px-4 py-2.5 text-[var(--color-muted)]">{l.contactName || "—"}</td>
                  <td className="px-4 py-2.5 text-[var(--color-muted)]">{[l.city, l.state].filter(Boolean).join(", ") || "—"}</td>
                  <td className="px-4 py-2.5"><Badge value={l.status} /></td>
                  <td className="px-4 py-2.5 text-xs text-[var(--color-muted)]">{fmtDate(l.createdAt)}</td>
                </tr>
              ))}
              {!data.recentLeads.length && (
                <tr><td colSpan={5} className="px-4 py-6 text-center text-xs text-[var(--color-muted)]">No prospects yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function PipelineBar({ label, value, max, icon }: { label: string; value: number; max: number; icon: React.ReactNode }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="flex items-center gap-1.5 text-[var(--color-muted)]">{icon}{label}</span>
        <span className="font-semibold">{value}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-[var(--color-surface-2)]">
        <div className="h-full rounded-full bg-[var(--color-accent)] transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
