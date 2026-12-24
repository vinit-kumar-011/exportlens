"use client";
import { useState } from "react";
import { BrainCircuit, Check, Ban } from "lucide-react";
import { api, fmtDateTime } from "@/lib/client";
import { Badge, Button, Notice, SelectField, TextArea, useUi } from "@/components/ui";
import { BuyerBadge, ClassSourceBadge } from "@/components/badges";
import { BUYER_TYPES } from "@/lib/leads-core";
import type { LeadRow } from "@/lib/lead-service";
import type { aiClassifications } from "@/db/schema";

type Cls = typeof aiClassifications.$inferSelect;

export function ClassificationPanel({ lead, classifications, onChanged }: { lead: LeadRow; classifications: Cls[]; onChanged: () => void }) {
  const { toast } = useUi();
  const latest = classifications[0];
  const [type, setType] = useState(lead.buyerType ?? "UNCERTAIN");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const run = async (engine: "auto" | "rules") => {
    setBusy(engine);
    try {
      const r = await api<{ engine: string; failed: number; results: { error?: string }[] }>("/api/leads/bulk", { body: { action: "classify", ids: [lead.id], engine } });
      if (r.failed) toast("error", r.results.find((x) => x.error)?.error ?? "Classification failed");
      else toast("success", `Classified using ${r.engine === "gemini" ? "Gemini AI" : "rules-based fallback (not AI)"}`);
      onChanged();
    } catch (e) { toast("error", (e as Error).message); } finally { setBusy(""); }
  };
  const decide = async (decision: "qualify" | "disqualify" | "none") => {
    setBusy(decision);
    try { await api(`/api/leads/${lead.id}/classification`, { body: { buyerType: type, decision, note } }); toast("success", decision === "qualify" ? "Lead approved as qualified" : decision === "disqualify" ? "Lead disqualified" : "Classification saved"); setNote(""); onChanged(); } catch (e) { toast("error", (e as Error).message); } finally { setBusy(""); }
  };
  return (
    <div className="space-y-4">
      {latest ? (
        <div className="rounded-lg border p-3">
          <div className="flex flex-wrap items-center gap-2"><BuyerBadge type={latest.buyerType} /><ClassSourceBadge source={latest.source} />{latest.needsReview && <Badge tone="violet">Flagged for manual review</Badge>}
            <span className="ml-auto text-xs text-muted">{fmtDateTime(latest.createdAt)}{latest.model ? ` · ${latest.model}` : ""}</span></div>
          <div className="mt-3 flex items-center gap-3"><div className="h-2 flex-1 rounded-full bg-surface-2"><div className="h-full rounded-full bg-accent" style={{ width: `${Math.round(latest.confidence * 100)}%` }} /></div><span className="tabular text-sm font-semibold">{Math.round(latest.confidence * 100)}%</span><span className="text-xs text-muted">confidence</span></div>
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2"><div><dt className="text-xs text-muted">Business category</dt><dd>{latest.businessCategory ?? "—"}</dd></div><div><dt className="text-xs text-muted">Product relevance</dt><dd>{latest.productRelevance ?? "—"}</dd></div></dl>
          <p className="mt-3 text-sm">{latest.reasoning}</p>
          {latest.signals.length > 0 && <ul className="mt-2 flex flex-wrap gap-1.5">{latest.signals.map((s) => <li key={s}><Badge>{s}</Badge></li>)}</ul>}
          {latest.recommendation && <p className="mt-3 text-xs text-muted">Recommendation: <span className="text-fg">{latest.recommendation}</span></p>}
        </div>
      ) : <Notice>This lead has not been classified yet.</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" loading={busy === "auto"} onClick={() => run("auto")}><BrainCircuit className="size-3.5" />Classify (Gemini, or fallback if unavailable)</Button>
        <Button size="sm" loading={busy === "rules"} onClick={() => run("rules")}>Run rules-based fallback</Button>
      </div>
      <div className="rounded-lg border bg-surface-2/40 p-3">
        <p className="mb-2 text-sm font-medium">Human review &amp; manual override</p>
        <div className="grid gap-3 sm:grid-cols-2"><SelectField label="Buyer type" value={type} onChange={(e) => setType(e.target.value)} options={BUYER_TYPES} /></div>
        <TextArea label="Review note (optional)" rows={2} value={note} onChange={(e) => setNote(e.target.value)} className="mt-3" />
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="primary" loading={busy === "qualify"} disabled={type !== "B2B" && type !== "POTENTIAL_BUSINESS"} onClick={() => decide("qualify")}><Check className="size-3.5" />Approve as qualified buyer</Button>
          <Button size="sm" variant="danger" loading={busy === "disqualify"} onClick={() => decide("disqualify")}><Ban className="size-3.5" />Disqualify</Button>
          <Button size="sm" loading={busy === "none"} onClick={() => decide("none")}>Save classification only</Button>
        </div>
      </div>
      {classifications.length > 1 && (
        <div><p className="mb-1 text-xs font-semibold uppercase text-muted">Classification history</p>
          <ul className="divide-y rounded-lg border text-sm">{classifications.map((c) => <li key={c.id} className="flex flex-wrap items-center gap-2 px-3 py-2"><BuyerBadge type={c.buyerType} /><ClassSourceBadge source={c.source} /><span className="tabular text-xs text-muted">{Math.round(c.confidence * 100)}%</span><span className="ml-auto text-xs text-muted">{fmtDateTime(c.createdAt)}</span></li>)}</ul></div>
      )}
    </div>
  );
}
