"use client";
import { useState } from "react";
import { Badge, Button, Modal, SelectField, TextArea, TextField } from "@/components/ui";
import { REASON_LABEL, SOURCES, type DupReason } from "@/lib/leads-core";

export type LeadFormValues = Record<string, string>;
export const EMPTY_LEAD: LeadFormValues = {
  companyName: "", contactName: "", jobTitle: "", website: "", email: "", phone: "", country: "United States", state: "", city: "",
  productInterest: "", buyerCategory: "", sourcePlatform: "manual", sourceUrl: "", notes: "",
};

export function LeadForm({ initial, submitLabel, onSubmit, onCancel }: { initial: LeadFormValues; submitLabel: string; onSubmit: (v: LeadFormValues) => Promise<void>; onCancel?: () => void }) {
  const [v, setV] = useState<LeadFormValues>({ ...EMPTY_LEAD, ...initial });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!v.companyName.trim()) { setErr("Company name is required"); return; }
    setErr(""); setBusy(true);
    try { await onSubmit(v); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      {err && <p role="alert" className="rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">{err}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Company name *" value={v.companyName} onChange={set("companyName")} className="sm:col-span-2" autoFocus />
        <TextField label="Contact person" value={v.contactName} onChange={set("contactName")} />
        <TextField label="Job designation" value={v.jobTitle} onChange={set("jobTitle")} placeholder="e.g. Purchasing Manager" />
        <TextField label="Website" value={v.website} onChange={set("website")} placeholder="https://" />
        <TextField label="Email address" type="email" value={v.email} onChange={set("email")} />
        <TextField label="Phone number" value={v.phone} onChange={set("phone")} />
        <TextField label="Country" value={v.country} onChange={set("country")} />
        <TextField label="State / region" value={v.state} onChange={set("state")} />
        <TextField label="City" value={v.city} onChange={set("city")} />
        <TextField label="Product interest" value={v.productInterest} onChange={set("productInterest")} placeholder="Home Decor, Singing Bowls" />
        <TextField label="Buyer category" value={v.buyerCategory} onChange={set("buyerCategory")} placeholder="Importer, Wholesaler, Retailer…" />
        <SelectField label="Source platform" value={v.sourcePlatform} onChange={set("sourcePlatform")} options={SOURCES.filter((s) => s[0] !== "demo")} />
        <TextField label="Source URL" value={v.sourceUrl} onChange={set("sourceUrl")} placeholder="https://" />
        <TextArea label="Research notes" value={v.notes} onChange={set("notes")} className="sm:col-span-2" rows={3} />
      </div>
      <div className="flex justify-end gap-2">{onCancel && <Button type="button" onClick={onCancel}>Cancel</Button>}<Button type="submit" variant="primary" loading={busy}>{submitLabel}</Button></div>
    </form>
  );
}

export type DupMatchView = { id: string; companyName: string; email: string | null; website: string | null; city: string | null; state: string | null; status: string; reasons: DupReason[] };

export function DuplicateModal({ matches, onClose, onDecide }: { matches: DupMatchView[] | null; onClose: () => void; onDecide: (d: "create" | "merge" | "skip", mergeIntoId?: string) => void }) {
  return (
    <Modal open={!!matches} onClose={onClose} title="Possible duplicate found" size="lg"
      footer={<><Button onClick={() => onDecide("skip")}>Don&apos;t save</Button><Button onClick={() => onDecide("create")}>Save as a separate lead</Button></>}>
      <p className="mb-3 text-sm text-muted">This record matches existing leads. Nothing is discarded silently – choose how to proceed.</p>
      <ul className="space-y-2">
        {matches?.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
            <div className="min-w-0"><p className="font-medium">{m.companyName}</p><p className="text-xs text-muted">{[m.email, m.website, [m.city, m.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</p>
              <div className="mt-1.5 flex flex-wrap gap-1">{m.reasons.map((r) => <Badge key={r} tone="warn">{REASON_LABEL[r]}</Badge>)}</div></div>
            <Button size="sm" variant="primary" onClick={() => onDecide("merge", m.id)}>Merge into this lead</Button>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted">Merging fills empty fields on the existing lead and appends your notes. Existing values are never overwritten.</p>
    </Modal>
  );
}
