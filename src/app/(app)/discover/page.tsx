"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ExternalLink, FlaskConical, PlugZap, Save, Search } from "lucide-react";
import { api, ApiClientError, fmtDateTime, useApi } from "@/lib/client";
import { Badge, Button, Card, CardHeader, EmptyState, Notice, PageHeader, SelectField, Tabs, TextField, Th, Td, useUi } from "@/components/ui";
import { DuplicateModal, EMPTY_LEAD, LeadForm, type DupMatchView } from "@/components/lead-form";
import { SOURCES, sourceLabel } from "@/lib/leads-core";
import { buildResearchLinks } from "@/lib/research-links";

type Prospect = { companyName: string; website?: string; sourceUrl?: string; notes?: string; city?: string; state?: string; country?: string; productInterest?: string; contactName?: string; jobTitle?: string; email?: string; buyerCategory?: string; sourcePlatform: string; resultOrigin: "api" | "demo" };
type Result = { mode: string; label?: string; requiresConfiguration?: boolean; provider?: string; missing?: string[]; message?: string; results: Prospect[] };
type Provider = { key: string; name: string; category: string; configured: boolean; implemented: boolean; mode: string; envVars: string[]; lastError: string | null; lastSuccessAt: string | null };
type Search = { id: string; params: { product: string; city?: string; state?: string }; mode: string; sourcePlatform: string; status: string; resultCount: number; error: string | null; createdAt: string };

const BUYER_TYPES = [["", "Any"], ["Importer", "Importer"], ["Wholesaler", "Wholesaler"], ["Distributor", "Distributor"], ["Retailer", "Retailer"], ["Sourcing company", "Sourcing company"]] as const;

