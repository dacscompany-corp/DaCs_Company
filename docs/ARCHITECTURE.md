# DAC's — System Architecture

The one document that explains how the whole thing fits together. Per-module detail lives in
the other files in `docs/`; this one is the map you read first.

**Stack:** plain HTML + vanilla JS (no build step, no framework except React-via-CDN on one
screen) → a Firestore-compatibility shim → **Supabase** (Postgres + Auth + Storage + Realtime).
Deployed on Vercel. An Android TWA wrapper exists but is **not in use by clients** (confirmed
2026-07-12); treat it as dormant, not as a supported surface.

---

## 1. Entry points and audiences

Seven HTML pages. Each is a separate app; they share `js/supabase-config.js` and little else
(except `attendance.html`, which has its own client).

| Page | Audience | Loads | Notes |
|---|---|---|---|
| `index.html` | Public | `home.js`, `booking.js` | One-page cinematic site; booking form saves appointments (plain insert, no read-back) |
| `admin.html` | **Owner + Staff** | ~19 modules | The whole back office. By far the biggest surface |
| `client.html` | **Design client** | `client-app.js`, `client-payment.js` | BOQ / design-side client portal |
| `Client Management.html` | **Construction client** | `client-management-app.js`, `client-payment.js` | |
| `Dacs Partnership.html` | **Partner** | `client-management-app.js`, `client-payment.js` | Same JS as above, different HTML |
| `share-capture.html` | **Owner + Staff (phone)** | self-contained | PWA **share target** (`manifest-admin-v2.json`). Share a receipt photo from any app → tag it → `expense_inbox` |
| `attendance.html` | **Worker / team leader (iPhone)** | `attendance-web-core.js`, `attendance-web-data.js`, `attendance-web.js` | Time In / Time Out, History (week / month, a day's photos) and Profile (Terms, Change password) for phones that cannot run WorkMate (Android only). Same records, bucket, paths, Terms version and server functions (`attendance_time_in` / `_time_out`) as WorkMate; online only. **Own Supabase client** (`storageKey: 'dacs-attendance-web'`), never `supabase-config.js`, so it never shares an office session. Normal sign-in with the captcha. Fenced by `tests/attendance-web.test.js` |

> **Client Management.html and Dacs Partnership.html are two live audiences sharing one JS
> file.** An HTML edit made for one usually has to be mirrored into the other. Forgetting is a
> recurring source of bugs.

**Roles.** `profiles.kind` is `admin` | `client` | `construction_client` (the shim splits one
table into three logical collections). Within `admin`, `profiles.role` is `owner` or `staff`.
Within `construction_client`, an `isPartner` flag selects the partner experience.

- **staff** — `window.currentUserRole === 'staff'`. Money is hidden from them across the app
  (`_staff()` in the portal, equivalent checks elsewhere). Percentages are shown instead of pesos.
- **allowed_modules** — narrows an admin account to specific nav sections on every screen.

---

## 2. The Supabase shim — read this before touching any data code

`js/supabase-config.js` exposes the **old Firebase globals** (`db`, `auth`, `storage`,
`firebase.firestore.FieldValue.serverTimestamp()`), so every module still reads like Firestore:

```js
db.collection('payroll').where('userId', '==', uid).onSnapshot(...)
```

…but underneath it is PostgREST. The mapping lives in one place — the **`REG` registry**:

- **collection → table** (`overheadExpenses` → `overhead_expenses`)
- **camelCase → snake_case columns**, automatically (`expenseName` → `expense_name`)
- `rename` overrides (`userId` → `owner_id`)
- `ts` — fields wrapped as Timestamps on read
- `kind` — the profiles split
- `jsonbData` — tables whose fields live in a single `data` jsonb blob
- `children` — nested arrays (e.g. `invoices.items` → `invoice_items`)
- `onSnapshot` is a real Postgres realtime subscription that re-runs the query on change
- `.omit(...fields)` (not Firestore) — a list read **without** heavy fields. Older receipt
  photos are inline base64 in `expenses` / `payroll` (~14 MB for one owner by 2026-10) until the
  plan-2 move; new ones are files in `uploads/expenseReceipts|payrollReceipts/<owner>/…`
  (0089, `js/receipt-storage.js`). Project
  Control reads both with `.omit()` and fetches a row's photos on demand. Each doc gets
  `_lazy: {field: true}` per omitted field that holds a value. A `_lazy` doc is a **partial
  copy**: load the full doc (`doc(id).get()`) before viewing its photos or **saving** it, or
  the save writes the photos back empty. Fenced by `tests/shim-omit.test.js`.

### The rules this creates

1. **A new field needs a real column.** Fields map straight to snake_case columns. Write
   `foo: 1` to a table without a `foo` column and the save **fails**. (Unless the table is
   `jsonbData`, where everything goes into the blob.)
2. **A collection whose table is `jsonbData` must be registered as such**, or reads silently
   return empty objects.
3. **Never save a `_lazy` doc.** Project Control's payroll list reaches `expenses-module.js`
   through `lcSyncFromPortal`, so `expPayroll` can hold partial copies — anything there that
   reads or writes `receiptImages` must refetch first (see `openEditPayrollModal`).
4. **`_ovAllExpenses` / `_ovAllPayroll` hold no photos and can be old.** They are read when the
   page loads and after a save in that tab; other accounts, tabs and devices change those rows
   without telling the page. Anything that prints or totals money reads fresh first
   (`_ovReadPayroll`, as the worker statement and the Overhead tab do) and never falls back to
   the copy if that read fails: a statement or receipt prints nothing, and Overhead keeps its
   operating costs but hides everything built on payroll. `tests/payroll-fresh-read.test.js`
   lists every reader.

---

## 3. The biggest structural fact: TWO parallel project systems

This surprises everyone. There are two unrelated notions of "project":

| | **Project Control** (design/build costing) | **Project Management** (site ops) |
|---|---|---|
| Project row | `folders` | `construction_projects` |
| Sub-unit | `projects` = **billing periods** (confusingly named) | `weekly_bills` (one row **per day**) |
| Costs | `payroll` + `expenses`, tied to a billing period | `weekly_bills.entries` (jsonb) |
| Contracts | `labor_contracts` | `pm_labor_contracts` |
| Overhead | `overhead_expenses.folder_id` | `weekly_bills.overhead` (a Daily Expenses category, since `0035`) |
| UI | `portal-app.compiled.js` (React) | `pm-admin.js` |

**`folders.id` and `construction_projects.id` are different id spaces.** Querying one with the
other's id silently matches nothing — that exact bug lived in the PM delete-cascade for months.
`overhead_expenses.folder_id` is a **`folders`** FK; it never points at a construction project.

The one bridge between them is `construction_projects.folder_id` (`0033`) — **nullable and
opt-in**, set by an admin so labor-contract "paid" totals can be reconciled across the two
ledgers. Most rows are null; it is not a general-purpose join.

PM overhead is a **billable direct cost**: it feeds `direct_cost_total` and the management fee is
charged on it, unlike Project Control overhead. Same word, different behaviour.

Also note: **`projects` means billing period**, not project. Read it that way everywhere.

---

## 4. Module map (admin.html)

| Module | File | What it owns |
|---|---|---|
| Project Control | `portal-app.compiled.js` | Folder grid, per-project cost/profit, drills (labor, material, overhead, periods, additional works) |
| Budget Overview / Expenses | `expenses-module.js` (8.1k lines — the biggest) | Folders, billing periods, payroll, expenses, pakyaw labor contracts. **Add expense records a purchase through `pur_record` (`0096`)** — the server picks the billing periods (actual purchase month, earliest billing number, shortage → Cover) and adds any "track in inventory" stock once per line; rows marked *From purchase* are edited (`pur_correct`, reason required) or voided (`pur_void`) through their purchase. A project with **no billing period** gets a Cover row tied to the project (`expenses.folder_id`): Project Control, the dashboard, the folder list and folder cards (`_expNoPeriodSpent`), the Expenses folder view and every report, print and CSV count it once, as "No billing period". Deleting a project (with its Additional Works jobs), a period, or — in Project Control — an Additional Works job asks `pur_live_purchases()` first and removes nothing if one is live. Tests: `tests/purchase-server.test.js`, `tests/purchase-screens.test.js`, `npm run test:sql` |
| Overhead | `overhead-module.js` | Company + project overhead ([OVERHEAD_MODULE.md](OVERHEAD_MODULE.md)) |
| Add / Edit Expense look | `add-expense-ui.js` | The Add Expense and Edit Expense pop-ups' **Option C look** (15 Dec 2026): the form on the left, a live summary with Save on the right, tap buttons for Category, *Have you paid for it?*, *How did you pay?* and *Whose money*. **Only a look:** every input/select in `#addExpenseModal` and `#editExpenseModal` keeps its id and value and stays what `handleAddExpense` / `handleEditExpense` read; this file draws buttons from those selects, writes the choice back into them (firing `change`) and draws the summary. It never saves, and a *How did you pay?* button writes `expPaymentMethod` only. `expenses-module.js` calls `AddExpenseUI.refresh()` from `refreshCategoryDropdown`, `expTogglePaidNow`, `editExpTogglePaidNow` and `openExpModal`, and `AddExpenseUI.opened('editExpenseModal')` from `openEditExpenseModal`; a form reset is caught by its `reset` event. Both pop-ups share the `.exp-modal.aec` styles in `admin.html`. Spec `docs/superpowers/specs/2026-12-15-add-expense-redesign-design.md`; tests `tests/add-expense-ui.test.js` |
| Add / Edit Payroll look | `add-payroll-ui.js` | The Add Payroll and Edit Payroll pop-ups' look (24 Dec 2026): plain questions on the left, a live **pay slip**, a checklist and Save on the right. **Only a look**, like Add Expense: every input/select in `#addPayrollModal` and `#editPayrollModal` keeps its id and stays what `handleAddPayroll` / `handleEditPayroll` read. It lists only the named worker's jobs (same name, or the same linked account; the rest behind *Show other workers' jobs*) by drawing rows over the hidden contract picker and writing each tick back. It never saves; the split, what a job still owes and Labor-or-Overhead come from `expenses-module.js` (`lcAllocateAcrossContracts`, `lcStats`, `lcPaid`, `lcIsOverheadPay`). `expenses-module.js` calls `AddPayrollUI.refresh()` when the picker or petty cash choices change, `.opened(modalId)` on opening, and `.ready(modalId)` first in both saves (says what is missing). **Staff** see no bar, balance or over-amount note. Loaded after `expenses-module.js` and `add-expense-ui.js` (uses its `peso` / `dateLabel`). Tests: `tests/add-payroll-ui.test.js`. Spec: `docs/superpowers/specs/2026-12-24-add-payroll-redesign-design.md` |
| Top bar | `admin.js` (PORTAL CHROME), `css/top-bar.css` | The office portal's sections, their pages, year, bell and account button (layout A, 28 Dec 2026). **`css/top-bar.css` holds every rule of the bar and is linked last**; don't add `.portal-*` rules elsewhere. `_fitTabs()` measures the row and folds what does not fit into **More** (`_fitPlan`: in order, the open section always stays), adding the folded red counts up on More; it runs on every change of width or count. At 760px and under the row is replaced by one section button (`#portalSectionPicker`). More, that list and Setup ▾ share one menu (`_navMenuOpen`). A new section needs an `icon` in `PRIMARY_NAV`. The account menu holds `#userEmail` and `#logoutBtnTop`. Tests: `tests/top-bar.test.js`. Spec: `docs/superpowers/specs/2026-12-28-top-bar-redesign-design.md` |
| Year switch | `year-view.js` | One year picked for the office screens (button beside the bell). Decides which rows a screen **draws**: a record shows in every year it was active. Never shorten a loaded list with it, never read it in a money function (`tests/money-math.test.js`, `tests/year-view.test.js`). Release 1 covers projects, reports, money lists and starting dates; Requests, Work Plan, Appointments and Construction wait for Release 2. Spec: `docs/superpowers/specs/2026-12-28-year-switch-design.md` |
| New / Edit Labor Contract look | `labor-contract-ui.js` | The three contract pop-ups (26 Dec 2026), each by its id prefix: `lc` = Project Control (Edit and Out Source too), `pmLc` / `pmOc` = Project Management's worker and Out Source forms, saved by `pmLcSave` / `pmOcSave` in `pm-admin.js`. Plain questions on the left, the live **agreement**, a checklist and Save on the right, in Add Payroll's `.apx` styles plus `.lcx`. **Only a look**: every input in `#laborContractModal` keeps its id and stays what `handleSaveLaborContract` and `LinkedLabor.formOpened` read. It never saves and never picks a WorkMate account. `expenses-module.js` calls `LaborContractUI.opened(contract or null)`, `.refresh()` when the PDF or account list changes, `.ready()` first in the save (says what is missing) and `.askReason()` when the server wants a reason; `pm-admin.js` calls the same on `LaborContractUI.pmLc` / `.pmOc`. The words that change with one job / many jobs / paid per day are `words()`, one copy for all three; `lcApplyCategoryMode` writes Project Control's Out Source words. A new contract needs its job; a blank short name on a new many-jobs contract becomes the job names. Project Management's forms have no box for their work, no WorkMate account and no reason, and an Out Source many-jobs contract there is only made by merging. Tests: `tests/labor-contract-ui.test.js`. Spec: `docs/superpowers/specs/2026-12-26-labor-contract-form-redesign-design.md` |
| Labor screen (Project Control) | `LaborDrill` in `portal-app.compiled.js`, `.lbr-*` in `css/expenses-mvp.css` | One list of workers in plain words (24 Dec 2026): **Still to pay** (what is left on each priced job; an overpaid job is its own line, never subtracted), Paid so far, and four groups. Balances cover every date; the filters only choose which payments are listed. Staff get one A–Z list of what was paid, and never a price, balance, bar or group. Tests: `tests/labor-screen.test.js`, `tests/project-control-staff.test.js`. Spec: `docs/superpowers/specs/2026-12-24-labor-screen-redesign-design.md` |
| Billing Allocations | `billing-allocation.js` | The **shared planning engine** for `0073`, not a nav section. Pure functions (`pcValidateAllocationPolicy`, `pcAllocationAmounts`, `pcAllocationStatus`, `pcPeriodAllocationView`, `pcActualsForPeriod`, `pcProjectAllocationRollup`) loaded by `admin.html` **before** `expenses-module.js` and `portal-app.compiled.js`, and `require()`d directly by the tests. It holds no state, touches no database and knows nothing about roles — every caller (Project Control dashboard, the owner forms, the reports, print, CSV) must get its numbers from here so they cannot drift apart. **Planning only:** see §6. Owner-only at every call site; staff see no percentage and no peso |
| Project Finance | `project-finance.js` (globals, `pf*` / `PF_LABELS`) | The shared **labelling layer** for profit and allocation figures (Financial MVP Phase 1, 2026-11-14). Pure, integer centavos, Asia/Manila dates, no database, no roles; loaded right after `billing-allocation.js` and `require()`d by the tests. Turns the totals `_projSpent` / `_projMargin` / `_folderCompletion` already produce into named figures — BOQ-based profit estimate and its basis, Profit not confirmed, Recognized Project Profit (Unavailable), Contract value minus costs, operating vs total allocation remaining, fund balances by period id, duplicate billing numbers — so the hero, cost card, billing periods, print, Budget Overview, Reports and AI payloads cannot drift. Owns no arithmetic of Spent / Earned. Tests: `tests/project-finance.test.js`, `tests/sample-regression.test.js` |
| Reimbursement | `reimbursement-module.js` | Client Reimbursement Tracker (`0041`) — expenses the **owner/admin advanced** and whether the **client** paid them back. **Deliberately isolated:** no invoice, payment, expense, payroll or journal side effects, and no money math reads it. Prints are read-only: one record (invoice / receipt) or **Print All** — every record the filters show, grouped by project with subtotals, totals from the same `_rbTotals()` as the KPI cards, then each record's receipt photo on pages of its own (signed first; the summary page still fits one sheet). Owner-only (staff blocked in nav, switchView and RLS) |
| Project Management | `pm-admin.js` | Construction projects, weekly bills, procurement, milestones, revolving fund |
| PM Billing Documents | `pm-billing-docs.js` (`window.PMBillingDocs`) | Money → Payment's **Billing Request** (a percentage of the Project Budget, every payment received, Total Received; a printout) and saved **Acknowledgement Receipts** for paid PM payments (`0116`). **Outside the money model.** Owner-only. The **only** caller of the `pmar_*` functions; reuses `billing-receipts.js`'s receipt page, dialogs and percentage window, and shares 0114's AR number series |
| Project Closeout | `termination-requests.js` | Ends a construction project — **`completed`** (work finished) or **`terminated`** (stopped early). Same final bill either way (cost-plus: actual costs + fee; `budget` is an estimate, not a price); only the status, badge and client wording differ. Writes `termination_requests`, sets the project status, auto-issues the final invoice via `invGenerateFromCloseout`, notifies the client. **Admin-initiated only** since `0042` — the client's Termination Zone and its RLS insert policy are gone. Owner-only (staff blocked in the UI) |
| Warranty Fund | `warranty-fund.js` | Warranty Retention register + fund (`0043`) — an **internal company reserve**. On completion the company sets aside 5% of the project's remaining cash (`paid − directCost`) to fund warranty work, company expenses and project management; the figure is **frozen at closeout**, accumulates across projects, and draws are recorded against the pool. **Client billing is deliberately not involved** — the company reserves part of its own margin. Tracked, not banked: the pesos stay with normal company funds. Negative net cash contributes zero. **Deliberately isolated** like Reimbursement: no invoice, payment, expense, payroll or journal side effects, no money math reads it, and **a draw charges no project's Spent**. Owner-only (staff blocked in nav, switchView and RLS) |
| Quotations | quotation-module.js, quotation-print.js | Outgoing client quotations (0045) — itemized estimate, revisions, win/loss pipeline, print/PDF. **Deliberately isolated** like Reimbursement and Warranty Fund: no invoice, payment, expense, payroll or journal side effects, and no money math reads it. Marking a quote Won changes a status string and nothing else. Owner-only; staff never see it.<br>**The one sanctioned crossing is a FILE, not a query:** PM's Accomplishment Report builder can import a quotation **PDF the admin picks off disk** (`window.dacsParseQuotationPdf`, `js/print-utils.js`). Picking the file *is* the manual admin action the contract requires, and no code outside these two modules touches the tables. Never "improve" it into a quotation picker that queries `quotations` |
| PM Profit Sharing | `pm-sharing.js` (`window.PMShare`), `pm-sharing-dashboard.js` (`window.PMShareDash`) | Internal owner/partner allocation per PM project (`0098`) - **not a payout, and outside the money model**. `pm-sharing.js` is the **only** place the split is calculated (Overview, Reports, project form and dashboard all call it); warranty reserve data reaches it only through `WF.reserveFor` (`warranty-fund.js` -> `wf_reserves_for`). `pm-sharing-dashboard.js` is the PM -> Profit Sharing view (`pmSharing`, completed projects). Owner-role only; staff never see it. Changes go through `pm_set_sharing` (main owner only) |
| PM Sharing Groups | `pm-sharing-groups.js` (`window.PMShareGroups`) | The **Groups** tab of Profit Sharing (`0151`): tick several projects, completed or not (one not completed counts with its figures so far and is marked; the All projects tab stays completed only), see one combined total, save the set with a name, print it. A group is a name and project ids, **never an amount**. It adds nothing up: the dashboard's `sheetModel({name, rows})` gives the group its figures, its print, PDF and CSV, from the page's own rows. Search, partner and year change the list, never the ticks or the total. **Outside the money model.** The only caller of the `pm_sg_*` functions; main owner saves and removes, other owner accounts tick, open and print, staff nothing. Tests: `tests/pm-sharing-groups.test.js` |
| Company branches | `company-branch.js` (`window.CompanyBranch`) | The one answer to "is this job our own branch?" (`0152`: MCU, Crossroad). A switch on the project form; from then on the job shows **costs only**: `pm-admin.js` (list, header, Overview, Daily Expenses, Reports), `termination-requests.js` (closes with no final bill), `warranty-fund.js`, `pm-sharing-dashboard.js`, `labor-invoice-module.js`, `user-navigator.js` and `client-management-app.js` (partner sees it tagged, the client portal does not list it) ask it. Loaded before all of them in `admin.html` and both portals. The nightly alert reads the column itself (`cloudflare-worker-notify/worker.js`) |
| Billing receipts | `billing-receipts.js` (`window.BillingReceipts`) | Acknowledgement Receipts and the Overall Billing Acknowledgement (`0114`), opened from Project Control → Billing Periods. Owner-only, outside the money model; the only caller of `bar_*` |
| Linked Labor | `linked-labor.js` (`window.LinkedLabor`) | WorkMate Linked Labor (`0113`), office side, inside Project Control → Labor and the New / Edit Labor Contract form: the main owner's WorkMate account picker and link dialog (main owner only), the reason box once a contract is signed or paid, End / Reopen, and each contract's History (owner accounts). Identity for worker cards, statements, the agreement print and merges: a linked account first, then the typed name. **No money moves**; the only caller of the `lc_*` functions. Tests: `tests/money-math.test.js` §N and §Z; `npm run test:sql` (`ll_linked_labor`, `ll_concurrency`). |
| Daily Reports | `daily-reports-admin.js` (`initDailyReports` + `window.DailyReportsAdmin`; view `dailyReports`, nav id `sitereports`) | Site Daily Reports, office side (`0130`): each site's report for the day, the needs board (I'll handle it / Done / Can't), replies, print of the day, and a Supervisors tab (main owner only: assign / remove sites, due time). The header's "Alert this device" (`phone-alerts.js`, `0148`) tells the office about new needs; a tapped alert opens Needs through `DailyReportsAdmin.openNeeds`. Owner and staff (not OJT). **Outside the money model.** Shares `site-report-core.js` (pure words, Manila day and status helpers) and `site-report-data.js`, the **only** caller of the `sr_*` functions and the `siteReports/` storage folder. **Emailed record (`0131`):** every send and edit is emailed as a formal PDF to the company inbox by the Edge Function `sr-report-email` (`supabase/functions/sr-report-email/`: `index.ts`, pure `doc.mjs`, `letterhead.mjs`), woken every 5 minutes by the `dacs-notify` worker; its queue is `sr_report_emails` and only it calls the `sr_email_*` functions. **Since `0132`** Gmail sends it (dacsapplication@gmail.com, nodemailer over smtp.gmail.com:465, every chosen address in Bcc) to the addresses the main owner sets on the Supervisors tab's "Email copy of every report" card (`sr_set_email_to` / `sr_get_email_setup`, up to 5; never saved = dacsapplication@gmail.com; empty = paused) |
| Site Report | `site-report-phone.js` (view `siteReport`, nav id `mysite`) | The supervisor's own page (`0130`): Home cards, one report per site per day (photos, "No work today"), raise / cancel a need, history. Problems today: None / No materials / Waiting for permit / Other; the two middle ones open a required box (`0131`). **Supervisor accounts only** (role `supervisor`; created by the main owner through `admin-create-user`); it is the only nav section a supervisor sees. Uses `site-report-core.js` and `site-report-data.js`. No peso is read or shown |
| PM Sharing Personal Items | `pm-sharing-items.js` (`window.PMShareItems`) | PM sharing personal items panel and form (`0110`), shown on the Profit Sharing project page - an item bought for one person comes off only that person's share, after the split. **Outside the money model.** The only caller of the `pm_si_*` functions. |
| Worker Cash Advances | `cash-advance.js` (`window.CashAdvance`), `cash-advance-admin.js` + `cash-advance-forms.js` (`window.CashAdvanceAdmin`) | Money advanced to workers on a PM project and the repayments the owner records by hand (`0100`) - **a tracking ledger outside the money model**: no payroll, expense, invoice or accounting side effects, and no money math reads it. `cash-advance.js` is the only calculation (balance, status, suggestion) and the only caller of the `pm_ca_*` functions. The screen reads each project's Labor lines itself from `constructionProjects/{id}/weeklyBills` (never pm-admin.js state), so it works when opened directly; it borrows only pm-admin.js's `_pmNamesSimilar` / `_pmLaborNameGroups`. PM -> Cash Advances (`pmCashAdvances`). Owner-role only; staff never see it |
| Accomplishment / BOQ | `boq-module.js` | BOQ + accomplishment reports (`percentCompletion` per line item) |
| Invoices | `invoice-module.js`, `labor-invoice-module.js` | The Invoice Receipt screen was removed on 25 Dec 2026 (owner); saved `invoices` rows stay and clients still see theirs. `invoice-module.js` keeps the payroll receipt, worker statement and payroll invoice prints, the **Business settings** window (`invOpenSettings`; Project Control → Labor → Print and settings) and the closeout invoice (`invGenerateFromCloseout`). The settings window saves every box, so it reads the saved details first and does not open if it cannot. Tests: `tests/billing-screens-removed.test.js`. |
| Payment QR codes | `payment-qr.js` | The GCash and bank QR codes clients see when paying (`settings/paymentQR`); opened from Project Management → Projects. The Payment Requests screen it came from was removed on 25 Dec 2026 (owner), so a **cost-plus** client payment (`client-payment.js`) or SOA request has no office screen; construction payments are in Project Management → Money. |
| Construction (procurement) | `construction-module.js` | Batches, requests, inventory |
| Clients | `client-accounts.js`, `user-navigator.js` | |
| Receipt Storage | `receipt-storage.js` | Uploads new expense/payroll receipt photos to the private `uploads` bucket (`0089`) and signs stored-file links for viewing/printing; not a nav section |
| Expense Inbox | `expense-inbox.js` | Shared receipt photos awaiting encoding — serves **both** project systems (`system: 'pc'` / `'pm'`). No amounts stored |
| System Errors | `error-log.js` | **Owner-only** reader for `client_errors`. The reporter is `supabase-config.js` §13 |
| AI | `ai-summary.js`, `ai-assistant.js` | Folder briefings, health check. Every request carries the user's session and passes the `ai_authorize` gate (`0095`): owner/staff only, with per-feature size and rate limits |
| Office frame (v5) | `split-view.js`, `css/split-view.css` | The shared frame of the office redesign (spec `docs/superpowers/specs/2026-11-14-office-split-view-redesign-design.md` rev 2, design `docs/design/office-v5/`): header, "How …", pill tabs with counts, toolbar, **groups of cards**; one item at a time in a **centred pop-up** (`#svPop` on `<body>`, `SplitView.closePop()`; full screen on phones) with a **"What to do now"** box (`SplitView.nextStep`) whose one button is the screen's own action, Next, forms in the pop-up (`SplitView.form`, `RA.modal`'s contract, Escape goes back to the item) and a toast after a save. Also `NavCounts`: the red "needs you" counts — each counted `PRIMARY_NAV` module link, and each top tab = the sum of the link counts that account sees (D5; a loader returns null when the account cannot act). Drawing only — every screen keeps its own data, RPCs and role checks; the frame never draws an amount. Phase 1 (14 Nov 2026, split view) redone on v5 16 Nov 2026: Requests → Queue + one request; Requests' setup screens sit under one **Setup ▾** menu (`group: 'setup'` in `PRIMARY_NAV`, drawn by `syncPortalChrome`, which also closes an open pop-up). **Every other office screen moved on 16 Nov 2026** (plan `docs/superpowers/plans/2026-11-16-office-v5-remaining-screens.md`): Attendance (Today, Workers, Projects, Reports, Rewards, App updates; one worker's day in the pop-up), Work Plan (Board, one task, Meetings, one meeting, New meeting), Purchasing (Shopping list with tick boxes → Record purchase, Purchases, one purchase), Stock, Tools and Setup (Weekly batches, Catalogue, Projects, Teams, Item history). A screen with its own deeper layout (Purchasing's owner tabs, Stock → Waiting, Teams, Item history) sits in the frame's **custom** body: v5 header, tabs and pop-up, its own content inside. **Attendance and App updates are full v5 cards** (D7, plan `docs/superpowers/plans/2026-11-16-office-v5-attendance-cards.md`): each screen calls `SplitView.render` itself, every Attendance form opens on one `<body>` host (`attBodyHost()`), and Today on site's red count leaves out "Absent?" (D8, `attNeedsCount`) while the crew records attendance in Messenger. The old item routes (`reqPurchase`, `wpTask`, `wpMeeting`, `attWorker` when the frame is up) now open the item's pop-up on its list. `SplitView.page(panel, …)` is the item page shell (kicker, title, pills, step box); `custom: true` + `onCustom(el)` the body for a screen that draws itself. Counts: Today on site, Queue, Board, Meetings, Purchasing (owner approvals), Stock (main owner's Waiting), Tools, Item history (photos to review). Keep-everything fence: `tests/office-v5-keep.test.js` (every visible string from before the move, or a named reason it went) |
| Attendance | `attendance-admin.js` | Construction worker Time In / Time Out (`0050`). **The worker client is a separate native Android app** (Kotlin + Compose, repo `Documents/Dacs Attendance`), **not** the Bubblewrap TWA in `android/` — that one wraps the *client portal* and is untouched. This module is the admin half only. Today's attendance (a LEFT JOIN against active workers, so a worker with no row shows as `No record` rather than vanishing), worker detail with both photos, **worker management** (`attWorkers` — the roster including **deactivated** workers, which Today deliberately hides; deactivating blocks sign-in via `attendance-signin` and is the only route back, so that screen must never filter them out. Shows `email`, which Today does not select, because two workers can share a display name and the email is the only thing that tells them apart), **creating a worker** (the `attOpenNewWorker` modal on that same screen — mints the auth account through the shared `adminCreateUser` helper and the `admin-create-user` Edge Function, never from the browser; `kind` is always `admin` and the role list is **worker / teamLeader only**, because staff, engineer and owner accounts belong to Users → Navigator and a second, less-guarded route to a privileged account is exactly what this must not become. `worker_no` is left out of the payload on purpose — `profiles_worker_no_trg` (0050) assigns it from `worker_no_seq`; `position` is written by a follow-up update because the Edge Function builds its profile row from a fixed whitelist. Terms are **not** pre-signed here: the worker accepts them in the Android app), the projects picker list (**deactivate, never delete** — records reference the project id), and reports with CSV export. The report roll-up and CSV escaping are pure functions guarded by `tests/attendance.test.js`, which extracts them from the live source. **Hours here are never a pay figure** and no rate column exists — do not add one. **Deliberately isolated** like Reimbursement, Warranty Fund and Quotations: no invoice, payment, expense, payroll or journal side effects, and no money math reads it. Attendance hours are **not** the basis of pay — labour is pakyaw, capped by `labor_contracts.agreed_amount`. **One peso column exists** since 0066 — `attendance_weekly_rewards.amount`, a reported figure that creates no accounting entry and must never be made to; this line previously said there was none, and that the staff amount-hiding rule therefore did not apply. Whether staff should see that amount is undecided; it is currently visible to them, and the payroll CSV they work from depends on it. Workers write only through the `attendance_time_in` / `attendance_time_out` RPCs; they hold no insert or update policy. **Closing a forgotten Time Out** (`0061`) is the one admin write: `attendance_abandon()` sets status `abandoned` plus a `abandoned_by`/`abandoned_at`/`abandoned_note` trail, and **invents no hours** — `timeout_at` and `total_minutes` stay null, so the day still reports `—`. It goes through an RPC even though owner/staff already hold an update policy, because `abandoned_at` must be the server's `now()` and `abandoned_by` must be `auth.uid()`; a browser-supplied trail is one the caller chose. Guarded against closing a `complete` record, closing twice, and closing **today's** date (that worker is probably on site, and `attendance_time_out` only closes rows on `working`). Surfaced in A2 and in A6's **open-records panel** — the only place a record stuck since August becomes visible, because A1 shows one day at a time Workers also has the main owner's **Team Leader** switch and **Set temporary password** (`0111`, Edge Function `admin-set-worker-password`). **Office v5 (16 Nov 2026):** every screen is cards with a pop-up — Today on site (By site / Full list, tabs Needs you · Everyone · On site · Absent? · Finished; a worker's day opens in the pop-up with What to do now → Close this day), Workers (each worker's buttons in the pop-up), Sites & schedule (Schedule / Location… / Closed dates… / Hide per site; the Table view is gone), Hours report (the open-records panel is the **Waiting for a time out** tab; Excel exports under More), Weekly bonus (five day dots per worker; Mark as handed over; staff still see no peso — `hideMoney`) and App updates (publish in a kept pop-up page). Pure helpers `attNeedsCount`, `attTodayTab`, `attBadgeChips`, `attBonusDots` sit in the tested engine region. |
| **Weekly reports** | `weekly-report-admin.js` (+ `weekly-report-data.js`, `weekly-report-print.js`, `css/weekly-report.css`) | **Attendance → Weekly reports** (`attWeekly`, `0120`): one Monday–Sunday week, Asia/Manila, per employee (Everyone / Needs review) or per project (by day), plus **General duties**. Reads `att_week_report` (0120); duties through `att_duty_list` / `att_duty_save` (the only write); roster history (`att_report_eligibility`) is written only by the `profiles` trigger. Hours are saved `total_minutes` only; work entries group by the Time Out project's system + id. Photos are storage paths **signed on open** (pop-up or print, `attendance` bucket, at most four at a time); the overview signs none. **No money.** Owner and active staff with Attendance access; workers never. Its own init line in `switchView` (not `ATT_VIEWS`); detail opens in the pop-up, so no `_FOCUS_SUBVIEWS` entry. **Part 1 = live only** (no finalization, archive or CSV). Tests: `tests/weekly-report.test.js` (engine + wiring and fences), `tests/weekly-report-print.test.js`; `npm run test:sql` (`weekly_reports`) |
| Morning progress report | `morning-report-admin.js` (`window.MorningReport`) + `supabase/functions/progress-report-email/` (`index.ts`, `step.mjs`, pure `doc.mjs`) | The owner's morning email (`0149`): Monday to Saturday from 7:00 AM Manila, yesterday's Time Outs as **one PDF per site** (photos and notes under Carpentry, Electrical, Ceiling…), with who worked, who forgot to Time Out and the saved BOQ % in the message. **The card** sits on Attendance → Weekly reports, main owner only (on / off, up to 5 addresses, what happened last); it is the only caller of `mp_setup` / `mp_save`, and `weekly-report-admin.js` only gives it a place (`MorningReport.mount`). **The sender:** the `dacs-notify` worker's `mpRun` calls the function up to 6 times every 5 minutes, and each call does **one step** (open the day's run and save its data, draw one site's PDF, send one email part, or remove old files), so no call runs long. Too big for one Gmail message = part 1 and part 2; a part that failed is tried again, a part that went out is not. Same Gmail secrets as `sr-report-email`; PDFs wait in the private bucket `mp-reports` and are removed after 14 days. **Outside the money model**; the only caller of the other `mp_*` functions. Tests: `tests/progress-report-email.test.js`, `tests/morning-report-admin.test.js`; `npm run test:sql` (`morning_report`, `mp_concurrency`, `progress_report_pdf`). Spec [2026-12-24](superpowers/specs/2026-12-24-morning-progress-report-design.md) |
| OJT and the Office | `attendance-admin.js` (Sites & schedule "Offices" group, `attRecordPlaceId`, `attCanClose`, `attOjtIds`), `weekly-report-*.js`, `user-navigator.js` (the OJT switch), `admin.js` (`currentIsOjt`, `_ojtStaff`) | OJT interns (`0129`): the **main owner** switches OJT on per person (`ojt_set`; never `allowed_modules`); an OJT account clocks in **only at an Office** (`att_offices`, place `'office'`, a third id space beside `'pc'` / `'pm'`) inside a **strict fence**, and nobody else does. An Office is a name and a fence (no schedule, closures or hide). OJT staff are **view-only**: their nav leaves out Sites & schedule, Weekly bonus and App updates, Close this day and duty editing are not offered, and the server refuses their writes (`OJT_VIEW_ONLY`). Interns are left out of the Weekly bonus (`ojt_company_list()`). Weekly reports list the Office as its own project (`office:<id>`, labelled Office). Outside the money model. Spec `docs/superpowers/specs/2026-12-03-ojt-office-attendance-design.md`; schema in `DATABASE_SCHEMA.md` |
| Requests | `requests-admin-core.js`, `requests-admin-queue.js`, `requests-admin-detail.js`, `requests-admin-new.js`, `requests-admin-setup.js`, `requests-admin-history.js`, `requests-admin-gallery.js` | The office half of **DAC'S WorkMate Requests** (`0085` tables, `0086` office RPCs). Workers and team leaders request materials and tools in the phone app — or, since `0136`, the office types in a request a worker sent another way (Messenger): Queue → **New request** (`requests-admin-new.js`, `pr_office_submit_request` only, saved in the **worker's** name with `entered_by` = the office account, marked **Entered by office**; the phone's `pr_submit_request` is untouched; tests `tests/office-entry.test.js` and the OE section of `supabase/tests/wr_readiness.pglite.mjs`); owner and staff process them here: the **queue** (urgent first, then by weekly batch — Saturday 12:00 noon Manila cutoff), one request's **detail** (mark portions arranged, move an unarranged portion to another batch, resolve a worker's reduction of arranged quantity as *order reduced* or *kept as surplus*, change or cancel an item with a reason, resolve an offline-edit conflict, match an unlisted item to the catalogue, private photos via signed URLs, full history), **weekly batches** (only purchasing/delivery dates change), **teams** (a leader needs the Team Leader role *and* the assignment), the **catalogue** (deactivate, never delete; since `0092` an item used in any request keeps its **kind and unit** — the form locks both and the server refuses `ITEM_IN_USE`) and **projects** (*Allow requests*). Since `0090` (Stage 1b, Find Previous Item): catalogue **aliases** and **brand** (search aids, not identity), a per-project **Item history** switch (separate from *Allow requests*, survives completion), and the **Item history** view — search items with their dated history, add or retire a **historical reference** (creates no expense, stock or purchase), and manage reviewed **product photos** in the private `item-gallery` bucket (`<company>/<item>/<uuid>.jpg`, re-encoded in the browser, three-tick checklist, cover, retire — never deleted); **Photos to review** publishes a COPY of a worker's private request photo or keeps it private. A request line shows the Request Again source (`ref_label`). **Every write is an RPC** — the browser holds no write policy. **No money anywhere**: quantities only, so staff see all of it. A project or Additional Works job with requests **cannot be deleted** (`deleteFolder` / `deleteChild` ask `pr_folder_request_count` first) — complete it instead. Pure helpers are guarded by `tests/requests-admin.test.js`; the migration by `tests/workmate-requests-office.test.js`. Workers and team leaders can no longer sign in to this portal (`ADMIN_ROLES`) |
| Purchasing | `purchasing-admin-core.js`, `purchasing-admin-list.js`, `purchasing-admin-record.js`, `purchasing-admin-purchases.js`, `css/purchasing-admin.css` | WorkMate Stage 2A-2 (`0097`): **Requests → Purchasing**, for accounts the server lets buy (owner, admin accounts allowed Expenses, staff with the **Buyer** switch — set by the owner in Users → Navigator). An account focused on Expenses but not Requests still gets a Requests tab holding Purchasing alone (`_purchasingOnly` in `admin.js`). The **shopping list** (Needed · Bought · Still to buy per weekly-batch portion, who is buying each — "I'll buy this", assign, release, mark arranged), **Record purchase** (one receipt, many lines and projects, linked to their request portions — optionally picked per weekly portion, and then only those are covered — extras with a reason, substitutes with a reason and an office check, Unplanned lines, delivery fees / discounts, receipt photos in the buyer-only `purchases/` folder, kept in the form state so a redraw keeps them and a replacement is uploaded), **Purchases** (one purchase: covers, unit / substitute check, correct, void, history; receipts open through an authenticated download, never a signed link) and **Owner approvals** (staff changes only the owner may make, shown field by field — as asked vs asked for — and not approvable once the purchase changed). Shows prices — the one Requests screen that does. Every write is a `pur_*` RPC through the same recording operation as Expenses / Project Control (0096). Project Control's edit and void send owner-only staff changes for approval, and read the purchase behind a row through `pur_entry_row` (`expenses-module.js`) — purchase tables are buyers-only. Pure helpers: `tests/purchasing-admin.test.js`; migration: `tests/purchasing-server.test.js` + `npm run test:sql` |
| Stock | `stock-admin.js`, `stock-cost-admin.js`, `css/purchasing-admin.css` (`stk-*`) | WorkMate Stage 2B-a (`0104`): **Requests → Stock**, quantities only, for owner and office staff allowed Expenses (Buyer staff included). Hidden until the main owner switches stock on (`stk_status`; the main owner sees the switch). An account focused on other sections (`allowed_modules` without Requests) that the server lets record stock still gets a Requests tab holding Stock (`_stockOnly` in `admin.js`, menu and view guard — beside Purchasing for a buyer). Tabs: **Stock** (items by place; one item's lots, each delivery with the day it was received — the issuing order, oldest received first — and history), **Receiving** (warehouse purchases awaiting delivery or a catalogue match), **Waiting for owner** (counts and opening stock the main owner confirms), **History** (reverse / withdraw). Forms: Issue / move, Record leftovers, Count, Opening stock, Match, Received, Not delivered — each sends one operation id. The shopping list shows "In warehouse" and, once stock is on, "Issue from stock" (`StockAdmin.openIssue`). Once stock is on, the old "Add to inventory" tick (Add Expense) and the old Inventory screen are hidden — the server refuses both. Pure helpers: `tests/stock-admin.test.js`; migration: `npm run test:sql` (`2b_stock`, `2b_concurrency`). **Cost moves (2C, `0105`)**: each record lists its cost moves as states ("Cost assignment pending", "Cost transferred"…); `stock-cost-admin.js` holds every peso — the main owner's Approve / Reject / Reverse cost and a recorder's Ask again, the cards in Purchasing → **Owner approvals** (and Stock → Waiting for owner), and Purchasing → **Company stock** (owner accounts). Approved cost moves are ordinary expense rows (`stkCostMoveId`): Project Control and Expenses tag them "Stock cost move", never edit or delete them, and hide their amount from staff (`_hideStockCost`). Tests: `tests/stock-cost-admin.test.js`; `npm run test:sql` (`2c_cost`, `2c_concurrency`) |
| Tools | `tools-admin.js`, `css/purchasing-admin.css` (`tl-*`, reusing `stk-*`) | WorkMate Stage 3a (`0107`): **Requests → Tools**, no money at all, for owner and office staff allowed Expenses. Hidden until the main owner switches tools on (`tl_status`; the main owner sees the switch, and "Switch tools off…" for a failed pilot); an account focused elsewhere that the server lets record gets Tools in its Requests tab (`_toolsOnly` in `admin.js`). Tabs: **Tools** (every tool by number; one tool's history and its actions by state), **Out** (issued, longest first, days held), **To register** (purchase lines of tools), **Waiting for owner** (Lost / Retire — the main owner confirms or rejects). Forms: Register (at the warehouse, or with a named person on a project — required), Issue (optionally filling a tool request line), Hand over, Return with condition, Repaired, Ask to retire, Report lost, Found, Reverse / Withdraw — each sends one operation id; photos go to `uploads/tools/<company>/`. Also: **Mark as Complete** (`markFolderComplete` in `expenses-module.js`) names the tools still out (`tl_project_out`, never blocks), and the shopping list shows tools issued per line (`tl_line_tools`). Tests: `tests/tools-admin.test.js`; `npm run test:sql` (`3a_tools`, `3a_concurrency`, and the 2A–2C suites `--with-0107`) Stage 3b-a (`0111`): a **Problems** tab for what the person holding a tool reported from the phone. |
| Reconciliation | `reconciliation-admin.js` | WorkMate Stage 4 (`0109`): **Requests → Purchasing → Reconciliation**, owner accounts allowed Expenses (the cash figures for the main owner only). It reads and points — no money moves: **Waiting** (counts with links to where each is decided), **Where every purchase peso is** (own project, other projects, company stock, company stock loss; the difference must be ₱0; print and CSV), **Waiting for a billing period** ("Cover is right" with a reason, and its withdrawal), **Money still out** (owed by supplier, credits; Overpaid and buyers' cash for the main owner), **Bills to check** (each approval or reversal of a stock cost move, with the months it changed; "Bill checked"). Project Control's Add Expense gains "Paid now?" and a supplier for owner accounts and Buyer staff (`expenses-module.js`, default Not paid yet), and Reports notes a month changed by a cost move approved after it ended |
| Petty cash Daily report (on screen) | `purchasing-admin-cash.js` (`reportGrouped`), `purchasing-admin-core.js` (`reportGroups`), `css/purchasing-admin.css` (`pur-dr-*`) | **Requests → Purchasing → Cash → Daily report** (main owner, design B, 9 Dec 2026): opens **By kind** — Money in, Paid to suppliers, Paid labor, Paid overhead, Returned to the owner, Voids, each with its total — beside a rail with cash held at the end of the last day, the Unreconciled shortfall, a balance walk (first opening → last closing; a walk that misses the server's closing says so) and where the money went. **Day by day** is the old ledger table, which Print, CSV and the PDF keep. Same entries and pesos as `reportRows`; read only, outside Spent and Profit. |
| Petty cash PDF | `petty-cash-pdf.js` | **Requests → Purchasing → Cash → Daily report → Download PDF** (main owner, 9 Dec 2026): the Daily report in the petty cash report's design — summary page (received, paid out, left, "How much petty cash is left" with bar and ring, spent per day, by project) then a page per day with a card per project. Since 17 Dec 2026 an entry voided within the chosen days is left out with its void (`pcpLive`, the summary card's rule), and "How much petty cash is left" holds the summary card's lines from `PA.reportGroups` (Opening, each kind, Petty cash left; bar and ring by kind). Reads only: it is handed the Daily report's `pur_cash_report` answer and calls `pur_purchase` for each purchase's lines; up to 7 days; rendered in a hidden iframe and saved with html2pdf.js. Spec `docs/superpowers/specs/2026-12-09-petty-cash-pdf-design.md` |
| Work Readiness (Scopes) | `work-readiness.js` (`window.WR`, `wr_*` calls), `work-readiness-page.js` (`WR.page`: the Scopes page's pure HTML parts), `work-readiness-screen.js` (**Requests → Scopes**, view `reqScopes`), `work-readiness-setup.js` (Setup → Projects switch + 4-step setup), hooks in `requests-admin-detail.js`, `purchasing-admin-list.js` (Can buy now / On hold / All), `purchasing-admin-record.js` (early-buy reasons), `purchasing-admin-purchases.js` (Bought early), CSS in `css/requests-admin.css` / `css/purchasing-admin.css` | Work Readiness (`0124`, fixes `0125`): per project, which BOQ scopes have started, so unstarted scopes' items sit On hold on the Shopping list. **Suggests only, moves no money; the server never refuses a purchase over it.** BOQ read-only. Off by default. **Release 2 (`0126`, the WorkMate phone):** team leaders start or switch back their team's scopes from the phone (`wr_team_scopes` / `wr_team_set_scope`), workers see each open item's scope (`wr_my_line_states`, with `to_buy`) and pick one when several fit (`wr_pick_scopes`); the Scopes screen's **Recently started** button opens the phone starts (`wr_phone_starts`, the newest 100) with a per-account **Seen** (`wr_mark_seen`). **Since 1 Dec 2026 the Scopes page is the Work Readiness video's layout** (spec `docs/superpowers/specs/2026-12-01-scopes-page-video-layout-design.md`): a table per cost item with a **Can start now** switch per scope (on = start at once, off = asks first), a **Shopping list** tab for buyers (Record purchase opens over Scopes through `PurchasingAdmin.recordIn` and comes back), **Lines to tag** cards with one-click picks (`WR.tagLine`), every open project in the picker (an owner turns one on from Scopes; the setup steps are `WR.openSetupPage`, shared with Setup → Projects), and the Scopes nav count adds `wr_counts.phone_unseen`. Tests: `tests/work-readiness.test.js`, money-math §AA, `npm run test:sql` (`supabase/tests/wr_readiness.pglite.mjs`, `supabase/tests/wr_phone.pglite.mjs`) |
| Materials Quotation | `materials-quotation-core.js` (`window.MaterialsQuotationCore`: dates, CSV/Excel parsing, catalogue suggestions, the buy list, the printout, plain error sentences — Node-tested), `materials-quotation.js` (**Requests → Materials Quotation**, view `reqQuotation`; the only file that calls `mq_*`), `materials-quotation-pdf.js` (`window.MaterialsQuotationPdf`: draws one supplier's buy list as a PDF with jsPDF, from the core's `pdfModel` only), `css/materials-quotation.css` | `0127`: supplier price lists (typed / CSV / Excel), the 3 cheapest suppliers per requested item, a saved supplier pick per request line, and a printable buy list per supplier. `0139`: items the office picks by hand for a supplier's list (`mq_extras`), and **Download PDF**, that supplier's whole list with blank prices to fill in (spec `docs/superpowers/specs/2026-12-19-supplier-buy-list-pdf-design.md`). **Outside the money model** (estimates only; §AB of `money-math.test.js`); separate from client `quotations`. Office accounts — staff see the prices here only (owner decision 26 Nov 2026). Work Readiness is read through each line's `scope` (`wr_line_state` inside `mq_list`) and WR's own helpers; Scopes' **Compare prices** hands a scope over through `RequestsAdmin.state.mqScope`. Excel is read by SheetJS 0.20.3 in `js/vendor/xlsx.full.min.js` (licence beside it), loaded only when an Excel file is picked — never a page-wide script tag. Spec `docs/superpowers/specs/2026-11-26-materials-quotation-design.md` (words on screen: §13). |
| Work Plan | `workplan-admin-core.js`, `workplan-admin-form.js`, `workplan-admin-board.js`, `workplan-admin-task.js`, `workplan-admin-meetings.js` | The office half of **DAC'S WorkMate My Work** (`0093`, `0094`; plan `docs/superpowers/plans/2026-10-13-workmate-stage1c2-work-plan-office.md`). Owner and staff turn **meeting notes** into tasks — **AI drafts** through the `dacs-ai` worker (gated by `ai_authorize`, `0095`) or by hand — and review each in the **task form**: an AI name is filled in only on one exact match, otherwise the field reads *Needs your choice* and Save refuses. **Publish** sends tasks and shared notes to chosen people (default: everyone assigned in that meeting). The **Board** groups tasks under the office lists (check, blocked, not acknowledged 24 h, overdue, live, drafts/proposals, completed). One **task** shows who read which version, problems (cleared by the office with a note), photos (private `task-photos`), history, and approve / send back / reopen / cancel-decline. On a published task the **server raises the version** for any people, team or date change, and for wording unless marked a minor spelling correction (`0094`). Edits keep links and helpers the office did not remove, including links to tasks completed long ago. Unsaved meeting notes, shared notes and recipients survive redraws. **No money** — staff see all of it. Tests: `tests/workplan-admin.test.js`, `tests/workmate-office-server.test.js`, `tests/ai-worker.test.js`; live: `supabase/tests/1c2_acceptance.sql`, `1c2_ai_gate.sql` |

**Project Control is compiled React.** See the build trap in §8.

---

## 5. The project lifecycle, end to end

```
1. Folder created                 folders                 (contract amount = folders.totalBudget)
2. BOQ / cost estimate            boq_documents           (costItems tree, jsonb)
3. Billing periods opened         projects                (monthly fund allocations)
   └─ funded by client, or 'president' = cover expense
4. Costs recorded against a period
   ├─ payroll     (labor: direct | indirect | liability)
   ├─ expenses    (materials, with PO/DR/SI/Payment docs)
   └─ labor_contracts  (pakyaw caps; payroll draws down via contractId)
5. Project overhead                overhead_expenses      (folder-level; no billing period)
6. Work accomplished               boq_documents.costItems[].percentCompletion
                                   → % complete → EARNED revenue
7. Billed                          invoices / labor_invoices
8. Client pays                     payment_requests → verified
9. Additional works                child folders (parentFolderId) — extra scope after contract
```

**Additional Works** are child `folders` under a parent folder. They carry their own revenue,
costs and overhead, and roll up into the parent. They deliberately hide billing periods.

---

## 6. The money model

This is the part most likely to be "fixed" wrongly later. All of it lives in
`portal-app.compiled.js`; the rules are stated in full in [OVERHEAD_MODULE.md](OVERHEAD_MODULE.md).

```
Labor Cost   = direct + (liability − liabilityIndirect)
Overhead     = indirect + liabilityIndirect + overhead_expenses
Spent        = Labor + Material + Overhead
Earned                    = % complete × contract   ← BOQ percentage-of-completion
BOQ-based profit estimate = Earned − Spent          (labelled by js/project-finance.js)
Company profit estimate   = Σ recognised project estimate − company overhead (G&A)
Recognized Project Profit = Unavailable             (no accounting source)
```

Four invariants, each of which cost real debugging to establish:

1. **Every peso lands in exactly one bucket.** Indirect labor is Overhead, *not* Labor. Statutory
   burden follows the worker it was paid for (a coordinator's SSS is Overhead; a mason's is Labor).
2. **Overhead pay never draws down a pakyaw contract.** Enforced in three places — `lcPaid()`,
   both payroll save paths, and the form.
3. **Profit is measured on BOQ-earned revenue, and labelled as an estimate.** Contract-minus-cost-
   to-date reports a ~90% margin on a job that is 10% built. Earned − Spent is the **BOQ-based profit
   estimate**: it shows its BOQ %, **BOQ last saved** and Draft / For review / Stale (> 30 Manila days)
   / BOQ date unavailable, and leads only while the BOQ is approved and current — otherwise the
   headline reads **"Profit not confirmed"**. With no BOQ progress there is no estimate; contract −
   cost is **Contract value minus costs**, never profit. **Recognized Project Profit** is Unavailable
   (no accounting source). Cumulative figures read "All Time only" under a date filter. Sample
   Residence's ₱74,267 "Net Profit · Earned" (a Draft BOQ frozen at 70%) is the regression case in
   `tests/fixtures/` — spec `superpowers/specs/2026-11-14-financial-management-mvp-design.md`.
4. **Company overhead (G&A) is never charged to a job.** It is subtracted once, at company level.
   Projects with no accomplishment data recognise **zero profit** (but losses immediately).

**Cover Expenses** are a separate concept: costs charged to the company because a billing period
had no budget (`fundingType: 'president'`), with a ₱10,000 warning threshold (`COVER_LIMIT`).

**OCM allowance** (`folders.ocm_pct`, `0030`) is what the *contract priced* for overhead — OCM =
Overhead, Contingencies & Miscellaneous, typically 8–12% of the contract in a PH BOQ. It is a
**budget to compare against, not a cost**: the Overhead drill shows "priced ₱X · spent ₱Y (Z%
used)" and flags overruns. It never enters Spent, Earned or Profit. Null/0 = not configured.

**Billing allocations** (`0073`, `js/billing-allocation.js`, owner-only) are a fifth thing that
looks like money and is not. Each client-funded billing period carries a snapshot of three
percentages — default **70 Direct / 20 Indirect / 10 Target Margin Reserve** — applied to that
period's Fund Allocated to produce planned envelopes. They are a *budget to spend against*, like
OCM: never revenue, never a cost, never profit. `_projSpent`, `_projEarned`, `_projMargin` and
`_recognisedProfit` must stay free of every allocation symbol, and §R of `money-math.test.js`
asserts that by reading their source.

Two words that are deliberately not interchangeable:

- **Target Margin Reserve** — the 10% envelope. Planning only. Always labelled as such.
- **BOQ-based profit estimate** — `Earned − Spent`, under the rules above. Arithmetic unchanged;
  labelled with its BOQ %, **BOQ last saved** and Draft / For review / Stale warnings (Financial MVP
  Phase 1, 2026-11-14).

The dashboard shows the variance between them only against a **current** BOQ-based estimate; for a
draft, stale or missing estimate `targetMarginVariance` is `null`, because comparing a plan against
a placeholder is not a finding. Fund Allocated − Spent is **Total Allocation Remaining** (the
reserve is included); direct + indirect − Spent is **Operating allocation remaining** (owner-only, Incomplete
while a funded client period has no snapshot); contract − Fund Allocated is **Contract less allocated
funds**. A billing's **Fund balance** is its Fund Allocated less the cost charged to it, matched by
period id; costs with no billing period are "Not charged to a billing period" and still Spent.
A period with no snapshot (created before `0073`) reads **"Allocation not configured"** and is
counted, never guessed at. A **cover** (`president`) period has no allocation at all — its costs
still land in Labor / Material / Overhead exactly as before.

`overhead_expenses.billing_period_id` (`0073`) lets one project-overhead row be charged to one
period's Indirect envelope. Attribution changes **where a peso is shown, never whether it counts**:
attributed or not, the row is in that project's Spent once. Unattributed rows — including a link
pointing at another folder's period — roll up as **Unallocated Indirect Cost**.

---

## 7. Data model at a glance

~48 tables. Grouped:

- **Identity** — `profiles` (3 logical collections), `agreement_events`, `push_subscriptions`
- **Project Control** — `folders`, `folder_budgets`, `projects`, `project_budgets`, `expenses`,
  `payroll`, `labor_contracts`, `overhead_expenses`, `categories`, `additional_works`,
  `reimbursements` (tracking only, `0041` — never read by the money model),
  `project_control_allocation_policies` + `project_control_billing_allocations` +
  `billing_allocation_adjustments` (planning only, `0073` — owner-only, never read by the money
  model)
- **Project Management** — `construction_projects`, `weekly_bills`, `procurement_items`,
  `pm_labor_contracts`, `milestones`, `accomplishment_reports`, `daily_logs`, `walkthroughs`,
  `revolving_fund*`, `partner_agreements`,
  `warranty_retentions` + `warranty_fund_expenses` (tracking only, `0043` — never read by the
  money model)
- **Billing** — `boq_documents`, `boq_templates`, `invoices`(+`items`), `labor_invoices`(+`items`),
  `payment_requests`
- **Quotations** — `quotations`, `quotation_revisions`, `quotation_presets` (tracking only, `0045`
  — never read by the money model)
- **Procurement** — `requests`(+`items`), `batches`, `inventory`
- **Intake / ops** — `expense_inbox` (shared receipts pending encoding, `0031`),
  `client_errors` (production error self-reports, `0028`)
- **Misc** — `notifications`, `appointments`, `testimonials`, `sowa_requests`,
  `termination_requests`, `settings`, `stats` (kv tables)

**RLS** is on for every table (`0002_rls.sql`), keyed on `can_access(owner_id)` / `is_owner()` /
`is_staff()` (writes always ask for an office role too, `0150`), with client policies matching on email where clients need read access.

---

## 8. Known traps

**The portal build trap.** `js/portal-app.compiled.js` is the **live source of truth** and is
edited **directly**. **Never run `npm run build`** — the `build` script in `package.json` is a
hard-fail stub that refuses to run, and as of 2026-07-28 the stale JSX it built from
(`src/portal-app.jsx.stale-2026-06-03`, `js/dacs-portal/*.jsx`) has been deleted, so there is no
source left to rebuild from.

**Schema drift.** The live database has been patched by hand beyond the migrations more than
once. `0020_schema_drift_catchup.sql` captured one round; `0025` (overhead columns) and `0026`
(`payroll.liability_for`) captured another. Known *uncaptured* drift: `weekly_bills.entries` /
`combined` / `direct_cost_total` / `management_fee_pct` are written by `pm-admin.js` but exist
only in the live DB. **Before adding a field, check the table actually has the column** — the shim
maps camelCase straight to snake_case and the save fails otherwise.

**Migration numbering.** Highest on disk is `0078`; `0075`/`0076` are taken by the abandoned
cost-plan branch and are **live in production** though not on `main`. **Next number = highest + 1**, never reuse,
never a Supabase SQL-editor one-off. Nine numbers are duplicated (two 0006s, 0016s, 0017s, 0018s,
0019s, 0020s, 0021s, 0022s, 0023s) — each pair was audited and plain filename sort is safe.
**`0034` is a deliberate gap** (written and withdrawn in the same session; see the header of
`0035`). The canonical order and the full duplicate audit live in
[`supabase/migrations/README.md`](../supabase/migrations/README.md).

**Two HTML files, one JS.** Mirror portal HTML edits into both `Client Management.html` and
`Dacs Partnership.html`.

**Staff amount-hiding regresses on merges.** Historically, merges from the `salvs` branch have
reverted the staff money-hiding in portal footers. Re-check after every merge.

**PH timezone.** Never build a local date key with `toISOString().slice(0,10)` — UTC+8 rolls it
back a day. Build from local parts.

**Storage is PRIVATE — don't render stored URLs directly.** Since migration `0027` the
`uploads` bucket is private. The DB still stores the public-format URL as a stable identifier,
and §11b of `js/supabase-config.js` resolves it to a short-lived signed URL transparently — a
global click interceptor for `<a>`, a MutationObserver for `<img>`/`<iframe>` src, and wrapped
`fetch`/`window.open`. New code can just keep using the stored URL in templates; the shim signs
it at the moment of use. What breaks the pattern: assigning a stored URL straight to
`location.href` (use `window.dacsMaybeSignUrl(url)` first — see `print-utils.js` for examples)
or fetching it from a **worker/server** context where the shim isn't loaded.

**Who can read a stored file (`0081`).** Signing only works if the logged-in user is allowed to
read that file, and the rule follows the file's **top folder**: owner and staff read everything
except `quotations/` and `reimbursementReceipts/` (owner-only); a construction client or partner
reads `weeklyBillReceipts/`, `procurementReceipts/`, `accomplishmentReports/` and `projectTerms/`
only under **their own** construction project's id (same test as the `weekly_bills` read policies);
`agreementDocs/` is readable by anyone logged in except workers and team leaders; the uploader can always read
back their own file; workers and team leaders read only the employee agreement PDF (`employeeTermsGlobal/`) and upload only their own employee signature and signed-terms copy. The rules are `uploads_can_read` /
`uploads_can_write` in migration 0081. **A new upload folder is owner/staff-only until it gets a
rule there**, and `tests/storage-access.test.js` fails CI until it is classified.

---

## 9. Verifying a change

Project Control → Billing Periods offers three owner-only documents for client billing periods (terms: `docs/superpowers/specs/2026-11-09-billing-acknowledgement-receipts-mvp-terms.md`). **Acknowledgement Receipt** (each client card) is saved with a permanent AR number; its amount is always the period's Fund Allocated, read by the server (`js/billing-receipts.js`, migration 0114). **Overall Billing Acknowledgement** (top) lists every client billing with its amount, then the total received; it is neither saved nor numbered. **Billing Request** (top, `_pcBillingRequestHTML`) first asks for a percentage of the contract (`_pcStartBillingRequest`), then prints that percentage and its peso amount, each client billing's amount and the Total Allocated, for all-time client billing periods only, with no Cover rows or wording and no spending. It is not saved: fresh reads join `projects` to `projectBudgets` by period ID. That scope does not change full project Spent; the date-filtered Billing Periods screen includes unassigned project overhead in Total Spent. Regression checks: `tests/billing-request.test.js` and `tests/billing-receipts.test.js` (both in `npm test`), `supabase/tests/br_*.mjs` (in `npm run test:sql`).

No imports, no type checker, no framework — **nothing tells you about the fifth call site.** The
safety net is small and manual:

| Tool | When | What it does |
|---|---|---|
| `npm test` | **After any change to money code** — `portal-app.compiled.js`, `expenses-module.js`, `overhead-module.js`, `billing-allocation.js` | Eleven suites. `tests/money-math.test.js` (239 checks) extracts the live functions and enforces every invariant in §6 — including §R, which asserts the allocation engine never reaches `_projSpent` / `_projEarned` / `_projMargin` / `_recognisedProfit`. `tests/billing-allocation.test.js` (`0073`) covers the envelopes, overhead attribution and the report, print and CSV surfaces. Exits 1 on breakage, ~2s |
| `node --check <file>` | Any JS edit | Syntax errors in files the test doesn't cover |
| Browser | Always | `admin.html`, logged in as owner |
| CI | Every push + PR | `.github/workflows/ci.yml` runs both of the above |

If the test fails with **"SLICE NOT FOUND"**, the source was restructured — update the extraction
markers in the test file, **never delete the test**. Red CI on a `salvs` merge usually means the
merge reverted a money rule or the staff amount-hiding.

**When a user says "it broke", query the errors first.** Production errors self-report into
`client_errors` (migration `0028`, reporter in `supabase-config.js` §13), readable in the
**System Errors** panel (`error-log.js`, owner-only) or directly:

```sql
select at, page, kind, message, source, line from client_errors order by at desc limit 100;
```

---

## 10. Where to look next

| Topic | Doc |
|---|---|
| Overhead, the money rules, pakyaw interaction | [OVERHEAD_MODULE.md](OVERHEAD_MODULE.md) |
| Billing allocations (`0073`) design + rejected alternatives | [superpowers/specs/2026-09-19-project-control-billing-allocation-design.md](superpowers/specs/2026-09-19-project-control-billing-allocation-design.md) |
| Expenses / Budget Overview | [EXPENSES_README.md](EXPENSES_README.md) |
| Project Management module | [PROJECT_MANAGEMENT_MVP.md](PROJECT_MANAGEMENT_MVP.md) |
| Additional Works | [ADDITIONAL_WORKS_ARCHITECTURE.md](ADDITIONAL_WORKS_ARCHITECTURE.md) |
| Pakyaw labor contracts | [labor-contracts-plan.md](labor-contracts-plan.md) |
| Agreement gates (6 of them) | [partnership-agreement-system-alignment.md](partnership-agreement-system-alignment.md) |
| Staff accounts | [STAFF_ACCOUNT_SETUP.md](STAFF_ACCOUNT_SETUP.md) |
| Project Control cost/profit chart | [project-control-chart.md](project-control-chart.md) |
| Field-by-field schema | [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) |
| Migration order + duplicate audit | [../supabase/migrations/README.md](../supabase/migrations/README.md) |
| Android build | [../android/BUILD_APK.md](../android/BUILD_APK.md) |

> Several of those predate the Supabase migration and still say "Firestore" — the *field maps and
> flows* remain accurate; the *storage layer* described in them does not.
