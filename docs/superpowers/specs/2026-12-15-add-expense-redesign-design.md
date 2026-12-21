# Add Expense redesign — Option C (form with live summary)

**Date:** 15 Dec 2026 · **Status:** approved by the owner 15 Dec 2026; built the same day, Edit Expense too (§9) (uncommitted)
**Mockup:** Design canvas "Add Expense Redesign", artboard *Option C — Form with live summary*
(https://claude.ai/artifact/DcdyF8WkZ5eexbkx1vBon4#artboard-OptionC). The owner picked Option C on 15 Dec 2026.

## 1. Why

The Add Expense pop-up (`#addExpenseModal` in `admin.html`, logic in `js/expenses-module.js`) is hard for
non-techy staff:

- four boxes about paying overlap: *Paid with*, *Paid now?*, *Paid from*, *How*, plus a technical note
  ("'Paid with' alone never marks it paid … A payment never changes Spent.");
- the receipt boxes are labelled with codes (PO / DR / SI / PR);
- every choice is hidden in a dropdown;
- everything sits in one long column, and nothing shows the whole expense before Save.

**Goal:** someone who is not techy can add an expense without help, and can see exactly what they are
about to save before pressing Save.

## 2. Goals, non-goals, anti-goals

**Goals**
- The Option C layout: the form on the left, a live summary on the right with the Save button.
- Tap buttons instead of dropdowns for Category, *Have you paid?*, *How did you pay?*, *Whose money*.
- Plain words everywhere (§6).
- The summary updates as the person types: total, item, category, date, store, payment, photo count,
  and a "Ready to save" checklist of the required fields.

**Non-goals**
- No change to **what is saved**: same fields, same server call (`pur_record` through
  `DacsPendingSave`), same money rules. `handleAddExpense`, `_expPaidNowPayments`,
  `_expPaidNowProblem` and `_expPayHowOf` are not edited.
- No new data field, column or migration.
- ~~Edit Expense keeps its current look in this change.~~ Superseded the same day: the owner asked for Edit
  too ("Yes, do Edit too") — see §9.
- The old "Also add this to inventory" tick stays exactly as it is (hidden while Stock is on).

**Anti-goals (a failure even if it works)**
- Tapping a way of paying (Cash, GCash…) must **never** record a payment. Only *Have you paid?* =
  *Yes, in full* / *Part only* does — the rule in CLAUDE.md (Reconciliation) and
  `tests/reconciliation-admin.test.js`.
- Staff without the Buyer switch must not see *Have you paid?*, *Whose money* or the Store box (as today).
- An existing category value or option must never disappear (labor-contract labels, "Currently set").
- The form must never refuse to save without saying why (see the hidden-required trap in §4).

## 3. Approaches

1. **New look on top of the existing fields (chosen).** Every current input and select keeps its id,
   values and `required` flags. The new buttons set the matching select's value and fire its `change`
   event; the summary only reads those fields. The save code, the pending-save lock and the tests that
   read the markup (`reconciliation-admin.test.js` reads `<select id="expPaymentMethod">`,
   `<select id="expPaidNow" onchange="expTogglePaidNow()">`, `<select id="expPaidHow" …>` and
   `<div id="expPaidNowWrap" style="display:none;">`) keep working unchanged.
2. *Rewrite the form to read the buttons directly* — rejected: it rewrites `handleAddExpense` and the
   payment code that the money and reconciliation tests fence, for no gain the person can see.
3. *A separate new pop-up* — rejected: it would duplicate the pending-save wiring (R119/R121) that must
   stay single.

## 4. The design

### Layout
- The pop-up grows from 560 px to **1000 px** wide: two columns, form `minmax(0,1fr)`, summary `380px`.
- **Narrower than 860 px (phones, small laptops):** one column, the summary moves under the form, and a
  bar stuck to the bottom shows the total and the Save button, so Save is always in reach.
- New styles live under a new class on the modal (`.aec`), so Edit Expense (`#editExpenseModal`, also
  `.aer-scope`) does not change. `css/admin-renovation.css` has global `.doc-upload-state` rules — the new
  rules must win inside `.aec` only.

### Left column (keeps the class `aer-body`, so the pending-save lock in `_expShowPending` still disables
every control in it)
1. The pending-save box and the budget banner stay at the top, unchanged.
2. **What did you buy?** — `expName`.
3. **Category** — built from `expCategory`'s own options, **in the old list's groups** (owner,
   15 Dec 2026: "prior is the category that links in the works"), on **two tabs** (owner's pick the
   same day, after a real project showed 9 works as a wall of buttons): **Works (N)** — the project's
   works (*Labor contract workers*) plus any "Currently set" value — and **Added (N)** — the categories
   added through Edit list (*Custom categories*). Under the tabs, a short list (about 4½ rows, radio
   circles) that scrolls inside itself, so the form below never moves. It opens on the tab holding the
   chosen category (else Works) and scrolls that row into view; when the chosen one is on the other tab
   a line says so ("Chosen: … — on the Works tab"). A project with only one kind shows no tabs, just the
   list. **Edit list** opens the existing category manager (`toggleCatManager`); adding a category opens
   the Added tab so it can be picked at once.
