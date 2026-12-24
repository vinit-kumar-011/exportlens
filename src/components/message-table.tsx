"use client";
import { useState } from "react";
import { CornerDownLeft, Eye, Paperclip, Send, Trash2 } from "lucide-react";
import { api, fmtDateTime, useApi } from "@/lib/client";
import { Badge, Button, EmptyState, Modal, Notice, Skeleton, Td, TextArea, TextField, Th, useUi } from "@/components/ui";

export type Msg = {
  id: string; companyName: string; contactName: string | null; toEmail: string; subject: string; body: string; status: string; deliveryStatus: string;
  provider: string | null; error: string | null; sentAt: string | null; repliedAt: string | null; createdAt: string; productName: string | null; attempts: number; campaignId: string | null;
};
type Preview = { message: Msg; finalBody: string; blockers: string[]; canSend: boolean; provider: string | null; attachment: { id: string; filename: string } | null };

const DELIVERY: Record<string, string> = { accepted: "Accepted by provider (delivery not confirmed)", manual_unconfirmed: "Sent outside app (unconfirmed)", delivered: "Delivered", bounced: "Bounced", failed: "Failed", not_sent: "Not sent" };

export function MessageTable({ messages, onChange }: { messages: Msg[]; onChange: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const { toast, confirm } = useUi();
  const act = async (id: string, action: "log_reply") => { try { await api(`/api/messages/${id}`, { body: { action } }); toast("success", "Reply logged"); onChange(); } catch (e) { toast("error", (e as Error).message); } };
  const del = async (m: Msg) => { if (!(await confirm({ title: "Delete this draft?", message: `Draft to ${m.toEmail}`, confirmLabel: "Delete", danger: true }))) return; try { await api(`/api/messages/${m.id}`, { method: "DELETE" }); onChange(); } catch (e) { toast("error", (e as Error).message); } };
  if (!messages.length) return <EmptyState title="No messages yet" text="Saved drafts and sent emails appear here with their delivery status." />;
  return (
    <>
      <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b"><Th>Recipient</Th><Th>Subject</Th><Th>Status</Th><Th>Delivery</Th><Th>When</Th><Th /></tr></thead>
        <tbody>{messages.map((m) => (
          <tr key={m.id} className="border-b last:border-0 hover:bg-surface-2/60">
            <Td><p className="font-medium">{m.companyName}</p><p className="text-xs text-muted">{m.toEmail}</p></Td>
            <Td className="max-w-xs truncate">{m.subject}</Td>
            <Td><div className="flex flex-wrap gap-1"><Badge tone={m.status === "sent" ? "ok" : m.status === "failed" ? "bad" : "neutral"}>{m.status}</Badge>{m.repliedAt && <Badge tone="accent">Replied</Badge>}</div></Td>
            <Td className="max-w-[220px] text-xs text-muted">{m.status === "sent" ? DELIVERY[m.deliveryStatus] ?? m.deliveryStatus : m.error ? <span className="text-bad">{m.error}</span> : "—"}</Td>
            <Td className="whitespace-nowrap text-xs text-muted">{fmtDateTime(m.sentAt ?? m.createdAt)}</Td>
            <Td><div className="flex justify-end gap-1">
              <Button size="sm" onClick={() => setOpen(m.id)}><Eye className="size-3.5" />{m.status === "sent" ? "View" : "Review"}</Button>
              {m.status === "sent" && !m.repliedAt && <Button size="sm" variant="ghost" onClick={() => act(m.id, "log_reply")} title="Log that the recipient replied"><CornerDownLeft className="size-3.5" />Log reply</Button>}
              {m.status !== "sent" && <Button size="sm" variant="ghost" aria-label="Delete draft" onClick={() => del(m)}><Trash2 className="size-3.5 text-bad" /></Button>}
            </div></Td>
          </tr>))}</tbody></table></div>
      {open && <ReviewModal id={open} onClose={() => setOpen(null)} onChange={onChange} />}
    </>
  );
}

export function ReviewModal({ id, onClose, onChange }: { id: string; onClose: () => void; onChange: () => void }) {
  const { toast, confirm } = useUi();
  const { data, loading, reload } = useApi<Preview>(`/api/messages/${id}`);
  const [edit, setEdit] = useState<{ subject: string; body: string } | null>(null);
  const [approved, setApproved] = useState(false);
  const [busy, setBusy] = useState("");
  const m = data?.message;
  const draft = m && m.status !== "sent";
  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => { setBusy(key); try { await fn(); toast("success", ok); setEdit(null); reload(); onChange(); } catch (e) { toast("error", (e as Error).message); reload(); } finally { setBusy(""); } };
  const save = () => run("save", () => api(`/api/messages/${id}`, { method: "PATCH", body: edit }), "Draft updated");
  const send = async () => {
    if (!(await confirm({ title: "Send this email now?", message: `To ${m!.toEmail}. The email includes your sender identification and an unsubscribe link. This cannot be undone.`, confirmLabel: "Send email" }))) return;
    await run("send", () => api(`/api/messages/${id}`, { body: { action: "send", approved: true } }), "Email accepted by the provider");
  };
  const manual = async () => {
    if (!(await confirm({ title: "Mark as sent manually?", message: "Use this only if you sent this email yourself outside the app. Delivery will be recorded as unconfirmed.", confirmLabel: "Mark as sent" }))) return;
    await run("manual", () => api(`/api/messages/${id}`, { body: { action: "mark_sent" } }), "Marked as sent (delivery unconfirmed)");
  };
  return (
    <Modal open onClose={onClose} title={m?.status === "sent" ? "Sent message" : "Review draft"} size="lg"
      footer={draft ? <>
        <label className="mr-auto flex items-center gap-2 text-sm"><input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} />I have reviewed and approve sending this email</label>
        <Button onClick={manual} loading={busy === "manual"}>Mark as sent manually</Button>
        <Button variant="primary" disabled={!approved || !data?.canSend || !!edit} loading={busy === "send"} onClick={send}><Send className="size-4" />Send</Button></> : <Button onClick={onClose}>Close</Button>}>
      {loading || !data || !m ? <Skeleton className="h-48" /> : (
        <div className="space-y-3">
          {draft && data.blockers.length > 0 && <Notice tone="warn" title="Sending is currently blocked"><ul className="list-disc pl-4">{data.blockers.map((b) => <li key={b}>{b}</li>)}</ul></Notice>}
          {m.status === "failed" && m.error && <Notice tone="bad" title="Last send failed">{m.error}</Notice>}
          <div className="grid gap-2 text-sm sm:grid-cols-2"><p><span className="text-muted">To:</span> {m.companyName} &lt;{m.toEmail}&gt;</p><p><span className="text-muted">Provider:</span> {data.provider ?? "none configured"}</p></div>
          {data.attachment ? <p className="flex items-center gap-1.5 text-sm"><Paperclip className="size-4 text-muted" /><a className="text-accent hover:underline" href={`/api/files/${data.attachment.id}`} target="_blank" rel="noopener noreferrer">{data.attachment.filename}</a></p> : <p className="text-xs text-muted">No catalogue PDF attached (select a product that has a PDF uploaded).</p>}
          {edit ? (
            <>
              <TextField label="Subject" value={edit.subject} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} />
              <TextArea label="Body" rows={12} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
              <div className="flex gap-2"><Button variant="primary" onClick={save} loading={busy === "save"}>Save changes</Button><Button onClick={() => setEdit(null)}>Cancel</Button></div>
            </>
          ) : (
            <div className="rounded-lg border bg-surface-2/40 p-4"><p className="text-sm font-semibold">{m.subject}</p><pre className="mt-3 whitespace-pre-wrap font-sans text-sm">{data.finalBody}</pre>
              {draft && <Button size="sm" className="mt-3" onClick={() => setEdit({ subject: m.subject, body: m.body })}>Edit subject / body</Button>}</div>
          )}
          <p className="text-xs text-muted">The sender identification and unsubscribe footer shown above are appended automatically to every email.</p>
        </div>
      )}
    </Modal>
  );
}
