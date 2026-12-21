# Supplier Buy List (pick by hand + Download PDF) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In Materials Quotation, staff add items to a supplier's buy list by hand and download that supplier's complete list as a blank-price PDF.

**Architecture:** Migration 0139 adds one closed table, `mq_extras`, behind `mq_extra*` functions. The core's `buyList` merges those rows with the requested ones, and a pure `pdfModel` turns one supplier's box into the only data the PDF may see. A new file draws that model with jsPDF (text, not a picture).

**Tech Stack:** Plain JS (no build), Supabase Postgres, PGlite tests, jsPDF 2.5.1 through the existing `_dacsEnsureJsPDF()`.

**Spec:** `docs/superpowers/specs/2026-12-19-supplier-buy-list-pdf-design.md` (approved 19 Dec 2026)

## Global Constraints

- Outside the money model: nothing here writes or feeds an expense, purchase, payment, request, Still to buy, Spent, Earned or Profit.
- Never on the PDF: our prices or estimates, other suppliers, project names, workers' names, on-hold items.
- PDF: A4; title **Buy list**; under it **Request for quotation**; columns `#`, `Item`, `Qty`, `Unit`, `Unit price`, `Total` (last two blank); footer `This is a request for quotation, not a purchase order.` and page numbers; heading row repeated on every page.
- File name `Buy list - <supplier> - YYYY-MM-DD.pdf` (Manila date).
- Owner and active staff only (`mq_owner()`); workers and team leaders get `OFFICE_ONLY`. Table: RLS on, no policies, no grants.
- Only `js/materials-quotation*.js` call `mq_*`. Never a `wr_` or `pur_` call.
- Removing keeps the row, with who and when. Nothing is deleted.
- If 0139 is not applied, the tab works as today (and Download PDF still works for requested items).
- Migration number is **0139** (0138 is reserved by the receipt Paid via plan). It is **not** applied to the live database in this plan: that needs the owner's yes.
- No commits: the owner commits. Other uncommitted work in the tree is left alone. Never use Get-Content / Set-Content on repo files.

## Decisions the spec left open

- **Adding the same item twice** makes a second row (two people never overwrite each other); the PDF adds them up. The pop-up shows what is already on that supplier's list.
- **The note is for the supplier** and prints under the item. The box is labelled "Note for the supplier (prints on the PDF)".
- **The unit is copied** from the catalogue when the item is picked, so a later unit change never turns 50 sheets into 50 boxes.
- **Download PDF loads the list again first**, so the PDF never shows a list that went out of date on an open screen.

## Review Focus

1. The loading of hand-picked items fails for another reason than "0139 not applied" (no signal): the tab must show the error, never a shorter list that looks complete. → Task 4, T4e
2. A project or weekly-batch filter is on when Download PDF is pressed: the message says the filter is on, so nobody sends a partial list as final. → Task 4, T4d
3. Two people: one removes or changes an item the other still sees: a plain sentence, and no change to a removed row. → Task 1, S4
4. Save is pressed twice, or retried after a lost answer: items are saved once. → Task 1, S2
5. Escape or ✕ with items picked but not saved: it asks first. Enter in the search box never saves. → Task 4, T4c

---

### Task 1: Database update file (0139)

**Files:**
- Create: `supabase/migrations/0139_mq_hand_picked_items.sql`
- Test: `supabase/tests/mq_quotation.pglite.mjs` (load 0139 after 0127; add tests)

**Interfaces:**
- Consumes: `mq_owner()`, `mq_try_uuid(text)`, `mq_try_num(text)`, `mq_current(uuid)`, `pr_person_name(uuid)`
- Produces (all `returns jsonb`, granted to `authenticated` only):
  - `mq_extras_list()` → `[{id, supplier_id, name, branch, contact, supplier_active, catalog_item_id, item:{name,spec,unit}, unit, quantity, note, unit_price|null, price_date|null, added_by_name, added_at, changed_by_name|null, changed_at|null}]`
  - `mq_extra_prices(p_supplier uuid)` → `[{catalog_item_id, unit_price, price_date}]`
  - `mq_extra_add(p_op uuid, p_supplier uuid, p_lines jsonb)` with `p_lines = [{catalog_item_id, quantity, note}]` (1–100) → `{saved, replayed}`
  - `mq_extra_change(p_extra uuid, p_quantity numeric, p_note text)` → `{id}`
  - `mq_extra_remove(p_extra uuid)` → `{id}`; already removed = same answer
