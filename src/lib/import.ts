import Papa from "papaparse";
import { z } from "zod";
import { domainOf, findDuplicates, type DuplicateReason } from "@/lib/leads-core";
import { checkEmailSyntax, normalizeEmail } from "@/lib/email-syntax";

/** Lead ingestion: CSV (with column mapping), JSON, and copy-paste bulk entry. */

export const leadFields = [
  "companyName", "contactName", "jobTitle", "website", "email", "phone",
  "country", "state", "city", "productInterest", "buyerCategory",
  "sourcePlatform", "sourceUrl", "notes",
] as const;
export type LeadField = (typeof leadFields)[number];

const FIELD_ALIASES: Record<string, LeadField> = {
  company: "companyName", companyname: "companyName", "company name": "companyName", organisation: "companyName", organization: "companyName",
  contact: "contactName", contactname: "contactName", "contact name": "contactName", name: "contactName", "contact person": "contactName",
  title: "jobTitle", designation: "jobTitle", jobtitle: "jobTitle", "job title": "jobTitle", "job designation": "jobTitle",
  website: "website", url: "website", domain: "website",
  email: "email", "email address": "email", "e-mail": "email",
  phone: "phone", "phone number": "phone", telephone: "phone", mobile: "phone",
  country: "country",
  state: "state", region: "state", province: "state",
  city: "city",
  "product interest": "productInterest", productinterest: "productInterest", product: "productInterest", products: "productInterest",
  "buyer category": "buyerCategory", buyercategory: "buyerCategory", "buyer type": "buyerCategory", type: "buyerCategory", category: "buyerCategory",
  "source platform": "sourcePlatform", sourceplatform: "sourcePlatform", source: "sourcePlatform", platform: "sourcePlatform",
  "source url": "sourceUrl", sourceurl: "sourceUrl",
  notes: "notes", "research notes": "notes", "discovery date": "notes",
};

export const rawLeadSchema = z.object({
  companyName: z.string().max(300).optional().or(z.literal("")),
  contactName: z.string().max(200).optional().or(z.literal("")),
  jobTitle: z.string().max(200).optional().or(z.literal("")),
  website: z.string().max(500).optional().or(z.literal("")),
  email: z.string().max(320).optional().or(z.literal("")),
  phone: z.string().max(60).optional().or(z.literal("")),
  country: z.string().max(100).optional().or(z.literal("")),
  state: z.string().max(100).optional().or(z.literal("")),
  city: z.string().max(100).optional().or(z.literal("")),
  productInterest: z.string().max(200).optional().or(z.literal("")),
  buyerCategory: z.string().max(100).optional().or(z.literal("")),
  sourcePlatform: z.string().max(50).optional().or(z.literal("")),
  sourceUrl: z.string().max(1000).optional().or(z.literal("")),
  notes: z.string().max(5000).optional().or(z.literal("")),
});
export type RawLead = z.infer<typeof rawLeadSchema>;

export type ParsedRow = {
  rowNumber: number;
  data: Partial<Record<LeadField, string>>;
  errors: string[];
  duplicateOf?: { email?: string; domain?: string; companyLocation?: string };
  /** Workspace id of the first pre-existing lead this row duplicates (merge target hint). */
  duplicateOfId?: string;
  duplicateReasons: DuplicateReason[];
};

export type ImportPreview = {
  mapping: Record<string, LeadField | null>;
  headers: string[];
  rows: ParsedRow[];
  total: number;
  validCount: number;
  errorCount: number;
  duplicateCount: number;
};

/** Resolve a header/JSON key to a lead field, tolerating snake_case/kebab/spaces. */
function resolveField(header: string): LeadField | null {
  const raw = header.trim().toLowerCase();
  const norm = raw.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  const direct = FIELD_ALIASES[raw];
  if (direct) return direct;
  const spaced = FIELD_ALIASES[norm];
  if (spaced) return spaced;
  if ((leadFields as readonly string[]).includes(raw)) return raw as LeadField;
  if ((leadFields as readonly string[]).includes(norm)) return norm as LeadField;
  return null;
}

/** Suggest a column mapping from headers using aliases. */
export function suggestMapping(headers: string[]): Record<string, LeadField | null> {
  const mapping: Record<string, LeadField | null> = {};
  for (const h of headers) {
    mapping[h] = resolveField(h);
  }
  return mapping;
}

