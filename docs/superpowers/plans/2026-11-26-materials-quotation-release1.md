# Materials Quotation (Release 1) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Office staff add supplier price lists (typed or Excel/CSV), see the 3 cheapest suppliers for every requested item still to buy, save a supplier pick per request line, and print a buy list per supplier.

**Architecture:** Migration 0124 adds four `mq_` tables (read and written only through `security definer` functions guarded by `pr_is_office()`) and the functions that save price lists, compute current prices, list open request lines with their top 3, and save picks. The browser has a pure half (`js/materials-quotation-core.js`: dates, parsing, matching, buy-list grouping — Node-testable) and a screen half (`js/materials-quotation.js`: the Requests → Materials Quotation view in the office v5 frame, built with `SplitView.render` like `js/tools-admin.js`).

**Tech Stack:** Plain HTML + vanilla JS (no build step), Supabase Postgres (plpgsql), PGlite for SQL tests, Node test scripts, SheetJS (vendored) for `.xlsx`.

**Spec:** `docs/superpowers/specs/2026-11-26-materials-quotation-design.md` (approved 26 Nov 2026).

> **Connected with BOQ Work Readiness (27 Nov 2026). Read before Task 1:**
> `docs/superpowers/specs/2026-11-27-work-readiness-materials-quotation-link.md`.
> - The migration number is the **next free one** at build time (Work Readiness may take 0124 first).
> - If Work Readiness is **not** built yet: `mq_list` returns every line as Can buy now, Task 3 hides the
>   Can buy now · On hold · All switch, and Task 6's buy list is unchanged.
> - If it **is** built: `mq_list` reads each line's state from `wr_line_state`, Task 3 adds the switch and the scope
>   chip on each card, and Task 6 leaves on-hold lines off the buy list (link page §2, §3, §7).
> - **Fit with the office (27 Nov):** Task 3's Items are v5 cards with the 3 cheapest and their **Pick** buttons in
>   the item's pop-up (spec §6.5), and `mq_list` also returns `in_warehouse` for the **In warehouse** chip. Words:
>   "scope", never "work", for a BOQ sub-item (link page §6).
>
> Update this plan before starting if Work Readiness has landed.

## Global Constraints

- **Never run `npm run build`.** Migration number **0124**; never edit an earlier migration (0123 is local and unapplied — leave it).
- **Outside the money model.** Nothing in `mq_*` or `js/materials-quotation*.js` writes `expenses`, `purchases`, payments, billing periods or budgets; `_projSpent` / `_projEarned` / `_projMargin` / `_recognisedProfit` / `buildProject` / `_companyOverhead` must not mention `mq_` or `MaterialsQuotation`.
- **Separate from client Quotations (0045):** never touch `quotations*` tables, `js/quotation-*.js`, or the `quotations` storage folder.
- **Who:** `pr_is_office()` (owner or staff, active). Workers / team leaders refused with `OFFICE_ONLY`. Voids: the list's `created_by`, or the **main owner** = role `owner`, `owner_id` null, active (`mq_is_main_owner()`; **not** `is_owner()`, **not** `pur_is_main_owner()` — that one also checks `allowed_modules`).
- **Staff exception (owner 26 Nov 2026):** office staff see supplier names, prices per unit and buy-list estimates **in this screen only**.
- Refusal codes (`errcode = 'P0001'`): `OFFICE_ONLY`, `NOT_FOUND`, `BAD_SUPPLIER`, `SUPPLIER_INACTIVE`, `BAD_DATE`, `BAD_SOURCE`, `NO_LINES`, `TOO_MANY_LINES` (> 500), `BAD_ITEM`, `BAD_PRICE` (≤ 0 or > 9,999,999.99), `BAD_FILE`, `REASON_REQUIRED`, `NOT_ALLOWED`, `ALREADY_VOID`, `NO_PRICE`.
- Exact copy: module label **Materials Quotation**; tabs **Items** · **Buy list** · **Price lists**; **Cheapest**; **Old price**; **No prices — match this item first**; **No supplier prices yet**; **Units differ — fix the request's unit or the match**; **Estimate — not a purchase**; button **+ Add supplier prices**.
- Old price = `price_date` more than **60** days before today (Manila), one constant `OLD_DAYS = 60`. Dates are Manila `YYYY-MM-DD` built from local parts — never `toISOString().slice(0,10)`.
- Storage: uploaded files go to `supplierPrices/<owner_id>/<yyyy-mm>/<uuid>.<ext>` (generic office rule — no storage migration needed).
- Bump `?v=` (`20261126a`) for every JS/CSS file a task changes in `admin.html`.
- **The user commits manually: do not commit or push.** Each task ends "stage nothing; report the changed files".