- Refusals: `OFFICE_ONLY, BAD_OPERATION, BAD_SUPPLIER, SUPPLIER_INACTIVE, NO_ITEMS, TOO_MANY_ITEMS, BAD_ITEM, BAD_QTY, EXTRA_GONE`
- Table `mq_extras`: `id, owner_id, op_id, line_no, supplier_id, catalog_item_id, unit, quantity numeric(14,3) > 0 and <= 1000000, note (<= 300), added_by/at, changed_by/at, removed_by/at`, `unique (op_id, line_no)`

- [ ] **Step 1: Write the failing tests** in `mq_quotation.pglite.mjs`:
  - S1 add, list and grants: staff add two items (one priced, one not); the list has `quantity`, `unit` from the catalogue, `unit_price` 250 for the priced one and `null` for the other, `added_by_name` `Ana`; the five functions join `GRANTED`
  - S2 retry: the same `p_op` twice → `replayed: true`, still 2 rows; another company's caller with that op → `BAD_OPERATION`
  - S3 refusals: worker and team leader `OFFICE_ONLY` on all five; quantity `0`, `-1`, `1000000.5`, `1.2345`, `'abc'`, `'NaN'` → `BAD_QTY`; `[]` → `NO_ITEMS`; 101 lines → `TOO_MANY_ITEMS`; inactive item or other company's → `BAD_ITEM`; inactive supplier → `SUPPLIER_INACTIVE`; other company's supplier → `BAD_SUPPLIER`; a refused save leaves 0 rows
  - S4 change and remove: STAFF2 changes STAFF's row (`changed_by_name` `Ben`); remove keeps the row with `removed_by`; remove again answers the same and keeps the first remover; change after remove → `EXTRA_GONE`
  - S5 isolation: another company lists `[]` and gets `EXTRA_GONE` on change / remove
  - S6 the unit stays `sheet` after the catalogue item's unit changes
  - S7 `mq_list` gives the same answer before and after adding a hand-picked item for a requested item
  - the "nobody reads the tables directly" test gains `mq_extras`; the "moves no money" test also reads 0139
- [ ] **Step 2: Run** `node supabase/tests/mq_quotation.pglite.mjs`. Expected: fails (file missing)
- [ ] **Step 3: Write 0139**, with 0127's header style, advisory lock per op id, errcode `P0001` and revoke / grant block
- [ ] **Step 4: Run again.** Expected: 25 earlier tests and the new ones pass

### Task 2: Buy list rules in the core

**Files:**
- Modify: `js/materials-quotation-core.js`
- Test: `tests/materials-quotation.test.js` (section H)

**Interfaces:**
- Consumes: `mq_extras_list()` rows
- Produces:
  - `buyList(lines, today, opts?)`, `opts = { extras, allLines }`. Rows gain `kind: 'request' | 'hand'` and `catalog_item_id`, `item_name` (name · spec, no unit); hand rows also `extra_id, note, also, added_by_name, changed_by_name`; `unit_price` / `amount` may be `null`. Groups gain `priced` (true when any row has an amount) and `supplier_active`. Without `opts` the answer is as today.
  - `alsoRequested(extra, lines)` → `''` or `Also requested: 50 sheet`, adding ` (<supplier>)`, ` (on hold)` or ` (no supplier price yet)` when that request is not in this supplier's box
  - `pdfModel(group, {today, preparedBy})` → `{supplier, contact, date, preparedBy, fileName, lines:[{item, qty, unit, note}]}` and nothing else
  - `searchItems(catalog, priceMap, text, skipIds, limit)` → `{list, more}`: every word must match name, spec, unit, category, brand or aliases; priced items first, then by name
  - `parseQty(text)` → number or `null` (> 0, ≤ 1,000,000, 3 decimals); `fmtQty(n)`
  - `isMissingFunction(err)` → true only for PostgREST `PGRST202`
  - new `ERRORS` sentences for the codes of Task 1, and `BUY_WORDS.handBanner`, `BUY_WORDS.byHand`

