# ExportLens — International Buyer Discovery & Export Outreach Dashboard

A full-stack SaaS assessment build: discover international buyers, import and validate leads,
classify them with Gemini (or a clearly-labelled rules fallback), organise products & catalogue
PDFs, run controlled outreach, and analyse everything with reports computed from real records.

Pipeline: **DISCOVER → EXTRACT → VALIDATE → CLASSIFY → ORGANIZE → OUTREACH → TRACK → ANALYZE**

## Stack

- **Next.js 15 (App Router) + React 19 + TypeScript**
- **PostgreSQL + Drizzle ORM** (16 tables, FK-cascade, unique indexes, workspace isolation)
- **Zod** server-side validation, consistent `{data}` / `{error:{message,code}}` contract
- **JWT sessions** (httpOnly `el_session` cookie), bcrypt password hashing, route rate-limits
- **Tailwind CSS v4** premium dark/light B2S UI, recharts visualisations
- **Vitest** test suite (55 tests, executed against the real database)

## Quick start

```bash
cp .env.example .env          # set DATABASE_URL (required); everything else is optional
npm install
npx drizzle-kit push          # create/update schema
npm run dev                   # development on :3000
# or production:
npm run build && npm start
```

Required env: `DATABASE_URL`, `AUTH_SECRET`. Optional (each enables a labelled capability):
`GEMINI_API_KEY`, `GEMINI_MODEL`, `ZEROBOUNCE_API_KEY`, `SMTP_*`/`RESEND_API_KEY`,
`GOOGLE_CSE_API_KEY`/`GOOGLE_CSE_API_ID`. See `.env.example`.

## Modules

| Module | Route | Notes |
|---|---|---|
| Auth & workspace | `/login`, `/register`, `/api/auth/*` | sessions, logout, settings |
| Overview dashboard | `/dashboard` | 12 KPIs + trend/pipeline/classification/outreach panels — all from DB |
| Buyer discovery | `/discover` | provider adapters (Google CSE configured; LinkedIn/ImportYeti/Alibaba/IndiaMART/trade-shows return honest `requires_configuration`), manual research links, search history |
| Lead database | `/leads`, `/leads/[id]` | filters, sort, pagination, bulk ops, CSV/JSON/paste import with mapping+preview, duplicate merge, CSV export |
| Email verification | `/verification` | syntax → DNS/MX → optional provider; statuses `valid/invalid/risky/disposable/unknown/pending` with `mailbox` vs `domain_level_only` vs `syntax_only` levels |
| AI classification | `/classification` | Gemini structured JSON, retries, batch, history, human override; rules fallback clearly labelled (`source=rules_fallback`), low confidence → manual review |
| Products & catalogues | `/products` | CRUD, PDF/image upload (storage dir), preview, associate with leads/campaigns |
| Outreach studio | `/outreach` | composer, templates + `{{variables}}`, drafts, send safeguards, provider adapter (draft-only without credentials) |
| Campaigns | `/campaigns` | controlled batches, daily limits, pause/resume, duplicate-send prevention |
| Reports | `/reports` | date/country/source filters, CSV export, printable, metric definitions |
| Integrations | `/settings` → `/api/integrations` | server-side env status, never exposes secrets |
| Settings | `/settings` | account, workspace sender identity, demo load/reset, suppression list |
| Unsubscribe | `/unsubscribe/[token]` | public, token-authenticated, no login |

## Demo mode

`POST /api/demo` loads **18 clearly-labelled synthetic prospects** (reserved `.example`
domains, `is_demo=true`, `origin=demo`, DEMO badges in UI). `DELETE /api/demo` removes only
demo rows. Settings page has Load/Reset buttons.

## Provenance labels

Every record carries its origin: `manual` · `imported` (CSV) · `api` · `demo`, and AI results
carry `provider=gemini | rules_fallback | manual_override`.

## Send safeguards

- Suppression list (unsubscribes/bounces) — hard block
- One message per lead per campaign (DB unique index `outreach_messages_unique_send`)
- 30-day cross-campaign cooldown per address
- Daily quota per campaign
- **No auto-send**: messages start as `draft`; sending requires an explicit action and a
  configured provider — otherwise the API returns an honest `no_provider` error and offers
  "Mark as sent"

## Tests (executed)

```bash
npm test        # vitest run
npm run lint
npx tsc --noEmit
npm run build
```

Coverage: auth (hashing/sessions/registration side-effects), CSV import (parsing, mapping,
row validation, batch+existing duplicate detection), email syntax & verification honesty
levels, Gemini structured-response parsing + rules fallback + manual-review flagging,
send safeguards (suppression/cooldown/quota), template rendering + missing-variable
reporting, unsubscribe tokens, demo load/idempotent/reset, report calculations & filters,
workspace isolation (leads + files), DB-level duplicate-send constraint.

## Known limitations / needs credentials

- **Gemini classification** requires `GEMINI_API_KEY`; without it every classification is
  labelled `rules_fallback` (conservative, confidence ≤ 0.85, never auto-approves).
- **Mailbox-level email verification** requires `ZEROBOUNCE_API_KEY`; without it results are
  honestly labelled `domain_level_only` (DNS/MX) or `syntax_only`.
- **Real sending** requires SMTP or Resend credentials; otherwise draft-only mode.
- **Discovery connectors** (LinkedIn, ImportYeti, Alibaba, IndiaMART, trade shows) are
  adapter stubs with `requires_configuration` status — no scraping, no invented endpoints.
  Google CSE works with `GOOGLE_CSE_API_*`.
- Screenshots: capture from the running preview (no headless browser in this sandbox).

## Documentation

- API reference: [`docs/API.md`](docs/API.md)
- Environment: [`.env.example`](.env.example)
