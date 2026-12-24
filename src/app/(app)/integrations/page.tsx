"use client";
import { useState } from "react";
import { CheckCircle2, CircleDashed, PlugZap } from "lucide-react";
import { api, fmtDateTime, useApi } from "@/lib/client";
import { Badge, Button, Card, CardHeader, ErrorState, Notice, PageHeader, Skeleton, useUi } from "@/components/ui";

type P = { key: string; name: string; category: string; envVars: string[]; configured: boolean; implemented: boolean; mode: string; description: string; testable: boolean; lastSuccessAt: string | null; lastTestedAt: string | null; lastError: string | null; active?: boolean };

export default function Integrations() {
  const { toast } = useUi();
  const { data, error, reload } = useApi<P[]>("/api/integrations");
  const [busy, setBusy] = useState("");
  const test = async (key: string) => {
    setBusy(key);
    try { const r = await api<{ message: string }>("/api/integrations", { body: { key } }); toast("success", r.message); } catch (e) { toast("error", (e as Error).message); } finally { setBusy(""); reload(); }
  };
  const cats = [...new Set(data?.map((d) => d.category))];
  return (
    <div>
      <PageHeader title="Integrations" subtitle="Provider status and configuration. Credentials live in server environment variables – they are never stored in the database or exposed to the browser." />
      <div className="mb-4"><Notice title="Honest connectivity">A provider shows “Connected” only when its credentials are present. Last-success timestamps come from real calls. See <code>.env.example</code> for variable names.</Notice></div>
      {error ? <ErrorState message={error} onRetry={reload} /> : !data ? <Skeleton className="h-96" /> : cats.map((c) => (
        <Card key={c} className="mb-4"><CardHeader title={c} />
          <ul className="divide-y">{data.filter((d) => d.category === c).map((p) => (
            <li key={p.key} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0 max-w-2xl">
                <div className="flex flex-wrap items-center gap-2">{p.configured ? <CheckCircle2 className="size-4 text-ok" /> : <CircleDashed className="size-4 text-muted" />}<span className="font-medium">{p.name}</span>
                  <Badge tone={p.configured ? "ok" : p.implemented ? "warn" : "neutral"}>{p.configured ? "Connected" : "Not connected"}</Badge>{p.active && <Badge tone="accent">Active sender</Badge>}</div>
                <p className="mt-1 text-xs text-muted">{p.mode}. {p.description}</p>
                {p.envVars.length > 0 && <p className="mt-1 text-xs"><span className="text-muted">Environment: </span><code className="text-[11px]">{p.envVars.join("  ")}</code></p>}
                <p className="mt-1 text-xs text-muted">Last successful operation: {p.lastSuccessAt ? fmtDateTime(p.lastSuccessAt) : "never"}{p.lastTestedAt ? ` · last attempt ${fmtDateTime(p.lastTestedAt)}` : ""}</p>
                {p.lastError && <p className="mt-1 text-xs text-bad">Last error: {p.lastError}</p>}
              </div>
              {p.testable && <Button size="sm" loading={busy === p.key} disabled={!p.configured} onClick={() => test(p.key)} title={p.configured ? undefined : "Configure credentials first"}><PlugZap className="size-3.5" />Test connection</Button>}
            </li>))}</ul></Card>
      ))}
    </div>
  );
}
