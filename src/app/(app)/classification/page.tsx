"use client";
import { useState } from "react";
import { BrainCircuit } from "lucide-react";
import Link from "next/link";
import { api, fmtDateTime, useApi } from "@/lib/client";
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, Modal, Notice, PageHeader, Pagination, Tabs, TableSkeleton, Td, Th, useUi } from "@/components/ui";
import { BuyerBadge, ClassSourceBadge, StatusBadge } from "@/components/badges";
import { ClassificationPanel } from "@/components/classification-panel";
import type { getLeadDetail, LeadRow } from "@/lib/lead-service";

type Hist = { id: string; leadId: string; companyName: string; buyerType: string; confidence: number; source: string; model: string | null; needsReview: boolean; reasoning: string | null; createdAt: string; isDemo: boolean };
const VIEWS = [["unclassified", "Unclassified"], ["review", "Needs review"], ["all", "All leads"]] as const;

export default function Classification() {
  const { toast } = useUi();
  const [tab, setTab] = useState<"queue" | "history">("queue");
  const [view, setView] = useState<"unclassified" | "review" | "all">("unclassified");
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const q = view === "unclassified" ? "buyerType=unclassified" : view === "review" ? "status=needs_review" : "";
  const { data, error, loading, reload } = useApi<{ rows: LeadRow[]; total: number; page: number; pageSize: number }>(`/api/leads?${q}&page=${page}&pageSize=20&sort=created&dir=desc`);
  const { data: hist, reload: reloadHist } = useApi<Hist[]>(tab === "history" ? "/api/classification" : null);
  const { data: detail, reload: reloadDetail } = useApi<Awaited<ReturnType<typeof getLeadDetail>>>(open ? `/api/leads/${open}` : null);
  const { data: acct } = useApi<{ capabilities: { gemini: boolean } }>("/api/account");
  const gem = acct?.capabilities.gemini;
  const classify = async (ids: string[], engine: "auto" | "rules") => {
    setBusy(engine);
    try {
      const agg = { ok: 0, failed: 0, engine: "", err: "" };
      for (let i = 0; i < ids.length; i += 25) {
        const r = await api<{ succeeded: number; failed: number; engine: string; results: { error?: string }[] }>("/api/leads/bulk", { body: { action: "classify", ids: ids.slice(i, i + 25), engine } });
        agg.ok += r.succeeded; agg.failed += r.failed; agg.engine = r.engine; agg.err ||= r.results.find((x) => x.error)?.error ?? "";
      }
      toast(agg.failed ? "error" : "success", `Classified ${agg.ok} lead(s) via ${agg.engine === "gemini" ? "Gemini AI" : "rules-based fallback (not AI)"}${agg.failed ? `. ${agg.failed} failed: ${agg.err}` : ""}`);
      setSel(new Set()); reload(); reloadHist();
    } catch (e) { toast("error", (e as Error).message); } finally { setBusy(""); }
  };
  const classifyAll = async () => { const r = await api<{ rows: LeadRow[] }>("/api/leads?buyerType=unclassified&pageSize=200"); if (!r.rows.length) { toast("info", "No unclassified leads"); return; } await classify(r.rows.map((x) => x.id), "auto"); };
  return (
    <div>
      <PageHeader title="AI Classification" subtitle="Classify prospects as B2B buyer, individual consumer, potential business or uncertain – then approve or override each decision."
        actions={<Button variant="primary" loading={busy === "auto"} onClick={classifyAll}><BrainCircuit className="size-4" />Classify all unclassified</Button>} />
      <div className="mb-4"><Notice tone={gem ? "ok" : "warn"} title={gem ? "Gemini AI is configured" : "Gemini API key not configured – rules-based fallback is active"}>{gem ? "Classifications use Google Gemini with strict JSON-schema validation and retry on transient errors. Confidence below 65% is flagged for manual review." : "Results will be clearly labelled “Rules-based fallback”. They come from deterministic keyword heuristics and are NOT AI-generated. Set GEMINI_API_KEY to enable Gemini."}</Notice></div>
      <Tabs value={tab} onChange={setTab} tabs={[["queue", "Review queue"], ["history", "Classification history"]]} />
      {tab === "queue" ? (
        <Card>
          <div className="flex flex-wrap items-center gap-2 border-b p-3">
            <div className="flex rounded-lg border p-0.5">{VIEWS.map(([k, l]) => <button key={k} onClick={() => { setView(k); setPage(1); setSel(new Set()); }} className={`rounded-md px-3 py-1 text-xs font-medium ${view === k ? "bg-accent-soft text-accent" : "text-muted"}`}>{l}</button>)}</div>
            <Button size="sm" variant="primary" disabled={!sel.size} loading={busy === "auto"} onClick={() => classify([...sel], "auto")}>Classify {sel.size || ""} selected</Button>
            <Button size="sm" disabled={!sel.size} loading={busy === "rules"} onClick={() => classify([...sel], "rules")}>Use rules-based fallback</Button>
          </div>
          {error ? <ErrorState message={error} onRetry={reload} /> : loading && !data ? <TableSkeleton /> : !data?.rows.length ? <EmptyState title="Nothing here" text={view === "unclassified" ? "All leads are classified." : "No leads in this view."} /> : (
            <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b"><Th className="w-8"><input type="checkbox" aria-label="Select all" checked={data.rows.every((r) => sel.has(r.id))} onChange={() => setSel((s) => { const all = data.rows.every((r) => s.has(r.id)); const n = new Set(s); data.rows.forEach((r) => (all ? n.delete(r.id) : n.add(r.id))); return n; })} /></Th><Th>Company</Th><Th>Classification</Th><Th>Confidence</Th><Th>Method</Th><Th>Status</Th><Th /></tr></thead>
              <tbody>{data.rows.map((l) => <tr key={l.id} className="border-b last:border-0 hover:bg-surface-2/60"><Td><input type="checkbox" aria-label={`Select ${l.companyName}`} checked={sel.has(l.id)} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(l.id)) n.delete(l.id); else n.add(l.id); return n; })} /></Td>
                <Td><Link href={`/leads/${l.id}`} className="font-medium hover:text-accent">{l.companyName}</Link>{l.isDemo && <> <Badge tone="warn">DEMO</Badge></>}<p className="text-xs text-muted">{[l.city, l.state].filter(Boolean).join(", ")}</p></Td>
                <Td><BuyerBadge type={l.buyerType} />{l.needsReview && <> <Badge tone="violet">Review</Badge></>}</Td><Td className="tabular">{l.classificationConfidence != null ? `${Math.round(l.classificationConfidence * 100)}%` : "—"}</Td><Td><ClassSourceBadge source={l.classificationSource} /></Td><Td><StatusBadge status={l.status} /></Td>
                <Td className="text-right"><Button size="sm" onClick={() => setOpen(l.id)}>Review</Button></Td></tr>)}</tbody></table></div>
          )}
          {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
        </Card>
      ) : (
        <Card><CardHeader title="Classification history" subtitle="Every classification run and manual decision is recorded" />
          {!hist ? <TableSkeleton /> : !hist.length ? <EmptyState title="No classifications yet" /> : (
            <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b"><Th>Company</Th><Th>Result</Th><Th>Confidence</Th><Th>Method</Th><Th>When</Th><Th>Reasoning</Th></tr></thead>
              <tbody>{hist.map((h) => <tr key={h.id} className="border-b align-top last:border-0"><Td><Link href={`/leads/${h.leadId}`} className="font-medium hover:text-accent">{h.companyName}</Link></Td><Td><BuyerBadge type={h.buyerType} /></Td><Td className="tabular">{Math.round(h.confidence * 100)}%</Td><Td><ClassSourceBadge source={h.source} /></Td><Td className="whitespace-nowrap text-xs text-muted">{fmtDateTime(h.createdAt)}</Td><Td className="max-w-md text-xs text-muted">{h.reasoning}</Td></tr>)}</tbody></table></div>
          )}</Card>
      )}
      <Modal open={!!open} onClose={() => setOpen(null)} title={detail?.lead.companyName ?? "Review"} size="lg">
        {detail && <ClassificationPanel lead={detail.lead} classifications={detail.classifications} onChanged={() => { reloadDetail(); reload(); reloadHist(); }} />}
      </Modal>
    </div>
  );
}
