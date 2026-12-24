import type { LeadInput } from "@/lib/leads-core";

/**
 * SYNTHETIC demonstration prospects. None of these companies, people or domains are real
 * (all use the reserved ".example" TLD). They are always stored with isDemo=true / origin "demo".
 */
type DemoIn = Partial<LeadInput> & { companyName: string };
const d = (x: DemoIn): LeadInput =>
  ({
    ...x,
    sourcePlatform: "demo",
    sourceUrl: "https://demo.example/synthetic-dataset",
    country: x.country ?? "United States",
  }) as LeadInput;

export const DEMO_PROSPECTS: LeadInput[] = [
  d({ companyName: "Lone Star Home Decor Imports", contactName: "Marcus Webb", jobTitle: "Head Buyer", website: "https://www.lonestarhomedecor.example", email: "marcus.webb@lonestarhomedecor.example", phone: "+1 713 555 0101", state: "Texas", city: "Houston", productInterest: "Home Decor", buyerCategory: "Importer", notes: "Wholesale importer of handcrafted home decor from South Asia. Supplies independent boutiques across Texas." }),
  d({ companyName: "Bayou City Wholesale Gifts LLC", contactName: "Priya Raman", jobTitle: "Purchasing Manager", website: "https://www.bayoucitygifts.example", email: "purchasing@bayoucitygifts.example", phone: "+1 713 555 0102", state: "Texas", city: "Houston", productInterest: "Home Decor, Gifts", buyerCategory: "Wholesaler", notes: "Wholesale distributor of gifts and decorative home accessories to retailers." }),
  d({ companyName: "Gulf Coast Interiors & Decor", contactName: "Elena Ortiz", jobTitle: "Owner", website: "https://www.gulfcoastinteriors.example", email: "elena@gulfcoastinteriors.example", phone: "+1 713 555 0103", state: "Texas", city: "Houston", productInterest: "Home Decor", buyerCategory: "Retailer", notes: "Interior decor store and design showroom with two Houston locations." }),
  d({ companyName: "Harmony Singing Bowls Co", contactName: "Daniel Kim", jobTitle: "Founder", website: "https://www.harmonybowls.example", email: "daniel@harmonybowls.example", state: "Texas", city: "Austin", productInterest: "Singing Bowls", buyerCategory: "Retailer", notes: "Online and boutique retailer of singing bowls, meditation and wellness products." }),
  d({ companyName: "Space City Sound Healing Supply", contactName: "Rachel Hunt", jobTitle: "Product Sourcing Lead", website: "https://www.spacecitysound.example", email: "sourcing@spacecitysound.example", state: "Texas", city: "Houston", productInterest: "Singing Bowls", buyerCategory: "Distributor", notes: "Distributor of sound healing instruments to yoga studios and wellness stores; imports directly from Nepal and India." }),
  d({ companyName: "Texas Artisan Trading Company", contactName: "Jim Calloway", jobTitle: "Director of Purchasing", website: "https://www.texasartisantrading.example", email: "jim.calloway@texasartisantrading.example", state: "Texas", city: "Dallas", productInterest: "Home Decor, Handicrafts", buyerCategory: "Importer", notes: "Trading company importing artisan handicrafts and decor for national retailers." }),
  d({ companyName: "Lone Star Home Decor Imports Inc.", contactName: "Marcus Webb", jobTitle: "Buyer", website: "https://lonestarhomedecor.example/", email: "buying@lonestarhomedecor.example", state: "Texas", city: "Houston", productInterest: "Home Decor", notes: "Possible duplicate record for duplicate-detection testing (same domain and company)." }),
  d({ companyName: "Magnolia Home & Garden Market", contactName: "Sophie Laurent", jobTitle: "Merchandising Manager", website: "https://www.magnoliahomemarket.example", email: "sophie@magnoliahomemarket.example", state: "Texas", city: "Houston", productInterest: "Home Decor", buyerCategory: "Retailer", notes: "Home and garden retailer buying seasonal decor." }),
  d({ companyName: "Pearland Boutique Gifts", contactName: "Angela Moore", jobTitle: "Store Owner", website: "https://www.pearlandgifts.example", email: "angela@risky-pearlandgifts.example", state: "Texas", city: "Pearland", productInterest: "Home Decor, Gifts", buyerCategory: "Retailer", notes: "Independent gift boutique." }),
  d({ companyName: "Metro Wholesale Distributors", contactName: "Victor Alvarez", jobTitle: "Procurement Director", website: "https://www.metrowholesale.example", email: "valvarez@metrowholesale.example", state: "California", city: "Los Angeles", productInterest: "Home Decor", buyerCategory: "Distributor", notes: "Large wholesale distribution company, imports containers of decor and furniture." }),
  d({ companyName: "Serenity Yoga & Wellness Studio", contactName: "Hannah Brooks", jobTitle: "Studio Manager", website: "https://www.serenityyoga.example", email: "info@serenityyoga.example", state: "Texas", city: "Houston", productInterest: "Singing Bowls", notes: "Yoga studio that also sells meditation accessories in its shop." }),
  d({ companyName: "Tom Henderson", contactName: "Tom Henderson", jobTitle: "Student", email: "tom.henderson.demo@gmail.com", state: "Texas", city: "Houston", productInterest: "Singing Bowls", notes: "Looking for a singing bowl for personal use at home. Individual consumer." }),
  d({ companyName: "Linda Park", contactName: "Linda Park", email: "linda.park.demo@yahoo.com", state: "Texas", city: "Katy", productInterest: "Home Decor", notes: "Hobby decorator, gift for a friend, single piece." }),
  d({ companyName: "Quick Auto Repair Houston", contactName: "Ray Dawson", jobTitle: "Service Manager", website: "https://www.quickautohouston.example", email: "ray@quickautohouston.example", state: "Texas", city: "Houston", notes: "Automotive repair shop. Not related to decor products." }),
  d({ companyName: "Northside Accounting Group", contactName: "Beth Collins", jobTitle: "Partner", website: "https://www.northsideaccounting.example", email: "beth@northsideaccounting.example", state: "Texas", city: "Houston", notes: "Accounting and tax services firm." }),
  d({ companyName: "Cypress Creek Home Store", contactName: "Olivia Grant", jobTitle: "Buyer", website: "https://www.cypresscreekhome.example", email: "olivia@invalid-cypresscreekhome.example", state: "Texas", city: "Cypress", productInterest: "Home Decor", buyerCategory: "Retailer", notes: "Home furnishings store. Email address intentionally flagged invalid in the demo simulation." }),
  d({ companyName: "Zenith Imports Group", contactName: "Samir Patel", website: "https://www.zenithimports.example", email: "samir@temp-zenithimports.example", state: "Texas", city: "Sugar Land", productInterest: "Home Decor, Singing Bowls", notes: "Imports group, limited info available." }),
  d({ companyName: "Riverwalk Collectibles", email: "hello@riverwalkcollectibles.example", state: "Texas", city: "San Antonio", sourcePlatform: "demo", notes: "Little information available about this prospect." }),
];

