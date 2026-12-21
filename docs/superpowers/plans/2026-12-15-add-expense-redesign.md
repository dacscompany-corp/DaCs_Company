# Add Expense redesign (Option C) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the Add Expense pop-up the Option C look — form on the left, live summary with Save on the right, tap buttons instead of dropdowns — without changing what is saved.

**Architecture:** A new look on top of the existing fields. Every current input/select keeps its id, values and `required`; a new file `js/add-expense-ui.js` builds buttons from the selects, writes the chosen value back into them (firing `change`), and draws the summary from them. `js/expenses-module.js` only gains calls to `AddExpenseUI.refresh()`.

**Tech Stack:** plain HTML + vanilla JS, no build step; zero-dependency node tests.

**Spec:** `docs/superpowers/specs/2026-12-15-add-expense-redesign-design.md`

## Global Constraints
- Never run `npm run build`; no new DB column, migration or storage folder.
- Do not edit `handleAddExpense`, `_expPaidNowPayments`, `_expPaidNowProblem`, `_expPayHowOf`.
- Keep exactly: `<select id="expPaymentMethod">` (same 12 options), `<select id="expPaidNow" onchange="expTogglePaidNow()">` with first option `<option value="none">Not paid yet / record later</option>`, `<select id="expPaidHow" onchange="this.dataset.touched = '1'">`, `<div id="expPaidNowWrap" style="display:none;">`, and the ids `expPaidAmountWrap`, `expPaidFromRow`, `expPaidPersonRow`, `catManagerPanel`, `expInventoryFields`, `addExpenseBtn` (`type="submit"`, `data-label="Save expense"`), `expDocPO/DR/SI/PR` with `data-doc-key` / `data-state-id`.
- The left column keeps class `aer-body` (pending-save lock selector in `_expShowPending`).
- Hidden selects are visually hidden (clip), never `display:none` (required-field trap, spec §4).
- `#editExpenseModal` must look exactly as before: new styles only under `#addExpenseModal.aec`.
- A *How did you pay?* button changes `expPaymentMethod` only — never `expPaidNow`.
- The user commits by hand: no commits in this plan.

## Review Focus
- Many categories (contract worker labels + custom): only 8 buttons, the rest behind *More (N)*; the chosen one always visible.
- An old value not among the buttons (e.g. category "Worker" in *Currently set*, method "Lalamove"): its button shows chosen.
- Form reset after a save / opening again: buttons and summary return to empty (`refresh()` after `reset()`).
- Pending-save lock: new buttons are inside `.aer-body`, so they are disabled too.
- Main owner's late petty-cash options (`pur_cash_tracker`): *Whose money* buttons appear when the options arrive.

---

### Task 1: The pure half of `js/add-expense-ui.js`

**Files:** Create `js/add-expense-ui.js`, `tests/add-expense-ui.test.js`; Modify `package.json` (append `&& node tests/add-expense-ui.test.js` to `scripts.test`).

**Interfaces — Produces** `window.AddExpenseUI` with:
- `peso(n) -> string` — `'₱4,900.00'` (en-PH, 2 decimals); non-numbers → `'₱0.00'`.
- `num(str) -> number` — strips commas; `''`/garbage → `0`.
- `methodChoice(value) -> {main, sub}` — main ∈ `''|'Cash'|'GCash'|'Maya'|'bank'|'Cheque'|'other'`; `'BDO'|'BPI'|'Metrobank'|'Bank Transfer'` → main `'bank'`, sub = value; `'Lalamove'|'Credit Card'|'Other'` → main `'other'`, sub = value.
- `METHOD_MAIN`, `METHOD_BANK`, `METHOD_OTHER` — arrays of `{label, value}`: main Cash/`Cash`, GCash/`GCash`, Maya/`Maya`, Bank transfer/`Bank Transfer`, Cheque/`Cheque`, Other/`Other`; bank BDO, BPI, Metrobank, Other bank/`Bank Transfer`; other Lalamove, Credit card/`Credit Card`, Something else/`Other`.
- `categoryButtons(options, current, expanded) -> {shown:[{value,label}], more:number}` — options `[{value,label,group}]` (group = optgroup label or `''`); order: `Custom categories`, `Currently set`, then `Labor contract workers`; skip value `''`; max 8 unless `expanded`; `current` always in `shown`.
- `dateLabel(key, todayKey) -> string` — `'Today, 15 Dec 2026'`, `'Yesterday, 14 Dec 2026'`, else `'3 Dec 2026'`; `''` → `'Not set'`.
- `summary(s) -> {total, perUnit, item, category, bought, store, payment, photos, ready:{item,category,total,date}, allReady}` where `s = {item, category, qty, price, total, date, time, store, canBuy, paidNow, paidAmount, method, paidFrom, todayKey, photos}`.
  - `perUnit`: `'20 × ₱245.00'` when price > 0, else `''`.
  - `payment`: canBuy & `none` → `'Not paid yet'`; `full` → `'Paid in full'` + (method or paidFrom ? `' · '` + [method, paidFrom] joined `' · '` : ''); `part` → `'Part paid ' + peso(paidAmount) + ' of ' + peso(total)`; not canBuy → method or `'Not set'`.
  - `item/category/store`: trimmed or `'—'`; `photos`: `'N of 4 added'`.

- [ ] Write tests `T1 peso/num`, `T2 methodChoice maps all 11 old values`, `T3 categoryButtons order, cap 8, current kept`, `T4 dateLabel today/yesterday/other/empty`, `T5 summary payment states (none/full/part/no-buyer)`, `T6 ready flags (total 0 → false; missing date → false)`; load the file in `vm` with `window = {}` and no `document`.
- [ ] Run `node tests/add-expense-ui.test.js` → FAIL (file missing).
- [ ] Implement the pure functions (IIFE, `window.AddExpenseUI = {...}`; DOM code must not run when `document` is absent).
- [ ] Run → PASS.

