"use client";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Paperclip, Plus, Save, Trash2 } from "lucide-react";
import { api, useApi } from "@/lib/client";
import { Badge, Button, Card, CardHeader, EmptyState, Modal, Notice, PageHeader, SelectField, Tabs, TableSkeleton, TextArea, TextField, useUi } from "@/components/ui";
import { MessageTable, ReviewModal, type Msg } from "@/components/message-table";
import { TEMPLATE_VARIABLES, buildFinalEmail, leadVars, renderTemplate } from "@/lib/templates";
import type { LeadRow } from "@/lib/lead-service";

type Template = { id: string; name: string; subject: string; body: string };
type Product = { id: string; name: string; description: string | null; files: { id: string; kind: string; filename: string }[] };
type Account = { user: { name: string }; workspace: { senderName: string | null; senderCompany: string | null; senderAddress: string | null; replyToEmail: string | null }; capabilities: { emailProvider: string | null } };

function Studio() {
  const sp = useSearchParams();
  const { toast, confirm } = useUi();
  const [tab, setTab] = useState<"compose" | "templates" | "history">("compose");
  const [leadId, setLeadId] = useState(sp.get("leadId") ?? "");
  const [productId, setProductId] = useState("");
  const [tplId, setTplId] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [savedId, setSavedId] = useState<string | null>(null);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tplEdit, setTplEdit] = useState<Partial<Template> | null>(null);
  const { data: leads } = useApi<{ rows: LeadRow[] }>("/api/leads?status=qualified&pageSize=200&sort=company&dir=asc");
  const { data: single } = useApi<{ lead: LeadRow }>(leadId && leads && !leads.rows.some((l) => l.id === leadId) ? `/api/leads/${leadId}` : null);
  const { data: prods } = useApi<Product[]>("/api/products");
  const { data: tpls, reload: reloadTpls } = useApi<Template[]>("/api/templates");
  const { data: acct } = useApi<Account>("/api/account");
  const { data: msgs, reload: reloadMsgs, loading: ml } = useApi<Msg[]>("/api/messages");
  const options = useMemo(() => { const r = leads?.rows ?? []; return single && !r.some((l) => l.id === single.lead.id) ? [single.lead, ...r] : r; }, [leads, single]);
  const lead = options.find((l) => l.id === leadId);
  const product = prods?.find((p) => p.id === productId) ?? null;
  const sender = acct?.workspace.senderName ?? acct?.user.name;
  const vars = lead ? leadVars(lead, product, sender) : { sender_name: sender, product_name: product?.name, product_description: product?.description };
  const rendered = renderTemplate(body, vars);
  const renderedSubject = renderTemplate(subject, vars);
  const catalogue = product?.files.find((f) => f.kind === "catalogue_pdf");
  const unresolved = [...new Set([...rendered.unresolved, ...renderedSubject.unresolved])];

  useEffect(() => { if (tpls?.length && !tplId && !body) { /* eslint-disable react-hooks/set-state-in-effect */ setTplId(tpls[0].id); setSubject(tpls[0].subject); setBody(tpls[0].body); } }, [tpls, tplId, body]);
  const pickTpl = (id: string) => { setTplId(id); const t = tpls?.find((x) => x.id === id); if (t) { setSubject(t.subject); setBody(t.body); setSavedId(null); } };
  const insert = (v: string) => setBody((b) => `${b}{{${v}}}`);
  const saveDraft = async (open = false) => {
    if (!lead) { toast("error", "Select a lead first"); return; }
    setBusy(true);
    try {
      const m = await api<{ id: string }>("/api/messages", { body: { leadId: lead.id, productId: productId || null, subject: renderedSubject.text, body: rendered.text } });
      setSavedId(m.id); toast("success", "Draft saved – not sent"); reloadMsgs(); if (open) setReviewId(m.id);
    } catch (e) { toast("error", (e as Error).message); } finally { setBusy(false); }
  };
  const saveTpl = async () => {
    if (!tplEdit?.name || !tplEdit.subject || !tplEdit.body) { toast("error", "Name, subject and body are required"); return; }
    try { await api("/api/templates", { method: tplEdit.id ? "PATCH" : "POST", body: tplEdit }); toast("success", "Template saved"); setTplEdit(null); reloadTpls(); } catch (e) { toast("error", (e as Error).message); }
  };
  const delTpl = async (t: Template) => { if (!(await confirm({ title: `Delete template "${t.name}"?`, confirmLabel: "Delete", danger: true }))) return; try { await api("/api/templates", { method: "DELETE", body: { id: t.id } }); reloadTpls(); } catch (e) { toast("error", (e as Error).message); } };
  const finalPreview = buildFinalEmail(rendered.text, { name: acct?.workspace.senderName ?? acct?.user.name, company: acct?.workspace.senderCompany, address: acct?.workspace.senderAddress, replyTo: acct?.workspace.replyToEmail }, "https://…/unsubscribe/<unique-token>");

  return (
    <div>
      <PageHeader title="Outreach Studio" subtitle="Compose personalised, editable emails. Nothing is ever sent without your explicit approval." />
      {!acct?.capabilities.emailProvider && acct && <div className="mb-4"><Notice tone="warn" title="No email provider configured">You can write and save drafts, and mark emails as sent manually. Configure SMTP or Resend in Integrations to enable approved sending.</Notice></div>}
      <Tabs value={tab} onChange={setTab} tabs={[["compose", "Composer"], ["templates", "Templates"], ["history", "Drafts & sending history"]]} />
      {tab === "compose" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader title="Compose" subtitle="Variables are filled from the selected lead & product" />
            <div className="space-y-3 p-4">
              <SelectField label="Recipient (qualified leads)" value={leadId} onChange={(e) => { setLeadId(e.target.value); setSavedId(null); }} options={[["", options.length ? "Select a lead…" : "No qualified leads yet"], ...options.map((l) => [l.id, `${l.companyName}${l.contactName ? ` – ${l.contactName}` : ""}${l.status !== "qualified" ? ` (${l.status})` : ""}`] as const)]} hint={lead && !lead.email ? "This lead has no email address" : undefined} />
              <div className="grid gap-3 sm:grid-cols-2">
                <SelectField label="Product / catalogue" value={productId} onChange={(e) => { setProductId(e.target.value); setSavedId(null); }} options={[["", "None"], ...(prods?.map((p) => [p.id, p.name] as const) ?? [])]} />
                <SelectField label="Template" value={tplId} onChange={(e) => pickTpl(e.target.value)} options={[["", "Custom"], ...(tpls?.map((t) => [t.id, t.name] as const) ?? [])]} />
              </div>
              <TextField label="Subject" value={subject} onChange={(e) => { setSubject(e.target.value); setSavedId(null); }} />
              <TextArea label="Email body" rows={13} value={body} onChange={(e) => { setBody(e.target.value); setSavedId(null); }} />
              <div className="flex flex-wrap items-center gap-1.5 text-xs"><span className="text-muted">Insert:</span>{TEMPLATE_VARIABLES.map((v) => <button key={v} onClick={() => insert(v)} className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono hover:bg-accent-soft">{`{{${v}}}`}</button>)}</div>
              <div className="flex flex-wrap gap-2 border-t pt-3">
                <Button variant="primary" loading={busy} disabled={!lead || !lead.email || !subject.trim() || !body.trim()} onClick={() => saveDraft(false)}><Save className="size-4" />Save draft</Button>
                <Button disabled={!lead || !lead.email || !subject.trim() || !body.trim()} onClick={() => saveDraft(true)}>Save &amp; review to send</Button>
                {savedId && <Button variant="ghost" onClick={() => setReviewId(savedId)}>Open saved draft</Button>}
              </div>
            </div>
          </Card>
          <Card className="h-fit">
            <CardHeader title="Recipient preview" subtitle={lead ? `${lead.companyName} · ${lead.email ?? "no email"}` : "Select a lead to preview"} action={lead && <Badge tone={lead.emailStatus === "valid" ? "ok" : "warn"}>email: {lead.emailStatus}</Badge>} />
            <div className="space-y-3 p-4">
              {unresolved.length > 0 && <Notice tone="warn" title="Unresolved variables">{unresolved.map((u) => `{{${u}}}`).join(", ")} have no value yet (select a lead/product, or set your sender name in Settings). Sending is blocked until resolved.</Notice>}
              <div className="rounded-lg border bg-surface-2/40 p-4"><p className="text-sm font-semibold">{renderedSubject.text || <span className="text-muted">(no subject)</span>}</p><pre className="mt-3 whitespace-pre-wrap font-sans text-sm">{finalPreview}</pre></div>
              <p className="flex items-center gap-1.5 text-xs text-muted"><Paperclip className="size-3.5" />{catalogue ? `Attachment: ${catalogue.filename}` : product ? "Selected product has no catalogue PDF uploaded" : "No attachment (choose a product with a catalogue PDF)"}</p>
              <p className="text-xs text-muted">Footer (sender identification + unsubscribe link) is added automatically to every sent email.</p>
            </div>
          </Card>
        </div>
      )}
      {tab === "templates" && (
        <Card><CardHeader title="Email templates" action={<Button size="sm" variant="primary" onClick={() => setTplEdit({ name: "", subject, body })}><Plus className="size-3.5" />New template</Button>} />
          {!tpls ? <TableSkeleton rows={3} cols={2} /> : tpls.length === 0 ? <EmptyState title="No templates" /> : <ul className="divide-y">{tpls.map((t) => (
            <li key={t.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3"><div className="min-w-0"><p className="font-medium">{t.name}</p><p className="truncate text-xs text-muted">{t.subject}</p></div>
              <div className="flex gap-1"><Button size="sm" onClick={() => { pickTpl(t.id); setTab("compose"); }}>Use</Button><Button size="sm" onClick={() => setTplEdit(t)}>Edit</Button><Button size="sm" variant="ghost" aria-label="Delete template" onClick={() => delTpl(t)}><Trash2 className="size-3.5 text-bad" /></Button></div></li>))}</ul>}
        </Card>
      )}
      {tab === "history" && <Card><CardHeader title="Drafts & sending history" subtitle="Drafted ≠ sent. Delivery status reflects only what this app can confirm." />{ml && !msgs ? <TableSkeleton /> : <MessageTable messages={msgs ?? []} onChange={reloadMsgs} />}</Card>}
      <Modal open={!!tplEdit} onClose={() => setTplEdit(null)} title={tplEdit?.id ? "Edit template" : "New template"} size="lg" footer={<><Button onClick={() => setTplEdit(null)}>Cancel</Button><Button variant="primary" onClick={saveTpl}>Save template</Button></>}>
        {tplEdit && <div className="space-y-3"><TextField label="Template name" value={tplEdit.name ?? ""} onChange={(e) => setTplEdit({ ...tplEdit, name: e.target.value })} /><TextField label="Subject" value={tplEdit.subject ?? ""} onChange={(e) => setTplEdit({ ...tplEdit, subject: e.target.value })} /><TextArea label="Body" rows={12} value={tplEdit.body ?? ""} onChange={(e) => setTplEdit({ ...tplEdit, body: e.target.value })} hint={`Variables: ${TEMPLATE_VARIABLES.map((v) => `{{${v}}}`).join("  ")}`} /></div>}
      </Modal>
      {reviewId && <ReviewModal id={reviewId} onClose={() => setReviewId(null)} onChange={reloadMsgs} />}
    </div>
  );
}

export default function OutreachPage() {
  return <Suspense fallback={<TableSkeleton />}><Studio /></Suspense>;
}
