"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Save, Trash2 } from "lucide-react";
import { api, useApi, toast, fmtDate } from "@/lib/client";
import { Card, CardHeader, Button, TextField, Notice, PageHeader, Badge, Skeleton, SegmentTabs } from "@/components/ui";
import IntegrationsView from "./integrations-view";

type Account = {
  user: { name: string; email: string; createdAt: string };
  workspace: { id: string; name: string; senderName: string | null; senderEmail: string | null };
};

export default function SettingsPage() {
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<"account" | "integrations">(
    searchParams.get("tab") === "integrations" ? "integrations" : "account",
  );
  const { data, loading, reload } = useApi<Account>("/api/account");
  const suppression = useApi<{ items: { id: string; email: string; reason: string; createdAt: string }[] }>("/api/suppression");
  const [f, setF] = useState({ name: "", workspaceName: "", senderName: "", senderEmail: "", currentPassword: "", newPassword: "" });
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [demoMsg, setDemoMsg] = useState("");

  // Seed the form from the fetched account once (render-phase adjustment).
  const [seededAccount, setSeededAccount] = useState<Account | null>(null);
  if (data && data !== seededAccount) {
    setSeededAccount(data);
    setF((prev) => ({
      ...prev,
      name: data.user.name,
      workspaceName: data.workspace.name,
      senderName: data.workspace.senderName || "",
      senderEmail: data.workspace.senderEmail || "",
    }));
  }

  const save = async () => {
    setBusy("save");
    setMsg("");
    try {
      const body: Record<string, unknown> = {
        name: f.name,
        workspaceName: f.workspaceName,
        senderName: f.senderName,
        senderEmail: f.senderEmail,
      };
      if (f.newPassword) {
        body.currentPassword = f.currentPassword;
        body.newPassword = f.newPassword;
      }
      await api("/api/account", { method: "PUT", body });
      setMsg("Settings saved.");
      setF((p) => ({ ...p, currentPassword: "", newPassword: "" }));
      reload();
      toast("ok", "Settings saved");
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const resetDemo = async () => {
    if (!confirm("Remove all DEMO prospects from this workspace?")) return;
    setBusy("demo");
    try {
      const res = await api<{ deleted: number }>("/api/demo", { method: "DELETE" });
      setDemoMsg(`Removed ${res.deleted} demo record(s).`);
      toast("ok", `Removed ${res.deleted} demo record(s)`);
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const loadDemo = async () => {
    setBusy("demo");
    try {
      const res = await api<{ created: number; alreadyLoaded: boolean }>("/api/demo", { method: "POST", body: {} });
      setDemoMsg(res.alreadyLoaded ? "Demo data was already loaded." : `Loaded ${res.created} demo prospects.`);
      toast("ok", res.alreadyLoaded ? "Already loaded" : `Loaded ${res.created} demo prospects`);
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setBusy("");
    }
  };

  if (loading || !data) return <div className="space-y-3"><Skeleton className="h-8 w-64" /><Skeleton className="h-72" /></div>;

  return (
    <div>
      <PageHeader title="Settings" subtitle="Account, workspace, integrations and safety controls." />

      <SegmentTabs
        value={tab}
        onChange={setTab}
        items={[
          { value: "account", label: "Account & workspace" },
          { value: "integrations", label: "Integrations" },
        ]}
      />

      {tab === "account" ? (
      <div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Account" subtitle={`Member since ${fmtDate(data.user.createdAt)}`} />
          <div className="space-y-3 p-4">
            <TextField label="Your name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            <TextField label="Email" value={data.user.email} disabled hint="Login email cannot be changed in this assessment build." />
            <div className="border-t border-[var(--color-border)] pt-3">
              <p className="mb-2 text-xs font-semibold text-[var(--color-muted)]">Change password</p>
              <div className="grid grid-cols-2 gap-3">
                <TextField label="Current password" type="password" value={f.currentPassword} onChange={(e) => setF({ ...f, currentPassword: e.target.value })} autoComplete="current-password" />
                <TextField label="New password (min 8)" type="password" value={f.newPassword} onChange={(e) => setF({ ...f, newPassword: e.target.value })} autoComplete="new-password" />
              </div>
            </div>
            {msg && <Notice tone="ok">{msg}</Notice>}
            <Button variant="primary" onClick={save} loading={busy === "save"}><Save className="size-4" /> Save changes</Button>
          </div>
        </Card>

        <Card>
          <CardHeader title="Workspace" subtitle="Used for sender identity and unsubscribe links" />
          <div className="space-y-3 p-4">
            <TextField label="Workspace name" value={f.workspaceName} onChange={(e) => setF({ ...f, workspaceName: e.target.value })} />
            <TextField label="Sender name (outreach)" value={f.senderName} onChange={(e) => setF({ ...f, senderName: e.target.value })} placeholder="Ramesh Kumar" />
            <TextField label="Sender email (outreach)" type="email" value={f.senderEmail} onChange={(e) => setF({ ...f, senderEmail: e.target.value })} placeholder="sales@yourcompany.com" />
            <div className="rounded-lg bg-[var(--color-surface-2)] p-3 text-[11px] text-[var(--color-muted)]">
              Workspace ID: <code>{data.workspace.id}</code>
              <br />Every query in the app is scoped to this workspace — other users cannot read your leads or files.
            </div>
            <Button variant="primary" onClick={save} loading={busy === "save"}><Save className="size-4" /> Save changes</Button>
          </div>
        </Card>

        <Card>
          <CardHeader title="Demonstration data" subtitle="Synthetic prospects on reserved .example domains, always DEMO-labelled" />
          <div className="space-y-3 p-4">
            {demoMsg && <Notice tone="info">{demoMsg}</Notice>}
            <div className="flex gap-2">
              <Button onClick={loadDemo} loading={busy === "demo"}>Load demo dataset (18)</Button>
              <Button variant="danger" onClick={resetDemo} loading={busy === "demo"}>
                <Trash2 className="size-4" /> Reset demo
              </Button>
            </div>
            <p className="text-xs text-[var(--color-muted)]">
              Demo records are stored with <code>isDemo=true</code>, shown with a DEMO badge, filterable in leads and
              reports, and never mixed silently with your own imports.
            </p>
          </div>
        </Card>

        <Card>
          <CardHeader title="Suppression list" subtitle="Addresses that must never be contacted" />
          <div className="max-h-64 overflow-y-auto">
            {suppression.loading && <div className="p-4"><Skeleton className="h-10" /></div>}
            {!suppression.loading && !suppression.data?.items.length && (
              <p className="px-4 py-4 text-xs text-[var(--color-muted)]">No suppressed addresses. Unsubscribes land here automatically.</p>
            )}
            {suppression.data?.items.map((s) => (
              <div key={s.id} className="flex items-center justify-between border-b border-[var(--color-border)]/60 px-4 py-2 text-sm last:border-0">
                <span className="truncate">{s.email}</span>
                <span className="flex items-center gap-2">
                  <Badge value={s.reason === "unsubscribe" ? "invalid" : "unknown"} className="capitalize" />
                  <button
                    className="text-xs text-[var(--color-danger)] hover:underline"
                    onClick={async () => {
                      try {
                        await api(`/api/suppression?id=${s.id}`, { method: "DELETE" });
                        suppression.reload();
                        toast("ok", "Removed from suppression");
                      } catch (e) { toast("bad", (e as Error).message); }
                    }}
                  >
                    remove
                  </button>
                </span>
              </div>
            ))}
          </div>
        </Card>
      </div>
      </div>
      ) : (
        <IntegrationsView embedded />
      )}
    </div>
  );
}
