# Company Branch Projects: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mark a Project Management job as a company branch once; from then on it records and shows costs only, and no client job's figures change.

**Architecture:** One column (`construction_projects.is_branch`) guarded by one trigger, and one small file
(`js/company-branch.js`) that answers "is this a branch?" for every screen. Company-wide screens split their project list
into client jobs and branches **once, where the data is loaded**, so the existing money code keeps running unchanged on
client jobs alone. Single-project screens skip what does not apply.

**Tech Stack:** plain HTML + vanilla JS, Supabase, Node test files, PGlite for the database test. No build step.

**Spec:** `docs/superpowers/specs/2026-12-28-company-branch-projects-design.md` (approved 28 Dec 2026)

**How it is run:** built in the owner's session, one task after another. **No commits: the owner commits.**

## Global Constraints

- Migration number **0152**. It changes no row. **It goes live before any of the website code**: without the column, every project save by an owner account fails. Applying it live needs the owner's yes.
- Branch = `isBranch === true` only. Never guessed from no budget, no email, or a name.
- Never delete or rewrite a record. Crossroad's ₱100,000 budget and payment stay on file.
- A branch never sends, prints or creates anything that asks someone to pay.
- Hide, never fill with ₱0. A figure that could not be read says so.
- A branch's cost is `PMShare.directCost(bills)`. No second copy of that rule, and no management fee in it.
- Staff see the tag, never the switch and never "Spent so far".
- No `isBranch` in `expenses-module.js`, `overhead-module.js`, `portal-app.compiled.js` or `pm-sharing.js`.
- Office sizes: 14/13 px text, 36 px boxes. Raise `?v=` in `admin.html` for every changed file.
- Copy on screen is the spec's, word for word (§5 to §9). Words the spec did not list are in Task 5.
- The folder also holds finished work that is not pushed yet, such as the year switch, which must go out before 1 January. Until 0152 is live, nothing from Task 2 on may be pushed with it.

## Review Focus

1. An account with no role at all, where `is_owner()` is null and not false: still refused (Task 1).
2. A terms PDF picked, or a budget typed, before the switch is turned on: neither is saved (Task 2).
3. "Spent so far" could not be read: the card says "Not available", never ₱0 (Task 3).
4. A past day marked paid while it still carried a fee: it reads **Saved**, not "Different total" (Task 5).
5. Reports when every project is a branch: the Company branches block shows, not "No Projects Yet" (Task 6).

## Files

| File | Its part |
|---|---|
| Create `supabase/migrations/0152_company_branch.sql` | The column and the trigger |
| Create `js/company-branch.js` | The one helper. Loaded before every file that uses it: in `admin.html` above `user-navigator.js`, in both portal pages above `client-management-app.js` |
| Create `tests/company-branch.test.js`, `supabase/tests/company_branch.pglite.mjs` | The proof. Added to `test` and `test:sql` in `package.json` |
| Modify `js/pm-admin.js`, `css/pm-admin.css`, `admin.html` | Form, list, workspace, Daily Expenses, Reports |
| Modify `js/pm-sharing-dashboard.js`, `js/termination-requests.js`, `js/warranty-fund.js`, `js/labor-invoice-module.js`, `js/user-navigator.js` | Leave branches out, or close them with no bill |
| Modify `js/client-management-app.js`, `Client Management.html`, `Dacs Partnership.html` | Portals |
| Modify `cloudflare-worker-notify/worker.js` | Nightly alert |

---

### Task 1: The column and its guard

**Files:** Create the migration and `supabase/tests/company_branch.pglite.mjs` (same shape as `office_writes.pglite.mjs`: real 0001, 0002, 0005, 0018, 0060, then 0152 word for word). Modify `supabase/migrations/README.md` (row, next number 0153), `docs/DATABASE_SCHEMA.md`, `package.json`.

**Produces:** `construction_projects.is_branch boolean not null default false`; errors `BRANCH_OWNER_ONLY`, `BRANCH_CLOSED`.

- [ ] Test, each try undone after: owner turns it on and off; owner adds a branch; staff, partner, client, worker and **no-role** turning it on → `BRANCH_OWNER_ONLY` or no row changed; staff adding a branch → `BRANCH_OWNER_ONLY`; staff changing the name of a branch, with or without `is_branch` sent unchanged → saved; owner changing it on a `completed` or `terminated` job → `BRANCH_CLOSED`, also when the same save reopens the job; closing a branch → saved; every row that was there before reads false; the file runs twice.
- [ ] Run `node supabase/tests/company_branch.pglite.mjs`, expect it to fail.
- [ ] Write one `before insert or update` trigger, `cproj_branch_guard()`. The role check is `if is_owner() is not true`, because `not is_owner()` lets a null through.
- [ ] Run it again, expect all ok.
- [ ] **Stop and ask the owner before applying 0152 live.** After the yes: apply it, then check on the live database that the column and trigger exist, that every project reads false, and that the project count is unchanged. If the answer is not yet, go on building and say in every wrap-up that the website must not be pushed.

