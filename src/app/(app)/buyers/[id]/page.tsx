"use client";
import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { clsx } from "clsx";
import { ArrowLeft, Trash2, MailCheck, BrainCircuit, Save, CheckCircle2, ShieldAlert } from "lucide-react";
import { api, useApi, toast, fmtDateTime, fmtDate } from "@/lib/client";
import {
  Card, CardHeader, Button, Badge, DemoBadge, TextField, SelectField, TextArea,
  Notice, Skeleton, EmptyState, Modal, PageHeader, LinkButton, SegmentTabs,
} from "@/components/ui";

type Lead = {
  id: string; companyName: string | null; contactName: string | null; jobTitle: string | null;
  website: string | null; email: string | null; phone: string | null;
  country: string | null; state: string | null; city: string | null;
  productInterest: string | null; buyerCategory: string | null;
  sourcePlatform: string | null; sourceUrl: string | null; notes: string | null;
  status: string; isDemo: boolean; origin: string; discoveredAt: string; createdAt: string;
};
type Verification = { id: string; email: string; status: string; provider: string; level: string; details: Record<string, unknown>; verifiedAt: string };
type Classification = { id: string; buyerType: string; confidence: string; businessCategory: string | null; productRelevance: string | null; reasoning: string | null; signals: string[] | null; recommendation: string | null; provider: string; status: string; overrideType: string | null; createdAt: string };
type Message = { id: string; subject: string; status: string; provider: string | null; sentAt: string | null; repliedAt: string | null; createdAt: string };
type Product = { product: { id: string; name: string }; createdAt: string };
type Detail = {
  lead: Lead; verifications: Verification[]; classifications: Classification[];
  messages: Message[]; products: Product[]; activity: { id: string; kind: string; message: string; createdAt: string }[];
};

const STATUSES = ["newly_discovered", "pending_validation", "pending_classification", "qualified", "needs_review", "contacted", "replied", "interested", "not_interested", "disqualified"];

