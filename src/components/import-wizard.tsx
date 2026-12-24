"use client";
import { useRef, useState } from "react";
import Papa from "papaparse";
import { Download, FileUp } from "lucide-react";
import { api, download } from "@/lib/client";
import { Badge, Button, Modal, Notice, SelectField, Tabs, TextArea, useUi } from "@/components/ui";
import { IMPORT_FIELDS, REASON_LABEL, applyMapping, autoMapColumns, parseBulkPaste, toCsv, type DupReason } from "@/lib/leads-core";
import { SAMPLE_IMPORT_CSV } from "@/lib/demo-data";

type Row = Record<string, unknown>;
type Analysis = {
  summary: { total: number; new: number; duplicates: number; rejected: number };
  rows: { index: number; state: "new" | "duplicate" | "rejected"; raw: Row; data?: { companyName: string; email?: string }; errors?: string[]; matches?: { id: string; companyName: string; reasons: DupReason[] }[] }[];
};
type Result = { summary: { total: number; imported: number; merged: number; skippedDuplicates: number; rejected: number }; rejected: { index: number; raw: Row; errors: string[] }[] };
type Tab = "csv" | "json" | "paste";

export function ImportWizard({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { toast } = useUi();
  const [tab, setTab] = useState<Tab>("csv");
  const [text, setText] = useState("");
  const [step, setStep] = useState<"input" | "map" | "preview" | "done">("input");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [decisions, setDecisions] = useState<Record<string, string>>({});
  const [defaultDecision, setDefaultDecision] = useState("skip");
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const origin = tab === "csv" ? "csv_import" : tab === "json" ? "json_import" : "bulk_paste";

  const reset = () => { setStep("input"); setText(""); setRows([]); setHeaders([]); setAnalysis(null); setResult(null); setErr(""); setDecisions({}); };
  const close = () => { reset(); onClose(); };

  const parseInput = (raw: string) => {
    setErr("");
    try {
      if (tab === "csv") {
        const p = Papa.parse<Row>(raw.trim(), { header: true, skipEmptyLines: true });
        if (!p.meta.fields?.length || !p.data.length) throw new Error("No rows found. The first line must be a header row.");
        setHeaders(p.meta.fields); setRows(p.data); setMapping(autoMapColumns(p.meta.fields)); setStep("map");
      } else if (tab === "json") {
        let j: unknown = JSON.parse(raw);
        if (j && !Array.isArray(j) && typeof j === "object" && Array.isArray((j as { leads?: unknown }).leads)) j = (j as { leads: unknown[] }).leads;
        if (!Array.isArray(j) || !j.length || j.some((x) => typeof x !== "object" || !x)) throw new Error("JSON must be an array of lead objects (or { \"leads\": [...] }).");
        const hs = [...new Set((j as Row[]).flatMap((x) => Object.keys(x)))];
        setHeaders(hs); setRows(j as Row[]); setMapping(autoMapColumns(hs)); setStep("map");
      } else {
        const r = parseBulkPaste(raw, { country: "United States", sourcePlatform: "manual" });
        if (!r.length) throw new Error("Paste at least one line.");
        void runPreview(r);
      }
    } catch (e) { setErr((e as Error).message); }
  };

  const mapped = (src = rows) => (tab === "paste" ? src : src.map((r) => applyMapping(r, mapping)));
  const runPreview = async (src?: Row[]) => {
    setBusy(true); setErr("");
    try {
      const data = mapped(src);
      if (tab === "paste") setRows(data);
      if (!mapping.companyName && tab !== "paste") throw new Error("Map a column to Company name (required).");
      const a = await api<Analysis>("/api/leads/import", { body: { rows: data, origin, dryRun: true } });
      setAnalysis(a); setDecisions({}); setStep("preview");
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const commit = async () => {
    setBusy(true); setErr("");
    try {
      const r = await api<Result>("/api/leads/import", { body: { rows: tab === "paste" ? rows : mapped(), origin, decisions, defaultDecision } });
      setResult(r); setStep("done"); onDone();
      toast("success", `Import finished: ${r.summary.imported} added, ${r.summary.merged} merged`);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const onFile = async (f?: File) => {
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) { setErr("File is larger than 5 MB"); return; }
    setText(await f.text());
  };

  return (
    <Modal open={open} onClose={close} title="Import leads" size="xl"
      footer={step === "input" ? <><Button onClick={close}>Cancel</Button><Button variant="primary" disabled={!text.trim()} loading={busy} onClick={() => parseInput(text)}>{tab === "paste" ? "Preview import" : "Continue to column mapping"}</Button></>
        : step === "map" ? <><Button onClick={() => setStep("input")}>Back</Button><Button variant="primary" loading={busy} onClick={() => runPreview()}>Preview import</Button></>
        : step === "preview" ? <><Button onClick={() => setStep(tab === "paste" ? "input" : "map")}>Back</Button><Button variant="primary" loading={busy} disabled={!analysis || analysis.summary.new + analysis.summary.duplicates === 0} onClick={commit}>Confirm &amp; save {analysis ? analysis.summary.new : 0} new lead(s)</Button></>
        : <><Button onClick={reset}>Import more</Button><Button variant="primary" onClick={close}>Done</Button></>}>
      {err && <div className="mb-3"><Notice tone="bad">{err}</Notice></div>}
      {step === "input" && (
        <div>
          <Tabs<Tab> value={tab} onChange={(t) => { setTab(t); setText(""); setErr(""); }} tabs={[["csv", "CSV upload"], ["json", "Structured JSON"], ["paste", "Copy-paste bulk entry"]]} />
          {tab === "csv" && <div className="mb-3 flex flex-wrap items-center gap-2"><input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
            <Button onClick={() => fileRef.current?.click()}><FileUp className="size-4" />Choose CSV file</Button><Button variant="ghost" onClick={() => setText(SAMPLE_IMPORT_CSV)}>Use sample CSV (with duplicates &amp; errors)</Button></div>}
          {tab === "json" && <div className="mb-3 flex gap-2"><Button variant="ghost" onClick={() => setText(JSON.stringify([{ companyName: "Example Home Imports", contactName: "Jane Buyer", email: "jane@examplehomeimports.com", website: "https://examplehomeimports.com", city: "Houston", state: "Texas", country: "United States", productInterest: "Home Decor" }], null, 2))}>Insert example</Button></div>}
          {tab === "paste" && <p className="mb-2 text-xs text-muted">One lead per line: <code>Company, Contact, Email, Website, City, State, Phone</code> (comma, semicolon, pipe or tab separated).</p>}
          <TextArea label={tab === "csv" ? "CSV content" : tab === "json" ? "JSON content" : "Leads"} rows={10} value={text} onChange={(e) => setText(e.target.value)} className="font-mono" spellCheck={false}
            placeholder={tab === "paste" ? "Gulf Coast Interiors, Elena Ortiz, elena@gulfcoast.com, gulfcoast.com, Houston, Texas" : undefined} />
          <p className="mt-2 text-xs text-muted">Records are previewed and validated first – nothing is saved until you confirm.</p>
        </div>
      )}
      {step === "map" && (
        <div>
          <p className="mb-3 text-sm text-muted">{rows.length} row(s) found. Map your columns to lead fields (auto-detected where possible).</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {IMPORT_FIELDS.map((f) => (
              <SelectField key={f.key} label={f.label + (f.key === "companyName" ? " *" : "")} value={mapping[f.key] ?? ""} onChange={(e) => setMapping((m) => ({ ...m, [f.key]: e.target.value }))} options={[["", "— not mapped —"], ...headers.map((h) => [h, h] as const)]} />
            ))}
          </div>
        </div>
      )}
      {step === "preview" && analysis && (
        <div>
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            <Badge tone="ok">{analysis.summary.new} new</Badge><Badge tone="warn">{analysis.summary.duplicates} possible duplicates</Badge><Badge tone="bad">{analysis.summary.rejected} rejected</Badge>
            <span className="ml-auto flex items-center gap-2 text-xs text-muted">Duplicates default to:
              <select aria-label="Default duplicate action" className="input !w-auto !py-1" value={defaultDecision} onChange={(e) => setDefaultDecision(e.target.value)}><option value="skip">Skip (review later)</option><option value="merge">Merge into existing</option><option value="create">Import anyway</option></select></span>
          </div>
          <div className="max-h-[50vh] overflow-auto rounded-lg border">
            <table className="w-full text-sm"><thead className="sticky top-0 bg-surface-2"><tr className="text-left text-[11px] uppercase text-muted"><th className="px-3 py-2">#</th><th className="px-3 py-2">Company</th><th className="px-3 py-2">Email</th><th className="px-3 py-2">Result</th><th className="px-3 py-2">Action</th></tr></thead>
              <tbody>{analysis.rows.map((r) => (
                <tr key={r.index} className="border-t align-top"><td className="px-3 py-2 text-muted">{r.index + 1}</td><td className="px-3 py-2">{r.data?.companyName ?? String(r.raw.companyName ?? "—")}</td><td className="px-3 py-2 text-muted">{r.data?.email ?? String(r.raw.email ?? "")}</td>
                  <td className="px-3 py-2">{r.state === "new" && <Badge tone="ok">New</Badge>}{r.state === "rejected" && <div className="space-y-1"><Badge tone="bad">Rejected</Badge>{r.errors?.map((e) => <p key={e} className="text-xs text-bad">{e}</p>)}</div>}
                    {r.state === "duplicate" && <div className="space-y-1"><Badge tone="warn">Possible duplicate</Badge>{r.matches?.map((m) => <p key={m.id} className="text-xs text-muted">{m.companyName} — {m.reasons.map((x) => REASON_LABEL[x]).join(", ")}</p>)}</div>}</td>
                  <td className="px-3 py-2">{r.state === "duplicate" && <select aria-label="Duplicate action" className="input !w-auto !py-1" value={decisions[r.index] ?? defaultDecision} onChange={(e) => setDecisions((d) => ({ ...d, [r.index]: e.target.value }))}><option value="skip">Skip</option><option value="merge">Merge</option><option value="create">Import anyway</option></select>}</td></tr>
              ))}</tbody></table>
          </div>
        </div>
      )}
      {step === "done" && result && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">{([["Total rows", result.summary.total], ["Added", result.summary.imported], ["Merged", result.summary.merged], ["Duplicates skipped", result.summary.skippedDuplicates], ["Rejected", result.summary.rejected]] as const).map(([l, v]) => <div key={l} className="rounded-lg border p-3"><p className="text-xs text-muted">{l}</p><p className="text-xl font-semibold">{v}</p></div>)}</div>
          {result.rejected.length > 0 && (
            <div><div className="mb-2 flex items-center justify-between"><p className="text-sm font-medium">Rejected records</p>
              <Button size="sm" onClick={() => download("rejected-records.csv", toCsv(result.rejected.map((r) => ({ row: r.index + 1, errors: r.errors.join("; "), ...r.raw })), ["row", "errors", ...Object.keys(result.rejected[0].raw)]))}><Download className="size-3.5" />Download rejected CSV</Button></div>
              <ul className="max-h-48 space-y-1 overflow-auto text-xs">{result.rejected.map((r) => <li key={r.index} className="rounded border px-2 py-1">Row {r.index + 1}: <span className="text-bad">{r.errors.join("; ")}</span></li>)}</ul></div>
          )}
        </div>
      )}
    </Modal>
  );
}
