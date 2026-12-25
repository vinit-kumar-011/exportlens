"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { clsx } from "clsx";
import {
  Search, Upload, Download, Trash2, Tags, MailCheck, BrainCircuit, Copy, ChevronLeft, ChevronRight, Plus, X,
} from "lucide-react";
import { api, useApi, toast, download } from "@/lib/client";
import { Card, Button, Badge, DemoBadge, EmptyState, TextField, SelectField, Modal, Notice, PageHeader, Skeleton, LinkButton, AdvancedSection } from "@/components/ui";

type Lead = {
  id: string; companyName: string | null; contactName: string | null; jobTitle: string | null;
  website: string | null; email: string | null; phone: string | null;
  country: string | null; state: string | null; city: string | null;
  productInterest: string | null; buyerCategory: string | null;
  sourcePlatform: string | null; status: string; isDemo: boolean; origin: string; createdAt: string;
};

const STATUSES = ["newly_discovered", "pending_validation", "pending_classification", "qualified", "needs_review", "contacted", "replied", "interested", "not_interested", "disqualified"];

export default function LeadsPage() {
  const searchParams = useSearchParams();
  const [q, setQ] = useState(searchParams.get("q") || "");
  const [status, setStatus] = useState("");
  const [source, setSource] = useState("");
  const [demo, setDemo] = useState("all");
  const [sort, setSort] = useState("created");
  const [dir, setDir] = useState("desc");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState("");

  const [importOpen, setImportOpen] = useState(false);
  const [dupOpen, setDupOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  const qs = useMemo(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: "20", sort, dir });
    if (q) p.set("q", q);
    if (status) p.set("status", status);
    if (source) p.set("source", source);
    if (demo !== "all") p.set("demo", demo);
    return p.toString();
  }, [q, status, source, demo, sort, dir, page]);

  const { data, loading, error, reload } = useApi<{ items: Lead[]; total: number; page: number; pageSize: number }>(`/api/leads?${qs}`);

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const allSelected = !!data?.items.length && data.items.every((l) => selected.has(l.id));

  const toggleAll = () => {
    if (allSelected) setSelected(new Set());
    else setSelected(new Set(data?.items.map((l) => l.id) || []));
  };

  const bulk = async (action: string, extra: Record<string, unknown> = {}) => {
    if (!selected.size) return;
    if (action === "delete" && !confirm(`Delete ${selected.size} lead(s)? This cannot be undone.`)) return;
    setBusy(action);
    try {
      const res = await api<{ succeeded?: number; failed?: number; results?: { ok: boolean }[] }>("/api/leads/bulk", {
        body: { action, ids: [...selected], ...extra },
      });
      if (action === "validate") {
        const ok = res.results?.filter((r) => r.ok).length || 0;
        toast("ok", `Validated ${ok} email(s)`);
      } else if (action === "classify") {
        const ok = res.results?.filter((r) => r.ok).length || 0;
        toast("ok", `Classified ${ok} lead(s)`);
      } else if (action === "delete") {
        toast("ok", "Leads deleted");
      } else {
        toast("ok", "Status updated");
      }
      setSelected(new Set());
      reload();
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const exportCsv = async () => {
    try {
      const csv = await api<string>(`/api/leads/export${status ? `?status=${status}` : ""}`);
      download(`leads-export.csv`, csv);
      toast("ok", "Export downloaded");
    } catch (e) {
      toast("bad", (e as Error).message);
    }
  };

  return (
    <div>
      <PageHeader
        title="Buyers"
        subtitle="Your buyer database — search, verify, classify and export."
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => setCreateOpen(true)}><Plus className="size-4" /> Add buyer</Button>
            <Button onClick={() => setImportOpen(true)}><Upload className="size-4" /> Import</Button>
            <Button onClick={() => setDupOpen(true)}><Copy className="size-4" /> Duplicates</Button>
            <Button onClick={exportCsv}><Download className="size-4" /> Export CSV</Button>
          </div>
        }
      />

      {/* Filters */}
      <Card className="mb-4 p-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-48 flex-1">
            <TextField
              placeholder="Search company, contact, email, city…"
              value={q}
              onChange={(e) => { setQ(e.target.value); setPage(1); }}
            />
          </div>
          <SelectField value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="w-44">
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, " ")}</option>)}
          </SelectField>
          <span className="hidden w-full sm:block" />
          <AdvancedSection summary="More filters & sorting" className="w-full">
            <div className="flex flex-wrap items-end gap-3">
          <SelectField value={source} onChange={(e) => { setSource(e.target.value); setPage(1); }} className="w-40">
            <option value="">All sources</option>
            {["linkedin", "google", "importyeti", "trade_show", "exhibitor", "alibaba", "indiamart", "csv", "manual", "demo", "api", "other"].map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </SelectField>
          <SelectField value={demo} onChange={(e) => { setDemo(e.target.value); setPage(1); }} className="w-36">
            <option value="all">All records</option>
            <option value="real">Real only</option>
            <option value="demo">Demo only</option>
          </SelectField>
          <SelectField value={`${sort}_${dir}`} onChange={(e) => { const [s, d] = e.target.value.split("_"); setSort(s); setDir(d); }} className="w-44">
            <option value="created_desc">Newest first</option>
            <option value="created_asc">Oldest first</option>
            <option value="company_asc">Company A→Z</option>
            <option value="company_desc">Company Z→A</option>
            <option value="discovered_desc">Recently discovered</option>
          </SelectField>
            </div>
          </AdvancedSection>
        </div>
      </Card>

      {/* Bulk bar */}
      {!!selected.size && (
        <Card className="mb-4 flex flex-wrap items-center gap-2 border-[var(--color-accent)]/40 p-3">
          <span className="mr-2 text-sm font-medium">{selected.size} selected</span>
          <Button size="sm" onClick={() => bulk("validate")} loading={busy === "validate"}>
            <MailCheck className="size-3.5" /> Validate emails
          </Button>
          <Button size="sm" onClick={() => bulk("classify")} loading={busy === "classify"}>
            <BrainCircuit className="size-3.5" /> Classify
          </Button>
          <SelectField
            className="w-44"
            value=""
            onChange={(e) => e.target.value && bulk("setStatus", { status: e.target.value })}
          >
            <option value="">Set status…</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, " ")}</option>)}
          </SelectField>
          <Button size="sm" variant="danger" onClick={() => bulk("delete")} loading={busy === "delete"}>
            <Trash2 className="size-3.5" /> Delete
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            <X className="size-3.5" /> Clear
          </Button>
        </Card>
      )}

      {error && <div className="mb-4"><Notice tone="bad">{error}</Notice></div>}

      <Card>
        {loading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12" />)}
          </div>
        ) : !data?.items.length ? (
          <EmptyState
            title="No leads match"
            text="Adjust your filters, import a CSV, or add leads manually."
            action={<div className="flex gap-2"><Button variant="primary" onClick={() => setImportOpen(true)}>Import CSV</Button><LinkButton href="/buyers/discover">Find new buyers</LinkButton></div>}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--color-border)] text-left text-xs text-[var(--color-muted)]">
                    <th className="px-3 py-2.5">
                      <input type="checkbox" checked={allSelected} onChange={toggleAll} className="accent-[var(--color-accent)]" />
                    </th>
                    <th className="px-3 py-2.5 font-medium">Company / Contact</th>
                    <th className="px-3 py-2.5 font-medium">Email</th>
                    <th className="px-3 py-2.5 font-medium">Location</th>
                    <th className="px-3 py-2.5 font-medium">Source</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((l) => (
                    <tr key={l.id} className="border-b border-[var(--color-border)]/60 last:border-0 hover:bg-[var(--color-surface-2)]/50">
                      <td className="px-3 py-2.5">
                        <input
                          type="checkbox"
                          checked={selected.has(l.id)}
                          onChange={() => {
                            const next = new Set(selected);
                            next.has(l.id) ? next.delete(l.id) : next.add(l.id);
                            setSelected(next);
                          }}
                          className="accent-[var(--color-accent)]"
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <Link href={`/buyers/${l.id}`} className="flex items-center gap-2 font-medium hover:text-[var(--color-accent)]">
                          {l.companyName || l.contactName || "—"} {l.isDemo && <DemoBadge />}
                        </Link>
                        <span className="text-xs text-[var(--color-muted)]">{l.contactName}{l.jobTitle ? ` · ${l.jobTitle}` : ""}</span>
                      </td>
                      <td className="px-3 py-2.5 text-xs">{l.email || <span className="text-[var(--color-muted)]">—</span>}</td>
                      <td className="px-3 py-2.5 text-xs text-[var(--color-muted)]">{[l.city, l.state].filter(Boolean).join(", ") || l.country || "—"}</td>
                      <td className="px-3 py-2.5 text-xs text-[var(--color-muted)]">{l.sourcePlatform || "—"}</td>
                      <td className="px-3 py-2.5"><Badge value={l.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <div className="flex items-center justify-between border-t border-[var(--color-border)] px-4 py-2.5 text-xs text-[var(--color-muted)]">
              <span>
                {data.total} total · page {data.page} of {totalPages}
              </span>
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  <ChevronLeft className="size-3.5" /> Prev
                </Button>
                <Button size="sm" variant="ghost" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
                  Next <ChevronRight className="size-3.5" />
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} onDone={() => { setImportOpen(false); reload(); }} />
      <DuplicatesModal open={dupOpen} onClose={() => setDupOpen(false)} onDone={() => { setDupOpen(false); reload(); }} />
      <CreateModal open={createOpen} onClose={() => setCreateOpen(false)} onDone={() => { setCreateOpen(false); reload(); }} />
    </div>
  );
}