export default function Discover() {
  const { toast } = useUi();
  const [tab, setTab] = useState<"auto" | "manual" | "history">("auto");
  const [p, setP] = useState({ product: "Home Decor", keywords: "", country: "United States", state: "Texas", city: "Houston", buyerType: "", companyType: "", source: "google_search" });
  const [mode, setMode] = useState<"demo" | "live">("demo");
  const [res, setRes] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(false);
  const { data: providers } = useApi<Provider[]>("/api/integrations");
  const { data: history, reload: reloadHistory } = useApi<Search[]>("/api/discovery");
  const [dup, setDup] = useState<{ matches: DupMatchView[]; values: Record<string, string> } | null>(null);
  const [saved, setSaved] = useState(0);
  const set = (k: keyof typeof p) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setP((s) => ({ ...s, [k]: e.target.value }));
  const links = useMemo(() => buildResearchLinks(p), [p]);
  const adapters = providers?.filter((x) => x.category === "Discovery") ?? [];

  const search = async () => {
    setBusy(true); setRes(null); setPicked(new Set());
    try { const r = await api<Result>("/api/discovery", { body: { ...p, mode } }); setRes(r); setPicked(new Set(r.results.map((_, i) => i))); reloadHistory(); } catch (e) { toast("error", (e as Error).message); reloadHistory(); } finally { setBusy(false); }
  };
  const saveResults = async () => {
    if (!res) return;
    setSaving(true);
    let added = 0, dups = 0;
    for (const i of picked) {
      const r = res.results[i];
      const { resultOrigin, ...lead } = r;
      void resultOrigin;
      try {
        const out = await api<{ action: string }>("/api/leads", { body: { lead, origin: res.mode === "demo" ? "demo" : "api", duplicateDecision: "skip" } });
        if (out.action === "created") added++; else dups++;
      } catch (e) { toast("error", `${r.companyName}: ${(e as Error).message}`); }
    }
    setSaving(false);
    toast("success", `${added} saved to Lead Database${dups ? `, ${dups} skipped as possible duplicates` : ""}`);
  };
  const saveManual = async (v: Record<string, string>, decision?: string, mergeIntoId?: string) => {
    try {
      const r = await api<{ action: string }>("/api/leads", { body: { lead: v, origin: "manual_research", duplicateDecision: decision, mergeIntoId } });
      toast("success", r.action === "created" ? "Prospect saved to the lead database" : "Merged into existing lead"); setDup(null); setSaved((s) => s + 1);
    } catch (e) {
      if (e instanceof ApiClientError && e.code === "duplicate_found") { setDup({ matches: e.details as DupMatchView[], values: v }); return; }
      throw e;
    }
  };
  const grouped = links.reduce<Record<string, typeof links>>((a, l) => ((a[l.group] ??= []).push(l), a), {});

  return (
    <div>
      <PageHeader title="Discover Buyers" subtitle="Search approved data sources automatically, or run guided manual research and record what you find. No unauthorised scraping – we never fake results." />
      <Card className="mb-4"><div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <TextField label="Product category *" value={p.product} onChange={set("product")} placeholder="Home Decor" />
        <TextField label="Product keywords" value={p.keywords} onChange={set("keywords")} placeholder="brass, handcrafted" />
        <TextField label="Target country" value={p.country} onChange={set("country")} />
        <TextField label="State / region" value={p.state} onChange={set("state")} />
        <TextField label="City" value={p.city} onChange={set("city")} />
        <SelectField label="Buyer type" value={p.buyerType} onChange={set("buyerType")} options={BUYER_TYPES} />
        <TextField label="Company type" value={p.companyType} onChange={set("companyType")} placeholder="LLC, retail chain…" />
        <SelectField label="Source platform" value={p.source} onChange={set("source")} options={SOURCES.filter((s) => !["manual", "demo"].includes(s[0]))} />
      </div></Card>
      <Tabs value={tab} onChange={setTab} tabs={[["auto", "Automated discovery"], ["manual", "Manual research workspace"], ["history", "Search history"]]} />

      {tab === "auto" && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <Card>
              <CardHeader title="Run search" subtitle="Choose what to search" />
              <div className="space-y-3 p-4">
                <div className="grid gap-2 sm:grid-cols-2">
                  {([["demo", "Demonstration dataset", "Searches ~18 synthetic prospects. Clearly labelled DEMO, never live data.", FlaskConical], ["live", "Live provider API", "Calls the selected source's approved API. Requires credentials.", PlugZap]] as const).map(([k, t, d, I]) => (
                    <button key={k} onClick={() => setMode(k)} aria-pressed={mode === k} className={`rounded-lg border p-3 text-left transition ${mode === k ? "border-accent bg-accent-soft" : "hover:bg-surface-2"}`}><p className="flex items-center gap-2 text-sm font-medium"><I className="size-4" />{t}</p><p className="mt-1 text-xs text-muted">{d}</p></button>
                  ))}
                </div>
                <Button variant="primary" loading={busy} disabled={!p.product.trim()} onClick={search}><Search className="size-4" />Search {mode === "demo" ? "demo dataset" : sourceLabel(p.source)}</Button>
              </div>
            </Card>
            {res?.requiresConfiguration && (
              <Notice tone="warn" title={`${res.provider}: integration requires configuration`}>{res.message}
                <div className="mt-2 flex gap-2"><Button size="sm" onClick={() => setTab("manual")}>Use manual research</Button><Link href="/leads?import=1"><Button size="sm">Import CSV</Button></Link><Link href="/integrations"><Button size="sm">View integrations</Button></Link></div></Notice>
            )}
            {res && !res.requiresConfiguration && (
              <Card>
                <CardHeader title={`${res.results.length} result(s)`} subtitle={res.label} action={res.results.length > 0 && <Button size="sm" variant="primary" loading={saving} disabled={!picked.size} onClick={saveResults}><Save className="size-3.5" />Save {picked.size} to leads</Button>} />
                {res.results.length === 0 ? <EmptyState title="No results" text="Try broader keywords or a different location." /> : (
                  <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b"><Th className="w-8"><input type="checkbox" aria-label="Select all" checked={picked.size === res.results.length} onChange={() => setPicked(picked.size === res.results.length ? new Set() : new Set(res.results.map((_, i) => i)))} /></Th><Th>Company</Th><Th>Contact</Th><Th>Location</Th><Th>Origin</Th></tr></thead>
                    <tbody>{res.results.map((r, i) => (
                      <tr key={i} className="border-b last:border-0"><Td><input type="checkbox" aria-label={`Select ${r.companyName}`} checked={picked.has(i)} onChange={() => setPicked((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; })} /></Td>
                        <Td><p className="font-medium">{r.companyName}</p><p className="max-w-md truncate text-xs text-muted">{r.notes ?? r.website}</p></Td><Td>{r.contactName ?? "—"}<div className="text-xs text-muted">{r.jobTitle}</div></Td><Td className="text-muted">{[r.city, r.state].filter(Boolean).join(", ")}</Td>
                        <Td><Badge tone={r.resultOrigin === "demo" ? "warn" : "ok"}>{r.resultOrigin === "demo" ? "DEMO" : "Live API"}</Badge></Td></tr>))}</tbody></table></div>
                )}
              </Card>
            )}
          </div>
          <Card className="h-fit">
            <CardHeader title="Provider status" subtitle="Connector adapters" />
            <ul className="divide-y">{adapters.map((a) => (
              <li key={a.key} className="px-4 py-2.5"><div className="flex items-center justify-between"><span className="text-sm font-medium">{a.name}</span><Badge tone={a.configured ? "ok" : a.implemented ? "warn" : "neutral"}>{a.configured ? "Connected" : a.implemented ? "Needs config" : "Manual / CSV only"}</Badge></div>
                {a.envVars.length > 0 && !a.configured && <p className="mt-0.5 text-[11px] text-muted">Set {a.envVars.join(", ")}</p>}</li>))}</ul>
          </Card>
        </div>
      )}

      {tab === "manual" && (
        <div className="grid gap-4 lg:grid-cols-5">
          <div className="space-y-4 lg:col-span-2">
            <Notice title="How this works">These links open each platform&apos;s own search in a new tab using your parameters. The app does not read or extract results from those pages – review them yourself and record prospects in the form.</Notice>
            {Object.entries(grouped).map(([g, items]) => (
              <Card key={g}><CardHeader title={g} /><ul className="divide-y">{items.map((l) => (
                <li key={l.label}><a href={l.url} target="_blank" rel="noopener noreferrer" className="flex items-start justify-between gap-2 px-4 py-2.5 hover:bg-surface-2"><span><span className="text-sm font-medium">{l.label}</span><span className="block text-xs text-muted">{l.note}</span></span><ExternalLink className="mt-1 size-3.5 shrink-0 text-muted" /></a></li>))}</ul></Card>
            ))}
          </div>
          <Card className="h-fit lg:col-span-3">
            <CardHeader title="Record a prospect" subtitle={`Saved directly to your lead database as “Manual research”${saved ? ` · ${saved} saved this session` : ""}`} />
            <div className="p-4"><LeadForm key={saved} initial={{ ...EMPTY_LEAD, country: p.country, state: p.state, city: p.city, productInterest: p.product, sourcePlatform: p.source }} submitLabel="Save prospect" onSubmit={(v) => saveManual(v)} /></div>
          </Card>
        </div>
      )}

      {tab === "history" && (
        <Card>{!history?.length ? <EmptyState title="No searches yet" text="Automated searches (including those that require configuration) are logged here." /> : (
          <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b"><Th>When</Th><Th>Query</Th><Th>Source</Th><Th>Mode</Th><Th>Status</Th><Th>Results</Th></tr></thead>
            <tbody>{history.map((h) => <tr key={h.id} className="border-b last:border-0"><Td className="text-muted">{fmtDateTime(h.createdAt)}</Td><Td>{h.params.product}{h.params.city ? ` · ${h.params.city}` : ""}{h.params.state ? `, ${h.params.state}` : ""}</Td><Td>{sourceLabel(h.sourcePlatform)}</Td><Td><Badge tone={h.mode === "demo" ? "warn" : "info"}>{h.mode}</Badge></Td>
              <Td><Badge tone={h.status === "success" ? "ok" : h.status === "error" ? "bad" : "warn"} title={h.error ?? undefined}>{h.status.replace("_", " ")}</Badge></Td><Td className="tabular">{h.resultCount}</Td></tr>)}</tbody></table></div>
        )}</Card>
      )}
      <DuplicateModal matches={dup?.matches ?? null} onClose={() => setDup(null)} onDecide={async (d, id) => { if (d === "skip") { setDup(null); return; } try { await saveManual(dup!.values, d, id); } catch (e) { toast("error", (e as Error).message); } }} />
    </div>
  );
}
