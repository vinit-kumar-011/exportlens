"use client";
import { useState } from "react";
import { ExternalLink, Search, Sparkles, History, Save } from "lucide-react";
import { api, useApi, toast, timeAgo } from "@/lib/client";
import { Card, CardHeader, Button, TextField, SelectField, Notice, EmptyState, PageHeader, Badge, Skeleton, SegmentTabs, AdvancedSection } from "@/components/ui";

type Link = { label: string; url: string };
type Result = {
  companyName: string; contactName?: string; website?: string; email?: string;
  city?: string; state?: string; country?: string; sourceUrl?: string; notes?: string;
};

type SearchResponse = {
  links?: Link[];
  results?: Result[];
  savedCount?: number;
  result?: { provider: string; status: string; message: string; results: Result[]; links?: Link[] };
  search?: { id: string };
};

const PROVIDERS = [
  { id: "google", label: "Google (Programmable Search)" },
  { id: "linkedin", label: "LinkedIn" },
  { id: "importyeti", label: "ImportYeti" },
  { id: "trade_show", label: "Trade show directories" },
  { id: "exhibitor", label: "Exhibitor directories" },
  { id: "alibaba", label: "Alibaba" },
  { id: "indiamart", label: "IndiaMART" },
  { id: "other", label: "Other B2B directories" },
];