## Review Focus

1. **A supplier's newer list leaves out an item its older list had** → the older price still counts for that item (current = newest list *that has the item*). → Task 1 test `an item missing from the newer list keeps the older price`.
2. **Save pressed twice / retried after a dropped connection** → one price list. → Task 1 test `replaying the same op saves once`; Task 4 test `the op id survives a failed save`.
3. **A picked supplier loses its price** (line voided, list voided, supplier deactivated) → the pick stays recorded but the line falls back to the cheapest and says so. → Task 1 test `a pick whose price is voided returns pick_price null`; Task 2 test `effectivePick falls back when the pick has no price`.
4. **Messy Excel/CSV** — title rows above the header, blank rows, prices like `₱1,450.00` / `P 145` / `145-` / text → valid rows parsed, bad prices flagged, blank items skipped. → Task 2 tests `rowsFromSheet skips blank items` and `parsePrice`.
5. **Partly bought lines and the batch filter** → Still to buy = remaining quantity of the portions in the filter; a fully bought line disappears. → Task 1 test `still to buy follows purchases and the batch filter`.

---

### Task 1: Migration 0124 and its database tests

**Files:**
- Create: `supabase/migrations/0124_materials_quotation.sql`
- Create: `supabase/tests/mq_quotation.pglite.mjs`; append `&& node supabase/tests/mq_quotation.pglite.mjs` to `test:sql` in `package.json`
- Modify: `supabase/migrations/README.md` (0124: built, not applied), `docs/DATABASE_SCHEMA.md` (four tables)