### Task 2: The helper and the project form

**Files:** Create `js/company-branch.js`, `tests/company-branch.test.js`. Modify `js/pm-admin.js` (`pmOpenProjectModal`, `pmEditProject`, `pmSaveProject`), `admin.html` (`#pmProjectModal`), `tests/helpers/pm-admin-sandbox.js` (load the helper first).

**Produces (`window.CompanyBranch`):**
- `is(p): boolean`, `clientJobs(list): list`, `branches(list): list`
- `who(p): 'Branch owner' | 'Client'`
- `refusal(message): string`, plain words for the two database errors

**Produces (`pm-admin.js`):** `_pmFormIsBranch(): boolean`, `_pmFormShowBranch(on)`. Boxes to hide are wrapped in `[data-pm-client-only]` in the page.

- [ ] **Before any website change**, save how today's code draws one made-up client job, with a set clock: project list, Overview and its print, Reports print, both portals. Keep it in `tests/fixtures/company-branch-before.json`. Every "same as before" test below compares with this file.
- [ ] Tests:
  - `is` is true for `true` only (not `'true'`, `1`, null, or a missing project).
  - Switch on hides Client Email, Budget, Fee, Financial agreement and Terms; the label reads **Branch owner**; Partner Email stays; Pending Agreement is not offered.
  - Editing a saved job, switch on: the update holds `isBranch: true` and `managementFeePct: 0`, and has **no** `budget`, `clientEmail`, `partnerTerms` or `partnerTermsPdf…` key. `pending_agreement` is saved as `active`. The sharing boxes are not checked and `PMShare.save` is not called.
  - A new branch saves budget 0, fee 0, empty client email and terms. A PDF picked before the switch is not uploaded and a budget typed before it is not saved (Review Focus 2).
  - Turning the switch on with ₱100,000 verified asks the spec's sentence with that amount. No = nothing saved. A failed read of the payments stops the save and says so.
  - The question is not asked again on later saves of a branch.
  - Staff: no switch in the page, no `isBranch` in the save, and editing a branch still hides and leaves out the same boxes.
  - A completed or terminated job: the switch is disabled with "Reopen this job first to change this."
  - Switched off again: the saved budget and email are back in their boxes.
- [ ] Run, expect fail. Build. Run `node tests/company-branch.test.js`, expect all ok.

### Task 3: The project list

**Files:** `js/pm-admin.js` (`_pmLoadProjectsList`, `_pmFilterDefs`, `_pmCardShown`, `_pmGridResultText`, `_pmApplyGridView`, `_pmNeedsALook`, `_pmRenderProjectCards`, `_pmSwitchRender`), `css/pm-admin.css`. Test: `tests/company-branch.test.js`, `tests/pm-projects-groups.test.js`, `tests/pm-projects-load.test.js`.

**Produces:**
- `_pmBranchSpent(projects): Promise<{ [projectId]: number } | null>`, null when the read failed. It reads `weekly_bills` for the branch ids only, paged by 1,000 like `_pmLastWorkDays`, and adds up with `PMShare.directCost`.
- `_pmCardShown(group, text, view, branch)`; filter key `'branch'`; card attribute `data-pm-branch`.
- `_pmBranchTag(): html`, used by the card, the header and the switcher menu.

- [ ] Tests:
  - A branch card has the tag and "Spent so far ₱198,667", and no budget line, "Add budget" or "Agreement not signed yet".
  - Several branches make **one** extra request; no branches, or a staff account, makes none.
  - A failed read shows "Not available" (Review Focus 3). Staff see the tag and no peso figure.
  - "Budget of active projects" and its "of N" count client jobs only. A branch never appears under "has no budget yet"; its "no work" reminders stay.
  - **Branches** is offered once there is one, even when nothing is idle or completed. It lists active, idle and completed branches of the year. With none left, the page goes back to Active.
  - With no branches, the page's HTML is the same as before the change.
- [ ] Run, expect fail. Build. Run the three files side by side, expect all ok.

### Task 4: Inside a branch

**Files:** `js/pm-admin.js` (`_pmInitWorkspace`, `pmWsTab`, `pmWsSwitchTo`, `_pmLoadOverview`, `_pmOvHtml`, `pmOvApplyRange`, `pmOvPrintReport`, `_pmDvReportHtml`, procurement and progress parts), `admin.html`.

