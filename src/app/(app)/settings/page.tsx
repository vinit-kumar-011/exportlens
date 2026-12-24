"use client";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { api, fmtDate, useApi } from "@/lib/client";
import { Badge, Button, Card, CardHeader, Notice, PageHeader, Skeleton, TextArea, TextField, useUi } from "@/components/ui";

type Acct = { user: { name: string; email: string }; workspace: { name: string; exportCountry: string; senderName: string | null; senderCompany: string | null; senderAddress: string | null; replyToEmail: string | null } };
type Supp = { id: string; email: string; reason: string; createdAt: string };

export default function Settings() {
  const { data, reload } = useApi<Acct>("/api/account");
  if (!data) return <Skeleton className="h-96" />;
  return <SettingsForm data={data} reload={reload} />;
}

function SettingsForm({ data, reload }: { data: Acct; reload: () => void }) {
  const { toast, confirm } = useUi();
  const { data: supp, reload: reloadSupp } = useApi<Supp[]>("/api/suppression");
  const [f, setF] = useState({ name: data.user.name, workspaceName: data.workspace.name, exportCountry: data.workspace.exportCountry, senderName: data.workspace.senderName ?? "", senderCompany: data.workspace.senderCompany ?? "", senderAddress: data.workspace.senderAddress ?? "", replyToEmail: data.workspace.replyToEmail ?? "" });
  const [pw, setPw] = useState({ currentPassword: "", newPassword: "" });
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((s) => ({ ...s, [k]: e.target.value }));
  const go = async (key: string, fn: () => Promise<unknown>, ok: string) => { setBusy(key); try { await fn(); toast("success", ok); reload(); } catch (e) { toast("error", (e as Error).message); } finally { setBusy(""); } };
  const demo = async (reload_: boolean) => {
    const ok = await confirm({ title: reload_ ? "Reset demo data?" : "Remove demo data?", message: "Only records labelled DEMO are removed (including their history). Your real leads are untouched.", confirmLabel: reload_ ? "Reset" : "Remove", danger: true });
    if (ok) go("demo", () => api("/api/demo", { method: "DELETE", body: { reload: reload_ } }), reload_ ? "Demo data reset" : "Demo data removed");
  };
  return (
    <div>
      <PageHeader title="Settings" subtitle="Account, workspace, sender identity and suppression list." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader title="Profile & workspace" /><div className="space-y-3 p-4">
          <TextField label="Your name" value={f.name} onChange={set("name")} /><TextField label="Email" value={data.user.email} disabled /><TextField label="Workspace name" value={f.workspaceName} onChange={set("workspaceName")} /><TextField label="Exporting country" value={f.exportCountry} onChange={set("exportCountry")} />
          <Button variant="primary" loading={busy === "p"} onClick={() => go("p", () => api("/api/account", { method: "PATCH", body: { name: f.name, workspaceName: f.workspaceName, exportCountry: f.exportCountry } }), "Profile saved")}>Save profile</Button></div></Card>
        <Card><CardHeader title="Sender identity" subtitle="Required for sending – appears in every email footer (anti-spam compliance)" /><div className="space-y-3 p-4">
          <TextField label="Sender name" value={f.senderName} onChange={set("senderName")} hint="Used for {{sender_name}}" /><TextField label="Company name" value={f.senderCompany} onChange={set("senderCompany")} /><TextArea label="Business postal address" rows={2} value={f.senderAddress} onChange={set("senderAddress")} hint="Required by CAN-SPAM and similar laws" /><TextField label="Reply-to email" type="email" value={f.replyToEmail} onChange={set("replyToEmail")} />
          <Button variant="primary" loading={busy === "s"} onClick={() => go("s", () => api("/api/account", { method: "PATCH", body: { senderName: f.senderName, senderCompany: f.senderCompany, senderAddress: f.senderAddress, replyToEmail: f.replyToEmail } }), "Sender identity saved")}>Save sender identity</Button></div></Card>
        <Card><CardHeader title="Change password" /><div className="space-y-3 p-4"><TextField label="Current password" type="password" autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /><TextField label="New password" type="password" autoComplete="new-password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} hint="At least 8 characters" />
          <Button loading={busy === "w"} disabled={!pw.currentPassword || pw.newPassword.length < 8} onClick={() => go("w", async () => { await api("/api/account", { method: "PATCH", body: pw }); setPw({ currentPassword: "", newPassword: "" }); }, "Password changed")}>Update password</Button></div></Card>
        <Card><CardHeader title="Demonstration data" subtitle="Synthetic prospects, always labelled DEMO" /><div className="space-y-3 p-4">
          <Notice tone="warn">Demo records are fictional companies on reserved .example domains. They never mix silently with real data – filter by “Data origin” anywhere.</Notice>
          <div className="flex flex-wrap gap-2"><Button loading={busy === "d1"} onClick={() => go("d1", () => api("/api/demo", { method: "POST", body: {} }), "Demo data loaded")}>Load demo data</Button><Button onClick={() => demo(true)}>Reset &amp; reload demo</Button><Button variant="danger" onClick={() => demo(false)}>Remove demo data</Button></div></div></Card>
        <Card className="lg:col-span-2"><CardHeader title="Suppression list" subtitle="Addresses that will never be emailed (unsubscribes, bounces, manual blocks)" /><div className="p-4">
          <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); go("sup", async () => { await api("/api/suppression", { body: { email } }); setEmail(""); reloadSupp(); }, "Added to suppression list"); }}><input aria-label="Email to suppress" type="email" required className="input max-w-xs" placeholder="email@company.com" value={email} onChange={(e) => setEmail(e.target.value)} /><Button type="submit" loading={busy === "sup"}>Add</Button></form>
          {!supp?.length ? <p className="text-sm text-muted">No suppressed addresses.</p> : <ul className="divide-y rounded-lg border">{supp.map((s) => <li key={s.id} className="flex items-center justify-between px-3 py-2 text-sm"><span>{s.email} <Badge tone="warn">{s.reason}</Badge></span><span className="flex items-center gap-3 text-xs text-muted">{fmtDate(s.createdAt)}<button aria-label={`Remove ${s.email}`} onClick={async () => { if (await confirm({ title: `Remove ${s.email}?`, message: "Only do this if the recipient explicitly opted back in.", confirmLabel: "Remove", danger: true })) { await api("/api/suppression", { method: "DELETE", body: { id: s.id } }); reloadSupp(); } }}><Trash2 className="size-4 text-bad" /></button></span></li>)}</ul>}
        </div></Card>
      </div>
    </div>
  );
}