**Interfaces — Produces (DB):**
- `mq_price_lists(id uuid pk default gen_random_uuid(), owner_id uuid not null references profiles(id), op_id uuid not null unique, supplier_id uuid not null references suppliers(id), price_date date not null, source text not null check (source in ('typed','excel')), file_path text, note text not null default '' check (char_length(note) <= 500), created_by uuid not null references profiles(id), created_at timestamptz not null default now(), status text not null default 'active' check (status in ('active','void')), void_reason text, voided_by uuid references profiles(id), voided_at timestamptz)`. (Release 2 widens `source`.)
- `mq_prices(id uuid pk, owner_id, price_list_id uuid not null references mq_price_lists(id), line_no int not null check (line_no between 1 and 500), catalog_item_id uuid not null references pr_catalog_items(id), unit_price numeric(14,2) not null check (unit_price > 0), supplier_text text not null default '' check (char_length(supplier_text) <= 300), brand text not null default '' check (char_length(brand) <= 80), note text not null default '' check (char_length(note) <= 300), status/void_reason/voided_by/voided_at as above, unique (price_list_id, line_no))`; index `(owner_id, catalog_item_id) where status = 'active'`.
- `mq_picks(line_id uuid pk references pr_lines(id), owner_id, supplier_id uuid not null references suppliers(id), picked_by uuid not null, picked_at timestamptz not null default now())` and append-only `mq_pick_events(id bigint identity pk, owner_id, line_id, supplier_id uuid null, actor_id, at timestamptz default now())`.
- All four: RLS on, no policies, `revoke all … from public, anon, authenticated`.
- Internal (revoked from everyone): `mq_owner() returns uuid` (raises `OFFICE_ONLY` unless `pr_is_office()`, returns `data_owner_id()`); `mq_is_main_owner() returns boolean`; `mq_current(p_owner uuid) returns table (supplier_id uuid, catalog_item_id uuid, unit_price numeric, price_id uuid, price_list_id uuid, price_date date, brand text, added_by uuid)` — per (supplier, item): the supplier's newest **active** list (by `price_date desc, created_at desc`) that has an active line for the item; of that list's active lines for the item, the cheapest (tie → lowest `line_no`). Active suppliers only.
- Granted to `authenticated` (each starts `v_owner := mq_owner()`):
  - `mq_suppliers() returns jsonb` — `[{id, name, branch, contact}]`, active, by name. No purchase data.
  - `mq_add_supplier(p_name text, p_branch text, p_contact text) returns jsonb` — `{id, existing}`; same name+branch (trimmed, case-insensitive) returns the existing id with `existing: true`, or `SUPPLIER_INACTIVE` if it is inactive. Never edits.
  - `mq_save_price_list(p_op uuid, p_body jsonb) returns jsonb` — body `{supplier_id, price_date, source, file_path, note, lines: [{catalog_item_id, unit_price, supplier_text, brand, note}]}`. A known `p_op` returns `{list_id, replayed: true}` without writing. Checks: supplier of this company (`BAD_SUPPLIER`) and active (`SUPPLIER_INACTIVE`); `price_date` a real date, not after Manila today (`BAD_DATE`); `source` (`BAD_SOURCE`); 1–500 lines (`NO_LINES` / `TOO_MANY_LINES`); each item active and this company's (`BAD_ITEM`); each price (`BAD_PRICE`); `file_path` null or starts with `'supplierPrices/' || v_owner || '/'` (`BAD_FILE`). Returns `{list_id, replayed: false, saved: n}`.
  - `mq_void_price(p_price uuid, p_reason text)` / `mq_void_price_list(p_list uuid, p_reason text) returns jsonb` — reason trimmed 1–300 (`REASON_REQUIRED`); caller is the list's `created_by` or `mq_is_main_owner()` (`NOT_ALLOWED`); `ALREADY_VOID`; `NOT_FOUND` for another company.
  - `mq_list(p_batch uuid default null, p_folder uuid default null) returns jsonb` — open lines (`l.status = 'open'`, `r.status = 'submitted'`) with `still_to_buy > 0`, where `still_to_buy = sum(greatest(0, p.quantity - p.pending_reduction - pr_portion_bought(p.id)))` over the line's portions **in the batch filter**; same order as `pur_shopping_list`; limit 500. Each: `{line_id, request_id, kind, description, spec, unit, catalog_item_id, item: {name, spec, unit} | null, units_differ, project_id, project_name, work_name, still_to_buy, top: [{supplier_id, name, branch, unit_price, price_date, brand, added_by_name}] (≤ 3, by unit_price, then price_date desc, then lower(name)), more: int, pick: {supplier_id, name, picked_by_name, picked_at, pick_price} | null}`. `units_differ` = item present and `lower(btrim(item.unit)) <> lower(btrim(l.unit))`. `pick_price` = that supplier's current price for the item, or null.
  - `mq_item_prices(p_item uuid) returns jsonb` — every active line in each active supplier's current list for the item: `[{supplier_id, name, branch, price_id, price_list_id, unit_price, brand, supplier_text, price_date, added_by_name, cheapest_of_supplier}]` by unit_price.
  - `mq_pick(p_line uuid, p_supplier uuid) returns jsonb` — line open and this company's (`NOT_FOUND`); null clears; else supplier active with a current price for the line's item (`NO_PRICE`). Upserts `mq_picks`, inserts `mq_pick_events`.
  - `mq_price_lists_page(p_limit int default 50) returns jsonb` — `[{id, supplier_name, branch, price_date, source, file_path, note, lines: n_active, created_by_name, created_at, status, void_reason, mine}]` newest first; and `mq_price_list_lines(p_list uuid) returns jsonb` — its lines with item label, price, brand, status, `can_void`.