export default function DiscoverPage() {
  const [mode, setMode] = useState<"manual" | "automated" | "demo">("manual");
  const [provider, setProvider] = useState("google");
  const [f, setF] = useState({ product: "Home Decor", keywords: "", country: "United States", state: "Texas", city: "Houston", buyerType: "Importer / Wholesaler / Distributor", companyType: "" });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [err, setErr] = useState("");
  const history = useApi<{ history: { id: string; mode: string; provider: string | null; status: string; resultCount: number; message: string | null; createdAt: string }[] }>("/api/discovery");

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  const search = async (saveDemo = false) => {
    setBusy(true); setErr(""); setResult(null);
    try {
      const res = await api<SearchResponse>("/api/discovery", { body: { mode, provider, ...f, saveDemo } });
      setResult(res);
      history.reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const links = result?.links || result?.result?.links || [];
  const results = result?.result?.results || result?.results || [];
  const automated = result?.result;

  return (
    <div>
      <PageHeader
        title="Discover Buyers"
        subtitle="Find new buyers by product and location — research shortcuts, connector search when configured, or the demo dataset."
      />

      {/* Mode switch */}
      <SegmentTabs
        value={mode}
        onChange={(m) => { setMode(m); setResult(null); }}
        items={[
          { value: "manual", label: "Manual research" },
          { value: "automated", label: "Automated connectors" },
          { value: "demo", label: "Demonstration dataset" },
        ]}
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader title="Search parameters" subtitle="Example: Home Decor · United States · Texas · Houston" />
          <div className="space-y-3 p-4">
            <TextField label="Product category" value={f.product} onChange={set("product")} />
            <TextField label="Keywords" value={f.keywords} onChange={set("keywords")} placeholder="e.g. singing bowls, handicrafts" />
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Country" value={f.country} onChange={set("country")} />
              <TextField label="State / region" value={f.state} onChange={set("state")} />
            </div>
            <AdvancedSection summary="More search options">
              <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <TextField label="City" value={f.city} onChange={set("city")} />
              <TextField label="Company type" value={f.companyType} onChange={set("companyType")} placeholder="LLC, retail…" />
            </div>
            <TextField label="Buyer type" value={f.buyerType} onChange={set("buyerType")} />
            {mode === "automated" && (
              <SelectField label="Source platform" value={provider} onChange={set("provider") as never}>
                {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </SelectField>
            )}
              </div>
            </AdvancedSection>
            <Button variant="primary" className="w-full" onClick={() => search(mode === "demo")} loading={busy}>
              <Search className="size-4" />
              {mode === "demo" ? "Search demo dataset" : mode === "automated" ? "Run connector search" : "Generate research links"}
            </Button>
            {err && <Notice tone="bad">{err}</Notice>}
            {mode === "manual" && (
              <Notice tone="info">
                Opening a source site does <b>not</b> extract its results. Record prospects you find into the lead database — no scraping, CAPTCHA bypass or unauthorized automation is performed.
              </Notice>
            )}
          </div>
        </Card>

        <div className="space-y-4 lg:col-span-2">
          {/* Automated status */}
          {automated && (
            <Card>
              <CardHeader
                title={`Connector: ${automated.provider}`}
                subtitle={<Badge value={automated.status === "completed" ? "connected" : automated.status === "requires_configuration" ? "not_configured" : "failed"} />}
              />
              <div className="p-4">
                <Notice tone={automated.status === "completed" ? "ok" : "info"}>{automated.message}</Notice>
              </div>
            </Card>
          )}

          {/* Links */}
          {!!links.length && (
            <Card>
              <CardHeader title="Research shortcuts" subtitle="Generated from your parameters — opens the sites themselves" />
              <div className="grid gap-2 p-4 sm:grid-cols-2">
                {links.map((l) => (
                  <a
                    key={l.label}
                    href={l.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between rounded-lg border border-[var(--color-border)] px-3 py-2.5 text-sm transition hover:border-[var(--color-accent)] hover:bg-[var(--color-accent-soft)]"
                  >
                    {l.label}
                    <ExternalLink className="size-3.5 text-[var(--color-muted)]" />
                  </a>
                ))}
              </div>
            </Card>
          )}

          {/* Results */}
          {!!results.length && (
            <Card>
              <CardHeader
                title={mode === "demo" ? `Demonstration dataset — ${results.length} result(s)${result?.savedCount ? `, ${result.savedCount} saved` : ""}` : `${results.length} result(s)`}
                subtitle={mode === "demo" ? "All records are synthetic, DEMO-labelled, on reserved .example domains" : undefined}
                action={
                  mode === "demo" && !result?.savedCount ? (
                    <Button size="sm" variant="primary" onClick={() => search(true)} loading={busy}>
                      <Save className="size-3.5" /> Save to buyers
                    </Button>
                  ) : undefined
                }
              />
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[var(--color-border)] text-left text-xs text-[var(--color-muted)]">
                      <th className="px-4 py-2 font-medium">Company</th>
                      <th className="px-4 py-2 font-medium">Contact</th>
                      <th className="px-4 py-2 font-medium">Location</th>
                      <th className="px-4 py-2 font-medium">Category</th>
                      <th className="px-4 py-2 font-medium">Website</th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((r, i) => (
                      <tr key={i} className="border-b border-[var(--color-border)]/60 last:border-0">
                        <td className="px-4 py-2.5 font-medium">{r.companyName}</td>
                        <td className="px-4 py-2.5 text-xs text-[var(--color-muted)]">{r.contactName || "—"}</td>
                        <td className="px-4 py-2.5 text-xs text-[var(--color-muted)]">{[r.city, r.state].filter(Boolean).join(", ") || r.country || "—"}</td>
                        <td className="px-4 py-2.5 text-xs text-[var(--color-muted)]">{(r as Result & { buyerCategory?: string }).buyerCategory || "—"}</td>
                        <td className="px-4 py-2.5 text-xs">
                          {r.website ? (
                            <a href={r.website.startsWith("http") ? r.website : `https://${r.website}`} target="_blank" rel="noopener noreferrer" className="text-[var(--color-accent)] hover:underline">
                              {r.website.replace(/^https?:\/\//, "").slice(0, 40)}
                            </a>
                          ) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {mode === "demo" && !result?.savedCount && (
                <div className="border-t border-[var(--color-border)] px-4 py-2">
                  <p className="text-[11px] text-[var(--color-muted)]">Nothing is saved until you press “Save to buyers”. Saved records carry a DEMO badge everywhere.</p>
                </div>
              )}
            </Card>
          )}

          {/* Empty */}
          {!result && !busy && (
            <Card>
              <EmptyState
                icon={<Sparkles className="size-5" />}
                title="Search for buyers"
                text="Enter product and location parameters, then choose manual research shortcuts, an automated connector, or the demo dataset."
              />
            </Card>
          )}

          {/* History */}
          <Card>
            <CardHeader title="Search history" action={<History className="size-4 text-[var(--color-muted)]" />} />
            <div className="max-h-56 overflow-y-auto">
              {history.loading && <div className="p-4"><Skeleton className="h-10" /></div>}
              {!history.loading && !history.data?.history.length && <p className="px-4 py-4 text-xs text-[var(--color-muted)]">No searches yet.</p>}
              {history.data?.history.map((h) => (
                <div key={h.id} className="flex items-center justify-between border-b border-[var(--color-border)]/60 px-4 py-2 text-xs last:border-0">
                  <div>
                    <span className="font-medium">{h.mode}</span>
                    <span className="ml-2 text-[var(--color-muted)]">{h.provider || ""} · {h.resultCount} result(s)</span>
                    {h.message && <span className="ml-2 text-[var(--color-muted)]">— {h.message}</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge value={h.status === "completed" ? "connected" : h.status === "requires_configuration" ? "not_configured" : "failed"} />
                    <span className="text-[10px] text-[var(--color-muted)]">{timeAgo(h.createdAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
