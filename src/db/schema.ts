import {
  pgTable,
  uuid,
  text,
  timestamp,
  integer,
  boolean,
  jsonb,
  real,
  index,
  uniqueIndex,
  primaryKey,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  createdAt: createdAt(),
});

export const workspaces = pgTable(
  "workspaces",
  {
    id: id(),
    name: text("name").notNull(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    exportCountry: text("export_country").notNull().default("India"),
    senderName: text("sender_name"),
    senderCompany: text("sender_company"),
    senderAddress: text("sender_address"),
    replyToEmail: text("reply_to_email"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("workspaces_owner_idx").on(t.ownerId)],
);

export const products = pgTable(
  "products",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    category: text("category").notNull(),
    description: text("description"),
    hsCode: text("hs_code"),
    exportPrice: text("export_price"),
    moq: text("moq"),
    specifications: text("specifications"),
    websiteUrl: text("website_url"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("products_ws_idx").on(t.workspaceId)],
);

export const productFiles = pgTable(
  "product_files",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // catalogue_pdf | image
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    storageKey: text("storage_key").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("product_files_product_idx").on(t.productId)],
);

export const leads = pgTable(
  "leads",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    companyName: text("company_name").notNull(),
    companyKey: text("company_key").notNull(),
    contactName: text("contact_name"),
    jobTitle: text("job_title"),
    website: text("website"),
    domain: text("domain"),
    email: text("email"),
    emailNormalized: text("email_normalized"),
    phone: text("phone"),
    country: text("country"),
    state: text("state"),
    city: text("city"),
    productInterest: text("product_interest"),
    buyerCategory: text("buyer_category"),
    sourcePlatform: text("source_platform").notNull().default("manual"),
    sourceUrl: text("source_url"),
    notes: text("notes"),
    discoveredAt: timestamp("discovered_at", { withTimezone: true }).notNull().defaultNow(),
    // manual | csv_import | json_import | bulk_paste | manual_research | api | demo
    dataOrigin: text("data_origin").notNull().default("manual"),
    isDemo: boolean("is_demo").notNull().default(false),
    status: text("status").notNull().default("newly_discovered"),
    emailStatus: text("email_status").notNull().default("pending"),
    buyerType: text("buyer_type"), // B2B | INDIVIDUAL | POTENTIAL_BUSINESS | UNCERTAIN
    classificationSource: text("classification_source"), // gemini | rules_fallback | manual
    classificationConfidence: real("classification_confidence"),
    needsReview: boolean("needs_review").notNull().default(false),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("leads_ws_idx").on(t.workspaceId),
    index("leads_ws_email_idx").on(t.workspaceId, t.emailNormalized),
    index("leads_ws_domain_idx").on(t.workspaceId, t.domain),
    index("leads_ws_company_key_idx").on(t.workspaceId, t.companyKey),
    index("leads_ws_status_idx").on(t.workspaceId, t.status),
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
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.leadId, t.productId] })],
);

export const emailVerifications = pgTable(
  "email_verifications",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    status: text("status").notNull(), // valid|invalid|risky|disposable|unknown
    level: text("level").notNull(), // syntax | domain | mailbox | simulated
    provider: text("provider").notNull(), // basic_dns | zerobounce | demo_simulation
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("email_verifications_lead_idx").on(t.leadId), index("email_verifications_ws_idx").on(t.workspaceId)],
);

export const aiClassifications = pgTable(
  "ai_classifications",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    buyerType: text("buyer_type").notNull(),
    confidence: real("confidence").notNull(),
    businessCategory: text("business_category"),
    productRelevance: text("product_relevance"),
    reasoning: text("reasoning"),
    signals: jsonb("signals").$type<string[]>().notNull().default([]),
    recommendation: text("recommendation"),
    source: text("source").notNull(), // gemini | rules_fallback | manual
    model: text("model"),
    needsReview: boolean("needs_review").notNull().default(false),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("ai_classifications_lead_idx").on(t.leadId), index("ai_classifications_ws_idx").on(t.workspaceId)],
);

export const emailTemplates = pgTable(
  "email_templates",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("email_templates_ws_idx").on(t.workspaceId)],
);

export const outreachCampaigns = pgTable(
  "outreach_campaigns",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    status: text("status").notNull().default("draft"), // draft | active | paused | completed
    dailyLimit: integer("daily_limit").notNull().default(20),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("campaigns_ws_idx").on(t.workspaceId)],
);

export const outreachMessages = pgTable(
  "outreach_messages",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    campaignId: uuid("campaign_id").references(() => outreachCampaigns.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    attachmentFileId: uuid("attachment_file_id").references(() => productFiles.id, { onDelete: "set null" }),
    toEmail: text("to_email").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    status: text("status").notNull().default("draft"), // draft | sent | failed
    deliveryStatus: text("delivery_status").notNull().default("not_sent"), // not_sent|accepted|delivered|bounced|failed|manual_unconfirmed
    provider: text("provider"),
    providerMessageId: text("provider_message_id"),
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
    unsubscribeToken: text("unsubscribe_token").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("messages_ws_idx").on(t.workspaceId),
    index("messages_lead_idx").on(t.leadId),
    uniqueIndex("messages_unsub_idx").on(t.unsubscribeToken),
    uniqueIndex("messages_campaign_lead_idx").on(t.campaignId, t.leadId),
  ],
);

export const activityLogs = pgTable(
  "activity_logs",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "cascade" }),
    entity: text("entity").notNull(),
    action: text("action").notNull(),
    message: text("message").notNull(),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index("activity_ws_idx").on(t.workspaceId, t.createdAt), index("activity_lead_idx").on(t.leadId)],
);

export const providerIntegrations = pgTable(
  "provider_integrations",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    providerKey: text("provider_key").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    lastTestedAt: timestamp("last_tested_at", { withTimezone: true }),
    lastError: text("last_error"),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("provider_ws_key_idx").on(t.workspaceId, t.providerKey)],
);

export const suppressionContacts = pgTable(
  "suppression_contacts",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    reason: text("reason").notNull(), // unsubscribed | manual | bounced | complaint
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("suppression_ws_email_idx").on(t.workspaceId, t.email)],
);

export const discoverySearches = pgTable(
  "discovery_searches",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    params: jsonb("params").$type<Record<string, unknown>>().notNull(),
    mode: text("mode").notNull(), // live | demo
    sourcePlatform: text("source_platform").notNull(),
    status: text("status").notNull(), // success | requires_configuration | error
    resultCount: integer("result_count").notNull().default(0),
    error: text("error"),
    createdAt: createdAt(),
  },
  (t) => [index("discovery_ws_idx").on(t.workspaceId, t.createdAt)],
);
