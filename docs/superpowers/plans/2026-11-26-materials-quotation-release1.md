# Materials Quotation (Release 1) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Revised 1 Dec 2026, revision approved by the owner the same day ("its okay to me").** Revised to match the code as built: Work Readiness (0124–0126) is live, so this plan builds the Can buy now rule in from day one. The migration is **0127**, the money-test section is **AB**, and **Compare prices** (Scopes → this screen) is in Task 3. Every word on screen now comes from the spec's **§13**.

**Goal:** Office staff add supplier price lists (typed or Excel/CSV), see the 3 cheapest suppliers for every requested item still to buy, save a supplier pick per request line, and print a buy list per supplier with only the items that can be bought now.

**Architecture:** Migration 0127 adds four `mq_` tables, read and written only through `security definer` functions guarded by `pr_is_office()`. `mq_list` returns each open line with its top 3, its pick, and its Work Readiness state, which it reads from `wr_line_state` exactly as `pur_shopping_list` (0124) does. The browser has two halves. `js/materials-quotation-core.js` is pure (dates, parsing, matching, buy-list grouping) and testable in Node. `js/materials-quotation.js` draws the screen with `SplitView.render` in the office v5 frame, like `js/tools-admin.js`. It reuses the Shopping list's Work Readiness helpers (`WR.*`) and never calls a `wr_*` function.

**Tech Stack:** Plain HTML + vanilla JS (no build step), Supabase Postgres (plpgsql), PGlite for SQL tests, Node test scripts, SheetJS (vendored) for `.xlsx`.

**Spec:** `docs/superpowers/specs/2026-11-26-materials-quotation-design.md` (approved 26 Nov 2026, updated 1 Dec 2026). Read with `docs/superpowers/specs/2026-11-27-work-readiness-materials-quotation-link.md`. **§13 of the spec is the exact copy for every label, line and message.**

## Global Constraints

- **Never run `npm run build`.** Migration number **0127** (0124–0126 are Work Readiness, live). Never edit an earlier migration.
- **Outside the money model.** Nothing in `mq_*` or `js/materials-quotation*.js` writes `expenses`, `purchases`, payments, billing periods or budgets. `_projSpent` / `_projEarned` / `_projMargin` / `_recognisedProfit` / `buildProject` / `_companyOverhead` must not mention `mq_` or `MaterialsQuotation`.
- **Separate from client Quotations (0045):** never touch `quotations*` tables, `js/quotation-*.js`, or the `quotations` storage folder.
- **Work Readiness is read, never re-worked out.** `mq_list`'s `scope` key is `wr_line_state(l.id)`, computed **once per line**. The browser uses only `WR.WORDS`, `WR.chip`, `WR.shopSwitch`, `WR.filterLines` and `WR.pickScope`, the same helpers `js/purchasing-admin-list.js` uses. `js/materials-quotation*.js` never names a `wr_` function.
- **Who:** `pr_is_office()` (owner or staff, active). Workers / team leaders refused with `OFFICE_ONLY`. Voids: the list's `created_by`, or the **main owner** = role `owner`, `owner_id` null, active (`mq_is_main_owner()`; **not** `is_owner()`, **not** `pur_is_main_owner()`, which also checks `allowed_modules`).
- **Staff exception (owner 26 Nov 2026):** office staff see supplier names, prices per unit and buy-list estimates **in this screen only**.
- Refusal codes (`errcode = 'P0001'`): `OFFICE_ONLY`, `NOT_FOUND`, `BAD_SUPPLIER`, `SUPPLIER_INACTIVE`, `BAD_DATE`, `BAD_SOURCE`, `NO_LINES`, `TOO_MANY_LINES` (> 500), `BAD_ITEM`, `BAD_PRICE` (≤ 0 or > 9,999,999.99), `BAD_FILE`, `REASON_REQUIRED`, `NOT_ALLOWED`, `ALREADY_VOID`, `NO_PRICE`. Their on-screen sentences are spec §13.6, word for word.
- **Exact copy = spec §13.** Labels, group titles, "What to do now" lines, notices, toasts, empty states, the printout and error messages are copied from §13 word for word. Tests assert the key ones. No screen shows "Release 2", a code name or a refusal code.
- Old price = `price_date` more than **60** days before today (Manila), one constant `OLD_DAYS = 60`. Dates are Manila `YYYY-MM-DD` built from local parts, never `toISOString().slice(0,10)`.
- Storage: uploaded files go to `supplierPrices/<owner_id>/<yyyy-mm>/<uuid>.<ext>`. The general office rule already covers it (owner/staff yes, workers/clients no), so no storage migration is needed. Add only the `FOLDERS` entry.
- Cache tags: every JS/CSS file a task changes gets `?v=<build day>a` in `admin.html` (e.g. `20261203a`), bumped again on a later change the same day.
- **The user commits manually: do not commit or push.** Each task ends "stage nothing; report the changed files".

## Review Focus

