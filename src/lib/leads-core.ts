import { z } from "zod";
import { validateEmailSyntax } from "@/lib/email-syntax";

export const LEAD_STATUSES = [
  ["newly_discovered", "Newly Discovered"],
  ["pending_validation", "Pending Validation"],
  ["pending_classification", "Pending Classification"],
  ["qualified", "Qualified"],
  ["needs_review", "Needs Review"],
  ["contacted", "Contacted"],
  ["replied", "Replied"],
  ["interested", "Interested"],
  ["not_interested", "Not Interested"],
  ["disqualified", "Disqualified"],
] as const;
export const STATUS_KEYS = LEAD_STATUSES.map((s) => s[0]) as unknown as readonly [string, ...string[]];
export const statusLabel = (k: string) => LEAD_STATUSES.find((s) => s[0] === k)?.[1] ?? k;

export const SOURCES = [
  ["linkedin", "LinkedIn"],
  ["google_search", "Google Search"],
  ["importyeti", "ImportYeti"],
  ["trade_show", "Trade show directory"],
  ["exhibitor_directory", "Exhibitor directory"],
  ["alibaba", "Alibaba"],
  ["indiamart", "IndiaMART"],
  ["other_b2b", "Other B2B directory"],
  ["manual", "Manual / other"],
  ["demo", "Demo dataset"],
] as const;
export const sourceLabel = (k: string) => SOURCES.find((s) => s[0] === k)?.[1] ?? k;

export const BUYER_TYPES = [
  ["B2B", "B2B Buyer"],
  ["INDIVIDUAL", "Individual Consumer"],
  ["POTENTIAL_BUSINESS", "Potential Business"],
  ["UNCERTAIN", "Uncertain / Insufficient info"],
] as const;
export const buyerTypeLabel = (k?: string | null) => (k ? (BUYER_TYPES.find((s) => s[0] === k)?.[1] ?? k) : "Unclassified");

export const ORIGIN_LABEL: Record<string, string> = {
  manual: "Manual entry",
  manual_research: "Manual research",
  csv_import: "CSV import",
  json_import: "JSON import",
  bulk_paste: "Bulk paste",
  api: "Live API",
  demo: "Demo data",
};

const GENERIC_DOMAINS = new Set([
  "linkedin.com", "facebook.com", "instagram.com", "twitter.com", "x.com", "google.com", "alibaba.com",
  "indiamart.com", "importyeti.com", "youtube.com", "yelp.com", "amazon.com", "etsy.com",
]);
export const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "aol.com", "icloud.com", "live.com", "msn.com", "proton.me", "protonmail.com", "gmx.com", "yandex.com",
]);

export const normalizeEmail = (e?: string | null) => (e ? e.trim().toLowerCase() : null) || null;

export function domainFromWebsite(w?: string | null): string | null {
  if (!w) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(w.trim()) ? w.trim() : `https://${w.trim()}`);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (!host.includes(".")) return null;
    return host;
  } catch {
    return null;
  }
}

const COMPANY_SUFFIX = /\b(llc|l l c|inc|incorporated|corp|corporation|ltd|limited|co|company|pvt|llp|lp|plc|gmbh|the)\b/g;
export function normalizeCompanyName(n: string) {
  return n.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9\s]/g, " ").replace(COMPANY_SUFFIX, " ").replace(/\s+/g, " ").trim();
}
const norm = (s?: string | null) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

const US_STATES: Record<string, string> = {
  al: "alabama", ak: "alaska", az: "arizona", ar: "arkansas", ca: "california", co: "colorado", ct: "connecticut", de: "delaware", fl: "florida", ga: "georgia",
  hi: "hawaii", id: "idaho", il: "illinois", in: "indiana", ia: "iowa", ks: "kansas", ky: "kentucky", la: "louisiana", me: "maine", md: "maryland", ma: "massachusetts",
  mi: "michigan", mn: "minnesota", ms: "mississippi", mo: "missouri", mt: "montana", ne: "nebraska", nv: "nevada", nh: "newhampshire", nj: "newjersey", nm: "newmexico",
  ny: "newyork", nc: "northcarolina", nd: "northdakota", oh: "ohio", ok: "oklahoma", or: "oregon", pa: "pennsylvania", ri: "rhodeisland", sc: "southcarolina",
  sd: "southdakota", tn: "tennessee", tx: "texas", ut: "utah", vt: "vermont", va: "virginia", wa: "washington", wv: "westvirginia", wi: "wisconsin", wy: "wyoming", dc: "districtofcolumbia",
};
/** Normalises a state/region so "TX", "tx" and "Texas" compare equal. */
const normState = (s?: string | null) => {
  const n = norm(s);
  return US_STATES[n] ?? n;
};