- [ ] **Step 1: Write the failing suite.** Setup: copy `supabase/tests/3a_tools.pglite.mjs`'s `BASE`, `REQUESTS_0085` and `fresh()` (runs 0096–0107 verbatim, tools on), then apply 0124. Ids: `OWNER` (main owner), `SUB` (owner role with `owner_id` set), `STAFF`, `STAFF2`, `WORKER`, `TL`, `OTHER_OWNER` (another company). Helpers `as(uid)`, `one`, `code(promise)`, `phDate(offset)`, `item(name, unit)`, `line(item|null, qty, unit, batch)`, `buy(line, qty)` (records a purchase covering it). Tests:
  - `office only` → `WORKER` and `TL` get `OFFICE_ONLY` from every granted function.
  - `staff saves a typed list` → as `STAFF`, two lines → `saved: 2`; `mq_list` shows the supplier in `top` with `unit_price`, `price_date`, `added_by_name`.
  - `replaying the same op saves once` → same `p_op` twice → second `replayed: true`, one list row.
  - `checks` → future date `BAD_DATE`; price `0` and `10000000` `BAD_PRICE`; other company's item `BAD_ITEM`; inactive supplier `SUPPLIER_INACTIVE`; 501 lines `TOO_MANY_LINES`; `file_path 'quotations/x'` `BAD_FILE`.
  - `top 3 cheapest, 3 different suppliers` → 4 suppliers priced 265, 258, 262.5, 270 → `top` = 258, 262.5, 265; `more = 1`.
  - `one supplier, two brands, counts once at its cheapest` → one list, lines 145 (Neltex) and 132 (Atlanta) → `top[0].unit_price = 132`, that supplier appears once; `mq_item_prices` returns both lines.
  - `newer list replaces the older price` → same supplier, list A (1 Nov, 260) then list B (20 Nov, 255) → 255.
  - `an item missing from the newer list keeps the older price` → list A has cement and sand, list B only cement → sand still from list A.
  - `void a price / a list` → creator voids a line → next-newest current price shows; `STAFF2` voiding `STAFF`'s list → `NOT_ALLOWED`; `SUB` → `NOT_ALLOWED`; `OWNER` → ok; second void `ALREADY_VOID`; blank reason `REASON_REQUIRED`.
  - `still to buy follows purchases and the batch filter` → line 30 bags over two batches (20 + 10), buy 5 → no filter 25; batch 1 filter 15; buy the rest → line gone.
  - `unmatched line has no prices` → worker-typed line → `item null`, `top []`.
  - `units differ ignores case and spaces` → item unit `bag`, line unit `' Bag '` → false; line unit `pcs` → true.
  - `pick, change, clear` → `mq_pick` saves, `STAFF2` changes it, null clears → `mq_picks` empty, three `mq_pick_events` rows; a supplier with no price for the item → `NO_PRICE`.
  - `a pick survives the line dropping off` → pick, buy everything (line gone from `mq_list`), void that purchase → the line is back with its pick.
  - `a pick whose price is voided returns pick_price null` → pick supplier X, void X's line → `pick.pick_price` null, `top` without X.
  - `add supplier is add-only` → same name/branch different case → `existing: true`, same id; name/branch of an inactive supplier → `SUPPLIER_INACTIVE`.
  - `another company sees nothing` → `OTHER_OWNER`: `mq_list` empty, `mq_void_price` on company A's price `NOT_FOUND`.
  - `nobody reads the tables directly` → `set role authenticated`, `select * from mq_prices` → permission error (reset role after).
