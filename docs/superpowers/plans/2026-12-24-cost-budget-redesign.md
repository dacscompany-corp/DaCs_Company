# Cost and budget redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild a project's first page in Project Control, from *Cost and budget* down, in the owner's approved design.

**Architecture:** One pure function builds every row and total of the billing table. The page's parts read that one model, so the to-do,
the budget bars, the reserve and the table cannot disagree. The parts stay in `js/portal-app.compiled.js`.

**Tech Stack:** plain JavaScript, `React.createElement`, CSS, Node test files. No build step.

**Spec:** `docs/superpowers/specs/2026-12-24-cost-budget-redesign-design.md`

## Global Constraints

- Never run `npm run build`. Nothing is committed: the owner commits.
- No change to a money rule, saved record, print, CSV or server call. `tests/money-math.test.js` passes unchanged.
- Staff: no peso, no budget, no share of the contract on this page or in Overhead.
- Sizes: 14px text, 13px small, 36px buttons (44px on phones), 50px rings. No sideways scroll from 320px.
- Styles are written `.cbg .x`, because `.dacs-portal-scope button` and its h1 to h4 rules would win over a lone class.

## Review Focus

1. Additional Works has a split but the main project has none: no budget bars and no table, never a table of blanks.
2. A billing at 99.8% reads "99% used", never "100% used" beside "₱ 540 left".
3. A cost with a credit (negative row): the table still adds up to Actual Cost, and no bar runs backwards.
4. Labor's two lines add up to Labor when a support worker's contributions were moved to Overhead.
5. One purchase split across billings counts as one purchase, as on the Materials screen.

---

### Task 1: The billing table's model

**Files:** Modify `js/project-finance.js`. Test `tests/cost-budget-page.test.js` (new).

**Produces:** `pfBillingTable({ periods, payroll, expenses, overhead, allocationMap, folderId, childFolderIds, allTime })` returning
`{ rows, billings, hasBillings, hasSplit, split, missing, directCents, indirectCents, reserveCents, overhead: { rows, cents }, budgetCents, spentCents, allTime }`.
A row is `{ key, kind, period, count, split, budgetCents, spentCents, leftCents, pct, status }`; `kind` is `billing`, `overhead`, `cover`,
`coverPurchases`, `purchases` or `additionalWorks`; `status` is `healthy`, `advisory`, `high`, `over`, `none`, `needs`, `company` or `''`.
`pfFundBalances` also returns `notChargedBy: { overhead, cover, purchases }`, each `{ rows, cents }`.

- [x] Failing tests: rows add up to the cent in every case of spec §4 and §5; order of billings; no split; some split; no money yet; date filter.
- [x] Write the function, run `node tests/cost-budget-page.test.js`, expect every check to pass.

### Task 2: The page's parts

**Files:** Modify `js/portal-app.compiled.js`. Tests: the new file, `tests/helpers/portal-harness.js`.

**Produces:** `NeedsAction({ table, inboxPending, onOpen, isAdditionalWorks })`, `CostBudget({ project, table, finance, materialTx, inboxPending,
onOpen, isAdditionalWorks })`, `BillingBudgets({ table, onOpen, isAdditionalWorks })`, `OtherPages({ table, billing, periodCount,
additionalWorksCount, additionalWorksTotal, isAdditionalWorks, laborTx, materialTx, onOpen })`, `RecentEntries({ onOpen, laborTx, materialTx })`.
`table` is `null` for everyone but the owner, and that alone hides every budget.

- [x] Failing tests: words, statuses, Incomplete, All Time only, no split, what each role sees, the Overhead box gone for staff.
- [x] Write the parts, change the order on the page, remove `FlowCards` and `BillingSummary`.

### Task 3: Styles, and the look on screen

**Files:** Modify `css/expenses-mvp.css`, `admin.html` (`?v=`).

- [x] Styles for computer and phone. Up to 760px the table becomes a list of cards.
- [x] Look with made-up data as owner and staff, 320 to 1360 wide: the drawn project, no split, some split, date filter, no contract.

### Task 4: Old tests, unused styles, docs

**Files:** Modify `tests/billing-allocation.test.js`, `docs/project-control-chart.md`, `docs/ARCHITECTURE.md` if it names a removed part.

- [x] Change the old wording tests on purpose, keep every money check, and remove styles nothing uses after a search of every file.
- [x] `npm test`: every file passes.