1. **A supplier's newer list leaves out an item its older list had** → the older price still counts for that item (current = newest list *that has the item*). → Task 1 test `an item missing from the newer list keeps the older price`.
2. **Save pressed twice / retried after a dropped connection** → one price list. → Task 1 test `replaying the same op saves once`; Task 4 test `the op id survives a failed save`.
3. **A picked supplier loses its price** (line voided, list voided, supplier deactivated) → the pick stays recorded, the line falls back to the cheapest, and the pop-up says so in §13.2's words. → Task 1 test `a pick whose price is voided returns pick_price null`; Task 2 test `effectivePick falls back when the pick has no price`; Task 3 test `fallen-back pick shows the §13 line`.
4. **Messy Excel/CSV** (title rows above the header, blank rows, prices like `₱1,450.00` / `P 145` / `145-` / text) → valid rows parsed, bad prices flagged, blank items skipped. → Task 2 tests `rowsFromSheet skips blank items` and `parsePrice`.
5. **A scope is switched back to Not started after its item was picked** → the pick is kept, the line leaves the buy list for the On hold box, and returns when the scope starts again. → Task 1 test `a pick survives a scope switch`; Task 2 test `buyList moves on-hold lines to hold`.

---

### Task 1: Migration 0127 and its database tests

**Files:**
- Create: `supabase/migrations/0127_materials_quotation.sql`
- Create: `supabase/tests/mq_quotation.pglite.mjs`; append `&& node supabase/tests/mq_quotation.pglite.mjs` to `test:sql` in `package.json`
- Modify: `supabase/migrations/README.md` (0127: built, not applied), `docs/DATABASE_SCHEMA.md` (four tables)

**Interfaces — Produces (DB):**
- `mq_price_lists(id uuid pk default gen_random_uuid(), owner_id uuid not null references profiles(id), op_id uuid not null unique, supplier_id uuid not null references suppliers(id), price_date date not null, source text not null check (source in ('typed','excel','csv')), file_path text, note text not null default '' check (char_length(note) <= 500), created_by uuid not null references profiles(id), created_at timestamptz not null default now(), status text not null default 'active' check (status in ('active','void')), void_reason text, voided_by uuid references profiles(id), voided_at timestamptz)`. (Release 2 widens `source`.)
- `mq_prices(id uuid pk, owner_id, price_list_id uuid not null references mq_price_lists(id), line_no int not null check (line_no between 1 and 500), catalog_item_id uuid not null references pr_catalog_items(id), unit_price numeric(14,2) not null check (unit_price > 0), supplier_text text not null default '' check (char_length(supplier_text) <= 300), brand text not null default '' check (char_length(brand) <= 80), note text not null default '' check (char_length(note) <= 300), status/void_reason/voided_by/voided_at as above, unique (price_list_id, line_no))`; index `(owner_id, catalog_item_id) where status = 'active'`.
- `mq_picks(line_id uuid pk references pr_lines(id), owner_id, supplier_id uuid not null references suppliers(id), picked_by uuid not null, picked_at timestamptz not null default now())` and append-only `mq_pick_events(id bigint identity pk, owner_id, line_id, supplier_id uuid null, actor_id, at timestamptz default now())`.
- All four: RLS on, no policies, `revoke all … from public, anon, authenticated`.
- Internal (revoked from everyone): `mq_owner() returns uuid` (raises `OFFICE_ONLY` unless `pr_is_office()`, returns `data_owner_id()`); `mq_is_main_owner() returns boolean`; `mq_current(p_owner uuid) returns table (supplier_id uuid, catalog_item_id uuid, unit_price numeric, price_id uuid, price_list_id uuid, price_date date, brand text, supplier_text text, added_by uuid)`. Per (supplier, item) it returns one row: from the supplier's newest **active** list (by `price_date desc, created_at desc`) that has an active line for the item, the cheapest of that list's active lines for the item (tie → lowest `line_no`). Active suppliers only.
- Granted to `authenticated` (each starts `v_owner := mq_owner()`):
  - `mq_suppliers() returns jsonb` — `[{id, name, branch, contact}]`, active, by name. No purchase data.
  - `mq_add_supplier(p_name text, p_branch text, p_contact text) returns jsonb` — `{id, existing}`. The same name+branch (trimmed, case-insensitive) returns the existing id with `existing: true`, or `SUPPLIER_INACTIVE` if that supplier is inactive. Never edits.
  - `mq_save_price_list(p_op uuid, p_body jsonb) returns jsonb` — body `{supplier_id, price_date, source, file_path, note, lines: [{catalog_item_id, unit_price, supplier_text, brand, note}]}`. A known `p_op` returns `{list_id, replayed: true}` without writing (take the op-id lock before the lookup, as 0125 does). Checks: supplier of this company (`BAD_SUPPLIER`) and active (`SUPPLIER_INACTIVE`); `price_date` a real date, not after Manila today (`BAD_DATE`); `source` (`BAD_SOURCE`); 1–500 lines (`NO_LINES` / `TOO_MANY_LINES`); each item active and this company's (`BAD_ITEM`); each price (`BAD_PRICE`); `file_path` null or starting with `'supplierPrices/' || v_owner || '/'` (`BAD_FILE`). Returns `{list_id, replayed: false, saved: n}`.
  - `mq_void_price(p_price uuid, p_reason text)` / `mq_void_price_list(p_list uuid, p_reason text) returns jsonb` — reason trimmed 1–300 (`REASON_REQUIRED`); caller is the list's `created_by` or `mq_is_main_owner()` (`NOT_ALLOWED`); `ALREADY_VOID`; `NOT_FOUND` for another company.
  - `mq_list(p_batch uuid default null, p_folder uuid default null) returns jsonb` — the Shopping list's open lines (`l.status = 'open'`, `r.status = 'submitted'`) with `still_to_buy > 0`, where `still_to_buy = sum(greatest(0, p.quantity - p.pending_reduction - pr_portion_bought(p.id)))` over the line's portions **in the batch filter**; `p_folder` filters `r.folder_id`; same order as `pur_shopping_list`; limit 500. Each row: `{line_id, request_id, kind, description, spec, unit, catalog_item_id, item: {name, spec, unit} | null, units_differ, project_id (r.folder_id), project_name, work_id (r.work_folder_id), work_name ('Main Contract' when work = project, else the work folder's name), requester_name, still_to_buy, scope, in_warehouse, in_warehouse_unit, top: [{supplier_id, name, branch, contact, unit_price, price_date, brand, supplier_text, added_by_name}] (≤ 3, by unit_price, then price_date desc, then lower(name)), more: int, pick: {supplier_id, name, branch, contact, picked_by_name, picked_at, pick_price} | null}`.
    - `scope` = `wr_line_state(l.id)`, computed once per line (a lateral or CTE, never twice).
    - `in_warehouse` / `in_warehouse_unit` use 0124 `pur_shopping_list`'s own expressions (`stk_on`, the warehouse location, `stk_item_balance`).
    - `units_differ` = an item is matched and `lower(btrim(item.unit)) <> lower(btrim(l.unit))`.
    - `pick_price` = that supplier's current price for the item, or null.
  - `mq_item_prices(p_item uuid) returns jsonb` — every active line in each active supplier's current list for the item, plus each supplier's older non-current active lines: `[{supplier_id, name, branch, price_id, price_list_id, unit_price, brand, supplier_text, price_date, added_by_name, current: boolean, cheapest_of_supplier: boolean}]`, by `current desc, unit_price`.
  - `mq_pick(p_line uuid, p_supplier uuid) returns jsonb` — line open and this company's (`NOT_FOUND`); null clears; otherwise the supplier must be active with a current price for the line's item (`NO_PRICE`). **On-hold lines can be picked** (a pick is not a purchase). Upserts `mq_picks`, inserts `mq_pick_events`.
  - `mq_price_lists_page(p_limit int default 50) returns jsonb` — `[{id, supplier_name, branch, price_date, source, file_path, note, lines: n_active, created_by_name, created_at, status, void_reason, voided_by_name, mine, can_void}]`, newest first. `mq_price_list_lines(p_list uuid) returns jsonb` — its lines with the item label, price, brand, `supplier_text`, status and `can_void`.