export function parseCsv(text: string): { headers: string[]; records: Record<string, string>[] } {
  const out = Papa.parse<Record<string, string>>(text.trim(), { header: true, skipEmptyLines: "greedy" });
  const headers = out.meta.fields || [];
  return { headers, records: out.data };
}

export function parsePaste(text: string): { headers: string[]; records: Record<string, string>[] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { headers: [], records: [] };
  const delimiter = lines[0].includes("\t") ? "\t" : ",";
  const headers = lines[0].split(delimiter).map((h) => h.trim().replace(/^"|"$/g, ""));
  const records = lines.slice(1).map((line) => {
    const cells = line.split(delimiter);
    const rec: Record<string, string> = {};
    headers.forEach((h, i) => (rec[h] = (cells[i] || "").trim().replace(/^"|"$/g, "")));
    return rec;
  });
  return { headers, records };
}

export function parseJsonLeads(text: string): Partial<Record<LeadField, string>>[] {
  const parsed = JSON.parse(text);
  const arr = Array.isArray(parsed) ? parsed : parsed.leads || parsed.data || [];
  if (!Array.isArray(arr)) throw new Error("JSON must be an array of lead objects (or {leads:[...]})");
  return arr.map((o) => {
    const out: Partial<Record<LeadField, string>> = {};
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
      const field = resolveField(k);
      if (field && v != null) out[field] = String(v).slice(0, 5000);
    }
    return out;
  });
}

/** Apply a mapping (header → field) to a raw record. */
export function applyMapping(record: Record<string, string>, mapping: Record<string, LeadField | null>): Partial<Record<LeadField, string>> {
  const out: Partial<Record<LeadField, string>> = {};
  for (const [header, field] of Object.entries(mapping)) {
    if (!field) continue;
    const v = record[header];
    if (v != null && String(v).trim()) out[field] = String(v).trim().slice(0, 5000);
  }
  return out;
}

export type ExistingLeadKey = { id?: string; email?: string | null; website?: string | null; companyName?: string | null; city?: string | null; state?: string | null; country?: string | null };

/** Validate one row and detect duplicates against existing leads + rows earlier in the batch. */
export function buildPreviewRows(
  records: Record<string, string>[],
  mapping: Record<string, LeadField | null>,
  existing: ExistingLeadKey[],
): ImportPreview {
  const rows: ParsedRow[] = [];
  const batch: { email?: string; website?: string; companyName?: string; city?: string; state?: string; country?: string }[] = [];

  records.forEach((rec, i) => {
    const data = applyMapping(rec, mapping);
    const errors: string[] = [];

    if (!data.companyName && !data.email && !data.contactName) {
      errors.push("Row has no company, contact or email");
    }
    if (data.email) {
      const syn = checkEmailSyntax(data.email);
      if (!syn.valid) errors.push(`Email: ${syn.reason}`);
    }
    if (data.website && !domainOf(data.website)) errors.push("Website is not a valid URL/domain");

    const candidate = {
      email: data.email ? normalizeEmail(data.email) : undefined,
      website: data.website || undefined,
      companyName: data.companyName || undefined,
      city: data.city || undefined,
      state: data.state || undefined,
      country: data.country || undefined,
    };

    const dupReasons = new Set<DuplicateReason>();
    const vsExisting = findDuplicates(candidate, existing);
    if (vsExisting.length) vsExisting[0].reasons.forEach((r) => dupReasons.add(r));
    const duplicateOfId = vsExisting.length ? existing[vsExisting[0].index]?.id : undefined;
    const vsBatch = findDuplicates(candidate, batch);
    if (vsBatch.length) {
      vsBatch[0].reasons.forEach((r) => dupReasons.add(r));
      // batch-internal duplicates flagged too
    }

    rows.push({
      rowNumber: i + 1,
      data,
      errors,
      duplicateReasons: [...dupReasons],
      ...(duplicateOfId ? { duplicateOfId } : {}),
    });
    batch.push(candidate);
  });

  const validCount = rows.filter((r) => !r.errors.length).length;
  const duplicateCount = rows.filter((r) => r.duplicateReasons.length).length;
  return {
    mapping,
    headers: Object.keys(mapping),
    rows,
    total: rows.length,
    validCount,
    errorCount: rows.length - validCount,
    duplicateCount,
  };
}