/* ---------------- Import modal ---------------- */
type ParsedRow = {
  rowNumber: number;
  data: Record<string, string>;
  errors: string[];
  duplicateReasons: string[];
};
type Preview = {
  headers: string[];
  mapping: Record<string, string | null>;
  rows: ParsedRow[];
  total: number;
  validCount: number;
  errorCount: number;
  duplicateCount: number;
};

function ImportModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [format, setFormat] = useState<"csv" | "paste" | "json">("csv");
  const [content, setContent] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [mapping, setMapping] = useState<Record<string, string | null>>({});
  const [decisions, setDecisions] = useState<Record<number, "create" | "skip" | "merge">>({});
  const [skipDupes, setSkipDupes] = useState(true);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<Record<string, number> | null>(null);
  const [err, setErr] = useState("");

  const FIELDS = ["", "companyName", "contactName", "jobTitle", "website", "email", "phone", "country", "state", "city", "productInterest", "buyerCategory", "sourcePlatform", "sourceUrl", "notes"];

  const runPreview = async () => {
    setBusy(true); setErr("");
    try {
      const res = await api<Preview>("/api/leads/import", { body: { mode: "preview", format, content, mapping: Object.keys(mapping).length ? mapping : undefined } });
      setPreview(res);
      setMapping(res.mapping);
      const d: Record<number, "create" | "skip" | "merge"> = {};
      // Defaults must honor the auto-skip setting — every row gets an explicit
      // decision, so a default of "create" would silently override the checkbox.
      res.rows.forEach((r) => {
        d[r.rowNumber] = r.errors.length ? "skip" : r.duplicateReasons.length && skipDupes ? "skip" : "create";
      });
      setDecisions(d);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true); setErr("");
    try {
      const res = await api<{ summary: Record<string, number> }>("/api/leads/import", {
        body: {
          mode: "save", format, content, mapping,
          decisions: Object.entries(decisions).map(([rowNumber, action]) => ({ rowNumber: Number(rowNumber), action })),
          skipDuplicates: skipDupes,
        },
      });
      setSummary(res.summary);
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (file: File) => {
    setContent(await file.text());
    setPreview(null);
  };

  return (
    <Modal open={open} onClose={onClose} title="Import leads" width="max-w-3xl">
      <div className="space-y-3">
        <div className="flex gap-2">
          {(["csv", "paste", "json"] as const).map((f) => (
            <Button key={f} size="sm" variant={format === f ? "primary" : "secondary"} onClick={() => { setFormat(f); setPreview(null); }}>
              {f === "csv" ? "CSV upload" : f === "paste" ? "Copy-paste" : "JSON"}
            </Button>
          ))}
        </div>

        {format === "csv" && (
          <div>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
              className="block w-full text-sm text-[var(--color-muted)] file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--color-surface-2)] file:px-3 file:py-1.5 file:text-sm file:font-medium"
            />
            <p className="mt-1 text-xs text-[var(--color-muted)]">Expected columns: company, contact, email, website, phone, city, state, country… (mapping editable below)</p>
          </div>
        )}
        {format === "paste" && (
          <textarea
            rows={5}
            placeholder={"companyName,contactName,email,city,state\nAcme Imports,Jane,jane@acme.com,Houston,Texas"}
            value={content}
            onChange={(e) => { setContent(e.target.value); setPreview(null); }}
            className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 font-mono text-xs outline-none focus:border-[var(--color-accent)]"
          />
        )}
        {format === "json" && (
          <textarea
            rows={5}
            placeholder='[{"companyName":"Acme","email":"jane@acme.com","city":"Houston"}]'
            value={content}
            onChange={(e) => { setContent(e.target.value); setPreview(null); }}
            className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 font-mono text-xs outline-none focus:border-[var(--color-accent)]"
          />
        )}

        {err && <Notice tone="bad">{err}</Notice>}

        {!preview ? (
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button variant="primary" onClick={runPreview} loading={busy} disabled={!content.trim()}>Preview import</Button>
          </div>
        ) : (
          <>
            {/* Column mapping */}
            <div className="rounded-lg border border-[var(--color-border)] p-3">
              <p className="mb-2 text-xs font-semibold">Column mapping</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {Object.keys(preview.mapping).map((header) => (
                  <label key={header} className="text-[11px] text-[var(--color-muted)]">
                    <span className="block truncate">{header}</span>
                    <select
                      value={mapping[header] || ""}
                      onChange={(e) => setMapping({ ...mapping, [header]: e.target.value || null })}
                      className="mt-0.5 w-full rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-1.5 py-1 text-xs"
                    >
                      {FIELDS.map((f) => <option key={f} value={f}>{f || "— ignore —"}</option>)}
                    </select>
                  </label>
                ))}
              </div>
              <Button size="sm" className="mt-2" onClick={runPreview} loading={busy}>Re-run preview</Button>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="text-[var(--color-muted)]">
                {preview.total} rows · <b className="text-[var(--color-accent)]">{preview.validCount} valid</b> ·{" "}
                <b className="text-[var(--color-danger)]">{preview.errorCount} errors</b> ·{" "}
                <b className="text-[var(--color-warn)]">{preview.duplicateCount} duplicates</b>
              </span>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={skipDupes}
                  onChange={(e) => {
                    const v = e.target.checked;
                    setSkipDupes(v);
                    // Re-apply the default to duplicate rows so toggling takes effect.
                    if (preview) {
                      setDecisions((prev) => {
                        const next = { ...prev };
                        for (const r of preview.rows) {
                          if (!r.errors.length && r.duplicateReasons.length) next[r.rowNumber] = v ? "skip" : "create";
                        }
                        return next;
                      });
                    }
                  }}
                  className="accent-[var(--color-accent)]"
                />
                Auto-skip duplicates
              </label>
            </div>

            <div className="max-h-64 overflow-y-auto rounded-lg border border-[var(--color-border)]">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-[var(--color-surface-2)]">
                  <tr className="text-left text-[var(--color-muted)]">
                    <th className="px-2 py-1.5 font-medium">#</th>
                    <th className="px-2 py-1.5 font-medium">Company</th>
                    <th className="px-2 py-1.5 font-medium">Email</th>
                    <th className="px-2 py-1.5 font-medium">Issues</th>
                    <th className="px-2 py-1.5 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((r) => (
                    <tr key={r.rowNumber} className="border-t border-[var(--color-border)]/60">
                      <td className="px-2 py-1.5 text-[var(--color-muted)]">{r.rowNumber}</td>
                      <td className="px-2 py-1.5">{r.data.companyName || "—"}</td>
                      <td className="px-2 py-1.5">{r.data.email || "—"}</td>
                      <td className="px-2 py-1.5">
                        {r.errors.length > 0 && <span className="text-[var(--color-danger)]">{r.errors.join("; ")}</span>}
                        {r.duplicateReasons.length > 0 && (
                          <span className="text-[var(--color-warn)]">duplicate: {r.duplicateReasons.join(", ")}</span>
                        )}
                        {!r.errors.length && !r.duplicateReasons.length && <span className="text-[var(--color-muted)]">ok</span>}
                      </td>
                      <td className="px-2 py-1.5">
                        <select
                          value={decisions[r.rowNumber]}
                          onChange={(e) => setDecisions({ ...decisions, [r.rowNumber]: e.target.value as "create" | "skip" | "merge" })}
                          disabled={!!r.errors.length}
                          className="rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-1 py-0.5 text-xs"
                        >
                          <option value="create">create</option>
                          <option value="skip">skip</option>
                          <option value="merge">merge</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={onClose}>Cancel</Button>
              <Button variant="primary" onClick={save} loading={busy}>
                Save {Object.values(decisions).filter((d) => d === "create").length} record(s)
              </Button>
            </div>
          </>
        )}

        {summary && (
          <Notice tone="ok">
            Import complete: {summary.created} created, {summary.skipped} skipped, {summary.merged} merged, {summary.rejected} rejected.
          </Notice>
        )}
      </div>
    </Modal>
  );
}

/* ---------------- Duplicates modal ---------------- */
type DupGroup = { leads: Lead[]; reasons: string[] };

function DuplicatesModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { data, loading, reload } = useApi<{ groups: DupGroup[] }>(open ? "/api/leads/duplicates" : null);
  const [busy, setBusy] = useState(false);

  const merge = async (group: DupGroup) => {
    if (group.leads.length < 2) return;
    const keep = group.leads[0];
    if (!confirm(`Merge ${group.leads.length - 1} record(s) into "${keep.companyName || keep.email}"?`)) return;
    setBusy(true);
    try {
      await api("/api/leads/duplicates", { body: { keepId: keep.id, mergeIds: group.leads.slice(1).map((l) => l.id) } });
      toast("ok", "Duplicates merged");
      reload();
      onDone();
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Duplicate review" width="max-w-3xl">
      {loading ? (
        <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>
      ) : !data?.groups.length ? (
        <EmptyState title="No duplicates found" text="Leads are matched on normalised email, website domain, and company + location." />
      ) : (
        <div className="space-y-3">
          <p className="text-xs text-[var(--color-muted)]">{data.groups.length} potential duplicate group(s). Review before merging — merged notes are concatenated.</p>
          {data.groups.map((g, i) => (
            <div key={i} className="rounded-lg border border-[var(--color-border)] p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--color-warn)]">Matched on: {g.reasons.join(", ").replace(/_/g, " ")}</span>
                <Button size="sm" variant="primary" loading={busy} onClick={() => merge(g)}>Merge into first</Button>
              </div>
              {g.leads.map((l) => (
                <div key={l.id} className="flex items-center justify-between border-t border-[var(--color-border)]/60 py-1.5 text-xs">
                  <div>
                    <Link href={`/buyers/${l.id}`} className="font-medium hover:text-[var(--color-accent)]">{l.companyName || "—"}</Link>
                    <span className="ml-2 text-[var(--color-muted)]">{l.email || "no email"} · {[l.city, l.state].filter(Boolean).join(", ")}</span>
                  </div>
                  <Badge value={l.status} />
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

/* ---------------- Create modal ---------------- */
function CreateModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const empty = { companyName: "", contactName: "", jobTitle: "", website: "", email: "", phone: "", country: "United States", state: "", city: "", productInterest: "", buyerCategory: "", sourcePlatform: "manual", sourceUrl: "", notes: "" };
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const submit = async () => {
    setBusy(true); setErr("");
    try {
      await api("/api/leads", { body: f });
      toast("ok", "Lead created");
      setF(empty);
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Add a buyer manually">
      <div className="grid grid-cols-2 gap-3">
        <TextField label="Company *" value={f.companyName} onChange={set("companyName")} className="col-span-2" />
        <TextField label="Contact name" value={f.contactName} onChange={set("contactName")} />
        <TextField label="Job title" value={f.jobTitle} onChange={set("jobTitle")} />
        <TextField label="Email" type="email" value={f.email} onChange={set("email")} />
        <TextField label="Phone" value={f.phone} onChange={set("phone")} />
        <TextField label="Website" value={f.website} onChange={set("website")} className="col-span-2" placeholder="https://…" />
        <TextField label="City" value={f.city} onChange={set("city")} />
        <TextField label="State" value={f.state} onChange={set("state")} placeholder="Texas" />
        <TextField label="Country" value={f.country} onChange={set("country")} />
        <TextField label="Product interest" value={f.productInterest} onChange={set("productInterest")} />
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[var(--color-muted)]">Buyer category</span>
          <select value={f.buyerCategory} onChange={set("buyerCategory")} className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm">
            {["", "Importer", "Wholesaler", "Distributor", "Retailer", "Retail Chain", "Sourcing Company", "Import-Export", "Consumer", "Other"].map((c) => <option key={c} value={c}>{c || "— select —"}</option>)}
          </select>
        </label>
        <TextField label="Source URL" value={f.sourceUrl} onChange={set("sourceUrl")} className="col-span-2" />
        <textarea
          rows={3}
          placeholder="Research notes…"
          value={f.notes}
          onChange={set("notes")}
          className="col-span-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]"
        />
      </div>
      {err && <div className="mt-3"><Notice tone="bad">{err}</Notice></div>}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={submit} loading={busy}>Create lead</Button>
      </div>
    </Modal>
  );
}
