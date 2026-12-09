# OJT accounts and the Office place — design

Date: 3 Dec 2026 · Status: **APPROVED by the owner, 3 Dec 2026** (review questions answered 3 Dec) · Repos:
Dacs Web, Dacs WorkMate

## 1. Why

Two OJT interns joined: **Helcian Amzi Miranda (W-0029)** and **Cherica Tubino (W-0031)**, both created on
3 Dec 2026 as **Worker** accounts with position "OJT". They work in the **back office only**. Their jobs are:

- **attendance**, meaning both
  - looking at the crew's attendance on the office website (Today on site, Hours report, Weekly reports), and
  - **clocking themselves in and out** (their OJT hours), at the office, not at a site;
- **recording purchases** in **Project Control → Add Expense**, and **Overhead** entries (owner, 3 Dec).

Today the system cannot do this with one account. Workers can Time In/Out but cannot sign in to the office
website (`ADMIN_ROLES = ['owner','staff']`). Staff can use the website, but the server refuses their Time In/Out
(`attendance_time_in` / `attendance_time_out` require role `worker` or `teamLeader`). WorkMate gives office
accounts only the buying screens (`BuyerReady`, "never attendance"). There is also **no place to clock in at the
office**. The Time In list holds only Project Control folders and Project Management projects.

The owner's driving concern for clock-in is **"so that they cannot cheat"**: interns must be at the office to
clock in, and must not be able to change their own hours.

## 2. Approaches considered

| | Approach | Trade-off | Picked |
|---|---|---|---|
| 1 | **Two accounts per intern.** The Worker account they already have (phone, Time In/Out) plus a new Staff account (office website). | Two sign-ins each. Every existing rule for everyone else stays as it is. | **Yes** (owner, 3 Dec) |
| 2 | One Staff account with a "clocks in" switch. | One sign-in, but it changes the Time In check, WorkMate start-up and every attendance screen for a temporary need. | No |
| 3 | Let Worker accounts into the website. | The website's security assumes "office = owner/staff". Dozens of server checks would change. | Dropped |

For **where interns clock in**, three options were weighed:

| | Option | Trade-off | Picked |
|---|---|---|---|
| a | "DAC's Office" as a Project Control folder | Works today, but it puts a fake project in Project Control. The owner does not want that. | No |
| b | **A real Office place, not a project**, with a location fence | Several days of work. It touches the attendance code the crew uses daily. | **Yes** (owner, 3 Dec) |
| c | Interns pick the site they support | No work, but office hours would count as site work in reports. | No |

## 3. Goals

1. **An "OJT" switch per account**, set by the **main owner** in Users → Navigator (beside the Buyer switch).
2. **An Office place.** It is added in Attendance → Sites & schedule, with a name, a **location fence**
   (required), working days and a start time, like a site. It is never a project and never appears in
   Project Control, Project Management, money totals, prints or CSV.
3. **An OJT Worker account on the phone:**
   - its Time In list shows **Office places only**;
   - the app shows only **Home (Time In/Out), History and Profile**. My Work, Requests, Meeting notes,
     New request, My tools, My agreements and Team scopes are hidden.
4. **The Office fence is strict** (owner, 3 Dec). See §6.
5. **The crew never sees an Office place** in their Time In list.
6. **The server enforces the place rule:** an OJT account may Time In/Out only at an Office place, and a
   non-OJT account never at one. *(Designer's call, accepted with the design.)*
7. **Reports:** office hours show in Today on site, Workers, Hours report and Weekly reports, labelled as the
   Office, never as a project.
8. **Weekly bonus:** OJT accounts are **left out** (owner, 3 Dec). They are never evaluated and never shown.
9. **An OJT Staff account on the website** sees only:
   - **Project Control: Materials (the list plus Add/Edit Expense) and Overhead** (owner, 3 Dec). Labor,
     Budget Overview, Payment Requests, Invoice Receipt, Accomplishment / BOQ, Reports, Client Accounts and
     Reimbursement are all hidden. Overhead includes its indirect-labor pay rows (coordinators, supervision).
     The owner chose to keep Overhead knowing this.
   - **Attendance, view-only** (owner, 3 Dec): Today on site, Workers, Hours report and Weekly reports.
   - **Stock and Tools are hidden** (owner, 3 Dec).
10. **The interns' office accounts cannot change attendance, and the server refuses it** (owner, 3 Dec). See §6.

## 4. Non-goals

- No change for anyone who isn't marked OJT. The crew's phone, Time In list, fence rules and bonus behave exactly
  as today.
- No pay, allowance or money of any kind for OJT hours. Nothing here touches Spent / Earned / Profit.
- No clocking in for Staff or Owner accounts. Interns clock in with their Worker account.
- No general "turn any feature on/off per worker" system. The OJT switch is the only new control.
- No removal of interns from office pickers (Requests → Teams, Work Plan assignment, Linked Labor). The office
  simply doesn't add them.
- **No new Attendance Terms.** Interns accept the crew's current Terms (`2026-09-v3`) as they are (owner,
  3 Dec). The owner will tell them in person that the weekly reward doesn't apply to OJT.
