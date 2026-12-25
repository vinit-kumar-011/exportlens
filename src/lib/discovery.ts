/**
 * Connector-based discovery architecture.
 * Each source has a dedicated adapter; adapters never fabricate results.
 * Without credentials they report `requires_configuration`.
 */

export type DiscoveryQuery = {
  product?: string;
  keywords?: string;
  country?: string;
  state?: string;
  city?: string;
  buyerType?: string;
  companyType?: string;
  source?: string;
};

export type DiscoveryResult = {
  provider: string;
  status: "completed" | "requires_configuration" | "error" | "empty";
  message: string;
  results: {
    companyName: string;
    contactName?: string;
    jobTitle?: string;
    website?: string;
    email?: string;
    phone?: string;
    country?: string;
    state?: string;
    city?: string;
    sourceUrl?: string;
    notes?: string;
  }[];
  links?: { label: string; url: string }[];
};

export type DiscoveryAdapter = {
  id: string;
  label: string;
  configured: () => boolean;
  search: (q: DiscoveryQuery) => Promise<DiscoveryResult>;
};

/** Generated research links — they open the source sites themselves; no scraping. */
export function researchLinks(q: DiscoveryQuery): { label: string; url: string }[] {
  const parts = [q.product, q.keywords, q.buyerType, "importer"].filter(Boolean);
  const term = parts.join(" ");
  const loc = [q.city, q.state, q.country].filter(Boolean).join(" ");
  const full = encodeURIComponent(`${term} ${loc}`.trim());
  const locOnly = encodeURIComponent(loc || q.country || "");
  return [
    { label: "LinkedIn people search", url: `https://www.linkedin.com/search/results/all/?keywords=${encodeURIComponent(`${term} ${loc}`.trim())}` },
    { label: "LinkedIn jobs/companies", url: `https://www.linkedin.com/search/results/companies/?keywords=${full}` },
    { label: "Google search", url: `https://www.google.com/search?q=${full}` },
    { label: "Google Maps", url: `https://www.google.com/maps/search/${locOnly ? encodeURIComponent(`${term} in ${loc}`) : full}` },
    { label: "ImportYeti", url: `https://www.importyeti.com/search?q=${encodeURIComponent(q.product || q.keywords || "")}` },
    { label: "Trade shows (10times)", url: `https://10times.com/search?query=${encodeURIComponent(`${q.product || ""} trade show`)}` },
    { label: "Alibaba suppliers", url: `https://www.alibaba.com/trade/search?SearchText=${encodeURIComponent(q.product || q.keywords || "")}` },
    { label: "IndiaMART", url: `https://dir.indiamart.com/search.mp?ss=${encodeURIComponent(q.product || q.keywords || "")}` },
  ];
}

const googleCseConfigured = () =>
  !!process.env.GOOGLE_CSE_API_KEY && !process.env.GOOGLE_CSE_API_KEY.startsWith("your-") &&
  !!process.env.GOOGLE_CSE_ID && !process.env.GOOGLE_CSE_ID.startsWith("your-");

const googleAdapter: DiscoveryAdapter = {
  id: "google",
  label: "Google Programmable Search",
  configured: googleCseConfigured,
  async search(q) {
    if (!googleCseConfigured()) {
      return {
        provider: "google",
        status: "requires_configuration",
        message: "Google CSE requires GOOGLE_CSE_API_KEY and GOOGLE_CSE_ID. Use manual research or CSV import meanwhile.",
        results: [],
        links: researchLinks(q),
      };
    }
    try {
      const term = [q.product, q.keywords, q.city, q.state, q.country].filter(Boolean).join(" ");
      const url = `https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(process.env.GOOGLE_CSE_API_KEY!)}&cx=${encodeURIComponent(process.env.GOOGLE_CSE_ID!)}&q=${encodeURIComponent(term)}&num=10`;
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`Google CSE HTTP ${res.status}`);
      const json = (await res.json()) as { items?: { link?: string; title?: string; snippet?: string; displayLink?: string }[] };
      const items = json.items || [];
      return {
        provider: "google",
        status: items.length ? "completed" : "empty",
        message: items.length ? `${items.length} result(s) from Google CSE.` : "No results returned.",
        results: items.map((i) => ({
          companyName: i.title || i.displayLink || "Unknown",
          website: i.link,
          sourceUrl: i.link,
          notes: (i.snippet || "").slice(0, 500),
          country: q.country,
          state: q.state,
          city: q.city,
        })),
        links: researchLinks(q),
      };
    } catch (e) {
      return { provider: "google", status: "error", message: (e as Error).message.slice(0, 300), results: [], links: researchLinks(q) };
    }
  },
};

/** Sources with no approved public API — registered adapters that report honestly. */
function notConfigured(id: string, label: string, why: string): DiscoveryAdapter {
  return {
    id,
    label,
    configured: () => false,
    async search(q) {
      return {
        provider: id,
        status: "requires_configuration",
        message: `${label}: ${why} Use the manual research workspace or a licensed CSV export.`,
        results: [],
        links: researchLinks(q),
      };
    },
  };
}

export const DISCOVERY_ADAPTERS: DiscoveryAdapter[] = [
  googleAdapter,
  notConfigured("linkedin", "LinkedIn", "No approved public search API is available for this integration."),
  notConfigured("importyeti", "ImportYeti", "No public API is available for this integration."),
  notConfigured("trade_show", "Trade show directories", "Exhibitor data is licensed; no public API is wired in."),
  notConfigured("exhibitor", "Exhibitor directories", "Exhibitor data is licensed; no public API is wired in."),
  notConfigured("alibaba", "Alibaba", "Supplier search API access requires a partner agreement."),
  notConfigured("indiamart", "IndiaMART", "Lead-manager API access requires a paid subscription."),
  notConfigured("other", "Other B2B directories", "No adapter configured for this source."),
];

export function getAdapter(id: string): DiscoveryAdapter {
  return DISCOVERY_ADAPTERS.find((a) => a.id === id) || DISCOVERY_ADAPTERS[DISCOVERY_ADAPTERS.length - 1];
}