- [ ] **Step 2: Run** `node supabase/tests/mq_quotation.pglite.mjs` — Expected: FAIL, `ENOENT` for 0124.
- [ ] **Step 3: Write 0124** as in Interfaces (tables, indexes, RLS, revokes, internal helpers, functions with `revoke all … from public, anon` + `grant execute … to authenticated` on the granted ones). `pr_portion_bought` is 0107's (purchases + stock + tools).
- [ ] **Step 4: Run** `node supabase/tests/mq_quotation.pglite.mjs` — Expected: all `ok`, `0 failed`. Then `npm run test:sql` — all pass.
- [ ] **Step 5: Docs** (README, DATABASE_SCHEMA). Stage nothing; report the changed files.

---

### Task 2: Pure browser half `js/materials-quotation-core.js`

**Files:**
- Create: `js/materials-quotation-core.js` (IIFE: `root.MaterialsQuotationCore = pure`; `module.exports = pure` under Node)
- Create: `tests/materials-quotation.test.js`; append `&& node tests/materials-quotation.test.js` to `npm test`

**Interfaces — Produces `MaterialsQuotationCore`:**
- `OLD_DAYS = 60`; `manilaToday(now?: Date) → 'YYYY-MM-DD'` (UTC + 8 h, from parts); `isOld(priceDate, today) → boolean` (> 60 days).
- `parsePrice(text) → number | null` — strips `₱`, `P`/`PHP` prefix, spaces, thousands commas, a trailing `-`; null when not a number or ≤ 0; rounds to 2 decimals.
- `csvToRows(text) → string[][]` — commas, double-quoted cells with `""`, CRLF/LF, a leading BOM.
- `rowsFromSheet(rows: string[][], cols: {item: int, unit: int|null, price: int, firstRow: int}) → [{row, supplier_text, unit_text, price_text, price: number|null}]` — skips rows whose item cell is blank.
- `suggestItems(text, items, kind) → [{item, score}]` (≤ 3, score > 0.3) — token overlap (Dice) of normalised `text` vs `name + spec + aliases` of active items of that kind; normalise: lower case, `"`/`''`/`inch` → `in`, `x` between numbers kept as a token, punctuation dropped.
- `priceWarning(price, cheapestNow) → string` — `''`; `'Enter a price.'` when null; `'Check this price: over 3× the cheapest now (₱…)'` / `'… under a third of …'` when `cheapestNow` given.
- `effectivePick(line) → {supplier_id, name, branch, unit_price, saved: boolean, fellBack: boolean} | null` — saved pick when `pick.pick_price != null`; else `top[0]` with `fellBack = !!line.pick`; null when `top` empty.
- `buyList(lines) → {suppliers: [{supplier_id, name, branch, rows: [{line_id, label, qty, unit, unit_price, amount: number|null, project_name, saved}], count, subtotal}], notMatched: int, noPrices: int}` — uses `effectivePick`; `label` = `name · spec (unit)` of `line.item` (same format as `RA.itemLabel`), `qty` = `line.still_to_buy`, `unit` = `line.unit`; `amount = round2(qty × unit_price)`, null when `units_differ` (excluded from `subtotal`); suppliers by name; rows by label then project.
- `unitWarning(supplierUnit, item) → string` — `''` when blank or equal after `lower`/trim; else `'Supplier sells per <supplierUnit>; this item is per <item.unit>. Type the price per <item.unit> or pick another item.'`
- `errorText(err) → string` — one plain sentence per refusal code in Global Constraints; otherwise `err.message`.

