# ExportLens API Reference

Base URL: same origin as the app. Authenticated routes accept the session JWT via
`Authorization: Bearer <token>`, the `x-session-token` header, or the `el_session`
httpOnly cookie (in that order). Login/register also return the JWT in the body for
cookie-blocking preview frames; clients keep it in memory only. Sessions are revocable
server-side: each user has a session-version epoch, and logout or a password change
advances it, immediately invalidating every previously issued token. Success responses are `{ "data": ... }`;
errors are `{ "error": { "message", "code", "details?" } }` — `details` carries e.g.
send-safeguard blockers as `{ blockers: [{code, message}] }`
with proper status codes (400 validation, 401 unauthenticated, 404 not found, 409 conflict,
413 file too large, 429 rate-limited, 500 unexpected). A few routes return raw payloads (CSV exports, file bytes).

## Auth

| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/api/auth/register` | `{name,email,password≥8,workspaceName?}` | creates user+workspace+default templates, sets cookie; rate-limited 10/10min/IP; 409 `email_taken` |
| POST | `/api/auth/login` | `{email,password}` | rate-limited 20/5min/IP + 8/5min/email; 401 on bad credentials |
| POST | `/api/auth/logout` | — | revokes the session server-side (advances the session-version epoch — copied tokens stop working immediately), expires the cookie (matching attributes); clients must also drop the in-memory token |

## Leads

| Method | Path | Notes |
|---|---|---|
| GET | `/api/leads` | `?q&status&source&demo&sort&page&pageSize` → `{items,total,page}` |
| POST | `/api/leads` | create (zod-validated) |
| GET/PUT/DELETE | `/api/leads/:id` | single lead |
| POST | `/api/leads/bulk` | `{action: validate\|classify\|setStatus\|delete, ids[], ...}` |
| POST | `/api/leads/import` | `{mode:"preview"\|"save", format, content, mapping?, decisions?, skipDuplicates?}`; per-row `merge` fills only empty fields (existing values/notes preserved) and resolves its target from the preview match (`duplicateOfId`) or a batch-created lead; summary reports created/skipped/merged/rejected + `mergeDetails` |
| GET | `/api/leads/export` | `?format=csv` — raw `text/csv` attachment |
| GET | `/api/leads/duplicates` | union-find groups on normalized email / domain / company+location |
| POST | `/api/leads/duplicates` | `{keepId, mergeIds[]}` data-preserving merge: history is reassigned to the survivor in one transaction; campaign-unique message conflicts are detached (`campaignId=null`), never deleted. Returns `reassigned` counts |
| POST | `/api/leads/:id/products` | associate / disassociate a catalogue product `{productId, associate?}` (`associate` defaults to `true`; `false` disassociates) |
| POST | `/api/leads/:id/classification` | classify this single lead (Gemini or labelled `rules_fallback`); returns the stored classification + `fallbackReason?` |

## Verification & classification

| Method | Path | Notes |
|---|---|---|
| POST | `/api/verification` | `{leadIds[≤200]}` or `{allPending:true}` (one is required, else 400) → syntax/DNS-MX/(optional provider); results labelled `mailbox` vs `domain_level_only` vs `syntax_only` |
| POST | `/api/classification` | `{leadIds[1..100]}` (required); Gemini when `GEMINI_API_KEY` is configured, else labelled `rules_fallback`. GET returns recent classification history |
| POST | `/api/classification/:id/review` | `{status: "approved"\|"overridden", overrideType?: B2B\|INDIVIDUAL\|POTENTIAL_BUSINESS\|UNCERTAIN}` — `overrideType` is required when `status="overridden"` (400 otherwise); human review applies the effective type to the lead |

## Products & files

| Method | Path | Notes |
|---|---|---|
| GET/POST | `/api/products` | catalogue CRUD |
| GET/PUT/DELETE | `/api/products/:id` | |
| POST | `/api/products/:id/files` | `multipart/form-data` upload (pdf/png/jpeg/webp, magic-byte validated against the declared MIME type), max 15 MB |
| GET | `/api/files/:id` | authenticated file bytes with content-type (`?download=1` forces attachment) |
| DELETE | `/api/files/:id` | remove the stored file and its record |

## Templates & outreach

| Method | Path | Notes |
|---|---|---|
| GET/POST | `/api/templates` | `{{contact_name}} {{company_name}} {{product_name}} {{product_description}} {{sender_name}}` |
| PUT `/api/templates` `{id, ...patch}` · DELETE `/api/templates?id=` | update / delete template |
| GET/POST | `/api/messages` | list / create draft `{leadId,subject,body,templateId?,campaignId?}` |
| POST/PUT | `/api/messages/:id` `{action:"send"}` | centralized eligibility (qualified, verified, not suppressed, 30-day cooldown from real history, quota, template vars, sender, provider, catalogue deliverable); failures recorded as `failed`. 403 `no_provider`, 409 `send_blocked`/`suppressed` (with `details.blockers`), 429 `quota_exceeded`, 502 `send_failed` |
| POST/PUT | `/api/messages/:id` `{action:"mark_sent", override?, overrideReason?}` | records mail sent manually outside ExportLens; soft blockers require explicit `override:true` (audited in activity log); suppression/invalid address can never be overridden |
| POST/PUT | `/api/messages/:id` `{action:"log_reply", repliedAt?}` | record a reply on the message |
| POST/PUT | `/api/messages/:id` `{action:"update", subject?, body?}` · `{action:"delete"}` | edit draft / delete via action |
| DELETE | `/api/messages/:id` | delete the message |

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
| GET | `/api/reports` | `?from&to&source&country&productCategory` → totals, breakdowns, outreach rates + `definitions`. All lead-derived breakdowns respect the lead filters; `productCategory` narrows the catalogue breakdown |
| GET | `/api/overview` | dashboard KPIs + trend + recent activity |
| GET | `/api/notifications` | activity feed + attention counts |
| GET | `/api/account` · PUT | profile/workspace settings, password change |
| GET/POST | `/api/suppression` | list / add `{email, reason?: unsubscribe\|bounce\|complaint\|manual}` (upsert by email) |
| DELETE | `/api/suppression?id=` | remove a suppression entry |
| GET/POST | `/api/demo` · DELETE | load 18 demo leads / reset demo only |
| GET | `/api/integrations` | provider status: `not_configured` / `not_tested` (credentials present) / `connected` / `error` — never secrets |
| POST | `/api/integrations` | `{kind, provider}` runs a live connection test and persists the outcome for the workspace |
| GET | `/api/health` | liveness |
| GET/POST | `/api/unsubscribe/:token` | **public**: resolve / confirm unsubscribe. Tokens are HS256-signed, purpose-bound, expiring JWTs minted per recipient (legacy unsigned base64 tokens are rejected); POST is idempotent and also answers RFC 8058 one-click unsubscribe POSTs |

## Rate limits

DB-backed fixed window shared by all instances (`rate_limits` table, atomic upsert —
see `src/lib/rate-limit.ts`; expired windows are cleaned up opportunistically):
register 10/10min per IP, login 20/5min per IP + 8/5min per email, provider sends
30/min per workspace. Limit failures return `429 {error:{code:"rate_limited"}}`.
(Earlier drafts of this document listed limits that were never implemented; the list
above is the audited reality.)
