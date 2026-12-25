import type { LeadStatus } from "@/db/schema";

/** ~18 clearly-labelled synthetic prospects on reserved .example domains. */
export type DemoLead = {
  companyName: string;
  contactName: string;
  jobTitle: string;
  website: string;
  email: string;
  phone: string;
  country: string;
  state: string;
  city: string;
  productInterest: string;
  buyerCategory: string;
  sourcePlatform: string;
  sourceUrl: string;
  notes: string;
  status: LeadStatus;
};

export const DEMO_LEADS: DemoLead[] = [
  { companyName: "Lone Star Home Imports LLC", contactName: "Martha Alvarez", jobTitle: "Purchasing Manager", website: "https://lonestar-home.example.com", email: "purchasing@lonestar-home.example.com", phone: "+1-713-555-0101", country: "United States", state: "Texas", city: "Houston", productInterest: "Home Decor", buyerCategory: "Importer", sourcePlatform: "importyeti", sourceUrl: "https://www.importyeti.com/", notes: "DEMO: imports Indian home decor, 3 shipments/yr", status: "pending_classification" },
  { companyName: "Bayou City Interiors", contactName: "Derek Nguyen", jobTitle: "Owner", website: "https://bayoucity-interiors.example.com", email: "derek@bayoucity-interiors.example.com", phone: "+1-713-555-0102", country: "United States", state: "Texas", city: "Houston", productInterest: "Home Decor", buyerCategory: "Retailer", sourcePlatform: "google", sourceUrl: "https://www.google.com/", notes: "DEMO: retail interior store, buys direct", status: "pending_classification" },
  { companyName: "Texas Trading & Supply Co", contactName: "Priya Raman", jobTitle: "Head of Sourcing", website: "https://texastrading.example.com", email: "sourcing@texastrading.example.com", phone: "+1-713-555-0103", country: "United States", state: "Texas", city: "Houston", productInterest: "Home Decor", buyerCategory: "Wholesaler", sourcePlatform: "linkedin", sourceUrl: "https://www.linkedin.com/", notes: "DEMO: wholesale home goods across Texas", status: "pending_classification" },
  { companyName: "Gulf Coast Distributors Inc", contactName: "Robert Coleman", jobTitle: "VP Procurement", website: "https://gulfcoast-dist.example.com", email: "rcoleman@gulfcoast-dist.example.com", phone: "+1-713-555-0104", country: "United States", state: "Texas", city: "Houston", productInterest: "Home Decor", buyerCategory: "Distributor", sourcePlatform: "trade_show", sourceUrl: "https://www.example-show.example.com/", notes: "DEMO: met at Dallas Market Center", status: "pending_classification" },
  { companyName: "Sound & Serenity Retail", contactName: "Aisha Bello", jobTitle: "Buyer", website: "https://soundserenity.example.com", email: "aisha@soundserenity.example.com", phone: "+1-713-555-0105", country: "United States", state: "Texas", city: "Houston", productInterest: "Singing Bowls", buyerCategory: "Retailer", sourcePlatform: "google", sourceUrl: "https://www.google.com/", notes: "DEMO: wellness retail, singing bowls + incense", status: "pending_classification" },
  { companyName: "Hill Country Home Goods", contactName: "Tom Whitaker", jobTitle: "Purchasing Director", website: "https://hillcountry-home.example.com", email: "buy@hillcountry-home.example.com", phone: "+1-512-555-0106", country: "United States", state: "Texas", city: "Austin", productInterest: "Home Decor", buyerCategory: "Importer", sourcePlatform: "importyeti", sourceUrl: "https://www.importyeti.com/", notes: "DEMO: Austin-based importer", status: "pending_classification" },
  { companyName: "DallaDecor Wholesale", contactName: "Sofia Marchetti", jobTitle: "Category Manager", website: "https://dalladecor.example.com", email: "sofia@dalladecor.example.com", phone: "+1-214-555-0107", country: "United States", state: "Texas", city: "Dallas", productInterest: "Home Decor", buyerCategory: "Wholesaler", sourcePlatform: "alibaba", sourceUrl: "https://www.alibaba.com/", notes: "DEMO: wholesale decor, queries Indian suppliers", status: "pending_classification" },
  { companyName: "Museum District Decor", contactName: "James Porter", jobTitle: "Store Manager", website: "https://museumdistrict-decor.example.com", email: "james@museumdistrict-decor.example.com", phone: "+1-713-555-0108", country: "United States", state: "Texas", city: "Houston", productInterest: "Home Decor", buyerCategory: "Retailer", sourcePlatform: "manual", sourceUrl: "", notes: "DEMO: manual research from Google Maps", status: "pending_classification" },
  { companyName: "Karma Home Collective", contactName: "Nina Patel", jobTitle: "Founder", website: "https://karmacollective.example.com", email: "nina@karmacollective.example.com", phone: "+1-713-555-0109", country: "United States", state: "Texas", city: "Houston", productInterest: "Singing Bowls", buyerCategory: "Import-Export", sourcePlatform: "linkedin", sourceUrl: "https://www.linkedin.com/", notes: "DEMO: imports meditation & sound-healing products", status: "pending_classification" },
  { companyName: "Red River Retail Group", contactName: "Kevin O'Brien", jobTitle: "Sourcing Lead", website: "https://redriver-retail.example.com", email: "kevin@redriver-retail.example.com", phone: "+1-214-555-0110", country: "United States", state: "Illinois", city: "Chicago", productInterest: "Home Decor", buyerCategory: "Retail Chain", sourcePlatform: "exhibitor", sourceUrl: "https://www.example-expo.example.com/", notes: "DEMO:12-store chain", status: "pending_classification" },
  { companyName: "Etsy Seller – Home Accents", contactName: "Sarah Klein", jobTitle: "Individual Seller", website: "", email: "sarah.klein@examplemail.example.com", phone: "", country: "United States", state: "Texas", city: "Houston", productInterest: "Home Decor", buyerCategory: "Consumer", sourcePlatform: "google", sourceUrl: "https://www.google.com/", notes: "DEMO: individual reseller, not a company buyer", status: "pending_classification" },
  { companyName: "Personal Gift Buyer", contactName: "Mike Dawson", jobTitle: "", website: "", email: "mike.dawson@examplemail.example.com", phone: "", country: "United States", state: "Texas", city: "Houston", productInterest: "Singing Bowls", buyerCategory: "Consumer", sourcePlatform: "manual", sourceUrl: "", notes: "DEMO: one-time personal purchase interest", status: "pending_classification" },
  { companyName: "Prairie View Sourcing LLC", contactName: "Olivia Grant", jobTitle: "Sourcing Consultant", website: "https://prairieview-sourcing.example.com", email: "olivia@prairieview-sourcing.example.com", phone: "+1-713-555-0113", country: "United States", state: "California", city: "Los Angeles", productInterest: "Home Decor", buyerCategory: "Sourcing Company", sourcePlatform: "linkedin", sourceUrl: "https://www.linkedin.com/", notes: "DEMO: sources for US retail chains", status: "pending_classification" },
  { companyName: "Space City Furnishings", contactName: "Carlos Mendez", jobTitle: "Purchasing Manager", website: "https://spacecity-furnishings.example.com", email: "cmendez@spacecity-furnishings.example.com", phone: "+1-281-555-0114", country: "United States", state: "Texas", city: "Houston", productInterest: "Home Decor", buyerCategory: "Importer", sourcePlatform: "importyeti", sourceUrl: "https://www.importyeti.com/", notes: "DEMO: container imports from India/Vietnam", status: "pending_classification" },
  { companyName: "Temple & Home Decor Co", contactName: "Rajesh Sharma", jobTitle: "Director", website: "https://templehome-decor.example.com", email: "rajesh@templehome-decor.example.com", phone: "+1-713-555-0115", country: "United States", state: "Texas", city: "Houston", productInterest: "Home Decor", buyerCategory: "Distributor", sourcePlatform: "trade_show", sourceUrl: "https://www.example-show.example.com/", notes: "DEMO: distributes to ethnic retail stores", status: "pending_classification" },
  { companyName: "Willow Bend Boutique", contactName: "Emily Foster", jobTitle: "Buyer", website: "https://willowbend-boutique.example.com", email: "emily@willowbend-boutique.example.com", phone: "+1-512-555-0116", country: "United States", state: "Washington", city: "Seattle", productInterest: "Singing Bowls", buyerCategory: "Retailer", sourcePlatform: "google", sourceUrl: "https://www.google.com/", notes: "DEMO: boutique, small repeating orders", status: "pending_classification" },
  { companyName: "Northgate Imports Corp", contactName: "Steven Blake", jobTitle: "VP Merchandising", website: "https://northgate-imports.example.com", email: "sblake@northgate-imports.example.com", phone: "+1-713-555-0117", country: "United States", state: "New York", city: "New York", productInterest: "Home Decor", buyerCategory: "Importer", sourcePlatform: "indiamart", sourceUrl: "https://www.indiamart.com/", notes: "DEMO: searches Indian suppliers on IndiaMART", status: "pending_classification" },
  { companyName: "Quiet Mind Wellness Store", contactName: "Grace Kim", jobTitle: "Owner", website: "https://quietmind-wellness.example.com", email: "grace@quietmind-wellness.example.com", phone: "+1-713-555-0118", country: "United States", state: "Florida", city: "Miami", productInterest: "Singing Bowls", buyerCategory: "Retailer", sourcePlatform: "manual", sourceUrl: "", notes: "DEMO: yoga/wellness store, sound-healing range", status: "pending_classification" },
];