- [ ] **Step 1: Write the failing tests:** `manilaToday(new Date('2026-11-25T16:30:00Z')) === '2026-11-26'`; `isOld('2026-09-26','2026-11-26') === true`, `isOld('2026-09-27','2026-11-26') === false`; `parsePrice` on `'₱1,450.00'`→1450, `'P 145'`→145, `'145-'`→145, `'abc'`/`'0'`/`''`→null; `csvToRows('a,"b,""c"""\r\n1,2')` → `[['a','b,"c"'],['1','2']]`; `rowsFromSheet skips blank items` (title row + header + one blank-item row); `suggestItems('PVC pipe 1/2" x 3m (Neltex)', items, 'material')[0].item.name === 'PVC pipe'` and a tool never suggested for a material; `priceWarning(1450, 145)` mentions `3×`; `unitWarning('Bag ', {unit:'bag'}) === ''` and `unitWarning('box', {unit:'piece'})` names both units; `effectivePick falls back when the pick has no price`; `buyList` — two cement lines (two projects) to one supplier → one supplier, 2 rows, subtotal summed; a `units_differ` row → `amount null`, not in subtotal; unmatched and priceless lines counted in `notMatched` / `noPrices`; `errorText({message:'… NO_PRICE …'})` gives the plain sentence.
- [ ] **Step 2: Run** `node tests/materials-quotation.test.js` — Expected: FAIL (file missing).
- [ ] **Step 3: Implement** (no DOM, no network).
- [ ] **Step 4: Run** `node tests/materials-quotation.test.js` — Expected: PASS. Stage nothing; report the changed files.

---

### Task 3: The Items tab and the nav

**Files:**
- Create: `js/materials-quotation.js` — browser half; registers `RA.views.reqQuotation = render` (as `js/tools-admin.js` does for `reqTools`) and draws with `root.SplitView.render` in the v5 frame, tabs **Items** · **Buy list** · **Price lists** (Buy list and Price lists bodies come in Tasks 5–6; this task shows them as empty placeholders).
- Modify: `js/admin.js` — `PRIMARY_NAV` requests `modules`: `{ view: 'reqQuotation', label: 'Materials Quotation', icon: 'tags' }` after Purchasing; `_visibleNav` keeps it for owner and staff (the Requests section is already office-only); no `_FOCUS_SUBVIEWS` change (no hidden drill-down view — check, and add one if a hidden view is introduced).
- Modify: `admin.html` — `<div id="reqQuotationView" class="content-view" style="display: none;"></div>` beside `reqToolsView`; `'reqQuotation'` in `REQ_VIEWS`; title map `reqQuotation: 'Materials Quotation'`; script tags `materials-quotation-core.js?v=20261126a` then `materials-quotation.js?v=20261126a` after `tools-admin.js`.
- Modify: `tests/materials-quotation.test.js` (extend), `docs/ARCHITECTURE.md` §4 (module map line).

**Interfaces:** Consumes `mq_list`, `mq_item_prices`, `mq_pick` (Task 1); `MaterialsQuotationCore.*` (Task 2); `RA.rpc`, `RA.esc`, `RA.openRequest(id)`, `RA.itemLabel`.

Behaviour: filters Batch / Project (same sources as the Shopping list: `pr_office_batches` / the projects in `mq_list`). One card per line: item label (or the worker's words + "(typed by worker)"), Still to buy + unit, project · work; then the top 3 as radio rows `supplier · branch — ₱x / unit — date · added by` with **Cheapest** on the first and **Old price** when `isOld`; `+ N more suppliers` opens the pop-up from `mq_item_prices`. Choosing a radio calls `mq_pick` and redraws the card ("picked by <name>"); a **Clear pick** link sends null. A fallen-back pick shows "Your pick (<name>) has no price now — showing the cheapest". `item == null` → **No prices — match this item first** with **Match** → `RA.openRequest(line.request_id)`. `top` empty → **No supplier prices yet** with **Add prices** (opens Task 4's pop-up with the item preselected for typing). `units_differ` → the warning line. Errors via `errorText`.

