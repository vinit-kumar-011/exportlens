# ExportLens API Reference

Base URL: same origin as the app. All authenticated routes read the `el_session` httpOnly
cookie (login/register also return the JWT in the body for cookie-blocking preview
frames; clients keep it in memory only). Success responses are `{ "data": ... }`;
errors are `{ "error": { "message", "code", "details?" } }` — `details` carries e.g.
send-safeguard blockers as `{ blockers: [{code, message}] }`
with proper status codes (400 validation, 401 unauthenticated, 404 not found, 409 conflict,
429 rate-limited, 500 unexpected). A few routes return raw payloads (CSV exports, file bytes).

## Auth

| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/api/auth/register` | `{name,email,password≥8,workspaceName?}` | creates user+workspace+default templates, sets cookie; rate-limited 10/10min/IP; 409 `email_taken` |
| POST | `/api/auth/login` | `{email,password}` | rate-limited 20/5min/IP + 8/5min/email; 401 on bad credentials |
| POST | `/api/auth/logout` | — | expires cookie (matching attributes); clients must also drop the in-memory token |

## Leads

| Method | Path | Notes |
|---|---|---|
| GET | `/api/leads` | `?q&status&source&demo&sort&page&pageSize` → `{items,total,page}` |
| POST | `/api/leads` | create (zod-validated) |
| GET/PATCH/DELETE | `/api/leads/:id` | single lead |
| POST | `/api/leads/bulk` | `{action: validate\|classify\|setStatus\|delete, ids[], ...}` |
| POST | `/api/leads/import` | `{mode:"preview"\|"save", format, content, mapping?, decisions?, skipDuplicates?}`; per-row `merge` fills only empty fields (existing values/notes preserved) and resolves its target from the preview match (`duplicateOfId`) or a batch-created lead; summary reports created/skipped/merged/rejected + `mergeDetails` |
| GET | `/api/leads/export` | `?format=csv` — raw `text/csv` attachment |
| GET | `/api/leads/duplicates` | union-find groups on normalized email / domain / company+location |
| POST | `/api/leads/duplicates` | `{keepId, mergeIds[]}` data-preserving merge: history is reassigned to the survivor in one transaction; campaign-unique message conflicts are detached (`campaignId=null`), never deleted. Returns `reassigned` counts |
| GET | `/api/leads/:id/products` | associated products |
| POST/DELETE | `/api/leads/:id/products` | associate / disassociate `{productId}` |
| GET | `/api/leads/:id/classification` | classification history for the lead |

## Verification & classification

| Method | Path | Notes |
|---|---|---|
| POST | `/api/verification` | `{leadIds?}` or `{emails?}` → syntax/DNS-MX/(optional provider); results labelled `mailbox` vs `domain_level_only` vs `syntax_only` |
| POST | `/api/classification` | `{leadIds?, provider?: gemini\|rules}`; Gemini needs `GEMINI_API_KEY`, else labelled `rules_fallback` |
| POST | `/api/classification/:id/review` | `{action: approve\|override, buyerType?, confidence?, reasoning?}` human review |

## Products & files

| Method | Path | Notes |
|---|---|---|
| GET/POST | `/api/products` | catalogue CRUD |
| GET/PATCH/DELETE | `/api/products/:id` | |
| POST | `/api/products/:id/files` | `multipart/form-data` upload (pdf/png/jpeg/webp, magic-byte validated against the declared MIME type), max 15 MB |
| GET | `/api/files/:id` | authenticated file bytes with content-type |

## Templates & outreach

| Method | Path | Notes |
|---|---|---|
| GET/POST | `/api/templates` | `{{contact_name}} {{company_name}} {{product_name}} {{product_description}} {{sender_name}}` |
| PUT `/api/templates` `{id, ...patch}` · DELETE `/api/templates?id=` | update / delete template |
| GET/POST | `/api/messages` | list / create draft `{leadId,subject,body,templateId?,campaignId?}` |
| POST/PUT | `/api/messages/:id` `{action:"send"}` | centralized eligibility (qualified, verified, not suppressed, 30-day cooldown from real history, quota, template vars, sender, provider, catalogue deliverable); failures recorded as `failed`. 403 `no_provider`, 409 `send_blocked`/`suppressed` (with `details.blockers`), 429 `quota_exceeded`, 502 `send_failed` |
| POST/PUT | `/api/messages/:id` `{action:"mark_sent", override?, overrideReason?}` | records mail sent manually outside ExportLens; soft blockers require explicit `override:true` (audited in activity log); suppression/invalid address can never be overridden |
| POST | `/api/messages/:id/log_reply` | `{repliedAt?}` |
| GET/PATCH/DELETE | `/api/messages/:id` | |

## Campaigns

| Method | Path | Notes |
|---|---|---|
| GET/POST | `/api/campaigns` | create `{name,templateId?,productId?,dailyLimit}` |
| GET/DELETE | `/api/campaigns/:id` | |
| PUT | `/api/campaigns/:id` | `{action: pause\|resume\|complete, dailyLimit?, name?}` lifecycle |
| POST | `/api/campaigns/:id` | `{action:"generate_drafts", leadIds}` creates drafts only for qualified/approved, non-suppressed leads (others skipped with reasons); `{action:"send_drafts", limit?}` sends eligible drafts sequentially with pacing under an atomic quota claim — returns `{attempted, sent, failed[], skipped[], quotaRemaining}`; pause/resume/complete are also accepted here for compatibility |

## Discovery

| Method | Path | Notes |
|---|---|---|
| GET | `/api/discovery` | connector status + search history |
| POST | `/api/discovery` | `{mode, provider, product, keywords, country, state, city, buyerType, companyType, saveDemo?}`; configured adapters (Google CSE) return results, others return `requires_configuration` + research links (no fabricated leads, no scraping) |

## Reports, overview, ops

| Method | Path | Notes |
|---|---|---|
| GET | `/api/reports` | `?from&to&source&country` → totals, breakdowns, outreach rates + `definitions` |
| GET | `/api/overview` | dashboard KPIs + trend + recent activity |
| GET | `/api/notifications` | activity feed + attention counts |
| GET | `/api/account` · PUT | profile/workspace settings, password change |
| GET | `/api/suppression` · DELETE `?id` | suppression list |
| GET/POST | `/api/demo` · DELETE | load 18 demo leads / reset demo only |
| GET | `/api/integrations` | provider status: `not_configured` / `not_tested` (credentials present) / `connected` / `error` — never secrets |
| POST | `/api/integrations` | `{kind, provider}` runs a live connection test and persists the outcome for the workspace |
| GET | `/api/health` | liveness |
| GET/POST | `/api/unsubscribe/:token` | **public**: resolve / confirm unsubscribe. Tokens are HS256-signed, purpose-bound, expiring JWTs minted per recipient (legacy unsigned base64 tokens are rejected); POST is idempotent and also answers RFC 8058 one-click unsubscribe POSTs |

## Rate limits

In-memory sliding window per process (exact for single-instance deployments; see the
limitation note in `src/lib/rate-limit.ts`): register 10/10min per IP, login 20/5min
per IP + 8/5min per email, provider sends 30/min per workspace. Limit failures return
`429 {error:{code:"rate_limited"}}`. (Earlier drafts of this document listed limits
that were never implemented; the list above is the audited reality.)
