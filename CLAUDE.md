# DAC's Web — working notes

Read **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** first. It maps the entry points, the
Supabase shim, the two parallel project systems, the money model, and the lifecycle.

Plain HTML + vanilla JS, **no build step**. Open the file, edit it, refresh the browser.

---

## Hard rules

**Never run `npm run build`.** `js/portal-app.compiled.js` is the live source of truth for
Project Control and is edited **directly**. The script is a hard-fail stub and the stale JSX it
built from was deleted on 2026-07-28 — there is no `src/` and no JSX source. Don't recreate one.

**A new data field needs a real DB column.** `js/supabase-config.js` is a Firestore-compat shim
over Supabase: it maps camelCase fields straight to snake_case columns. Writing a field whose
column doesn't exist makes the save fail. Check the table (and add a migration) first. The live DB
has drifted from the migrations before — twice this year.

**Mirror portal HTML edits into both** `Client Management.html` **and** `Dacs Partnership.html`.
Two live audiences, one JS file.

**`folders.id` ≠ `construction_projects.id`.** Two different project systems, two id spaces.
Querying one with the other's id silently matches nothing.

**`projects` means "billing period"**, not project.

**"Inputted By" (0147) is the database's to write.** `inputted_by` / `inputted_by_name` / `inputted_at`
are stamped by trigger from the signed-in account on insert and copied back on every update; the
shim never sends them (`INPUTTED_FIELDS`). Never write them from JS, never "fix" an old null with a
guess. A new user-entered table gets the trigger in a new migration; show it with `js/inputted-by.js`.

**Dates:** never `toISOString().slice(0,10)` for a local date key — PH is UTC+8 and it rolls back
a day. Build from local parts.

---

## Money invariants (don't "fix" these)

```
Labor    = direct + (liability − liabilityIndirect)
Overhead = indirect + liabilityIndirect + overhead_expenses
Spent    = Labor + Material + Overhead
Earned   = % complete × contract        (from the BOQ accomplishment report)
Profit   = Earned − Spent
```

- Indirect labor is **Overhead, not Labor** — counted once, never both.
- Statutory burden follows its worker: a coordinator's SSS is Overhead, a mason's is Labor.
- **Overhead pay never draws down a pakyaw contract.**
- Earned − Spent is the **BOQ-based profit estimate**. `_projMargin` keeps the arithmetic;
  `js/project-finance.js` labels it. It always shows the BOQ %, **BOQ last saved** and Draft / For
  review / Stale (> 30 Manila days) / BOQ date unavailable. Unless the BOQ is approved and current it
  is not the headline, which then reads **"Profit not confirmed"**. With no BOQ progress there is no
  estimate, and contract − cost is **Contract value minus costs**, never profit. **Recognized Project
  Profit** is Unavailable (there is no accounting source). Cumulative figures read "All Time only"
  under a date filter. Sample Residence's ₱74,267 case is frozen in `tests/fixtures/` (spec
  `docs/superpowers/specs/2026-11-14-financial-management-mvp-design.md`). **One exception (owner
  decision 2026-11-14, design 1b):** the Project Control *hero* uses short labels — **Profit
  Estimate**, "BOQ 90.1% done · saved 14 Nov 2026", Profit / Loss · Margin · Cost, Hide / Show —
  with the full names and the save note on hover. Everything else keeps the full names.
- Company overhead (G&A) is never charged to a job.
- **Cover money is Spent, and the Cover figure is a *subset* — never a fourth bucket.** A
  president-funded period, or a row flagged `coverExpense`, is the same work paid from the
  company's own pocket because the client's allocation ran out. It counts in Labor / Material
  like any other cost; "Cover Expenses" reports how much of that total was fronted, and is
  **never added on top of** Spent. Carving it out understates cost and overstates Profit.
  Allocated stays client-funded only, so utilisation still reads as spend-vs-allocation.
  Both filters must match — dropping the `coverExpense` **flag** from materials but the whole
  president **period** from labor is what made Reports and Project Control disagree (fixed
  2026-08-20; §I of `money-math.test.js` fences all six sites).
- **`reimbursements` (0041) is outside the money model.** It tracks expenses the owner/admin
  advanced and whether the client paid them back. Nothing may feed it into Spent / Earned /
  Profit, or turn a status change into an invoice, payment or accounting entry — that isolation
  *is* the feature. Owner-only; staff never see it.
- **Warranty retention (0043) is an internal company reserve, outside the money model.**
  On completion the company sets aside 5% of the project's remaining cash (`netCash × 5%`,
  `netCash = paid − directCost`) to fund warranty work, company expenses and project management.
  **Client billing is deliberately not involved** — this is the company reserving part of its own
  margin, not money withheld from a client. Don't "fix" it into a billing deduction. Closing a
  project as `completed` freezes it into `warranty_retentions`; draws sit in
  `warranty_fund_expenses`. **A draw charges no project's Spent** (it has no job to charge, and
  G&A is never charged to a job), and negative net cash contributes **zero** — only
  `contributed_amount` is ever summed. Only `js/warranty-fund.js` may touch those tables.
  Owner-only; staff never see it.
- **`quotations` (0045) is outside the money model.** A quotation is a *proposal*, not revenue.
  Nothing may feed it into Spent / Earned / Profit, and marking a quote **Won** must never create
  a folder, construction project, invoice or contract value — converting a won quote into a
  project is a manual admin action. Only `js/quotation-module.js` and `js/quotation-print.js` may
  touch those tables. Owner-only; staff never see it.
