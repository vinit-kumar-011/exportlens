import {
  pgTable,
  text,
  timestamp,
  uuid,
  boolean,
  integer,
  numeric,
  jsonb,
  index,
  uniqueIndex,
  primaryKey,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

const ts = () => timestamp("created_at", { withTimezone: true }).defaultNow().notNull();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).defaultNow().notNull();

// ---------- Users & workspaces ----------
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  // Session revocation epoch: incremented on logout / password change so
  // previously issued JWTs (stateless, 7-day expiry) stop working immediately.
  sessionVersion: integer("session_version").default(0).notNull(),
  createdAt: ts(),
});

export const workspaces = pgTable(
  "workspaces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    senderName: text("sender_name"),
    senderEmail: text("sender_email"),
    createdAt: ts(),
  },
  (t) => [index("workspaces_owner_idx").on(t.ownerId)],
);

// ---------- Products ----------
export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    category: text("category"),
    description: text("description"),
    hsCode: text("hs_code"),
    exportPrice: text("export_price"),
    moq: text("moq"),
    specifications: text("specifications"),
    websiteUrl: text("website_url"),
    createdAt: ts(),
    updatedAt: updatedAt(),
  },
  (t) => [index("products_workspace_idx").on(t.workspaceId)],
);

export const productFiles = pgTable(
  "product_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    storedName: text("stored_name").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    kind: text("kind").notNull(), // pdf | image
    createdAt: ts(),
  },
  (t) => [index("product_files_product_idx").on(t.productId)],
);

// ---------- Leads ----------
export const LEAD_STATUSES = [
  "newly_discovered",
  "pending_validation",
  "pending_classification",
  "qualified",
  "needs_review",
  "contacted",
  "replied",
  "interested",
  "not_interested",
  "disqualified",
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const leads = pgTable(
  "leads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    companyName: text("company_name"),
    contactName: text("contact_name"),
    jobTitle: text("job_title"),
    website: text("website"),
    email: text("email"),
    phone: text("phone"),
    country: text("country"),
    state: text("state"),
    city: text("city"),
    productInterest: text("product_interest"),
    buyerCategory: text("buyer_category"), // Importer | Wholesaler | Distributor | Retailer | Sourcing Company | Consumer | Other
    sourcePlatform: text("source_platform"), // linkedin | google | importyeti | trade_show | exhibitor | alibaba | indiamart | other | csv | manual | api | demo
    sourceUrl: text("source_url"),
    notes: text("notes"),
    status: text("status").$type<LeadStatus>().default("newly_discovered").notNull(),
    isDemo: boolean("is_demo").default(false).notNull(),
    origin: text("origin").default("manual").notNull(), // manual | imported | api | demo
    discoveredAt: timestamp("discovered_at", { withTimezone: true }).defaultNow().notNull(),
    createdAt: ts(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("leads_workspace_idx").on(t.workspaceId, t.createdAt),
    index("leads_status_idx").on(t.status),
    index("leads_email_idx").on(t.workspaceId, t.email),
  ],
);

export const leadProducts = pgTable(
  "lead_products",
  {
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    createdAt: ts(),
  },
  (t) => [primaryKey({ columns: [t.leadId, t.productId] })],
);

// ---------- Discovery ----------
export const discoverySearches = pgTable(
  "discovery_searches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    mode: text("mode").notNull(), // automated | manual | demo
    provider: text("provider"), // linkedin | google | importyeti | ...
    query: jsonb("query").notNull(),
    status: text("status").notNull(), // completed | requires_configuration | error | empty
    resultCount: integer("result_count").default(0),
    message: text("message"),
    createdAt: ts(),
  },
  (t) => [index("discovery_workspace_idx").on(t.workspaceId)],
);

// ---------- Email verification ----------
export const VERIFICATION_STATUSES = [
  "valid",
  "invalid",
  "risky",
  "disposable",
  "unknown",
  "pending",
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const emailVerifications = pgTable(
  "email_verifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    status: text("status").$type<VerificationStatus>().notNull(),
    provider: text("provider").notNull(), // basic_dns_mx | zerobounce | demo_simulation
    level: text("level").notNull(), // mailbox | domain_level_only | syntax_only
    details: jsonb("details"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }).defaultNow().notNull(),
    createdAt: ts(),
  },
  (t) => [
    index("email_verifications_workspace_idx").on(t.workspaceId),
    // Latest-verification-per-lead lookups (send eligibility) scan by lead + time.
    index("email_verifications_lead_time_idx").on(t.leadId, t.verifiedAt),
  ],
);

// ---------- AI classification ----------
export const CLASSIFICATION_TYPES = [
  "B2B",
  "INDIVIDUAL",
  "POTENTIAL_BUSINESS",
  "UNCERTAIN",
] as const;
export type ClassificationType = (typeof CLASSIFICATION_TYPES)[number];

export const aiClassifications = pgTable(
  "ai_classifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    buyerType: text("buyer_type").$type<ClassificationType>().notNull(),
    confidence: numeric("confidence", { precision: 5, scale: 4 }).notNull(),
    businessCategory: text("business_category"),
    productRelevance: text("product_relevance"),
    reasoning: text("reasoning"),
    signals: jsonb("signals").$type<string[]>(),
    recommendation: text("recommendation"),
    provider: text("provider").notNull(), // gemini | rules_fallback
    model: text("model"),
    status: text("status").default("pending").notNull(), // pending | approved | overridden
    overrideType: text("override_type").$type<ClassificationType>(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: ts(),
  },
  (t) => [
    // Composite covers lead-only lookups (prefix) and latest-per-lead ordering.
    index("ai_classifications_lead_idx").on(t.leadId, t.createdAt),
    index("ai_classifications_workspace_idx").on(t.workspaceId),
  ],
);