- [ ] **Step 1: Write the failing tests** (source checks + a `vm` render with a stub `RA`/`SplitView`): `PRIMARY_NAV` has the `reqQuotation` module; `REQ_VIEWS` and the title map include it; both script tags present in that order; rendering a stub `mq_list` result shows `Cheapest`, `Old price` for a 61-day-old price, the match text for an unmatched line, `Units differ — fix the request's unit or the match`; every `RA.rpc('…')` name in the file is `mq_*` or one of `pr_office_batches`, `pr_office_catalog`, `pr_office_save_item` (Task 4) — never `pur_*` or a `quotation*` function.
- [ ] **Step 2: Run** `node tests/materials-quotation.test.js` — Expected: new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `node --check js/materials-quotation.js && npm test` — Expected: all pass (`requests-admin`, `split-view`, `office-v5-keep` included). Stage nothing; report the changed files.

---

### Task 4: Add supplier prices — typed, CSV and Excel

**Files:**
- Create: `js/vendor/xlsx.full.min.js` — **first ask the user**, stating file name, source (`https://cdn.sheetjs.com/`, current version) and size; record the version in a one-line header comment. Without a yes, ship CSV only and leave the Excel button hidden.
- Modify: `js/materials-quotation.js` (the pop-up), `admin.html` (vendor script tag, `?v=` bumps)
- Modify: `tests/storage-access.test.js` — `FOLDERS`: `supplierPrices: 'admin'`
- Modify: `tests/materials-quotation.test.js` (extend)

