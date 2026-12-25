"use client";
import { useState } from "react";
import Link from "next/link";
import { Plus, Pause, Play, Trash2, FileEdit, Rocket, Send } from "lucide-react";
import { api, useApi, toast, fmtDateTime } from "@/lib/client";
import { Card, CardHeader, Button, TextField, SelectField, Modal, EmptyState, PageHeader, Notice, Badge, Skeleton } from "@/components/ui";

type Campaign = {
  id: string; name: string; status: string; dailyLimit: number | null;
  createdAt: string;
  stats: { draft: number; sent: number; failed: number; replied: number; total: number };
};
type Template = { id: string; name: string };
type Product = { id: string; name: string };

export default function CampaignsPage({ embedded = false }: { embedded?: boolean }) {
  const { data, loading, reload } = useApi<{ items: Campaign[] }>("/api/campaigns");
  const templates = useApi<{ items: Template[] }>("/api/templates");
  const products = useApi<{ items: Product[] }>("/api/products");
  const [createOpen, setCreateOpen] = useState(false);
  const [generateFor, setGenerateFor] = useState<Campaign | null>(null);
  const [busy, setBusy] = useState("");

  const act = async (c: Campaign, action: "pause" | "resume" | "complete") => {
    setBusy(c.id);
    try {
      // Lifecycle actions are PUT on /api/campaigns/[id] (POST is for actions like generate/send).
      await api(`/api/campaigns/${c.id}`, { method: "PUT", body: { action } });
      toast("ok", `Campaign ${action}d`);
      reload();
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const sendDrafts = async (c: Campaign) => {
    if (!confirm(`Send up to ${c.dailyLimit ?? 20} eligible draft(s) of "${c.name}" through the configured email provider? Ineligible recipients will be skipped and reported.`)) return;
    setBusy(`send:${c.id}`);
    try {
      const res = await api<{ sent: number; failed: { error: string }[]; skipped: { reasons: string[] }[]; quotaRemaining: number; note?: string }>(
        `/api/campaigns/${c.id}`,
        { body: { action: "send_drafts" } },
      );
      if (res.note) toast("ok", res.note);
      else {
        toast(
          res.failed.length ? "bad" : "ok",
          `Sent ${res.sent}${res.failed.length ? `, ${res.failed.length} failed (${res.failed[0]?.error})` : ""}` +
            `${res.skipped.length ? `, ${res.skipped.length} skipped (${res.skipped[0]?.reasons[0] || ""})` : ""}` +
            ` · ${res.quotaRemaining} quota left today`,
        );
      }
      reload();
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const remove = async (c: Campaign) => {
    if (!confirm(`Delete campaign "${c.name}" and its messages?`)) return;
    setBusy(c.id);
    try {
      await api(`/api/campaigns/${c.id}`, { method: "DELETE" });
      toast("ok", "Campaign deleted");
      reload();
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const campaigns = data?.items || [];

  return (
    <div>
      {!embedded ? (
        <PageHeader
          title="Campaigns"
          subtitle="Controlled batch outreach: generate drafts for selected buyers, pause/resume, daily limits and duplicate-send protection."
          action={<Button variant="primary" onClick={() => setCreateOpen(true)}><Plus className="size-4" /> New campaign</Button>}
        />
      ) : (
        <div className="mb-4 flex items-start justify-between gap-3">
          <p className="max-w-xl text-sm text-[var(--color-muted)]">
            Controlled batch outreach: generate drafts for selected buyers, pause or resume anytime, daily limits and duplicate-send protection built in.
          </p>
          <Button variant="primary" onClick={() => setCreateOpen(true)}><Plus className="size-4" /> New campaign</Button>
        </div>
      )}

      {loading && <div className="grid gap-4 md:grid-cols-2">{Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-44" />)}</div>}

      {!loading && !campaigns.length && (
        <Card>
          <EmptyState
            title="No campaigns yet"
            text="Create a campaign, then generate draft messages for your qualified leads."
            action={<Button variant="primary" onClick={() => setCreateOpen(true)}>New campaign</Button>}
          />
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {campaigns.map((c) => (
          <Card key={c.id}>
            <CardHeader
              title={c.name}
              subtitle={`Created ${fmtDateTime(c.createdAt)} · daily limit ${c.dailyLimit ?? "—"}`}
              action={<Badge value={c.status} />}
            />
            <div className="grid grid-cols-4 gap-2 p-4 text-center">
              <Stat label="Drafts" value={c.stats.draft} />
              <Stat label="Sent" value={c.stats.sent} />
              <Stat label="Replies" value={c.stats.replied} tone="good" />
              <Stat label="Failed" value={c.stats.failed} tone={c.stats.failed ? "bad" : undefined} />
            </div>
            <div className="flex flex-wrap gap-2 border-t border-[var(--color-border)] p-3">
              <Button size="sm" variant="primary" onClick={() => setGenerateFor(c)}>
                <FileEdit className="size-3.5" /> Generate drafts
              </Button>
              {c.status === "running" && (
                <>
                  <Button size="sm" onClick={() => act(c, "pause")} loading={busy === c.id}><Pause className="size-3.5" /> Pause</Button>
                  <Button
                    size="sm" variant="primary"
                    onClick={() => sendDrafts(c)}
                    loading={busy === `send:${c.id}`}
                    disabled={!c.stats.draft}
                    title={c.stats.draft ? "Send eligible drafts now (daily quota enforced)" : "No drafts to send — generate drafts first"}
                  >
                    <Send className="size-3.5" /> Send drafts{c.stats.draft ? ` (${c.stats.draft})` : ""}
                  </Button>
                </>
              )}
              {(c.status === "paused" || c.status === "draft") && (
                <Button size="sm" onClick={() => act(c, "resume")} loading={busy === c.id}><Play className="size-3.5" /> Resume</Button>
              )}
              {c.status !== "completed" && (
                <Button size="sm" onClick={() => act(c, "complete")} loading={busy === c.id}><Rocket className="size-3.5" /> Complete</Button>
              )}
              <Button size="sm" variant="danger" onClick={() => remove(c)} loading={busy === c.id}><Trash2 className="size-3.5" /></Button>
              {!embedded && (
                <Link href={`/outreach`} className="ml-auto self-center text-xs text-[var(--color-accent)] hover:underline">
                  Open in Outreach →
                </Link>
              )}
            </div>
          </Card>
        ))}
      </div>

      <div className="mt-4">
        <Notice tone="info">
          Duplicate-send prevention: one message per lead per campaign (unique index) plus a 30-day cross-campaign
          cooldown and suppression-list checks. Resume the campaign, then “Send drafts” delivers eligible drafts through the configured provider (daily quota enforced server-side); failures are recorded with their error and can be retried.
        </Notice>
      </div>

      <CreateCampaignModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onDone={() => { setCreateOpen(false); reload(); }}
        templates={templates.data?.items || []}
        products={products.data?.items || []}
      />
      <GenerateModal campaign={generateFor} onClose={() => setGenerateFor(null)} onDone={() => { setGenerateFor(null); reload(); }} />
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-lg bg-[var(--color-surface-2)] py-2">
      <p className={`text-lg font-semibold ${tone === "good" ? "text-[var(--color-accent)]" : tone === "bad" ? "text-[var(--color-danger)]" : ""}`}>{value}</p>
      <p className="text-[10px] text-[var(--color-muted)]">{label}</p>
    </div>
  );
}

function CreateCampaignModal({ open, onClose, onDone, templates, products }: {
  open: boolean; onClose: () => void; onDone: () => void;
  templates: Template[]; products: Product[];
}) {
  const [f, setF] = useState({ name: "", templateId: "", productId: "", dailyLimit: 20 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const submit = async () => {
    setBusy(true); setErr("");
    try {
      await api("/api/campaigns", {
        body: {
          name: f.name,
          templateId: f.templateId || null,
          productId: f.productId || null,
          dailyLimit: Number(f.dailyLimit) || 20,
        },
      });
      toast("ok", "Campaign created");
      setF({ name: "", templateId: "", productId: "", dailyLimit: 20 });
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="New campaign">
      <div className="space-y-3">
        <TextField label="Campaign name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Q1 Houston Home Decor outreach" />
        <SelectField label="Template" value={f.templateId} onChange={(e) => setF({ ...f, templateId: e.target.value })}>
          <option value="">— default template —</option>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </SelectField>
        <SelectField label="Product / catalogue" value={f.productId} onChange={(e) => setF({ ...f, productId: e.target.value })}>
          <option value="">None</option>
          {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </SelectField>
        <TextField label="Daily send limit" type="number" min={1} max={500} value={f.dailyLimit} onChange={(e) => setF({ ...f, dailyLimit: Number(e.target.value) })} />
        {err && <Notice tone="bad">{err}</Notice>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit} loading={busy}>Create campaign</Button>
        </div>
      </div>
    </Modal>
  );
}

type Lead = { id: string; companyName: string | null; email: string | null; status: string };

function GenerateModal({ campaign, onClose, onDone }: { campaign: Campaign | null; onClose: () => void; onDone: () => void }) {
  const leads = useApi<{ items: Lead[] }>(campaign ? "/api/leads?pageSize=100" : null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ created: number; skipped: { leadId: string; reason: string }[] } | null>(null);

  const generate = async () => {
    if (!campaign || !selected.size) return;
    setBusy(true);
    try {
      const res = await api<{ created: number; skipped: { leadId: string; reason: string }[] }>(`/api/campaigns/${campaign.id}`, {
        body: { action: "generate_drafts", leadIds: [...selected] },
      });
      setResult(res);
      toast("ok", `Created ${res.created} draft(s)`);
      onDone();
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const eligible = (leads.data?.items || []).filter((l) => l.email);

  return (
    <Modal open={!!campaign} onClose={onClose} title={`Generate drafts — ${campaign?.name || ""}`} width="max-w-2xl">
      <div className="space-y-3">
        <div className="flex items-center justify-between text-xs">
          <span className="text-[var(--color-muted)]">{eligible.length} lead(s) with email · drafts are only generated for qualified/approved leads; everyone else is reported as skipped</span>
          <button
            className="text-[var(--color-accent)] hover:underline"
            onClick={() => setSelected(selected.size === eligible.length ? new Set() : new Set(eligible.map((l) => l.id)))}
          >
            {selected.size === eligible.length ? "Clear all" : "Select all"}
          </button>
        </div>
        <div className="max-h-72 overflow-y-auto rounded-lg border border-[var(--color-border)]">
          {eligible.map((l) => (
            <label key={l.id} className="flex cursor-pointer items-center gap-2 border-b border-[var(--color-border)]/60 px-3 py-2 text-sm last:border-0 hover:bg-[var(--color-surface-2)]">
              <input
                type="checkbox"
                checked={selected.has(l.id)}
                onChange={() => {
                  const n = new Set(selected);
                  n.has(l.id) ? n.delete(l.id) : n.add(l.id);
                  setSelected(n);
                }}
                className="accent-[var(--color-accent)]"
              />
              <span className="flex-1 truncate">{l.companyName || "—"}</span>
              <span className="truncate text-xs text-[var(--color-muted)]">{l.email}</span>
              <Badge value={l.status} />
            </label>
          ))}
          {!eligible.length && <p className="px-3 py-4 text-center text-xs text-[var(--color-muted)]">No leads with email addresses.</p>}
        </div>

        {result && (
          <Notice tone="ok">
            {result.created} draft(s) created{result.skipped.length ? `, ${result.skipped.length} skipped (${result.skipped[0]?.reason}${result.skipped.length > 1 ? "…" : ""})` : ""}.
          </Notice>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Close</Button>
          <Button variant="primary" onClick={generate} loading={busy} disabled={!selected.size}>
            Generate {selected.size || ""} draft(s)
          </Button>
        </div>
      </div>
    </Modal>
  );
}
