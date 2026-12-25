# ExportLens API Reference

Base URL: same origin as the app. All authenticated routes read the `el_session` httpOnly
cookie. Success responses are `{ "data": ... }`; errors are `{ "error": { "message", "code" } }`
with proper status codes (400 validation, 401 unauthenticated, 404 not found, 409 conflict,
429 rate-limited, 500 unexpected). A few routes return raw payloads (CSV exports, file bytes).

## Auth

| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/api/auth/register` | `{name,email,password≥8,workspaceName?}` | creates user+workspace+default templates, sets cookie; rate-limited 10/10min/IP; 409 `email_taken` |
| POST | `/api/auth/login` | `{email,password}` | rate-limited 20/5min/IP + 8/5min/email; 401 on bad credentials |
| POST | `/api/auth/logout` | — | clears cookie |

## Leads

| Method | Path | Notes |
|---|---|---|
| GET | `/api/leads` | `?q&status&source&demo&sort&page&pageSize` → `{items,total,page}` |
| POST | `/api/leads` | create (zod-validated) |
| GET/PATCH/DELETE | `/api/leads/:id` | single lead |
| POST | `/api/leads/bulk` | `{action: validate\|classify\|setStatus\|delete, ids[], ...}` |
| POST | `/api/leads/import` | `{format: csv\|json\|paste, content, mapping?, skipDuplicates?}` → preview or commit |
| GET | `/api/leads/export` | `?format=csv` — raw `text/csv` attachment |
| GET | `/api/leads/duplicates` | union-find groups on normalized email / domain / company+location |
| POST | `/api/leads/duplicates/merge` | `{keepId, mergeIds[]}` transactional merge |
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
| POST | `/api/products/:id/files` | `multipart/form-data` upload (pdf/png/jpg), max 25 MB |
| GET | `/api/files/:id` | authenticated file bytes with content-type |

## Templates & outreach

| Method | Path | Notes |
|---|---|---|
| GET/POST | `/api/templates` | `{{contact_name}} {{company_name}} {{product_name}} {{product_description}} {{sender_name}}` |
| GET/PATCH/DELETE | `/api/templates/:id` | |
| GET/POST | `/api/messages` | list / create draft `{leadId,subject,body,templateId?,campaignId?}` |
| POST | `/api/messages/:id/send` | requires configured provider; safeguards enforced (suppression, cooldown, quota); 403 `no_provider` otherwise |
| POST | `/api/messages/:id/mark_sent` | manual "Mark as sent" escape hatch |
| POST | `/api/messages/:id/log_reply` | `{repliedAt?}` |
| GET/PATCH/DELETE | `/api/messages/:id` | |

## Campaigns

| Method | Path | Notes |
|---|---|---|
| GET/POST | `/api/campaigns` | create `{name,templateId?,productId?,dailyLimit}` |
| GET/PATCH/DELETE | `/api/campaigns/:id` | |
| POST | `/api/campaigns/:id` | `{action: generate_drafts\|pause\|resume\|complete, leadIds?}` — drafts only, never sends |

## Discovery

| Method | Path | Notes |
|---|---|---|
| GET | `/api/discovery` | connector status + search history |
| POST | `/api/discovery/search` | `{provider,query,country,state,city,product,buyerType,keywords,companyType}`; configured adapters return results, others return `requires_configuration` + research links (no fabricated leads) |

## Reports, overview, ops

| Method | Path | Notes |
|---|---|---|
| GET | `/api/reports` | `?from&to&source&country` → totals, breakdowns, outreach rates + `definitions` |
| GET | `/api/overview` | dashboard KPIs + trend + recent activity |
| GET | `/api/notifications` | activity feed + attention counts |
| GET | `/api/account` · PUT | profile/workspace settings, password change |
| GET | `/api/suppression` · DELETE `?id` | suppression list |
| GET/POST | `/api/demo` · DELETE | load 18 demo leads / reset demo only |
| GET | `/api/integrations` | provider status from server env (never secrets) |
| GET | `/api/health` | liveness |
| GET/POST | `/api/unsubscribe/:token` | **public**: resolve / confirm unsubscribe |

## Rate limits

In-memory sliding window per IP/email: register 10/10min, login 20/5min + 8/5min per email,
import 20/10min, classification 30/5min, verification 30/5min, discovery 20/5min,
campaign draft generation 10/5min, account mutations 20/10min.
