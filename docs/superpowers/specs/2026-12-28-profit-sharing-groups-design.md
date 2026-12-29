# Profit Sharing groups: tick several projects, see one total

**Date:** 28 Dec 2026 · **Status:** layout (Option A) and this plan approved by the owner 28 Dec 2026
("Yes, build it"); built the same day. Migration 0151 is live and equals the file
(checked read-only 28 Dec 2026). The web files are not pushed yet.
**Prototype (made-up data, throwaway):** https://claude.ai/artifact/35gzdV1ZeShrNAkxnXUSN4 ("Option A" and "Option A on a phone").
Builds on `2026-10-18-pm-profit-sharing-mvp-terms.md` (0098) and `2026-10-31-pm-sharing-personal-items-design.md` (0110).

## 1. Why

The owner wants to choose which projects to look at together in Project Management → Profit Sharing, and see their
sharing as one group. Today the page can only narrow the list by partner, date or search, so a hand-picked set has no
total. The owner has not said more about the reason.

## 2. Goals, non-goals, anti-goals

**Goals**
- Tick any set of projects, completed or not (section 11), and see one combined total at once.
- Save the set with a name and open it again later.
- Print, PDF and CSV of only that group.

**Non-goals**
- No new way to calculate a share. No split for a group: each project keeps its own.
- Not a payout, bill, invoice or amount owed. Outside the money model, like the rest of Profit Sharing.
- Nothing for partners, clients, staff or WorkMate.
- The All projects tab stays completed projects only.

**Anti-goals (a failure even if it works)**
- A group's total differs from adding up the same projects on the All projects tab.
- A saved group shows only part of its total because of a search, a partner filter or the year picked.
- A project drops out of a saved group and nothing on the screen says so.

## 3. What the owner decided

| Date | Decision |
|---|---|
| 28 Dec 2026 | Tick several projects and group them; prototype first |
| 28 Dec 2026 | Option A: a Groups tab, tick list on the left, group total on the right |
| 28 Dec 2026 | "Yes, build it": this plan as written |
| 28 Dec 2026 | "I can select all projects even not completed": section 11 |

## 4. Approaches

**Layout**
1. **A Groups tab: list left, total right (chosen by the owner).** Today's page stays as it is; there is room for how the
   total was worked out.
2. *Checkboxes in today's list with a bar at the bottom.* One page fewer, but less room, and it changes today's page.

**Where a saved group is kept**
1. **In the database (proposed).** Seen on every computer and phone the owner signs in on. Needs one migration.
2. *In the browser.* No migration, but the groups exist on one computer only and vanish when its data is cleared.
3. *Not saved, tick only.* Simplest, but the same set has to be ticked again each time, and the prototype has saving.

## 5. The screen

