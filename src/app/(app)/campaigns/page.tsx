"use client";
import { useState } from "react";
import { Pause, Play, Plus, Send, Users } from "lucide-react";
import { api, useApi } from "@/lib/client";
import { Badge, Button, Card, CardHeader, EmptyState, Modal, Notice, PageHeader, SelectField, TableSkeleton, TextArea, TextField, useUi } from "@/components/ui";
import { MessageTable, type Msg } from "@/components/message-table";
import type { LeadRow } from "@/lib/lead-service";

type Campaign = { id: string; name: string; status: string; subject: string; body: string; dailyLimit: number; productId: string | null; stats: { total: number; drafts: number; sent: number; failed: number; replied: number } };
type Template = { id: string; name: string; subject: string; body: string };
type Product = { id: string; name: string };
const TONE: Record<string, "neutral" | "ok" | "warn" | "info"> = { draft: "neutral", active: "ok", paused: "warn", completed: "info" };

export default function Campaigns() {
  const { toast, confirm } = useUi();
  const { data: camps, reload, loading } = useApi<Campaign[]>("/api/campaigns");
  const { data: tpls } = useApi<Template[]>("/api/templates");
  const { data: prods } = useApi<Product[]>("/api/products");
  const { data: acct } = useApi<{ capabilities: { emailProvider: string | null } }>("/api/account");
  const [sel, setSel] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: "", productId: "", subject: "", body: "", dailyLimit: "20" });
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState("");
  const campaign = camps?.find((c) => c.id === sel) ?? null;
  const { data: msgs, reload: reloadMsgs } = useApi<Msg[]>(sel ? `/api/messages?campaignId=${sel}` : null);
  const { data: leads } = useApi<{ rows: LeadRow[] }>(adding ? "/api/leads?status=qualified&pageSize=200&sort=company&dir=asc" : null);
  const refresh = () => { reload(); reloadMsgs(); };
  const inCampaign = new Set((msgs ?? []).map((m) => (m as unknown as { leadId: string }).leadId));

  const create = async () => {
    try { const c = await api<Campaign>("/api/campaigns", { body: { ...form, productId: form.productId || null, dailyLimit: Number(form.dailyLimit) } }); toast("success", "Campaign created"); setCreating(false); setSel(c.id); reload(); } catch (e) { toast("error", (e as Error).message); }
  };
  const call = async (key: string, body: object, ok: (r: never) => string) => {
    setBusy(key);
    try { const r = await api(`/api/campaigns/${sel}`, { body }); toast("success", ok(r as never)); refresh(); } catch (e) { toast("error", (e as Error).message); refresh(); } finally { setBusy(""); }
  };
  const generate = async () => { await call("gen", { action: "generate_drafts", leadIds: [...picked] }, (r: { created: number; skipped: unknown[] }) => `${r.created} draft(s) generated${r.skipped.length ? `, ${r.skipped.length} skipped` : ""}`); setAdding(false); setPicked(new Set()); };
  const sendBatch = async () => {
    const n = Math.min(25, msgs?.filter((m) => m.status === "draft" || m.status === "failed").length ?? 0);
    if (!(await confirm({ title: `Send up to ${n} approved email(s)?`, message: `Each message has been reviewed by you. Emails go through ${acct?.capabilities.emailProvider ?? "your provider"} with pacing, the daily limit (${campaign?.dailyLimit}/day), suppression-list and duplicate-send checks. Blocked messages stay as drafts.`, confirmLabel: "Approve & send" }))) return;
    await call("send", { action: "send_batch", approved: true }, (r: { sent: number; failed: number }) => `${r.sent} sent, ${r.failed} blocked/failed`);
  };

  return (
    <div>
      <PageHeader title="Campaigns" subtitle="Controlled batch outreach: generate personalised drafts, review them, then approve a rate-limited send."
        actions={<Button variant="primary" onClick={() => { setForm({ name: "", productId: "", subject: tpls?.[0]?.subject ?? "", body: tpls?.[0]?.body ?? "", dailyLimit: "20" }); setCreating(true); }}><Plus className="size-4" />New campaign</Button>} />
      {acct && !acct.capabilities.emailProvider && <div className="mb-4"><Notice tone="warn" title="No email provider configured">Campaigns operate in draft mode: generate and review drafts, then send them yourself and use &quot;Mark as sent manually&quot;. Nothing is reported as delivered.</Notice></div>}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="h-fit">
          <CardHeader title="All campaigns" />
          {loading && !camps ? <TableSkeleton rows={3} cols={2} /> : !camps?.length ? <EmptyState icon={<Send className="size-5" />} title="No campaigns yet" text="Create a campaign, add qualified leads and generate drafts." /> : (
            <ul className="divide-y">{camps.map((c) => (
              <li key={c.id}><button onClick={() => setSel(c.id)} className={`w-full px-4 py-3 text-left hover:bg-surface-2 ${sel === c.id ? "bg-accent-soft" : ""}`}>
                <div className="flex items-center justify-between"><span className="font-medium">{c.name}</span><Badge tone={TONE[c.status]}>{c.status}</Badge></div>
                <p className="mt-1 text-xs text-muted">{c.stats.total} messages · {c.stats.drafts} drafts · {c.stats.sent} sent · {c.stats.replied} replied{c.stats.failed ? ` · ${c.stats.failed} failed` : ""}</p></button></li>))}</ul>
          )}
        </Card>
        <div className="lg:col-span-2">
          {!campaign ? <Card><EmptyState title="Select a campaign" text="Pick a campaign to manage recipients, review drafts and track sending." /></Card> : (
            <Card>
              <CardHeader title={campaign.name} subtitle={`Daily limit ${campaign.dailyLimit} · max 25 per batch · status ${campaign.status}`}
                action={<div className="flex flex-wrap justify-end gap-2">
                  <Button size="sm" onClick={() => { setPicked(new Set()); setAdding(true); }}><Users className="size-3.5" />Add recipients</Button>
                  {campaign.status === "paused" ? <Button size="sm" loading={busy === "resume"} onClick={() => call("resume", { action: "resume" }, () => "Campaign resumed")}><Play className="size-3.5" />Resume</Button> : campaign.status !== "completed" && <Button size="sm" loading={busy === "pause"} onClick={() => call("pause", { action: "pause" }, () => "Campaign paused")}><Pause className="size-3.5" />Pause</Button>}
                  <Button size="sm" variant="primary" loading={busy === "send"} disabled={!acct?.capabilities.emailProvider || campaign.status === "paused" || !campaign.stats.drafts} onClick={sendBatch}><Send className="size-3.5" />Approve &amp; send batch</Button></div>} />
              <div className="grid grid-cols-4 gap-px border-b bg-line text-center text-xs">{([["Drafts", campaign.stats.drafts], ["Sent", campaign.stats.sent], ["Failed", campaign.stats.failed], ["Replied", campaign.stats.replied]] as const).map(([l, v]) => <div key={l} className="bg-surface py-2.5"><p className="text-lg font-semibold">{v}</p><p className="text-muted">{l}</p></div>)}</div>
              {!msgs ? <TableSkeleton rows={4} cols={4} /> : <MessageTable messages={msgs} onChange={refresh} />}
            </Card>
          )}
        </div>
      </div>
      <Modal open={creating} onClose={() => setCreating(false)} title="New campaign" size="lg" footer={<><Button onClick={() => setCreating(false)}>Cancel</Button><Button variant="primary" disabled={!form.name || !form.subject || !form.body} onClick={create}>Create campaign</Button></>}>
        <div className="space-y-3">
          <TextField label="Campaign name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Houston home decor importers – Q3" />
          <div className="grid gap-3 sm:grid-cols-3">
            <SelectField label="Product / catalogue" value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })} options={[["", "None"], ...(prods?.map((p) => [p.id, p.name] as const) ?? [])]} />
            <SelectField label="Start from template" value="" onChange={(e) => { const t = tpls?.find((x) => x.id === e.target.value); if (t) setForm({ ...form, subject: t.subject, body: t.body }); }} options={[["", "Choose…"], ...(tpls?.map((t) => [t.id, t.name] as const) ?? [])]} />
            <TextField label="Daily sending limit" type="number" min={1} max={100} value={form.dailyLimit} onChange={(e) => setForm({ ...form, dailyLimit: e.target.value })} />
          </div>
          <TextField label="Subject" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
          <TextArea label="Body" rows={9} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} hint="Variables are personalised per recipient when drafts are generated." />
        </div>
      </Modal>
      <Modal open={adding} onClose={() => setAdding(false)} title="Add qualified leads to campaign" size="lg" footer={<><Button onClick={() => setAdding(false)}>Cancel</Button><Button variant="primary" disabled={!picked.size} loading={busy === "gen"} onClick={generate}>Generate {picked.size} draft(s)</Button></>}>
        {!leads ? <TableSkeleton rows={4} cols={2} /> : leads.rows.filter((l) => l.email).length === 0 ? <Notice>No qualified leads with an email yet. Approve B2B leads in AI Classification first.</Notice> : (
          <ul className="divide-y rounded-lg border">{leads.rows.filter((l) => l.email).map((l) => {
            const already = inCampaign.has(l.id);
            return <li key={l.id}><label className={`flex items-center gap-3 px-3 py-2.5 ${already ? "opacity-50" : "cursor-pointer hover:bg-surface-2"}`}><input type="checkbox" disabled={already} checked={picked.has(l.id)} onChange={() => setPicked((s) => { const n = new Set(s); if (n.has(l.id)) n.delete(l.id); else n.add(l.id); return n; })} /><span className="flex-1"><span className="font-medium">{l.companyName}</span><span className="block text-xs text-muted">{l.contactName} · {l.email}</span></span><Badge tone={l.emailStatus === "valid" ? "ok" : l.emailStatus === "pending" ? "warn" : "neutral"}>{l.emailStatus}</Badge>{already && <Badge>In campaign</Badge>}</label></li>;
          })}</ul>
        )}
      </Modal>
    </div>
  );
}
