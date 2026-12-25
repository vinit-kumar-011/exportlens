"use client";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Send, Save, Eye, Plus, Trash2 } from "lucide-react";
import { api, useApi, toast, fmtDateTime } from "@/lib/client";
import {
  Card, CardHeader, Button, TextField, TextArea, SelectField, Modal, EmptyState,
  PageHeader, Notice, Badge, SegmentTabs,
} from "@/components/ui";
import CampaignsView from "./campaigns-view";

type Template = { id: string; name: string; subject: string; body: string; isDefault: boolean | null };
type Lead = { id: string; companyName: string | null; contactName: string | null; email: string | null; status: string };
type Product = { id: string; name: string; description: string | null };
type Message = {
  id: string; subject: string; body: string; status: string; provider: string | null;
  error: string | null; sentAt: string | null; createdAt: string;
  lead?: { id: string; companyName: string | null; email: string | null; contactName: string | null };
  product?: { id: string; name: string } | null;
};

const VARS = ["contact_name", "company_name", "product_name", "product_description", "sender_name"];

function render(text: string, vars: Record<string, string | null | undefined>): string {
  return text.replace(/\{\{(\w+)\}\}/g, (m, k) => (vars[k] && String(vars[k]).trim() ? String(vars[k]) : m));
}

export default function OutreachPage() {
  const searchParams = useSearchParams();
  const initialTab = searchParams.get("tab");
  const [tab, setTab] = useState<"compose" | "drafts" | "history" | "campaigns" | "templates">(
    initialTab === "campaigns" || initialTab === "templates" || initialTab === "drafts" || initialTab === "history" ? initialTab : "compose",
  );

  const templates = useApi<{ items: Template[] }>("/api/templates");
  const leads = useApi<{ items: Lead[]; total: number }>("/api/leads?pageSize=100&status=qualified");
  const allLeads = useApi<{ items: Lead[] }>("/api/leads?pageSize=100");
  const products = useApi<{ items: Product[] }>("/api/products");
  const account = useApi<{ user: { name: string }; workspace: { senderName: string | null } }>("/api/account");
  const drafts = useApi<{ items: { message: Message }[] }>("/api/messages?status=draft");
  const history = useApi<{ items: { message: Message; lead: Lead }[] }>("/api/messages");

  const [templateId, setTemplateId] = useState("");
  const [leadId, setLeadId] = useState("");
  const [productId, setProductId] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [newTemplateOpen, setNewTemplateOpen] = useState(false);
  const [busy, setBusy] = useState("");

  // Seed the composer from the default template once data arrives (render-phase adjustment).
  const templateItems = templates.data?.items;
  const [seededTemplates, setSeededTemplates] = useState<Template[] | null>(null);
  if (templateItems && templateItems !== seededTemplates) {
    setSeededTemplates(templateItems);
    if (!templateId && templateItems.length) {
      const t = templateItems.find((x) => x.isDefault) || templateItems[0];
      setTemplateId(t.id);
      setSubject(t.subject);
      setBody(t.body);
    }
  }

  const lead = allLeads.data?.items.find((l) => l.id === leadId);
  const product = products.data?.items.find((p) => p.id === productId);

  const vars = useMemo(
    () => ({
      contact_name: lead?.contactName,
      company_name: lead?.companyName,
      product_name: product?.name,
      product_description: product?.description?.slice(0, 400),
      sender_name: account.data?.workspace.senderName || account.data?.user.name || "Your Name",
    }),
    [lead, product, account.data],
  );

  const previewSubject = render(subject, vars);
  const previewBody = render(body, vars);

  const applyTemplate = (id: string) => {
    setTemplateId(id);
    const t = templates.data?.items.find((x) => x.id === id);
    if (t) {
      setSubject(t.subject);
      setBody(t.body);
    }
  };

  const saveDraft = async () => {
    if (!leadId) return toast("bad", "Choose a recipient first");
    setBusy("draft");
    try {
      await api("/api/messages", { body: { leadId, productId: productId || null, subject, body } });
      toast("ok", "Draft saved");
      drafts.reload();
      history.reload();
      setTab("drafts");
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const sendNow = async () => {
    if (!leadId) return toast("bad", "Choose a recipient first");
    setBusy("send");
    try {
      const msg = await api<{ id: string }>("/api/messages", { body: { leadId, productId: productId || null, subject, body } });
      await api(`/api/messages/${msg.id}`, { body: { action: "send" } });
      toast("ok", "Sent via configured provider");
      history.reload();
      setTab("history");
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const qualified = leads.data?.items || [];

  return (
    <div>
      <PageHeader
        title="Outreach"
        subtitle="Write, review and send personalised emails to qualified buyers. Nothing is sent without your approval — send safeguards always apply."
      />

      <SegmentTabs
        value={tab}
        onChange={setTab}
        items={[
          { value: "compose", label: "Compose" },
          { value: "drafts", label: "Drafts", count: drafts.data?.items.length },
          { value: "history", label: "Sending history" },
          { value: "campaigns", label: "Campaigns" },
          { value: "templates", label: "Templates", count: templates.data?.items.length },
        ]}
      />

      {tab === "compose" && (
        <div className="grid gap-4 lg:grid-cols-5">
          <Card className="lg:col-span-3">
            <CardHeader
              title="Composer"
              action={<Button size="sm" onClick={() => setNewTemplateOpen(true)}><Plus className="size-3.5" /> New template</Button>}
            />
            <div className="space-y-3 p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <SelectField label="Template" value={templateId} onChange={(e) => applyTemplate(e.target.value)}>
                  {(templates.data?.items || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </SelectField>
                <SelectField
                  label={qualified.length ? `Recipient — qualified leads (${qualified.length})` : "Recipient — no qualified leads yet (showing all; sending stays blocked until a lead is approved)"}
                  value={leadId}
                  onChange={(e) => setLeadId(e.target.value)}
                >
                  <option value="">Select a lead…</option>
                  {qualified.map((l) => <option key={l.id} value={l.id}>{l.companyName || l.email} — {l.email || "no email"}</option>)}
                  {!qualified.length && allLeads.data?.items.map((l) => <option key={l.id} value={l.id}>{l.companyName || l.email}</option>)}
                </SelectField>
              </div>
              {lead && lead.status !== "qualified" && (
                <Notice tone="info">
                  This buyer is <b>{lead.status.replace(/_/g, " ")}</b>, not yet approved — you can save a draft, but sending stays
                  blocked until they are qualified (approve them under Buyers → Classify). Every send is also checked against
                  suppression, cooldown and quota safeguards.
                </Notice>
              )}
              <SelectField label="Attach product catalogue (optional)" value={productId} onChange={(e) => setProductId(e.target.value)}>
                <option value="">None</option>
                {(products.data?.items || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </SelectField>
              <TextField label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
              <TextArea label="Body" rows={12} value={body} onChange={(e) => setBody(e.target.value)} />
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-[var(--color-muted)]">Variables:</span>
                {VARS.map((v) => (
                  <button
                    key={v}
                    onClick={() => setBody((b) => b + ` {{${v}}}`)}
                    className="rounded-full border border-[var(--color-border)] px-2 py-0.5 font-mono text-[10px] hover:border-[var(--color-accent)]"
                  >
                    {`{{${v}}}`}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button onClick={() => setPreviewOpen(true)}><Eye className="size-4" /> Recipient preview</Button>
                <Button variant="primary" onClick={saveDraft} loading={busy === "draft"}><Save className="size-4" /> Save draft</Button>
                <Button variant="primary" onClick={sendNow} loading={busy === "send"} disabled={!leadId}>
                  <Send className="size-4" /> Send now (needs provider)
                </Button>
              </div>
              <Notice tone="info">
                Without SMTP/Resend credentials, “Save draft” always works and “Send” explains itself honestly —
                or use “Mark as sent” on a draft after sending manually elsewhere.
              </Notice>
            </div>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader title="Live recipient preview" subtitle={lead ? `${lead.contactName || "there"} at ${lead.companyName || "—"}` : "Select a recipient"} />
            <div className="p-4">
              <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4">
                <p className="text-xs text-[var(--color-muted)]">To: {lead?.email || "—"}</p>
                <p className="mt-2 text-sm font-semibold">{previewSubject || "Subject…"}</p>
                <pre className="mt-3 whitespace-pre-wrap font-sans text-sm leading-relaxed">{previewBody || "Body…"}</pre>
                {!!product && (
                  <div className="mt-3 flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-2 text-xs">
                    📎 Catalogue: <b>{product.name}</b>
                  </div>
                )}
              </div>
              {lead && !lead.email && <div className="mt-3"><Notice tone="bad">Selected lead has no email address.</Notice></div>}
            </div>
          </Card>
        </div>
      )}

      {tab === "drafts" && (
        <Card>
          <CardHeader title="Drafts" subtitle="Review, edit, send or mark as sent" />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--color-border)] text-left text-xs text-[var(--color-muted)]">
                  <th className="px-4 py-2.5 font-medium">Recipient</th>
                  <th className="px-4 py-2.5 font-medium">Subject</th>
                  <th className="px-4 py-2.5 font-medium">Created</th>
                  <th className="px-4 py-2.5 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {(drafts.data?.items || []).map(({ message: m }) => (
                  <tr key={m.id} className="border-b border-[var(--color-border)]/60 last:border-0">
                    <td className="px-4 py-2.5">
                      <a href={`/buyers/${m.lead?.id}`} className="font-medium hover:text-[var(--color-accent)]">{m.lead?.companyName || "—"}</a>
                      <p className="text-xs text-[var(--color-muted)]">{m.lead?.email}</p>
                    </td>
                    <td className="px-4 py-2.5">{m.subject}</td>
                    <td className="px-4 py-2.5 text-xs text-[var(--color-muted)]">{fmtDateTime(m.createdAt)}</td>
                    <td className="px-4 py-2.5">
                      <div className="flex gap-1.5">
                        <Button size="sm" variant="primary" loading={busy === m.id} onClick={async () => {
                          setBusy(m.id);
                          try {
                            await api(`/api/messages/${m.id}`, { body: { action: "send" } });
                            toast("ok", "Sent");
                            drafts.reload(); history.reload();
                          } catch (e) { toast("bad", (e as Error).message); } finally { setBusy(""); }
                        }}>Send</Button>
                        <Button size="sm" loading={busy === `m${m.id}`} onClick={async () => {
                          setBusy(`m${m.id}`);
                          try {
                            await api(`/api/messages/${m.id}`, { body: { action: "mark_sent" } });
                            toast("ok", "Marked as sent");
                            drafts.reload(); history.reload();
                          } catch (e) {
                            const err = e as { message: string; status?: number; details?: { requiresOverride?: boolean; blockers?: { message: string }[] } };
                            const blockers = err.details?.blockers || [];
                            if (err.status === 409 && err.details?.requiresOverride) {
                              const list = blockers.map((b) => `• ${b.message}`).join("\n");
                              if (confirm(`This draft has send-safeguard problems:\n${list}\n\nIf you already sent it manually outside ExportLens, confirm to record it as sent (the override is logged).`)) {
                                try {
                                  await api(`/api/messages/${m.id}`, { body: { action: "mark_sent", override: true, overrideReason: "Confirmed in Outreach Studio" } });
                                  toast("ok", "Marked as sent (override recorded)");
                                  drafts.reload(); history.reload();
                                } catch (e2) { toast("bad", (e2 as Error).message); }
                              }
                            } else {
                              toast("bad", err.message);
                            }
                          } finally { setBusy(""); }
                        }}>Mark sent</Button>
                        <Button size="sm" variant="danger" onClick={async () => {
                          if (!confirm("Delete this draft?")) return;
                          await api(`/api/messages/${m.id}`, { method: "DELETE" });
                          drafts.reload();
                        }}><Trash2 className="size-3.5" /></Button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!(drafts.data?.items || []).length && (
                  <tr><td colSpan={4}><EmptyState title="No drafts" text="Compose an email and press “Save draft”." /></td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === "history" && (
        <Card>
          <CardHeader title="Sending history" subtitle="Delivery status is provider-accepted unless a reply is logged manually" />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--color-border)] text-left text-xs text-[var(--color-muted)]">
                  <th className="px-4 py-2.5 font-medium">Recipient</th>
                  <th className="px-4 py-2.5 font-medium">Subject</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Provider</th>
                  <th className="px-4 py-2.5 font-medium">Sent</th>
                  <th className="px-4 py-2.5 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {(history.data?.items || []).filter(({ message }) => message.status !== "draft").map(({ message: m, lead: l }) => (
                  <tr key={m.id} className="border-b border-[var(--color-border)]/60 last:border-0">
                    <td className="px-4 py-2.5">{l?.companyName || "—"}<p className="text-xs text-[var(--color-muted)]">{l?.email}</p></td>
                    <td className="px-4 py-2.5 text-xs">{m.subject}</td>
                    <td className="px-4 py-2.5"><Badge value={m.status} /> {m.error && <span className="ml-1 text-[10px] text-[var(--color-danger)]">{m.error.slice(0, 60)}</span>}</td>
                    <td className="px-4 py-2.5 text-xs text-[var(--color-muted)]">{m.provider || "—"}</td>
                    <td className="px-4 py-2.5 text-xs text-[var(--color-muted)]">{fmtDateTime(m.sentAt || m.createdAt)}</td>
                    <td className="px-4 py-2.5">
                      {m.status === "sent" && (
                        <Button size="sm" onClick={async () => {
                          try {
                            await api(`/api/messages/${m.id}`, { body: { action: "log_reply" } });
                            toast("ok", "Reply logged");
                            history.reload();
                          } catch (e) { toast("bad", (e as Error).message); }
                        }}>Log reply</Button>
                      )}
                      {m.status === "replied" && <span className="text-xs text-[var(--color-accent)]">✓ replied {fmtDateTime(m.sentAt)}</span>}
                    </td>
                  </tr>
                ))}
                {!(history.data?.items || []).length && (
                  <tr><td colSpan={6}><EmptyState title="No outreach yet" text="Drafts and sends will appear here." /></td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === "templates" && (
        <Card>
          <CardHeader
            title="Email templates"
            subtitle="Reusable messages — apply one in the composer"
            action={<Button size="sm" variant="primary" onClick={() => setNewTemplateOpen(true)}><Plus className="size-3.5" /> New template</Button>}
          />
          <div>
            {(templates.data?.items || []).map((t) => (
              <div key={t.id} className="flex items-center justify-between gap-3 border-b border-[var(--color-border)]/60 px-4 py-3 last:border-0">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {t.name}
                    {t.isDefault && <span className="ml-2 text-[11px] font-normal text-[var(--color-muted)]">(default)</span>}
                  </p>
                  <p className="truncate text-xs text-[var(--color-muted)]">{t.subject}</p>
                </div>
                <Button size="sm" className="shrink-0" onClick={() => { applyTemplate(t.id); setTab("compose"); }}>
                  Use in composer
                </Button>
              </div>
            ))}
            {templates.data && !templates.data.items.length && (
              <EmptyState
                title="No templates yet"
                text="Create a reusable message once, then personalise it per buyer in the composer."
                action={<Button variant="primary" onClick={() => setNewTemplateOpen(true)}>New template</Button>}
              />
            )}
          </div>
        </Card>
      )}

      {tab === "campaigns" && <CampaignsView embedded />}

      {/* recipient preview modal */}
      <Modal open={previewOpen} onClose={() => setPreviewOpen(false)} title="Recipient preview" width="max-w-xl">
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4">
          <p className="text-xs text-[var(--color-muted)]">From: {vars.sender_name} · To: {lead?.email || "—"}</p>
          <p className="mt-2 font-semibold">{previewSubject}</p>
          <pre className="mt-3 whitespace-pre-wrap font-sans text-sm leading-relaxed">{previewBody}</pre>
        </div>
        <div className="mt-3 text-[11px] text-[var(--color-muted)]">
          Unreplaced variables remain visible as {"{{var}}"} so you can spot missing data before sending.
        </div>
      </Modal>

      <NewTemplateModal open={newTemplateOpen} onClose={() => setNewTemplateOpen(false)} onDone={() => { setNewTemplateOpen(false); templates.reload(); }} />
    </div>
  );
}

function NewTemplateModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ name: "", subject: "", body: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const submit = async () => {
    setBusy(true); setErr("");
    try {
      await api("/api/templates", { body: f });
      toast("ok", "Template saved");
      setF({ name: "", subject: "", body: "" });
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="New template" width="max-w-xl">
      <div className="space-y-3">
        <TextField label="Template name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <TextField label="Subject" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} />
        <TextArea label="Body" rows={10} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} hint={`Available variables: ${VARS.map((v) => `{{${v}}}`).join(" ")}`} />
        {err && <Notice tone="bad">{err}</Notice>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit} loading={busy}>Save template</Button>
        </div>
      </div>
    </Modal>
  );
}
