"use client";
import { useState } from "react";
import Link from "next/link";
import { clsx } from "clsx";
import { BrainCircuit, CheckCircle2, ShieldAlert, Sparkles } from "lucide-react";
import { api, useApi, toast, fmtDateTime } from "@/lib/client";
import { Card, CardHeader, Button, Badge, DemoBadge, EmptyState, PageHeader, Notice, Skeleton, KpiCard, SelectField, Modal } from "@/components/ui";

type Lead = { id: string; companyName: string | null; email: string | null; status: string; isDemo: boolean };
type Classification = {
  id: string; leadId: string; buyerType: string; confidence: string;
  businessCategory: string | null; productRelevance: string | null;
  reasoning: string | null; signals: string[] | null; recommendation: string | null;
  provider: string; status: string; overrideType: string | null; createdAt: string;
  lead?: Lead;
};

const TYPES = ["B2B", "POTENTIAL_BUSINESS", "INDIVIDUAL", "UNCERTAIN"] as const;

export default function ClassificationPage() {
  const [busy, setBusy] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [overrideFor, setOverrideFor] = useState<Classification | null>(null);
  const [overrideType, setOverrideType] = useState("INDIVIDUAL");

  const classifications = useApi<{ items: (Classification & { lead?: Lead })[] }>("/api/classification");
  const reviewQueue = useApi<{ items: (Classification & { lead?: Lead })[] }>(
    "/api/classification?all=1",
  );
  const leads = useApi<{ items: Lead[]; total: number }>("/api/leads?pageSize=100&status=needs_review");

  const allLeads = useApi<{ items: Lead[]; total: number }>("/api/leads?pageSize=100");

  const pendingLeads = (allLeads.data?.items || []).filter(
    (l) => !new Set((classifications.data?.items || []).map((c) => c.leadId)).has(l.id),
  );

  const runBatch = async (ids: string[]) => {
    if (!ids.length) return;
    setBusy("classify");
    try {
      const res = await api<{ results: { buyerType: string; provider: string }[] }>("/api/classification", { body: { leadIds: ids } });
      const gemini = res.results.filter((r) => r.provider === "gemini").length;
      toast("ok", `Classified ${res.results.length} — ${gemini} via Gemini, ${res.results.length - gemini} via labelled rules fallback`);
      classifications.reload();
      allLeads.reload();
      reviewQueue.reload();
      setSelected(new Set());
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const review = async (c: Classification, status: "approved" | "overridden", override?: string) => {
    setBusy(c.id);
    try {
      await api(`/api/classification/${c.id}/review`, { body: { status, overrideType: override } });
      toast("ok", status === "approved" ? "Classification approved" : "Classification overridden");
      classifications.reload();
      reviewQueue.reload();
      allLeads.reload();
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setBusy("");
      setOverrideFor(null);
    }
  };

  const items = classifications.data?.items || [];
  const byType = items.reduce<Record<string, number>>((a, c) => ({ ...a, [c.buyerType]: (a[c.buyerType] || 0) + 1 }), {});
  const pendingReview = items.filter((c) => c.status === "pending");
  const fallbackCount = items.filter((c) => c.provider === "rules_fallback").length;
  const geminiCount = items.filter((c) => c.provider === "gemini").length;

  return (
    <div>
      <PageHeader
        title="AI Classification"
        subtitle="Gemini evaluates each prospect as B2B / Potential business / Individual / Uncertain — low confidence is always flagged for human review."
        action={
          <div className="flex gap-2">
            <Button onClick={() => runBatch(pendingLeads.slice(0, 20).map((l) => l.id))} loading={busy === "classify"} disabled={!pendingLeads.length}>
              <Sparkles className="size-4" /> Classify unclassified ({pendingLeads.length})
            </Button>
            <Button variant="primary" onClick={() => runBatch((leads.data?.items || []).map((l) => l.id))} loading={busy === "classify"} disabled={!(leads.data?.items || []).length}>
              <BrainCircuit className="size-4" /> Classify review queue ({leads.data?.items?.length || 0})
            </Button>
          </div>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-6">
        <KpiCard label="B2B buyers" value={byType.B2B || 0} tone="good" />
        <KpiCard label="Potential business" value={byType.POTENTIAL_BUSINESS || 0} />
        <KpiCard label="Individual" value={byType.INDIVIDUAL || 0} tone="warn" />
        <KpiCard label="Uncertain" value={byType.UNCERTAIN || 0} tone="warn" />
        <KpiCard label="Pending review" value={pendingReview.length} tone={pendingReview.length ? "warn" : undefined} />
        <KpiCard label="Provider split" value={<span className="text-base">{geminiCount}<span className="text-xs font-normal text-[var(--color-muted)]"> AI / {fallbackCount} fallback</span></span>} />
      </div>

      <div className="mb-4 grid gap-3 md:grid-cols-2">
        <Notice tone="info">
          {geminiCount > 0
            ? `${geminiCount} classification(s) came from Gemini.`
            : "GEMINI_API_KEY is not configured — all results below are from the rules-based fallback and are labelled accordingly."}
          {" "}Human approval is always required before a lead becomes Qualified; AI never auto-qualifies.
        </Notice>
        <Notice tone="info">
          The rules fallback is deterministic and confidence-capped (max 85%). Low-confidence results are marked
          “Flagged for manual review”.
        </Notice>
      </div>

      {!items.length && !classifications.loading && (
        <Card className="mb-4">
          <EmptyState
            icon={<BrainCircuit className="size-5" />}
            title="Nothing classified yet"
            text="Run classification on your leads — with Gemini when configured, or with the clearly-labelled rules-based fallback."
            action={<Button variant="primary" onClick={() => runBatch((allLeads.data?.items || []).slice(0, 20).map((l) => l.id))} loading={busy === "classify"}>
              Classify first 20 leads
            </Button>}
          />
        </Card>
      )}

      {selected.size > 0 && (
        <Card className="mb-4 p-3">
          <span className="mr-3 text-sm font-medium">{selected.size} selected</span>
          <Button size="sm" variant="primary" onClick={() => runBatch([...selected])} loading={busy === "classify"}>Classify selected</Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
        </Card>
      )}

      <Card>
        <CardHeader title="Classification history" subtitle="Newest first — click a lead to open its full profile" />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--color-border)] text-left text-xs text-[var(--color-muted)]">
                <th className="px-3 py-2.5" />
                <th className="px-3 py-2.5 font-medium">Lead</th>
                <th className="px-3 py-2.5 font-medium">Type</th>
                <th className="px-3 py-2.5 font-medium">Confidence</th>
                <th className="px-3 py-2.5 font-medium">Provider</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((c) => (
                <tr key={c.id} className="border-b border-[var(--color-border)]/60 last:border-0 hover:bg-[var(--color-surface-2)]/50">
                  <td className="px-3 py-2.5">
                    <input
                      type="checkbox"
                      checked={selected.has(c.leadId)}
                      onChange={() => {
                        const n = new Set(selected);
                        n.has(c.leadId) ? n.delete(c.leadId) : n.add(c.leadId);
                        setSelected(n);
                      }}
                      className="accent-[var(--color-accent)]"
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <Link href={`/leads/${c.leadId}`} className="flex items-center gap-2 font-medium hover:text-[var(--color-accent)]">
                      {c.lead?.companyName || c.lead?.email || "Lead"} {c.lead?.isDemo && <DemoBadge />}
                    </Link>
                    <span className="text-[11px] text-[var(--color-muted)]">{fmtDateTime(c.createdAt)}</span>
                  </td>
                  <td className="px-3 py-2.5"><Badge value={c.buyerType} /></td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--color-surface-2)]">
                        <div
                          className={clsx("h-full rounded-full", Number(c.confidence) >= 0.7 ? "bg-[var(--color-accent)]" : "bg-[var(--color-warn)]")}
                          style={{ width: `${Math.round(Number(c.confidence) * 100)}%` }}
                        />
                      </div>
                      <span className="text-xs text-[var(--color-muted)]">{Math.round(Number(c.confidence) * 100)}%</span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5"><Badge value={c.provider} /></td>
                  <td className="px-3 py-2.5"><Badge value={c.status} /></td>
                  <td className="px-3 py-2.5">
                    {c.status === "pending" ? (
                      <div className="flex gap-1.5">
                        <Button size="sm" variant="primary" loading={busy === c.id} onClick={() => review(c, "approved")}>
                          <CheckCircle2 className="size-3.5" /> Approve
                        </Button>
                        <Button size="sm" onClick={() => setOverrideFor(c)}>
                          <ShieldAlert className="size-3.5" /> Override
                        </Button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-[var(--color-muted)]">
                        {c.status === "overridden" && c.overrideType ? `→ ${c.overrideType.replace(/_/g, " ")}` : "reviewed"}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
              {!items.length && !classifications.loading && (
                <tr><td colSpan={7} className="px-4 py-6 text-center text-xs text-[var(--color-muted)]">No classifications yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Override modal */}
      <Modal open={!!overrideFor} onClose={() => setOverrideFor(null)} title="Manual override" width="max-w-sm">
        <p className="mb-3 text-xs text-[var(--color-muted)]">
          {overrideFor?.reasoning?.slice(0, 200)}
        </p>
        <SelectField label="Your classification" value={overrideType} onChange={(e) => setOverrideType(e.target.value)}>
          {TYPES.map((t) => <option key={t} value={t}>{t.replace(/_/g, " ")}</option>)}
        </SelectField>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setOverrideFor(null)}>Cancel</Button>
          <Button variant="primary" loading={busy === overrideFor?.id} onClick={() => overrideFor && review(overrideFor, "overridden", overrideType)}>
            Apply override
          </Button>
        </div>
      </Modal>
    </div>
  );
}
