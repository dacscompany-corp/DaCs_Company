# Year switch: a fresh start every January

**Date:** 28 Dec 2026 · **Status:** prototype and design approved by the owner 28 Dec 2026. Release 1 built the same day;
owner looked at it signed in, "It looks right" (28 Dec 2026). Release 2 (January) not started.
**Prototype (made-up data, throwaway):** `docs/design/year-view/year-switch-prototype.html`.

## 1. Why

The owner wants every year to start as a new set: in 2027 the office screens open with no 2026 records in the way,
and 2026 can still be opened and seen in full. The owner has not said more about the reason.

## 2. Goals, non-goals, anti-goals

**Goals**
- From 1 January the office screens open on the new year by themselves.
- One year button at the top. Picking 2026 brings back everything from 2026.
- Unfinished work and money still owed come along, so nothing is forgotten.

**Non-goals**
- No archive, no second database, no locked year, no year-end closing of the books.
- No change to the client portal, the partner portal, WorkMate, `attendance.html` or the supervisor's Site Report.
- No change to how anything is calculated.

**Anti-goals (a failure even if it works)**
- A project's Spent or profit counts only part of its cost because of the year picked.
- Something still waiting or still owed disappears on 1 January.
- A record is in the system but no year shows it.

## 3. What the owner decided

| Date | Decision |
|---|---|
| 19 Dec 2026 | A project that is not finished follows into the new year with its **whole** cost and profit |
| 19 Dec 2026 | A past year stays open for late entries. It is never locked |
| 19 Dec 2026 | A year switch on the screens. Nothing in the database moves |
| 28 Dec 2026 | The prototype looks right |

Everything else here is Claude's proposal.

## 4. Approaches

1. **A year switch on the screens (chosen).** Each screen decides what to show. No record is touched.
2. *Archive 2026 and carry balances over.* Rejected: rewrites records that must never change (receipts, stock,
   contracts), breaks their links, and leaves late entries with nowhere to go.
3. *A separate system for 2027.* Rejected: open projects, contracts and accounts would have to be copied, and
   WorkMate talks to one system.

## 5. The rule

**A record shows in every year it was active.**

- A one-day record (an expense, a payroll entry, a Time In) is active in the year of **its own date**, not the day it
  was typed.
- A record with a life (a project, an advance, a request) is active from the year it started until the year it
  finished. Not finished = it shows in every year from its start.
- A record with no usable date is never hidden: it shows in every year.
- "This year" is the Manila year.

## 6. The year button

- In the top bar of `admin.html`, beside the bell, on a computer and on a phone. All screens share it.
- It lists this year and every year back to 2026, never a future one.
- Opening or reloading the page always starts on this year. Changing screens keeps the year picked.
- A tab left open over New Year moves to the new year at the next change of screen, unless a past year was picked.
- On a past year the button turns yellow and a strip says: "You're looking at 2026, a past year. You can still add or
  fix 2026 records, and they stay in 2026." with **Back to 2027**.
- On a screen the year does not affect, the button stays but is greyed: "Same in every year".
- Owner accounts, staff and focused accounts all get it. It shows no amounts, so staff hiding is unchanged.
- **The red "needs you" counts ignore the year.** They always count what is waiting now.

## 7. What each screen does

Checked against the code on 28 Dec 2026.

**Already opens empty on its own** (it opens on today, this week or this month). The button only moves its starting
date when a past year is picked:
Attendance (Today, Weekly reports, Weekly bonus) · Daily Reports · Overhead · Purchases · Petty cash Daily report.
Two edges: **Hours report** opens on the last 7 days, so in the first week of January it starts at 1 January instead;
a week that crosses New Year is shown whole, never cut.

**Needs the rule added**

| Screen | Shows in the year picked | Follows until finished |
|---|---|---|
| Project Control › Overview | Projects active in that year; Additional Works go with their parent | Until marked completed (`folders.completed_at`) |
| Project Management › Projects | Same | Until Completed or Terminated (`terminated_at`) |
| Accomplishment | The BOQs of the projects shown | With its project |
| Project Closeout, Profit Sharing, Warranty Fund | Closed, set aside or drawn in that year. **The fund's balance is always the whole balance** | A closeout still to decide; a warranty not yet released |
| Cash Advances | Given in that year | Until paid back |
| Reports (both) | The button sets the year. Their own year box goes away. **All Time stays** | – |
| Quotations | Quote date. The button replaces its own year box | Draft and Sent, until Won or Lost |
| Reimbursement | Expense date | Until reimbursed or cancelled |
| Requests › Queue | Requests received in that year | Until fully arranged or closed |
| Work Plan | Tasks and meetings of that year | Until completed or cancelled |
| Appointments, Analytics, Feedback | Date sent in | Pending appointments and feedback |
| Construction (old module) | Batch history by batch date | The current batch and open requests |

