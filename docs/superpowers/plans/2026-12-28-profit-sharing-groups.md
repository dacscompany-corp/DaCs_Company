# Profit Sharing Groups: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tick several completed PM projects, see one Profit Sharing total, save the set with a name, and print it.

**Architecture:** A private table and three functions keep a group's name and project ids, never an amount. One new file,
`js/pm-sharing-groups.js`, draws the Groups tab and is the only caller of the functions. The dashboard keeps the one model:
its `sheetModel(src)` feeds the page, the group's total, print and PDF, so none of them can show a different figure.

**Tech Stack:** plain HTML + vanilla JS, Supabase (Postgres functions), Node test files, PGlite. No build step.

**Spec:** `docs/superpowers/specs/2026-12-28-profit-sharing-groups-design.md`

**How it is run:** built in the owner's session, one task after another. **No commits: the owner commits.** The migration
is applied to the live database only on the owner's word.

## Global Constraints

- The total is `PMShare.combine()` over the ticked rows; the % is `shareSplit`. No other sum anywhere.
- A group stores its name and project ids, never an amount. 1 to 200 projects; a name of 1 to 60 characters.
- Only `js/pm-sharing-groups.js` names `pm_sg_*`. No money function reads a group.
- Main owner saves and removes; other owner accounts tick, open and print; everyone else gets nothing.
- Every existing string, order and handler of the All projects page stays as it is.
- Office sizes: 14/13 px text, 36 to 44 px boxes; 44 px and 16 px inputs on a phone.
- Refusals: `NAME_REQUIRED`, `NAME_TOO_LONG`, `NAME_TAKEN`, `NO_PROJECTS`, `TOO_MANY_PROJECTS`, `GROUP_CHANGED`, `NOT_FOUND`, `PROJECT_UNMAPPED`, `WRONG_COMPANY`.

## Review Focus

1. The answer to a save is lost on a bad connection and Save is pressed again: one group, no "changed by someone else" (Tasks 1, 2).
2. The group was removed or changed on another computer while it is open here: the ticks are kept and there is a way forward (Task 2).
3. Refresh or a year change while a name is being typed: the name and the ticks stay (Task 2).
4. Every project of a saved group is gone from the page: it says so, and Save stays off instead of emptying the group (Task 2).
5. A group name with a comma, a quote, `<` or a leading `=`: safe on screen, in print and in the CSV (Tasks 2, 3).

---

### Task 1: The table and its functions

**Files:** Create `supabase/migrations/0151_pm_sharing_groups.sql`, `supabase/tests/pm_sharing_groups.pglite.mjs`. Modify `package.json` (`test:sql`), `supabase/migrations/README.md`.

**Produces:**
- `pm_sg_list() -> jsonb`: `[{id, name, project_ids, version, updated_at}]`, by name
- `pm_sg_save(p_id uuid, p_expected_version int, p_name text, p_project_ids uuid[]) -> jsonb`: that same shape for one group
- `pm_sg_remove(p_id uuid, p_expected_version int) -> jsonb`: `{id, removed: true}`

Saves of one company run one at a time (advisory lock), so the same new id sent twice at once is one group. A save whose
content already equals the row at `expected` or `expected + 1` returns the row unchanged. Ids are stored sorted and distinct.

- [x] Test on PGlite (0098 + 0110 + 0151 verbatim): create, change, list order; each refusal; retry of a create and of a change; a stale change is `GROUP_CHANGED`; remove twice; a removed name can be used again; same name in another company; `admin-pm@` lists but cannot save or remove; staff, client, partner, inactive and signed-out get nothing; no direct table access; no amount column; 0098 and 0110 functions unchanged.
- [x] Run it, expect a failure on the missing migration. Write the migration. Run it, expect all ok.

### Task 2: The Groups tab

**Files:** Create `js/pm-sharing-groups.js`, `tests/pm-sharing-groups.test.js`. Modify `js/pm-sharing-dashboard.js`, `css/pm-admin.css`, `admin.html`, `package.json`.

**Produces, `js/pm-sharing-dashboard.js`:**
- `S.tab: 'all' | 'groups'`, `showTab(tab)`; tabs drawn only when `window.PMShareGroups` is loaded
- `modelOf(picked, all)`: today's `buildModel` after the filter; `buildModel` calls it
- `sheetModel(src?)`: `src = { name, rows }` for a group, none for the page; adds `metaRows: [label, value][]`
- `ui`: `{ esc, icon, pillsFor, labelFor, completedText, shortText, mainStatus, plural, clampPct, inYear }`

**Produces, `window.PMShareGroups`:** `mount(host, { results, canEdit })`, `leaveOk(): boolean`, `load()`, `toggle(id)`, `openGroup(id)`,
`newGroup()`, `save()`, `remove()`, `setName(v)`, `setQuery(v)`, `setPartner(v)`, `picked(): row[]`, `source(): { name, rows }`, `_state`

**Changed while building:** `js/pm-sharing.js` stays untouched; the refusals' plain words are in the groups file, the pattern
of `js/pm-sharing-items.js`.

- [x] Test: total equals `combine()` of the same rows; search, partner and year leave the total alone; a ticked project of another year stays listed; not counted, loss, personal items; a missing project's sentence; save sends the right arguments; the five Review Focus cases; asks before losing changes; other owner accounts get no Save or Remove; staff fetch nothing; migration missing; load failure shows Retry; only this file names `pm_sg_`.
- [x] Build it. Run `node tests/pm-sharing-groups.test.js`, `tests/pm-sharing.test.js`, `tests/pm-sharing-items.test.js`, expect all ok.

### Task 3: Print, PDF and CSV of a group

**Files:** `js/pm-sharing-dashboard.js`, `tests/pm-sharing-groups.test.js`.

**Produces:** `print(src?)`, `downloadPdf(src?)`, `downloadCsv(src?)`, `metaLines(src?)`. The group's name takes the place of the
filter lines ("Group"), "Picked projects" when it is not saved. File names carry the group's name.

- [x] Test: the printed page and the CSV hold only the ticked projects, the name and `combine()`'s totals; the PDF model is `sheetModel(src)`; the page's own print and CSV are unchanged; hostile names are safe.
- [x] Build it, run the same three files, expect all ok.

### Task 4: Fence, docs, full check

**Files:** `tests/money-math.test.js`, `docs/DATABASE_SCHEMA.md`, `docs/ARCHITECTURE.md`, `CLAUDE.md`, the spec's status line.

- [x] Fence: no `pm_sg_`, `PMShareGroups` or `pm_sharing_groups` in the money, finance, allocation or cash-advance files, nor in `js/pm-sharing.js`'s calculation.
- [x] Update the docs. Run `npm test` and `npm run test:sql`, expect all ok. Look at the real files in the browser with made-up data at 1520, 1024 and 390 px.