export default function LeadDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data, loading, error, reload } = useApi<Detail>(`/api/leads/${id}`);
  const [edit, setEdit] = useState<Partial<Lead> | null>(null);
  const [busy, setBusy] = useState("");
  const [assocOpen, setAssocOpen] = useState(false);
  const [tab, setTab] = useState<"verify" | "classify" | "outreach" | "activity" | null>(null);

  if (error) return <Notice tone="bad">{error}</Notice>;
  if (loading || !data) return <div className="space-y-3"><Skeleton className="h-8 w-72" /><Skeleton className="h-64" /></div>;

  const { lead, verifications, classifications, messages, products, activity } = data;
  const latestClass = classifications[classifications.length - 1];
  const latestVer = verifications[verifications.length - 1];
  // Default tab: pending classifications first, then verification history.
  const activeTab = tab ?? (classifications.some((c) => c.status === "pending") ? "classify" : verifications.length ? "verify" : classifications.length ? "classify" : "verify");

  const save = async () => {
    if (!edit) return;
    setBusy("save");
    try {
      await api(`/api/leads/${id}`, { method: "PUT", body: edit });
      toast("ok", "Lead updated");
      setEdit(null);
      reload();
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const validate = async () => {
    setBusy("validate");
    try {
      const res = await api<{ results: { status: string }[] }>("/api/verification", { body: { leadIds: [id] } });
      toast("ok", `Verification result: ${res.results[0]?.status || "n/a"}`);
      reload();
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const classify = async () => {
    setBusy("classify");
    try {
      const res = await api<{ classification: Classification; fallbackReason?: string }>(`/api/leads/${id}/classification`, { method: "POST", body: {} });
      toast("ok", res.fallbackReason ? `Classified via rules fallback: ${res.classification.buyerType}` : `Classified: ${res.classification.buyerType}`);
      reload();
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const review = async (classificationId: string, status: "approved" | "overridden", overrideType?: string) => {
    setBusy(classificationId);
    try {
      await api(`/api/classification/${classificationId}/review`, { body: { status, overrideType } });
      toast("ok", status === "approved" ? "Classification approved" : "Classification overridden");
      reload();
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const remove = async () => {
    if (!confirm("Delete this lead permanently?")) return;
    setBusy("delete");
    try {
      await api(`/api/leads/${id}`, { method: "DELETE" });
      toast("ok", "Lead deleted");
      router.push("/buyers");
    } catch (e) {
      toast("bad", (e as Error).message);
    }
  };

  const v = edit ?? {};
  const field = (k: keyof Lead, label: string, type = "text") => (
    <TextField
      label={label}
      type={type}
      value={(v[k] as string) ?? (lead[k] as string) ?? ""}
      onChange={(e) => setEdit({ ...edit, [k]: e.target.value })}
    />
  );

  return (
    <div>
      <button onClick={() => router.push("/buyers")} className="mb-3 flex items-center gap-1 text-xs text-[var(--color-muted)] hover:text-[var(--color-ink)]">
        <ArrowLeft className="size-3.5" /> Back to buyers
      </button>

      <PageHeader
        title={<span className="flex items-center gap-2">{lead.companyName || lead.email || "Lead"} {lead.isDemo && <DemoBadge />}</span> as unknown as string}
        subtitle={`${lead.origin === "demo" ? "Demo record" : lead.origin === "imported" ? "Imported record" : "Manually captured"} · discovered ${fmtDate(lead.discoveredAt)}`}
        action={
          <div className="flex flex-wrap gap-2">
            <Button onClick={validate} loading={busy === "validate"}><MailCheck className="size-4" /> Verify email</Button>
            <Button onClick={classify} loading={busy === "classify"}><BrainCircuit className="size-4" /> Classify</Button>
            <Button variant="primary" onClick={() => (edit ? save() : setEdit({}))} loading={busy === "save"}>
              {edit ? <><Save className="size-4" /> Save</> : "Edit"}
            </Button>
            <Button variant="danger" onClick={remove} loading={busy === "delete"}><Trash2 className="size-4" /></Button>
          </div>
        }
      />

      {edit && <div className="mb-4"><Notice tone="info">Editing — press Save to apply changes, or Edit again to cancel.</Notice></div>}

          <Card>
            <CardHeader title="Company & contact details" action={<Badge value={lead.status} />} />
            <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3">
              {edit ? (
                <>
                  {field("companyName", "Company")}
                  {field("contactName", "Contact")}
                  {field("jobTitle", "Job title")}
                  {field("email", "Email", "email")}
                  {field("phone", "Phone")}
                  {field("website", "Website")}
                  {field("city", "City")}
                  {field("state", "State")}
                  {field("country", "Country")}
                  {field("productInterest", "Product interest")}
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-[var(--color-muted)]">Buyer category</span>
                    <select
                      value={(v.buyerCategory as string) ?? lead.buyerCategory ?? ""}
                      onChange={(e) => setEdit({ ...edit, buyerCategory: e.target.value })}
                      className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm"
                    >
                      {["", "Importer", "Wholesaler", "Distributor", "Retailer", "Retail Chain", "Sourcing Company", "Import-Export", "Consumer", "Other"].map((c) => <option key={c} value={c}>{c || "— select —"}</option>)}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-[var(--color-muted)]">Pipeline status</span>
                    <select
                      value={(v.status as string) ?? lead.status}
                      onChange={(e) => setEdit({ ...edit, status: e.target.value })}
                      className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm"
                    >
                      {STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, " ")}</option>)}
                    </select>
                  </label>
                  <TextArea label="Notes" rows={3} className="col-span-2 sm:col-span-3" value={(v.notes as string) ?? lead.notes ?? ""} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} />
                </>
              ) : (
                <>
                  <Detail label="Contact" value={lead.contactName} sub={lead.jobTitle} />
                  <Detail label="Email" value={lead.email} />
                  <Detail label="Phone" value={lead.phone} />
                  <Detail label="Website" value={lead.website} isLink />
                  <Detail label="Location" value={[lead.city, lead.state, lead.country].filter(Boolean).join(", ")} />
                  <Detail label="Product interest" value={lead.productInterest} />
                  <Detail label="Buyer category" value={lead.buyerCategory} />
                  <Detail label="Source" value={lead.sourcePlatform} sub={lead.sourceUrl || undefined} isLink={!!lead.sourceUrl} />
                  <Detail label="Origin" value={lead.origin} />
                </>
              )}
            </div>
            {!edit && lead.notes && (
              <div className="border-t border-[var(--color-border)] px-4 py-3">
                <p className="mb-1 text-xs font-medium text-[var(--color-muted)]">Research notes</p>
                <p className="whitespace-pre-wrap text-sm">{lead.notes}</p>
              </div>
            )}
          </Card>

          
      <div className="mt-4">
        <SegmentTabs
          value={activeTab}
          onChange={setTab}
          items={[
            { value: "verify", label: "Email verification", count: verifications.length },
            { value: "classify", label: "Classification", count: classifications.length },
            { value: "outreach", label: "Outreach & products", count: messages.length },
            { value: "activity", label: "Activity", count: activity.length },
          ]}
        />
      </div>

      {activeTab === "verify" && <Card>
            <CardHeader
              title="Email validation history"
              subtitle={latestVer ? `Latest: ${latestVer.status} via ${latestVer.provider} (${latestVer.level.replace(/_/g, " ")})` : "Never verified"}
              action={<Badge value={latestVer?.status || "pending"} />}
            />
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[var(--color-border)] text-left text-[var(--color-muted)]">
                    <th className="px-4 py-2 font-medium">Email</th>
                    <th className="px-4 py-2 font-medium">Status</th>
                    <th className="px-4 py-2 font-medium">Provider</th>
                    <th className="px-4 py-2 font-medium">Level</th>
                    <th className="px-4 py-2 font-medium">When</th>
                  </tr>
                </thead>
                <tbody>
                  {verifications.map((v2) => (
                    <tr key={v2.id} className="border-b border-[var(--color-border)]/60 last:border-0">
                      <td className="px-4 py-2">{v2.email}</td>
                      <td className="px-4 py-2"><Badge value={v2.status} /></td>
                      <td className="px-4 py-2 text-[var(--color-muted)]">{v2.provider}</td>
                      <td className="px-4 py-2 text-[var(--color-muted)]">{v2.level.replace(/_/g, " ")}</td>
                      <td className="px-4 py-2 text-[var(--color-muted)]">{fmtDateTime(v2.verifiedAt)}</td>
                    </tr>
                  ))}
                  {!verifications.length && <tr><td colSpan={5} className="px-4 py-4 text-center text-[var(--color-muted)]">No verification runs yet.</td></tr>}
                </tbody>
              </table>
            </div>
            {latestVer && latestVer.level === "domain_level_only" && (
              <div className="border-t border-[var(--color-border)] px-4 py-2">
                <p className="text-[11px] text-[var(--color-warn)]">⚠ Domain-level only — the mailbox itself is NOT verified without a configured verification provider.</p>
              </div>
            )}
          </Card>}

      {activeTab === "classify" && <Card>
            <CardHeader title="AI classification" subtitle="Gemini when configured; clearly-labelled rules fallback otherwise" />
            <div className="space-y-3 p-4">
              {!classifications.length && <EmptyState title="Not classified yet" text="Press Classify to run Gemini (or the labelled rules-based fallback)." />}
              {classifications.slice().reverse().map((c, idx) => (
                <div key={c.id} className={clsx("rounded-lg border p-3", idx === 0 ? "border-[var(--color-accent)]/40" : "border-[var(--color-border)]")}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge value={c.buyerType} />
                    <Badge value={c.provider} />
                    <span className="text-xs text-[var(--color-muted)]">confidence {Math.round(Number(c.confidence) * 100)}%</span>
                    <Badge value={c.status} />
                    {idx === 0 && <span className="ml-auto text-[10px] font-semibold uppercase tracking-wide text-[var(--color-accent)]">latest</span>}
                  </div>
                  {c.reasoning && <p className="mt-2 text-xs leading-relaxed">{c.reasoning}</p>}
                  {!!c.signals?.length && (
                    <ul className="mt-2 flex flex-wrap gap-1.5">
                      {c.signals.map((s, i) => (
                        <li key={i} className="rounded-full bg-[var(--color-surface-2)] px-2 py-0.5 text-[10px] text-[var(--color-muted)]">{s}</li>
                      ))}
                    </ul>
                  )}
                  <div className="mt-2 flex items-center justify-between">
                    <span className="text-[11px] text-[var(--color-muted)]">{c.recommendation} · {fmtDateTime(c.createdAt)}</span>
                    {c.status === "pending" && (
                      <div className="flex gap-1.5">
                        <Button size="sm" variant="primary" loading={busy === c.id} onClick={() => review(c.id, "approved")}>
                          <CheckCircle2 className="size-3.5" /> Approve
                        </Button>
                        <OverrideButton loading={busy === c.id} onOverride={(t) => review(c.id, "overridden", t)} />
                      </div>
                    )}
                    {c.status === "overridden" && c.overrideType && (
                      <span className="text-[11px] text-[var(--color-muted)]">Overridden to <b>{c.overrideType}</b></span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Card>}

      {activeTab === "outreach" && (
        <div className="space-y-4">
          <Card>
            <CardHeader title="Associated products" action={<Button size="sm" onClick={() => setAssocOpen(true)}>Associate</Button>} />
            <div className="p-3">
              {!products.length && <p className="text-xs text-[var(--color-muted)]">No products associated yet.</p>}
              {products.map((p) => (
                <div key={p.product.id} className="flex items-center justify-between border-b border-[var(--color-border)]/60 py-2 text-sm last:border-0">
                  <LinkButton href={`/products`} variant="secondary">{p.product.name}</LinkButton>
                  <span className="text-[10px] text-[var(--color-muted)]">{fmtDate(p.createdAt)}</span>
                </div>
              ))}
            </div>
          </Card>
          <Card>
            <CardHeader title="Outreach history" subtitle="Messages to this contact" />
            <div className="p-3">
              {!messages.length && <p className="text-xs text-[var(--color-muted)]">No outreach yet.</p>}
              <div className="space-y-2">
                {messages.map((m) => (
                  <div key={m.id} className="rounded-lg border border-[var(--color-border)] p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-medium">{m.subject}</p>
                      <Badge value={m.status === "replied" ? "replied" : m.status} />
                    </div>
                    <p className="mt-1 text-[10px] text-[var(--color-muted)]">
                      {m.provider || "no provider"} · {m.sentAt ? `sent ${fmtDateTime(m.sentAt)}` : `drafted ${fmtDateTime(m.createdAt)}`}
                      {m.repliedAt && ` · replied ${fmtDateTime(m.repliedAt)}`}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        </div>
      )}

      {activeTab === "activity" && <Card>
            <CardHeader title="Activity timeline" />
            <div className="max-h-72 space-y-2 overflow-y-auto p-3">
              {!activity.length && <p className="text-xs text-[var(--color-muted)]">No activity recorded.</p>}
              {activity.map((a) => (
                <div key={a.id} className="flex gap-2 text-xs">
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[var(--color-accent)]" />
                  <div>
                    <p>{a.message}</p>
                    <p className="text-[10px] text-[var(--color-muted)]">{a.kind} · {fmtDateTime(a.createdAt)}</p>
                  </div>
                </div>
              ))}
            </div>
          </Card>}

      <AssociateModal open={assocOpen} onClose={() => setAssocOpen(false)} leadId={id} onDone={reload} />
    </div>
  );
}

function Detail({ label, value, sub, isLink }: { label: string; value: string | null; sub?: string | null; isLink?: boolean }) {
  return (
    <div>
      <p className="text-[11px] font-medium text-[var(--color-muted)]">{label}</p>
      {value ? (
        isLink ? (
          <a href={value.startsWith("http") ? value : `https://${value}`} target="_blank" rel="noopener noreferrer" className="block truncate text-sm text-[var(--color-accent)] hover:underline">
            {value}
          </a>
        ) : (
          <p className="truncate text-sm">{value}</p>
        )
      ) : (
        <p className="text-sm text-[var(--color-muted)]">—</p>
      )}
      {sub && <p className="truncate text-[11px] text-[var(--color-muted)]">{sub}</p>}
    </div>
  );
}

function OverrideButton({ onOverride, loading }: { onOverride: (t: string) => void; loading: boolean }) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState("INDIVIDUAL");
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)} loading={loading}><ShieldAlert className="size-3.5" /> Override</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Manual override" width="max-w-sm">
        <p className="mb-3 text-xs text-[var(--color-muted)]">AI never has the final word — record your own judgement.</p>
        <SelectField label="Your classification" value={type} onChange={(e) => setType(e.target.value)}>
          {["B2B", "POTENTIAL_BUSINESS", "INDIVIDUAL", "UNCERTAIN"].map((t) => <option key={t} value={t}>{t.replace(/_/g, " ")}</option>)}
        </SelectField>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="primary" onClick={() => { onOverride(type); setOpen(false); }}>Apply override</Button>
        </div>
      </Modal>
    </>
  );
}

function AssociateModal({ open, onClose, leadId, onDone }: { open: boolean; onClose: () => void; leadId: string; onDone: () => void }) {
  const { data } = useApi<{ items: { id: string; name: string }[] }>(open ? "/api/products" : null);
  const [busy, setBusy] = useState(false);

  const associate = async (productId: string) => {
    setBusy(true);
    try {
      await api(`/api/leads/${leadId}/products`, { body: { productId, associate: true } });
      toast("ok", "Product associated");
      onDone();
      onClose();
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Associate a product">
      {!data?.items.length ? (
        <EmptyState title="No products yet" text="Add products and catalogue PDFs first." action={<LinkButton href="/products" variant="primary">Go to Products</LinkButton>} />
      ) : (
        <div className="space-y-2">
          {data.items.map((p) => (
            <button
              key={p.id}
              disabled={busy}
              onClick={() => associate(p.id)}
              className="flex w-full items-center justify-between rounded-lg border border-[var(--color-border)] px-3 py-2.5 text-left text-sm hover:border-[var(--color-accent)] hover:bg-[var(--color-accent-soft)]"
            >
              {p.name}
              <span className="text-xs text-[var(--color-muted)]">Associate →</span>
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}