4. One row: **How many?** (− / + around `expQty`) · **Price each** (`expUnitCost`) · **Date bought**
   (`expDate`, the normal date picker) with an *Add the time* link that shows `expTime`.
5. **Total** — `expAmount` stays a visible, editable box (it fills itself from quantity × price, as now),
   with the line "Different on the receipt? Type the real total."
6. **Have you paid for it?** (inside `expPaidNowWrap`: owner accounts and Buyer staff only) — three
   buttons *Not yet* · *Yes, in full* · *Part only (deposit)* → `expPaidNow` = `none` / `full` /
   `part`. *Part only* shows **Amount paid** (`expPaidAmount`). Under it: "Choose “Yes” only when the money
   has really been handed over."
7. **How did you pay?** (everyone) — buttons → `expPaymentMethod`: Cash · GCash · Maya · Bank transfer ·
   Cheque · Other. *Bank transfer* opens BDO · BPI · Metrobank · Other bank; *Other* opens Lalamove ·
   Credit card · Other — so every value the old list could record can still be recorded. No button chosen
   = "Not sure yet" (empty). Tapping the chosen button again clears it. The separate *How* box
   (`expPaidHow`) is hidden: it keeps following this choice through the existing `_expPayHowOf`, so the
   person answers once.
8. **Whose money paid for it?** (only while paying) — buttons built from `expPaidFrom`'s options
   (*Company* / *My petty cash* / *My own money*; the main owner sees *Petty cash* / *Own money* and then
   **Whose?** buttons from `expPaidPerson`).
9. **Store or supplier (optional)** — `expSupplier` with its supplier list; still only for owner accounts
   and Buyer staff (its wrapper is shown and hidden with `expPaidNowWrap`).
10. **Receipt photos (optional)** — four tiles: Purchase order (PO), Delivery receipt (DR), Supplier
    invoice (SI), Payment receipt (PR). Each keeps its `label.doc-upload` + file input
    (`data-doc-key`, `data-state-id`), so the existing listener still marks a tile as added.
11. **Notes (optional)** — `expNotes`.
12. The inventory tick, unchanged.

**Wrappers that code shows and hides keep their ids:** `expPaidNowWrap`, `expPaidAmountWrap`,
`expPaidFromRow`, `expPaidPersonRow`, `expMoreDetails`, `catManagerPanel`, `expInventoryFields` — so
`expTogglePaidNow`, `_expSetupPaidNow`, `toggleCatManager` and `expToggleInventoryFields` keep working
unchanged. (`expPaidFromRow` also holds the now-hidden `expPaidHow`.)

### Right column — the summary (its own column beside the left side)
The pop-up is at most 92% of the window high. On a 1366 × 768 laptop that is about 700 px, shorter than
the whole summary, so the summary column scrolls on its own when needed and **Save + Cancel stay pinned
at its bottom**.
- **Total** in large type (from `expAmount`) and "20 × ₱245.00" under it.
- Rows: Item · Category · Bought (date) · Store · Payment (*Not paid yet* / *Paid in full · Cash ·
  Company* / *Part paid ₱1,000 of ₱4,900*; for accounts without *Have you paid?*: the way of paying or
  "Not set") · Photos (*1 of 4 added*).
- **Ready to save** checklist: Item name · Category · Total above ₱0 · Date. A missing one shows as an
  empty circle; the checklist never blocks Save on its own — the browser's required-field check and the
  existing save checks do.
- **Save expense** = the existing `#addExpenseBtn` (`type="submit"`, same `data-label`), then **Cancel**.

### The hidden-required trap
`expCategory` is `required`. A `required` select hidden with `display:none` makes the browser refuse to
submit **without any message**. The hidden selects are therefore hidden visually only (the usual
screen-reader-only clip) and placed inside their button group, so the browser's own "Please select an
item" bubble appears next to the buttons.

### Code
- `admin.html` — new markup for `#addExpenseModal`, new `.aec` styles; every existing id kept.
- `js/add-expense-ui.js` (new, loaded after `expenses-module.js`) — builds the buttons from the selects,
  keeps them in step, the − / + stepper, the summary, the narrow-screen bar. The summary text comes from
  one pure function, so it can be tested.
- `js/expenses-module.js` — only calls to refresh the new layer: after `refreshCategoryDropdown`, on
  **every** way out of `_expSetupPaidNow` (it returns early for accounts without the Buyer switch, and fills
  the petty-cash options late, after `pur_cash_tracker` answers), after each `addExpenseForm.reset()`, and
  in `openExpModal`. No money logic changes.
