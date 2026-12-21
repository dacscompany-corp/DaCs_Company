# Office-entered requests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner or active staff type in a request a worker sent by Messenger; it is saved as an ordinary request
in that worker's name and flows through Queue, Shopping list, Purchasing and Materials Quotation.

**Architecture:** A new office-only `security definer` function `pr_office_submit_request` (migration 0136) runs the
phone's checks and writes the same rows as the phone's `pr_submit_request`, with `requester_id` = the worker and a new
fixed column `pr_requests.entered_by` = the office account. A **New request** form opens in the Queue's pop-up
(`js/requests-admin-new.js`, pure half exported under Node for tests). Small label changes show "entered by office".

**Tech Stack:** PostgreSQL (Supabase) plpgsql/sql functions; plain HTML + vanilla JS (no build step); Node test
scripts (`npm test`) and PGlite SQL suites (`npm run test:sql`).

**Spec:** `docs/superpowers/specs/2026-12-14-office-entered-requests-design.md` (approved 14 Dec 2026)

## Global Constraints

- The phone's `pr_submit_request` (0090) is **not changed**: 0136 must not contain `function pr_submit_request`.
- Migration number **0136**; if another migration lands first, the next free number (never reuse).
- Every new/redefined function: `security definer`, `set search_path = public`; grants
  `revoke all … from public, anon; grant execute … to authenticated` for the RPC; `pr_request_doc` stays internal
  (`revoke all … from public, anon, authenticated`).
- Office test: `pr_is_office()`; company: `data_owner_id()`.
- Worker rule (from `pr_office_people`): role in (`worker`, `teamLeader`), `coalesce(status,'active') = 'active'`,
  `coalesce(owner_id, id) = data_owner_id()`.
- Dates: Manila; never `toISOString().slice(0,10)` for a day key (use `RA.manilaDayKey`).
- No peso amounts anywhere in this feature; nothing touches expenses, purchases or Spent / Earned / Profit.
- Screen words are the spec's (§6.4, §6.5) verbatim.
- **Do not commit or push.** The owner commits by hand. Each task ends with tests green and files left uncommitted.

## Review Focus

1. **Save pressed twice / a retry after a timeout** — one request only (same op id). Tests: Task 1 `OE5`, Task 3
   `NR-UI-3`.
2. **A request crafted for another company's worker or project, or an inactive worker** — refused
   (`NOT_A_WORKER` / `DESTINATION_CLOSED`), nothing written. Tests: Task 1 `OE2`, `OE3`, `OE6`.
3. **A Catalogue item switched off between search and Save** — `BAD_CATALOG_ITEM`, the form keeps its rows and says
   "Pick it again". Tests: Task 1 `OE8`, Task 3 `NR-UI-4`.
4. **A team leader in two teams, or a worker removed from the team after the form opened** — no team pre-picked when
   there are two; `NOT_IN_TEAM` reads the form's sentence, not the Setup screen's "Add this person to the team first."
   Tests: Task 2 `NR4`, `NR8`; Task 1 `OE7`.
