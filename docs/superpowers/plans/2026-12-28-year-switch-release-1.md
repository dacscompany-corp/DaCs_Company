# Year Switch, Release 1: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From 1 January the office screens open on the new year, with one button that brings back 2026 in full.

**Architecture:** One new file, `js/year-view.js`, holds the year picked, the rule and the button. Screens ask it
which rows to **draw**; loaded arrays and money functions are never touched. A change of year re-runs
`switchView(currentView)`, except Project Control and Accomplishment, which redraw themselves so open work is kept.

**Tech Stack:** plain HTML + vanilla JS, Node test files. No build step, no migration.

**Spec:** `docs/superpowers/specs/2026-12-28-year-switch-design.md`

**How it is run:** built in the owner's session, one task after another. **No commits: the owner commits.**

## Global Constraints

- The year is the Manila year. Dates from local or Manila parts, never `toISOString()`.
- The first year is 2026. A date before it counts as 2026; a date in the future counts as this year.
- No year symbol in `_projSpent`, `_projEarned`, `_projMargin`, `_recognisedProfit` or the allocation functions.
- Never shorten a loaded array (`expFolders`, `_pmProjects`, `_rbRows`, `_wfRet`, ...): reference numbers and other files read them.
- Every caller works when `window.YearView` is missing: it then shows everything.
- Strip: "You're looking at 2026, a past year. You can still add or fix 2026 records, and they stay in 2026."

## Review Focus

1. A project whose typed start date is after the day it was added: it shows from the earlier of the two (Task 2).
2. A record dated next year typed today (a January quotation): it shows this year instead of nowhere (Task 1).
3. A timestamp of 31 Dec 17:00 UTC, which is 1 January in Manila: it belongs to the new year (Task 1).
4. Typing From / To dates in another year: the dates typed win over the year button (Task 3).
5. Changing the year with an Accomplishment Report open and unsaved: nothing typed is lost (Task 2).

---

### Task 1: The rule and the button

**Files:** Create `js/year-view.js`, `css/year-view.css`, `tests/year-view.test.js`. Modify `admin.html` (button beside
the bell, strip under the header, script before `admin.js`, `YearView.viewChanged(view)` in `switchView`), `package.json`.

**Produces (`window.YearView`):**
- `thisYear(): number`, `year(): number`, `isPast(): boolean`, `years(): number[]` (newest first)
- `set(y)`, `onChange(fn)`, `viewChanged(view)`
- `yearOf(v): number` (0 = no date), `shownIn(start, end, y?): boolean`, `shownOn(date, y?): boolean`
- `split(list, startOf, endOf?) -> { shown, hidden }`
- `earliest(...dates)`: the earliest usable date, or null
- `defaultDay(todayKey): 'YYYY-MM-DD'` (31 December of a past year, else `todayKey`)
- `note(n, words): html` ("4 projects finished in an earlier year. See 2026"), `''` when there is nothing to say
- `wireDate(inputId, adding)`: the late-entry line under a date box

- [x] Test, with a set clock: 31 Dec 23:59 and 1 Jan 00:00 Manila; open and finished records in both years; no date; next-year date; the 17:00 UTC timestamp; every record appears in at least one year.
- [x] Build it, run `node tests/year-view.test.js`, expect all ok.

### Task 2: Project screens

**Files:** `js/portal-app.compiled.js` (`FoldersGrid`), `js/pm-admin.js` (`_pmRenderProjectCards`, `_pmCardShown`), `js/boq-module.js` (`renderGridPage`).
**Dates:** folder = earliest of `startDate`, `createdAt` to `completedAt`; PM project = earliest of `startDate`, `createdAt` to `terminatedAt` when completed or terminated.

- [x] Test: a project finished in 2026 leaves the 2027 list and returns in 2026; an open one is in both; Spent is the same in both years; PM search still finds a hidden project; the note counts them.
- [x] Build it. An Accomplishment Report that is open is not redrawn.

### Task 3: Money lists and reports

**Files:** `js/quotation-module.js`, `js/reimbursement-module.js`, `js/cash-advance-admin.js`, `js/termination-requests.js`,
`js/pm-sharing-dashboard.js`, `js/warranty-fund.js`, `js/pc-expense-reports.js`, `js/pm-admin.js` (Reports), `admin.html`.

| List | Start | End |
|---|---|---|
| Quotations | quote date | `decidedAt` when won or lost |
| Reimbursement | expense date | last update when reimbursed or cancelled |
| Cash advances | `issued_on` | last repayment when fully paid; `voided_at` when voided |
| Closeout | `requestedAt` | `decidedAt` unless pending |
| Profit sharing | `completionKey` | the same day |
| Warranty set aside | `completedAt` | `releaseDue` once it has passed |
| Warranty spent | expense date | the same day |

- [x] Test each list for 2026 and 2027. The warranty money card is the same in both. Typed From / To dates win.
- [x] Reports: the year boxes go; a past year opens on its 31 December, and Daily becomes Annual.

### Task 4: Starting dates and late entries

**Files:** `js/overhead-module.js`, `js/purchasing-admin-purchases.js`, `js/purchasing-admin-cash.js`, `js/attendance-admin.js`,
`js/weekly-report-admin.js`, `js/daily-reports-admin.js`, `js/expenses-module.js`, `js/reimbursement-module.js`.

- [x] Past year: Overhead and petty cash open on December, Purchases on the whole year, attendance on its last week, Daily Reports on History at 31 December. Hours report never starts before 1 January of this year.
- [x] Add Expense, Add Payroll, Overhead and Reimbursement start at 31 December of a past year, with the line under the date.

### Task 5: Fence, docs, full check

- [x] `tests/money-math.test.js`: a section that fails if `YearView` appears in the money functions.
- [x] `docs/ARCHITECTURE.md`: `year-view.js` in the module map. Raise `?v=` of each changed file.
- [x] Every test file passes; look at the button and strip in the browser, wide and phone size.
