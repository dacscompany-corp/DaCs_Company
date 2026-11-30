# Work Readiness — Release 1 (server + office) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Per project, the office marks which BOQ scopes can start. Request lines get their scope automatically, and the Shopping list splits into **Can buy now · On hold · All**. Buying an on-hold item early records a reason. The money model is untouched.

**Architecture:** One migration (**0124**) adds `wr_*` tables, all behind `security definer` functions (RLS on, no table policies). One function, `wr_line_state`, decides Can buy now / On hold. `pur_shopping_list` returns its answer. The early-buy record is taken inside `pur_cover_lines`, the one place covers are rebuilt, through a single added call. The office reaches the record functions through thin `wr_pur_*` wrappers that only pass the reasons along. The office side is a new `js/work-readiness*.js` family: the Scopes module, the setup, the scope picker and Bought early. Existing screens get small hooks that call it.

**Tech Stack:** Supabase Postgres (plpgsql, PGlite tests), vanilla JS office (`SplitView`), Node test scripts.

**Spec:** `docs/superpowers/specs/2026-11-27-boq-work-readiness-design.md` and its link page `docs/superpowers/specs/2026-11-27-work-readiness-materials-quotation-link.md` (the link page wins where they differ). Phone design (Release 2, for reference only): https://claude.ai/artifact/HS43FdzG2X4tKLQGfNTYFe

**Release 2 (WorkMate) is a separate plan:** `docs/superpowers/plans/2026-11-29-work-readiness-release2-workmate.md`. It builds on this one.

## Global Constraints