5. **Needed-by day and quantity typed loosely** ("1,000", yesterday's date) — refused in the browser with a sentence,
   never sent as a wrong value. Tests: Task 2 `NR2`, `NR3`.

---

### Task 1: Migration 0136 — `entered_by`, `pr_office_submit_request`, `pr_request_doc` + server tests

**Files:**
- Create: `supabase/migrations/0136_office_entered_requests.sql`
- Create: `tests/office-entry.test.js` (static SQL checks; Task 2/3 add to it)
- Modify: `supabase/tests/wr_readiness.pglite.mjs` (new section **OE** just before the final summary — the only PGlite
  suite where requests are sent end to end with the Work Readiness trigger, W41)
- Modify: `package.json` (`test`: add `node tests/office-entry.test.js` after `materials-quotation.test.js`)
- Modify: `supabase/migrations/README.md` (canonical order: 0136), `docs/DATABASE_SCHEMA.md` (`pr_requests.entered_by`)

**Interfaces:**
- Produces: column `pr_requests.entered_by uuid references profiles(id)` (null = sent from the phone).
- Produces: `pr_office_submit_request(p_op uuid, p_worker uuid, p_request jsonb) returns jsonb` — input and result
  exactly as spec §6.2; errors `OFFICE_ONLY`, `BAD_OPERATION`, `NOT_A_WORKER`, `DESTINATION_CLOSED`, `NOT_IN_TEAM`,
  `NO_LINES`, `TOO_MANY_LINES`, `BAD_LINE`, `BAD_QUANTITY`, `URGENT_NEEDS_REASON`, `BAD_CATALOG_ITEM`.
- Produces: `pr_request_doc(uuid, boolean)` = 0090's text plus exactly one key, `'entered_by_name', case when
  r.entered_by is null then null else pr_person_name(r.entered_by) end,` placed right after the `'requester_name'`
  key.
- Produces: event `pr_events.kind = 'submitted'`, `actor_id` = office account, detail
  `{ lines, batch_id, entered_for, entered_for_name }`; `pr_ops.kind = 'office_submit'`.

- [ ] **Step 1: Write the failing static tests** in `tests/office-entry.test.js` (same harness style as
  `tests/workmate-requests-office.test.js`: `test()`, `assert()`, `fnBlock()` over comment-stripped SQL):
  - `S1 0136 exists and adds entered_by` — matches `/alter table pr_requests add column if not exists entered_by uuid references profiles\(id\)/`.
  - `S2 the phone's save step is untouched` — 0136 has no `function pr_submit_request`; `fnBlock('pr_submit_request')`
    of 0090 still contains `pr_is_requester()`.
  - `S3 pr_office_submit_request is office-only, definer, pinned` — block contains `security definer`,
    `set search_path = public`, `if not pr_is_office() then` before the first `insert`, `'OFFICE_ONLY'`.
  - `S4 the worker rule` — block contains `role in ('worker', 'teamLeader')`, `coalesce(p.status, 'active') = 'active'`,
    `coalesce(p.owner_id, p.id) =` and `'NOT_A_WORKER'`.
  - `S5 the phone's line checks are all there` — each of `'NO_LINES'`, `'TOO_MANY_LINES'`, `> 100`, `'BAD_LINE'`,
    `'BAD_QUANTITY'`, `<> round(v_qty, 3)`, `'URGENT_NEEDS_REASON'`, `'BAD_CATALOG_ITEM'` appears.
  - `S6 retry-safe` — `pg_advisory_xact_lock(hashtext('pr_op:'` and `from pr_ops` lookup before the insert, and
    `insert into pr_ops` with `'office_submit'`.
  - `S7 who and for whom` — the `pr_requests` insert lists `entered_by` with `auth.uid()` (via a variable) and
    `requester_id` from `p_worker`; the event detail has `'entered_for'` and `'entered_for_name'`.
  - `S8 never stores phone-only fields` — block has no `ref_kind`, `ref_id`, `intended_member_id` assignment from input.
  - `S9 pr_request_doc is 0090's plus one key` — remove the single `'entered_by_name', …,` line from 0136's block; the
    rest equals 0090's block (CRLF-normalised, whitespace as-is).
  - `S10 grants` — `revoke all on function pr_office_submit_request(uuid, uuid, jsonb) from public, anon;`,
    `grant execute … to authenticated;`, and `revoke all on function pr_request_doc(uuid, boolean) from public, anon, authenticated;`.

- [ ] **Step 2: Run** `node tests/office-entry.test.js` — Expected: FAIL (`missing …0136…`).

- [ ] **Step 3: Write `0136_office_entered_requests.sql`.** Header comment in the house style (WHAT / NO MONEY /
  the phone's function untouched / spec path). `pr_office_submit_request` follows spec §6.2 steps 1–11 in order;
  copy the phone's line loop from 0090 for the checks, minus refs and intended member. Project check (step 5): a
  `folders` row `f` with `f.id = folder_id`, `f.owner_id = owner`, `f.parent_folder_id is null`,
  `f.completed_at is null`, `coalesce(btrim(f.name),'') <> ''`; and `work_id = folder_id` or a child `c` with
  `c.parent_folder_id = folder_id`, `c.completed_at is null`, named. Bad uuid text in `folder_id` / `work_id` →
  `DESTINATION_CLOSED`, in `team_id` → `NOT_IN_TEAM` (as the phone). `pr_request_doc`: 0090's text + the one key.

- [ ] **Step 4: Run** `node tests/office-entry.test.js` — Expected: PASS (S1–S10).

- [ ] **Step 5: Write the failing PGlite checks** in `wr_readiness.pglite.mjs`, section `OE` after W53. Load
  `M136`; exec its `alter table` line and `fnText(M136, 'pr_office_submit_request')` (add stand-ins only if PGlite
  lacks something). Add fixtures: an inactive worker `INACT`, a worker of `OTHER`'s company `OTHERW`, a completed
  project `DONE`, a completed Additional Works child of `S`. Checks:
  - `OE1 office saves a request in the worker's name` — as `STAFF`, request for `WORKER` on `S`, team `TS`, one
    material + one tool → `requester_id = WORKER`, `entered_by = STAFF`, 2 lines, 2 portions in
    `pr_batch_for(OWNER, now())`, event actor `STAFF` with `detail.entered_for = WORKER`; the material line is tagged
    by Work Readiness from `TS` (as W41).
  - `OE2 refuses non-office callers` — as `WORKER` and as `LEADER` → `OFFICE_ONLY`; nothing inserted.
  - `OE3 refuses a worker who isn't an active worker/leader of this company` — `INACT`, `OTHERW`, `STAFF` as
    `p_worker` → `NOT_A_WORKER`.
  - `OE4 the office is not held to the phone's open gate` — `pr_project_settings.allow_requests = false` for `S` and
    hidden from Time In → still saved; `DONE`, the completed child of `S`, folder `R` with work `SAW` (not
    `R`'s child) and `'not-a-uuid'` → `DESTINATION_CLOSED`.
  - `OE5 retry-safe` — the same `p_op` twice returns an equal result and one request; a different `p_op` makes a second.
  - `OE6 another company's project` — `OTHER`'s folder → `DESTINATION_CLOSED`.
  - `OE7 team must hold the worker` — a team the worker isn't in → `NOT_IN_TEAM`; no team → saved with `team_id` null.
  - `OE8 line checks match the phone's` — 0 lines `NO_LINES`; 101 `TOO_MANY_LINES`; quantity `0`, `1.2345` →
    `BAD_QUANTITY`; urgent without reason → `URGENT_NEEDS_REASON`; inactive Catalogue item → `BAD_CATALOG_ITEM`.
  - `OE9 phone-only fields are ignored` — `ref_kind`, `ref_id`, `intended_member_id` in a line are not stored.
  - `OE10 grants` — `authenticated` may execute `pr_office_submit_request(uuid,uuid,jsonb)`, `anon` may not.

- [ ] **Step 6: Run** `node supabase/tests/wr_readiness.pglite.mjs` — Expected: FAIL before Step 5's exec lines
  load 0136, PASS after (all W and OE checks).

- [ ] **Step 7: Run** `npm test` — Expected: every suite passes. Update the two `pr_request_doc` fences if they
  now read the latest copy (`tests/workmate-history.test.js` reads 0090 by name — expected unchanged).

- [ ] **Step 8: Docs** — `DATABASE_SCHEMA.md`: `pr_requests.entered_by` (null = phone; office account that typed it;
  set once by `pr_office_submit_request`). `supabase/migrations/README.md`: add 0136. Leave uncommitted.

### Task 2: The form's pure half (`js/requests-admin-new.js`)

**Files:**
- Create: `js/requests-admin-new.js` — IIFE like `requests-admin-core.js`; under Node `module.exports = pure`.
- Modify: `tests/office-entry.test.js` (requires the real file)

**Interfaces:**
- Consumes: `RA.parseQty`, `RA.manilaDayKey`, `RA.cutoffLabel`, `RA.formatDay`, `RA.catalogMatches`, `RA.itemLabel`,
  `RA.errorMessage` (in Node, require `./requests-admin-core.js` for them).
- Produces (all pure):
  - `teamOptions(teams, workerId) → { options: [{id, name}], picked: id|null }` — the worker's current teams only
    (from `pr_office_teams` rows' `members`, active teams); `picked` set only when there is exactly one.
  - `rowFromItem(item) → { kind, catalog_item_id, description, spec, unit, category, qty: '', urgent: false,
    reason: '', neededBy: '' }`; `typedRow(kind) → same shape with catalog_item_id null`.
  - `validate(form, todayKey) → { ok: true } | { ok: false, message }` — form = `{ workerId, folderId, workId,
    teamId, note, rows }`.
  - `payload(form) → { folder_id, work_id, team_id, note, lines: [...] }` — the phone's shape (spec §6.2), quantity as
    a number, `needed_by` only when urgent.
  - `weekLine(nowMs, batches) → 'This week's batch: cutoff Sat 20 Dec 12:00 noon · buy Mon 22 Dec'` — the cutoff is the
    first Saturday 12:00 Manila strictly after now (`pr_cutoff_after`'s rule); buy = the existing batch's
    `purchase_on` when one has that cutoff, else Saturday + 2 days.
  - `defaultNote(officeName) → 'Entered by the office (' + officeName + ') from Messenger.'`
  - `duplicateRow(rows, index) → boolean` — the same `catalog_item_id` (or same description + unit for typed rows)
    earlier in the list.
  - `errorText(e) → string` — spec §6.5's table first, then `RA.errorMessage`.

- [ ] **Step 1: Write the failing tests** (`NR…` in `tests/office-entry.test.js`):
  - `NR1 validate needs a worker, a project and at least one item` — messages: "Pick who sent it.",
    "Pick the project.", "Add at least one item."
  - `NR2 quantity` — `'1,000'`, `'0'`, `'1.2345'`, `''` → "Quantities must be more than 0, with up to 3 decimals.";
    `'2.5'` ok.
  - `NR3 urgent` — urgent without reason or day → "An urgent item needs a reason and a needed-by day."; needed-by
    before `todayKey` → "The needed-by day can't be before today."; today ok.
  - `NR4 teamOptions` — worker in one team → picked; in two → `picked: null`, both listed; in none → `[]`; an inactive
    team (`active: false`) is not listed. (`pr_office_teams` (0111) already returns current members only.)
  - `NR5 payload` — Catalogue row keeps `catalog_item_id`; typed row has `catalog_item_id: null`; `needed_by` /
    `urgent_reason` absent unless urgent; `work_id` defaults to `folder_id`; empty team → `team_id: null`.
  - `NR6 weekLine` — at Fri 19 Dec 2026 18:00 Manila → cutoff Sat 20 Dec 12:00 noon, buy Mon 22 Dec; at Sat 20 Dec
    12:00 exactly → Sat 27 Dec (missed); a batch with `purchase_on` moved to Tue 23 Dec → "buy Tue 23 Dec".
  - `NR7 defaultNote and duplicateRow` — exact note text; second cement row → true; first → false.
  - `NR8 errorText` — every code in spec §6.5 gives its sentence verbatim; in particular `NOT_IN_TEAM` → "This worker
    is no longer in that team. Pick another team or No team." (not core's Setup text) and `BAD_QUANTITY` → the §6.5
    sentence (not core's); an unknown code → core's fallback.

- [ ] **Step 2: Run** `node tests/office-entry.test.js` — Expected: NR1–NR8 FAIL (`requests-admin-new.js` missing).
- [ ] **Step 3: Implement the pure functions** with the signatures above.
- [ ] **Step 4: Run** `node tests/office-entry.test.js` — Expected: PASS. Leave uncommitted.

### Task 3: The New request form and the Queue button

**Files:**
- Modify: `js/requests-admin-new.js` (browser half, after the Node export)
- Modify: `js/requests-admin-queue.js` (primary button, pseudo id, reload and open the new request, empty-state text)
- Modify: `admin.html` (script tag after `requests-admin-detail.js`, `?v=20261214a`; bump `requests-admin-queue.js`
  and `requests-admin-core.js` cache-busters)
- Modify: `css/requests-admin.css` only if the form needs rules the pop-up lacks
- Modify: `tests/office-entry.test.js`

**Interfaces:**
- Consumes: Task 2's pure functions; `RA.rpc`, `RA.esc`, `RA.icons`; RPCs `pr_office_people()`, `pr_office_projects()`,
  `pr_office_teams()`, `pr_office_catalog()`, `pr_office_batches()`, `pr_office_submit_request(p_op, p_worker,
  p_request)`.
- Produces: `RequestsAdmin.renderNewRequest(panel, { onSaved(requestId), onDirty(bool) })`.

- [ ] **Step 1: Write the failing static tests** (`NR-UI…`, reading the source files):
  - `NR-UI-1 the Queue has the button` — `requests-admin-queue.js` passes `primary: { label: 'New request'` and routes
    its pseudo id to `RA.renderNewRequest`; empty text contains "or when the office enters one."
  - `NR-UI-2 admin.html loads the form` — `js/requests-admin-new.js?v=` appears after `requests-admin-detail.js`.
  - `NR-UI-3 one operation id per form` — `crypto.randomUUID()` called once when the form opens (not inside the save
    handler); Save is disabled while saving.
  - `NR-UI-4 a refusal keeps the rows` — the save handler's catch shows `errorText(e)` and does not reset `rows`.
  - `NR-UI-5 projects` — completed projects (`completed: true`) are left out of the project list.
  - `NR-UI-6 leaving asks first` — the discard sentence "Discard this request? The items you added will be lost."
  - `NR-UI-7 a repeated item is flagged` — rows for which `duplicateRow` is true show "Already on this request".
  - `NR-UI-8 the note starts filled` — the note box's first value is `defaultNote(<signed-in office name>)`.
- [ ] **Step 2: Run** `node tests/office-entry.test.js` — Expected: NR-UI-1…8 FAIL.
- [ ] **Step 3: Build the form** per spec §6.4's sketch and words (title "New request", the two-line sub, Who sent it
  / Project / Work / Team / Items / Note / week line / Cancel / Save request). Work select only when the project has
  open Additional Works (read them the way the Queue's destination pickers do). Catalogue search uses
  `RA.catalogMatches` over both kinds plus aliases and brand. On success: `onSaved(result.request_id)`; the Queue sets
  `ui.selectedId` to it and reloads so the new request opens.
- [ ] **Step 4: Run** `node tests/office-entry.test.js` and `node --check js/requests-admin-new.js
  js/requests-admin-queue.js` — Expected: PASS, no syntax errors. Leave uncommitted.

### Task 4: "Entered by office" on the Queue card, the pop-up and the history

**Files:**
- Modify: `js/requests-admin-core.js` (`eventText` 'submitted')
- Modify: `js/requests-admin-queue.js` (`rowOf` chip)
- Modify: `js/requests-admin-detail.js` (Details and Note card)
- Modify: `tests/requests-admin.test.js`

**Interfaces:**
- Consumes: `entered_by_name` from `pr_request_doc` (Task 1); event detail `entered_for_name` (Task 1).

- [ ] **Step 1: Write the failing tests:**
  - in `tests/requests-admin.test.js`: `eventText` of `{ kind: 'submitted', detail: { entered_for: 'x',
    entered_for_name: 'Juan dela Cruz' } }` → `'Entered this request for Juan dela Cruz'`; with no `entered_for` →
    `'Sent the request'` (unchanged).
  - in `tests/office-entry.test.js`: `rowOf` adds chip `{ text: 'Entered by office', tone: 'none' }` when
    `r.entered_by_name`; detail shows `'entered by ' + entered_by_name + ' (office)'` beside Requested by; the note card
    title is `'Note'` (not "Note from <worker>") when `entered_by_name` is set.
- [ ] **Step 2: Run** both test files — Expected: the new checks FAIL.
- [ ] **Step 3: Implement** the three small changes.
- [ ] **Step 4: Run** `npm test` — Expected: all suites PASS. Leave uncommitted.

### Task 5: Rules line, live migration and checks in the real app

**Files:**
- Modify: `CLAUDE.md` (one bullet under Money invariants, near Work Readiness: "**Office-entered requests (0136)** —
  the office types in a worker's request (Messenger) through `pr_office_submit_request` only: saved in the worker's
  name, `entered_by` fixed, never the phone's `pr_submit_request`; no money. Spec: `docs/superpowers/specs/2026-12-14-office-entered-requests-design.md`.")

- [ ] **Step 1:** Add the CLAUDE.md line; run `npm test` — Expected: PASS.
- [ ] **Step 2: Ask the owner to apply 0136** (or apply it with their explicit OK). Then verify live: the column
  exists; `pr_office_submit_request` exists with the grants of S10; `pr_request_doc` returns `entered_by_name`.
- [ ] **Step 3: Browser check as owner** (`admin.html`, Chrome — Turnstile fails in the built-in pane): enter a
  request for a **test** worker with one Catalogue item and one typed item → Queue card shows **Entered by office**;
  pop-up shows who entered it; Shopping list lists both lines; Materials Quotation shows the Catalogue item's prices
  and the typed item under "Match to the catalogue first". Double-click Save → one request.
- [ ] **Step 4: Browser check as staff** — the same form works; no peso amount appears in it.
- [ ] **Step 5: Phone check** — the test worker's WorkMate shows it in My requests with the pre-filled note (a test
  account; never a real worker's without asking).
- [ ] **Step 6: Clean up** the test requests by named ids only (cancel them through the office, or delete only rows
  you name with the owner's OK); real requests untouched. Report what was checked and what was not.
