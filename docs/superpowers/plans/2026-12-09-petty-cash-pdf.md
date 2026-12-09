# Petty Cash Download PDF Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A **Download PDF** button on Requests › Purchasing › Cash › Daily report that saves the petty cash report as a PDF laid out like the owner's sample.

**Architecture:** One new browser file, `js/petty-cash-pdf.js`, with pure parts (shape `pur_cash_report` + `pur_purchase` answers into a model, turn the model into HTML pieces, decide which piece goes on which A4 sheet) and one browser part (render in a hidden same-origin iframe, measure, paginate, save with html2pdf.js loaded inside that iframe). `js/purchasing-admin-cash.js` only adds the button. No database change.

**Tech Stack:** Vanilla JS (UMD like `js/weekly-report-print.js`), html2pdf.js 0.10.1 from cdnjs (same URL as `js/billing-receipts.js`), node tests with no dependencies.

**Spec:** `docs/superpowers/specs/2026-12-09-petty-cash-pdf-design.md`

## Global Constraints

- **Read only.** The new file calls `pur_purchase` and nothing else on the server; no `.insert(` / `.update(` / `.upsert(` / `.delete(` / `db.collection(`. `pur_cash_report` stays called only by `purchasing-admin-cash.js`, which passes its answer in.
- Numbers agree with the Daily report table: a day's spent = that day's `Paid to supplier` + `Paid labor` + `Paid overhead` rows of `PA.reportRows(rep)`; petty cash left = `rep.closing`.
- Up to **7 days** (From and To included). Longer: button disabled, title text `Download PDF works for up to 7 days — use Print or CSV`.
- Main owner only (the button lives only in `reportPanel`, which only the tracker opens).
- Dates from `YYYY-MM-DD` parts with `new Date(y, m - 1, d)`; never `toISOString().slice(0,10)`. Tests run with `process.env.TZ = 'America/Los_Angeles'`.
- File name: `'petty-cash-' + name.replace(/[^A-Za-z0-9]+/g, '-') + '-' + from + '-to-' + to + '.pdf'` (the CSV's rule).
- Words on the PDF as in spec §7 ("Petty Cash & Expenses", "How much petty cash is left", "Spent per day", "By project", "PROJECT CONTROL", "PETTY CASH", "Spent today" / "Spent on 21 Nov", "Unreconciled shortfall", "Part payment ₱X of ₱Y", "Voided <day>", "Correction").
- Look: copy CSS from `C:\Users\John Aerol Tapales\Documents\Dacs Reports\Daily (Petty Cash)\petty-cash-purchases-2026-11-21.html` (Inter, `--green #0f5c3f` palette, cards, ring) into a `PCP_CSS` string; every class prefixed `pcp-`.
- No commits: the user commits by hand. Leave changes in the working tree.

## Review Focus

1. **`pur_purchase` fails for one purchase** (voided, NOT_FOUND, network) → the PDF still downloads; that payment shows as one item (its `items` names joined) on its first project's card (or Company stock), and a note says item detail could not be loaded. *Test in Task 1.*
2. **A card longer than the space left / longer than a page** (a purchase with 30 lines) → rows continue on the next sheet under a repeated card head marked "continued"; a card head never sits alone at a sheet's bottom. *Test in Task 2.*
3. **A day with money in but nothing spent** (only petty cash received or a refund) → no empty day section; it shows in the ledger only. *Test in Task 1.*
4. **Names with `<`, `&`, quotes** (supplier, item, worker, buyer) → escaped everywhere. *Test in Task 2.*
5. **Nothing spent in the range, or range over 7 days, or To before From** → button disabled with its reason; no request made. *Test in Task 1 (`pcpRange`) and Task 3 (button state).*

---

### Task 1: The model

**Files:**
- Create: `js/petty-cash-pdf.js` (pure part)
- Test: `tests/petty-cash-pdf.test.js`

**Interfaces:**
- Consumes (node: `require('./purchasing-admin-core.js')`; browser: `root.PurchasingAdmin`): `round2`, `peso`, `groupSpends`, `PAY_METHOD`, `reportRows`.
- Produces on `root.PettyCashPdf` (and `module.exports`):
  - `pcpRange(from: string, to: string) -> { ok: boolean, days: string[], reason: '' | 'BAD_RANGE' | 'TOO_LONG' }` — `days` oldest first, inclusive.
  - `pcpModel(rep: object, purchases: { [purchaseId]: doc | null }, today: string) -> Model`
  - `pcpPurchaseIds(rep) -> string[]` — distinct `purchase_id` of every payment in `rep.days`.

```
Model = { buyer, from, to, rangeText, opening, received, refunds, paidOut, returns,
          left, shortfall, pctLeft, spentDays: [{day, spent}],
          last: {day, label, spent, places},
          ledger: [{sign: '+'|'−', text, amount, day}],
          projects: [{key, name, tag, byDay: {[day]: number}, total}], totals: {byDay, total},
          sections: [{day, heading, spent, cards: Card[], breakdown: {materials, overhead, labor} | null}],
          notes: string[] }
Card  = { key, name, tag: 'Project Control'|'Company stock'|'Company overhead', sub, total,
          items: [{name, sub, qty, amount, voided: string|null}], note }
```

Rules the code must follow (spec §8):
- Card key by place **name**: `'n:' + name.trim().toLowerCase()` (purchase line `folder_name`, spend `place`), `'stock'` for warehouse lines, `'company'` for spend place `Company overhead`. So a project's purchases and its labor share one card.
- A payment's share per card = payment × (card's lines gross + its delivery shares − its discount shares) ÷ purchase total; `round2`; the **last** card of that purchase takes `payment − sum of the others`.
- Purchase total = Σ line `amount` + Σ delivery_fee charges − Σ discount charges. If payment ≠ total: card `note` = `Part payment ₱X of ₱Y · <supplier>` (X = that card's share).
- Items: each line → `{name: item_name, sub: 'Materials · <supplier>' + (docs ? ' · receipt attached' : proof_url ? ' · payment proof attached' : '') + (purchase_status === 'void' ? ' · purchase voided' : ''), qty: '<quantity> <unit>', amount: gross}`; charge shares → `Delivery fee` / `Discount` (negative) items with qty `—`. Spends (through `groupSpends`) → `{name: label, sub: 'Labor payroll' | 'Overhead', qty: '—', amount}`.
- Card `sub` = distinct of `Paid by <PAY_METHOD[method]>` for payments, `Labor` / `Overhead` for spends, joined ` · `.
- An entry voided later keeps its day and counts in it; its items carry `voided: voided_on`. Sections, tiles and by-project all count it.
- `ledger` in day order: each received (`Petty cash received · <Method> · 18 Nov`, + `(buyer says not received)` when disputed), each refund in (`Refund from <supplier> · <day>`), one `Spent on <d Mon>` per day with spending, each return (`Returned to the owner · <day>`), each reversal (`Correction: <what> of <d Mon> voided`, sign from `effect`).
- `received` = Σ received; `paidOut` = Σ spentDays; `left = max(0, closing)`, `shortfall = max(0, −closing)`; `pctLeft = round(100 × left ÷ (opening + received))` clamped 0–100 (0 when the divisor ≤ 0).
- `last.label` = `Spent today` when `to === today`, else `Spent on <d Mon>`; `last.places` = cards that day.
- Sections newest first, only days with spending; heading `Today · Saturday 21 Nov` when the day is `today`, else `Saturday 21 Nov`; `breakdown` only on the first (newest) section.
- Projects ordered by total, largest first; `tag` as the card's.
- `notes`, each only when it applies: pending returns, cash counts in range (`Cash count <day>: counted ₱X, app ₱Y`), any voided item or reversal (the "stays on its own day" sentence), each purchase with no detail (`Item detail could not be loaded for <supplier> on <day>; shown as one line.`).
- `rangeText`: `Wednesday 18 – Saturday 21 November 2026`; across months `Sunday 30 November – Tuesday 2 December 2026`; across years both years; one day `Saturday 21 November 2026`.

- [ ] **Step 1: Write the failing tests** (fixture: a `rep` for 18–21 Nov with an opening, two receipts, a refund, payments incl. one part payment and one two-project purchase, a split payroll spend, an overhead spend, a payment voided on 20 Nov with its reversal, a pending return, a cash count; plus the matching `purchases` map)
  - `pcpRange('2026-11-18','2026-11-24')` → ok, 7 days; `…-25` → `TOO_LONG`; to < from → `BAD_RANGE`.
  - `opening + received + refunds − paidOut − returns + Σ reversal effects === rep.closing` (to the centavo).
  - every section's `spent` === Σ of that day's `Paid to supplier` / `Paid labor` / `Paid overhead` `amountOut` in `PA.reportRows(rep)`.
  - the two-project purchase's card shares add up exactly to its payment; the last card takes the remainder (use an amount that does not split evenly, e.g. ₱100.00 over three equal lines).
  - part payment card has `note` starting `Part payment ₱`.
  - split payroll shows one item, not two.
  - a day with only a receipt has no section but has a ledger line.
  - `purchases[id] = null` → one item named from `items`, note present, totals unchanged.
  - closing −50 → `left 0`, `shortfall 50`.
  - `last.label` is `Spent today` with `today = to`, `Spent on 21 Nov` otherwise; section heading starts `Today · ` only for today.
  - `rangeText` for the three range shapes above.
- [ ] **Step 2: Run** `node tests/petty-cash-pdf.test.js` → FAIL (module missing).
- [ ] **Step 3: Implement** `pcpRange`, `pcpPurchaseIds`, `pcpModel` in `js/petty-cash-pdf.js` (UMD as in `js/weekly-report-print.js`).
- [ ] **Step 4: Run** `node tests/petty-cash-pdf.test.js` → all `ok`, exit 0.

---

### Task 2: HTML pieces and sheets

**Files:**
- Modify: `js/petty-cash-pdf.js`
- Test: `tests/petty-cash-pdf.test.js`

**Interfaces:**
- Consumes: `Model` from Task 1.
- Produces:
  - `PCP_CSS: string`
  - `pcpUnits(model) -> Unit[]`, `Unit = { kind: 'hero'|'band'|'block'|'cardHead'|'row'|'cardFoot', section: number, card: string|null, html: string, contHtml?: string }` — section 0 is the summary (hero = header + four cards; blocks = ledger with ring, spent per day, by-project table head, one unit per project row, total row, notes); each day section starts with a `band` (green band: heading + `Spent ₱X`), then per card `cardHead` (name, tags, sub, total, column heads), one `row` per item, `cardFoot` (part-payment note, if any); the newest section ends with a `block` for the breakdown. `band` and `cardHead` carry `contHtml` — the same height, text `… · continued`.
  - `pcpPaginate(units, heights: number[], usable: number) -> Array<Array<{ i: number, cont: boolean }>>` — sheets of unit indexes; `cont: true` means render that unit's `contHtml`.
  - `pcpSheetHtml(units, sheet, pageNo, pageCount, model) -> string` — one `.pcp-sheet` (794 × 1122 px) with its units and the footer `DAC's Building Design · Petty Cash & Expenses · <range>` / `Page X of N`.

Paginate rules (the algorithm the signature does not fix):
- Every section starts a new sheet. Units go in order; one that does not fit starts a new sheet.
- A new sheet in the middle of a day section first repeats that section's `band` (`cont`); in the middle of a card, also its `cardHead` (`cont`). Summary continuation sheets repeat nothing.
- A `band` or `cardHead` never ends a sheet: if the next unit after it would not fit, the head moves to the next sheet.
- A unit taller than `usable` goes alone on its own sheet.
- `usable` = 1122 − footer height (pass 1078).

- [ ] **Step 1: Write the failing tests**
  - `pcpUnits(model)`: first unit `hero`; each day section's first unit `band`; supplier `A<b>&"C"` appears only escaped (`A&lt;b&gt;&amp;&quot;C&quot;`); `Unreconciled shortfall` appears iff `shortfall > 0`; `PROJECT CONTROL` and `PETTY CASH` tags on project cards; `Company stock` card has no `PROJECT CONTROL`.
  - `pcpPaginate` with synthetic heights: sections start new sheets; a card of 30 rows at 40 px each over `usable` 1078 splits, the second sheet starts `band(cont)`, `cardHead(cont)`, then rows; a `cardHead` that fits but whose first row does not moves to the next sheet; a 2000 px unit sits alone.
  - `pcpSheetHtml` contains `Page 2 of 5` and the range.
- [ ] **Step 2: Run** `node tests/petty-cash-pdf.test.js` → the new tests FAIL.
- [ ] **Step 3: Implement** `PCP_CSS`, `pcpUnits`, `pcpPaginate`, `pcpSheetHtml` (ring as inline SVG; escape with a local `esc` matching `RequestsAdmin.esc`).
- [ ] **Step 4: Run** `node tests/petty-cash-pdf.test.js` → all `ok`.

---

### Task 3: The button and the download

**Files:**
- Modify: `js/petty-cash-pdf.js` (browser part), `js/purchasing-admin-cash.js` (`reportPanel`, ~line 448–494), `admin.html` (script tag after `purchasing-admin-cash.js`, line ~5676; bump that file's `?v=`), `package.json` (`test` script: append `&& node tests/petty-cash-pdf.test.js`), `docs/ARCHITECTURE.md` (module map), `CLAUDE.md` (petty cash rule: one sentence — the Download PDF reads `pur_cash_report` + `pur_purchase` only).
- Test: `tests/petty-cash-pdf.test.js`

**Interfaces:**
- Consumes: Tasks 1–2; `RA.rpc`, `PA.notice`, `PA.errorMessage`.
- Produces: `PettyCashPdf.download(rep: object, opts: { today: string, rpc: (name, args) => Promise }) -> Promise<void>` — fetches `pur_purchase` for `pcpPurchaseIds(rep)` (a failure stores `null`), builds the model, renders in a hidden iframe (`srcdoc`: `PCP_CSS`, the Inter font link, a 794 px wide measuring column), waits for `document.fonts.ready`, measures each unit's `offsetHeight` (and `contHtml` heights equal), paginates, writes the sheets, loads html2pdf.js **inside the iframe** (cdnjs 0.10.1 URL from `billing-receipts.js`), saves with `{ margin: 0, filename, image: {type:'jpeg', quality: 0.95}, html2canvas: {scale: 2, useCORS: true, backgroundColor: '#ffffff'}, jsPDF: {unit:'mm', format:'a4', orientation:'portrait'}, pagebreak: {mode: 'css', before: '.pcp-sheet + .pcp-sheet'} }`, removes the iframe (also on failure). Script load failure rejects with `Error('PDF_LIBRARY')`.

- [ ] **Step 1: Write the failing tests** (read files as text, like `tests/billing-receipts.test.js`)
  - `js/petty-cash-pdf.js` has no `rpc('` other than `pur_purchase`, and none of `.insert(`, `.update(`, `.upsert(`, `.delete(`, `db.collection(`.
  - it contains `html2pdf.bundle.min.js` and `before: '.pcp-sheet + .pcp-sheet'`.
  - `purchasing-admin-cash.js` `reportPanel` has a `data-pdf` button after `data-csv`, calls `PettyCashPdf.download(`, and sets the `up to 7 days` title from `pcpRange`.
  - `admin.html` loads `js/petty-cash-pdf.js?v=` after `js/purchasing-admin-cash.js?v=`.
  - `package.json` test script runs `tests/petty-cash-pdf.test.js`.
- [ ] **Step 2: Run** `node tests/petty-cash-pdf.test.js` → new tests FAIL.
- [ ] **Step 3: Implement.** Button rules in `reportPanel`: disabled until `rep` loads; then enabled only if `pcpRange(st.from, st.to).ok` and the report has at least one payment or spend, else `title` = `Download PDF works for up to 7 days — use Print or CSV` or `Nothing spent from petty cash in these days`. On click: `disabled`, text `Preparing…`; on failure `PA.notice('The PDF could not be made. Check the internet connection, or use Print.')` for `PDF_LIBRARY`, else `PA.errorMessage(e)`; always restore the text.
- [ ] **Step 4: Run** `node tests/petty-cash-pdf.test.js` and `node --check js/petty-cash-pdf.js js/purchasing-admin-cash.js` → pass.
- [ ] **Step 5: Run** `npm test` → every suite passes (money tests included). If an existing test pins `purchasing-admin-cash.js?v=`, update that pin.

---

### Task 4: Check it in the app

- [ ] **Step 1:** Start the preview (`.claude/launch.json`), open `admin.html`. **Ask the user to sign in as the main owner in the pane** (Claude does not type the owner password: the sign-in goes to the live Supabase).
- [ ] **Step 2:** Requests › Purchasing › Cash › Daily report…, the buyer with petty cash, a 7-day range with spending → Download PDF. Check: the file downloads; page 1 shows the hero, four cards, ledger + ring, spent per day, by project; one section per day newest first; footers `Page X of N`; no blank last page; totals equal the Daily report table on screen.
- [ ] **Step 3:** Set an 8-day range → button disabled with its title. Read `read_console_messages` → no errors.
- [ ] **Step 4:** Send the user a screenshot of page 1 and the file. No commit.
