# API reference

All endpoints are JSON REST under `/api`. Every endpoint except `POST /api/auth/*` and `POST /api/unsubscribe/:token` requires a valid session cookie (`ebd_session`, HttpOnly, SameSite=Lax) and is scoped to the caller's workspace.

**Success:** `{ "data": <payload> }` (CSV/file endpoints return raw bodies).
**Error:** `{ "error": { "code": "validation_error" | "unauthorized" | "not_found" | "duplicate_found" | "send_blocked" | "rate_limited" | …, "message": "…", "details": … } }` with a matching HTTP status (400, 401, 404, 409, 422, 429, 502, 500).

| Area | Method & path | Notes |
|---|---|---|
| Auth | `POST /api/auth/register` `{name,email,password,workspaceName?}` | Creates user + private workspace + default templates; sets session cookie. Rate-limited. |
| | `POST /api/auth/login` `{email,password}` | Rate-limited per IP and per email. |
| | `POST /api/auth/logout` | Clears cookie. |
| Account | `GET/PATCH /api/account` | Profile, workspace, sender identity (name, company, postal address, reply-to), password change. `GET` also reports capabilities (Gemini / email provider / ZeroBounce configured). |
| Leads | `GET /api/leads?q&status&emailStatus&buyerType&source&origin&country&state&city&productId&sort&dir&page&pageSize` | `origin=demo|real`. `buyerType=unclassified` supported. |
| | `POST /api/leads` `{lead, origin, duplicateDecision?, mergeIntoId?}` | Returns `409 duplicate_found` with `details` = matches (reasons: `email`, `domain`, `company_location`) unless a decision (`create`/`merge`/`skip`) is supplied. |
| | `GET/PATCH/DELETE /api/leads/:id` | `GET` returns lead, verification history, classification history, messages, activity, linked products, possible duplicates. |
| | `POST /api/leads/bulk` `{action: delete|status|verify|classify|assign_products, ids[], status?, productIds?, engine?: auto|rules}` | `classify` ≤ 25 ids per call. |
| | `POST /api/leads/import` `{rows[], origin: csv_import|json_import|bulk_paste|api, dryRun, decisions{rowIndex: skip|merge|create}, defaultDecision}` | `dryRun:true` returns per-row `new|duplicate|rejected` with errors/matches and writes nothing. Commit returns `{summary, rejected[], skippedDuplicates[]}`. Transactional. |
| | `GET /api/leads/export?<same filters>` | CSV (formula-injection safe). |
| | `GET/POST /api/leads/duplicates` | `GET` duplicate groups; `POST {keepId, mergeIds[]}` merges (history re-parented, blanks filled) in a transaction. |
| | `POST /api/leads/:id/classification` `{buyerType, decision: qualify|disqualify|none, note?}` | Human override / approval. Only B2B / Potential Business can be qualified. |
| | `POST/DELETE /api/leads/:id/products` `{productId}` | Associate / detach catalogue products. |
| Verification | `GET /api/verification?status&limit` | History with provider, level (`syntax|domain|mailbox|simulated`) and details. Trigger via `/api/leads/bulk` `verify`. |
| Classification | `GET /api/classification` | Classification history (`source`: `gemini`, `rules_fallback`, `manual`). Trigger via `/api/leads/bulk` `classify`. |
| Discovery | `POST /api/discovery` `{mode: live|demo, product, country, state?, city?, keywords?, buyerType?, companyType?, source}` | `live` calls the adapter; returns `requiresConfiguration:true` when credentials/adapters are unavailable. `GET` lists search history. |
| Products | `GET/POST /api/products`, `PATCH/DELETE /api/products/:id` | Zod-validated. Delete removes stored files. |
| | `POST /api/products/:id/files` (multipart `file`, `kind=catalogue_pdf|image`) | Signature-sniffed validation (PDF ≤ 15 MB, PNG/JPEG/WebP ≤ 5 MB). |
| | `GET/DELETE /api/files/:id` | Authenticated, workspace-scoped; `nosniff`, `private, no-store`. |
| Templates | `GET/POST/PATCH/DELETE /api/templates` | PATCH/DELETE take `id` in body. |
| Messages | `GET /api/messages?campaignId&leadId&status`, `POST /api/messages` | Creates a **draft** (never sends). |
| | `GET/PATCH/DELETE /api/messages/:id` | `GET` = rendered final email (with footer), blockers, `canSend`, attachment. Sent messages are immutable. |
| | `POST /api/messages/:id` `{action: send|mark_sent|log_reply, approved?}` | `send` requires `approved:true`, a configured provider, sender identity, qualified lead, non-suppressed + sendable email, no send to the same address in 30 days, campaign not paused/over daily limit. |
| Campaigns | `GET/POST /api/campaigns` | |
| | `POST /api/campaigns/:id` `{action: generate_drafts|send_batch|pause|resume|complete}` | Unique `(campaign, lead)` index prevents duplicate messages; batch ≤ 25 with pacing. |
| Reports | `GET /api/reports?from&to&productId&country&state&city&source&origin&format=json|csv` | Metric definitions are listed on the Reports page. |
| Integrations | `GET /api/integrations`, `POST /api/integrations {key}` | Status + "test connection". Secrets are never returned. |
| Suppression | `GET/POST/DELETE /api/suppression` | |
| Unsubscribe | `POST /api/unsubscribe/:token` | Public; opaque 192-bit token; returns only a masked address. |
| Demo | `POST /api/demo` (load), `DELETE /api/demo {reload?}` (reset) | Only `isDemo` rows are touched. |
| Misc | `GET /api/notifications[?q=]`, `GET /api/health` | `q` = global search. |

## Connector architecture

`src/lib/discovery.ts` defines `DiscoveryAdapter { key, name, envVars, implemented, isConfigured(), search(params) }`. Adapters normalise provider responses into `NormalizedProspect`. Implemented: **Google Programmable Search** (`GOOGLE_CSE_API_KEY`, `GOOGLE_CSE_ID`). LinkedIn, ImportYeti, trade-show/exhibitor directories, Alibaba, IndiaMART and other B2B directories are registered adapters that report *"requires configuration / no approved API"* – they never return invented data. Add a new source by implementing the interface and adding it to `ADAPTERS`.
Email delivery uses `EmailProvider` (`src/lib/email-providers.ts`: SMTP via nodemailer, Resend). Storage uses `StorageService` (`src/lib/storage.ts`, local private disk by default).
