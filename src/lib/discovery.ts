import { DEMO_PROSPECTS } from "@/lib/demo-data";
import type { LeadInput } from "@/lib/leads-core";

export type DiscoveryParams = {
  product: string;
  keywords?: string;
  country: string;
  state?: string;
  city?: string;
  buyerType?: string;
  companyType?: string;
  source: string;
};

export type NormalizedProspect = Partial<LeadInput> & { companyName: string; sourcePlatform: string; resultOrigin: "api" | "demo" };

export class ProviderNotConfiguredError extends Error {
  constructor(public providerKey: string, public missing: string[], message?: string) {
    super(message ?? `Integration requires configuration: set ${missing.join(", ")}`);
  }
}

export interface DiscoveryAdapter {
  key: string;
  name: string;
  /** Environment variables required for live operation. */
  envVars: string[];
  /** Whether a real, documented API adapter is implemented in this codebase. */
  implemented: boolean;
  description: string;
  isConfigured(): boolean;
  search(p: DiscoveryParams): Promise<NormalizedProspect[]>;
}

const queryFor = (p: DiscoveryParams) =>
  [p.product, p.keywords, p.buyerType, p.companyType, "buyer", p.city, p.state, p.country].filter(Boolean).join(" ");

/** Google Programmable Search (Custom Search JSON API) – a documented, approved API. */
const googleAdapter: DiscoveryAdapter = {
  key: "google_search",
  name: "Google Search (Programmable Search API)",
  envVars: ["GOOGLE_CSE_API_KEY", "GOOGLE_CSE_ID"],
  implemented: true,
  description: "Returns web search results for the query. Results are candidate companies and need manual review – they are not verified buyers.",
  isConfigured: () => !!(process.env.GOOGLE_CSE_API_KEY && process.env.GOOGLE_CSE_ID),
  async search(p) {
    if (!this.isConfigured()) throw new ProviderNotConfiguredError(this.key, this.envVars);
    const url = new URL("https://www.googleapis.com/customsearch/v1");
    url.searchParams.set("key", process.env.GOOGLE_CSE_API_KEY!);
    url.searchParams.set("cx", process.env.GOOGLE_CSE_ID!);
    url.searchParams.set("q", `${queryFor(p)} importer OR wholesaler OR distributor`);
    url.searchParams.set("num", "10");
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    const j = (await res.json().catch(() => ({}))) as { items?: { title: string; link: string; snippet?: string; displayLink?: string }[]; error?: { message?: string } };
    if (!res.ok) throw new Error(`Google Search API error ${res.status}: ${j.error?.message ?? "request failed"}`);
    return (j.items ?? []).map((it) => ({
      companyName: it.title.split(/[|\-–—:]/)[0].trim().slice(0, 150) || it.displayLink || "Unknown",
      website: it.link,
      sourceUrl: it.link,
      notes: it.snippet ?? undefined,
      country: p.country,
      state: p.state || undefined,
      city: p.city || undefined,
      productInterest: p.product,
      sourcePlatform: "google_search",
      resultOrigin: "api" as const,
    }));
  },
};

const unimplemented = (key: string, name: string, note: string): DiscoveryAdapter => ({
  key,
  name,
  envVars: [],
  implemented: false,
  description: note,
  isConfigured: () => false,
  async search() {
    throw new ProviderNotConfiguredError(key, [], `${name}: no approved API adapter is configured in this deployment. ${note} Use manual research capture or CSV import for this source.`);
  },
});

export const ADAPTERS: DiscoveryAdapter[] = [
  unimplemented("linkedin", "LinkedIn", "LinkedIn does not offer a public prospect-search API; scraping violates its terms. Use official partner programs / Sales Navigator exports."),
  googleAdapter,
  unimplemented("importyeti", "ImportYeti", "ImportYeti provides no public API in this integration. Research shipment records manually and capture results."),
  unimplemented("trade_show", "Trade show directories", "Add an adapter for a licensed exhibitor-data feed, or import exhibitor lists via CSV."),
  unimplemented("exhibitor_directory", "Exhibitor directories", "Add an adapter for a licensed feed, or import exhibitor lists via CSV."),
  unimplemented("alibaba", "Alibaba", "Alibaba's buyer data is not exposed through a public discovery API."),
  unimplemented("indiamart", "IndiaMART", "IndiaMART lead APIs are available to paying sellers only; add an adapter with your own CRM key."),
  unimplemented("other_b2b", "Other B2B directories", "Create an adapter implementing DiscoveryAdapter for any licensed directory/API."),
];

export const getAdapter = (key: string) => ADAPTERS.find((a) => a.key === key);

/** Demonstration "connector": filters the synthetic dataset. Never presented as live data. */
export function demoSearch(p: DiscoveryParams): NormalizedProspect[] {
  const terms = [p.product, ...(p.keywords?.split(/[,\s]+/) ?? [])].map((s) => s?.toLowerCase().trim()).filter((s) => s && s.length > 2);
  const stem = (w: string) => w.replace(/s$/, "");
  return DEMO_PROSPECTS.filter((d) => {
    if (p.state && d.state?.toLowerCase() !== p.state.toLowerCase()) return false;
    if (p.city && d.city?.toLowerCase() !== p.city.toLowerCase()) return false;
    if (p.country && d.country?.toLowerCase() !== p.country.toLowerCase()) return false;
    if (p.buyerType && p.buyerType !== "any" && d.buyerCategory && !p.buyerType.toLowerCase().split(/[/,]/).some((b) => d.buyerCategory!.toLowerCase().includes(b.trim().toLowerCase()))) return false;
    if (!terms.length) return true;
    const hay = `${d.companyName} ${d.productInterest ?? ""} ${d.notes ?? ""} ${d.buyerCategory ?? ""}`.toLowerCase();
    return terms.some((t) => hay.includes(stem(t)));
  }).map((d) => ({ ...d, companyName: d.companyName, sourcePlatform: "demo", resultOrigin: "demo" as const }));
}