**Produces:** `_pmWsTabFor(tab, p): string`, which gives `'overview'` for `'money'` on a branch and `tab` otherwise. Every way into a tab goes through it.

- [ ] Tests:
  - The header and the project switcher show the tag for a branch, and not for a client job.
  - Money is hidden on the computer and the phone, and shown again on the next client job. `pmOpenProjectById(id, 'money')`, a switch from another job's Money tab, and reopening with Money still open all land on Overview.
  - The frozen Crossroad case: ₱100,000 budget, ₱100,000 verified, ₱198,667 cost. The Overview and its printed report show ₱198,667 and contain none of: 100,000, "budget", "Cash Receipt", "Warranty", "Sharing", "Payment". Switched off, both show what they show today.
  - The Overview does not read payments or sharing for a branch. The date filter still works.
  - Procurements do not offer "Assigned to Client" or "Bought by Client", hide "By client", and keep a saved item's status.
  - Progress reports and the Project costs report say "Branch owner"; the signature line says "Partner".
- [ ] Run, expect fail. Build. Expect all ok, and `tests/pm-billing-docs.test.js`, `tests/pm-payment-section.test.js` still ok.

### Task 5: Daily Expenses words

**Files:** `js/pm-admin.js` (`_pmWeekLeaveOk`, `_pmWeekBillState`, `_pmWeekMustWait`, `_pmWeekSyncBill`, `_pmWeekStatusMeta`, `_pmWeekRenderHistory`, `_pmWeekRenderReadonly`, `pmCatSOA`, `pmWeekSave`, `pmWsSwitchTo`), `admin.html` (ids on the fixed words of `#ws-panel-week`).

**Words the spec did not list.** The page also says "bill" in places the spec's table leaves out. For a branch:

| Now | For a branch |
|---|---|
| Add to the bill · Bill so far · See bill | Add to the day · Total so far · See the day |
| Bill for (date) · Past bills · See what you sent on other days | Costs for (date) · Past days · See what you saved on other days |
| in all bills · No bills sent yet. | in all days · No days saved yet. |
| Write down what you paid today, then send the bill to the client. | Write down what you paid today, then save the day's costs. |
| Send a bill with no costs · Send the bill without it? | Save a day with no costs · Save the day without it? |
| Sending… · Sending photos… · The bill is still being sent. | Saving… · Saving photos… · The day is still being saved. |

**Produces:** `_pmWeekWords(p): object`, both sets of words side by side; the client set is today's text, unchanged. `_pmWeekPageWords()` puts them on the page when a project opens.

- [ ] Tests:
  - For a branch, everything drawn in every state (no project, loading, failed, draft, no costs, changed, saved, past day, saving, save failed, photo failed), every question and every message is searched for `client`, `sent`, `send` and `bill`: **none found**.
  - Button, marks and total read as in spec §7. No fee line.
  - A day marked paid that still carries a fee reads **Saved** (Review Focus 4).
  - A saved branch day has the same fields and status as a client day, with fee 0.
  - A category statement, on paper and as PDF, is titled **Cost statement**, says "Branch owner", and has no "Statement of Account".
- [ ] Run, expect fail. Build. Run it with `tests/pm-daily-expenses.test.js` and `tests/pm-empty-daily-bill.test.js`, expect all ok with their client wording untouched.

### Task 6: PM Reports

**Files:** `js/pm-admin.js` (`initPMReportsDashboard` picker, `loadPMRptData`, `renderPMReportsDashboard`, `_pmRptRenderKPIs`, `_pmRptRenderBvaChart`, `printPMReportsDashboard`), `admin.html` (`#pmRptBranchBlock`, id on the Budget vs Actual card).

**The split:** `loadPMRptData` keeps `_pmRptState.projects`, `bills`, `contracts` and `payReqs` for **client jobs only**, and puts branches in `_pmRptState.branches` and `branchBills`. When one branch is picked, `projects` and `bills` hold that branch and `_pmRptState.oneBranch` is true.

**Produces:** `_pmRptBranchModel(): { total, rows: [{ id, name, spent }], together } | null` (null = no branches), for the same year and period, without fees. The screen and the print both draw from it.

- [ ] Tests:
  - All Projects with one client job and Crossroad: budget, spent, remaining, cash and sharing equal the client job alone. The cards say "Client projects only". The block shows the branch total, its line, and "Client projects and branches together".
  - The block follows the year and the period, and is on the print.
  - One branch picked: costs, trend and lists only; no budget card, chart or column on the screen or the print. The picker has a **Company branches** heading.
  - Only branches exist: the block shows (Review Focus 5). A failed read shows an error, not ₱0. Staff see no figures.
  - No branches: the figures and the printed page are the same as before the change.
