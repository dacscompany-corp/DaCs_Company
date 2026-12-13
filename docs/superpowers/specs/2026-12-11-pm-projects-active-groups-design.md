# Project Management › Projects — sort by last work day, fold idle and finished projects

Short design (small change). 11 Dec 2026.

## Why

The Projects grid is sorted alphabetically by client name (`_pmLoadProjects` in `js/pm-admin.js`).
Nearly every card is "Vincent Cruz", so the order reads as random, and finished projects sit
mixed in with running ones (only greyed). The owner wants the projects being worked on **now**
at the top, and finished projects plus projects idle for more than a month out of the way.

## Decided with the owner

- **Active is measured by the last work day**: the latest daily bill date
  (`weekly_bills.week_ending_date`, one row per day) for the project. A project with no bills
  yet counts from the day it was created (`construction_projects.created_at`). Payments, receipts
  sent in, and the date a bill was *typed in* do **not** count — a late entry does not revive an
  idle job.
- **More than a month = more than 30 days** since the last work day (Manila date).
- Three groups:
  1. **Active** — not closed out, last work day within 30 days. Full cards, **newest last work
     day first**.
  2. **Not active** — not closed out, last work day more than 30 days ago. **Folded** bar.
  3. **Completed** — closed out (`status` `completed` or `terminated`). **Folded** bar.
- An idle project that gets a new daily bill moves back to Active by itself. Nothing is switched
  by hand.

## Approach

Read every project's daily bill dates in **one narrow read** in the browser
(`sbClient.from('weekly_bills').select('project_id, week_ending_date')`, paged so it is never cut
at the 1,000-row page limit), take the latest per project, then sort and group on screen. It runs
beside the grid's existing reads (`Promise.all`), so it adds no wait.

Not chosen: a stored "last work day" column kept by a database trigger — needs a migration and a
back-fill for a figure the browser can work out from data it can already read. One read per card
— the grid was just fixed (11 Dec) for exactly that kind of per-card request queue.

## How it looks

```
Active · 7                                   newest work first
[card] [card] [card] [card]
[card] [card] [card]
   each card: "Last work: 10 Dec"  (no bills: "No work yet · added 14 Nov")

▸ Not active · 2   no work in 30+ days        (click to open)
▸ Completed · 3                               (click to open)
```

Opened groups show the same cards as today (closed-out cards keep their dimmed look and finish
mark), with Open / Edit / Delete / partner agreement unchanged.

## Constraints

- **Display only.** Grouping never writes `status`, `terminated_at` or anything else. `status`
  drives the warranty reserve and PM sharing; this must not touch it.
- No pesos are added, so staff hiding is unaffected. No migration, no new column.
- The live "to encode" receipt marks (`_pmApplyInboxCounts`) must keep updating cards inside a
  folded group.
- The deep link `pmOpenProjectById` and `pmOpenProject` keep working for every group.
- Dates are built from local parts, never `toISOString().slice(0,10)` (PH is UTC+8).
- If the bill-date read fails, the grid still shows: every project falls back to its created date
  and a console warning is logged.

## Calls I made (owner can overrule)

- **Terminated projects go in the Completed group** (they keep their red Terminated mark). The bar
  reads "Completed" while every closed-out project there is completed.
- **Order inside groups:** Not active — newest last work day first; Completed — most recently
  closed first (`terminated_at`), then by last work day.
- **Fold state is remembered per browser** (localStorage); both start folded.
- **A folded bar shows the receipts waiting to be encoded** inside it ("1 to encode"), so a hidden
  card's to-do is not missed.
- **A bill dated in the future** counts as the last work day as entered (the project stays
  Active); it is not clamped to today.
- Each card gets one quiet line, "Last work: 10 Dec", so the order explains itself.

## Left to the builder

CSS for the group headers and bars (follow the v5 office look and Project Control's
`pcf-done` strip), test extraction markers, and the exact markup.

## Tests

A new `tests/pm-projects-groups.test.js` that extracts the grouping function and checks: the
30-day edge (30 days = Active, 31 = Not active), the created-date fallback, closed-out projects
always in Completed whatever their bills, newest-first order, a failed read falling back, and
that the code never writes a project. `tests/pm-projects-load.test.js` (one partner read for the
grid) keeps passing.

## Redesign (owner approved, 11 Dec 2026)

Later the same day the owner approved a redesign of the whole screen (Claude design canvas
"Construction Projects redesign"), aimed at staff who are not technical. The grouping rules
above are unchanged; only how the groups are shown changed.

- **Filter buttons replace the two folded bars:** Active · No work in 30 days · Completed · All,
  each with its count. The page opens on Active. A group with no projects gets no button, and
  with only Active projects there are no buttons at all. The pick lasts for the page visit
  (`_pmGridView`), not across reloads; `pm_projects_fold` is no longer read.
- **Search box:** project name, client and place. It searches **all** projects whatever filter
  is picked, and says "N found for “…” in all projects", with Clear search when nothing matches.
- Every card is always in the page; a filter or search only sets `hidden`, so the live
  "to encode" marks keep reaching every card. A hidden group's receipts show on its button.
- **Cards lead with the project name**, then place and client (nearly every client is the same
  person). A status in plain words: Working (≤ 14 days, green), Quiet (15–30 days, amber),
  Not started · added …, No work since …, Completed / Terminated · closed … . Budgets show without
  centavos when whole; no budget offers "+ Add budget" (the edit form). Progress reads "N% done".
- **Edit and Delete moved into a ⋯ menu** (Delete still asks to confirm), so they are not one
  slip away from Open project.
- **Summary row** for Active projects: count, worked on this week (since Monday), budget total
  (**not shown to staff**), and how many things need a look.
- **"Things that need a look"**: Active projects with no budget, with no work since they were
  added, and with no work for more than 2 weeks. **Starts closed** (owner, same evening): one line, "3 things
  need a look", that opens on tap (a `<details>`); no box at all when there is nothing.
- Header: today's date, "Payment QR codes" (was QR Settings), "New project" (was Add Project).

Display only, as before: nothing in it writes a project or its status. Tests:
`tests/pm-projects-groups.test.js` §D; wording also in `pm-projects-load` and `pm-payment-section`.