### Task 2: The pop-up markup and styles (`admin.html`)

**Files:** Modify `admin.html` (`#addExpenseModal` block, its `<style>`, a `<script src="js/add-expense-ui.js?v=20261215a">` right after `expenses-module.js`); Test `tests/add-expense-ui.test.js`.

**Interfaces — Produces** containers the DOM half fills: `#aecCatChips`, `#aecMethodChips`, `#aecMethodSub`, `#aecPaidChips`, `#aecFromChips`, `#aecPersonChips`, summary ids `aecSumTotal`, `aecSumUnit`, `aecSumItem`, `aecSumCat`, `aecSumDate`, `aecSumStore`, `aecSumPay`, `aecSumPhotos`, checklist items `aecChk-item|category|total|date`, stepper buttons `aecQtyMinus`/`aecQtyPlus`, `#aecAddTime`, narrow bar `#aecBar` with `#aecBarTotal`.

- [ ] Write markup tests `M1 every kept id/flag from Global Constraints present`, `M2 modal has class aec and not aer-scope; #editExpenseModal still aer-scope`, `M3 hidden selects use class aec-sr (no display:none on expCategory/expPaymentMethod/expPaidNow/expPaidFrom/expPaidPerson)`, `M4 #addExpenseBtn inside #addExpenseForm`, `M5 script tag order`, `M6 spec §6 words present` ("Have you paid for it?", "How did you pay?", "Whose money paid for it?", "Ready to save", "Choose “Yes” only when the money has really been handed over.").
- [ ] Run → FAIL.
- [ ] Write the markup following the mockup and spec §4 (two columns, 1000 px, < 860 px one column + `#aecBar`, summary column scrolls with Save pinned); style under `#addExpenseModal.aec`.
- [ ] Run → PASS; `node tests/reconciliation-admin.test.js` and `node tests/expense-pending-save.test.js` still pass.

### Task 3: The DOM half and the hooks

**Files:** Modify `js/add-expense-ui.js` (add `init()`, `refresh()`), `js/expenses-module.js` (hooks), `docs/ARCHITECTURE.md` (module map line); Test `tests/add-expense-ui.test.js`.

**Interfaces — Consumes** Task 1 + Task 2 ids. **Produces** `AddExpenseUI.refresh()` (safe to call any time, no-op without the modal) and `AddExpenseUI.init()` (wires once, on DOMContentLoaded).

- `refresh()` rebuilds button groups from the selects' current options/values, shows `expTime` if it has a value, and redraws the summary.
- A button sets `select.value` then dispatches `change` (bubbling); method buttons clear on second tap; *Bank transfer*/*Other* open their sub-row.
- One `input` + `change` listener on `#addExpenseForm` redraws the summary.
- Hooks (one line each, `window.AddExpenseUI && AddExpenseUI.refresh()`): end of `refreshCategoryDropdown`; every exit of `_expSetupPaidNow` (wrap it: rename nothing — add the call before each `return` and at the end); after each `getElementById('addExpenseForm').reset()` (3 sites); end of the `addExpenseModal` branch of `openExpModal`; after `addCategory` / `deleteCategory` refresh.

- [ ] Write tests `H1 expenses-module.js calls AddExpenseUI.refresh in refreshCategoryDropdown, _expSetupPaidNow (count ≥ 3), openExpModal and after each addExpenseForm.reset()`, `H2 handleAddExpense source unchanged lines (paidNow line, payments line)`, `H3 method button handler never names expPaidNow` (read source of the method click handler).
- [ ] Run → FAIL. Implement. Run → PASS.
- [ ] `node --check js/add-expense-ui.js js/expenses-module.js`.

### Task 4: Whole check
- [ ] `npm test` → all suites pass.
- [ ] Browser: serve the folder, open `admin.html`, show the modal by script, fill sample values, toggle `expPaidNowWrap`; screenshot at desktop width and phone width (375). Check Edit Expense pop-up unchanged.

### Task 5: Edit Expense gets the same look (spec §9)

**Files:** Modify `admin.html` (`#editExpenseModal` → class `exp-modal aec`; `.aec` rules re-scoped to `.exp-modal.aec`; old `.aer-scope` block removed; `.eer-*` under `.aec`), `js/add-expense-ui.js` (one config per pop-up: add `k:'aec' p:'exp'`, edit `k:'eec' p:'editExp'`; `opened(modalId)`), `js/expenses-module.js` (refresh at the end of `editExpTogglePaidNow`; `opened('editExpenseModal')` after `openExpModal('editExpenseModal')`); Test `tests/add-expense-ui.test.js`.

**Interfaces — Produces** `AddExpenseUI.opened(modalId)`; `summary(s)` gains `s.mode` (`'add'|'edit'`), `s.locked`, `s.fullLabel`.

- [ ] Tests `T7 summary edit strings` (Not set / Already paid / No new payment / Paid the rest / Paying ₱X now), `E1 every edit id, option and onchange kept`, `E2 tiles keep label > .doc-upload-body > state (openEditExpenseModal toggles the label's attached class)`, `E3 nothing uses .aer-scope any more`, `H4 the edit hooks, handleEditExpense / _purSaveCorrection untouched`.
- [ ] Run → FAIL; implement; run → PASS; `npm test`; browser check (Edit desktop + phone, locked "already paid" state).
