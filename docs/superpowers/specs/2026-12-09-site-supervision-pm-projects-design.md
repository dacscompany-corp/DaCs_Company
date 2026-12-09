# Site supervision: Project Management projects in the site list (0133) — short design

Status: approved by the owner, 9 Dec 2026 ("approve"). Owner chose option A, 9 Dec 2026.

## Why

The owner wants Project Management projects to be supervised like Project Control projects. They
never appear today: the site list (`sr_company_sites`, 0130) takes a Project Management project only
when its status is **Active**, and on 9 Dec 2026 none of the 12 is (7 Pending Agreement, 2 Ready to
Start, 3 Completed). So "Assign a site…" on Daily Reports › Supervisors shows Project Control only.

## Approaches considered

- **A. Every Project Management project that is not finished** — Pending Agreement, Ready to Start,
  Active, On Hold (and a blank status, as today). Leaves out Completed and Terminated. Same idea as
  Project Control, where every main project not marked complete is listed. **Chosen by the owner.**
- B. Only Ready to Start, Active, On Hold — leaves out projects whose agreement is not signed yet.
- C. Keep Active only, and the owner changes each project's status first — no code change.

A wider list costs nothing: a project with no supervisor is never expected to report and is never late.

## What changes

1. **Migration 0133** redefines `sr_company_sites(p_owner)` only. The Project Control half is unchanged.
   The Project Management half takes `coalesce(c.status, 'active') not in ('completed', 'terminated')`
   instead of `= 'active'`. Same owner rule as today (`owner_id` = the company, or null), same name rule.
   Grants unchanged (internal, no grant).
2. Nothing else on the server changes. Assigning, the supervisor's phone, the president's page,
   reminders, the 6 PM summary, report emails and the photo folder (`siteReports/<company>/pm/<project>/`)
   all read the site list or the `pc`/`pm` system already.
3. **Office screen** (`js/daily-reports-admin.js`): the "Assign a site…" list and the History site
   filter are split into two groups, **Project Control** and **Project Management** (`<optgroup>`), because
   a name can exist in both (today: "Christmas Tree Installation").
4. When a Project Management project later becomes Completed or Terminated it drops off the list by
   itself, exactly like a completed Project Control project: its assignment reads as "site removed" and
   its past reports stay.

## Not changing

- Project Management statuses, screens or data. Nothing is written to `construction_projects`.
- Which projects get a supervisor: still chosen by the main owner, one project at a time.
- Money: nothing here reads or writes a peso (outside the money model, like all of 0130–0132).
- Attendance. Attendance still lists Active Project Management projects only (the Time In pickers,
  0072 / 0129), so workers cannot time in to a Pending Agreement, Ready to Start or On Hold project.
  Such a site's report form and the office board show nobody timed in until the project is Active;
  the supervisor can still pick tomorrow's crew by name. Widening attendance the same way would be a
  separate, owner-approved change (found by the final review, 9 Dec 2026).

## Tests

- PGlite (`supabase/tests/sr_daily_report.pglite.mjs`): a Project Management project with each status —
  pending_agreement, ready, active, on-hold, null are listed and can be assigned; completed and terminated
  are not listed and cannot be assigned; an assigned one that becomes completed drops off.
- Office (`tests/site-report.test.js`): both lists group by system, and a name in both systems shows
  once under each group.
- `tests/money-math.test.js` §AC: 0133 writes no money table.

## Builder's calls (mine, not the owner's)

- On-hold projects are included: work paused, not finished, and the owner can remove the supervisor.
- The status is compared lower-cased and trimmed, so a "Completed " typed by hand still counts as finished.
- Today's report cards keep showing the plain project name (no system tag); a clash only matters if both
  same-named projects have a supervisor.
- Docs: migrations README (0133, next 0134), `DATABASE_SCHEMA.md`, a pointer in the 0130 design.