// ---------- Outreach ----------
export const emailTemplates = pgTable(
  "email_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    isDefault: boolean("is_default").default(false),
    createdAt: ts(),
    updatedAt: updatedAt(),
  },
  (t) => [index("email_templates_workspace_idx").on(t.workspaceId)],
);

export const outreachCampaigns = pgTable(
  "outreach_campaigns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    templateId: uuid("template_id").references(() => emailTemplates.id, { onDelete: "set null" }),
    status: text("status").default("draft").notNull(), // draft | running | paused | completed
    dailyLimit: integer("daily_limit").default(20),
    createdAt: ts(),
    updatedAt: updatedAt(),
  },
  (t) => [index("outreach_campaigns_workspace_idx").on(t.workspaceId)],
);

export const MESSAGE_STATUSES = [
  "draft",
  "queued",
  "sent",
  "failed",
  "replied",
  "bounced",
] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

export const outreachMessages = pgTable(
  "outreach_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    campaignId: uuid("campaign_id").references(() => outreachCampaigns.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    status: text("status").$type<MessageStatus>().default("draft").notNull(),
    provider: text("provider"), // smtp | resend | manual_mark_sent
    providerMessageId: text("provider_message_id"),
    error: text("error"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    createdAt: ts(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("outreach_messages_workspace_idx").on(t.workspaceId),
    index("outreach_messages_campaign_idx").on(t.campaignId),
    // Daily-quota counts and 30-day cooldown scans filter by campaign/workspace + sentAt.
    index("outreach_messages_campaign_sent_idx").on(t.campaignId, t.sentAt),
    index("outreach_messages_workspace_sent_idx").on(t.workspaceId, t.sentAt),
    index("outreach_messages_lead_idx").on(t.leadId),
    // Duplicate-send prevention: at most one message per lead per campaign
    uniqueIndex("outreach_messages_unique_send").on(t.campaignId, t.leadId),
  ],
);

// ---------- Activity log ----------
export const activityLogs = pgTable(
  "activity_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    kind: text("kind").notNull(), // lead.created | lead.imported | email.verified | ai.classified | outreach.sent | ...
    message: text("message").notNull(),
    meta: jsonb("meta"),
    createdAt: ts(),
  },
  (t) => [index("activity_logs_workspace_idx").on(t.workspaceId, t.createdAt)],
);

// ---------- Provider integrations ----------
export const providerIntegrations = pgTable(
  "provider_integrations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // discovery | verification | ai | email
    provider: text("provider").notNull(), // google_cse | linkedin | zerobounce | gemini | smtp | resend | ...
    status: text("status").default("not_configured").notNull(), // connected | not_configured | error
    config: jsonb("config"), // non-secret display config only
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    lastError: text("last_error"),
    updatedAt: updatedAt(),
    createdAt: ts(),
  },
  (t) => [
    uniqueIndex("provider_integrations_unique").on(t.workspaceId, t.kind, t.provider),
  ],
);

// ---------- Suppression ----------
export const suppressionContacts = pgTable(
  "suppression_contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    reason: text("reason").notNull(), // unsubscribe | bounce | complaint | manual
    createdAt: ts(),
  },
  (t) => [uniqueIndex("suppression_unique").on(t.workspaceId, t.email)],
);

// ---------- Rate limiting (shared, DB-backed) ----------
// Fixed-window counters shared across all server instances. Updated with a
// single atomic upsert (see src/lib/rate-limit.ts), so concurrent requests
// cannot race past the limit. Rows are cleaned up opportunistically.
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").primaryKey(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    count: integer("count").notNull().default(1),
  },
  (t) => [index("rate_limits_window_idx").on(t.windowStart)],
);

// ---------- Relations ----------
export const usersRelations = relations(users, ({ one }) => ({
  workspace: one(workspaces, { fields: [users.id], references: [workspaces.ownerId] }),
}));

export const workspacesRelations = relations(workspaces, ({ one, many }) => ({
  owner: one(users, { fields: [workspaces.ownerId], references: [users.id] }),
  leads: many(leads),
  products: many(products),
}));

export const leadsRelations = relations(leads, ({ many }) => ({
  verifications: many(emailVerifications),
  classifications: many(aiClassifications),
  messages: many(outreachMessages),
  products: many(leadProducts),
}));

export const productsRelations = relations(products, ({ many }) => ({
  files: many(productFiles),
  leads: many(leadProducts),
}));

export const leadProductsRelations = relations(leadProducts, ({ one }) => ({
  lead: one(leads, { fields: [leadProducts.leadId], references: [leads.id] }),
  product: one(products, { fields: [leadProducts.productId], references: [products.id] }),
}));

export type User = typeof users.$inferSelect;
export type Workspace = typeof workspaces.$inferSelect;
export type Lead = typeof leads.$inferSelect;
export type Product = typeof products.$inferSelect;
export type EmailVerification = typeof emailVerifications.$inferSelect;
export type AiClassification = typeof aiClassifications.$inferSelect;
export type OutreachMessage = typeof outreachMessages.$inferSelect;
export type OutreachCampaign = typeof outreachCampaigns.$inferSelect;
export type EmailTemplate = typeof emailTemplates.$inferSelect;
export type ActivityLog = typeof activityLogs.$inferSelect;