- [ ] **Step 1: Write the failing suite.** Setup: copy `supabase/tests/wr_phone.pglite.mjs`'s imports (`prBase`, `fnText` from `./pr_base.mjs`), its `REQUESTS_0085`, its BOQ / labor-contract stand-ins and its `fresh()` (runs 0085 … 0109, 0124, 0125, 0126 verbatim), then apply 0127. Ids: `OWNER` (main owner), `SUB` (owner role with `owner_id` set), `STAFF`, `STAFF2`, `WORKER`, `TL`, `OTHER_OWNER` (another company). Helpers: `as(uid)`, `one`, `code(promise)`, `phDate(offset)`, `item(name, unit, kind='material')`, `line(item|null, qty, unit, batch, opts)`, `buy(line, qty)` (records a purchase covering it), `wrOn(folder, boqScopes)` / `startScope(folder, sub)` / `stopScope(folder, sub)` / `tag(line, sub)` through 0124's own functions as `OWNER`. Tests:
  - `office only` → `WORKER` and `TL` get `OFFICE_ONLY` from every granted function.
  - `staff saves a typed list` → as `STAFF`, two lines → `saved: 2`; `mq_list` shows the supplier in `top` with `unit_price`, `price_date`, `added_by_name`.
  - `replaying the same op saves once` → same `p_op` twice → second `replayed: true`, one list row.
  - `checks` → future date `BAD_DATE`; price `0` and `10000000` `BAD_PRICE`; other company's item `BAD_ITEM`; inactive supplier `SUPPLIER_INACTIVE`; 501 lines `TOO_MANY_LINES`; `file_path 'quotations/x'` `BAD_FILE`.
  - `top 3 cheapest, 3 different suppliers` → 4 suppliers priced 265, 258, 262.5, 270 → `top` = 258, 262.5, 265; `more = 1`.
  - `one supplier, two brands, counts once at its cheapest` → one list, lines 145 (Neltex) and 132 (Atlanta) → `top[0].unit_price = 132`, that supplier appears once; `mq_item_prices` returns both lines.
  - `newer list replaces the older price` → same supplier, list A (1 Nov, 260) then list B (20 Nov, 255) → 255; `mq_item_prices` marks 260 `current: false`.
  - `an item missing from the newer list keeps the older price` → list A has cement and sand, list B only cement → sand still from list A.
  - `void a price / a list` → creator voids a line → the next-newest current price shows; `STAFF2` voiding `STAFF`'s list → `NOT_ALLOWED`; `SUB` → `NOT_ALLOWED`; `OWNER` → ok; second void `ALREADY_VOID`; blank reason `REASON_REQUIRED`.
  - `still to buy follows purchases and the batch filter` → line 30 bags over two batches (20 + 10), buy 5 → no filter 25; batch 1 filter 15; buy the rest → line gone.
  - `unmatched line has no prices` → worker-typed line → `item null`, `top []`.
  - `units differ ignores case and spaces` → item unit `bag`, line unit `' Bag '` → false; line unit `pcs` → true.
  - `pick, change, clear` → `mq_pick` saves, `STAFF2` changes it, null clears → `mq_picks` empty, three `mq_pick_events` rows; a supplier with no price for the item → `NO_PRICE`.
  - `a pick survives the line dropping off` → pick, buy everything (line gone from `mq_list`), void that purchase → the line is back with its pick.
  - `a pick whose price is voided returns pick_price null` → pick supplier X, void X's line → `pick.pick_price` null, `top` without X.
  - `scope matches the Shopping list` → Work Readiness on for a folder with two BOQ scopes, one started; lines: tagged started, tagged not started, untagged, a tool → for each, `mq_list`'s `scope` equals `pur_shopping_list`'s `scope` (both read as `OWNER`), and the states are `now`, `hold`, `hold` (`needs_scope`), `now` (`tool`).
  - `a pick survives a scope switch` → pick a line of a started scope, `stopScope` → `mq_list` still has the pick, `scope.state = 'hold'`; `startScope` → `now`, pick unchanged; `mq_pick` on the on-hold line succeeds.
  - `in_warehouse matches the Shopping list` → stock on, 12 bags of the item in the warehouse → `in_warehouse = 12` in both lists.
  - `add supplier is add-only` → same name/branch in a different case → `existing: true`, same id; name/branch of an inactive supplier → `SUPPLIER_INACTIVE`.
  - `another company sees nothing` → `OTHER_OWNER`: `mq_list` empty, `mq_void_price` on company A's price `NOT_FOUND`.
  - `nobody reads the tables directly` → `set role authenticated`, `select * from mq_prices` → permission error (reset role after).
  - `readers show no other pesos` (spec §9) → as `STAFF`, no `mq_list` / `mq_suppliers` / `mq_item_prices` row has a key named like `amount`, `total`, `paid`, `cost`, `budget` or `purchase_id`; only `unit_price` / `pick_price` carry pesos.
  - `0127 moves no money and calls wr_line_state` → the migration text has no `insert into|update|delete from` `expenses|purchases|payments|projects|quotations`, defines no `wr_` function, and the `mq_list` body contains `wr_line_state(`.
