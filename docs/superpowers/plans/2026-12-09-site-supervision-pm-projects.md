# Site supervision: Project Management projects in the site list — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every Project Management project that is not Completed or Terminated can be given a site supervisor, and the office lists group sites by system.

**Architecture:** Migration 0133 redefines one internal SQL function, `sr_company_sites(uuid)`; every site reader (assigning, the phone, the president's page, reminders, emails, photo folders) already goes through it. The office screen (`js/daily-reports-admin.js`) groups its two site pickers into "Project Control" and "Project Management".

**Tech Stack:** PostgreSQL (Supabase), PGlite tests, vanilla JS, Node test files.

**Spec:** `docs/superpowers/specs/2026-12-09-site-supervision-pm-projects-design.md` (approved 9 Dec 2026)

## Global Constraints

- Migration file: `supabase/migrations/0133_site_supervision_pm_projects.sql`; next number after it 0134.
- Project Management half of the list: `coalesce(c.status, 'active')` **not in** `('completed', 'terminated')`, compared after `lower(btrim(...))`; owner rule unchanged (`c.owner_id = p_owner or c.owner_id is null`); name rule unchanged (`coalesce(nullif(btrim(c.project_name), ''), btrim(c.client_name))`, non-empty).
- Project Control half of `sr_company_sites` is byte-for-byte the 0130 text.
- `sr_company_sites` stays internal: `revoke all ... from public, anon, authenticated`, no grant. End with `notify pgrst, 'reload schema';`.
- Group labels, exactly: `Project Control`, `Project Management` (Project Control first). An empty group is not drawn.
- Nothing writes `construction_projects`; nothing reads or writes a peso.
- No commits (the owner commits by hand); never `npm run build`.

## Review Focus

1. A Project Management status typed with other casing or spaces (`'Completed '`) — must still drop off (P1 pins it).
2. Status `on-hold` (with a hyphen, as `js/pm-admin.js` stores it) — must be listed (P1).
3. An assigned Project Management project that becomes Completed — the site leaves the list and the supervisor's card reads "site removed"; turning it back on brings it back (P3).
4. A Project Management project of another company (`owner_id` set to someone else) — never listed or assignable (P2).
5. The same name in both systems — appears once under each group, with distinct values (G15).

---

### Task 1: Migration 0133 — the site list takes unfinished Project Management projects

**Files:**
- Create: `supabase/migrations/0133_site_supervision_pm_projects.sql`
- Test: `supabase/tests/sr_daily_report.pglite.mjs` (new section P at the end, before the summary line)
- Test: `tests/money-math.test.js` (§AC, after the 0132 check)
- Docs: `supabase/migrations/README.md` (0133 entry; next 0134; mark 0132 LIVE, applied and verified 8 Dec 2026), `docs/DATABASE_SCHEMA.md` (### 0133 section), `docs/superpowers/specs/2026-12-06-site-supervisor-daily-report-design.md` (one pointer line: since 0133, Project Management sites are those not Completed/Terminated)

**Interfaces:**
- Produces: `sr_company_sites(p_owner uuid) returns table (project_system text, project_id uuid, name text)` — same signature as 0130.

- [ ] **Step 1: Write section P (failing)** — `const M133 = mig('0133_site_supervision_pm_projects.sql');` beside M132. Section P: record the `pc` rows of `sr_company_sites(OWNER)`, then `db.exec(M133)` twice, then add Project Management fixtures with `insert into construction_projects (project_name, client_name, owner_id, status)`: `PM Pending`/`pending_agreement`/null owner, `PM Ready`/`ready`/null, `PM Hold`/`on-hold`/null, `PM Blank`/null status/null, `PM Done`/`completed`/null, `PM Term`/`terminated`/null, `PM Done Caps`/`'Completed '`/null, `PM Other Co`/`ready`/OTHER_OWNER.
  - `P1 not-finished Project Management projects are listed; completed, terminated (any casing) and Project Control are as before` — pm names from `sr_company_sites(OWNER)` equal `['Client House', 'Named Villa', 'PM Blank', 'PM Hold', 'PM Pending', 'PM Ready']` sorted; the `pc` rows equal the ones recorded before 0133.
  - `P2 assign a pending project; completed, terminated and another company's project are NOT_A_SITE` — `assign(OWNER, SUP1, 'pm', PM_PEND)` ok and `sr_supervisor_list().sites` has PM_PEND with `supervisor_id` SUP1; `refused(assign(OWNER, SUP1, 'pm', X), 'NOT_A_SITE')` for PM_DONE, PM_TERM, PM_OTHER.
  - `P3 an assigned project that becomes completed leaves the list and reads as removed; back to ready, it returns` — after `update construction_projects set status = 'completed' where id = PM_PEND`: `sr_site_name(OWNER,'pm',PM_PEND)` is null, `sr_supervisor_list().sites` lacks it, SUP1's `sites` entry for it has `name` null; after `status = 'ready'`: name `'PM Pending'` again.
  - `P4 sr_company_sites stays internal` — `has_function_privilege('authenticated'|'anon', 'sr_company_sites(uuid)', 'execute')` both false.
- [ ] **Step 2: Run** `cd supabase/tests && node sr_daily_report.pglite.mjs` — Expected: FAIL (ENOENT for the 0133 file).
- [ ] **Step 3: Write `0133_site_supervision_pm_projects.sql`** — header comment (what, why, owner decision 9 Dec 2026 option A, outside the money model, run after 0132); `create or replace function sr_company_sites` per Global Constraints; revoke; `notify pgrst`.
- [ ] **Step 4: Run** the PGlite file — Expected: all pass (81 + 4).
- [ ] **Step 5: §AC money check** — `test('0133 writes no money table', …)` mirroring the 0132 check (same strip, same table regex, `mig.length > 300`), plus: `ok(!/construction_projects\s+set|update\s+(public\.)?construction_projects/i.test(mig), '0133 writes no Project Management project')`. Run `node tests/money-math.test.js` — Expected: 287 passed.
- [ ] **Step 6: Docs** listed under Files. Then `node tests/site-report.test.js` and `node tests/site-report-email.test.js` — Expected: 95 and 18 passed.

### Task 2: Office pickers grouped by system

**Files:**
- Modify: `js/daily-reports-admin.js` (`histToolbar`, `paintSup`; one new helper)
- Modify: `admin.html` (`js/daily-reports-admin.js?v=20261209a`)
- Test: `tests/site-report.test.js` (new G15, G16; E6 version pin for daily-reports-admin moves to `20261209a`)

**Interfaces:**
- Consumes: site objects `{ system: 'pc'|'pm', project_id, name }` (unchanged shape from `sr_supervisor_list().sites` and `sr_day().sites`).
- Produces: `siteOptions(sites, valueOf, selectedValue) -> string` inside the module: `<optgroup label="Project Control">…</optgroup><optgroup label="Project Management">…</optgroup>`, server order kept inside each group, empty group omitted, names escaped.

- [ ] **Step 1: Write G15, G16 and the E6 change (failing)**
  - `G15 Assign a site groups Project Control and Project Management; a name in both shows once in each` — `gPage({ supImpl: () => ({ due_time: '17:00', supervisors: [{ id: F_U2, name: 'Ramon Cruz', email: 'r@x.ph', status: 'active', sites: [] }], sites: [{ system: 'pc', project_id: G_SITE_A, name: 'Christmas Tree Installation' }, { system: 'pm', project_id: G_SITE_B, name: 'Christmas Tree Installation' }, { system: 'pm', project_id: '33333333-3333-4333-8333-333333333333', name: 'Los Churreros Baliuag' }], log: [] }) })`; the Supervisors HTML has `<optgroup label="Project Control">` before `<optgroup label="Project Management">`; `value="pc:` + G_SITE_A inside the first group, `value="pm:` + G_SITE_B and Los Churreros inside the second; `(h.match(/Christmas Tree Installation/g) || []).length === 2`.
  - `G16 History site filter groups by system; no empty group; the chosen site stays selected` — a day with only `pc` sites: toolbar has `<optgroup label="Project Control">` and no `Project Management`; after `pick('hist.site', 'site:pc:' + G_SITE_A)` the option for it carries ` selected`.
  - E6: `daily-reports-admin.js?v=20261209a`; `site-report-core` and `site-report-data` stay `?v=20261208d`. The same test's "version moved on" loop (which looks for `?v=20261208`) checks `daily-reports-admin` for `?v=20261209a` instead.
- [ ] **Step 2: Run** `node tests/site-report.test.js` — Expected: G15, G16, E6 FAIL; the rest pass.
- [ ] **Step 3: Implement** `siteOptions` and use it in both pickers (assign values stay `system:project_id`; history values stay `siteKey(s)`); bump the `admin.html` version.
- [ ] **Step 4: Run** `node tests/site-report.test.js` — Expected: 97 passed. `node --check js/daily-reports-admin.js` — no output.
- [ ] **Step 5: Whole check** — `npm test` (Expected: only the owner's known materials-quotation E3/E5 fail; run the suites after it by hand: pc-expense-reports, ojt-web, site-report, site-report-push, site-report-email — all pass) and `cd supabase/tests && node sr_daily_report.pglite.mjs` (all pass).