- [ ] **Step 1: Write the failing tests** H1–H8: merge into one box and a box of only hand-picked items; subtotal and `priced`; the same item in the same unit (`pc` = `piece`) is one PDF line with 50 + 20 = 70, different units stay two; `0.1 + 0.2` = `0.3`; `JSON.stringify(pdfModel(...))` contains no price, project, scope, worker, picker or other supplier; file name strips `\ / : * ? " < > |`; on-hold lines never reach a model; `alsoRequested` in its four forms; `searchItems` order, limit and words in any order; `isMissingFunction` false for a network error; one sentence per refusal
- [ ] **Step 2: Run** `node tests/materials-quotation.test.js`. Expected: H tests fail, the 66 earlier pass
- [ ] **Step 3: Implement.** `buyListPaperHtml` shows hand rows as `Picked by hand`, `—` for no price
- [ ] **Step 4: Run again.** Expected: all pass

### Task 3: The PDF

**Files:**
- Create: `js/materials-quotation-pdf.js`
- Modify: `admin.html` (script after the core, before the screen; versions `20261219a`)
- Test: `tests/materials-quotation.test.js` (section I)

**Interfaces:**
- Consumes: `pdfModel` of Task 2; `_dacsEnsureJsPDF`, `_dacsImgDataUrl` (`js/print-utils.js`)
- Produces: `MaterialsQuotationPdf = { build(jsPDF, model, logo), download(model), pdfText(s) }`

- [ ] **Step 1: Write the failing tests** with a recording fake jsPDF: I1 one page has the title, subtitle, To, date, prepared by, six headings, each line and the footer; I2 120 lines make more than one page, each with the heading row, `Page 2 of N`, and every line number 1–120 exactly once, none below the footer line; I3 a 156-character name wraps and the next row starts below it; I4 `pdfText`: `Φ` → `Ø`, `₱` → `PHP `, `″` → `"`, keeps `– · ² ° × ’ ”`, anything else → `?`; I5 a loader that never answers ends in `PDF_LIBRARY` after 30 s (fake timer); I6 the file names no `mq_`, price, project or amount field
- [ ] **Step 2: Run.** Expected: I tests fail
- [ ] **Step 3: Implement** with Helvetica, mm units, margins 15, own table drawing
- [ ] **Step 4: Run again.** Expected: all pass

### Task 4: The Buy list screen

**Files:**
- Modify: `js/materials-quotation.js`, `css/materials-quotation.css`
- Test: `tests/materials-quotation.test.js` (section T)

**Interfaces:**
- Consumes: Tasks 1–3
- Produces: `data.extras`, `ui.handOn`; pop-up ids `__mqPick`, `__mqChange`, `__mqRemove`; `PickByHand(opts)` controller exported for tests, like `AddPrices`: `{st, load(), setSupplier(id), add(itemId), drop(itemId), setRow(itemId, patch), problem(), save()}`

- [ ] **Step 1: Write the failing tests:**
  - T4a the box shows both kinds, `Picked by hand · Ana Reyes`, Change, Remove, `+ Add item`, `Download PDF`; a supplier with only unpriced items shows `no estimate`, not ₱0.00; the toolbar has `+ Pick items by hand`
  - T4b the controller: search, add twice = one row, a missing quantity stops the save with a sentence, `save()` sends one op id and reuses it after a failure
  - T4c leaving with picked items asks; with none it does not; Enter in the search does not save
  - T4d Download PDF calls `mq_list` and `mq_extras_list` again, builds only that supplier, and names the filter in the message; nothing left → `Nothing is left on this supplier's list.`
  - T4e `PGRST202` on `mq_extras_list` → the tab as today, no pick buttons, Download PDF still there; any other error → the error shows and no box is drawn
- [ ] **Step 2: Run.** Expected: T tests fail
- [ ] **Step 3: Implement**; styles for the pick pop-up, the by-hand row and phone widths
- [ ] **Step 4: Run again.** Expected: all pass

### Task 5: All tests, docs

- [ ] `npm test`, `node --check` on the three JS files, `node supabase/tests/mq_quotation.pglite.mjs`: all pass; §AB of `money-math.test.js` still green
- [ ] Update `CLAUDE.md` (Materials Quotation rule), `docs/ARCHITECTURE.md`, `docs/DATABASE_SCHEMA.md`, `supabase/migrations/README.md` (0139, **not applied**), the new spec's status, and the 2026-11-26 spec's §13 pointer

### Task 6: Look at it

- [ ] A local page with made-up data (outside the repo) drives the real screen files: boxes, pick pop-up, Change, Remove, phone width
- [ ] Download a real PDF through the real jsPDF (short and 120 lines), turn its pages into pictures and read them; search its text for a price or project name