- **Materials Quotation (0127) is outside the money model.** Supplier price lists, the 3 cheapest per
  requested item, supplier picks and buy-list amounts are **estimates**: nothing may feed them into
  Spent / Earned / Profit, an expense, a purchase or a payment, and a pick is never a purchase. It is
  separate from client `quotations` (0045): its own `mq_` tables and names. Only
  `js/materials-quotation*.js` calls `mq_*` (§AB of `money-math.test.js` fences the money functions).
  It reads Work Readiness only through `wr_line_state` inside `mq_list` and the WR helpers on screen.
  A price or list is never edited — voided with a reason by the person who added it or the main owner.
  Office accounts only (owner and active staff); workers and team leaders never. Spec:
  `docs/superpowers/specs/2026-11-26-materials-quotation-design.md` (words on screen: §13).
  **Items picked by hand (0139)** (`mq_extras`) go on a supplier's buy list beside the requested ones: never a
  request, purchase or expense, linked to nothing, and changing no Still to buy; they stay until someone removes them
  (the row is kept). **Download PDF** gives a supplier their whole list with **blank** prices: it may hold only what
  `pdfModel` (core) builds - never our prices or estimates, other suppliers, project names, workers' names or on-hold
  items - and the system sends nothing. A failure to load the hand-picked items stops the screen (only "0139 not
  applied" counts as none), so a short list never passes for the complete one. Spec:
  `docs/superpowers/specs/2026-12-19-supplier-buy-list-pdf-design.md`.

- **Billing allocations (0073) are planning, outside the money model.** Each client-funded
  billing period snapshots three percentages totalling 100 — default **70 Direct / 20 Indirect /
  10 Target Margin Reserve** — applied to that period's Fund Allocated. They are envelopes to
  spend against, like OCM: never revenue, cost, payment or profit. `_projSpent` / `_projEarned` /
  `_projMargin` / `_recognisedProfit` must stay free of every allocation symbol (§R of
  `money-math.test.js` reads their source and fails otherwise). **Target Margin Reserve is never
  labelled "Profit"**; the plan-vs-actual variance is shown only against a **current** BOQ-based
  estimate. Fund Allocated − Spent is **Total Allocation Remaining** (the reserve is included); direct +
  indirect − Spent is **Operating allocation remaining** (owner-only, **Incomplete** while a funded
  client period has no snapshot); contract − Fund Allocated is **Contract less allocated funds**
  ("unbilled" waits for verified billings). Billing periods are matched by id; duplicate billing
  numbers are flagged, never renumbered. A snapshot is inserted with a **true INSERT** (`.set()` is an upsert and
  would rewrite history) and afterwards changes only through
  `update_project_control_billing_allocation()`, which demands a reason and writes an append-only
  audit row — those rows have no UPDATE or DELETE policy. A **cover/president period has no
  allocation**, and that carves nothing out of Spent. A period with no snapshot reads
  **"Allocation not configured"** — do not back-fill it with the defaults. All of it is
  **owner-only**; staff see no percentage and no envelope. Only `js/billing-allocation.js`
  computes these, so the dashboard, forms, reports, print and CSV cannot drift.
- **`overhead_expenses.billing_period_id` (0073) moves where a peso is shown, not whether it
  counts.** Attributed or not, a project-overhead row is in that project's Spent exactly once;
  unattributed rows (including a link to another folder's period) report as **Unallocated Indirect
  Cost**. Null is the normal state — rent has no billing period.
- **Purchasing (WorkMate Stage 2) — staff exception.** Staff with the **Buyer** switch may see
  purchase prices, totals, supplier payments and receipts **within their buying scope**, in
  Purchasing screens only (the Record purchase form counts as one where it opens over Requests ›
  Scopes, from its buyers-only Shopping list tab — owner decision 1 Dec 2026). Project profit, reimbursements, warranty fund and quotations stay
  restricted, and Project Control stays amount-free for staff (apart from its Add/Edit forms —
  see *Verifying*). Approving cost moves between
  projects or from warehouse stock is **main owner only**. Workers and team leaders never see
  prices, receipts or payments. (Approved 2026-10-14; spec
  `docs/superpowers/specs/2026-09-30-workmate-mobile-purchasing-design.md`.)
- **Buying a request (0097).** The Buyer switch is `pur_buyers`, set by the main owner only;
  who may buy is the server's `pur_buyer()` (owner / admin allowed Expenses / Buyer staff, own
  company). **Bought is never a counter**: `purchase_line_covers` is rebuilt from the stored
  purchase lines by `pur_cover_lines` on every record / correct / replace / void, and only
  recorded purchases count — so Still to buy is never negative. Actual quantity, quantity
  covering the request and extras stay separate; a different unit counts only after an
  audited office check (`pur_check_unit`). An extra's location (project / warehouse) never
  moves its cost — cost moves are Stage 2C (owner-confirmed cost moves), main owner only. Purchase receipts live in the
  buyer-only `purchases/` storage folder and are never given a signed link.
  Linking a purchase to a request needs the Buyer switch **whatever the source**; picked
  portions are the only ones covered, and a correction keeps the portions a line covered
  and the quantity of each; a portion newly picked in a correction is checked like a new one.
  Purchase rows are readable by buyers only — Project Control reads its one line through
  `pur_entry_row`; never add a direct purchase-table read for staff.
- **Petty cash, personal advances, supplier refunds and supplier credits stay outside Spent,
  Earned and Profit.** Issuing, returning or repaying that money never creates an expense.
  Project purchase costs enter Material/Spent once, after server acceptance through the shared
  recording operation. Warehouse purchases stay outside project Spent until owner-approved cost
  assignment; approved cost transfers follow their separate rules. **Labor and overhead may be
  paid from a staff buyer's petty cash (0122):** `petty_cash_by` on the payroll / overhead row, and
  triggers keep one `pur_cash_spends` row per entry (voided on edit or delete, never deleted). The entry
  still counts once in Labor / Overhead and Spent; only that buyer or the main owner may choose it. The Daily report's **Download PDF** (`js/petty-cash-pdf.js`) only reads: the report's own
  `pur_cash_report` answer plus `pur_purchase` for item lines, so its totals always equal the Daily report's. The card,
  By kind and the PDF leave out an entry voided within the chosen days and its void (`PA.reportGroups`; the PDF's
  `pcpLive`), and the PDF's "How much petty cash is left" holds the card's lines (owner, 17 Dec 2026); Day by day,
  Print and CSV keep both.
- **PM profit sharing (0098) is an internal allocation outside the money model.** Sharing balance =
  PM remaining cash (paid - direct cost) - warranty reserve (recorded at closeout for completed
  projects; `max(0, 5%)` estimate otherwise), split per project by `pm_sharing_agreements.partner_pct`
  (no row = 50/50). Never a payout, amount owed, invoice or accounting entry, and never touches Project
  Control's Spent / Earned / Profit. Only `pm_set_sharing` changes a split - main owner only
  (role owner, `owner_id` null, active; **never** `allowed_modules`). History is append-only. Only
  `js/pm-sharing.js` computes it; warranty data reaches it only through `WF.reserveFor`. Owner-role
  only; staff never see it. Spec: `docs/superpowers/specs/2026-10-18-pm-profit-sharing-mvp-terms.md`.
- **PM sharing personal items (0110) come off one person's share, after the split.** An item the owner or
  partner bought for themselves: `ownerAfterCents = ownerCents − owner items`, same for the partner. It never
  changes the sharing balance, the reserve or the split, and is **never** a bill, expense, Spent, Profit, payout
  or amount owed. Main owner writes (`pm_si_*`, only from `js/pm-sharing-items.js`); owner-role reads; staff
  nothing. Corrected or voided with a reason, never deleted. Receipts in owner-only `pmSharing/`.
  Spec: `docs/superpowers/specs/2026-10-31-pm-sharing-personal-items-design.md`.
- **PM sharing groups (0151) are a name and a list of projects, never an amount.** The Groups tab's total is the
  dashboard's own `sheetModel` (`PMShare.combine`) over the ticked rows, so it always equals the same projects on the All
  projects tab; each project keeps its own split. The Groups tab also lists projects **not completed** (owner, 28 Dec 2026):
  `PMShare.project`'s figures so far with its 5% reserve estimate, always marked, a minus never called a loss, and never
  "Project Contract" on paper; the All projects tab stays completed only. Search, partner and the year change what is listed, never the ticks or
  the total, and a saved project no longer on the page is said on the screen. Main owner saves and removes; owner-role
  reads; staff nothing. Only `js/pm-sharing-groups.js` calls `pm_sg_*`.
  Spec: `docs/superpowers/specs/2026-12-28-profit-sharing-groups-design.md`.
- **Company branch projects (0152) are our own jobs: costs only.** A Project Management job with the **Company branch**
  switch on (`construction_projects.is_branch`: MCU, Crossroad) has no client billing: no budget, fee, payment, receipt,
  statement of account, final bill, warranty reserve, Profit Sharing or client message, and the client portal does not
  list it. Its cost is that job's own cost, never company overhead and never charged to another job, and the reports keep
  it apart from the client totals. **A branch is never guessed** from an empty budget or email: only
  `js/company-branch.js` answers it. An owner account changes the switch, only while the job is open (server:
  `BRANCH_OWNER_ONLY`, `BRANCH_CLOSED`). Budgets, payments and terms already on a branch are kept and not shown, never
  deleted, so switching it off brings them back. The money files know nothing of it (`tests/company-branch.test.js`).
  Spec: `docs/superpowers/specs/2026-12-28-company-branch-projects-design.md`.
- **Worker cash advances (0100) are a tracking ledger outside the money model.** Money advanced to a
  worker on a PM project and the repayments the owner records by hand. Balance = advance −
  non-voided repayments; a repayment can never exceed it, and the server locks the advance row for
  every repayment, edit and void. The suggested repayment (payroll × %, default 30%, capped at the
  balance) is a **label** — never a deduction, payment or repayment. Nothing may feed advances or
  repayments into payroll, Spent / Earned / Profit, an expense, invoice or accounting entry, and the
  project link charges nothing to the project. Mistakes are **voided with a reason, never deleted**;
  every write carries an operation id so a retry records once. Only `js/cash-advance.js` calls the
  `pm_ca_*` functions (`tests/cash-advance.test.js` fences it). Owner-role only; staff never see it.
  Spec: `docs/superpowers/specs/2026-10-19-worker-cash-advances-design.md`.
- **Stock (0104, WorkMate 2B-a) is quantities only.** Lots, receipts, issues, returns, leftovers, counts and opening
  stock never read or write a peso, an `expenses` row or Spent; the value of stock and every cost move are 0105
  (below). "Bought" in request capacity (`pr_portion_bought`) means **covered** — purchases plus live stock
  records — so Still to buy is never negative; the shopping list's `bought` stays purchases alone. A stock record is
  never edited, only reversed with a reason. Goods are issued **oldest received first** — by delivery, never by
  purchase date. A catalogue item's kind and unit are fixed once a request or stock uses it. Only `js/stock-admin.js`
  and `js/stock-cost-admin.js` call the `stk_*` functions. Dormant until the main owner switches it on; then the old
  "Add to inventory" tick and `inventory` table refuse writes.
- **Stock cost moves (0105, WorkMate 2C) — only the main owner moves the cost of stock.** Moving goods never moves
  their cost: the server opens a pending cost move wherever goods arrive in someone else's cost (company → project,
  project → project, a company lot back to the warehouse), and until the main owner approves, the cost stays where it
  was — a pending one covers only what is still there. Approval writes **ordinary expense rows**
  (`expenses.stk_cost_move_id`): the receiving project funded like a purchase (the month it received the goods), the
  giving project **negative** rows on every billing period / Cover group that carried that lot's cost, in proportion.
  They count in Material / Spent / Cover like any row — never filter them out. Value is by lot (item amount − discount +
  delivery fee); the last portion takes what is left, so a line's portions always add up to it. **Company stock is never
  in a project's Spent and never G&A**; a confirmed loss of company goods goes to company stock loss with no expense row.
  Cost-move rows are never edited or deleted (`STOCK_COST_ROW`) — the main owner reverses the cost move with a reason; a
  movement whose cost was approved is not reversed (`COST_MOVED`), a line's price can't change under approved moves
  (`STOCK_COST_IN_USE`), and neither can where the purchase's cost sits — its billing periods and Cover: a correction,
  re-fund or approved change request that would move its rows waits until those moves are reversed (`STOCK_COST_FUNDING`). Values are for owner accounts only: staff see the "Stock cost move" row and its state, never its
  pesos, and it is left out of their subtotals (`_hideStockCost`). Pesos for stock live only in `js/stock-cost-admin.js`.