**The same in every year:** Users, Clients, Workers, Teams, Catalogue, Item history, Sites & schedule, Setup, App
updates, Materials Quotation, Scopes, Stock, Tools, Shopping list, Reconciliation, and what is left in petty cash.

**Inside a project nothing is filtered.** Labor, Materials, Billing Periods, Daily Expenses and labor contracts show
the whole project, with the date filter they already have. The project's card gets a "From 2026" tag.

*Difference from the prototype:* it had one Expenses list for all projects. The real system has none; costs live
inside each project. The nearest screen is Reports, which follows the button.

**Finished projects are not lost.** Under the 2027 grids: "Finished in 2026: 4 projects · See 2026". Search in
Project Management still looks through every year.

## 8. Late entries

With a past year picked, the date in Add Expense, Add Payroll, Overhead and Reimbursement starts at 31 December of
that year instead of today, with "You're adding to 2026. Change it to the date on the receipt." If the date typed is
in another year, a line says which year it will show in. The save itself does not change.

## 9. Safety

- **Money functions never read the year.** `_projSpent`, `_projEarned`, `_projMargin`, `_recognisedProfit` and the
  allocation functions stay as they are. A new section in `money-math.test.js` fails if the year switch appears in them.
- The full lists of projects, expenses and payroll stay loaded and whole. Only the list being **drawn** is shortened,
  never the shared arrays, because seven files read them.
- Everything goes through one new file, `js/year-view.js`: the year picked, `shownIn(start, end)`, and a "year changed"
  signal. Dates use local parts, never `toISOString()`.
- Reference numbers (RB-2026-…, AR-…) keep counting by today's date, as they do now.

## 10. Order of work

**Release 1, aimed at 1 January 2027 — no database change.** The year button; both project grids; Accomplishment;
both Reports; Overhead; Purchases; Quotations; Reimbursement; Cash Advances; Closeout, Profit Sharing and Warranty Fund;
Attendance and Daily Reports starting dates; late-entry dates.

**Release 2, in January — needs one migration.** Requests Queue, Work Plan, Appointments and Construction. Their old
records are cut off today, so 2026 could not be shown in full:
- Queue: the newest 300 closed requests.
- Work Plan: tasks completed in the last 30 days. Weekly batches: the last 35 days.
- Appointments: the newest 200.

Until Release 2 these screens work as they do today, with the button greyed. Today there are only 19 requests, 5 tasks
(all cancelled) and 7 appointments, so waiting costs little. Purchases also stops at the newest 300 in the dates picked;
shorter dates show the rest, and Release 2 lifts it.

If Release 1 is late, nothing breaks: the screens simply keep showing both years.

## 11. Before 1 January: what the owner should tidy

What is still marked open will follow into 2027. Counted on the live system, 28 Dec 2026:

- **12 of 16 Project Control projects are open. 4 of them have no expense or payroll since 28 October.** If finished,
  mark them completed **by 31 December**, or they count as finished in 2027.
- **10 of 15 Project Management projects are not closed.**
- **All 22 quotations are undecided** (20 drafts, 2 sent). **All 17 reimbursements are pending.**
- 4 payroll entries have no payment date.
- 2 closed Project Management projects have no closing date. They would show in every year until one is set.

Claude changes none of these without being asked.

## 12. How it is checked

- Unit tests of `shownIn` with a set "today": 31 Dec, 1 Jan, open and finished records, no date, 7 AM Manila on 1 Jan.
- A test per screen: 2027 empty, 2026 complete, unfinished ones in both.
- **Nothing lost:** for each list, every record appears in at least one year.
- Project totals are the same whichever year is picked.
- `npm test`, then a signed-in look as owner and as staff, on a computer and a phone.

## 13. Left to the builder

The exact place of the button on a phone, how each screen redraws, and file order in `admin.html`.