- [ ] **Step 2: Run** `node supabase/tests/mq_quotation.pglite.mjs`. Expected: FAIL, `ENOENT` for 0127.
- [ ] **Step 3: Write 0127** as in Interfaces (tables, indexes, RLS, revokes, internal helpers, functions with `revoke all … from public, anon` + `grant execute … to authenticated` on the granted ones). `pr_portion_bought` is 0107's (purchases + stock + tools); `wr_line_state` is 0125's.
- [ ] **Step 4: Run** `node supabase/tests/mq_quotation.pglite.mjs`. Expected: all `ok`, `0 failed`. Then `npm run test:sql`. Expected: all pass (the 0124–0126 suites are unchanged).
- [ ] **Step 5: Docs** (README, DATABASE_SCHEMA). Stage nothing; report the changed files.

---

### Task 2: Pure browser half `js/materials-quotation-core.js`

**Files:**
- Create: `js/materials-quotation-core.js` (IIFE: `root.MaterialsQuotationCore = pure`; `module.exports = pure` under Node)
- Create: `tests/materials-quotation.test.js`; append `&& node tests/materials-quotation.test.js` to `npm test`

**Interfaces — Produces `MaterialsQuotationCore`:**
- `OLD_DAYS = 60`; `manilaToday(now?: Date) → 'YYYY-MM-DD'` (UTC + 8 h, from parts); `isOld(priceDate, today) → boolean` (> 60 days).
- `parsePrice(text) → number | null` — strips `₱`, a `P`/`PHP` prefix, spaces, thousands commas and a trailing `-`; null when not a number or ≤ 0; rounds to 2 decimals.
- `csvToRows(text) → string[][]` — commas, double-quoted cells with `""`, CRLF/LF, a leading BOM.
- `rowsFromSheet(rows: string[][], cols: {item: int, unit: int|null, price: int, firstRow: int}) → [{row, supplier_text, unit_text, price_text, price: number|null}]` — skips rows whose item cell is blank.
- `suggestItems(text, items, kind) → [{item, score}]` (≤ 3, score > 0.3) — token overlap (Dice) of the normalised `text` against `name + spec + aliases` of active items of that kind. Normalise: lower case; `"`, `''` and `inch` → `in`; an `x` between numbers kept as a token; punctuation dropped.
- `priceWarning(price, cheapestNow) → string` — `''`; `'Enter a price.'` when null; `'Check this price: over 3× the cheapest now (₱145.00).'` / `'Check this price: under a third of the cheapest now (₱145.00).'` when `cheapestNow` is given.
- `unitWarning(supplierUnit, item) → string` — `''` when blank or equal after lower-case/trim; otherwise `'The supplier sells per <supplierUnit>; this item is per <item.unit>. Type the price per <item.unit>, or pick another item.'`
- `effectivePick(line) → {supplier_id, name, branch, contact, unit_price, price_date, picked_by_name, saved: boolean, fellBack: boolean} | null` — the saved pick when `pick.pick_price != null`; otherwise `top[0]` with `fellBack = !!line.pick`; null when `top` is empty.
- `nextStepText(line) → string` — the §13.2 "What to do now" line for: picked, not picked, fallen back, no prices, not matched (exact sentences, with the supplier names filled in).
- `buyList(lines) → {suppliers: [{supplier_id, name, branch, contact, rows: [{line_id, label, qty, unit, unit_price, amount: number|null, project_name, scope_name, saved, picked_by_name, old}], count, subtotal}], total, notMatched: int, noPrices: int, hold: [{line_id, label, qty, unit, scope, pick_name}]}`.
  - A line whose `scope && scope.state === 'hold'` goes to `hold` (with its pick name, if any), never to a supplier. Its `label` is the item label, or the worker's words in quotes when it is not matched.
  - Other lines use `effectivePick`. `label` = `name · spec (unit)` of `line.item` (the same format as `RA.itemLabel`); `qty` = `line.still_to_buy`; `unit` = `line.unit`.
  - `amount = round2(qty × unit_price)`, null when `units_differ` (left out of `subtotal`). `total` = sum of subtotals.
  - Suppliers sorted by name; rows by label, then project.
