import type { DiscoveryParams } from "@/lib/discovery";

export function buildResearchLinks(p: Pick<DiscoveryParams, "product" | "keywords" | "country" | "state" | "city" | "buyerType" | "companyType">) {
  const enc = encodeURIComponent;
  const loc = [p.city, p.state, p.country].filter(Boolean).join(" ");
  const prod = [p.product, p.keywords].filter(Boolean).join(" ");
  const google = (q: string) => `https://www.google.com/search?q=${enc(q)}`;
  return [
    { group: "LinkedIn", label: "People: buyers / purchasers", url: `https://www.linkedin.com/search/results/people/?keywords=${enc(`${prod} buyer OR purchasing OR sourcing ${loc}`)}`, note: "Opens LinkedIn's own search (login required). Record prospects manually." },
    { group: "LinkedIn", label: "Companies in this niche", url: `https://www.linkedin.com/search/results/companies/?keywords=${enc(`${prod} ${p.buyerType || "importer wholesaler distributor"} ${loc}`)}`, note: "Opens LinkedIn company search." },
    { group: "Google", label: "Importers / wholesalers / distributors", url: google(`${prod} (importer OR wholesaler OR distributor) ${loc}`), note: "Standard Google results page." },
    { group: "Google", label: "Retailers & stores", url: google(`${prod} retailer OR store OR boutique ${loc}`), note: "Find retail buyers." },
    { group: "Google", label: "Buyer contact pages", url: google(`${prod} "wholesale inquiries" OR "become a vendor" OR "supplier application" ${loc}`), note: "Find vendor-application pages." },
    { group: "Shipment research", label: "ImportYeti – supplier/importer search", url: `https://www.importyeti.com/search?q=${enc(prod)}`, note: "Public shipment records; review and capture manually." },
    { group: "Shipment research", label: "Google: bill of lading importers", url: google(`${prod} importer ${p.state || p.country} bill of lading`), note: "Surface importer records." },
    { group: "Trade shows", label: "Trade shows & exhibitor directories", url: google(`${prod} trade show exhibitor directory ${p.state || p.country}`), note: "Find upcoming shows and exhibitor lists." },
    { group: "Trade shows", label: "Atlanta / Dallas / Las Vegas market exhibitors", url: google(`${prod} "exhibitor list" Dallas Market Center OR AmericasMart OR "Las Vegas Market"`), note: "Major US wholesale markets." },
    { group: "B2B directories", label: "Alibaba", url: `https://www.alibaba.com/trade/search?SearchText=${enc(prod)}`, note: "Marketplace search (suppliers/buyer requests)." },
    { group: "B2B directories", label: "IndiaMART", url: `https://dir.indiamart.com/search.mp?ss=${enc(prod)}`, note: "Indian supplier directory; useful for benchmarking." },
    { group: "B2B directories", label: "Other directories (Thomasnet etc.)", url: google(`${prod} directory suppliers buyers ${p.state || p.country} site:thomasnet.com OR site:yellowpages.com`), note: "Directory listings." },
  ];
}