Two tabs under the title: **All projects** (today's page, unchanged) and **Groups**. The page opens on All projects.

**Top row:** the saved groups as buttons with their project count, then **+ New group**.

**Left, the tick list:** search, partner filter, "tick all shown", then project (name · address, client, completion date),
partner, left to share, split, status. Clicking the project name ticks it.
- Search and the partner filter only change what is listed. They never untick anything and never change the total.
- The year button does the same: the list shows projects completed in the year picked, those not completed, **plus every ticked project**.
  The line "N more projects are in other years" shows as it does today.

**Right, the group:** name and Save; Left to share; the bar with Your share and Partners' share; Client paid, Project
costs, Warranty reserve; the projects in the group with ✕ to take one out; share by partner (when there is more than one);
notes; Print, PDF, CSV; Remove this group. With nothing ticked it says "No projects picked".

**Notes** appear for a project that is not counted yet, lost money, or whose client still owes.

**Phone:** tick list first, a green bar at the bottom with the total, then "See group total" opens the right side as its
own page. Same markup restacked with CSS where possible.

**Unsaved changes:** a group with changes not saved yet says "Not saved yet". Opening another group, starting a new one or
leaving the tab with a typed name or changed ticks asks first.

## 6. The rules

- **The total is `PMShare.combine()` over the ticked projects**, the function today's page uses, on the same loaded
  figures. The percentage uses the same `shareSplit` rule, so a loss can still read "No positive amount to share".
- Personal items (0110) come off that person's share after the split, as today.
- A project "Not counted yet" can be ticked. It is listed in the group and stays out of the total, as today.
- A project can be in any number of groups. A group holds 1 to 200 projects.
- A name is 1 to 60 characters. Two groups cannot share a name (capital letters do not matter).
- **A saved group stores only its name and which projects are in it, never an amount.** Its figures are worked out each
  time it is opened, so they follow later payments, costs and split changes.
- A saved project that is no longer on the page (deleted) is not in the total. The
  group says "1 project in this group is no longer in the list. Saving the group takes it out."
- **Remove this group** asks first. It removes the group only; the projects are not touched. The row is kept, marked removed.

**Who**
- Main owner: everything.
- Other owner accounts (such as `admin-pm@`): tick, open saved groups, print. No Save or Remove.
- Staff, workers, partners, clients: nothing, as today.

## 7. Database (next free number when built; 0151 today)

`pm_sharing_groups`: `id` uuid PK (made by the browser, so a retry saves once), `company_owner_id`, `name`,
`project_ids uuid[]`, `version`, `created_by/at`, `updated_by/at`, `removed_by/at` (null = live). Unique on company +
`lower(name)` while not removed. RLS on, no policies, privileges revoked. **No amount column.**

| Function | Who | Does |
|---|---|---|
| `pm_sg_list()` | `pm_owner_company()` | The live groups of the caller's company |
| `pm_sg_save(p_id, p_expected_version, p_name, p_project_ids)` | `pm_main_owner_id()` | Creates (version 0) or changes a group. Every project must be linked to this company (`PROJECT_UNMAPPED`, `WRONG_COMPANY`); duplicates are dropped. The same save sent twice returns the first result |
| `pm_sg_remove(p_id, p_expected_version)` | `pm_main_owner_id()` | Marks it removed |

Refusals: `NAME_REQUIRED`, `NAME_TOO_LONG`, `NAME_TAKEN`, `NO_PROJECTS`, `TOO_MANY_PROJECTS`, `GROUP_CHANGED`
(someone else saved it), `NOT_FOUND`. `pm_sharing_read` and every 0098 / 0110 function stay untouched.

If the migration is not applied yet, the tab still ticks, totals and prints, and Save says groups cannot be saved yet.
Any other failure to load the groups shows an error with Retry, never an empty list.

## 8. What the build touches

| File | Change |
|---|---|
| `supabase/migrations/0151_pm_sharing_groups.sql` | Section 7 |
| `js/pm-sharing-groups.js` (new) | The Groups tab; the only file that calls `pm_sg_*` |
| `js/pm-sharing-dashboard.js` | The two tabs; print, PDF and CSV take either the page or a group from the one model |
| `js/pm-sharing.js` | No change: the refusals' plain words are in the groups file, like the personal items' |
| `css/pm-admin.css` | The tab's styles, at the office sizes (14/13 px text, 36 to 44 px boxes) |
| `admin.html` | One script tag and new version numbers |
| `docs/DATABASE_SCHEMA.md`, `docs/ARCHITECTURE.md`, `CLAUDE.md` | The table, the module, one rule line |

No change to the menu, `switchView`, the client and partner portals, WorkMate or any money function.
**Print, PDF and CSV** are today's documents with the group's name in place of the filter lines (Completed, Partners,
Search). A group's name is printed only while the ticks are the saved ones; any other set prints as "Picked projects". The
figures come from the ticks on the screen, saved or not.

## 9. Checks before it counts as done

- `tests/pm-sharing-groups.test.js`: a group's total equals `combine()` of the same rows; search, partner and year never
  change it; not counted, loss, personal items and a missing project; save, retry, name taken, changed by someone else;
  staff see nothing; other owner accounts get no Save; names are escaped; print, PDF and CSV hold only the group.
- `tests/money-math.test.js`: no money function reads a group.
- `supabase/tests/pm_sharing_groups.pglite.mjs`: who may read and write, every refusal, the retry, another company's project.
- `npm test` and the SQL suite green, then a signed-in look by the owner on a computer and a phone.

**Order to go live:** apply the migration, check it on the live database, then push the web files. The owner commits.

## 10. Live facts when this was written (28 Dec 2026)

15 Project Management projects: **5 completed**, all linked to the company, 3 of them with a warranty record. The other
2 completed projects would read "Not counted yet". No group table or `pm_sg_` function existed on the live database then.

## 11. Projects not completed yet (added 28 Dec 2026, owner)

The Groups tab lists **every** project linked to the company. The All projects tab, its totals and its paper do not change.

- **Same figures as the project's own Overview** (`PMShare.project`): client paid so far - costs so far - a warranty reserve
  estimated at 5% of what is left (never below 0), then the project's own split. No new rule and no database change:
  0151 already takes any linked project.
- **They count in the group's total, and that is always said:** the count ("5 projects, 2 not completed"), a note, "Not
  completed yet" under each one, and a line on the paper.
- **Words:** status "Not completed" or "Terminated". A minus is "Minus so far", never "Loss", because the client may still
  pay. In a total that holds one, "loss" becomes "shortfall".
- **Paper:** paid money is printed as "Project Contract" for a completed project (owner, 20 Dec 2026). That is not true
  while the client is still paying, so one not completed reads **"Paid so far"** and **"Net so far"**, and the totals of a
  group that holds one read "Client paid", "Total paid" and "Net so far". Completed projects only = word for word as before.
- **A third box, Completed or not,** lists only one kind, so "tick all shown" can still mean all completed projects.
- When the project is completed later it stays in its groups, and its recorded reserve replaces the estimate.

Live on 28 Dec 2026: 10 projects not completed, 5 of them with costs above what the client has paid so far.
