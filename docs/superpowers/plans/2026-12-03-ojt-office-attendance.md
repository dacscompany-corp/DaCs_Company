# OJT accounts and the Office place — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** OJT interns clock in only at a fenced Office place, which is not a project, from an attendance-only phone.
Their office website accounts see view-only Attendance plus Project Control Materials and Overhead. The crew's
attendance stays exactly as it is.

**Architecture:**
- **Office place.** A new `att_offices` table. The Office becomes a third attendance "project system", `'office'`,
  next to `'pc'` / `'pm'`. Its fence lives in the existing append-only `attendance_project_geofence` (new
  `office_id` column), so fence history, the website's fence editor and the phone's fence cache all keep working.
- **OJT switch.** One main-owner switch (`ojt_accounts` plus append-only `ojt_events`, read through `ojt_is()`)
  drives everything:
  - the server's place rule and strict Office fence;
  - the Weekly bonus exclusion;
  - view-only RLS and RPC refusals for OJT office accounts;
  - website narrowing (on-screen);
  - phone narrowing.
- **Two repos:** Dacs Web (migration 0129, website) and Dacs WorkMate (Flutter, 0.21.0+1035).

**Tech Stack:** Postgres/Supabase (PGlite tests), vanilla JS (node tests, `npm test`), Flutter/Dart (`flutter test`).

**Spec:** `docs/superpowers/specs/2026-12-03-ojt-office-attendance-design.md` (approved 3 Dec 2026). Read it first;
this plan argues from it.

## Global Constraints

- **No `git commit` or `git push`.** The owner commits by hand. Leave all changes uncommitted, and never stage the
  owner's unrelated edits.