- `holdSummary(holdLines, words) → string` — e.g. `'Wall Works 3 · Needs a scope 1'`: groups by `scope.scope_name` for `not_started`, otherwise by the `words` entry for the reason (`words` = `WR.WORDS`: `needsScope`, `pickScope`, `gone`).
- `errorText(err) → string` — spec §13.6's sentence for each refusal code; otherwise `'Something went wrong: ' + err.message`.

- [ ] **Step 1: Write the failing tests:**
  - dates: `manilaToday(new Date('2026-11-25T16:30:00Z')) === '2026-11-26'`; `isOld('2026-09-26','2026-11-26') === true`; `isOld('2026-09-27','2026-11-26') === false`.
  - parsing: `parsePrice` on `'₱1,450.00'`→1450, `'P 145'`→145, `'145-'`→145, and `'abc'` / `'0'` / `''` → null; `csvToRows('a,"b,""c"""\r\n1,2')` → `[['a','b,"c"'],['1','2']]`; `rowsFromSheet skips blank items` (a title row, a header and one blank-item row).
  - matching: `suggestItems('PVC pipe 1/2" x 3m (Neltex)', items, 'material')[0].item.name === 'PVC pipe'`, and a tool is never suggested for a material.
  - warnings: `priceWarning(1450, 145)` contains `over 3×`; `unitWarning('Bag ', {unit:'bag'}) === ''`; `unitWarning('box', {unit:'piece'})` names both units.
  - picks: `effectivePick falls back when the pick has no price`; `nextStepText` returns the §13.2 sentence for each of the five cases.
  - `buyList`: two cement lines (two projects) to one supplier → one supplier, 2 rows, subtotal summed; a `units_differ` row → `amount null`, not in the subtotal; unmatched and priceless lines counted in `notMatched` / `noPrices`; `buyList moves on-hold lines to hold` (a held line with a pick → in `hold` with `pick_name`, in no supplier).
  - `holdSummary` on two Wall Works lines and one `needs_scope` line → `'Wall Works 2 · Needs a scope 1'`.
  - `errorText({message:'… NO_PRICE …'})` → `'This supplier has no current price for this item. Pick another supplier.'`; every code in Global Constraints has a sentence.
- [ ] **Step 2: Run** `node tests/materials-quotation.test.js`. Expected: FAIL (file missing).
- [ ] **Step 3: Implement** (no DOM, no network).
- [ ] **Step 4: Run** `node tests/materials-quotation.test.js`. Expected: PASS. Stage nothing; report the changed files.

---

### Task 3: The Items tab, the nav, and Compare prices from Scopes

**Files:**
- Create: `js/materials-quotation.js`. It is the browser half: it registers `RA.views.reqQuotation = render` (as `js/tools-admin.js` does for `reqTools`) and draws with `root.SplitView.render` in the v5 frame. Tabs **Items** · **Buy list** · **Price lists** (Buy list and Price lists bodies come in Tasks 5–6; this task shows their empty states).
- Modify: `js/admin.js` — `PRIMARY_NAV` requests `modules`: `{ view: 'reqQuotation', label: 'Materials Quotation', icon: 'tags' }` **between `reqScopes` and `reqPurchasing`** (link page §8 order). `_visibleNav` and `_FOCUS_SUBVIEWS` need no change (Requests is office-only and this is a normal module).
- Modify: `admin.html` — `<div id="reqQuotationView" class="content-view" style="display: none;"></div>` beside `reqToolsView`; `'reqQuotation'` in `REQ_VIEWS`; title map `reqQuotation: 'Materials Quotation'`; script tags `materials-quotation-core.js` then `materials-quotation.js` after `work-readiness-*.js` and `tools-admin.js`.
- Modify: `js/work-readiness-screen.js` — `scopePanel`'s `actions` gain `SV.lbtn('Compare prices', 'data-wr-compare')` when the scope has items and `root.RequestsAdmin.views.reqQuotation` exists. A click sets `RA.state.mqScope = { work_id: folder, sub_item_id: sub, label: c.label }` and calls `root.switchView('reqQuotation')` (the `RA.openRequest` pattern). No price, no `mq_` call.
- Modify: `tests/materials-quotation.test.js` (extend), `tests/work-readiness.test.js` (the Compare prices button), `docs/ARCHITECTURE.md` §4 (module map line).