- Read `CLAUDE.md` and `docs/ARCHITECTURE.md` first. **Never run `npm run build`.**
- **Never commit or push.** The user commits by hand. Every task ends with a checkpoint that lists the changed files.
- Migration number **0124** (0123 exists locally and is unapplied; Materials Quotation's plan also named 0124, so it moves to the next free number when it is built). Never reuse a number. Applying it live is a **separate step the user approves**.
- **BOQ is read-only:** nothing writes `boq_documents`.
- **No pesos:** no `wr_*` function or `js/work-readiness*.js` reads or returns an amount, price or rate, except the BOQ line rates used only inside the % complete calculation.
- **Money model untouched:** no `wr_` symbol in `_projSpent` / `_projEarned` / `_projMargin` / `_recognisedProfit`. A purchase's cost, covers, op ids and Reconciliation are byte-identical with or without Work Readiness.
- **The server never refuses a purchase** because of Work Readiness. Only the office screen requires the reason.
- **Only `js/work-readiness*.js` calls `wr_*`** in the office JS. Other files call `window.WR.*`.
- **BOQ document per folder:** the folder's own BOQ with the most cost items, ties by `created_at, id` (the `ll_folder_progress` rule, 0113). Additional Works uses its own folder's BOQ, never the main project's.
- **Words (exact copy):** Scope · Scopes · Can start now · Started · Not started · Start it · Start all · Can buy now · On hold · "On hold · {scope}" · Needs a scope · Pick a scope · Scope no longer in the BOQ · Bought early · Reason missing · Add reason · "Why buy it before {scope} starts?" · "Why buy it before it has a scope?" · Work readiness. Never call a BOQ sub-item a "work"; never say "Waiting" for an on-hold line.
- Reason length: **1–300 characters** after trim.
- Tools (`pr_lines.kind = 'tool'`) are **never** on hold.
- Off by default. A work folder that is off, or has no BOQ, behaves **exactly as today**.

## Review Focus

1. **A re-imported or edited BOQ** (a sub-item id disappears): its lines show "Scope no longer in the BOQ" and count as on hold. Nothing errors, and no line loses its tag silently. *Test: Task 1, W6.*
2. **A purchase from today's phone app** (plain `pur_record`, no reasons) for an on-hold line: it is recorded, shows as Reason missing, and its covers and expense rows match a run with Work Readiness off. *Test: Task 4, W24–W25.*
3. **Switching a scope back after buying:** bought quantities stay. A later **correction** of that purchase creates no early-buy row for a line it already covered. A **replacement** moves the early-buy rows to the new purchase. *Test: Task 4, W27–W28.*
4. **Turning it on for a running project:** the preview counts equal the counts after Turn on. Turning it off brings back Can buy now everywhere, and turning it on again keeps the earlier switches and tags. *Test: Task 2, W13–W15.*
5. **Additional Works:** an AW child folder uses only its own BOQ, and a line requested on the main project never takes an AW scope. *Test: Task 1, W7.*

---

## File structure

| File | Responsibility |
|---|---|
| `supabase/migrations/0124_work_readiness.sql` (create) | Tables, RLS, BOQ reader, `wr_line_state`, automatic pick, setup, switches, early-buy recording, wrappers, office reads; replaces `pur_cover_lines` (+1 line) and `pur_shopping_list` (+1 field) |
| `supabase/tests/wr_readiness.pglite.mjs` (create) | Server rules on PGlite (checks W1–W30) |
| `js/work-readiness.js` (create) | `window.WR`: words, chips, the RPC calls (the only office caller of `wr_*`), scope picker, `record/correct/replace` wrappers, `addReason`, NavCounts `scopes` |
| `js/work-readiness-screen.js` (create) | Requests › **Scopes** module (tiles, tabs Scopes / Lines to tag / Bought early, scope pop-up) |
| `js/work-readiness-setup.js` (create) | The Work readiness switch + 4-step setup inside Setup › Projects' pop-up |
| `js/requests-admin-setup.js` (modify) | Calls `WR.setupSection(...)` in a project's pop-up |
| `js/requests-admin-detail.js` (modify) | Items (n): "Scope: …" line + **Change**, the On hold chip |
| `js/purchasing-admin-list.js` (modify) | The Can buy now · On hold · All switch, the scope chip, the Scope section in the line pop-up |
| `js/purchasing-admin-record.js` (modify) | The reason row on on-hold item cards; saves through `WR.record/correct/replace` |
| `js/purchasing-admin-purchases.js` (modify) | A purchase's pop-up: "Bought early · {scope}" lines, Reason missing + **Add reason** |
| `js/admin.js`, `admin.html` (modify) | Nav module `reqScopes`, `REQ_VIEWS`, section markup, script tags |
| `tests/work-readiness.test.js` (create) | Office fences and helpers |
| `tests/money-math.test.js` (modify) | Section **AA. Work Readiness moves no money** |
| `package.json` (modify) | Add the JS test to `test`, the SQL suite to `test:sql` |
| `docs/DATABASE_SCHEMA.md`, `docs/ARCHITECTURE.md` §4, `CLAUDE.md`, `supabase/migrations/README.md` (modify) | Docs |

---

### Task 1: Tables, BOQ reader and the "Can buy now" rule

**Files:**
- Create: `supabase/migrations/0124_work_readiness.sql` (sections 1–3)
- Create: `supabase/tests/wr_readiness.pglite.mjs`

**Interfaces:**
- Produces (tables): `wr_folders(work_folder_id pk, owner_id, enabled bool default false, turned_on_by/at, turned_off_by/at)`; `wr_scopes(owner_id, work_folder_id, sub_item_id text, cost_item_id text, label text, state text check in ('not_started','started') default 'not_started', changed_by, changed_at, changed_via text check in ('setup','office','phone'), primary key (work_folder_id, sub_item_id))`; `wr_scope_events(id, owner_id, work_folder_id, sub_item_id, label, from_state, to_state, via, note text default '', actor_id, created_at)`; `wr_assignments(id, owner_id, work_folder_id, sub_item_id, team_id uuid null → pr_teams, position text null, check exactly one of team_id/position)`; `wr_contract_scopes(id, owner_id, labor_contract_id → labor_contracts, work_name text default '', sub_item_id, unique (labor_contract_id, lower(btrim(work_name)), sub_item_id))`; `wr_line_scopes(line_id pk → pr_lines, owner_id, work_folder_id, sub_item_id text null, pick_from text[] default '{}', source text check in ('contract','team','position','picked','office','none'), set_by, set_at)`; `wr_line_scope_events(id, owner_id, line_id, from_sub_item, to_sub_item, source, actor_id, created_at)`; `wr_early_buys(id, owner_id, purchase_id → purchases, request_line_id → pr_lines, sub_item_id text null, scope_label text, reason text null check (reason is null or char_length(reason) between 1 and 300), via text check in ('office','phone'), recorded_by, recorded_at, reason_by, reason_at, unique (purchase_id, request_line_id))`; `wr_ops(op_id pk, owner_id, actor_id, kind, result jsonb, created_at)`.
- Produces (functions, internal, `revoke all from public, anon, authenticated`):
  - `wr_boq_scopes(p_folder uuid) returns table(cost_item_id text, cost_label text, division_no text, cost_pos int, sub_item_id text, sub_label text, sub_pos int, pct numeric)`. `pct` is 0–100, or null when the sub-item has no rated line items. Weighting is `ll_folder_progress`'s, per sub-item; reuse `ll_num` / `ll_truthy` (0113).
  - `wr_has_boq(p_folder uuid) returns boolean`. `wr_on(p_folder uuid) returns boolean` (enabled and has a BOQ).
  - `wr_line_state(p_line uuid) returns jsonb` → `{state: 'now'|'hold', why, sub_item_id, scope_name}`, where `why` ∈ `off · no_boq · tool · started · not_started · needs_scope · pick_scope · gone`.
- RLS: `enable row level security` on every `wr_*` table, **no policies**, `revoke all on table … from anon, authenticated`.

The rule `wr_line_state` follows, first match wins:

| Condition | state | why |
|---|---|---|
| line `kind = 'tool'` | now | tool |
| work folder not enabled | now | off |
| work folder has no BOQ | now | no_boq |
| no `wr_line_scopes` row, or `sub_item_id` null and `pick_from` empty | hold | needs_scope |
| `sub_item_id` null and `pick_from` non-empty | hold | pick_scope |
| `sub_item_id` not in `wr_boq_scopes(folder)` | hold | gone (`scope_name` = the `wr_scopes.label` copy) |
| `wr_scopes.state = 'started'` | now | started |
| otherwise (no `wr_scopes` row counts as not started) | hold | not_started |

- [ ] **Step 1: Write the suite skeleton and the failing checks W1–W7**

Copy the setup block of `supabase/tests/4_reconcile.pglite.mjs` (prBase + migrations 0085…0109). Add minimal `boq_documents(id, owner_id, folder_id, cost_items jsonb, created_at)` and `labor_contracts(id, owner_id, folder_id, worker_id, scope text, works jsonb default '[]', ended_at)` tables. Add the `ll_num` / `ll_truthy` bodies sliced from 0113. Then load 0124. Seed: company A with project P (folder), Additional Works child AW, a BOQ on P with cost item "II · ARCHITECTURAL…" (sub-items Ceiling Works `s-ceil`, Wall Works `s-wall`), and a BOQ on AW with one sub-item `s-aw`.

```js
ok(state(lineOff).state === 'now' && state(lineOff).why === 'off', 'W1 folder off → Can buy now');
ok(state(toolLine).why === 'tool', 'W2 a tool is never on hold');
ok(state(lineNoBoq).why === 'no_boq', 'W3 enabled folder without a BOQ → Can buy now');
ok(state(untagged).state === 'hold' && state(untagged).why === 'needs_scope', 'W4 untagged line → Needs a scope');
ok(state(ceilLine).why === 'not_started' && (await startScope('s-ceil'), state(ceilLine).why === 'started'), 'W5 started scope → Can buy now');
ok((await removeSubItem('s-wall'), state(wallLine).why === 'gone') && state(wallLine).scope_name === 'Wall Works', 'W6 sub-item removed from BOQ → Scope no longer in the BOQ');
ok(boqScopes(AW).every(s => s.sub_item_id === 's-aw') && !boqScopes(P).some(s => s.sub_item_id === 's-aw'), 'W7 Additional Works reads only its own BOQ');
```

- [ ] **Step 2: Run** `node supabase/tests/wr_readiness.pglite.mjs`. **Expected:** it fails because the migration file is missing.
- [ ] **Step 3: Write 0124 sections 1–3** (header comment naming the spec and the money rule; tables + RLS; `wr_boq_scopes`, `wr_has_boq`, `wr_on`, `wr_line_state`).
- [ ] **Step 4: Run** the suite. **Expected:** W1–W7 PASS.
- [ ] **Step 5: Checkpoint.** List the changed files for the user; do not commit.

---

### Task 2: Automatic pick, setup, preview, turn on / off

**Files:**
- Modify: `supabase/migrations/0124_work_readiness.sql` (section 4)
- Modify: `supabase/tests/wr_readiness.pglite.mjs`

**Interfaces:**
- Consumes: Task 1's tables, `wr_on`, `wr_boq_scopes`, `wr_line_state`.
- Produces:
  - `wr_fits(p_line uuid) returns table(sub_item_id text, source text)`. The candidates come from the first source that gives any: (1) the requester's linked labor contracts on the line's work folder that haven't ended, via `wr_contract_scopes` (`work_name = ''` covers a single-job contract); (2) `wr_assignments` of the request's `team_id`; (3) `wr_assignments` matching `lower(btrim(profiles.position))` of the requester.
  - `wr_autopick(p_line uuid, p_actor uuid) returns void`. One fit sets `sub_item_id` and `source`. Several set `sub_item_id` null, `pick_from` = the ids and `source = 'none'`. None sets `sub_item_id` null, `pick_from` `'{}'` and `source = 'none'`. It writes a `wr_line_scope_events` row. It only touches a line with no row or with `source = 'none'`.
  - Trigger `wr_lines_autopick` **after insert on `pr_lines`**: for `kind = 'material'` whose request's `work_folder_id` is `wr_on`, call `wr_autopick(new.id, null)`.
  - `wr_setup(p_folder uuid) returns jsonb` (office): `{folder:{id,name,is_main}, scopes:[{cost_item_id,cost_label,division_no,sub_item_id,label,pct,open_items,teams:[team_id],positions:[text],started}], teams:[{id,name}], positions:[text], contracts:[{id,worker_name,scope,works:[text],links:[{work_name,sub_item_id}]}], enabled}`. `positions` = distinct trimmed `profiles.position` of the company's active workers and team leaders.
  - `wr_setup_preview(p_folder uuid, p_setup jsonb) returns jsonb` → `{now:int, hold:int, needs:int}`. It counts open material lines with Still to buy > 0, computed **as if** `p_setup` were saved, and writes nothing.
  - `wr_turn_on(p_op uuid, p_folder uuid, p_setup jsonb) returns jsonb` → the same counts as the preview. **Owner accounts only** (`is_owner()`), else `OWNER_REQUIRED`. It replaces the folder's assignments and contract links, starts the listed scopes (never un-starts), upserts `wr_scopes` for every BOQ sub-item, sets `enabled = true`, autopicks the open lines, and logs events (`via 'setup'`). Called again while on, it saves an edited setup.
  - `wr_turn_off(p_op uuid, p_folder uuid) returns jsonb`. Owner only. It sets `enabled = false` and keeps all other rows.
  - `p_setup` shape: `{assign:[{sub_item_id, team_id}|{sub_item_id, position}], contracts:[{labor_contract_id, work_name, sub_item_id}], started:[sub_item_id]}`. An id not in the BOQ is refused `BAD_SCOPE`. A contract not on this folder, or from another company, is refused `BAD_SETUP`. A folder with no BOQ is refused `NO_BOQ`.
  - Write functions use `wr_ops` for op ids: a repeated op id returns the first result.

- [ ] **Step 1: Write the failing checks W8–W15**

```js
ok(scopeOf(lineByContract) === 's-ceil' && sourceOf(lineByContract) === 'contract', 'W8 contract link wins over team and position');
ok(sourceOf(lineByTeam) === 'team' && sourceOf(lineByPosition) === 'position', 'W9 team, then position');
ok(stateOf(lineTwoFits).why === 'pick_scope' && pickFrom(lineTwoFits).length === 2, 'W10 several fits → Pick a scope');
ok(stateOf(lineNoFit).why === 'needs_scope', 'W11 no fit → Needs a scope');
ok(await insertLineAfterOn() .then(id => scopeOf(id) === 's-ceil'), 'W12 a line sent after Turn on is picked by the trigger');
ok(deepEq(preview, await turnOn()), 'W13 preview counts equal Turn on counts');
ok((await turnOff(), allStates().every(s => s.state === 'now')), 'W14 off → everything Can buy now');
ok((await turnOn(), scopeOf(lineByContract) === 's-ceil' && scopeState('s-ceil') === 'started'), 'W15 on again keeps switches and tags');
ok(await refused(() => turnOnAs(STAFF), 'OWNER_REQUIRED'), 'W16 staff cannot turn it on');
ok(boqUnchanged(), 'W17 boq_documents byte-identical after setup, switches and tags');
```

- [ ] **Step 2: Run** the suite. **Expected:** W8–W17 FAIL (functions missing).
- [ ] **Step 3: Write section 4** with the signatures above.
- [ ] **Step 4: Run** the suite. **Expected:** W1–W17 PASS.
- [ ] **Step 5: Checkpoint.**

---

### Task 3: Switches, tagging and the office reads

**Files:**
- Modify: `supabase/migrations/0124_work_readiness.sql` (section 5)
- Modify: `supabase/tests/wr_readiness.pglite.mjs`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces (all office: `pr_is_office()` of the folder's company, else `OFFICE_REQUIRED`):
  - `wr_set_scope(p_op uuid, p_folder uuid, p_sub_item text, p_started boolean, p_note text default '') returns jsonb` → the scope card (below). It writes one event (`via 'office'`). No change is a no-op without an event.
  - `wr_start_all(p_op uuid, p_folder uuid, p_cost_item text) returns jsonb` → `{started:int}`. It writes one event per scope it changed.
  - `wr_tag_line(p_op uuid, p_line uuid, p_sub_item text) returns jsonb` → `wr_line_state`. `source = 'office'`, with an event. The id must be in the line's folder BOQ (`BAD_SCOPE`). Tools are refused `BAD_LINE`.
  - `wr_office_folders(p_project uuid) returns jsonb` → `[{work_folder_id, name, is_main, has_boq, enabled, now, hold, needs}]` for the project and its Additional Works children.
  - `wr_scopes_view(p_folder uuid) returns jsonb` → `{folder:{id,name,enabled,has_boq}, tiles:{now,hold,needs}, groups:[{cost_item_id,label,division_no,scopes:[card]}], to_tag:[{line_id,request_id,description,unit,still_to_buy,requester_name,team_name,why,pick_from:[{sub_item_id,label}]}], bought_early_allowed:boolean}`. A card is `{sub_item_id,label,state,pct,teams:[name],positions:[text],now,hold,changed_by_name,changed_at,changed_via}`.
  - `wr_scope_detail(p_folder uuid, p_sub_item text) returns jsonb` → `{card, items:[{line_id,request_id,description,unit,still_to_buy,state}], history:[{from_state,to_state,via,note,actor_name,created_at}]}`.
  - `wr_lines_state(p_lines uuid[]) returns jsonb` → `{line_id: wr_line_state}` for lines of the caller's company.
  - `wr_line_options(p_line uuid) returns jsonb` → `[{sub_item_id,label,cost_label,fits:boolean}]` in BOQ order.
  - `wr_counts() returns jsonb` → `{needs_scope:int}`: open material lines on enabled folders whose state `why` ∈ (needs_scope, pick_scope, gone).
- Grants: `revoke all … from public, anon; grant execute … to authenticated` on these.

- [ ] **Step 1: Write the failing checks W18–W22**

```js
ok((await setScope('s-wall', true), state(wallLine).why === 'started') && lastEvent('s-wall').via === 'office', 'W18 office starts a scope, history logged');
ok((await startAll('ci-arch')).started === 1, 'W19 Start all starts only the not-started scopes of that cost item');
ok((await tagLine(untagged, 's-ceil'), sourceOf(untagged) === 'office'), 'W20 office tags a line');
ok(await refused(() => setScopeAs(WORKER, 's-wall', true), 'OFFICE_REQUIRED'), 'W21 workers cannot switch from the office functions');
ok(view.tiles.now + view.tiles.hold === openMaterialLines() && !JSON.stringify(view).match(/rate|amount|price/i), 'W22 Scopes view counts every open line and carries no peso field');
```

- [ ] **Step 2: Run.** **Expected:** W18–W22 FAIL.
- [ ] **Step 3: Write section 5.**
- [ ] **Step 4: Run.** **Expected:** W1–W22 PASS.
- [ ] **Step 5: Checkpoint.**

---

### Task 4: Purchasing — Shopping list state, early buys, reasons

**Files:**
- Modify: `supabase/migrations/0124_work_readiness.sql` (section 6)
- Modify: `supabase/tests/wr_readiness.pglite.mjs`

**Interfaces:**
- Consumes: `wr_line_state`.
- Produces:
  - **Replace `pur_cover_lines`** with 0097's text **unchanged** plus one line just before its final `return v_out;`: `perform wr_note_early(p_purchase, p_actor, v_hist);`.
  - `wr_note_early(p_purchase uuid, p_actor uuid, p_hist jsonb) returns void` (internal). For each `request_line_id` this purchase now covers that is **not** in `p_hist`, and whose `wr_line_state.state = 'hold'`, it inserts `wr_early_buys` with `sub_item_id`, `scope_label`, `via` (`'phone'` when `purchases.source = 'workmate'`, else `'office'`) and `reason` = `current_setting('dacs.wr_reasons', true)::jsonb ->> request_line_id` (null when absent or blank). It uses `on conflict do nothing`.
  - Trigger `wr_follow_replace` **after update of `replaced_by` on `purchases`**: moves the old purchase's `wr_early_buys` to the new one.
  - `wr_pur_record(p_op uuid, p_body jsonb, p_reasons jsonb) returns jsonb`, `wr_pur_correct(p_op uuid, p_purchase uuid, p_body jsonb, p_reason text, p_reasons jsonb) returns jsonb` and `wr_pur_replace(...)` (same shape). Each sets `dacs.wr_reasons` (transaction-local) to `p_reasons` (a `{request_line_id: reason}` object; each reason trimmed and 1–300 characters, else `BAD_REASON`). Then it returns the matching `pur_*` call **unchanged**, and clears the setting.
  - **Replace `pur_shopping_list`** with 0104's text **unchanged** plus one key in the line doc: `'scope', wr_line_state(l.id)`.
  - `wr_bought_early(p_folder uuid default null, p_purchase uuid default null) returns jsonb` → `[{id,purchase_id,purchase_date,supplier,request_line_id,description,scope_label,reason,via,recorded_by_name,recorded_at,reason_by_name,can_add_reason}]`, for recorded purchases only. Owner accounts or `pur_buyer()`, else `BUYER_OR_OWNER`. **No amounts.**
  - `wr_add_reason(p_op uuid, p_early uuid, p_reason text) returns jsonb`. Allowed for the purchase's `recorded_by` or `is_owner()` (else `NOT_ALLOWED`). Set once (`REASON_SET`), 1–300 characters (`BAD_REASON`). It writes `reason_by/at` and one row in a new append-only table `wr_reason_events(id, owner_id, early_id, actor_id, created_at)` (RLS on, no policies, created in this section).

- [ ] **Step 1: Write the failing checks W23–W30**

```js
ok(shopLine(wallLine).scope.why === 'not_started', 'W23 Shopping list returns each line\'s state');
const off = await recordAndSnapshot({ wr: false }), on = await recordAndSnapshot({ wr: true, viaPlainPurRecord: true });
ok(deepEq(off.covers, on.covers) && deepEq(off.expenseRows, on.expenseRows), 'W24 Work Readiness changes no cover or expense row');
ok(earlyFor(on.purchaseId, wallLine).reason === null, 'W25 a purchase without reasons is recorded: Reason missing');
ok(earlyFor((await wrRecord({ [wallLine]: 'Supplier sale ends Saturday' })).purchase_id, wallLine).reason === 'Supplier sale ends Saturday', 'W26 the office reason is stored');
await setScope('s-wall', true); const early0 = await wrRecord({});            // bought while Wall Works was Started: no row
await setScope('s-wall', false); await correctQuantity(early0.purchase_id);    // switched back, then corrected
ok(countEarly(early0.purchase_id, wallLine) === 0 && countEarly(on.purchaseId, wallLine) === 1, 'W27 a correction never adds an early-buy row for a line the purchase already covered');
const repl = await replaceAddingLine(on.purchaseId);
ok(earlyRows(repl.purchase_id).length >= 1 && earlyRows(on.purchaseId).length === 0, 'W28 a replacement takes its early-buy rows along');
ok(await refused(() => addReasonAs(OTHER_BUYER, earlyId, 'x'), 'NOT_ALLOWED') && (await addReason(earlyId, 'Reason'), await refused(() => addReason(earlyId, 'again'), 'REASON_SET')), 'W29 reason added once, by the recorder or an owner');
ok(fnBody('pur_cover_lines', M124) === fnBody('pur_cover_lines', M97).replace(/(\n\s*return v_out;\nend;\n\$\$;)$/, '\n  perform wr_note_early(p_purchase, p_actor, v_hist);$1'), 'W30 pur_cover_lines is 0097\'s plus exactly one line');
```

(`W30`'s regex targets the **final** `return v_out;`. Adjust the anchor to the real text, but keep the check "0097 + exactly one line".)

- [ ] **Step 2: Run.** **Expected:** W23–W30 FAIL.
- [ ] **Step 3: Write section 6.** Copy 0097's `pur_cover_lines` and 0104's `pur_shopping_list` verbatim before adding the one line or key.
- [ ] **Step 4: Run** the WR suite, then `npm run test:sql`. **Expected:** all PASS, including the existing purchasing suites (they still load 0097/0104 only).
- [ ] **Step 5: Add** `node supabase/tests/wr_readiness.pglite.mjs` to the end of `test:sql` in `package.json`.
- [ ] **Step 6: Checkpoint.**

---

### Task 5: The fences (money and "only these files")

**Files:**
- Create: `tests/work-readiness.test.js`
- Modify: `tests/money-math.test.js` (new section **AA**, after Z)
- Modify: `package.json` (`test`)

**Interfaces:**
- Consumes: the file list of this plan.
- Produces: the checks every later task must keep green.

- [ ] **Step 1: Write the money section**

```js
console.log('\nAA. Work Readiness moves no money');
for (const fn of ['_projSpent', '_projEarned', '_projMargin', '_recognisedProfit']) {
  ok(!/\bwr_|\bWR\./.test(sliceFn(PORTAL, fn)), fn + ' mentions Work Readiness');
}
ok(!/\b(amount|receipt_total|unit_price|materialRate|laborRate)\b/.test(read('supabase/migrations/0124_work_readiness.sql').replace(/wr_boq_scopes[\s\S]*?\$\$;/, '')), '0124 reads a peso column outside the BOQ % calculation');
```

(Use the slice helpers §Z already uses. Adjust the names to the file's own `sliceFn` / `read`.)

- [ ] **Step 2: Write `tests/work-readiness.test.js`** with these checks:
  - **WR-F1:** every `js/*.js` except `js/work-readiness*.js` has no `rpc('wr_` / `"wr_` / `'wr_` text.
  - **WR-F2:** no `js/work-readiness*.js` file has a user-visible string matching `/\bWaiting\b/` or `/\bwork\b(?! readiness)/i`. Scan string literals only.
  - **WR-F3:** `WR.chip` maps `{state:'hold',why:'not_started',scope_name:'Wall Works'}` → `{text:'On hold · Wall Works', tone:'gold'}`; `needs_scope` → `'Needs a scope'`; `pick_scope` → `'Pick a scope'`; `gone` → `'Scope no longer in the BOQ'`; `started` → the scope name with tone `'check'`; `off` / `no_boq` / `tool` → `null`.
  - **WR-F4:** `WR.reasonLabel('Wall Works')` → `'Why buy it before Wall Works starts?'`; `WR.reasonLabel(null)` → `'Why buy it before it has a scope?'`.

  Load the file with `vm`, as `tests/purchasing-admin.test.js` does.
- [ ] **Step 3: Run** `node tests/work-readiness.test.js`. **Expected:** WR-F3/F4 FAIL (no `js/work-readiness.js` yet); F1/F2 PASS.
- [ ] **Step 4: Create `js/work-readiness.js`** with `window.WR = { WORDS, chip(state), reasonLabel(scopeName) }` only (Task 6 grows it).
- [ ] **Step 5: Run** `node tests/work-readiness.test.js && npm test`. **Expected:** all PASS. Add the JS test to `test` in `package.json`.
- [ ] **Step 6: Checkpoint.**

---

### Task 6: `window.WR` and the Scopes module

**Files:**
- Modify: `js/work-readiness.js`
- Create: `js/work-readiness-screen.js`
- Modify: `js/admin.js` (PRIMARY_NAV requests modules: `{ view: 'reqScopes', label: 'Scopes', icon: 'list-checks', count: 'scopes' }` right after Queue), `admin.html` (`REQ_VIEWS` + `'reqScopes'`, a section copied from the `reqTools` section, the two script tags after `requests-admin-*.js`), `js/requests-admin-core.js` (`initRequestsModule('reqScopes')` → `initWorkReadinessScreen(host)`)
- Modify: `tests/work-readiness.test.js`

**Interfaces:**
- Consumes: Task 3/4 RPCs.
- Produces `window.WR`:
  - `WR.rpc(name, args)`: the only place `wr_*` is called; uses `RA.rpc`.
  - `WR.lineStates(lineIds) → Promise<{[lineId]: state}>`.
  - `WR.pickScope(lineId) → Promise<state|null>`: opens a `SplitView` pop-up listing `wr_line_options` ("fits" first, then BOQ order) and calls `wr_tag_line`.
  - `WR.record(op, body, reasons)`, `WR.correct(op, purchaseId, body, reason, reasons)`, `WR.replace(op, purchaseId, body, reason, reasons)` → the `wr_pur_*` results.
  - `WR.boughtEarly({folder, purchase})`, `WR.addReason(earlyId) → Promise<boolean>` (a pop-up with a 1–300 character box).
  - `WR.counts()`. It registers `NavCounts.register('scopes', …)` with `needs_scope`.
  - `initWorkReadinessScreen(host)` (in `-screen.js`), called by `initRequestsModule('reqScopes')`.
- The Scopes screen (`SplitView.render`, `key: 'reqScopes'`, title **Scopes**):
  - a project picker of enabled folders (`wr_office_folders` of each project; a folder name shows "Main Contract" / the AW name);
  - tiles **Can buy now · On hold · Needs a scope**;
  - tabs **Scopes (n)** · **Lines to tag (n)** · **Bought early** (only when `bought_early_allowed`);
  - groups per cost item with **Start all** in the group line;
  - a card per scope: pill Started / Not started, "{n} can buy now" / "{n} on hold", teams · positions, "BOQ 35% done · started by {name}", and a **Start it** button on not-started cards.
  - A scope's pop-up has What to do now (Start it / Not started yet with an optional note), Facts, its items, and History.
  - With no enabled folder, the screen says "Work readiness is off for every project. Turn it on in Setup › Projects."
  - Start all asks for a confirm: "Start all {n} scopes of {cost item}?".

- [ ] **Step 1: Add checks to `tests/work-readiness.test.js`:**
  - **WR-N1:** `admin.js` PRIMARY_NAV requests modules list `reqQueue, reqScopes, reqPurchasing…` in that order.
  - **WR-N2:** `admin.html` `REQ_VIEWS` includes `reqScopes`, and both script tags appear after `requests-admin-setup.js`.
  - **WR-N3:** `_visibleNav()` for a worker / teamLeader has no `reqScopes`; for staff with Requests it does (reuse the `vm` nav harness in `tests/tools-admin.test.js`).
- [ ] **Step 2: Run.** **Expected:** N1–N3 FAIL.
- [ ] **Step 3: Implement** the nav entries, `admin.html` wiring, `WR` functions and the screen.
- [ ] **Step 4: Run** `node --check js/work-readiness.js js/work-readiness-screen.js js/admin.js && npm test`. **Expected:** PASS.
- [ ] **Step 5: Checkpoint.**

---

### Task 7: Turning it on — Setup › Projects

**Files:**
- Create: `js/work-readiness-setup.js`
- Modify: `js/requests-admin-setup.js` (the project pop-up near the Item history switch: append `WR.setupSection(project)`'s HTML and wire its click handler)
- Modify: `admin.html` (script tag)
- Modify: `tests/work-readiness.test.js`

**Interfaces:**
- Consumes: `wr_office_folders`, `wr_setup`, `wr_setup_preview`, `wr_turn_on`, `wr_turn_off`.
- Produces: `WR.setupSection(project) → {html, onClick(el)}`. There is one row per work folder: **Work readiness** with an `att-switch`. With no BOQ, the switch is off, greyed and labelled "No BOQ saved". Staff see the state read-only. Switching it on (owner) opens the 4-step setup **as a kept page** (`SplitView.page`):
  1. Scopes from the BOQ (grouped, open item counts);
  2. Who does each scope (team chips from `teams`, position chips from `positions`; each linked contract's works → scope pickers);
  3. Already started (ticks);
  4. Preview "{now} can be bought now · {hold} will be on hold · {needs} need a scope", then **Turn on**.

  Turning off asks "Turn off Work readiness for {folder}? Everything can be bought again; switches and tags are kept."

- [ ] **Step 1: Add WR-S1:** `requests-admin-setup.js` calls `WR.setupSection` and has no `wr_` text. **WR-S2:** `work-readiness-setup.js` sends `wr_turn_on` with exactly the `{assign, contracts, started}` keys.
- [ ] **Step 2: Run.** **Expected:** FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `node --check …` and `npm test`. **Expected:** PASS.
- [ ] **Step 5: Checkpoint.**

---

### Task 8: A request's pop-up — the scope per line

**Files:**
- Modify: `js/requests-admin-detail.js` (the `Items (n)` section at about line 409)
- Modify: `tests/work-readiness.test.js`

**Interfaces:**
- Consumes: `WR.lineStates`, `WR.chip`, `WR.pickScope`.
- Produces: under each material line, "Scope: {name}" with a **Change** `lbtn`, or the chip text for an on-hold reason, plus the On hold chip when `state = 'hold'`. The **Work** fact stays as it is. With every state `off` / `no_boq`, nothing new shows. Change re-renders that line.

- [ ] **Step 1: Add WR-D1:** detail calls `WR.lineStates` once per request (not per line). **WR-D2:** no `wr_` text in `requests-admin-detail.js`.
- [ ] **Step 2–4:** Run (FAIL) → implement → `node --check` + `npm test` (PASS).
- [ ] **Step 5: Checkpoint.**

---

### Task 9: Shopping list — Can buy now · On hold · All

**Files:**
- Modify: `js/purchasing-admin-list.js` (toolbar at about line 276; card chips; the line pop-up)
- Modify: `tests/work-readiness.test.js`

**Interfaces:**
- Consumes: each line doc's `scope` (Task 4), `WR.chip`.
- Produces:
  - A three-way segment **Can buy now · On hold · All** with counts, shown only when some line's `scope.why` is not `off` / `no_boq`. It opens on **Can buy now** and is remembered in `localStorage['dacs.wr.shopFilter']`.
  - Each card gets `WR.chip(scope)` beside the existing chips.
  - The line pop-up gets a **Scope** section (state, why, **Change** → `WR.pickScope`) under Figures and Weekly portions.
  - Assigning a buyer and Mark arranged stay allowed on on-hold lines.

- [ ] **Step 1: Add WR-L1:** the filter `wrFilter(lines, 'now'|'hold'|'all')` (exported on `PA` or `WR`) keeps `state === 'now'` / `'hold'` / everything; lines with no `scope` key (an old server) count as `now`. **WR-L2:** no `wr_` text in the file.
- [ ] **Step 2–4:** Run (FAIL) → implement → `node --check` + `npm test` (PASS).
- [ ] **Step 5: Checkpoint.**

---

### Task 10: Record purchase — the early-buy reason; Bought early on a purchase

**Files:**
- Modify: `js/purchasing-admin-record.js` (item card at about line 211, beside "Why more than needed?"; the save at lines 330–334)
- Modify: `js/purchasing-admin-purchases.js` (a purchase's pop-up)
- Modify: `tests/work-readiness.test.js`

**Interfaces:**
- Consumes: `WR.lineStates`, `WR.reasonLabel`, `WR.record/correct/replace`, `WR.boughtEarly`, `WR.addReason`.
- Produces:
  - On each item card linked to a request line whose state is `hold`, and that this purchase did not cover before (every line on a new purchase), a row `<label>{WR.reasonLabel(scope)}<input data-f="earlyReason" maxlength="300">`.
  - Save is refused on screen until each such row has 1–300 characters: "Add why you are buying it early: {item names}".
  - The save calls `WR.record(op, body, reasons)` / `WR.correct` / `WR.replace` instead of `pur_record` / `pur_correct` / `pur_replace`. `reasons` = `{request_line_id: reason}`; the **body is unchanged**. Payments keep riding in the body as today.
  - The purchase pop-up shows "Bought early · {scope}: {reason}", or "Bought early · {scope}: **Reason missing**" with **Add reason** when `can_add_reason`.

- [ ] **Step 1: Add WR-R1:** the body sent to `WR.record` deep-equals what `pur_record` received before the change (same fixture form state, two runs). **WR-R2:** the record file has no `rpc('pur_record'` / `pur_correct` / `pur_replace` calls left and no `wr_` text. **WR-R3:** Save is blocked with the exact message while a reason is empty.
- [ ] **Step 2–4:** Run (FAIL) → implement → `node --check` + `npm test` (PASS). Also run `node tests/purchasing-admin.test.js` and `node tests/reconciliation-admin.test.js` (PASS).
- [ ] **Step 5: Checkpoint.**

---

### Task 11: Docs, full verification, browser check

**Files:**
- Modify: `docs/DATABASE_SCHEMA.md` (the `wr_*` tables), `docs/ARCHITECTURE.md` §4 (the Scopes module), `supabase/migrations/README.md` (0124 entry), `CLAUDE.md`

**Interfaces:**
- Produces: a `CLAUDE.md` money-invariant bullet. **Work Readiness (0124) decides what is suggested to buy now and moves no money:** no `wr_*` function or `js/work-readiness*.js` writes an expense, purchase, cover, payment or budget. The BOQ is read-only. The server never refuses a purchase over it. Only `js/work-readiness*.js` calls `wr_*`. Fenced by §AA.

- [ ] **Step 1: Write the docs.**
- [ ] **Step 2: Run** `npm test` and `npm run test:sql`, then `node --check` on every changed JS file. **Expected:** all green.
- [ ] **Step 3: Browser check** (local, after the user applies 0124 to a test or live database **with their approval**). Log in as owner on `admin.html`:
  - turn it on for one project, and see that the preview equals the Scopes tiles;
  - start a scope, and see its items move to Can buy now on the Shopping list;
  - record an on-hold item with a reason, and see it on Bought early;
  - check that Project Control's numbers for that project are unchanged before and after;
  - as staff, see Scopes without pesos.
- [ ] **Step 4: Checkpoint.** Give the user the file list and the migration to apply. Do not commit.

---

## Self-review notes

- **Spec coverage:**
  - §6.1 → Task 7 + `wr_turn_on`;
  - §6.2 → Task 2;
  - §6.3 → Task 3;
  - §6.4 → Tasks 4, 9 and 10;
  - §6.5 → Tasks 6–8;
  - §8 → Task 5;
  - §9 (who sees what) → the function guards (Tasks 3–4), WR-N3 and the browser check;
  - §12 done-when → W13, W17, W24–W26 and the browser check.
- **Materials Quotation is not built yet:** when it is, `mq_list` calls `wr_line_state` from day one (link page §7), and it takes the next free migration number after 0124.
- **Left out on purpose (Release 2):** phone picks, the team leader's switch, the "started from a phone" group, the line state in WorkMate.
