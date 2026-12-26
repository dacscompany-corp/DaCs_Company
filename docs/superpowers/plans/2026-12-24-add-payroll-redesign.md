# Add / Edit Payroll redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Add and Edit Payroll the approved look without changing what is saved.

**Architecture:** The old inputs keep their ids and stay what the save handlers read. A new `js/add-payroll-ui.js`
(pure half + page half, like `js/add-expense-ui.js`) draws the job list, buttons, slip and checklist from them.
`js/expenses-module.js` gets hook lines and the two fixes in spec §5.

**Tech Stack:** plain HTML + vanilla JS, no build step; Node tests with no dependencies.

**Spec:** `docs/superpowers/specs/2026-12-24-add-payroll-redesign-design.md`

## Global Constraints

- Never `npm run build`. No commit or push: the owner commits.
- Every id in the old Add and Edit forms stays, with its options and `required`.
- Staff: no contract total, balance, bar, "Fully paid" or live over-cap note.
- Dates from local parts, never `toISOString()`.
- Another session is editing `js/site-report-*` in this checkout: touch only payroll parts, no whole-file rewrites.

## Review Focus

- Contracts arrive after the form opens → the job list and the need to choose update by themselves (Task 1, U6).
- Two people with one name → both sets of jobs show, with worker numbers (Task 1, U3).
- The name is edited after a job was ticked → the job is unticked and nothing is chosen for them (Task 1, U7).
- A contract with no agreed amount → "No amount set", never "Fully paid" (Task 1, U4).
- An old row with a time, or with no payment method, opened in Edit → time kept; asked "Tap how you paid." (Task 3).

---

### Task 1: The pure half

**Files:** Create `js/add-payroll-ui.js`, `tests/add-payroll-ui.test.js`; modify `package.json` (`test`, right after
`add-expense-ui.test.js`).

**Interfaces — produces** (`window.AddPayrollUI`; uses `AddExpenseUI.peso`, `.num`, `.dateLabel`):
- `key(name) → string`
- `people(payroll, contracts) → [{ name, key, role, last }]`, most recently paid first
- `suggest(people, typed) → { known, label, names }`
- `ownIds(contracts, name) → [id]`
- `jobs({ contracts, name, picks, others, staff, stats, tagOf }) → { rows, ownCount, otherCount }`,
  row = `{ id, title, sub, on, pct, right, rightSub }`
- `regularOn({ applies, name, picks, ownCount, regular, dropped }) → boolean` (`regular`: null = not touched)
- `over(lines, staff) → string`, line = `{ title, amount, left, capped }`
- `slip(state) → { lead, name, amount, lines, how, date, count, checks, todo, title }`

- [ ] Write U1–U12 for the above, one behaviour each; run `node tests/add-payroll-ui.test.js`; expect FAIL (file missing).
- [ ] Implement; expect the U tests to pass.

### Task 2: Add Payroll

**Files:** Modify `admin.html` (`.apr-scope` style block → `.exp-modal.apx`; `#addPayrollModal`; script tag + `?v`),
`js/expenses-module.js`, `js/add-payroll-ui.js` (page half).

**Interfaces — produces:** `AddPayrollUI.refresh()`, `.opened(modalId)`, `.ready(modalId) → boolean` (shows what is
missing and returns false).

- [ ] Write M tests (every old id kept, words on screen, no old office words) and H tests: `ready('addPayrollModal')`
      is the first check in `handleAddPayroll`; `refresh()` in `lcPopulatePayrollPicker` and `payTogglePettyCash`;
      `opened('addPayrollModal')` in `openExpModal`; `splitGroup` holds `_splitStamp`; the receipt prints a time only
      when the value has one. Expect FAIL.
- [ ] Build the markup, styles, page half and hooks. Expect PASS.

### Task 3: Edit Payroll

**Files:** Modify `admin.html` (`#editPayrollModal`), `js/expenses-module.js` (`openEditPayrollModal`,
`handleEditPayroll`).

- [ ] Write E tests: every old id kept; `ready('editPayrollModal')` before anything is sent; the raw `paymentDate` goes
      into `#editPayDate` and is replaced only when the day changes. Expect FAIL.
- [ ] Build it. Expect PASS.

### Task 4: Prove it

- [ ] `node --check` on changed JS, then `npm test`: exit 0.
- [ ] Drive the real `admin.html` markup with the real `expenses-module.js` in a browser, with the save captured
      instead of sent: one job, two jobs, regular pay, office, government, petty cash, missing answers, staff, edit.
      The rows sent equal what the old form would send.
- [ ] Look at it at 1280, 768 and 390 wide.
- [ ] `docs/ARCHITECTURE.md` module map row.
