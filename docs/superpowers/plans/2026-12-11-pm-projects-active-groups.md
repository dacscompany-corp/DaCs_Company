# PM Projects — Active / Not active / Completed groups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sort the Project Management Projects grid by each project's last work day and fold idle (> 30 days) and closed-out projects into two bars.

**Architecture:** One paged, two-column read of `weekly_bills` gives each project's latest daily bill date; a pure grouping function sorts the projects into Active / Not active / Completed; the existing card renderer draws Active cards and two folded sections that reuse the same cards. Display only — nothing is written.

**Tech Stack:** Vanilla JS in `js/pm-admin.js`, CSS in `css/pm-admin.css`, Node `vm` tests via `tests/helpers/pm-admin-sandbox.js`.

**Spec:** `docs/superpowers/specs/2026-12-11-pm-projects-active-groups-design.md`

## Global Constraints

- Idle cut-off: **more than 30 days** since the last work day (30 = Active, 31 = Not active).
- Last work day = latest `weekly_bills.week_ending_date` (text `YYYY-MM-DD`) for the project; none → the local date of `createdAt`.
- Closed out = `status` `completed` or `terminated` → always Completed, whatever its bills.
- Day keys from local date parts, never `toISOString().slice(0,10)`.
- Never write to the database from this code.
- Both groups start folded; the open/folded state is remembered in `localStorage` key `pm_projects_fold`.

## Review Focus

- A project with no bills and no `createdAt` → stays in Active (bottom), never hidden.
- The bill read fails or `sbClient` is missing → grid still renders, created-date fallback.
- More than 1,000 bill rows → paging reads them all (latest day still found).
- A receipt arrives for a card inside a folded group → the bar's "N to encode" updates live.
- Only Active projects → no group headings or bars at all (page looks like today, sorted).

---

### Task 1: Last work day, grouping, folded rendering

**Files:**
- Modify: `js/pm-admin.js` (`_pmLoadProjectsList` ~1499, `_pmApplyInboxCounts` ~1654, `_pmRenderProjectCards` ~1702)
- Modify: `css/pm-admin.css` (after the closed-card rules ~791)
- Create: `tests/pm-projects-groups.test.js`; add it to the `npm test` chain in `package.json`

**Interfaces (produces):**
- `PM_IDLE_DAYS = 30`
- `_pmDayKey(ms: number) -> 'YYYY-MM-DD' | ''` — local date parts.
- `_pmDaysBetween(fromKey, toKey) -> integer` — calendar days via `Date.UTC`.
- `_pmLastWorkDays(ids?: string[]) -> Promise<{[projectId]: 'YYYY-MM-DD'}>` — never rejects; `{}` on failure.
- `_pmGroupProjects(projects, todayKey, lastBillDays) -> { active, idle, done }` — sets `p._lastWork = { day, fromBills }`, pure otherwise. Order: active/idle by day desc (then client, project name); done by `terminatedAt` desc then day desc; no-day projects last in Active.

- [ ] **Step 1: Write the failing tests** — `tests/pm-projects-groups.test.js`, using `loadPmAdmin` and a stub `ctx.sbClient.from('weekly_bills').select().range()`:
  - `30 days = Active, 31 days = Not active` (today `2026-12-11`; `2026-11-11` active, `2026-11-10` idle)
  - `no bills → created date decides` (created 14 Nov → active on 11 Dec; created 1 Oct → idle)
  - `completed and terminated always Completed, even with a bill today`
  - `Active newest first; Completed most recently closed first`
  - `no day at all stays in Active, last`
  - `paged read: 2,500 rows all counted` (latest day in the third page wins)
  - `failed read / no sbClient → {} and the grid still renders every card`
  - `grid: Active cards first, then "Not active" and "Completed" bars, both folded`
  - `only Active projects → no bars, no heading`
  - `fold bar shows "N to encode" from its cards' pending receipts`
  - `source never writes: no .set/.update/.insert/.upsert/.delete in the new functions`
  - `card shows "Last work: …" or "No work yet · added …"`
- [ ] **Step 2: Run** `node tests/pm-projects-groups.test.js` — expect FAIL (functions not defined).
- [ ] **Step 3: Implement** the interfaces above in `js/pm-admin.js`; call `_pmLastWorkDays` inside the existing `Promise.all` of `_pmLoadProjectsList`; render Active + `<section class="pm-fold" data-pm-fold="idle|done">` with a `button.pm-fold-head[data-pm-fold-toggle]` and a `div.pm-fold-body.pm-cards-grid` (hidden while folded); handle the toggle in the grid's delegated click listener; extend `_pmApplyInboxCounts` to update `[data-pm-fold-inbox]`. CSS: `.pm-fold { grid-column: 1 / -1 }` bar styled like Project Control's `pcf-done`, `.pm-cards-heading`, `.pm-card-lastwork`.
- [ ] **Step 4: Run** `node tests/pm-projects-groups.test.js` and `node tests/pm-projects-load.test.js` — expect all pass; `node --check js/pm-admin.js`; `npm test` — green.
- [ ] **Step 5: Browser check** — `admin.html` as owner, Project Management › Projects: Active order matches the live data, both bars folded, opening/closing remembered after reload.
- [ ] **Step 6: Commit** — only when the user asks (they commit by hand).