export const SAMPLE_IMPORT_CSV = `Company,Contact Name,Title,Website,Email,Phone,Country,State,City,Product,Source,Notes
Lone Star Home Decor Imports,Marcus Webb,Head Buyer,https://www.lonestarhomedecor.example,marcus.webb@lonestarhomedecor.example,+1 713 555 0101,United States,Texas,Houston,Home Decor,google_search,Exact duplicate (email) of a demo record
Magnolia Home Market,Sophie Laurent,Buyer,https://www.magnoliahomemarket.example,sophie.l@magnoliahomemarket.example,,United States,Texas,Houston,Home Decor,google_search,Same domain different email
Gulf Coast Interiors and Decor LLC,Elena Ortiz,Owner,,elena.o@gulfcoastinteriors2.example,,United States,Texas,Houston,Home Decor,trade_show,Same company name and city
Brazos Home Imports,Carl Nguyen,Purchasing Director,https://www.brazoshomeimports.example,carl@brazoshomeimports.example,+1 979 555 0140,United States,Texas,College Station,Home Decor,trade_show,New importer
Heights Decor Wholesale,Maya Singh,Buyer,https://www.heightsdecorwholesale.example,maya@heightsdecorwholesale.example,,United States,Texas,Houston,Home Decor,linkedin,New wholesaler
Broken Email Traders,Ana Lee,Buyer,,ana.lee-at-broken.example,,United States,Texas,Houston,Home Decor,manual,Bad email syntax -> rejected
,Nobody Known,Buyer,,nobody@missing-company.example,,United States,Texas,Houston,Home Decor,manual,Missing company name -> rejected
`;