**Interfaces:**
- Consumes: `mq_list`, `mq_item_prices`, `mq_pick` (Task 1); `MaterialsQuotationCore.*` (Task 2); `RA.rpc`, `RA.esc`, `RA.openRequest(id)`, `RA.itemLabel`, `RA.formatQty`, `RA.state`; `WR.WORDS`, `WR.chip(scope)`, `WR.shopSwitch(lines)`, `WR.filterLines(lines, mode)`, `WR.pickScope(lineId) → Promise<state|null>`; `pr_office_batches` for the batch filter.
- Produces: `RA.state.mqScope` (set by Scopes, read and cleared by this screen); `RA.views.reqQuotation`.

Behaviour (all words from spec §13.1–§13.2):
- Header line, **+ Add supplier prices** (opens Task 4's pop-up), and the closed **How Materials Quotation works** panel with its six rows.
- Toolbar: the Can buy now · On hold · All switch built exactly like `purchasing-admin-list.js`'s (`sv-seg`, `WR.shopSwitch` counts, shown only when `sw.show`). The mode is kept in this screen's own `ui.mode`, starting `'now'`. Then search, the batch select and the project select.
- **From Compare prices:** when `RA.state.mqScope` is set, read and clear it: filter to lines with `work_id === mqScope.work_id && scope && scope.sub_item_id === mqScope.sub_item_id`, set mode `'all'`, show the chip **Scope: <label> ✕**. ✕ removes the filter.
- Groups in this order: **Pick a supplier** (or **Compare now, buy when the scope starts** in the On hold view), **Match to the catalogue first**, **No supplier prices yet**, each with its §13.2 line.
- Card: title, sub line, pill (**Picked** / **No pick yet** / **Not matched** / **No prices**), chips (`WR.chip(l.scope)`, **In warehouse** when `in_warehouse > 0`, **Old price**, **Units don't match**), right `₱x / unit` for the price in use, last line, button (**Pick supplier…** / **Match…** / **Add prices…**). An on-hold card is tinted, as on the Shopping list.
- Pop-up: kicker **Requested item**; **What to do now** = `nextStepText(line)` with its button (**Add prices** / **Match…** → `RA.openRequest(line.request_id)`). Then:
  - the notices that apply (On hold, Needs a scope, In warehouse, Units don't match);
  - the **Scope** section: the chip, then **Pick a scope** (why `needs_scope` / `pick_scope` / `gone`) or **Change** (otherwise) → `WR.pickScope(line_id)`, reload when it resolves non-null. No section when `WR.chip` gives null;
  - **Suppliers (3 cheapest)** rows with facts **Per <unit>** and **Estimate** (or **no estimate**), pills **Cheapest** / **Old price** / **Picked**, a **Pick** button → `mq_pick`, the two-brands note, and **+ N more suppliers** (loads `mq_item_prices`);
  - **Older prices (kept, not counted)**;
  - **Pick history**.

  Actions: **+ Add prices for this item**, **Clear pick** (only when picked; sends null), **Next item**. Toasts per §13.2. Errors through `errorText`.

- [ ] **Step 1: Write the failing tests** (source checks + a `vm` render with stub `RA` / `SplitView` / `WR`):
  - wiring: `PRIMARY_NAV` has the `reqQuotation` module, right after `reqScopes`; `REQ_VIEWS` and the title map include it; both script tags are present, in that order, after `work-readiness-screen.js`.
  - rendering a stub `mq_list` result shows: `Cheapest`; `Old price` for a 61-day-old price; `Match to the catalogue first` and `Match…` for an unmatched line; `Units don't match`; `No pick yet` / `Picked`; `In warehouse`.
  - `fallen-back pick shows the §13 line` (`Your pick (CW Home) has no price now`).
  - the switch: hidden when every line's `scope.why` is `off` / `no_boq` / `tool`; shown with `Can buy now · n` counts otherwise; the On hold view's group title is `Compare now, buy when the scope starts`.
  - the Scope section: `Pick a scope` for `needs_scope`, `Change` for `started`; clicking it calls `WR.pickScope` with the line id.
  - Compare prices: with `RA.state.mqScope` set, only that scope's lines render, mode is All, the chip reads `Scope: Ceiling Works`, and the state is cleared afterwards.
  - guards: no rendered text contains `Release 2`, `mq_`, or an upper-case refusal code. Every `RA.rpc('…')` name in the file is `mq_*` or `pr_office_batches` / `pr_office_catalog` / `pr_office_save_item` (Task 4) — never `pur_*`, `wr_*` or a `quotation*` function.
  - in `tests/work-readiness.test.js`: `scopePanel` renders **Compare prices** only when the scope has items and `RA.views.reqQuotation` exists; its click sets `RA.state.mqScope` and calls `switchView('reqQuotation')`; `js/work-readiness-screen.js` names no `mq_` function.
- [ ] **Step 2: Run** `node tests/materials-quotation.test.js && node tests/work-readiness.test.js`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `node --check js/materials-quotation.js && node --check js/work-readiness-screen.js && npm test`. Expected: all pass (`requests-admin`, `split-view`, `office-v5-keep`, `work-readiness` included). Stage nothing; report the changed files.

---

### Task 4: Add supplier prices — typed, CSV and Excel

**Files:**
- Create: `js/vendor/xlsx.full.min.js` — **first ask the user**, stating the file name, the source (`https://cdn.sheetjs.com/`, current version) and the size; record the version in a one-line header comment. Without a yes, ship CSV only: the button reads **Upload CSV**.
- Modify: `js/materials-quotation.js` (the pop-up), `admin.html` (`?v=` bumps)
- *Built 1 Dec 2026 after the user's yes:* SheetJS 0.20.3 is loaded on demand (`loadExcelReader`), not by a
  script tag; a workbook's sheets are offered (**Which sheet has the prices?**), read from A1; tests §G of
  `tests/materials-quotation.test.js` run the real SheetJS on real `.xlsx` / `.xls` files.
- Modify: `tests/storage-access.test.js` — `FOLDERS`: `supplierPrices: 'admin'`
- Modify: `tests/materials-quotation.test.js` (extend)

**Interfaces:** Consumes `mq_suppliers`, `mq_add_supplier`, `mq_save_price_list`, `pr_office_catalog`, `pr_office_save_item` (the existing catalogue save — the 0092 identity/kind/unit rules stay the server's); Storage upload as the other office modules do.

Behaviour (words from spec §13.3): the pop-up **Add supplier prices**.
- Fields: **Supplier** select with **+ New supplier** (Name, Branch, Contact → `mq_add_supplier`; `existing: true` selects it and says so); **Price date** (default `manilaToday()`, help line); **Note**.
- Buttons **Upload Excel / CSV** and **Type it in**.
- A file becomes rows (`csvToRows`, or the SheetJS first sheet as arrays). The column picker comes next (its four questions), remembered in `localStorage['mq.cols.' + supplierId]` (wrapped in try/catch), then `rowsFromSheet`.
- The check table: **As the supplier wrote it**, **Unit**, a price input, **Catalogue item** pre-filled from `suggestItems` (plus **Add new catalogue item…** and **Skip this line**), **Brand**, and the `priceWarning` / `unitWarning` text (warnings, never blocks).
- Save: **Save N prices**, disabled with its line when no row is ready. Only rows with an item and a valid price are sent; `source` is `'excel'` for `.xlsx`, `'csv'` for `.csv`, `'typed'` otherwise.
- The file is uploaded first to `supplierPrices/<owner>/<yyyy-mm>/<uuid>.<ext>`, then `mq_save_price_list(op, body)` is called. The op id is made once per pop-up opening and kept until a success (a failed save keeps it, so a retry replays). Toast: `Saved N prices from <supplier>.`, plus `M lines skipped.` when any were.

- [ ] **Step 1: Write the failing tests:**
  - `FOLDERS` has `supplierPrices` (the storage suite's own unknown-folder check then passes).
  - `test('the op id survives a failed save')`: a stubbed `RA.rpc` that rejects once then resolves receives the same `p_op` both times.
  - the body sends only checked rows; `source` is `'excel'` / `'csv'` / `'typed'` as above.
  - the column choice is read from and written to `mq.cols.<id>`.
  - with no `window.XLSX`, the button reads `Upload CSV` and accepts `.csv` only.
  - the toast text matches §13.3, with and without skipped lines.
- [ ] **Step 2: Run** `node tests/materials-quotation.test.js && node tests/storage-access.test.js`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: all pass. Stage nothing; report the changed files.

---

### Task 5: Price lists tab and voids

**Files:** Modify `js/materials-quotation.js`, `tests/materials-quotation.test.js`.

**Interfaces:** Consumes `mq_price_lists_page`, `mq_price_list_lines`, `mq_void_price`, `mq_void_price_list`.

Behaviour (words from spec §13.5):
- The help line and **Show voided**.
- Cards newest first: the supplier · branch; "n prices · added by …"; the file name and note; the date on the right; the source pill (**Typed** / **Excel** / **CSV**); the chips **Voided** (with "Voided by …: reason") and **Old price**.
- Opening a card shows its lines table and **Open file** (a signed link made on click, like other office files).
- **Void price…** / **Void list…** appear only where `can_void` is true. Each asks **Why are you voiding it?** (required, ≤ 300) before calling. Toast **Voided. It stays on record.**
- Voided lists stay listed, dimmed, with the reason.

- [ ] **Step 1: Write the failing tests:**
  - a voided list renders dimmed with `Voided by` and its reason;
  - there is no void button when `can_void` is false;
  - the void call sends the typed reason, and a blank reason is refused before any call;
  - the empty state reads `No price lists yet. Press + Add supplier prices to add the first one.`
- [ ] **Step 2: Run** `node tests/materials-quotation.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: all pass. Stage nothing; report the changed files.

---

### Task 6: Buy list tab and print

**Files:** Modify `js/materials-quotation.js`, `tests/materials-quotation.test.js`.

**Interfaces:** Consumes `MaterialsQuotationCore.buyList(lines)` and `holdSummary(hold, WR.WORDS)` over the Items tab's `mq_list` result (same batch / project filters, ignoring the Items switch); print through `js/print-utils.js`'s existing helper.

Behaviour (words from spec §13.4):
- The **Estimate — not a purchase** banner with its line.
- One block per supplier: the heading with `count` items and `est. ₱subtotal`; a `SplitView.table` with **Item · Qty · Price · Estimate · Project · scope · Why this supplier**. A row shows **no estimate** when the amount is null and **Old price** when old; "Why this supplier" reads `Picked by <name>` or `Cheapest (no pick)`.
- Then **All suppliers, estimate:** and the footer counts.
- The **On hold: not on this buy list** box: count, `holdSummary`, **See them** (switches to Items in the On hold view), and its explaining line. Its rows are Item · Qty · Waiting for (the scope chip) · Pick so far. No total.
- **Print buy list** opens an A4 page: the title with today's date, the subtitle, a ☐ column, the supplier tables, and the **Left off:** line.

- [ ] **Step 1: Write the failing tests:**
  - the tab and the print HTML both contain `Estimate — not a purchase`;
  - a `units_differ` row prints `no estimate` and is not in the subtotal;
  - the footer counts match `notMatched` / `noPrices`;
  - an on-hold line is in the On hold box with its pick and in no supplier table, and the box has no peso total;
  - the printout's last line starts `Left off:` and contains no `Do not buy`.
- [ ] **Step 2: Run** `node tests/materials-quotation.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: all pass. Stage nothing; report the changed files.

---

### Task 7: Fences and project rules

**Files:**
- Modify: `tests/money-math.test.js` — a new section after AA: `// == AB. MATERIALS QUOTATION (0127) MOVES NO MONEY ==` / `console.log('\nAB. Materials Quotation moves no money')`. Checks:
  - the bodies of `buildProject`, `_projSpent`, `_projEarned`, `_projMargin`, `_recognisedProfit` and `_companyOverhead` contain no `mq_` / `MaterialsQuotation`;
  - `portal-app.compiled.js`, `expenses-module.js`, `overhead-module.js` and `billing-allocation.js` never name an `mq_` function;
  - 0127 contains no `insert into expenses|purchases|payments|projects` and no `quotations`.
- Modify: `tests/materials-quotation.test.js`:
  - only `js/materials-quotation*.js` call `mq_*` (scan `js/` and `admin.html`);
  - `js/materials-quotation*.js` name no `wr_` function;
  - the 0127 `mq_list` body calls `wr_line_state(` (link page §2: a test fails if either list stops calling it).
- Modify: `CLAUDE.md`:
  - under *Money invariants*, a bullet: Materials Quotation (0127) is outside the money model. Supplier prices, picks and buy-list estimates never feed Spent / Earned / Profit, an expense, a purchase or a payment. It is separate from client Quotations. Only `js/materials-quotation*.js` calls `mq_*`. It reads Work Readiness only through `wr_line_state` inside `mq_list`. Voids are by the list's author or the main owner.
  - under staff visibility: the owner's 26 Nov 2026 exception (office staff see supplier names, prices per unit and estimates in Materials Quotation only).

- [ ] **Step 1: Write the fences** and the two `CLAUDE.md` bullets.
- [ ] **Step 2: Prove AB can fail:** in a scratch copy of `js/portal-app.compiled.js` (not the real file), add `mq_list` inside `_projSpent`, point the AB check at the copy, and run `node tests/money-math.test.js`. Expected: AB FAILS. Point it back and delete the copy.
- [ ] **Step 3: Run** `npm test`. Expected: all pass. Stage nothing; report the changed files.

---

### Task 8: Go live (only with the owner's yes)

**Files:** none changed.

- [ ] **Step 1: Ask the owner** to approve applying 0127 to the live database (`hqbgduyonlbbsvjuapre`). Stop without a yes.
- [ ] **Step 2: Apply** with the Supabase `apply_migration` tool (never the SQL editor). Then check that the live function bodies match the file (the "verify user-applied migrations" rule).
- [ ] **Step 3: Verify** the four tables (0 rows), the granted functions, and that RLS is on. Then, as an office account, `select mq_list()` returns the 2 open lines, both under **Match to the catalogue first** (live data on 1 Dec 2026: neither is matched).
- [ ] **Step 4: Browser check** in `admin.html`, as owner, then as a staff account:
  - match one test line in the Queue;
  - add a typed test supplier price;
  - see it on Items as **Cheapest** with **No pick yet**;
  - pick it (**Picked**);
  - see it on the Buy list and the printout under **Estimate — not a purchase**;
  - open Scopes → a scope → **Compare prices** (if Work Readiness is on for a project);
  - void the test list with a reason.

  Report what was seen, and read every label against spec §13.
