# Cost and budget redesign — plain words, one meaning per bar

**Date:** 24 Dec 2026 · **Status:** approved by the owner ("Build it"), 24 Dec 2026.
**Mockup:** Design canvas, computer and phone (https://claude.ai/artifact/CzmPBM86LqWt4mNkwy2cUM).
**Screen:** Project Control › a project's first page, from *Cost and budget* down. The profit box above it does not change.

## 1. Why

The page draws two kinds of bars for one cost (share of the contract, and budget used), so Overhead reads 17.7% and 98% at once. The to-do is
at the very bottom. The billing table shows "872%" and does not add up to the total spent.

**Goal:** someone who is not techy sees where the money went, whether it still fits the budget, and what to do next, without training.

## 2. Goals, non-goals, anti-goals

**Goals**, top to bottom
1. **Things to do**, each with the button that fixes it.
2. **Where the money went:** Labor, Materials, Overhead. The **ring** is the share of the contract; the **bar** is the budget used. Then one
   row for the Target Margin Reserve.
3. **Budget of each billing:** oldest first, "₱ 347,297 over" instead of 872%, and every peso spent is in a row.
4. **Other pages for this project:** Recent entries, Additional Works, Accomplishment (BOQ). Payment Requests and Invoices leave this page
   (still in the Project Control menu).
5. **Expense Inbox**, exactly as it looks today.

**Non-goals:** no change to any money rule, saved record, print, CSV or server call. No new field, column or migration. The Labor, Materials,
Overhead and Billing Periods screens stay as they are, except one staff-only box (§6).

**Anti-goals**
- Nothing here repeats the profit box: no Spent / Left to spend summary, and the profit estimate's amount is not printed again.
- Staff never see a peso, a budget, or anything that lets them work out the contract value.
- A budget is never called good or bad when part of it is missing or the dates do not match.
- The Target Margin Reserve is never called Profit.

## 3. Approaches

1. **Rebuild the page's parts in place (chosen).** The parts stay in `js/portal-app.compiled.js`; the billing table's arithmetic becomes one
   function in `js/project-finance.js` that tests can run alone.
2. *New colors on the old layout.* Quicker, but it cannot move the to-do up or add the missing rows.
3. *A new file for the page.* Tidier, but the page shares many small helpers with its neighbors; they would have to be split first.

## 4. How the figures read

| Figure | Rule |
|---|---|
| Labor, Materials, Overhead | the same totals as today, Additional Works included, in whole pesos |
| Ring | that cost ÷ contract. No contract value set = no ring. Over 100% = full ring, true percent inside |
| Budget bar | spent ÷ budget. Labor and Materials share one bar, Overhead has its own |
| Left or over | budget − spent, in words: "₱ 540 left", "₱ 347,297 over" |
| Total (billing table) | equals **Actual Cost** in the profit box. Shown rows can differ from it by a peso or two of rounding |

**Status words** (limits unchanged): On track, green · Getting close, from 80%, amber · Almost used up, from 90%, amber (red before) ·
Over budget, above 100%, red. Red now means only "over".

**Rows of the billing table**

| Row | Can spend | Status |
|---|---|---|
| Each client billing, by year and month; in one month: Mobilization, Downpayment, Partial Downpayments, Progress by number, Final | its Direct + Indirect budget | as above |
| Client billing with no split, or no money received yet | Not set up yet, or ₱ 0 | No budget set |
| Overhead not in any billing · N entries | No budget | Needs a billing |
| Cover billings · N | No budget | Company paid |
| Cover purchases not in any billing · N purchases | No budget | Company paid |
| Purchases not in any billing, not marked Cover (none on live today) | No budget | Needs a billing |
| Additional Works · N | their own budgets, or No budget | as above, or blank |

A row with nothing in it is not shown; a client billing always is. A Cover purchase filed in a client billing stays in that billing's row, as
today. If all billings have one split, one sentence says so; if not, each billing's split is under its name.

**Target Margin Reserve row:** the amount, then one comparison line. No BOQ: "No BOQ progress recorded, so no comparison yet." Draft or stale
BOQ: its warnings, then "so no comparison yet." Approved and current: "₱ 14,000 ahead of plan, by the BOQ-based profit estimate" or "short of
plan".

## 5. Cases the drawing does not show

Counts are from live, 24 Dec 2026: 13 main projects have billings.

- **No billing has a split (8 of the 13).** No budget bars, reserve row or billing table, as today. The cards and rings still show, and
  Other pages gets a **Billings** box, so Billing Periods stays one tap away. Nobody is nagged to set a budget.
- **Only some billings have a split (1 of the 13).** The table shows. The budget bars read **Incomplete: N billings have no split yet**, with no
  "left" and no color, because the page would be comparing all the cost with part of the budget. Same rule as the profit box.
- **A date filter is on (This Month, and so on).** Spent follows the dates. Every budget, bar, "left / over", status and reserve comparison
  reads **All Time only**. Today the page compares one month's cost with the whole budget.
- **Things to do.** None: one green line, "All caught up" (with a date filter on: "Nothing to do in these dates. Choose All Time to check the whole project."). Receipts waiting: "Open the inbox" goes down to the Expense Inbox and opens it.
  The heading counts the things listed (it added up the receipts before). The overhead count leaves out Additional Works overhead, which has no
  billing to go into.
- **Receipts waiting for one cost:** the small receipt mark stays beside that card's name.
- **Recent entries** has no page of its own: its box opens the same list right below the boxes. Its arrow points down.
- **No BOQ yet:** the Accomplishment box says "None yet" and still opens the BOQ page.
- **Additional Works project opened by itself:** no Billings box and no billing to-do, as today.

## 6. Who sees what

| | Owner | Staff |
|---|---|---|
| Things to do, Expense Inbox | yes | no, as today |
| Cost amounts | yes | no |
| Rings (share of the contract) | yes | **no (new)** |
| Total "% of contract spent" at the top | yes | **no (new)** |
| Budgets, reserve, billing table | yes | no |
| Counts, buttons, Other pages | yes | yes, plus the **Billings** box, since they have no billing table |
| Cover status line | no | yes, as today |

Only owner and staff accounts reach this page, and OJT staff never do. The code's fallback for any other role (pesos, no budgets) stays.

**Why staff lose the percent.** Since 15 Oct 2026 staff see the pesos in the Materials and Labor lists. Those pesos ÷ this page's percent give
the contract value, which the 9 Nov 2026 decision keeps from them. Taking the rings away is not enough by itself: the staff Overhead screen
has an **"Overhead · of contract"** box, and the total percent minus that one gives the Labor and Materials share again. So that one box
goes too, for staff only. **The total percent at the top goes too** (owner, 24 Dec 2026, after the build): on a project with no
overhead it equals Labor + Materials ÷ contract, so it alone would still give the contract value.

## 7. Look

- As drawn, at the Labor screen's normal sizes: 14px text, 13px small, 36px buttons (44px on phones), 50px rings.
- The hand-drawn headings and the "?" dots go; each card has its own short line instead.
- Up to 760px wide the billing table becomes a list of cards. Nothing scrolls sideways from 320px up.
- The whole Labor, Materials and Overhead box opens its page, not only its button (owner, 24 Dec 2026). The strip Labor and Materials
  share opens the one above it on a computer; on a phone it opens nothing, because it is under both.
- Every ring and bar has its meaning in words for screen readers, and no status is told by color alone.

## 8. Files and checks

- **Change:** `js/portal-app.compiled.js` (`NeedsAction`, `CostBudget`, `BillingBudgets`, `FlowCards`, `BillingSummary`, `RecentEntries` and
  their order on the page; one staff box in `OverheadDrill`), `js/project-finance.js` (billing rows), `css/expenses-mvp.css`, the `?v=`
  numbers in `admin.html`, `docs/project-control-chart.md`. Only `admin.html` loads this screen, so the client and partner pages are untouched.
- **Remove:** styles nothing uses any more, after a search of every file.
- **New tests:** the rows add up to Actual Cost to the centavo for every case in §4 and §5; the order of billings; Incomplete; All Time only;
  what each role sees, including no share of the contract for staff on this page or in Overhead.
- **Tests changed on purpose** (`tests/billing-allocation.test.js`): old headings and labels; the ban on the words "Set aside", which the owner's
  design uses; staff seeing the share of the contract; the to-do count.
- `tests/money-math.test.js` must pass unchanged.
- **On screen:** owner and staff with made-up data, 320 to 1360 wide. A signed-in look at a real project is the owner's, because the
  sign-in check blocks the built-in browser.

## 9. Seen, not changed

The profit box's Cover Expenses leaves out payroll marked Cover (one ₱500 entry on live). Actual Cost is right. Fixing it is a separate decision.
