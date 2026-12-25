"use client";
import { useState } from "react";
import Link from "next/link";
import {
  Sparkles, Search, MailCheck, BrainCircuit, Send, AlertTriangle, CheckCircle2,
  Users, MailCheck as VerifiedIcon, Briefcase, Reply,
} from "lucide-react";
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
  recentLeads: { id: string; companyName: string | null; contactName: string | null; email: string | null; city: string | null; state: string | null; status: string; isDemo: boolean; createdAt: string }[];
  recentActivity: { id: string; kind: string; message: string; createdAt: string }[];
};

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
        <Skeleton className="h-20" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24" />)}
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
        </div>
      </div>
    );
  }

  const empty = data.totalProspects === 0;
  const responseRate = data.sent > 0 ? Math.round((data.replies / data.sent) * 100) : 0;

  // The single most useful next step, in workflow order.
  const nextAction =
    data.pendingVerification > 0
      ? {
          icon: <MailCheck className="size-5" />,
          title: `${data.pendingVerification} email${data.pendingVerification === 1 ? "" : "s"} need verification`,
          text: "Checked addresses are safe to classify and contact — everything else waits.",
          cta: "Verify emails",
          href: "/buyers/verification",
          warn: false,
        }
      : data.unclassified > 0
        ? {
            icon: <BrainCircuit className="size-5" />,
            title: `${data.unclassified} buyer${data.unclassified === 1 ? " is" : "s are"} waiting to be classified`,
            text: "See whether each prospect is a real business buyer before you spend time on outreach.",
            cta: "Classify buyers",
            href: "/buyers/classification",
            warn: false,
          }
        : data.drafted > 0
          ? {
              icon: <Send className="size-5" />,
              title: `${data.drafted} draft${data.drafted === 1 ? "" : "s"} ready to review`,
              text: "Review each message, check the buyer is eligible, then send or save for a campaign.",
              cta: "Review drafts",
              href: "/outreach?tab=drafts",
              warn: false,
            }
          : data.failed > 0
            ? {
                icon: <AlertTriangle className="size-5" />,
                title: `${data.failed} send${data.failed === 1 ? "" : "s"} failed recently`,
                text: "Open sending history to see what went wrong before trying again.",
                cta: "Check sending history",
                href: "/outreach?tab=history",
                warn: true,
              }
            : {
                icon: <CheckCircle2 className="size-5" />,
                title: "You're all caught up",
                text: "Every buyer is verified and classified. Find more buyers to grow the pipeline.",
                cta: "Find new buyers",
                href: "/buyers/discover",
                warn: false,
              };

  return (
    <div>
      <PageHeader
        title="Overview"
        subtitle="What is happening, what needs attention, and what to do next."
        action={
          !empty && (
            <LinkButton variant="primary" href="/buyers/discover">
              <Search className="size-4" /> Find new buyers
            </LinkButton>
          )
        }
      />

      {empty ? (
        <Card>
          <EmptyState
            title="No buyers yet"
            text="Find buyers through research, import a CSV, or load the clearly-labelled demo dataset to explore the whole workflow."
            action={
              <div className="flex gap-2">
                <Button variant="primary" onClick={loadDemo} loading={loadingDemo}>
                  <Sparkles className="size-4" /> Load demo data
                </Button>
                <LinkButton href="/buyers/discover">Start discovery</LinkButton>
              </div>
            }
          />
        </Card>
      ) : (
        <>
          {/* Next action */}
          <div
            className={
              "mb-5 flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 " +
              (nextAction.warn
                ? "border-[var(--color-danger)]/30 bg-[var(--color-danger)]/10"
                : "border-[var(--color-accent)]/30 bg-[var(--color-accent-soft)]")
            }
          >
            <span className={nextAction.warn ? "text-[var(--color-danger)]" : "text-[var(--color-accent-strong)] dark:text-[var(--color-accent)]"}>
              {nextAction.icon}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{nextAction.title}</p>
              <p className="text-xs text-[var(--color-muted)]">{nextAction.text}</p>
            </div>
            <LinkButton variant="primary" href={nextAction.href}>{nextAction.cta}</LinkButton>
          </div>

          {!!data.demoProspects && (
            <div className="mb-4">
              <Notice tone="info">
                {data.demoProspects} prospect(s) are clearly-labelled DEMO records on reserved <code>.example</code> domains.
                Remove them anytime from Settings → Demonstration data.
              </Notice>
            </div>
          )}

          {/* Headline numbers */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <KpiCard label="Total buyers" value={data.totalProspects} sub={`${data.uniqueCompanies} unique companies`} />
            <KpiCard label="B2B buyers" value={data.b2b} sub={`${data.potentialBusiness} potential businesses`} tone="good" />
            <KpiCard label="Emails sent" value={data.sent} sub={data.drafted ? `${data.drafted} drafts waiting` : "provider-accepted"} />
            <KpiCard label="Replies" value={data.replies} sub={data.sent ? `${responseRate}% response rate` : "no sends yet"} tone="good" />
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {/* Compact pipeline */}
            <Card>
              <CardHeader title="Buyer pipeline" subtitle="How prospects move from discovery to replies" />
              <div className="space-y-3 p-4">
                <PipelineBar label="Discovered" value={data.totalProspects} max={data.totalProspects} icon={<Users className="size-3.5" />} />
                <PipelineBar label="Emails verified" value={data.validEmails} max={data.totalProspects} icon={<VerifiedIcon className="size-3.5" />} />
                <PipelineBar label="Classified" value={data.totalProspects - data.unclassified} max={data.totalProspects} icon={<Briefcase className="size-3.5" />} />
                <PipelineBar label="Contacted" value={data.sent} max={Math.max(data.sent, 1)} icon={<Send className="size-3.5" />} />
                <PipelineBar label="Replied" value={data.replies} max={Math.max(data.sent, 1)} icon={<Reply className="size-3.5" />} />
              </div>
            </Card>

            {/* Recent activity */}
            <Card>
              <CardHeader title="Recent activity" subtitle="Important operations across your workspace" />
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

          {/* Recent buyers */}
          {!!data.recentLeads.length && (
            <Card className="mt-4">
              <CardHeader
                title="Recent buyers"
                subtitle="Latest records added to your workspace"
                action={<LinkButton href="/buyers">View all buyers</LinkButton>}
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
                          <Link href={`/buyers/${l.id}`} className="flex items-center gap-2 font-medium hover:text-[var(--color-accent)]">
                            {l.companyName || l.email || "—"} {l.isDemo && <DemoBadge />}
                          </Link>
                        </td>
                        <td className="px-4 py-2.5 text-[var(--color-muted)]">{l.contactName || "—"}</td>
                        <td className="px-4 py-2.5 text-[var(--color-muted)]">{[l.city, l.state].filter(Boolean).join(", ") || "—"}</td>
                        <td className="px-4 py-2.5"><Badge value={l.status} /></td>
                        <td className="px-4 py-2.5 text-xs text-[var(--color-muted)]">{fmtDate(l.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}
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
