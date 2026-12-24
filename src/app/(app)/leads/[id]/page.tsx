"use client";
import Link from "next/link";
import { use, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Edit3, ExternalLink, Mail, MailCheck, Trash2, X } from "lucide-react";
import { api, ApiClientError, fmtDate, fmtDateTime, useApi } from "@/lib/client";
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, Modal, Notice, Skeleton, useUi } from "@/components/ui";
import { BuyerBadge, EmailBadge, SourceBadge, StatusBadge } from "@/components/badges";
import { DuplicateModal, LeadForm, type DupMatchView } from "@/components/lead-form";
import { ClassificationPanel } from "@/components/classification-panel";
import { LEAD_STATUSES, REASON_LABEL, sourceLabel } from "@/lib/leads-core";
import type { getLeadDetail } from "@/lib/lead-service";

type Detail = Awaited<ReturnType<typeof getLeadDetail>>;
type Product = { id: string; name: string };

const Row = ({ k, v }: { k: string; v?: React.ReactNode }) => <div className="flex justify-between gap-4 py-1.5 text-sm"><dt className="text-muted">{k}</dt><dd className="text-right">{v || "—"}</dd></div>;

export default function LeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { toast, confirm } = useUi();
  const { data, error, loading, reload } = useApi<Detail>(`/api/leads/${id}`);
  const { data: prods } = useApi<Product[]>("/api/products");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState("");
  const [dupInfo] = useState<DupMatchView[] | null>(null);
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading || !data) return <div className="space-y-3"><Skeleton className="h-10 w-72" /><Skeleton className="h-64" /></div>;
  const { lead, verifications, classifications, messages, activity, products: linked, duplicates } = data;
  const verify = async () => {
    setBusy("verify");
    try { const r = await api<{ results: { status?: string; provider?: string }[]; skippedNoEmail: number }>("/api/leads/bulk", { body: { action: "verify", ids: [lead.id] } }); toast(r.skippedNoEmail ? "error" : "success", r.skippedNoEmail ? "This lead has no email address" : `Result: ${r.results[0]?.status} (${r.results[0]?.provider})`); reload(); } catch (e) { toast("error", (e as Error).message); } finally { setBusy(""); }
  };
  const setStatus = async (status: string) => { try { await api(`/api/leads/${id}`, { method: "PATCH", body: { status } }); toast("success", "Status updated"); reload(); } catch (e) { toast("error", (e as Error).message); } };
  const del = async () => { if (!(await confirm({ title: "Delete this lead?", message: "All verification, classification and outreach history for this lead will be removed.", confirmLabel: "Delete", danger: true }))) return; try { await api(`/api/leads/${id}`, { method: "DELETE" }); toast("success", "Lead deleted"); router.push("/leads"); } catch (e) { toast("error", (e as Error).message); } };
  const link = async (productId: string, on: boolean) => { try { await api(`/api/leads/${id}/products`, { method: on ? "POST" : "DELETE", body: { productId } }); reload(); } catch (e) { toast("error", (e as Error).message); } };
  const save = async (v: Record<string, string>) => {
    try { await api(`/api/leads/${id}`, { method: "PATCH", body: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x === "" && k !== "companyName" ? null : x])) }); toast("success", "Lead updated"); setEditing(false); reload(); } catch (e) { if (e instanceof ApiClientError) throw e; throw e; }
  };
  const initial = Object.fromEntries(Object.entries(lead).map(([k, v]) => [k, typeof v === "string" ? v : ""])) as Record<string, string>;
  const unlinked = prods?.filter((p) => !linked.some((l) => l.id === p.id)) ?? [];
  return (
    <div>
      <Link href="/leads" className="mb-3 inline-flex items-center gap-1 text-xs text-muted hover:text-fg"><ArrowLeft className="size-3.5" />Back to leads</Link>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{lead.companyName}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5"><StatusBadge status={lead.status} /><BuyerBadge type={lead.buyerType} /><EmailBadge status={lead.emailStatus} /><SourceBadge origin={lead.dataOrigin} source={lead.sourcePlatform} />{lead.needsReview && <Badge tone="violet">Needs manual review</Badge>}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Change status" className="input !w-auto" value={lead.status} onChange={(e) => setStatus(e.target.value)}>{LEAD_STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <Button onClick={() => setEditing(true)}><Edit3 className="size-4" />Edit</Button>
          <Link href={`/outreach?leadId=${lead.id}`}><Button variant="primary"><Mail className="size-4" />Compose email</Button></Link>
          <Button variant="ghost" onClick={del} aria-label="Delete lead"><Trash2 className="size-4 text-bad" /></Button>
        </div>
      </div>
      {duplicates.length > 0 && (
        <div className="mb-4"><Notice tone="warn" title="Possible duplicates">{duplicates.map((d) => <span key={d.id} className="mr-3"><Link className="underline" href={`/leads/${d.id}`}>{d.companyName}</Link> ({d.reasons.map((r) => REASON_LABEL[r]).join(", ")})</span>)}<br />Review them in Lead Database → Duplicate review.</Notice></div>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card><CardHeader title="Company & contact" /><dl className="grid gap-x-8 divide-y px-4 py-2 md:grid-cols-2 md:divide-y-0">
            <div className="divide-y"><Row k="Contact" v={lead.contactName} /><Row k="Job designation" v={lead.jobTitle} /><Row k="Email" v={lead.email} /><Row k="Phone" v={lead.phone} /><Row k="Website" v={lead.website && <a className="inline-flex items-center gap-1 text-accent hover:underline" href={/^https?:/.test(lead.website) ? lead.website : `https://${lead.website}`} target="_blank" rel="noopener noreferrer">{lead.website}<ExternalLink className="size-3" /></a>} /></div>
            <div className="divide-y"><Row k="Location" v={[lead.city, lead.state, lead.country].filter(Boolean).join(", ")} /><Row k="Product interest" v={lead.productInterest} /><Row k="Buyer category" v={lead.buyerCategory} /><Row k="Discovered" v={fmtDate(lead.discoveredAt)} /><Row k="Domain (dedupe key)" v={lead.domain} /></div>
          </dl></Card>
          <Card><CardHeader title="Source information" /><dl className="divide-y px-4 py-2"><Row k="Source platform" v={sourceLabel(lead.sourcePlatform)} /><Row k="Data origin" v={<SourceBadge origin={lead.dataOrigin} />} /><Row k="Source URL" v={lead.sourceUrl && <a className="text-accent hover:underline" href={lead.sourceUrl} target="_blank" rel="noopener noreferrer">{lead.sourceUrl}</a>} /></dl>
            {lead.notes && <div className="border-t px-4 py-3"><p className="mb-1 text-xs font-semibold uppercase text-muted">Research notes</p><p className="whitespace-pre-wrap text-sm">{lead.notes}</p></div>}</Card>
          <Card><CardHeader title="AI classification & review" subtitle="Low-confidence results are flagged for manual review. Nothing is qualified without your approval." />
            <div className="p-4"><ClassificationPanel lead={lead} classifications={classifications} onChanged={reload} /></div></Card>
          <Card><CardHeader title="Email validation history" action={<Button size="sm" loading={busy === "verify"} onClick={verify} disabled={!lead.email}><MailCheck className="size-3.5" />Verify now</Button>} />
            {verifications.length === 0 ? <EmptyState title="Not verified yet" text={lead.email ? "Run a verification to check syntax, domain and MX records." : "Add an email address to verify."} /> : (
              <ul className="divide-y">{verifications.map((v) => (
                <li key={v.id} className="px-4 py-3 text-sm"><div className="flex flex-wrap items-center gap-2"><EmailBadge status={v.status} /><span className="text-xs">{v.email}</span><Badge tone={v.level === "mailbox" ? "ok" : v.level === "simulated" ? "warn" : "neutral"}>{v.level === "mailbox" ? "Mailbox-level" : v.level === "simulated" ? "Demo simulation" : v.level === "domain" ? "Domain-level only" : "Syntax only"}</Badge><span className="ml-auto text-xs text-muted">{v.provider} · {fmtDateTime(v.checkedAt)}</span></div>
                  <p className="mt-1 text-xs text-muted">{String((v.details as { reason?: string }).reason ?? "")}</p></li>))}</ul>
            )}</Card>
          <Card><CardHeader title="Outreach history" action={<Link href={`/outreach?leadId=${lead.id}`}><Button size="sm">New email</Button></Link>} />
            {messages.length === 0 ? <EmptyState title="No outreach yet" text="Drafts, sends and replies for this lead appear here." /> : (
              <ul className="divide-y">{messages.map((m) => <li key={m.id} className="px-4 py-3 text-sm"><div className="flex flex-wrap items-center gap-2"><Badge tone={m.status === "sent" ? "ok" : m.status === "failed" ? "bad" : "neutral"}>{m.status}</Badge>{m.status === "sent" && <Badge title="Delivery status as known to this app">{m.deliveryStatus.replace("_", " ")}</Badge>}{m.repliedAt && <Badge tone="accent">Replied</Badge>}<span className="font-medium">{m.subject}</span><span className="ml-auto text-xs text-muted">{fmtDateTime(m.sentAt ?? m.createdAt)}</span></div>{m.error && <p className="mt-1 text-xs text-bad">{m.error}</p>}</li>)}</ul>
            )}</Card>
        </div>
        <div className="space-y-4">
          <Card><CardHeader title="Product interests" subtitle="Catalogues associated with this lead" />
            <div className="space-y-2 p-4">
              {linked.length === 0 && <p className="text-xs text-muted">No products associated.</p>}
              {linked.map((p) => <div key={p.id} className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm"><span>{p.name}<span className="block text-xs text-muted">{p.category}</span></span><button aria-label={`Remove ${p.name}`} onClick={() => link(p.id, false)} className="text-muted hover:text-bad"><X className="size-4" /></button></div>)}
              {unlinked.length > 0 && <select aria-label="Associate product" className="input" value="" onChange={(e) => e.target.value && link(e.target.value, true)}><option value="">+ Associate a product…</option>{unlinked.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
            </div></Card>
          <Card><CardHeader title="Activity timeline" />
            <ol className="max-h-[420px] overflow-y-auto p-4">{activity.length === 0 ? <p className="text-xs text-muted">No activity</p> : activity.map((a) => <li key={a.id} className="relative border-l pb-3 pl-4 last:pb-0"><span className="absolute -left-[5px] top-1.5 size-2.5 rounded-full border-2 border-surface bg-accent" /><p className="text-[13px]">{a.message}</p><p className="text-[11px] text-muted">{fmtDateTime(a.createdAt)}</p></li>)}</ol></Card>
        </div>
      </div>
      <Modal open={editing} onClose={() => setEditing(false)} title="Edit lead" size="lg"><LeadForm initial={initial} submitLabel="Save changes" onSubmit={save} onCancel={() => setEditing(false)} /></Modal>
      <DuplicateModal matches={dupInfo} onClose={() => undefined} onDecide={() => undefined} />
    </div>
  );
}
