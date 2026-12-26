# Project Control — Module Chart

> Current structure of the **Project Control** module as implemented in
> [`admin.html`](../admin.html) (the `<script type="text/babel">` React section,
> mounted at `#dacsPortalRoot`).
> Last reviewed: 2026-05-30.

---

## 1. Data sources → State

All loaded live (real-time `onSnapshot`), filtered by `userId`
([admin.html:4099–4107](../admin.html#L4099-L4107)).

| Firestore collection | State variable | Becomes | Mapper |
|----------------------|----------------|---------|--------|
| `folders`  | `foldersRaw`  | Project folders (e.g. "Barlin Residence") | `buildProject` |
| `projects` | `monthsRaw`   | Billing periods / monthly budgets (`folderId` link) | `mapMonthlyProject` |
| `expenses` | `expensesRaw` | **Material** transactions | `mapExpenseDoc` |
| `payroll`  | `payrollRaw`  | **Labor** transactions | `mapPayrollDoc` |

---

## 2. Navigation hierarchy

```
PortalApp  (root)
│
├─ [no folder selected]  ──►  FoldersGrid              ← entry point / project picker
│                                (folder cards + health badge)
│
└─ [folder selected]     ──►  PageHead                 (project switcher · period filter · back)
                              │
                              ├─ view = 'dashboard'  (default)
                              │     ├─ ProjectLedger      contract · cost · profit · funding
                              │     ├─ "Cost and budget" (.cbg)
                              │     │    ├─ NeedsAction      things to do, with their buttons    (owner/admin)
                              │     │    ├─ CostBudget  ──►  Labor · Materials · Overhead, their budgets, the reserve
                              │     │    ├─ BillingBudgets   the budget of each billing, a table (owner)
                              │     │    ├─ KPIStrip         cover-expense banner                (staff only)
                              │     │    └─ OtherPages  ──►  Recent entries · Billings · Additional Works · BOQ
                              │     └─ ExpenseInboxMount
                              │
                              ├─ view = 'labor'     ──►  LaborDrill           (payroll table)
                              ├─ view = 'material'  ──►  MaterialDrill        (expenses table)
                              └─ view = 'periods'   ──►  BillingPeriodsDrill  (projects/months table)
```

### As a Mermaid diagram

```mermaid
flowchart TD
    A[PortalApp root] -->|no folder| B[FoldersGrid<br/>project picker]
    A -->|folder selected| C[PageHead<br/>switcher · period · back]

    B -->|onPickFolder| C

    C --> D{view}
    D -->|dashboard default| E[Dashboard]
    D -->|labor| F[LaborDrill<br/>payroll table]
    D -->|material| G[MaterialDrill<br/>expenses table]
    D -->|periods| H[BillingPeriodsDrill<br/>months table]

    E --> E1[ProjectLedger<br/>contract · cost · profit]
    E --> E2[NeedsAction<br/>things to do]
    E --> E3[CostBudget<br/>three costs + budgets]
    E --> E5[BillingBudgets<br/>per-billing table · owner]
    E --> E4[OtherPages<br/>boxes to the other pages]
    E4 --> E6[RecentEntries]

    E3 -->|See labor| F
    E3 -->|See materials| G
    E5 -->|Manage billings| H
```

---

## 3. Dashboard contents

Redesigned 2026-09-22 (design 1A, "one story, top to bottom"). The Gross Profit
banner, the four-card project snapshot, the three cost cards and the allocation
rollup all stated the same pesos; they were merged so each figure is printed once.
Everything below the ledger was redrawn on 2026-12-24 as **Cost and budget** (spec
`superpowers/specs/2026-12-24-cost-budget-redesign-design.md`, styles `.cbg-*` in
`css/expenses-mvp.css`): plain words, one budget table, nothing that repeats the ledger.

### ProjectLedger — `js/portal-app.compiled.js`
Three numbers, then the line that qualifies them:

```
┌ Total Contract ──────┬ Actual Cost ─────────┬ Net Profit · Forecast ┐
│ ₱ contract           │ ₱ Labor+Mat+OH       │ ₱ earned − cost       │
├──────────────────────┴──────────────────────┴───────────────────────┤
│ Fund Allocated · Budget Remaining · Cover Expenses (subset of cost)  │
│ footnote: why the profit is a Forecast, or how much is Earned        │
└─────────────────────────────────────────────────────────────────────┘
```

`Net Profit` reads **· Forecast** until the accomplishment report signs work off,
and **· Earned** after. Staff get only the receipts waiting: no peso, no funding
line and, since 24 Dec 2026, no share of the contract.

**The ledger reports no billing progress at all** (removed 2026-09-22): no
"Billed to date" bar, no "Left to bill", no "Not linked" prompt, and the
component takes no `billing` prop. The Accomplishment Report is a *report* the
office raises — what has been billed against it is read in **Billing & Reports**,
and an unlinked BOQ is never presented as something this project owes. Accomplishment
data still drives the banner's **Earned vs Forecast** label; that is a money rule,
not a billing progress bar.

### The model — `pfBillingTable` in `js/project-finance.js`
One model feeds the to-do, the budget bars, the reserve and the table, so they cannot
disagree. **Every peso spent is in exactly one row**, so its total equals Actual Cost in the
ledger. `PortalApp` passes it to the owner only; `null` is what hides every budget from
everyone else.

### NeedsAction — `js/portal-app.compiled.js`
Things to do, each with the button that fixes it: receipts waiting in the Expense Inbox
(opens it) and overhead entries in no billing (→ Overhead). Owner/admin only; nothing
pending reads "All caught up", or "Nothing to do in these dates" while a date filter is on.
An unfunded billing and an unlinked BOQ are both the **normal** state and are never listed here.

### CostBudget — `js/portal-app.compiled.js`
On this page a **ring** is a share of the contract and a **bar** is a budget used.

```
┌─ Labor ──────────── (ring) ┬─ Materials ─────── (ring) ┐ ┌─ Overhead ─────── (ring) ┐
│ ₱ …                        │ ₱ …                       │ │ ₱ …                      │
│ Work pay · Government      │ Purchases · Receipt files │ │ Site costs · Support     │
│ [See labor]                │ [See materials]           │ │ [See overhead]           │
├────────────────────────────┴───────────────────────────┤ ├──────────────────────────┤
│ Labor and Materials share one budget  ₱ … left  ▓▓▓▓░  │ │ Its own budget  ₱ … left │
└────────────────────────────────────────────────────────┘ └──────────────────────────┘
  Target Margin Reserve · set aside, not for spending · compared only with a current BOQ
```

The whole box is clickable: its "See …" button's click area covers it, budget strip included (`.cbg-see::after`).

Labor and Materials answer to one Direct budget, so one bar sits under the pair and it is
never split between them. The page never compares part of the money: a date filter reads
**All Time only**, and a funded billing without a split makes it **Incomplete**. Staff and
admins get no budget strip and no reserve; **staff also get no peso and no ring** — a share
of the contract beside a peso they can see elsewhere would give them the contract value.

### BillingBudgets — `js/portal-app.compiled.js`
Owner only. Can spend · Spent · Left or over · status, one row per client billing, then what
sits in no billing (overhead, Cover, purchases) and Additional Works. Up to 760px each row
becomes a card.

### OtherPages — `js/portal-app.compiled.js`
Boxes to the pages that have no card above. **Payment Requests** and **Invoice Receipt** were
removed from Project Control altogether (owner, 25 Dec 2026).

### A billing period is not a month

The client does **not** pay monthly. Money arrives when a billing is raised and
collected, so every period is named by the billing it is — **Mobilization**,
**Downpayment**, **Progress Billing #2**, **Final Payment** — with the month it
was raised shown underneath as context only. `_pcBillingName()` and the single
`FUNDING_LBLS` table are the one place that naming lives, so the overview and
`BillingPeriodsDrill` cannot drift apart.

`monthlyBudget` is that billing's **Fund Allocated: the money actually in hand.**
When a client pays more than was requested, the owner raises it to what really
arrived; the stored 70/20/10 percentages re-split the larger base on their own,
so no envelope has to be re-entered.

A billing with no Fund Allocated or no split yet is the **normal** state — work
routinely runs ahead of collection — so it is never an item in `NeedsAction`.
`BillingBudgets` hides itself entirely until at least one billing has a split:
with none, every column but Spent reads "Not set up" / "—" / "No budget", which
is a table of blanks that only nags. It returns on its own once a split is set;
until then `OtherPages` has a **Billings** box.

### RecentEntries — `js/portal-app.compiled.js`
The newest 10 labor and material entries (**All / Labor / Materials**), opened under its own
box in `OtherPages`.

---

## 4. The money model

Computed in `buildProject` ([admin.html:3289](../admin.html#L3289)):

```
revenue      = folder.totalBudget
allocated    = Σ childMonths.monthlyBudget       (client-funded periods only)
labor        = direct + (liability − liabilityIndirect)
material     = Σ expenses.amount
overhead     = indirect + liabilityIndirect + overhead_expenses
spent        = labor + material + overhead       (_projSpent)
earned       = % complete × contract             (from the BOQ accomplishment report)
Net Profit   = earned − spent                    (_projMargin)
```

With no accomplishment data `earned` falls back to the full contract, and the
figure must be labelled **Forecast**, never Earned. Indirect labor is overhead,
not labor — counted once, never both. See `CLAUDE.md` § Money invariants.

### Folder health badge — [admin.html:3348](../admin.html#L3348)

```
remaining% = (allocated − spent) / allocated × 100

  ≤ 0   →  OVER       (red)
  < 10  →  CRITICAL   (red)
  < 20  →  WARNING    (amber)
  else  →  HEALTHY    (green)
```

---

## 5. Notes / design rules

- **Contract Revenue** and **Net Profit** are *numbers* (the ProjectLedger strip), **not** modules.
  Only **Labor**, **Material**, and **Billing Periods** are full modules (own table + list + add/edit/delete).
- The Material card's **"Files Attached `x / y`"** counter counts only the 4 supporting-document
  fields (`poImageUrl`, `deliveryReceiptUrl`, `supplierInvoiceUrl`, `paymentReceiptUrl`);
  `y = transactions × 4`. General **receipt** images (`receiptImages` / `receiptURL`) are tracked
  separately and do **not** count toward this number.
- Clicking a **MaterialDrill** row opens a lightbox with that entry's attached images
  (receipts first, then any PO/DR/SI/PR documents).

---

## Component index (file map)

| Component | Location |
|-----------|----------|
| `PortalApp` (root) | [admin.html:4066](../admin.html#L4066) |
| `buildProject` | [admin.html:3289](../admin.html#L3289) |
| `FoldersGrid` | [admin.html:3356](../admin.html#L3356) |
| `PageHead` | [admin.html:3440](../admin.html#L3440) |
| `ProjectLedger` | `js/portal-app.compiled.js` |
| `NeedsAction` | `js/portal-app.compiled.js` |
| `CostBudget` · `BillingBudgets` | `js/portal-app.compiled.js` (model `pfBillingTable` in `js/project-finance.js`, styles `.cbg-*` in `css/expenses-mvp.css`) |
| `KPIStrip` (staff cover banner) | `js/portal-app.compiled.js` |
| `OtherPages` (boxes to the other pages) | `js/portal-app.compiled.js` |
| `BillingPeriodsDrill` | [admin.html:3642](../admin.html#L3642) |
| `RecentEntries` | `js/portal-app.compiled.js` |
| `LaborDrill` | `js/portal-app.compiled.js` (styles `.lbr-*` in `css/expenses-mvp.css`) |
| `MaterialDrill` | [admin.html:3964](../admin.html#L3964) |
