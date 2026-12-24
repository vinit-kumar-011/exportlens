# ExportLens – International Buyer Discovery & Export Outreach Dashboard

A full-stack Next.js 16 + PostgreSQL (Drizzle ORM) application for Indian exporters to **discover → extract → validate → classify → organise → outreach → track → analyse** international buyers (example scenario: Home Decor and Singing Bowls in Houston/Texas, USA – but nothing is hard-coded to it).

Every record in the app shows where it came from: **live API**, **manual entry/research**, **imported file**, **demo dataset**, **rules-based fallback**, or **AI (Gemini)**. Nothing is fabricated: unavailable integrations say so.

## Quick start

```bash
cp .env.example .env        # set DATABASE_URL and AUTH_SECRET at minimum
npm install
npx drizzle-kit push        # or apply SQL in ./drizzle
npm run dev                 # http://localhost:3000
```

1. Register an account (each gets a private workspace).
2. **Overview → Load demo data** (18 synthetic, DEMO-labelled prospects) – or import your own.
3. Follow the workflow: Discover → Lead Database (import sample CSV to see duplicate detection & rejects) → Email Verification → AI Classification → approve B2B leads → Products (upload a catalogue PDF) → Outreach Studio / Campaigns → Reports.

Scripts: `npm test` (Vitest), `npm run lint`, `npx tsc --noEmit`, `npm run build`, `npm run db:generate`.

## Feature status

### Fully implemented (work with no external credentials)
- Registration/login (bcrypt + signed JWT in HttpOnly cookie), protected routes, logout, account/workspace/sender settings, per-workspace isolation on every query.
- Overview dashboard & Reports: all KPIs/charts come from SQL queries over persisted rows; date/product/geography/source/origin filters; CSV export; printable view; metric definitions.
- Manual discovery workspace with generated LinkedIn / Google / ImportYeti / trade-show / directory search links (opens the sites themselves – no scraping) and a save-to-leads form; search history.
- Lead extraction: manual entry, CSV upload with column mapping, JSON import, copy-paste bulk, import preview, field validation, duplicate detection (normalised email, website domain, company + location with US state-abbreviation handling), rejected-record download, import summary, merge/skip/create decisions per row.
- Lead CRM: search, filters, sort, pagination, bulk validate/classify/status/associate/delete, CSV export, detailed profile with timelines, duplicate review & merge.
- Email validation: syntax, domain, DNS/MX (`dns.resolveMx`), disposable-domain list, role-account note. Results are stored with provider, level, date and details.
- Rules-based classification fallback (clearly labelled, confidence-capped) + classification history + human review/override/approval (AI never auto-qualifies a lead).
- Product catalogue management with PDF/image upload (magic-byte validation, size limits), private storage, authenticated preview/download, product ↔ lead association.
- Outreach: templates with `{{contact_name}} {{company_name}} {{product_name}} {{product_description}} {{sender_name}}`, composer with live recipient preview, draft persistence, review/approval modal, campaigns with batch draft generation, pause/resume, daily limit, suppression list, unsubscribe page, duplicate-send prevention (unique index + 30-day address check + atomic claim), manual "mark as sent" and "log reply" tracking.

### Requires external credentials (see `.env.example`)
| Capability | Needed | Without it |
|---|---|---|
| Gemini classification | `GEMINI_API_KEY` (`GEMINI_MODEL` optional) | Rules-based fallback, labelled "Rules-based fallback (not AI)" |
| Mailbox-level email verification | `ZEROBOUNCE_API_KEY` | Basic DNS/MX only – results marked *Domain-level only* ("valid" ≠ mailbox verified) |
| Sending email | `EMAIL_FROM` + `SMTP_*` **or** `RESEND_API_KEY` | Drafts only; sending is blocked with an explanation; "Mark as sent manually" available |
| Google web-search discovery | `GOOGLE_CSE_API_KEY`, `GOOGLE_CSE_ID` | Shows "requires configuration"; use manual research / CSV |

### Demo / fallback mode
- Demo dataset (`src/lib/demo-data.ts`) – fictional companies on reserved `.example` domains, stored with `isDemo=true`, shown with a **DEMO** badge, filterable in leads and reports, removable via *Settings → Reset demo*.
- Demo email verification is a deterministic **simulation** (`provider=demo_simulation`), never DNS-based.
- Discovery "Demonstration dataset" mode searches the synthetic set only.

### Known limitations
- LinkedIn, ImportYeti, Alibaba, IndiaMART, trade-show and exhibitor directories have **no approved public search API** wired in; they are registered adapters that report "requires configuration". Use manual research or licensed exports (CSV).
- Delivery receipts/bounces/replies are not ingested automatically (no webhook/IMAP). Provider-accepted sends are shown as *Accepted by provider (delivery not confirmed)*; replies are logged manually. Delivery-success rate therefore reflects provider acceptance/failures only.
- Rate limiting is in-memory (per server process). Use a shared store (Redis) for multi-instance deployments.
- Local-disk file storage is the default `StorageService`; swap in S3/Supabase for horizontally scaled hosting.
- Single user per workspace (no roles/teams) by design for this assessment.
- Screenshots are not bundled (no browser available in the build environment); run the app and use the demo data to view each page.

## Architecture
- `src/db/schema.ts` – tables: users, workspaces, products, product_files, leads, lead_products, email_verifications, ai_classifications, email_templates, outreach_campaigns, outreach_messages, activity_logs, provider_integrations, suppression_contacts, discovery_searches (FKs with cascades, indexes, unique constraints). SQL migration in `drizzle/`.
- `src/lib/*` – pure domain logic (`leads-core`, `email-syntax`, `email-validation`, `classification`, `templates`, `safeguards`, `reports`) and services (`lead-service`, `pipeline-service`, `outreach-service`, `integrations`), provider adapters (`discovery`, `email-providers`, `storage`).
- `src/app/api/**` – REST routes using a shared `route()` wrapper (auth, Zod validation, consistent error contract). See [docs/API.md](docs/API.md).
- `src/app/(app)/**` – dashboard UI (Tailwind v4 design tokens with light/dark themes, Recharts).

## Security notes
Secrets only in server env vars; server-side Zod validation; bcrypt password hashing; HttpOnly session cookie; every query filters by `workspace_id`; uploads validated by signature and served only through an authenticated, workspace-scoped route; rate limits on auth, import, verify, classify, discovery, upload, send; audit trail in `activity_logs`; CSV export neutralises spreadsheet formulas; outreach includes sender identification + unsubscribe link + `List-Unsubscribe` header and honours the suppression list. Operators remain responsible for lawful use (CAN-SPAM, GDPR/PECR, platform ToS).

## Testing
`npm test` runs 82 tests: unit tests (email syntax/MX handling, duplicate detection, CSV helpers, upload validation, Gemini parsing/retry, fallback classifier, template rendering, send safeguards, report calculations) and database-backed integration tests (auth/401 contract, lead create/edit/duplicate merge, import preview/commit, workspace isolation, verify → classify → override → draft → send-block → manual tracking → reports, suppression/unsubscribe, demo reset). The integration tests need the PostgreSQL database from `DATABASE_URL`.
