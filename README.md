# ExportLens — International Buyer Discovery & Export Outreach Dashboard

A full-stack SaaS assessment build: discover international buyers, import and validate leads,
classify them with Gemini (or a clearly-labelled rules fallback), organise products & catalogue
PDFs, run controlled outreach, and analyse everything with reports computed from real records.

Pipeline: **DISCOVER → EXTRACT → VALIDATE → CLASSIFY → ORGANIZE → OUTREACH → TRACK → ANALYZE**

## Stack

- **Next.js 16.4.6 (App Router) + React 19.2 + TypeScript**
- **PostgreSQL + Drizzle ORM** (16 tables, FK constraints, unique indexes, workspace isolation; committed migrations in `drizzle/` — `0000` initial schema + `0001` DB-backed rate limits & session revocation)
- **Zod** server-side validation, consistent `{data}` / `{error:{message,code,details?}}` contract
- **JWT sessions with server-side revocation** (httpOnly `el_session` cookie; in-memory-only token fallback for cookie-blocking preview frames — never persisted to localStorage; per-user session-version epoch so logout/password-change immediately invalidate outstanding tokens), bcrypt password hashing, DB-backed shared rate-limits (429 contract)
- **Tailwind CSS v4** premium dark/light B2S UI, recharts visualisations
- **Vitest** test suite (106 tests, executed against a real PostgreSQL) + GitHub Actions CI on every push

## Quick start

```bash
cp .env.example .env          # set DATABASE_URL + AUTH_SECRET (both required); everything else is optional
npm ci                        # or: npm install
npm run db:migrate            # apply committed migrations — fresh databases AND upgrades (0000 + 0001)
# ad-hoc development databases can instead run: npm run db:push
npm run dev                   # development on :3000
# or production:
npm run build && npm start
```

Both `DATABASE_URL` and `AUTH_SECRET` are mandatory in every environment: the app
fails fast instead of falling back to hardcoded credentials. `AUTH_SECRET` must be
a random value of at least 32 characters (`openssl rand -hex 32`).

Required env: `DATABASE_URL`, `AUTH_SECRET`. Optional (each enables a labelled capability):
`GEMINI_API_KEY`, `GEMINI_MODEL`, `ZEROBOUNCE_API_KEY`, `SMTP_*`/`RESEND_API_KEY`,
`GOOGLE_CSE_API_KEY`/`GOOGLE_CSE_ID`, `EMAIL_PROVIDER` (`smtp`|`resend` selection override) and `OUTREACH_PACING_MS` (campaign send pacing, default 200 ms). See `.env.example`.

Environment presence is **not** treated as a verified connection: `/api/integrations` reports
each capability as `not_configured`, `not_tested` (credentials present, never tested),
`connected` (only after a live test succeeds) or `error`.

## Modules

| Module | Route | Notes |
|---|---|---|
| Auth & workspace | `/login`, `/register`, `/api/auth/*` | sessions, logout, settings |
| Overview | `/dashboard` | next-action strip (what needs attention first), 4 headline KPIs, compact buyer pipeline, recent activity/buyers — no decorative charts |
| Buyers workspace | `/buyers`, `/buyers/discover`, `/buyers/verification`, `/buyers/classification`, `/buyers/[id]` | one DISCOVER → REVIEW → VERIFY → CLASSIFY → APPROVE workflow: discovery adapters (Google CSE configured; LinkedIn/ImportYeti/Alibaba/IndiaMART/trade-shows return honest `requires_configuration`), manual research links, search history; buyer database with filters, sort, pagination, bulk ops, CSV/JSON/paste import with mapping+preview, duplicate merge, CSV export; email verification (syntax → DNS/MX → optional provider; `valid/invalid/risky/disposable/unknown/pending` × `mailbox`/`domain_level_only`/`syntax_only` levels); AI classification (Gemini structured JSON, retries, batch, history, human override; rules fallback clearly labelled, low confidence → manual review); buyer profile with essentials first and verification/classification/outreach/activity tabs. Old `/leads`, `/discover`, `/verification`, `/classification` URLs 307-redirect here |
| Products | `/products` | CRUD, PDF/image upload (storage dir), preview, associate with buyers/campaigns |
| Outreach workspace | `/outreach` (tabs: Compose, Drafts, Sending history, Campaigns, Templates) | composer with eligibility explanations + templates + `{{variables}}`, drafts, send safeguards, provider adapter (draft-only without credentials); campaigns: controlled batches — generate drafts → resume → **send drafts** (server-side daily quota, pacing, per-recipient eligibility; partial failures reported) → pause/complete. Old `/campaigns` URL 307-redirects to `/outreach?tab=campaigns` |
| Reports | `/reports` | 4 headline metrics, collapsible filters, detailed breakdowns, CSV export, printable, metric definitions |
| Settings | `/settings` (tabs: Account & workspace, Integrations) | account, workspace sender identity, demo load/reset, suppression list; provider env status via `/api/integrations` (never exposes secrets). Old `/integrations` URL 307-redirects to `/settings?tab=integrations` |
| Unsubscribe | `/unsubscribe/[token]` | public, token-authenticated, no login |