- The same pop-up also opens from Project Control (`portal-app.compiled.js`, `openExpModal` for
  materials), so the new look shows there too, with no change to that file.
- `tests/add-expense-ui.test.js` (new, added to `npm test`) — the buttons set the right select values;
  a *How did you pay?* button never changes `expPaidNow`; the summary text for each payment state; every
  old id and option is still in the markup.
- `docs/ARCHITECTURE.md` — add the new file to the module map.

## 5. Data, money, permissions
No new field, column, storage folder or migration. Same body sent to `pur_record`. Staff keep seeing pesos
in this form (owner decision 2026-10-15). *Have you paid?*, *Whose money* and Store stay owner + Buyer
staff only (`window.currentCanBuy`), as `_expSetupPaidNow` decides today.

## 6. Words on screen
Title "Add an expense" · sub-line "Fill in the form — the summary builds up as you go." · *What did you
buy?* · *Category* · *Edit list* · *How many?* · *Price each* · *Date bought* · *Add the time* · *Total* ·
"Different on the receipt? Type the real total." · *Have you paid for it?* (*Not yet* / *Yes, in full* /
*Part only (deposit)*) · "Choose “Yes” only when the money has really been handed over." · *Amount paid* ·
*How did you pay?* · *Whose money paid for it?* · *Store or supplier (optional)* · *Receipt photos
(optional)* · *Notes (optional)* · *Your expense* · *Ready to save* · *Save expense* · *Cancel*.

The old note "'Paid with' alone never marks it paid — choose Paid in full or Paid part to record the
payment. A payment never changes Spent." is replaced by the one-line "Choose “Yes”…" helper.

## 7. Left to the builder
Exact spacing and colours (follow the mockup), button order inside a group, the stepper's step size
(1).

## 8. Calls made without the owner (please check)
1. ~~Edit Expense keeps its current look for now.~~ The owner asked for it the same day — §9.
2. *Bank transfer* and *Other* open sub-choices so no old value (BDO, Lalamove, Credit card…) is lost.
3. *How* is no longer its own question — it follows *How did you pay?*.
4. Store stays owner + Buyer staff only, as today.
5. Narrow screens: one column, summary under the form, Save bar stuck to the bottom.
6. ~~Category: custom categories first; labor-contract worker names behind *More*.~~ Corrected by the
   owner the same day: works first, added categories behind their own button; then, on a real project,
   two tabs, Works / Added, over a short scrolling list (§4 item 3).
7. The technical "A payment never changes Spent" note leaves this form (the rule itself is unchanged).
8. The **Total** box sits on the left under quantity and price (the mockup showed it only in the summary),
   because the real form lets you type a total that differs from quantity × price.

## 9. Edit Expense gets the same look (owner: "Yes, do Edit too", 15 Dec 2026)

Same approach: a look on top of the old fields. Every id `openEditExpenseModal`, `handleEditExpense`,
`_purSaveCorrection`, `_editExpLoadPayment`, `_editExpSetupPaidNow` and `_editExpPaidNowPayment` read stays,
with the same options and `onchange`. Nothing about saving, the correction, its reason or `pur_pay` changes.

- **Shared styles:** the `.aec` rules apply to both pop-ups (`.exp-modal.aec`); the old `.aer-scope` styles,
  used by nothing else, are removed. The `.eer-*` styles (reason box, "Payment so far") move under `.aec`.
- **Left column, top to bottom:** the reason box (purchase rows, unchanged words) · **Billing period**
  (a normal dropdown — it can be long; hidden for purchase rows as now) · What did you buy? · Category tabs and list
  (no *Edit list* here, as today) · How many? / Price each / Date bought · Total · **Payment so far** (read
  only, owner accounts, purchase rows) · **Have you paid for it?** (`editExpPaidNow`; *Yes, in full* reads
  *Yes, the rest* when part is already paid; when already paid the buttons are locked on *Yes, in full* and
  the existing "Already paid…" note shows) · How did you pay? · Whose money paid for it? · **Date paid**
  (`editExpPaidOn`) and *Whose?* · Store or supplier (purchase rows, owner + Buyer, as now) · Receipt photos
  ("✓ Attached — tap to replace" kept) · Notes.
- **Summary:** "This expense", same rows and checklist; Photos counts the tiles that hold a photo (old or
  new). Payment reads: *Not set* / the way of paying (no "Have you paid?" shown) · *Already paid* (locked) ·
  *No new payment* · *Paid in full* or *Paid the rest* · *Paying ₱X now*, each followed by the way of paying
  and whose money when chosen. Save = `#editExpenseBtn` ("Save changes").
- **Hooks:** `editExpTogglePaidNow` ends with `AddExpenseUI.refresh()`; `openEditExpenseModal` calls
  `AddExpenseUI.opened('editExpenseModal')` after `openExpModal`, which also opens Category on the tab holding this expense's category and hides an
  empty time box for the newly opened expense.
