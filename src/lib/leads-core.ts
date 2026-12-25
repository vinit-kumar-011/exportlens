import type { Lead } from "@/db/schema";
import { normalizeEmail } from "@/lib/email-syntax";

/** Website → bare domain (e.g. https://www.Acme.com/path → acme.com). */
export function domainOf(url: string | null | undefined): string {
  if (!url) return "";
  let s = url.trim().toLowerCase();
  if (!s) return "";
  if (!/^https?:\/\//.test(s)) s = "https://" + s;
  try {
    const u = new URL(s);
    return u.hostname.replace(/^www\./, "");
  } catch {
    return s.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0].split("?")[0];
  }
}

const US_STATES: Record<string, string> = {
  alabama: "al", alaska: "ak", arizona: "az", arkansas: "ar", california: "ca", colorado: "co",
  connecticut: "ct", delaware: "de", florida: "fl", georgia: "ga", hawaii: "hi", idaho: "id",
  illinois: "il", indiana: "in", iowa: "ia", kansas: "ks", kentucky: "ky", louisiana: "la",
  maine: "me", maryland: "md", massachusetts: "ma", michigan: "mi", minnesota: "mn",
  mississippi: "ms", missouri: "mo", montana: "mt", nebraska: "ne", nevada: "nv",
  "new hampshire": "nh", "new jersey": "nj", "new mexico": "nm", "new york": "ny",
  "north carolina": "nc", "north dakota": "nd", ohio: "oh", oklahoma: "ok", oregon: "or",
  pennsylvania: "pa", "rhode island": "ri", "south carolina": "sc", "south dakota": "sd",
  tennessee: "tn", texas: "tx", utah: "ut", vermont: "vt", virginia: "va", washington: "wa",
  "west virginia": "wv", wisconsin: "wi", wyoming: "wy", "district of columbia": "dc",
};

/** Normalise a US state so "Texas" and "TX" compare equal. */
export function normalizeState(state: string | null | undefined): string {
  const s = (state || "").trim().toLowerCase();
  if (!s) return "";
  if (s.length === 2) return s;
  return US_STATES[s] || s;
}

export function normalizeCity(city: string | null | undefined): string {
  return (city || "").trim().toLowerCase();
}

export function companyLocationKey(l: Pick<Lead, "companyName" | "city" | "state" | "country">): string {
  return [
    (l.companyName || "").trim().toLowerCase().replace(/\s+/g, " "),
    normalizeCity(l.city),
    normalizeState(l.state),
    (l.country || "").trim().toLowerCase(),
  ].join("|");
}

export type DuplicateReason = "email" | "domain" | "company_location";

export type Candidate = {
  companyName?: string | null;
  email?: string | null;
  website?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
};

/**
 * Find duplicates of `candidate` within `existing`.
 * Returns one entry per matched existing lead with all matched keys.
 */
export function findDuplicates(candidate: Candidate, existing: Candidate[]): {
  index: number;
  reasons: DuplicateReason[];
}[] {
  const cEmail = normalizeEmail(candidate.email || "");
  const cDomain = domainOf(candidate.website);
  const cLoc = companyLocationKey(candidate as Lead);
  const out: { index: number; reasons: DuplicateReason[] }[] = [];

  existing.forEach((e, index) => {
    const reasons: DuplicateReason[] = [];
    const eEmail = normalizeEmail(e.email || "");
    if (cEmail && eEmail && cEmail === eEmail) reasons.push("email");
    const eDomain = domainOf(e.website);
    if (cDomain && eDomain && cDomain === eDomain) reasons.push("domain");
    if ((candidate.companyName || "").trim() && companyLocationKey(e as Lead) === cLoc) {
      reasons.push("company_location");
    }
    if (reasons.length) out.push({ index, reasons });
  });

  return out;
}