## Demo mode

`POST /api/demo` loads **18 clearly-labelled synthetic prospects** (reserved `.example`
domains, `is_demo=true`, `origin=demo`, DEMO badges in UI). `DELETE /api/demo` removes only
demo rows. Settings page has Load/Reset buttons.

## Provenance labels

Every record carries its origin: `manual` · `imported` (CSV) · `api` · `demo`, and AI results
carry `provider=gemini | rules_fallback | manual_override`.

## Send safeguards

All sends (single + campaign batch) go through one eligibility service
(`src/lib/send-service.ts`). Before anything is attempted it verifies: recipient
address + syntax, lead qualified/approved (latest human-approved B2B
classification or qualified status), latest verification trustworthy
(mailbox-level preferred; domain-level allowed with a visible warning), not
suppressed, outside the 30-day cooldown from **real** send history, no unresolved
template variables, sender identity configured, provider genuinely configured
(placeholders don't count), campaign running, daily quota not exhausted, no
duplicate sent message in the campaign, and catalogue attachments actually
deliverable (the email must never promise an attachment that isn't sent).

- Suppression list (unsubscribes/bounces) — **hard block, no override exists**
- One message per lead per campaign (DB unique index) + atomic draft→queued claims
  (concurrent senders can't double-send or overrun the daily quota)
- 30-day cross-campaign cooldown per address, from real `sent` history
- Daily quota per campaign, enforced under a campaign-row lock at claim time
- Every provider send carries a signed unsubscribe link (body footer +
  `List-Unsubscribe` / one-click headers) and any catalogue PDFs (≤5 files, 25 MB)
- Failed/unaccepted sends are recorded as `failed` with the provider error — never as sent
- **No auto-send**: messages start as `draft`; sending needs an explicit action and a
  configured provider — otherwise an honest `no_provider` error. "Mark as sent"
  records mail sent manually outside ExportLens: soft blockers require an explicit,
  audited override (logged with its reasons); suppression/invalid addresses can
  never be overridden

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
  Google CSE works with `GOOGLE_CSE_API_KEY` + `GOOGLE_CSE_ID`.
- Screenshots: capture from the running preview (no headless browser in this sandbox).
- **Rate limiting is DB-backed** (`rate_limits` table, atomic fixed-window upsert in
  `src/lib/rate-limit.ts`): limits are shared across instances and survive restarts,
  with opportunistic cleanup of expired windows. If the database is unreachable the
  limited endpoints fail closed — they require the database anyway.
- **Catalogue storage is local disk** (`STORAGE_DIR`, 15 MB/file, magic-byte validated):
  fine for single-instance hosting; ephemeral/serverless filesystems need the planned
  object-storage implementation behind the same `src/lib/storage.ts` interface.
- **Preview-frame sessions**: the Arena preview iframe blocks cookies, so the session
  token is kept in memory only (never in localStorage). A manual page reload inside
  that iframe therefore returns to the login screen; in a normal browser tab the
  httpOnly cookie keeps the session across reloads.

## Documentation

- API reference: [`docs/API.md`](docs/API.md)
- Environment: [`.env.example`](.env.example)