- **Tools (0107, WorkMate 3a) are custody only — no money.** A catalogue item of kind `tool` is tracked as numbered tools
  (TOOL-0001…, never reused), never as quantity stock (`TOOL_ITEM` / `TOOL_LINE`). A tool's cost stays where its purchase
  put it — no value per tool, no depreciation, no charge for using one, no cost move. Nothing in tools reads or writes a
  peso, an `expenses` row or Spent. **A tool at a project always has a named responsible person** (anyone active in the
  company); one there that needs repair or is missing parts stays with that person but is not handed over until Repaired.
  Lost and Retire wait for
  the main owner, and a rejection puts the tool back where it was (Retire: Under repair). In request figures a tool counts
  **once**: covered = purchases + stock + tools issued for the line that were **not** bought for it (`pr_line_bought`); a
  return or handover keeps it filled, reversing an issue reopens it only if that issue counted on its own. Records are never
  edited — reversed with a reason while they are the tool's latest. Only `js/tools-admin.js` calls the `tl_*` operations.
  Dormant until the main owner switches tools on.
- **Tools on the phone (0111, WorkMate 3b-a) — still no money.** A worker sees their own tools and can report a problem,
  which changes no tool, holder or record. A team leader acts only for the current members of the teams they lead now,
  checked on every call by `tl_i_lead`, never by the role alone. `tl_team_*` check that and then call 0107's own functions, so
  every tool rule holds; `tl_actor` is the only 0107 function redefined. A leader finds a tool to issue by typing its number:
  `tl_team_find` answers only for an Available tool of this company, and gives one refusal for everything else, so it reveals
  no custody or history. A request link uses 0107's fill-once rules, limited to lines the leader can already see; any other
  line is `REQUEST_NEEDS_OFFICE`. No photos on the phone: the `tools/` folder stays office-only. No phone reader returns a
  purchase link, an office note or a photo.