- No change to the old Attendance app, `attendance-signin`, or the `profiles` columns that app reads (CLAUDE.md:
  the old app cannot be updated).

## 5. Anti-goals (failure even if it "works")

- **The crew's daily Time In breaks or slows down.** It is the most-used path in the system.
- **An older WorkMate build receives an Office row and crashes or breaks its site list.** The app's
  `ProjectSystem` enum knows only `pc` / `pm` today.
- An Office place shows up in Project Control, Project Management, money totals, prints or CSV.
- An intern sees **Labor** pay (the crew's payroll), contract, profit, budgets or any peso amount outside
  Materials and Overhead.
- **An intern can clock in from somewhere other than the office**, for example with airplane mode at home.
- **An intern can change their own hours**, or the Office fence or schedule, from either account.
- The OJT switch can be turned on or off by the intern themself. **`profiles.allowed_modules` must not be the
  switch**, because any account can edit its own list (spec finding F5, recorded in 0098).

## 6. Decided details (as decided)

**The OJT switch**
- It lives outside `profiles` (a new table or a guarded column; builder's choice). The main owner sets it through
  one server function, which checks the role is owner, `owner_id` is null and the account is active, and
  **never** reads `allowed_modules`. Every change is logged, append-only. The account reads its own state; office
  accounts read their company's list.
- One switch drives everything, by role:
  - **Worker / Team Leader with OJT on:** Office-only Time In list, attendance-only phone, no Weekly bonus.
  - **Staff with OJT on:** the website narrowing in Goal 9, and the server refusals below. No `allowed_modules`
    SQL is needed.
- **The website narrowing is on-screen** (as for all staff hiding). **The attendance write block is
  server-side** (below).

**Office places**
- A company can have one or more (DAC's has one today). A fence is **required**. Radius limits are the same as
  sites (10–5000 m).
- Owner and non-OJT staff create and edit them, as they do sites today.
- **Strict fence** (owner, 3 Dec). The server accepts an Office Time In/Out only when it can place the phone
  inside the fence:
  - outside the radius is **refused, even if the phone was offline**. Sites accept that with a flag after
    3 minutes offline; the Office does not;
  - no location fix, or a fix too inaccurate to place inside the fence, is **refused**;
  - fake GPS and location switched off are refused, as on sites;
  - a Time In queued offline with a good fix inside the fence is still **accepted** when it arrives, because GPS
    works without signal;
  - a queued one that is refused tells the intern once the phone reconnects, in plain words, so they can try
    again from inside the office.
- **Time Out at the Office** is unchanged from sites: 3–6 work photos and the 15-character note (0119). The
  photos serve as proof of the interns' office work.

**View-only attendance for OJT Staff (server-enforced)**
- The server refuses every attendance write from an OJT Staff account:
  - direct updates to `attendance_records` (the `attendance_records_admin_update` policy currently allows any
    office account, via `can_access(owner_id)`, confirmed live 3 Dec);
  - closing records (`attendance_abandon`);
  - site and Office schedules, fences, closures and hide flags (`attendance_schedule_owner` allows `is_staff()`);
  - Office create/edit;
  - weekly-report duties (`att_duty_save`);
  - bonus mark-paid.
- These are all office-side paths. The crew's Time In/Out functions are not changed by this part.
- **Designer's calls:** OJT Staff do **not** see Sites & schedule, Weekly bonus or App updates. Setup and money
  are not their job, and they are left out of the bonus anyway.

**WorkMate**
- The new build starts from current `main`, which is exactly the published **0.20.0+1034**: the 1034 APK was
  built at 10:47 on 30 Nov, after the last commits at 09:57, and published 3 Dec. The owner publishes the new
  build. Nobody without the OJT switch sees any difference.

**Accounts to set up after the build**
- OJT on for W-0029 and W-0031 (their existing Worker accounts).
- Two new **Staff** accounts, created by the owner in Users → Navigator (emails are the owner's choice), then OJT
  switched on. **No Buyer switch is needed:** Add Expense works for staff without it.

**Migration number:** next free is **0129** (0128 is the highest on 3 Dec). Re-check at build time.

## 7. What the builder must cover (known touch points; grep for the rest)

**Database (one migration, 0129):**
- `project_system` is checked as `('pc','pm')` in `attendance_records` (Time In and Time Out),
  `attendance_project_config`, `attendance_project_geofence` and `attendance_project_closure`, and in the RPCs
  `attendance_time_in`, `attendance_time_out`, the schedule, fence and hide RPCs, `attendance_project_name`,
  `attendance_projects_for_worker` and `attendance_projects_for_admin`.
- The fence rule: `attendance_location_refuses` (0069) and the 0078 offline / trusted-time handling. It needs a
  strict branch for Office places; the site rules stay exactly as they are.
- Weekly bonus: `attendance_evaluate_week` (0066/0067/0078) picks `role in ('worker','teamLeader')`. It must skip
  OJT.
- Weekly reports: 0120/0121 group work entries by the Time Out project's system and id. Office must group as
  its own place.
- The OJT Staff refusals listed in §6.
- Requests, Work Readiness and other `project_system` uses outside attendance are **not** in scope.

**Website (Dacs Web):**
- `js/attendance-admin.js`: Today on site, Workers, Sites & schedule (adding an Office, its fence and
  schedule), Hours report, and the view-only state for OJT Staff.
- `js/weekly-report-data.js`, `weekly-report-admin.js`, `weekly-report-print.js`: Office as a place, and no duty
  editing for OJT Staff.
- `js/user-navigator.js`: the OJT switch, main owner only, like the Buyer switch.
- `js/admin.js`: the OJT Staff narrowing (`_visibleNav`, the Stock/Tools tabs, `focusAllowedViews` /
  `_FOCUS_SUBVIEWS`, and the `switchView` guard in `admin.html`).
- `js/portal-app.compiled.js` (Labor, Budget Overview, Accomplishment and the other hidden Project Control parts),
  `js/overhead-module.js`, `js/payment-requests.js`, `js/invoice-module.js`. **Edit `portal-app.compiled.js`
  directly. Never run `npm run build`.**
- Tests: `npm test`. `tests/project-control-staff.test.js` fences the staff sides; add OJT cases.
  `docs/DATABASE_SCHEMA.md` and `docs/ARCHITECTURE.md` must be updated too.

**Phone (Dacs WorkMate):**
- The `ProjectSystem` enum (`lib/attendance/domain/attendance_record.dart`), plus the local database, remote,
  repository, submission request and time-flow controller that carry it.
- `lib/ui/home_shell.dart`: hide modules for OJT. It already closes up when a module's services are null.
- How the app learns "OJT", including on an offline launch.
- The words shown when a strict Office refusal arrives after reconnecting.

## 8. Left to the builder

- Table and column shapes: how an Office is stored next to `pc` / `pm`, and where the OJT switch lives.
- **How to keep Office rows away from older builds**, for example by returning them only to WorkMate builds at
  or above the new version (`x-dacs-app-version`) or by a minimum version for OJT accounts. The anti-goal above
  is the requirement.
- The accuracy threshold for "too inaccurate to place inside the fence".
- The OJT state on the phone when offline at first launch.
- Whether Office places support closures (holidays) like sites.
- The OJT Staff landing screen in Project Control, now that Budget Overview is hidden.
- Exact words on screen, kept plain and in the style of the existing Attendance screens.
- Test and pilot plan. It must include a **crew Time In regression check** (site fence rules unchanged) on a
  test phone before publishing, and a strict-Office check: inside, outside, offline outside, and no fix.
