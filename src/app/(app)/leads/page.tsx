"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, BrainCircuit, Download, FileUp, GitMerge, MailCheck, Plus, Trash2, Users } from "lucide-react";
import { api, ApiClientError, download, useApi } from "@/lib/client";
import { Badge, Button, Card, EmptyState, ErrorState, Modal, Notice, PageHeader, Pagination, SelectField, Tabs, TableSkeleton, Td, Th, useUi } from "@/components/ui";
import { BuyerBadge, EmailBadge, SourceBadge, StatusBadge } from "@/components/badges";
import { DuplicateModal, EMPTY_LEAD, LeadForm, type DupMatchView } from "@/components/lead-form";
import { ImportWizard } from "@/components/import-wizard";
import { LEAD_STATUSES, REASON_LABEL, SOURCES, BUYER_TYPES, type DupReason } from "@/lib/leads-core";
import type { LeadRow } from "@/lib/lead-service";

type Page = { rows: LeadRow[]; total: number; page: number; pageSize: number };
type Product = { id: string; name: string };
type Group = { leads: LeadRow[]; reasons: DupReason[] };

function LeadsInner() {
  const sp = useSearchParams();
  const router = useRouter();
  const { toast, confirm } = useUi();
  const [tab, setTab] = useState<"all" | "dups">("all");
  const [f, setF] = useState({ q: sp.get("q") ?? "", status: sp.get("status") ?? "", emailStatus: "", buyerType: "", source: "", origin: "", sort: "created", dir: "desc" });
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(sp.get("import") === "1");
  const [dup, setDup] = useState<{ matches: DupMatchView[]; values: Record<string, string> } | null>(null);
  const [busy, setBusy] = useState("");
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignIds, setAssignIds] = useState<Set<string>>(new Set());
  const [debouncedQ, setDebouncedQ] = useState(f.q);
  useEffect(() => { const t = setTimeout(() => { setDebouncedQ(f.q); setPage(1); }, 300); return () => clearTimeout(t); }, [f.q]);
  const qs = useMemo(() => { const p = new URLSearchParams(); Object.entries({ ...f, q: debouncedQ }).forEach(([k, v]) => v && p.set(k, v)); return p.toString(); }, [f, debouncedQ]);
  const { data, error, loading, reload } = useApi<Page>(`/api/leads?${qs}&page=${page}&pageSize=25`);
  const { data: prods } = useApi<Product[]>("/api/products");
  const { data: groups, reload: reloadGroups, loading: gl } = useApi<{ groups: Group[] }>(tab === "dups" ? "/api/leads/duplicates" : null);
  const setFilter = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => { setF((s) => ({ ...s, [k]: e.target.value })); setPage(1); };
  const ids = [...sel];
  const allOnPage = !!data?.rows.length && data.rows.every((r) => sel.has(r.id));

  const saveNew = async (values: Record<string, string>, decision?: string, mergeIntoId?: string) => {
    try {
      const r = await api<{ action: string }>("/api/leads", { body: { lead: values, origin: "manual", duplicateDecision: decision, mergeIntoId } });
      toast("success", r.action === "created" ? "Lead saved" : r.action === "merged" ? "Merged into existing lead" : "Skipped");
      setAdding(false); setDup(null); reload();
    } catch (e) {
      if (e instanceof ApiClientError && e.code === "duplicate_found") { setDup({ matches: e.details as DupMatchView[], values }); return; }
      throw e;
    }
  };
  const bulk = async (action: string, extra: Record<string, unknown> = {}, label = action) => {
    if (!ids.length) return;
    setBusy(action);
    try {
      let out: { checked?: number; skippedNoEmail?: number; engine?: string; succeeded?: number; failed?: number; updated?: number; deleted?: number } = {};
      if (action === "classify") {
        const agg = { succeeded: 0, failed: 0, engine: "" };
        for (let i = 0; i < ids.length; i += 25) {
          const r = await api<typeof agg>("/api/leads/bulk", { body: { action, ids: ids.slice(i, i + 25), ...extra } });
          agg.succeeded += r.succeeded; agg.failed += r.failed; agg.engine = r.engine;
        }
        out = agg;
        toast(agg.failed ? "error" : "success", `Classified ${agg.succeeded} lead(s) with ${agg.engine === "gemini" ? "Gemini AI" : "rules-based fallback (not AI)"}${agg.failed ? `; ${agg.failed} failed` : ""}`);
      } else {
        out = await api("/api/leads/bulk", { body: { action, ids, ...extra } });
        if (action === "verify") toast("success", `Verified ${out.checked} email(s)${out.skippedNoEmail ? `; ${out.skippedNoEmail} lead(s) had no email` : ""}`);
        else toast("success", `${label} complete`);
      }
      if (action === "delete" || action === "status") setSel(new Set());
      reload();
    } catch (e) { toast("error", (e as Error).message); } finally { setBusy(""); }
  };
  const mergeGroup = async (g: Group) => {
    const [keep, ...rest] = g.leads;
    if (!(await confirm({ title: "Merge duplicate records?", message: `Keep "${keep.companyName}" and merge ${rest.length} duplicate(s) into it. Empty fields are filled, history and messages are moved.`, confirmLabel: "Merge" }))) return;
    try { await api("/api/leads/duplicates", { body: { keepId: keep.id, mergeIds: rest.map((r) => r.id) } }); toast("success", "Records merged"); reloadGroups(); reload(); } catch (e) { toast("error", (e as Error).message); }
  };
  const sortBtn = (k: string, label: string) => (
    <button className="inline-flex items-center gap-1 hover:text-fg" onClick={() => setF((s) => ({ ...s, sort: k, dir: s.sort === k && s.dir === "desc" ? "asc" : "desc" }))}>
      {label}{f.sort === k && (f.dir === "desc" ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />)}
    </button>
  );
  const exportCsv = () => { const p = new URLSearchParams(qs); window.location.href = `/api/leads/export?${p.toString()}`; };

  return (
    <div>
      <PageHeader title="Lead Database" subtitle="Your buyer CRM: search, filter, validate, classify, qualify and export prospects."
        actions={<><Button onClick={exportCsv}><Download className="size-4" />Export CSV</Button><Button onClick={() => setImporting(true)}><FileUp className="size-4" />Import</Button><Button variant="primary" onClick={() => setAdding(true)}><Plus className="size-4" />Add lead</Button></>} />
      <Tabs value={tab} onChange={setTab} tabs={[["all", "All leads"], ["dups", "Duplicate review"]]} />
      {tab === "all" ? (
        <Card>
          <div className="grid gap-2 border-b p-3 sm:grid-cols-2 lg:grid-cols-6">
            <input aria-label="Search leads" className="input lg:col-span-2" placeholder="Search company, contact, email, city…" value={f.q} onChange={setFilter("q")} />
            <select aria-label="Status" className="input" value={f.status} onChange={setFilter("status")}><option value="">All statuses</option>{LEAD_STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <select aria-label="Email status" className="input" value={f.emailStatus} onChange={setFilter("emailStatus")}><option value="">All email statuses</option>{["valid", "invalid", "risky", "disposable", "unknown", "pending"].map((s) => <option key={s} value={s}>{s}</option>)}</select>
            <select aria-label="Buyer type" className="input" value={f.buyerType} onChange={setFilter("buyerType")}><option value="">All buyer types</option>{BUYER_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}<option value="unclassified">Unclassified</option></select>
            <select aria-label="Data origin" className="input" value={f.origin} onChange={setFilter("origin")}><option value="">Real + demo data</option><option value="real">Real data only</option><option value="demo">Demo data only</option></select>
            <select aria-label="Source" className="input" value={f.source} onChange={setFilter("source")}><option value="">All sources</option>{SOURCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </div>
          {sel.size > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-b bg-accent-soft px-3 py-2 text-sm">
              <b>{sel.size} selected</b>
              <Button size="sm" loading={busy === "verify"} onClick={() => bulk("verify", {}, "Verification")}><MailCheck className="size-3.5" />Validate emails</Button>
              <Button size="sm" loading={busy === "classify"} onClick={() => bulk("classify")}><BrainCircuit className="size-3.5" />Classify</Button>
              <select aria-label="Bulk status" className="input !w-auto !py-1" value="" onChange={(e) => e.target.value && bulk("status", { status: e.target.value }, "Status update")}><option value="">Set status…</option>{LEAD_STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <Button size="sm" onClick={() => { setAssignIds(new Set()); setAssignOpen(true); }}>Associate products</Button>
              <Button size="sm" variant="danger" onClick={async () => { if (await confirm({ title: `Delete ${sel.size} lead(s)?`, message: "This permanently removes the leads and their verification, classification and outreach history.", confirmLabel: "Delete", danger: true })) bulk("delete", {}, "Delete"); }}><Trash2 className="size-3.5" />Delete</Button>
              <button className="ml-auto text-xs underline" onClick={() => setSel(new Set())}>Clear</button>
            </div>
          )}
          {error ? <ErrorState message={error} onRetry={reload} /> : loading && !data ? <TableSkeleton rows={8} cols={6} /> : !data?.rows.length ? (
            <EmptyState icon={<Users className="size-5" />} title={qs.replace(/sort=\w+&dir=\w+&?/, "") ? "No leads match these filters" : "No leads yet"} text="Add a lead manually, import a CSV, or record prospects from the Discover workspace." action={<div className="flex gap-2"><Button variant="primary" onClick={() => setAdding(true)}>Add lead</Button><Link href="/discover"><Button>Go to Discover</Button></Link></div>} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b bg-surface-2/50">
                  <Th className="w-8"><input type="checkbox" aria-label="Select all on page" checked={allOnPage} onChange={() => setSel((s) => { const n = new Set(s); data.rows.forEach((r) => (allOnPage ? n.delete(r.id) : n.add(r.id))); return n; })} /></Th>
                  <Th>{sortBtn("company", "Company")}</Th><Th>Contact</Th><Th>{sortBtn("city", "Location")}</Th><Th>Email</Th><Th>Buyer type</Th><Th>{sortBtn("confidence", "Conf.")}</Th><Th>{sortBtn("status", "Status")}</Th><Th>Source</Th>
                </tr></thead>
                <tbody>{data.rows.map((l) => (
                  <tr key={l.id} className={`border-b last:border-0 hover:bg-surface-2/60 ${sel.has(l.id) ? "bg-accent-soft/50" : ""}`}>
                    <Td><input type="checkbox" aria-label={`Select ${l.companyName}`} checked={sel.has(l.id)} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(l.id)) n.delete(l.id); else n.add(l.id); return n; })} /></Td>
                    <Td><Link href={`/leads/${l.id}`} className="font-medium hover:text-accent">{l.companyName}</Link>{l.needsReview && <Badge tone="violet">Review</Badge>}<div className="text-xs text-muted">{l.website}</div></Td>
                    <Td>{l.contactName ?? "—"}<div className="text-xs text-muted">{l.jobTitle}</div></Td>
                    <Td className="text-muted">{[l.city, l.state].filter(Boolean).join(", ") || "—"}</Td>
                    <Td><div className="text-xs">{l.email ?? "—"}</div>{l.email && <EmailBadge status={l.emailStatus} />}</Td>
                    <Td><BuyerBadge type={l.buyerType} /></Td><Td className="tabular text-muted">{l.classificationConfidence != null ? `${Math.round(l.classificationConfidence * 100)}%` : "—"}</Td>
                    <Td><StatusBadge status={l.status} /></Td><Td><SourceBadge origin={l.dataOrigin} source={l.sourcePlatform} /></Td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
        </Card>
      ) : (
        <Card>
          {gl || !groups ? <TableSkeleton rows={3} cols={3} /> : groups.groups.length === 0 ? <EmptyState icon={<GitMerge className="size-5" />} title="No duplicates detected" text="Duplicates are detected by normalized email, website domain, and company name + location." /> : (
            <ul className="divide-y">{groups.groups.map((g, i) => (
              <li key={i} className="p-4"><div className="mb-2 flex flex-wrap items-center justify-between gap-2"><div className="flex flex-wrap gap-1">{g.reasons.map((r) => <Badge key={r} tone="warn">{REASON_LABEL[r]}</Badge>)}</div><Button size="sm" variant="primary" onClick={() => mergeGroup(g)}><GitMerge className="size-3.5" />Merge into first record</Button></div>
                <div className="grid gap-2 md:grid-cols-2">{g.leads.map((l, j) => (<Link key={l.id} href={`/leads/${l.id}`} className="rounded-lg border p-3 hover:bg-surface-2"><p className="text-sm font-medium">{l.companyName} {j === 0 && <Badge tone="accent">Kept</Badge>} {l.isDemo && <Badge tone="warn">DEMO</Badge>}</p><p className="text-xs text-muted">{[l.contactName, l.email, l.website, [l.city, l.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</p></Link>))}</div></li>
            ))}</ul>
          )}
        </Card>
      )}

      <Modal open={adding} onClose={() => setAdding(false)} title="Add lead" size="lg"><LeadForm initial={EMPTY_LEAD} submitLabel="Save lead" onSubmit={(v) => saveNew(v)} onCancel={() => setAdding(false)} /></Modal>
      <DuplicateModal matches={dup?.matches ?? null} onClose={() => setDup(null)} onDecide={async (d, id) => { if (d === "skip") { setDup(null); return; } try { await saveNew(dup!.values, d, id); } catch (e) { toast("error", (e as Error).message); } }} />
      <ImportWizard open={importing} onClose={() => { setImporting(false); router.replace("/leads"); }} onDone={reload} />
      <Modal open={assignOpen} onClose={() => setAssignOpen(false)} title="Associate products with selected leads" size="sm"
        footer={<><Button onClick={() => setAssignOpen(false)}>Cancel</Button><Button variant="primary" disabled={!assignIds.size} onClick={async () => { await bulk("assign_products", { productIds: [...assignIds] }, "Association"); setAssignOpen(false); }}>Associate</Button></>}>
        {!prods?.length ? <Notice>No products yet. Add products in Products &amp; Catalogues first.</Notice> : <ul className="space-y-1">{prods.map((p) => <li key={p.id}><label className="flex cursor-pointer items-center gap-2 rounded-md p-2 hover:bg-surface-2"><input type="checkbox" checked={assignIds.has(p.id)} onChange={() => setAssignIds((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })} />{p.name}</label></li>)}</ul>}
      </Modal>
    </div>
  );
}

export default function LeadsPage() {
  return <Suspense fallback={<TableSkeleton />}><LeadsInner /></Suspense>;
}