- **The Team Leader role (0111) changes only through `wk_set_team_leader`:** main owner only (owner role, `owner_id` null,
  active; **never** `allowed_modules`), logged append-only, refused while the person leads an active team. It joins, removes and
  names nobody. The role alone gives no powers: being named leader of a team does. A labor contract, a pay type or payroll's
  typed "Team Lead" **never** gives the role. A named leader without the role or with a switched-off account counts as no leader
  (`leader_problem` in `pr_office_teams`); read the mark through that, not `is_leader` alone.
- **A temporary password (0111) is set only by the `admin-set-worker-password` Edge Function:** main owner only, one active
  worker or team leader of this company at a time, and each needs the owner's approval. It is shown once and never stored or
  logged. **A reset invalidates the worker's sessions. Phones can continue using their current access until it expires, then
  the worker needs to sign in again.** (GoTrue's admin password change.) Check the old app's "Not sent yet" first. Attendance waiting to send stays on the phone. It can sync before the worker signs in again if the phone's current
  access is still valid. Otherwise, the same worker needs to sign in again. `attendance-signin` and the `profiles` columns stay
  untouched: the old Attendance app reads both and cannot be updated.
- **Reconciliation (0109, WorkMate Stage 4) reads and points — it moves no money.** The owner's **Reconciliation** tab
  (Requests → Purchasing, owner accounts; petty cash, own money, returns, disputes and Overpaid for the main owner only)
  shows where every peso of each purchase sits — its own project, other projects, company stock, company stock loss — and
  the difference, which must be **₱0**: a difference is a bug to report, never a business event. **"Cover is right"** only
  clears a line's Office review flag, with a reason; its rows stay on Cover and in Spent, and a correction re-checks the
  line (only a line's newest mark applies). **Bills to check** never changes a bill (Q25). Nothing in `rec_*` or
  `js/reconciliation-admin.js` writes an expense row, payment, billing period or bill, or feeds `_projSpent` /
  `_projEarned` / `_projMargin` / `_recognisedProfit` (§Y of `money-math.test.js`). **A payment is recorded only from the
  person's own choice** — Project Control's "Paid now?" (owner accounts and Buyer staff; default Not paid yet) or
  Purchasing's Record payment, or Edit Expense's "Paid now?" (owner accounts, a purchase still Unpaid / Partially
  paid / not tracked; owner decision 27 Nov 2026 — the correction never carries the payment: Save changes corrects
  first, then records it with `pur_pay`; a payment alone skips the correction and its reason)
  — never from "Paid with", a receipt photo or anything else on record
  (`supabase/tests/4_confirmed_payments.sql` stays empty: not needed, the payments were entered by hand).
  **Add Expense records a save once** (`js/expense-pending-save.js`): its id and body are kept in the browser until
  the server answers, one save at a time per account across tabs, and the id is registered (`pur_op_reserve`) before it is
  sent — a save whose id the browser cannot read is settled only by `pur_op_recover`, never cleared by hand. Every request
  of a save carries the sign-in of the account that pressed Save (`_expBoundCalls`) — never the shared `sbClient`, whose
  session follows whoever signed in last in any tab; a sign-in change stops the save and keeps it for that account.
  Only `js/reconciliation-admin.js` calls the `rec_*` functions. Spec:
  `docs/superpowers/specs/2026-10-30-workmate-stage4-reconciliation-questions.md`.
- **Linked Labor (0113) links a Project Control labor contract to a worker's WorkMate account — it moves no money.**
  `labor_contracts.worker_id` is set, changed or cleared **only by the main owner** (`lc_link`, or the account picker
  on New Labor Contract) — never by name, never in bulk, never by payroll names or a contract's leader. The linked
  worker sees only their own agreements on the phone (`ll_my_agreements`): progress from that project's own BOQ
  (Additional Works never borrows the main project's figure) and agreed / paid / balance under `lcPaid`'s rule —
  **never the list of payments** (`0115`, owner decision 2026-11-17: no date, amount or method of any payment reaches the
  phone). **Online only: nothing about money is saved on the phone.** Every Project Control
  labor contract keeps an append-only history (`lc_events`, owner accounts only): once **signed or paid**, its terms
  change only with a reason, daily↔fixed is locked, and `capHistory` only grows. A linked contract is never deleted;
  **ending one marks nothing paid and moves no payment** (it can still be paid to settle it). Worker cards, statements,
  the agreement print and merges group by **linked account first, then typed name**. Merging is one server step
  (`lc_merge`) that only repoints payroll to the keeper, and **never crosses projects** (Additional Works is a project
  of its own). A blank box (`''`, `[]`) is never a change of terms. Only `js/linked-labor.js` calls the `lc_*` functions; §Z of
  `money-math.test.js` keeps every money function free of them. Spec:
  `docs/superpowers/specs/2026-11-04-workmate-linked-labor-contracts-mvp-terms.md`.

- **Work Readiness (0124) decides what is suggested to buy now and moves no money.** Per project, off by default (`wr_folders`),
  the office marks each BOQ scope (a BOQ sub-item) **Not started / Started**; a request line whose scope has not started is
  **On hold**, the rest are **Can buy now** (`wr_line_state`; tools are never on hold). The BOQ is **read-only** here, one BOQ per
  folder by `ll_folder_progress`'s rule (Additional Works uses its own). **The server never refuses a purchase over it**: the
  phone buys whatever it likes. The office saves through `wr_pur_record` / `wr_pur_correct` / `wr_pur_replace` **only when the
  purchase carries early-buy reasons**; otherwise plain `pur_*`, so a missing reason cannot block a save. Buying an On-hold line
  writes a `wr_early_buys` row naming the purchase's buyer (`coalesce(bought_by, recorded_by)`) - one line added to
  `pur_cover_lines`, failure-swallowed. A row is listed while its purchase is recorded and still links the line; a blank reason
  reads **Reason missing**, and is added once (`wr_add_reason`) by that buyer, the recorder or an owner account. No `wr_*`
  function or `js/work-readiness*.js` writes an expense, purchase, cover, payment or budget, and nothing feeds it into Spent /
  Earned / Profit (§AA of `money-math.test.js` fences it). `pur_shopping_list` gains one key, `scope`. Only
  `js/work-readiness*.js` calls `wr_*`. **Cleanup scripts** (`4_pilot_cleanup.sql`, `2bc_*`, `3a_*`) must delete
  `wr_early_buys` / `wr_reason_events` rows **before** `purchases` / `pr_lines` (foreign keys). Staff see Scopes without pesos.
  **Phone (0126):** a team leader starts or switches back only scopes assigned to a team they lead now, re-checked on every
  call (`wr_team_set_scope`, the office's own leader reading: `pr_is_current_leader`), online only, with an op id. A worker's
  pick (`wr_pick_scopes`) applies only to a line still untagged whose candidates include it; it never overwrites an office tag.
  Seen (`wr_mark_seen`) is per office account. On the phone only `lib/scopes/data/` and `purchasing_remote.dart` call `wr_*`
  (a test fences it), and `wr_pur_*` only when the purchase carries a reason. 0126's phone readers return scope names and BOQ %
  only.
- **Office-entered requests (0136)** — the office (owner or active staff) types in a request a worker sent another way
  (Messenger) through `pr_office_submit_request` only: saved in the **worker's** name, `entered_by` set once to the office
  account and never changed, never through the phone's `pr_submit_request` (left untouched). Same line rules as the phone,
  one operation id per form, so a retry records once. No money. Only `js/requests-admin-new.js` calls it. Spec:
  `docs/superpowers/specs/2026-12-14-office-entered-requests-design.md`.
- **Acknowledgement Receipts (0114) are a record of a document, outside the money model.** Each client billing period
  can have one live receipt, whose amount is **always that period's Fund Allocated, read by the server**: no `bar_*`
  function accepts an amount. Numbers (`AR-YYYYMM-NNN`) are never reused. If Fund Allocated changes, the receipt is voided
  with a reason, kept on record and re-issued with a new number; voiding is the only change a receipt can receive. Nothing
  may feed a receipt into Spent / Earned / Profit or turn one into an invoice or payment. The **Overall Billing
  Acknowledgement** lists each client billing's amount and the total received, not saved or numbered. The **Billing Request** (`_pcBillingRequestHTML`) asks first
  for a percentage of the contract and prints it with its peso amount (a document only: it creates no billing period and
  records no money), then each client billing's amount and the total allocated, for client billing periods only. It shows
  no spending, and leaving Cover off that page changes nothing about Spent elsewhere. Owner accounts only; Cover periods get
  none of the three. Only `js/billing-receipts.js` calls the `bar_*` functions. Spec:
  `docs/superpowers/specs/2026-11-09-billing-acknowledgement-receipts-mvp-terms.md`. Since 0117 (owner, 20 Nov 2026)
  the receipt also records the **payment date and reference** the owner types when issuing it, printed after the billing
  name (`bar_issue_with_payment` / `bar_reissue_with_payment`); still never an amount, and billing periods are unchanged.
  Since 0118 the owner may **type the receipt's line** (Description box, pre-filled with the automatic line, up to 200
  characters) on Project Control and Project Management receipts (`bar_*_described` / `pmar_*_described`). The printed
  page has on-screen switches to hide the company details and the signature (never printed, remembered per browser), and
  a bank prints as "Payment Via: <bank> · Bank Transfer No. · Account Name" (owner's sample, 20 Nov 2026). The
  **Paid via** pick of 0138 is gone from Project Control (its `bar_*_paid_via` stay on the server, unused): how a billing was
  paid is recorded on the billing period (0142 / 0146, below). Only `js/billing-receipts.js` calls `ar_*`.

- **Payment details on billing periods (0142) are labels, outside the money model.** Payment method (Bank
  Transfer, which also names its bank (0143) / GCash / Cash / Cheque), reference number and a receipt photo, optional, in Project Control's Add and Edit billing period and on the
  billing's card. Saved on `project_budgets` beside the amount, so owner accounts only; the photo folder
  `billingReceipts/` is that owner account's alone (staff never, since the photo shows the amount). A Cover period has
  none. They never change an amount. **Proof of Payments** prints each billing's method, bank and
  reference (never Settings' account, never the photo; nothing recorded = no line); since **0146** the server copies the billing's method and bank onto its
  Acknowledgement Receipt too (`bar_issue_recorded` / `bar_reissue_recorded`; nothing recorded = no Payment Via, never
  Settings' account; receipts already issued never change). Only the `bpPay*` functions in
  `js/expenses-module.js` save them. Spec: `docs/superpowers/specs/2026-12-20-billing-payment-details-design.md`.
  A reference typed in Add / Edit that another billing of the same project already holds stops the save
  (`_bpPayDupe`, owner, 21 Dec 2026): it is the one guard against entering a payment twice, since a month may now hold
  two progress billings (as it may two downpayments); Mobilization and Final Payment stay one a month.
  A progress billing's number is chosen in the **Billing #** box (Add / Edit, owner 21 Dec 2026; staff too, it is a
  name): another number moves only the ones in the way by one, after the billing itself is saved
  (`pfPlaceProgressBilling`, `js/project-finance.js`). Nothing renumbers on its own; shared numbers are still only flagged.
  A project's second and later downpayments are named **Partial Downpayment 1, 2, …** by date order
  (`pfNumberDownpayments`, `js/project-finance.js`; receipts: `bar_period_name`, the same rule). Worked out, never stored;
  the owner's "Make this one the Downpayment" is `downpayment_first_at` (0145). Never edit `created_at` to reorder them: the
  purchase funding order (0096) reads it.

- **PM Acknowledgement Receipts (0116) are a record of a document, outside the money model.** Each paid Project
  Management payment (Money → Payment) can have one live receipt, whose amount is **the payment's paid amount, read by
  the server** (the Total cash receipt rule): no `pmar_*` function accepts an amount. Numbers share 0114's
  `AR-YYYYMM-NNN` series and are never reused; a change is void-with-reason and re-issue. The PM **Billing Request** is a
  printout (a percentage of the Project Budget, every payment received, Total Received) and records nothing. The
  Friday payment request no longer exists in the office screens (owner, 18 Nov 2026). A payment's photo
  (`payment_requests.proof_url`, `paymentReceipts/`) is office-only. Owner accounts only for both documents. Only
  `js/pm-billing-docs.js` calls the `pmar_*` functions. Spec: `docs/superpowers/specs/2026-11-18-pm-billing-documents-design.md`.
  **Payment method (0141):** how the client paid (BDO / GCash / Cash / Cheque, the server's list `ar_paid_via`) is chosen, required, on
  **Add payment** and saved as `payment_requests.payment_method`; the receipt prints it (`pmar_issue_method` /
  `pmar_reissue_method`). A payment without one is asked once in the receipt window, nothing pre-picked, and the pick is saved.
  A saved method never changes (`PAYMENT_METHOD_LOCKED`); only office accounts set one. Never an amount. Spec:
  `docs/superpowers/specs/2026-12-19-payment-method-on-add-payment-design.md`.

- **Weekly employee reports (0120) read attendance — they move no money and write no attendance.** Hours are saved
  `total_minutes` only; work entries group by the Time Out project's system + id; photos are paths signed on open. Roster
  history (`att_report_eligibility`) is written only by the `profiles` trigger; duties only through `att_duty_save`. Owner
  and active staff with Attendance access; workers never. Only `js/weekly-report-*.js` call the `att_week_report` /
  `att_duty_*` functions. Spec: `docs/superpowers/specs/2026-11-22-weekly-employee-report-mvp-terms.md`.

- **The morning progress report (0149) is a copy of Time Out work — it moves no money and names no amount and no location.**
  Monday to Saturday from 7:00 AM Manila the Edge Function `progress-report-email` (service role; woken by
  `dacs-notify`) emails the main owner's list one PDF per site: photos, notes and people under their trade. A work
  day is picked by `timeout_received_at`, so a late phone lands in the next report, never twice. A helper's trade is
  `attendance_records.timeout_work_type`, picked in WorkMate; it never changes `worker_position`, General duties or
  pay, and **an unknown or missing one never refuses a Time Out**. "Finished (BOQ)" is only read, through
  `ll_folder_progress` (0113), for Project Control sites; photos never change it. **Off, or an empty list, sends
  nothing**; one run per company per day (`mp_runs`). Main owner only: just `js/morning-report-admin.js` calls `mp_setup` / `mp_save`.
  Spec: `docs/superpowers/specs/2026-12-24-morning-progress-report-design.md`.

- **OJT and the Office (0129) move no money.** The OJT switch (`ojt_set`, `ojt_accounts`, `ojt_events`) is turned on or
  off only by the main owner (role owner, `owner_id` null, active; **never** `allowed_modules`), for a worker, team
  leader or staff account of their own company. An OJT account clocks in **only at an Office** (`att_offices`, the
  `'office'` place), and nobody else ever does (`PLACE_NOT_ALLOWED`). The **Office fence is strict**: only a fix the
  server places inside the fence counts, online or offline (`OFFICE_LOCATION_UNSURE`); sites keep their old rule. An
  Office stores a name and a fence only (no working days, start time, closures or hide), and its fence is always on.
  **OJT office accounts cannot write attendance** (server: `OJT_VIEW_ONLY`, per-command policies with
  `not ojt_caller()`); on the website they see no Close this day, no worker or duty editing, no Sites & schedule,
  Weekly bonus or App updates. **Interns are out of the Weekly bonus** (`attendance_evaluate_week` and the screens
  leave out every `ojt_company_list()` id). **OJT accounts cannot edit other people's profiles (0135), and an Office is
  offered to interns only once its fence is set.** Nothing here feeds Spent / Earned / Profit. Spec:
  `docs/superpowers/specs/2026-12-03-ojt-office-attendance-design.md`.

- **Site Daily Reports (0130) are outside the money model.** A supervisor's report, "No work today", needs,
  replies and photos never read or write a peso, an expense, the BOQ % or Spent / Earned / Profit; marking work
  Done is the supervisor's word, not a BOQ update. Reports are expected Monday–Saturday while a site has a supervisor;
  Manila day, due time and Late are decided by the server. Only the main owner creates Supervisor accounts
  (`admin-create-user`), assigns sites (`sr_assign_site`) and changes a supervisor's status (`profiles_sr_after`).
  Only `js/site-report-data.js` calls `sr_*` (§AC of `money-math.test.js`), except the email queue: **0131** emails
  every send and edit as a PDF, and only the `sr-report-email` Edge Function calls `sr_email_*` (service role; woken
  every 5 minutes by `dacs-notify`). **0132:** it goes, through Gmail, to the addresses the main owner sets
  (`sr_set_email_to`, up to 5; never saved = the company inbox; empty = paused); the Gmail app password lives only in
  the function's secrets. The email is a copy, never the record of truth. **0134:** the Today card's target
  completion bar counts **calendar days** from a site's start to its target date (`folders.start_date` /
  `target_end_date`, set on Project Control's project form; Project Management's Start / Planned End) — **never the
  BOQ %**, and a missing date shows "Not set", never a guess (`SiteReportCore.targetBar`). **0148:** work marked
  Ongoing / Not yet goes into Tomorrow's plan on the phone (a line the supervisor changed by hand is theirs), and a new
  report starts with the last crew. New needs alert the office's devices and the office's answers alert whoever has the
  site now, through 0147's one queue (`al_*`): no site or client name, no peso, never an OJT office account. Spec:
  `docs/superpowers/specs/2026-12-06-site-supervisor-daily-report-design.md` (0131:
  `docs/superpowers/specs/2026-12-08-site-report-email-design.md`; 0132:
  `docs/superpowers/specs/2026-12-08-site-report-email-recipients-design.md`; 0148:
  `docs/superpowers/specs/2026-12-24-quick-report-need-alerts-design.md`).

Full reasoning: [docs/OVERHEAD_MODULE.md](docs/OVERHEAD_MODULE.md).

---

## Finishing a change

This repo **fans out**: no imports, no type checker, nothing tells you about the fifth call site.
Before writing code, grep for every place the thing is **saved, rendered, printed and exported**,
and list the files. A change that touches only the file you opened is almost always incomplete.

### Adding a data field

| Leg | Where | When |
|---|---|---|
| DB column | new migration (see §Verifying for the number) | **Always** — missing column = silent save failure |
| Shim registry | `REG` in `js/supabase-config.js` | Only if it's a new collection, or needs `ts:` / `json:` / `rename:` / `jsonbData` |
| Form input | the owning module's edit form | Always |
| Save path | usually **two** — create *and* edit | Always |
| Render | the on-screen table or card | Always |
| Print / export | `js/print-utils.js`, `js/invoice-module.js` | If it lands on a voucher, invoice or report |
| Storage folder | `uploads_can_read` / `uploads_can_write` (new migration) + `FOLDERS` in `tests/storage-access.test.js` | If it uploads to a **new** top folder: it is owner/staff-only until given a rule |
| Staff hiding | `_staff()` in `portal-app.compiled.js`, equivalents elsewhere | **If it is a peso amount** |
| Both portals | `Client Management.html` **and** `Dacs Partnership.html` | If a client or partner sees it |
| Schema doc | `docs/DATABASE_SCHEMA.md` | Always |

Tracer: `payroll.payment_method` (migrations 0037/0038) landed in seven files —
`expenses-module.js`, `print-utils.js`, `portal-app.compiled.js`, `invoice-module.js`,
`DATABASE_SCHEMA.md`, plus the two migrations.

### Adding a nav section / module

1. `PRIMARY_NAV` entry — `js/admin.js` (id, label, icon, `defaultView`, `modules[]`)
2. `_FOCUS_SUBVIEWS` — `js/admin.js` — **the one that gets missed.** Skip it and drill-down views
   are blocked for `allowed_modules` accounts (e.g. `admin-pm@`) while the owner account looks fine
3. The `*_VIEWS` group in `admin.html` (`EXP_VIEWS`, `PM_VIEWS`, …), in sync with `switchView()`
4. Role filter in `_visibleNav()` — `js/admin.js` — decide staff / worker / teamLeader access
5. Section markup + `<script>` tag in `admin.html`
6. RLS policies for any new table, in the same migration
7. Module map in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) §4

---

## Verifying

**Run `npm test` after ANY change that touches money code** (`portal-app.compiled.js`,
`expenses-module.js`, `overhead-module.js`, `billing-allocation.js`). Eleven suites; the money one
is `tests/money-math.test.js` — 248 checks that
extract the live functions and enforce every invariant above; exits 1 on breakage, runs in ~1s.
If it fails with "SLICE NOT FOUND", the source was restructured — update the extraction markers
in the test file, never delete the test.

`node --check <file>` catches syntax errors in files the test doesn't cover. Then check it in the
browser: `admin.html`, log in as owner.

Production errors self-report into the `client_errors` table (migration 0028, reporter in
supabase-config.js §13) — query it first when a user reports "it broke":
`select at, page, kind, message, source, line from client_errors order by at desc limit 100;`

Migrations: **next number = highest + 1, never reuse, never SQL-editor changes** — see
`supabase/migrations/README.md` for the canonical order and the audited duplicate pairs.

CI (`.github/workflows/ci.yml`) runs both of the above on every push and PR — syntax-checks all
JS and runs the money tests. Red CI on a `salvs` merge usually means the merge reverted a money
rule or the staff amount-hiding; don't merge until green.

Staff accounts (`currentUserRole === 'staff'`) must not see peso amounts anywhere — three
exceptions: **Materials Quotation** (owner decision 26 Nov 2026: active office staff see supplier
names, prices per unit and buy-list estimates in Materials Quotation only — no project cost,
purchase totals, profit or contract value, and no Purchasing for non-buyers), the Buyer purchasing
rule under *Money invariants*, and **data entry in Project
Control** (owner decision 2026-10-15): staff add and edit material expenses and payroll there, so
the Add/Edit Expense and Payroll forms, and the Materials and Labor lists (rows, category
subtotals, paid so far), show staff the peso amounts. **Never a share of the contract** in those
screens, on the project page or in Overhead (owner decision 2026-12-24) — with the pesos it would reveal the contract value — and no balance, progress bar or payment-calculated Ongoing / Completed / Over cap badge of a capped contract, in the tracker or the payment forms; the over-cap stop names no figure (owner decision 2026-11-09). A project's real completion and a contract's Ended stay. Everything else in Project Control
stays amount-free for staff — profit, contract, actual cost, fund allocated, budget remaining,
cover, agreed contract totals, CSV, prints, receipts and contract management (caps, ledgers,
statements). Staff never see billing budgets, so their payroll goes to
the payment month's client-funded period (`_payStaffPeriodId`); their purchases are funded by the
server (`pur_record`). `tests/project-control-staff.test.js` fences both sides. **All of this is on-screen hiding only:** the staff browser still receives the amounts (`lc_admin` lets staff read `labor_contracts`), so it does not stop a staff account inspecting what the browser received.
