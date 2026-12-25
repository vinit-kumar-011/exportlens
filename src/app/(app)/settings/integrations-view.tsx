"use client";
import { Plug, ExternalLink } from "lucide-react";
import { useApi, api, toast } from "@/lib/client";
import { useState } from "react";
import { Card, CardHeader, Badge, PageHeader, Notice, EmptyState, Skeleton, Button } from "@/components/ui";

type Item = {
  kind: string; provider: string; label: string; env: string[];
  configured: boolean; testable?: boolean; status: string; note: string;
  lastSuccessAt: string | null; lastError: string | null;
};

export default function IntegrationsPage({ embedded = false }: { embedded?: boolean }) {
  const { data, loading, error, reload } = useApi<{ items: Item[] }>("/api/integrations");
  const [testing, setTesting] = useState("");

  const testConnection = async (item: Item) => {
    const key = `${item.kind}:${item.provider}`;
    setTesting(key);
    try {
      const res = await api<{ ok: boolean; error: string | null }>("/api/integrations", {
        body: { kind: item.kind, provider: item.provider },
      });
      toast(res.ok ? "ok" : "bad", res.ok ? `${item.label}: connection succeeded` : `${item.label}: ${res.error || "connection failed"}`);
      reload();
    } catch (e) {
      toast("bad", (e as Error).message);
    } finally {
      setTesting("");
    }
  };

  const grouped = (data?.items || []).reduce<Record<string, Item[]>>((acc, i) => {
    (acc[i.kind] = acc[i.kind] || []).push(i);
    return acc;
  }, {});

  return (
    <div>
      {!embedded && (
        <PageHeader
          title="Integrations"
          subtitle="Provider status is read from server-side environment variables — secrets are never exposed to the browser."
        />
      )}

      <div className="mb-4">
        <Notice tone="info">
          Configure credentials in <code>.env</code> (see <code>.env.example</code>) and restart the server. A provider
          only shows “connected” after a successful live connection test — credentials that are merely present show
          as “not tested”. Nothing is ever faked.
        </Notice>
      </div>

      {error && <Notice tone="bad">{error}</Notice>}
      {loading && <div className="grid gap-4 md:grid-cols-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-40" />)}</div>}

      {!loading && !data?.items.length && (
        <Card><EmptyState icon={<Plug className="size-5" />} title="No providers" /></Card>
      )}

      {Object.entries(grouped).map(([kind, items]) => (
        <div key={kind} className="mb-5">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--color-muted)]">{kind}</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {items.map((item) => (
              <Card key={item.provider}>
                <CardHeader
                  title={item.label}
                  subtitle={<Badge value={item.status} />}
                />
                <div className="space-y-2 p-4 text-sm">
                  <p className="text-xs text-[var(--color-muted)]">{item.note}</p>
                  {!!item.env.length && (
                    <div className="flex flex-wrap gap-1.5">
                      {item.env.map((e) => (
                        <code key={e} className="rounded bg-[var(--color-surface-2)] px-1.5 py-0.5 text-[10px]">{e}</code>
                      ))}
                    </div>
                  )}
                  {item.lastSuccessAt && <p className="text-[11px] text-[var(--color-accent)]">Last success: {new Date(item.lastSuccessAt).toLocaleString()}</p>}
                  {item.lastError && <p className="text-[11px] text-[var(--color-danger)]">Last error: {item.lastError}</p>}
                  {item.configured && item.testable !== false && (
                    <Button size="sm" onClick={() => testConnection(item)} loading={testing === `${item.kind}:${item.provider}`}>
                      Test connection
                    </Button>
                  )}
                  {!item.configured && (
                    <a
                      href="https://aistudio.google.com/app/apikey"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-[var(--color-accent)] hover:underline"
                    >
                      Setup guide <ExternalLink className="size-3" />
                    </a>
                  )}
                </div>
              </Card>
            ))}
          </div>
        </div>
      ))}

      <Card>
        <CardHeader title="What works without any credentials" />
        <ul className="list-inside list-disc space-y-1 p-4 text-sm text-[var(--color-muted)]">
          <li>Registration, workspaces, lead CRUD, CSV import, duplicate detection</li>
          <li>Email syntax + DNS/MX verification (labelled domain_level_only)</li>
          <li>Rules-based classification fallback (clearly labelled, confidence-capped)</li>
          <li>Manual discovery research workspace with generated source links</li>
          <li>Demo dataset, products & catalogue storage, drafts, campaigns, reports</li>
        </ul>
      </Card>
    </div>
  );
}
