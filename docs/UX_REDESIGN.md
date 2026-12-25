# Stage K — UX Simplification & Product Experience Redesign

Scope rule honoured throughout: **no feature removed, no route deleted, no
backend contract changed.** Pages were regrouped into workspaces, screens
were decluttered with progressive disclosure, and every old URL still works.

## Before / after information architecture

Before — 11 primary destinations:

| Old nav item | Old route |
|---|---|
| Overview | `/dashboard` |
| Discover Buyers | `/discover` |
| Lead Database | `/leads` |
| Email Verification | `/verification` |
| AI Classification | `/classification` |
| Products & Catalogues | `/products` |
| Outreach Studio | `/outreach` |
| Campaigns | `/campaigns` |
| Reports & Analytics | `/reports` |
| Integrations | `/integrations` |
| Settings | `/settings` |

After — 6 primary destinations:

| New nav item | Route(s) | Contents |
|---|---|---|
| Overview | `/dashboard` | next-action strip, 4 KPIs, compact pipeline, recent activity/buyers |
| Buyers | `/buyers` (Review) · `/buyers/discover` · `/buyers/verification` · `/buyers/classification` · `/buyers/[id]` | DISCOVER → REVIEW → VERIFY → CLASSIFY → APPROVE stepper with live counts |
| Products | `/products` | products + catalogue files (unchanged page, leaner create form) |
| Outreach | `/outreach` tabs: Compose · Drafts · Sending history · Campaigns · Templates | composer primary; campaigns/templates secondary tabs |
| Reports | `/reports` | 4 headline metrics first; filters collapsed; breakdowns + definitions below |
| Settings | `/settings` tabs: Account & workspace · Integrations | account, workspace sender identity, demo data, suppression, provider status |

Backwards compatibility (verified by HTTP probes against the production build):

- `307 /discover → /buyers/discover`, `/leads → /buyers`, `/leads/:id → /buyers/:id`,
  `/verification → /buyers/verification`, `/classification → /buyers/classification`,
  `/campaigns → /outreach?tab=campaigns`, `/integrations → /settings?tab=integrations`
  — implemented in `next.config.ts` `redirects()` **and** as fallback redirect
  pages at each old path. All API routes unchanged.
- Top-bar lead search now targets `/buyers?q=…` (the buyer list reads `q`).

## Major simplifications

New shared primitives in `src/components/ui.tsx` (reused everywhere instead of
one-off markup): `SegmentTabs` (workspace tab bars with counts),
`WorkflowStepper` (the Buyers 5-step pipeline), `AdvancedSection`
(`<details>`-based progressive disclosure).

- **Overview (/dashboard):** 12 KPI cards + 3 Recharts panels + pipeline bars
  → one context-aware "next action" strip (verify → classify → review drafts →
  check failures → all-caught-up, in workflow order, with the single primary
  CTA), 4 headline KPIs, one compact 5-bar pipeline, recent activity, recent
  buyers. The duplicated "Load demo data" button is gone (empty state only).
  Recharts removed from this page entirely.
- **Buyers (/buyers):** `Lead Database` renamed; header reduced to one primary
  action (Add buyer) + secondary Import/Duplicates/Export; source/demo/sort
  filters collapsed behind "More filters & sorting" (search + status stay
  visible); empty state offers Import CSV / Find new buyers.
- **Buyer profile (/buyers/[id]):** essentials (company/contact/country/status)
  always visible on top; technical detail moved into tabs — Email verification,
  Classification (auto-selected when a classification is pending review),
  Outreach & products, Activity. Previously all five cards stacked at once.
- **Discover (/buyers/discover):** mode switch is now `SegmentTabs`; city,
  company type, buyer type and source platform collapsed behind
  "More search options" (product, keywords, country/state remain primary).
- **Verify (/buyers/verification):** 5 KPI cards → one summary sentence
  (counts by status + awaiting verification). The honest
  domain-level-only notice is unchanged.
- **Classify (/buyers/classification):** 6 KPI cards → one summary sentence;
  single primary action ("Classify review queue"), the other batch action is
  secondary.
- **Products (/products):** create form shows name/category/price/description;
  HS code, MOQ, website, specifications collapsed under "More details
  (optional)". Upload button shortened to "Upload catalogue".
- **Outreach (/outreach):** Compose/Drafts/History tabs + new Campaigns and
  Templates tabs (existing pages embedded via `embedded` prop — zero logic
  changed). Composer now explains eligibility inline when the selected buyer
  is not yet qualified (draft allowed, sending blocked; safeguards unchanged
  and still enforced server-side). Templates tab lists templates with
  "Use in composer".
- **Reports (/reports):** 6 headline metrics → 4 (Total buyers, Qualified,
  Emails sent, Response rate); filters collapsed behind "Filter this report";
  detailed breakdowns and metric definitions remain below (still printable).
- **Settings (/settings):** Account & workspace tab (unchanged cards) +
  Integrations tab (former `/integrations` page embedded). Deep-linkable via
  `?tab=integrations`.
- Terminology: navigation labels shortened (Overview, Buyers, Products,
  Outreach, Reports, Settings); destructive actions keep their confirmations;
  all send safeguards, disclaimers and honesty notices preserved verbatim
  where they matter.

## Validation performed

- `npm run lint` — 0 errors (24 warnings; baseline was 0/32).
- `npm run typecheck` — clean.
- `npm test` — 106/106 passed (15 files; no backend changes were made).
- `npm run build` — succeeds; route table shows the 6-section IA plus all
  legacy redirect routes.
- HTTP smoke against `next start`: all 7 legacy URLs return `307` to their new
  homes; all new primary routes return `200`; unauthenticated `/api/overview`
  still `401`.
- Static greps: no remaining UI links to old routes outside the redirect
  definitions.

**Browser visual validation: NOT VERIFIED.** This sandbox has no browser
binary and blocked egress (unchanged since Stage J), so dark/light rendering,
mobile layout, focus behaviour and screenshots could not be inspected. The
running preview server on port 3000 serves the new build for human review.
Every visual claim above is structural (routes, components, copy), not visual.

## Remaining UX problems (not addressed in Stage K)

1. **No browser-verified pass** — responsive behaviour of the new Buyers
   stepper and tab bars on small screens, and focus/ARIA polish, still need a
   human/browser check.
2. **Templates management is minimal** — templates can be created and applied,
   but the pre-existing backend-only PUT/DELETE endpoints still have no full
   edit UI (known P3 from earlier stages; templates tab is the natural home).
3. **Lead edit mode** still swaps the whole profile into a 13-field form;
   advanced fields (source URL, notes) could collapse like the product form.
4. **Reports charts** remain below the fold rather than behind a disclosure —
   deliberate, so print output keeps working; revisit if print is dropped.
5. **Search (`?q=`)** still relies on page-local state initialised from the
   URL param; deep-linking other buyer filters (status/source) is not wired.
6. Legacy redirect `307`s should become `308` permanent once the new URLs are
   universally adopted (one-line change in `next.config.ts`).