export function companyKey(name: string, city?: string | null, state?: string | null) {
  return `${normalizeCompanyName(name)}|${norm(city)}|${normState(state)}`;
}

export type LeadFields = {
  companyName: string;
  contactName?: string | null;
  jobTitle?: string | null;
  website?: string | null;
  email?: string | null;
  phone?: string | null;
  country?: string | null;
  state?: string | null;
  city?: string | null;
  productInterest?: string | null;
  buyerCategory?: string | null;
  sourcePlatform?: string | null;
  sourceUrl?: string | null;
  notes?: string | null;
  discoveredAt?: Date | null;
};

const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : undefined));

export const leadInputSchema = z.object({
  companyName: z.string().trim().min(1, "Company name is required").max(200),
  contactName: opt(150),
  jobTitle: opt(150),
  website: opt(300),
  email: opt(254),
  phone: opt(50),
  country: opt(80),
  state: opt(80),
  city: opt(80),
  productInterest: opt(300),
  buyerCategory: opt(100),
  sourcePlatform: opt(50),
  sourceUrl: opt(500),
  notes: opt(5000),
  discoveredAt: z.coerce.date().optional().nullable(),
});
export type LeadInput = z.infer<typeof leadInputSchema>;

/** Field-level validation used by manual entry and import. Returns cleaned data or error strings. */
export function validateLeadRow(raw: Record<string, unknown>): { ok: true; data: LeadInput } | { ok: false; errors: string[] } {
  const parsed = leadInputSchema.safeParse(raw);
  const errors: string[] = [];
  if (!parsed.success) {
    for (const i of parsed.error.issues) errors.push(`${i.path.join(".") || "row"}: ${i.message}`);
    return { ok: false, errors };
  }
  const d = parsed.data;
  if (d.email) {
    const s = validateEmailSyntax(d.email);
    if (!s.ok) errors.push(`email: ${s.reason}`);
  }
  if (d.website && !domainFromWebsite(d.website)) errors.push("website: not a valid URL or domain");
  if (d.sourceUrl && !/^https?:\/\//i.test(d.sourceUrl)) errors.push("sourceUrl: must start with http(s)://");
  if (d.phone && !/^[+()\d\s.\-x#]{5,}$/i.test(d.phone)) errors.push("phone: contains invalid characters");
  if (errors.length) return { ok: false, errors };
  return { ok: true, data: d };
}

export function derivedLeadColumns(d: Pick<LeadFields, "companyName" | "email" | "website" | "city" | "state">) {
  return {
    companyKey: companyKey(d.companyName, d.city, d.state),
    domain: domainFromWebsite(d.website),
    emailNormalized: normalizeEmail(d.email),
  };
}

export type DupCandidate = {
  id?: string;
  companyName: string;
  email?: string | null;
  emailNormalized?: string | null;
  website?: string | null;
  domain?: string | null;
  city?: string | null;
  state?: string | null;
};
export type DupReason = "email" | "domain" | "company_location";
export type DupMatch<T extends DupCandidate> = { lead: T; reasons: DupReason[] };

/** Detects possible duplicates by normalized email, website domain, or company name + location. */
export function findDuplicates<T extends DupCandidate>(candidate: DupCandidate, existing: T[]): DupMatch<T>[] {
  const email = normalizeEmail(candidate.emailNormalized ?? candidate.email);
  const domain = candidate.domain ?? domainFromWebsite(candidate.website);
  const name = normalizeCompanyName(candidate.companyName);
  const city = norm(candidate.city);
  const state = normState(candidate.state);
  const out: DupMatch<T>[] = [];
  for (const e of existing) {
    if (candidate.id && e.id === candidate.id) continue;
    const reasons: DupReason[] = [];
    const eEmail = normalizeEmail(e.emailNormalized ?? e.email);
    if (email && eEmail && email === eEmail) reasons.push("email");
    const eDomain = e.domain ?? domainFromWebsite(e.website);
    if (domain && eDomain && domain === eDomain && !GENERIC_DOMAINS.has(domain)) reasons.push("domain");
    if (name && name === normalizeCompanyName(e.companyName)) {
      const eCity = norm(e.city);
      const eState = normState(e.state);
      const sameLoc = city && eCity ? city === eCity : !city && !eCity ? !!state && state === eState : false;
      if (sameLoc && (!state || !eState || state === eState)) reasons.push("company_location");
    }
    if (reasons.length) out.push({ lead: e, reasons });
  }
  return out;
}

export const REASON_LABEL: Record<DupReason, string> = {
  email: "Same email address",
  domain: "Same website domain",
  company_location: "Same company name + location",
};

export const IMPORT_FIELDS: { key: keyof LeadFields; label: string; aliases: string[] }[] = [
  { key: "companyName", label: "Company name", aliases: ["company", "company name", "companyname", "business", "organization", "organisation", "name of company"] },
  { key: "contactName", label: "Contact person", aliases: ["contact", "contact name", "contact person", "person", "full name", "name"] },
  { key: "jobTitle", label: "Job designation", aliases: ["title", "job title", "designation", "job designation", "position", "role"] },
  { key: "website", label: "Website", aliases: ["website", "url", "site", "web", "domain", "company website"] },
  { key: "email", label: "Email address", aliases: ["email", "e-mail", "email address", "mail"] },
  { key: "phone", label: "Phone number", aliases: ["phone", "telephone", "mobile", "phone number", "tel"] },
  { key: "country", label: "Country", aliases: ["country"] },
  { key: "state", label: "State", aliases: ["state", "region", "province"] },
  { key: "city", label: "City", aliases: ["city", "town"] },
  { key: "productInterest", label: "Product interest", aliases: ["product", "product interest", "products", "interest", "category"] },
  { key: "buyerCategory", label: "Buyer category", aliases: ["buyer category", "buyer type", "company type", "type"] },
  { key: "sourcePlatform", label: "Source platform", aliases: ["source", "source platform", "platform"] },
  { key: "sourceUrl", label: "Source URL", aliases: ["source url", "profile url", "linkedin", "link", "source link"] },
  { key: "notes", label: "Research notes", aliases: ["notes", "note", "comments", "research notes", "description"] },
  { key: "discoveredAt", label: "Discovery date", aliases: ["discovery date", "discovered", "discovered at", "date"] },
];

/** Suggest CSV column → lead field mapping from header names. */
export function autoMapColumns(headers: string[]): Record<string, string> {
  const map: Record<string, string> = {};
  const used = new Set<string>();
  const clean = (s: string) => s.toLowerCase().replace(/[_\-]/g, " ").trim();
  for (const f of IMPORT_FIELDS) {
    const h = headers.find((h) => !used.has(h) && [f.label, f.key, ...f.aliases].map(clean).includes(clean(h)));
    if (h) {
      map[f.key] = h;
      used.add(h);
    }
  }
  return map;
}

export function applyMapping(row: Record<string, unknown>, mapping: Record<string, string>) {
  const out: Record<string, unknown> = {};
  for (const [field, col] of Object.entries(mapping)) {
    if (col && row[col] !== undefined && row[col] !== null && String(row[col]).trim() !== "") out[field] = String(row[col]).trim();
  }
  return out;
}

/** Parse pasted bulk text: one lead per line, `Company, Contact, Email, Website, City, State` or tab separated. */
export function parseBulkPaste(text: string, defaults: Record<string, string> = {}) {
  const order = ["companyName", "contactName", "email", "website", "city", "state", "phone"];
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.includes("\t") ? line.split("\t") : line.split(/\s*[,;|]\s*/);
      const row: Record<string, unknown> = { ...defaults };
      parts.forEach((p, i) => {
        if (order[i] && p.trim()) row[order[i]] = p.trim();
      });
      return row;
    });
}

export function toCsv(rows: Record<string, unknown>[], columns: string[]) {
  const esc = (v: unknown) => {
    let s = v instanceof Date ? v.toISOString() : v == null ? "" : String(v);
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // neutralise spreadsheet formula injection
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.join(","), ...rows.map((r) => columns.map((c) => esc(r[c])).join(","))].join("\n");
}