- **Never run `npm run build`.** Edit `js/portal-app.compiled.js` directly.
- **Migration file:** `supabase/migrations/0129_ojt_office_attendance.sql`. Re-check that 0129 is still the next
  free number first (0128 was the highest on 3 Dec). Idempotent, safe to re-run. **It is never applied live by the
  implementer** (Task 12 is the owner's).
- **Every redefined function starts from its LIVE body**, read with `select pg_get_functiondef('public.<name>(<args>)'::regprocedure)`
  (Supabase MCP `execute_sql`, project `hqbgduyonlbbsvjuapre`, read-only; or `npx supabase db query --linked`).
  Save each body under `supabase/tests/fixtures/live-0129/<name>.sql` before editing. Mark every change in 0129
  with `-- 0129`. The live DB has drifted from migrations before, so never start from an old migration's text.
- Error codes are exact strings, raised as `raise exception '<CODE>' using errcode = 'P0001'`:
  `NOT_MAIN_OWNER`, `OJT_ROLE_NOT_ALLOWED`, `USER_NOT_FOUND`, `OJT_VIEW_ONLY`, `NOT_ADMIN`,
  `OFFICE_NAME_REQUIRED`, `OFFICE_NAME_TAKEN`, `OFFICE_NOT_FOUND`, `PLACE_NOT_ALLOWED`, `OFFICE_LOCATION_UNSURE`.
  Existing codes are reused unchanged: `OUTSIDE_RADIUS`, `MOCK_LOCATION`, `PERMISSION_DENIED`,
  `PROJECT_GEOFENCE_UNAVAILABLE`.
- **"Main owner"** means role `owner`, `owner_id is null`, status active. **Never read `profiles.allowed_modules`
  for OJT**: any account can edit its own list.
- Crew behaviour must not change. Every crew (non-OJT) path keeps its current result, refusal codes, offline
  softening and flags.
- Outside the money model. No peso column, and nothing feeds Spent / Earned / Profit.
- Words on screen are plain and in the style of the existing Attendance screens. The phone uses `Bilingual`
  (English plus Tagalog).
- Staff hiding on the website is on-screen only (CLAUDE.md). The attendance write block is server-side.
- Dates: never `toISOString().slice(0,10)` for a local date key.
- `npm test` and `npm run test:sql` must pass in Dacs Web. `flutter analyze` and `flutter test` must pass in
  WorkMate.

## Review Focus

1. **An OJT phone on an older build (≤1034)**: it gets an empty Time In list, because `projectFromRow` drops the
   unknown `'office'` system. It must never crash. *Pinned in Task 9:* `projectFromRow` test with
   `project_system: 'office'` on the enum before the change.
2. **The OJT switch is turned on while the intern is already timed in at a site** (or off while timed in at the
   Office): Time Out at the original place is refused `PLACE_NOT_ALLOWED`, and the office closes the day as today.
   *Pinned in Task 3:* `time_out: switch flipped mid-day is refused PLACE_NOT_ALLOWED`.
3. **An Office made inactive while an intern is mid-shift**: `attendance_project_name` returns null, so Time Out
   gets `PROJECT_UNAVAILABLE`, same as a deleted site. *Pinned in Task 3:* `time_out: inactive office →
   PROJECT_UNAVAILABLE`.
4. **A queued offline Office Time In that the server refuses (strict)** must surface as a permanent refusal, never
   loop retrying. *Pinned in Task 9:* `submission_queue treats officeLocationUnsure and placeNotAllowed as
   permanent`.
5. **An OJT office account opening a hidden view by URL hash or an old bookmark** (e.g. `#attProjects`, `#reqStock`,
   `#boqBuilder`) lands on Today on site. *Pinned in Task 6:* `ojt staff: guard sends hidden views to attToday`.

---

## File Structure

**Dacs Web**

| File | Change | Responsibility |
|---|---|---|
| `supabase/migrations/0129_ojt_office_attendance.sql` | Create | All database changes |
| `supabase/tests/ojt_office.pglite.mjs` | Create | PGlite tests for 0129 |
| `supabase/tests/fixtures/live-0129/*.sql` | Create | Live bodies the 0129 versions start from |
| `supabase/tests/weekly_reports.pglite.mjs` | Modify | `--with-0129` mode |
| `package.json` | Modify | Add the new SQL test runs to `test:sql`, and `tests/ojt-web.test.js` to `test` |
| `js/admin.js` | Modify | `window.currentIsOjt`, OJT staff nav, view guard helpers |
| `admin.html` | Modify | `switchView` guard uses `window.focusActive()` |
| `js/user-navigator.js` | Modify | OJT switch (main owner) |
| `js/portal-app.compiled.js` | Modify | OJT staff Project Control: Materials / Overhead / Additional Works only |
| `js/attendance-admin.js` | Modify | Offices in Sites & schedule, `'office'` labels and keys, view-only OJT, OJT out of Weekly bonus |
| `js/weekly-report-data.js`, `js/weekly-report-admin.js`, `js/weekly-report-print.js` | Modify | Office as a place |
| `tests/ojt-web.test.js` | Create | Website OJT tests |
| `tests/project-control-staff.test.js`, `tests/weekly-report.test.js` | Modify | OJT and Office cases |
| `docs/DATABASE_SCHEMA.md`, `docs/ARCHITECTURE.md`, `CLAUDE.md`, `supabase/migrations/README.md` | Modify | Documentation |

**Dacs WorkMate**

| File | Change | Responsibility |
|---|---|---|
| `lib/attendance/domain/attendance_record.dart` | Modify | `ProjectSystem.office` |
| `lib/attendance/data/attendance_remote.dart` | Modify | Fence key uses `office_id` |
| `lib/attendance/domain/location_verification.dart` | Modify | Strict rule for Office places |
| `lib/attendance/flow/time_flow_controller.dart` | Modify | Pass `strict` for Office places |
| `lib/attendance/domain/attendance_failure.dart`, `lib/attendance/ui/attendance_copy.dart`, `lib/attendance/domain/submission_queue.dart` | Modify | New refusals |
| `lib/auth/ojt_access.dart` | Create | Learn and cache the OJT state |
| `lib/app_controller.dart`, `lib/app.dart`, `lib/main.dart` | Modify | `Ready.ojt`, hide modules |
| `lib/ui/home_shell.dart`, `lib/attendance/home/home_screen.dart` | Modify | No reward strip for OJT |
| `pubspec.yaml` | Modify | `0.21.0+1035` |

---

## Part A — Database (Dacs Web)

### Task 1: OJT switch, Office table, schema columns

**Files:**
- Create: `supabase/migrations/0129_ojt_office_attendance.sql` (section 1)
- Create: `supabase/tests/ojt_office.pglite.mjs`
- Modify: `package.json` (`test:sql`, add `node supabase/tests/ojt_office.pglite.mjs`)

**Interfaces:**
- Produces:
  - **Tables:**
    - `ojt_accounts(user_id uuid pk references auth.users on delete cascade, owner_id uuid not null, set_by uuid not null, set_at timestamptz not null default now())`.
      A row present means OJT is on.
    - `ojt_events(id bigint identity pk, owner_id uuid not null, user_id uuid not null, turned_on boolean not null, by_user uuid not null, at timestamptz not null default now())`.
      Append-only.
    - Both have RLS on, no policies, and all privileges revoked from `anon` and `authenticated`.
    - `att_offices(id uuid pk default gen_random_uuid(), owner_id uuid not null, name text not null, active boolean not null default true, created_at timestamptz default now(), created_by uuid, updated_at timestamptz default now())`.
      Name check: `btrim(name) <> '' and length(name) <= 80`. Unique index on `(owner_id, lower(btrim(name)))`.
      RLS on, with SELECT policies only:
      - office accounts: `(is_owner() or is_staff()) and can_access(owner_id)`;
      - workers: `is_worker() and owner_id = attendance_data_owner()`.
  - **Columns:**
    - `attendance_project_geofence.office_id uuid references att_offices(id)`.
    - `attendance_records.timein_office_id` and `.timeout_office_id`, both `uuid references att_offices(id)`.
    - Check constraints replaced (drop and re-add, same names): `attendance_geofence_system_ck`,
      `attendance_geofence_target_ck`, `attendance_timein_project_ck`, `attendance_timeout_project_ck`.
    - `'office'` requires its office id and null `folder_id` / `pm_project_id`. The `'pc'` and `'pm'` branches
      additionally require a null office id.
  - **Functions** (all `security definer set search_path = public`, granted to `authenticated` only):
    - `ojt_is(p_user uuid) returns boolean`
    - `ojt_is_main_owner() returns boolean`
    - `ojt_me() returns boolean`
    - `ojt_set(p_user uuid, p_on boolean) returns jsonb`, returning `{user_id, ojt}`.
      - Main owner only.
      - The target must be in the caller's company (`profiles.owner_id = auth.uid()`), else `USER_NOT_FOUND`.
      - The target's role must be `worker` / `teamLeader` / `staff`, else `OJT_ROLE_NOT_ALLOWED`.
      - It writes an event only when the state changes.
    - `ojt_company_list() returns uuid[]`. Owner or staff of the company; the OJT user ids.
    - `att_office_save(p_id uuid, p_name text, p_active boolean default true) returns att_offices`.
      - Owner or staff, and not OJT (`OJT_VIEW_ONLY`); others get `NOT_ADMIN`.
      - `p_id` null creates the office; otherwise it updates, with `OFFICE_NOT_FOUND` when the id isn't in the
        company.
      - Blank name: `OFFICE_NAME_REQUIRED`. Duplicate: `OFFICE_NAME_TAKEN`.
      - The company is the owner's own id for an owner, or `owner_id` for staff.
    - `att_office_list() returns setof att_offices`. Office accounts of the company, ordered by `lower(name)`.

- [ ] **Step 1: Write the failing tests** in `supabase/tests/ojt_office.pglite.mjs`, following
  `attendance_work_photos.pglite.mjs`: PGlite, an `auth` schema with `auth.uid()` from `test.uid`, roles `anon` and
  `authenticated`, and an `as(db, uid)` helper.
  - SETUP creates `auth.users`, `profiles` (live columns `id, role, owner_id, status, display_name, position,
    email, worker_no`), and `is_owner()` / `is_staff()` / `is_worker()` / `can_access(uuid)` /
    `attendance_data_owner()` lifted verbatim from their live bodies.
  - It also creates `attendance_records` and `attendance_project_geofence` with their live columns and live check
    constraints (`attendance_project_geofence` live columns:
    `id, owner_id, project_system, folder_id, pm_project_id, effective_from, latitude, longitude, radius_m, enabled, created_at, created_by`),
    then runs 0129 verbatim.
  - People: `OWNER` (main owner); `SUB` (owner role, `owner_id = OWNER`); `STAFF`, `OJT_STAFF`, `CREW`,
    `INTERN` (`owner_id = OWNER`); `OUTSIDER` (another company).

```js
await test('ojt_set: main owner turns OJT on and off, one event per change', async () => {
  await as(db, OWNER);
  eq((await one(db, `select ojt_set($1, true) r`, [INTERN])).r, { user_id: INTERN, ojt: true });
  await one(db, `select ojt_set($1, true)`, [INTERN]);           // unchanged: no second event
  await as(db, null);
  eq((await one(db, `select count(*)::int n from ojt_events where user_id = $1`, [INTERN])).n, 1);
  await as(db, OWNER);
  await one(db, `select ojt_set($1, false)`, [INTERN]);
  eq((await one(db, `select ojt_is($1) v`, [INTERN])).v, false);
});
await test('ojt_set: staff, a sub-owner and an inactive main owner are refused NOT_MAIN_OWNER', ...);
await test('ojt_set: an owner-role target is refused OJT_ROLE_NOT_ALLOWED', ...);
await test('ojt_set: a person of another company is refused USER_NOT_FOUND', ...);
await test('ojt_me: true for the caller only when their own switch is on', ...);
await test('ojt tables: authenticated cannot select or insert directly', ...);   // expect "permission denied"
await test('att_office_save: owner creates; blank → OFFICE_NAME_REQUIRED; same name any case → OFFICE_NAME_TAKEN', ...);
await test('att_office_save: OJT staff → OJT_VIEW_ONLY; worker → NOT_ADMIN; other company id → OFFICE_NOT_FOUND', ...);
await test('constraints: an office fence row needs office_id and no folder/pm id', ...);
```

- [ ] **Step 2: Run:** `node supabase/tests/ojt_office.pglite.mjs`. Expected: FAIL, because 0129 doesn't exist.
- [ ] **Step 3: Write section 1 of 0129** with the tables, columns, constraints, policies and functions above.
  The header follows house style: purpose, owner decisions with dates, "outside the money model", spec path,
  test path, "Idempotent."
- [ ] **Step 4: Run:** `node supabase/tests/ojt_office.pglite.mjs`. Expected: all Task 1 tests pass.

### Task 2: Office as a place — name, owner, fence

**Files:**
- Modify: `supabase/migrations/0129_ojt_office_attendance.sql` (section 2)
- Modify: `supabase/tests/ojt_office.pglite.mjs`
- Create: `supabase/tests/fixtures/live-0129/{attendance_project_name,attendance_schedule_owner,attendance_geofence_at,attendance_project_geofence_set,attendance_project_geofence_current}.sql`

**Interfaces:**
- Consumes: `att_offices`, `ojt_is` (Task 1).
- Produces (signatures unchanged, live bodies plus `-- 0129` branches):
  - `attendance_project_name(p_system text, p_id uuid, p_owner uuid) returns text`: `'office'` gives the name of
    an **active** office of `p_owner`, else null.
  - `attendance_schedule_owner(p_system text, p_project_id uuid) returns uuid`:
    - first refuses `OJT_VIEW_ONLY` when `ojt_is(auth.uid())`;
    - `'office'` resolves the owner from `att_offices`.
    - It already gates `attendance_project_config_save`, `attendance_project_closure_add`,
      `attendance_project_geofence_set` and `attendance_project_set_hidden`, so all four refuse OJT.
  - `attendance_geofence_at(p_system, p_id, p_owner, p_at)`: `'office'` matches `office_id`.
  - `attendance_project_geofence_set(p_system, p_project_id, p_latitude, p_longitude, p_radius_m default 150, p_enabled default true)`:
    accepts `'office'` and writes `office_id`.
  - `attendance_project_geofence_current(p_system, p_project_id)`: `'office'` matches `office_id`.
  - Config, closures and hide stay `'pc'` / `'pm'` only. The table constraints refuse `'office'` there.
    **Owner replied "your pick" on 3 Dec 2026 to the handover, which asked about this and about the execution
    method. Taken as name and fence only; re-confirm with the owner at Task 12.** This deviates from spec Goal 2
    ("working days and a start time, like a site"): in
    the live system those settings feed only the Weekly bonus, which excludes interns. Today on site uses the
    company-wide start time (`attendance_config.default_start_time`) for everyone. So this plan stores an Office as
    a name and a fence only. If the owner wants working days and a start time anyway, extend
    `attendance_project_config` to `'office'` in this task before building on it.

- [ ] **Step 1: Save the five live bodies** to `supabase/tests/fixtures/live-0129/`.
- [ ] **Step 2: Write the failing tests.** In SETUP, load the fixture bodies before 0129, so 0129's
  `create or replace` really replaces them:

```js
await test('office fence: owner sets it, current reads it back with office_id', async () => {
  await as(db, OWNER);
  const o = await one(db, `select (att_office_save(null, 'DAC''s Office')).id`);
  await one(db, `select attendance_project_geofence_set('office', $1, 14.6, 121.0, 120)`, [o.id]);
  const g = await one(db, `select * from attendance_project_geofence_current('office', $1)`, [o.id]);
  eq([g.office_id, g.folder_id, g.pm_project_id, Number(g.radius_m)], [o.id, null, null, 120]);
});
await test('office name: attendance_project_name returns it while active, null once inactive', ...);
await test('schedule owner: OJT staff → OJT_VIEW_ONLY on geofence_set for a site and an office', ...);
await test('schedule owner: non-OJT staff still sets a site fence (crew regression)', ...);
```

- [ ] **Step 3: Run the test.** Expected: FAIL.
- [ ] **Step 4: Write section 2 of 0129.**
- [ ] **Step 5: Run the test.** Expected: PASS.

### Task 3: Time In / Time Out at the Office — place rule and strict fence

**Files:**
- Modify: `supabase/migrations/0129_ojt_office_attendance.sql` (section 3)
- Modify: `supabase/tests/ojt_office.pglite.mjs`
- Create: `supabase/tests/fixtures/live-0129/{attendance_time_in,attendance_time_out,attendance_projects_for_worker,attendance_check_location}.sql`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces (signatures unchanged; `attendance_time_out` keeps 0119's `p_extra_photo_paths`):
  - **`attendance_time_in` / `attendance_time_out`:**
    - accept `p_project_system in ('pc','pm','office')`;
    - write `timein_office_id` / `timeout_office_id` (`case when p_project_system = 'office' then p_project_id end`);
    - apply the two rules below in this order: after the profile is loaded, then after
      `attendance_check_location`.
  - **`attendance_projects_for_worker()`:** same 3-column result.
    - When the caller is role `worker` / `teamLeader` **and** `ojt_is(auth.uid())`, it returns only active offices
      of `attendance_data_owner()`, as `('office', id, name)`.
    - Everyone else gets exactly today's rows and never an office.
  - `attendance_check_location` is **not** changed (fixture only, for the test).

The two rules (exact):

```sql
-- 0129: the place rule. An OJT account clocks in only at an Office; nobody else ever does.
if (p_project_system = 'office') is distinct from ojt_is(v_uid) then
  raise exception 'PLACE_NOT_ALLOWED' using errcode = 'P0001';
end if;
...
-- 0129: the Office fence is strict: only a fix the server can place inside the fence counts,
-- online or offline. Sites keep 0069/0078's rule below unchanged.
if p_project_system = 'office' and v_loc.status <> 'verified' then
  raise exception '%', case when v_loc.status in ('low_accuracy', 'location_unavailable')
                            then 'OFFICE_LOCATION_UNSURE' else upper(v_loc.status) end
    using errcode = 'P0001';
end if;
```

- [ ] **Step 1: Save the four live bodies.** Also lift `attendance_distance_m`, `attendance_sane_trusted_at`,
  `attendance_location_refuses` and `attendance_request_app_version` live into SETUP.
- [ ] **Step 2: Write the failing tests.** The Office is at `14.6, 121.0` with radius 120. `inside` is a fix a few
  metres away (accuracy 10). `far` is about 1 km away. Capture times older than 3 minutes with `p_was_offline => true`
  simulate a truly offline save.

```js
await test('projects_for_worker: crew sees sites, never an office', ...);
await test('projects_for_worker: OJT worker sees active offices only (inactive left out)', ...);
await test('time_in: OJT inside the office fence → working, timein_office_id set, folder/pm null', ...);
await test('time_in: OJT at a site → PLACE_NOT_ALLOWED', ...);
await test('time_in: crew at the office → PLACE_NOT_ALLOWED', ...);
await test('time_in: office, outside the fence, truly offline → OUTSIDE_RADIUS', ...);
await test('time_in: crew site, outside the fence, truly offline → accepted, status outside_radius (unchanged)', ...);
await test('time_in: office, low accuracy (accuracy 200) → OFFICE_LOCATION_UNSURE', ...);
await test('time_in: office, no fix → OFFICE_LOCATION_UNSURE', ...);
await test('time_in: crew site, low accuracy → accepted, status low_accuracy (unchanged)', ...);
await test('time_in: office with no fence, require_geofence off → PROJECT_GEOFENCE_UNAVAILABLE', ...);
await test('time_out: OJT inside the fence → complete, timeout_office_id set', ...);
await test('time_out: switch flipped mid-day is refused PLACE_NOT_ALLOWED', ...);   // Review Focus 2
await test('time_out: inactive office → PROJECT_UNAVAILABLE', ...);                 // Review Focus 3
await test('time_out: office strict rule matches time_in (outside offline → OUTSIDE_RADIUS)', ...);
```

- [ ] **Step 3: Run the test.** Expected: FAIL.
- [ ] **Step 4: Write section 3 of 0129** from the live bodies plus the marked changes. Drop nothing: the
  signatures are unchanged.
- [ ] **Step 5: Run the test.** Expected: PASS. Then run `node supabase/tests/attendance_work_photos.pglite.mjs`.
  Expected: PASS (unchanged).

### Task 4: OJT office accounts are view-only; interns are out of the Weekly bonus; Office in weekly reports

**Files:**
- Modify: `supabase/migrations/0129_ojt_office_attendance.sql` (section 4)
- Modify: `supabase/tests/ojt_office.pglite.mjs`, `supabase/tests/weekly_reports.pglite.mjs` (`--with-0129`), `package.json`
- Create: fixtures for `attendance_abandon`, `attendance_project_closure_remove`, `attendance_reward_mark_paid`,
  `attendance_evaluate_week`, `att_duty_save`, `att_week_report`

**Interfaces:**
- Consumes: `ojt_is` (Task 1).
- Produces:
  - **Policies.** Each of `attendance_config_admin_all`, `attendance_project_closure_admin_all`,
    `attendance_project_config_admin_all`, `attendance_geofence_admin_all` and
    `attendance_weekly_rewards_admin_all` is re-created with its live qual and with_check **plus**
    `and not ojt_is(auth.uid())`.
    - A new permissive `<table>_ojt_select` (FOR SELECT, the original qual) keeps OJT staff reading.
    - `attendance_records_admin_update` becomes `can_access(owner_id) and not ojt_is(auth.uid())` (both clauses).
  - **Refusals.** `attendance_abandon`, `attendance_project_closure_remove`, `attendance_reward_mark_paid`,
    `attendance_evaluate_week` and `att_duty_save` refuse `OJT_VIEW_ONLY` first when `ojt_is(auth.uid())`.
  - **Bonus.** `attendance_evaluate_week` selects workers with `and not ojt_is(p.id)` beside its live
    `p.role in ('worker','teamLeader')`, so it writes no reward row for an intern.
  - **Weekly reports.** `att_week_report(date)`:
    - every record object gains `'timein_office_id'` and `'timeout_office_id'`;
    - `projects` gains each active office as
      `{project_system:'office', project_id, project_name, hidden:false, completed:false}`, in the same
      `lower(name)` order.

- [ ] **Step 1: Save the six live bodies.**
- [ ] **Step 2: Write the failing tests** in `ojt_office.pglite.mjs`:

```js
await test('OJT staff: update attendance_records changes 0 rows; plain staff changes 1', ...);
await test('OJT staff: insert into attendance_project_geofence → row-level security error', ...);
await test('OJT staff: can still select attendance_records and attendance_project_geofence', ...);
await test('OJT staff: abandon / closure_remove / mark_paid / evaluate_week / att_duty_save → OJT_VIEW_ONLY', ...);
await test('evaluate_week: an OJT worker gets no reward row; a crew worker with the same week does', ...);
// stub attendance_week_days to report five on-time days for any worker, so only the worker selection decides
```

  In `weekly_reports.pglite.mjs --with-0129`:

```js
await test('0129: an office record carries timeout_office_id and the office is listed in projects', ...);
```

- [ ] **Step 3: Run both tests.** Expected: FAIL.
- [ ] **Step 4: Write section 4 of 0129.**
- [ ] **Step 5: Run** `npm run test:sql`. Expected: every suite passes, the new ones included.

---

## Part B — Website (Dacs Web)

### Task 5: The OJT switch in Users → Navigator, and `currentIsOjt` at sign-in

**Files:**
- Modify: `js/user-navigator.js` (beside `_buyers` / `unToggleBuyer`, lines ~100–204)
- Modify: `js/admin.js` (`checkAuthState`, next to the `pur_me` / `stk_status` reads, ~line 85)
- Create: `tests/ojt-web.test.js`; add `node tests/ojt-web.test.js` to `package.json` `test`

**Interfaces:**
- Consumes: `ojt_company_list()`, `ojt_set(uuid, boolean)`, `ojt_me()` (Task 1).
- Produces:
  - `window.currentIsOjt` (boolean), set at sign-in from `rpc('ojt_me')`. It's `false` on any error.
  - `window.unToggleOjt(uid, on)`.
  - In the Navigator row, an `OJT: On` / `OJT: Off` button for `worker`, `teamLeader` and `staff` rows, only
    when the signed-in account is the main owner. Main owner here is `currentUserRole === 'owner'` and the
    `ojt_company_list` call succeeded; the server refuses everyone else anyway.
  - Tooltip text:
    - On: `"OJT: clocks in only at the Office; sees only their own attendance on the phone (worker) or Attendance (view only) and Project Control Materials and Overhead (staff). Click to turn off."`
    - Off: `"Click to mark this account as an OJT intern."`

- [ ] **Step 1: Write the failing tests** (source-level, like `stock-admin.test.js`):

```js
test('navigator: OJT button calls ojt_set with the uid and the new state', () => {
  ok(/rpc\('ojt_set', \{ p_user: uid, p_on: !!on \}\)/.test(read('js/user-navigator.js')));
});
test('navigator: OJT button only for worker, teamLeader and staff rows', ...);
test('admin.js: currentIsOjt comes from ojt_me and defaults to false', () => {
  ok(/window\.currentIsOjt = false;[\s\S]{0,200}rpc\('ojt_me'\)/.test(read('js/admin.js')));
});
```

- [ ] **Step 2: Run:** `node tests/ojt-web.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement both.**
- [ ] **Step 4: Run:** `node tests/ojt-web.test.js`. Expected: PASS.

### Task 6: OJT office accounts see only their screens

**Files:**
- Modify: `js/admin.js` (`_visibleNav`, `focusAllowedViews`, `focusDefaultView`, the landing at ~line 484)
- Modify: `admin.html` (`switchView` guard, ~line 6726)
- Modify: `tests/ojt-web.test.js`

**Interfaces:**
- Consumes: `window.currentIsOjt` (Task 5).
- Produces:
  - `_ojtStaff()`: `currentUserRole === 'staff' && window.currentIsOjt === true`.
  - `window.focusActive()`: `!!(_activeFocus() || _ojtStaff())`.
  - For OJT staff, `_visibleNav()` returns exactly:
    - `expenses` with modules `['dacsPortal','expOverhead']`, in that order;
    - `attendance` with modules `['attToday','attWorkers','attReports','attWeekly']`.
    - No `requests` tab, even when stock, tools or buying would add one.
  - For OJT staff, `focusAllowedViews()` is those six views plus `attWorker`. `focusDefaultView()` is
    `'attToday'`.
  - In `admin.html`, the guard runs when `window.focusActive && window.focusActive()` instead of the
    `currentAllowedModules` test.
  - Every non-OJT account gets exactly today's result.

- [ ] **Step 1: Write the failing tests**, using the `vm` slice pattern of `stock-admin.test.js` lines 215–229,
  with `window.currentIsOjt` in the sandbox:

```js
test('ojt staff: nav is Project Control (Overview, Overhead) and Attendance (four views)', () => {
  const r = run({ role: 'staff', modules: null, ojt: true, on: true, buyer: true });
  eq(r.ids, ['expenses', 'attendance']);
  eq(r.sections.expenses, ['dacsPortal', 'expOverhead']);
  eq(r.sections.attendance, ['attToday', 'attWorkers', 'attReports', 'attWeekly']);
});
test('ojt staff: guard sends hidden views to attToday', () => {           // Review Focus 5
  const r = run({ role: 'staff', ojt: true });
  for (const v of ['attProjects', 'attRewards', 'attAppUpdates', 'reqStock', 'reqTools', 'boqBuilder',
                   'paymentRequests', 'invoices', 'expOverview', 'laborInvoices']) ok(!r.views.includes(v), v);
  ok(r.views.includes('attWorker')); eq(r.def, 'attToday');
});
test('plain staff and owner: nav unchanged by the OJT code', ...);       // compare against current output
test('admin.html: guard keys on window.focusActive()', ...);
```

- [ ] **Step 2: Run:** `node tests/ojt-web.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run** `node tests/ojt-web.test.js` and `npm test`. Expected: PASS. `split-view`, `stock-admin` and
  `tools-admin` must stay green.

### Task 7: Project Control for OJT staff — Materials, Overhead, Additional Works

**Files:**
- Modify: `js/portal-app.compiled.js` (next to `_staff` at line 141; the workspace `view` switch at ~line 4748)
- Modify: `tests/project-control-staff.test.js`

**Interfaces:**
- Consumes: `window.currentIsOjt`.
- Produces:
  - `const _ojt = () => _staff() && typeof window !== "undefined" && window.currentIsOjt === true;`
  - For `_ojt()`, the workspace:
    - opens on `"material"`;
    - allows only `"material"`, `"overhead"` and `"additionalWorks"`. Any other `setView` target, including
      `"dashboard"` from a drill's Back, maps to `"material"`;
    - shows a three-button strip above the drill: `Materials | Overhead | Additional Works`, the last only when
      the folder has Additional Works children.
  - Opening an Additional Works child opens its workspace on `"material"`. Everything inside those drills keeps
    the existing `_staff()` rules.
  - Non-OJT staff and owners are unchanged.

- [ ] **Step 1: Write the failing tests** in `project-control-staff.test.js`, using its `harness(role)` with
  `window.currentIsOjt = true`:

```js
test('ojt staff: workspace opens on Materials, never renders Labor, the dashboard or billing periods', ...);
test('ojt staff: Back from a drill stays on Materials', ...);
test('ojt staff: Overhead and Additional Works open; Additional Works shows no peso amount', ...);
test('plain staff: workspace still opens on the dashboard', ...);
```

- [ ] **Step 2: Run:** `node tests/project-control-staff.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement it** (edit the compiled file directly).
- [ ] **Step 4: Run** `npm test`. Expected: PASS, `money-math` included.

### Task 8: Attendance screens — Offices, labels, view-only, no bonus for interns, weekly reports

**Files:**
- Modify: `js/attendance-admin.js`:
  - `sourceWord` ~1528; `attSystemLabel` ~2966; `attWorkersTodayByProject` ~2983;
  - Sites & schedule list ~3100–3175 and the fence editor ~4106–4170;
  - Close this day ~2226; Weekly bonus ~4440–4560.
- Modify: `js/weekly-report-data.js` (`wrProjectKey` / `projRef` / `wrEntry`, lines 110–130),
  `js/weekly-report-admin.js` (`sysLabel` line 52), `js/weekly-report-print.js` (line 190)
- Modify: `tests/weekly-report.test.js`, `tests/ojt-web.test.js`

**Interfaces:**
- Consumes: `att_office_list()`, `att_office_save(uuid, text, boolean)`, `attendance_project_geofence_current/set`
  with `'office'`, `ojt_company_list()`, records' `timein_office_id` / `timeout_office_id`, `att_week_report`'s
  office entries.
- Produces:
  - **Labels:** `sourceWord('office')` and `attSystemLabel('office')` both return `'Office'`. The weekly report's
    `sysLabel('office')` and the print label also return `'Office'`.
  - **Keys:** `attRecordPlaceId(r, side)` (side `'timein'` / `'timeout'`) returns `r[side + '_office_id']` for
    `'office'`, `folder_id` for `'pc'` and `pm_project_id` for `'pm'`. Every website place-key derivation uses it.
  - **`weekly-report-data.js`:**
    - `wrProjectKey(system, id)` returns `'office:' + id` for `'office'`;
    - `projRef(system, folderId, pmId, name, recordId, officeId)` takes a 6th argument;
    - `wrEntry` passes `record.timeout_office_id` / `record.timein_office_id`.
  - **Sites & schedule** gets an **"Offices"** group above the sites. It lists `att_office_list()` with:
    - `Add office` (name) and `Rename`;
    - `Turn off` / `Turn on` through `att_office_save`;
    - the existing fence editor called with system `'office'`.
    - No working days, start time, closures or hide controls for offices.
    - The fence card warns `"No fence yet — interns cannot clock in here until one is set."` when there is none.
  - **View-only for OJT staff** (`window.currentIsOjt && currentUserRole === 'staff'`):
    - no `Close this day` button or `nextLabel`;
    - no duty editing in Weekly reports.
    - Sites & schedule and Weekly bonus are already out of their nav (Task 6).
  - **Weekly bonus** (all office accounts) leaves out every worker in `ojt_company_list()`.

- [ ] **Step 1: Write the failing tests:**

```js
// tests/weekly-report.test.js
test('office: an office record groups under office:<id>, labelled Office, separate from a pc site', () => {
  const e = W.wrEntry(rec({ timeout_project_system: 'office', timeout_office_id: 'o1', timeout_project_name: "DAC's Office",
                            timein_project_system: 'office', timein_office_id: 'o1', timein_project_name: "DAC's Office" }), {});
  eq(e.project.key, 'office:o1'); eq(e.projectsDiffer, false);
});
// tests/ojt-web.test.js
test('attendance: office labels and record keys', ...);   // sourceWord / attSystemLabel / attRecordPlaceId via source slice
test('attendance: Weekly bonus filters out ojt_company_list ids', ...);
test('attendance: Close this day is not offered to OJT staff', ...);
test('attendance: Offices group calls att_office_list / att_office_save and the fence editor with office', ...);
```

- [ ] **Step 2: Run:** `node tests/weekly-report.test.js && node tests/ojt-web.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Documentation** (no test):
  - `docs/DATABASE_SCHEMA.md`: the three new tables, the new columns, the `'office'` system.
  - `docs/ARCHITECTURE.md` §4: OJT and Office.
  - `supabase/migrations/README.md`: the 0129 line.
  - `CLAUDE.md`: one rule under Money invariants. **OJT and Office (0129) move no money.**
    - Only the main owner sets OJT (`ojt_set`); never `allowed_modules`.
    - OJT accounts clock in only at an Office, and nobody else does.
    - The Office fence is strict.
    - OJT office accounts can't write attendance (server).
    - Interns are out of the Weekly bonus.
    - Spec path.

---

## Part C — Phone (Dacs WorkMate)

### Task 9: Office places and the strict fence on the phone

**Files:**
- Modify:
  - `lib/attendance/domain/attendance_record.dart` (enum, lines 6–21);
  - `lib/attendance/data/attendance_remote.dart` (`newestFences`, `_attachGeofences` select, lines 47–60 and 147–158);
  - `lib/attendance/domain/location_verification.dart` (`locationRefuses`, `failureForRefusal`);
  - `lib/attendance/flow/time_flow_controller.dart` (where `locationRefuses` / `failureForRefusal` are called);
  - `lib/attendance/domain/attendance_failure.dart`, `lib/attendance/ui/attendance_copy.dart`,
    `lib/attendance/domain/submission_queue.dart` (permanent-refusal list, ~line 50).
- Test: `test/attendance/domain/location_verification_test.dart`, `test/attendance/domain/attendance_failure_test.dart`,
  `test/attendance/data/attendance_remote_test.dart`, `test/attendance/domain/submission_queue_test.dart`
  (create any that are missing, following the existing ones).

**Interfaces:**
- Consumes: the server contract from Task 3.
- Produces:
  - `ProjectSystem.office('office')`.
  - `newestFences` keys by `folder_id ?? pm_project_id ?? office_id`, and `_attachGeofences` selects `office_id`.
  - `bool locationRefuses(LocationStatus status, {required bool requireGeofence, bool strict = false})`: with
    `strict`, every status except `verified` refuses.
  - `AttendanceFailure? failureForRefusal(LocationStatus status, {bool strict = false})`: with `strict`,
    `lowAccuracy` and `locationUnavailable` map to `AttendanceFailure.officeLocationUnsure`.
  - The time flow passes `strict: project.system == ProjectSystem.office`.
  - New `AttendanceFailure` values: `officeLocationUnsure` (code `OFFICE_LOCATION_UNSURE`) and `placeNotAllowed`
    (code `PLACE_NOT_ALLOWED`). Both are permanent refusals in the submission queue.
  - Copy (`Bilingual`):
    - `officeLocationUnsure`: EN `"Your phone can't confirm you're at the office. Go near a window or outside the door and try again."` /
      TL `"Hindi makumpirma ng phone mo na nasa opisina ka. Lumapit sa bintana o lumabas sa pinto at subukan ulit."`
    - `placeNotAllowed`: EN `"You can't clock in here. Choose your assigned place."` /
      TL `"Hindi ka puwedeng mag-time in dito. Piliin ang lugar na naka-assign sa iyo."`

- [ ] **Step 1: Write the failing tests:**

```dart
test('projectFromRow: office before this build is dropped, after is kept', () { // Review Focus 1
  expect(projectFromRow({'project_system': 'office', 'project_id': 'o1', 'project_name': "DAC's Office"})?.system,
      ProjectSystem.office);
});
test('newestFences keys an office fence by office_id', () { ... 'office:o1' ... });
test('strict: lowAccuracy, locationUnavailable, projectGeofenceUnavailable and outsideRadius refuse; verified passes', ...);
test('not strict: lowAccuracy and locationUnavailable still record (crew unchanged)', ...);
test('failure codes: OFFICE_LOCATION_UNSURE and PLACE_NOT_ALLOWED map', ...);
test('submission_queue treats officeLocationUnsure and placeNotAllowed as permanent', ...); // Review Focus 4
```

- [ ] **Step 2: Run:** `flutter test test/attendance`. Expected: FAIL.
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run:** `flutter analyze && flutter test`. Expected: no issues, all pass.

### Task 10: The attendance-only phone for OJT accounts

**Files:**
- Create: `lib/auth/ojt_access.dart`
- Modify:
  - `lib/app_controller.dart` (`Ready`, `_afterWorker`, `acceptTerms`, `retryStartup`);
  - `lib/app.dart` (the `Ready` branch, lines 155–171);
  - `lib/main.dart` (construct `OjtAccess`);
  - `lib/ui/home_shell.dart` (accept `ojt`, pass it to Home);
  - `lib/attendance/home/home_screen.dart` (`_RewardStrip` at line 128).
- Test: `test/app_controller_test.dart`, `test/auth/ojt_access_test.dart`, `test/ui/home_shell_test.dart`
  (follow the existing ones)

**Interfaces:**
- Consumes: `rpc('ojt_me')` (Task 1).
- Produces:
  - **`class OjtAccess`:**
    - `Future<bool> decide(String workerId)`: the server answer when reachable, saved per worker id in
      `SharedPreferences` under `ojt.<workerId>`; otherwise the saved value; otherwise `false`.
    - `Future<void> forget(String workerId)`: called on sign-out.
  - **`Ready(this.worker, {this.ojt = false})`.** `_afterWorker` and `acceptTerms` set `ojt` from `decide`. On
    app resume, a changed answer re-emits `Ready`.
  - **`app.dart`, when `ojt`:**
    - passes `requests: null, workPlan: null, tools: null, agreements: null, scopes: null`;
    - passes `requestsFailedToStart: false, workPlanFailedToStart: false`;
    - passes `showReward: false` to `HomeShell`, which forwards it to `HomeScreen`.
  - **`HomeScreen(showReward: bool = true)`:** when false, no `_RewardStrip` and no `attendance_reward_progress`
    call.

- [ ] **Step 1: Write the failing tests:**

```dart
test('OJT worker: Ready.ojt is true and survives an offline restart', ...);
test('ojt_me unreachable with nothing saved → not OJT', ...);
test('sign-out forgets the saved OJT state', ...);
testWidgets('OJT home: only Home, History, Profile tabs; no shortcuts row; no reward strip', ...);
testWidgets('crew home unchanged: Home, My Work, Requests, History, Profile', ...);
```

- [ ] **Step 2: Run:** `flutter test`. Expected: FAIL.
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run:** `flutter analyze && flutter test`. Expected: PASS.

### Task 11: Build 0.21.0+1035 and check it on a phone

**Files:** Modify: `pubspec.yaml` (`version: 0.21.0+1035`)

- [ ] **Step 1:** Set the version, then run `flutter build apk --release` (**never** `--split-per-abi`). Use the
  memory's Gradle loopback fix if needed: short TEMP, `unixdomain.tmpdir`, JDK 21.
- [ ] **Step 2:** Copy the APK to
  `C:\Users\John Aerol Tapales\Documents\WorkMate releases\dacs-workmate-0.21.0-1035.apk`. Check it's under the
  50 MB bucket limit.
- [ ] **Step 3: Device checklist on the test phone, after 0129 is live (Task 12, step 1).** Record pass/fail per
  line in this plan's Execution notes.
  - **Crew test account:**
    - the site list is unchanged and has no Office;
    - Time In and Time Out at a fenced site pass;
    - outside the fence is refused;
    - a site with no fence still records;
    - My Work, Requests and the reward strip are present.
  - **OJT test account:**
    - the list shows only the Office;
    - Time In inside the fence passes;
    - outside is refused (`OUTSIDE_RADIUS`);
    - airplane mode outside: the phone refuses at the shutter;
    - no My Work, Requests, shortcuts or reward strip;
    - History shows the Office day.
  - **OJT on the old build 1034:** the empty site list doesn't crash.
- [ ] **Step 4: Stop.** Publishing is the owner's step (Task 12).

---

## Part D — Rollout (owner steps; each needs the owner's go-ahead)

### Task 12: Go live

- [ ] **Step 1: The owner applies 0129.** Verify it live, never trusting "done" alone (memory: verify
  user-applied migrations):
  - `select md5(...)` of each redefined function equals the md5 of the 0129 body, with CR stripped;
  - the three tables exist;
  - `attendance_records` has `timein_office_id`.
- [ ] **Step 2:** The owner commits and pushes Dacs Web (CI must be green), then publishes 1035 from the releases
  folder.
- [ ] **Step 3:** In Attendance → Sites & schedule, the owner adds **DAC's Office** and sets its fence on site.
- [ ] **Step 4:** In Users → Navigator, the owner turns OJT on for W-0029 and W-0031, creates the two Staff
  accounts (emails are the owner's choice) and turns OJT on for them.
- [ ] **Step 5:** First real day: confirm both interns' Office Time In appears in Today on site under "DAC's
  Office", and that neither appears in Weekly bonus.

---

## Execution notes

Written 10 Dec 2026, after the build and the final review. Where this section and the plan text above disagree, this section is what shipped.

**What shipped, against the plan text**

- **Policies.** Instead of `*_admin_all` kept beside new `*_ojt_select` policies, each of the five attendance tables (and `attendance_records_admin_update`) got one policy per command, all `to authenticated`: select keeps the live qual, and insert, update and delete add `not ojt_caller()`.
- **`ojt_caller()`.** Policies call `ojt_caller()` (false without a sign-in, only ever answers about the caller's own switch), never `ojt_is()`, because Postgres checks EXECUTE on every function in a policy when the query starts.
- **Office = name + fence.** An Office has no working days, start time, closures or hide switch; its fence is always on and strict (`OFFICE_LOCATION_UNSURE`).
- **No grant / revoke on redefined functions.** Every pre-existing function 0129 redefines keeps its live ACL (`create or replace` only); a test compares the ACL before and after.
- **Task 8 (website).** OJT staff get view-only Workers actions: no worker or duty editing, no Close this day, no Sites & schedule, no Weekly bonus, no App updates.
- **Task 9 (phone).** "No device fence, so the server decides": the phone does not refuse an Office Time In on its own when it has no fence, and it keeps cached Office fences.
- **Task 10 (phone).** The OJT check runs alongside Terms, and an open Time In flow survives a switch change.
- **0135 (new, from the final review).** `profiles_admin_update` refuses OJT accounts; an Office is offered to interns only once its fence is enabled (otherwise the phone retried a refused Time In forever); `ojt_is(uuid)` is revoked from `authenticated`.
- **`admin-create-user` guard (final review, Critical).** The Edge Function refuses any caller listed in `ojt_accounts` (403, fails closed on a lookup error), so an OJT staff account cannot mint a plain staff account. **Deploying it is the owner's step.**
- Small website fixes: `ojt_me` retried once at sign-in; the Office group in Today on site says "interns", not "crew"; the OJT switch's error alert uses plain words; `att_office_save` is documented as "owner or staff, not OJT".

**Go-live order (each step needs the owner's go-ahead)**

1. Apply 0135 and verify it live (function and policy md5, like 0129).
2. Deploy the `admin-create-user` Edge Function.
3. Owner browser check of the website, and **add DAC's Office and set its fence** there (after 0135 an Office
   with no fence is never offered to interns, so the fence must exist before any phone test). Only OJT accounts
   ever see an Office, so adding it early changes nothing for the crew.
4. Device checklist on a test phone with 1035, signed in as a **test** Worker account with OJT switched on (Task 11
   Step 3, including the crew Time In regression on a crew test account). OJT-staff browser check with a test
   Staff account with OJT on (view-only screens). Turn OJT off on the test accounts afterwards if they are not needed.
5. Publish 1035 and confirm both interns' phones run 1035 **before** their Worker accounts get OJT on (on 1034,
   `PLACE_NOT_ALLOWED` is unknown and loops).
6. Turn OJT on for W-0029 / W-0031.
7. Create the two Staff accounts and turn OJT on for them **before** handing over their sign-ins (a fresh Staff
   account is plain staff until then).
   (Order corrected 10 Dec after the fix-wave re-review: the fenced Office must exist before the device check.)

**Device checklist results (to fill in)**

| Check | Pass / fail | Date | Notes |
|---|---|---|---|
| Crew worker Time In at a site (regression) | | | |
| Crew worker Time Out at a site (regression) | | | |
| OJT worker sees only the Office in the picker | | | |
| OJT Time In inside the Office fence | | | |
| OJT Time In outside the fence is refused | | | |
| Airplane mode outside the fence: refused at the shutter | | | |
| OJT Time Out inside the fence | | | |
| No My Work, Requests, shortcuts or reward strip | | | |
| History shows the Office day | | | |
| OJT on old build 1034: empty site list does not crash | | | |