**Interfaces:** Consumes `mq_suppliers`, `mq_add_supplier`, `mq_save_price_list`, `pr_office_catalog`, `pr_office_save_item` (existing catalogue save — the 0092 identity/kind/unit rules stay the server's); Storage upload as the other office modules do.

Behaviour: pop-up **+ Add supplier prices**: Supplier select + **New supplier** (name, branch, contact → `mq_add_supplier`), Price date (default `manilaToday()`), Note. Buttons **Upload Excel / CSV** and **Type it in**. A file → rows (`csvToRows`, or SheetJS first sheet → arrays) → a column picker (item / unit / price / first data row), remembered in `localStorage['mq.cols.' + supplierId]` → `rowsFromSheet`. The check table: supplier's line, unit, price input, **Matches item** select pre-filled from `suggestItems` (plus "Add new item…", "Skip"), brand input, `priceWarning` and `unitWarning` text (warnings, never blocks). Only rows with an item and a valid price are sent. The file is uploaded first to `supplierPrices/<owner>/<yyyy-mm>/<uuid>.<ext>`; then `mq_save_price_list(op, body)`. The op id is made once per pop-up opening and kept until a success (a failed save keeps it, so a retry replays).

- [ ] **Step 1: Write the failing tests:** `FOLDERS` has `supplierPrices` (the storage suite's own unknown-folder check then passes); `test('the op id survives a failed save')` — a stubbed `RA.rpc` that rejects once then resolves receives the same `p_op` both times; the body sends only checked rows, `source: 'excel'` for a file and `'typed'` otherwise; the column choice is read from and written to `mq.cols.<id>`; with no `window.XLSX` the Excel input accepts `.csv` only.
- [ ] **Step 2: Run** `node tests/materials-quotation.test.js && node tests/storage-access.test.js` — Expected: new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test` — Expected: all pass. Stage nothing; report the changed files.

---

### Task 5: Price lists tab and voids

**Files:** Modify `js/materials-quotation.js`, `tests/materials-quotation.test.js`.

**Interfaces:** Consumes `mq_price_lists_page`, `mq_price_list_lines`, `mq_void_price`, `mq_void_price_list`.

Behaviour: cards newest first — supplier · branch, price date, source, lines, added by, **Void** marker; opening one shows its lines (item label, price, brand, the supplier's own words) and the file (signed link on click, like other office files). **Void line** / **Void list** only where `can_void` / `mine` or the main owner, each asking for a reason. Voided ones stay listed, struck through, with the reason.

- [ ] **Step 1: Write the failing tests:** a voided list renders struck through with its reason; no void button when `can_void` is false; the void call sends the typed reason and refuses a blank one before calling.
- [ ] **Step 2: Run** `node tests/materials-quotation.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test` — Expected: all pass. Stage nothing; report the changed files.

---

### Task 6: Buy list tab and print

**Files:** Modify `js/materials-quotation.js`, `tests/materials-quotation.test.js`.

**Interfaces:** Consumes `MaterialsQuotationCore.buyList(lines)` over the Items tab's `mq_list` result (same filters); print through `js/print-utils.js`'s existing helper.

Behaviour: one card per supplier (name · branch · contact, `count` items, `est. ₱subtotal`), rows `label — qty unit × ₱price — ₱amount — project` (`no estimate` for a null amount; "(cheapest, not picked)" when `saved` is false). Footer note: "N items not on the list: X not matched, Y with no prices". **Estimate — not a purchase** at the top of the tab and the printout. **Print** opens an A4 page of the same content.

- [ ] **Step 1: Write the failing tests:** the tab and the print HTML both contain `Estimate — not a purchase`; a `units_differ` row prints `no estimate` and is not in the subtotal; the footer counts match `notMatched` / `noPrices`.
- [ ] **Step 2: Run** `node tests/materials-quotation.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test` — Expected: all pass. Stage nothing; report the changed files.

---

### Task 7: Fences and project rules

**Files:**
- Modify: `tests/money-math.test.js` — new section `// == AA. MATERIALS QUOTATION (0124) MOVES NO MONEY ==` / `console.log('\nAA. Materials Quotation moves no money')`: the bodies of `buildProject`, `_projSpent`, `_projEarned`, `_projMargin`, `_recognisedProfit`, `_companyOverhead` contain no `mq_` / `MaterialsQuotation`; `portal-app.compiled.js`, `expenses-module.js`, `overhead-module.js`, `billing-allocation.js` never name an `mq_` function; 0124 contains no `insert into expenses|purchases|payments|projects` and no `quotations`.
- Modify: `tests/materials-quotation.test.js` — only `js/materials-quotation*.js` call `mq_*` (scan `js/` and `admin.html`).
- Modify: `CLAUDE.md` — under *Money invariants*, a bullet: Materials Quotation (0124) is outside the money model — supplier prices, picks and buy-list estimates never feed Spent / Earned / Profit, an expense, purchase or payment; separate from client Quotations; only `js/materials-quotation*.js` calls `mq_*`; voids by the list's author or the main owner. Under staff visibility: the owner's 26 Nov 2026 exception (office staff see supplier names, prices per unit and estimates in Materials Quotation only).

- [ ] **Step 1: Write the fences** and the two `CLAUDE.md` bullets.
- [ ] **Step 2: Prove AA can fail:** in a scratch copy of `js/portal-app.compiled.js` (not the real file), add `mq_list` inside `_projSpent`, point the AA check at the copy, run `node tests/money-math.test.js` — Expected: AA FAILS. Point it back and delete the copy.
- [ ] **Step 3: Run** `npm test` — Expected: all pass. Stage nothing; report the changed files.

---

### Task 8: Go live (only with the owner's yes)

**Files:** none changed.

- [ ] **Step 1: Ask the owner** to approve applying 0124 to the live database (`hqbgduyonlbbsvjuapre`). Stop without a yes. 0123 is unapplied; 0124 does not depend on it.
- [ ] **Step 2: Apply** with the Supabase `apply_migration` tool (never the SQL editor).
- [ ] **Step 3: Verify** the four tables (0 rows), the granted functions, RLS on, and `select mq_list()` as an office account returns the 2 open lines.
- [ ] **Step 4: Browser check** in `admin.html` as owner, then as a staff account: add a test supplier price (typed), see it on Items as Cheapest, pick it, see it on the Buy list and the printout, then void the test list with a reason. Report what was seen.