export const DEMO_FLAG = "demo";

// ——— Testable load/reset used by /api/demo ———
import { eq, and, sql } from "drizzle-orm";
import { db } from "@/db";
import { leads } from "@/db/schema";

export async function loadDemoData(
  workspaceId: string,
): Promise<{ created: number; skipped: number; alreadyLoaded: boolean }> {
  const [existing] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(leads)
    .where(and(eq(leads.workspaceId, workspaceId), eq(leads.isDemo, true)));
  if (existing && existing.c > 0) {
    return { created: 0, skipped: 0, alreadyLoaded: true };
  }
  let created = 0;
  let skipped = 0;
  for (const d of DEMO_LEADS) {
    const [dupe] = await db
      .select({ id: leads.id })
      .from(leads)
      .where(sql`${leads.workspaceId} = ${workspaceId} AND ${leads.email} = ${d.email}`)
      .limit(1);
    if (dupe) {
      skipped++;
      continue;
    }
    await db.insert(leads).values({
      workspaceId,
      ...d,
      status: "pending_classification",
      isDemo: true,
      origin: "demo",
      sourcePlatform: d.sourcePlatform || "demo",
    });
    created++;
  }
  return { created, skipped, alreadyLoaded: false };
}

export async function resetDemoData(workspaceId: string): Promise<{ deleted: number }> {
  const deleted = await db
    .delete(leads)
    .where(and(eq(leads.workspaceId, workspaceId), eq(leads.isDemo, true)))
    .returning({ id: leads.id });
  return { deleted: deleted.length };
}