- [ ] Run, expect fail. Build. Expect all ok, with `tests/pm-sharing.test.js` and `tests/money-math.test.js`.

### Task 7: Sharing, closing and pick-lists

**Files:** `js/pm-sharing-dashboard.js` (`defaultFetch`: drop branches from `every` before anything is counted), `js/termination-requests.js` (`trPickProject`, `_jobColumn`, `_moneyColumn`, `trConfirmCloseout`), `js/warranty-fund.js` (`wfSyncCompleted`), `js/labor-invoice-module.js` (`_loadProjects`), `js/user-navigator.js` (the two pick-lists; the read-only list of a person's projects stays whole).

- [ ] Tests, on the real files:
  - Profit Sharing: a branch is in neither tab, asks for no bills or payments, and is not in the "Not linked" count. A saved group holding one says it is no longer in the list.
  - Closing the frozen Crossroad case, complete and terminate: status and closing date set; one closeout entry with cost ₱198,667, paid 0, to collect 0, no client account and no client email. **Not called:** `invGenerateFromCloseout`, `wfRecordCloseout`, the notifications table, the client account lookup.
  - The card says **"Close this branch. No final bill."** with the total cost, and nothing about collecting, overpaid or retention.
  - A client job closes exactly as today: invoice, reserve and message.
  - "Check for new" skips a completed branch and does not count it.
  - The labor invoice picker and "link a client" do not list branches.
- [ ] Run, expect fail. Build. Expect all ok, with `tests/warranty-ref.test.js`, `tests/pm-sharing.test.js`, `tests/pm-sharing-groups.test.js`, `tests/cash-advance.test.js`.

### Task 8: Partner and client portals

**Files:** `js/client-management-app.js` (`cmLoadProjectData`, `cmRenderPickerCard`, `cmOvApplyRange`, `cmRenderOverview`, `cmRenderKPIPerformance`, `cmRenderFinancialKPIs`, `cmRenderWeekly`, `cmWeekSOA`, and the budget reads at 1996 and 2833), **both** `Client Management.html` and `Dacs Partnership.html`.

**Produces:** `cmBudget(p?): number`, the only place the file reads a budget for display; 0 for a branch.

- [ ] Tests:
  - Client portal: a branch is dropped before the "only one project, open it" step, and from the older whole-table fallback too.
  - Partner portal, frozen Crossroad case: tag, ₱198,667, breakdown, weekly costs, reports, milestones and materials are there. Not there: Project Contract, Total cash receipt, Remaining cash receipt, "% of budget", Budget Status, Budget Utilization, Cost Variance, DUE, OVERDUE, PAID, 100,000.
  - "Statements of account" reads "Weekly cost statements"; the paper is titled **Cost statement** and says "Branch owner".
  - A client job in both portals draws the same HTML as before.
- [ ] Run, expect fail. Build. Expect all ok.

### Task 9: Nightly alert

**Files:** `cloudflare-worker-notify/worker.js` (`computeMetrics` reads `is_branch`; `adminMessages`, `partnerMessages`).

- [ ] Test (load the worker as `tests/progress-report-email.test.js` does): a branch gives the office direct cost, progress and today's expenses, and the partner the same three; no Remaining cash receipt or Revolving balance. A client job gives today's five and four. If `is_branch` cannot be read, the alert is still sent.
- [ ] Run, expect fail. Build. Expect all ok. **Releasing `dacs-notify` is separate and needs the owner's yes**; check it is the right Cloudflare account first.

### Task 10: Fences, documents, full check

- [ ] Fence: the four files in Global Constraints have no `isBranch` or `CompanyBranch`; no file but `company-branch.js` compares `.isBranch` itself (saving it in `pmSaveProject` is the one exception).
- [ ] Documents: `CLAUDE.md` (one money rule), `docs/ARCHITECTURE.md` (module row), `docs/DATABASE_SCHEMA.md`, the spec's status line.
- [ ] Raise `?v=`; `node --check` every changed JS file.
- [ ] Run every suite in `npm test` and the new SQL test, in parallel groups. Expect 0 failed.
- [ ] Look at the form, the list, a branch's five tabs, Reports and the close card in the browser with made-up data, at 1520 px and on a phone size.
- [ ] Hand over: what the owner checks signed in (turn it on for MCU, then Crossroad; look at both on computer and phone; partner portal), and the order: 0152 live, then the website, then `dacs-notify`.
