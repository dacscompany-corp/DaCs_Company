# Site Supervisor Daily Report Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Supervisors send one short report per site per day from an iPhone (installed `admin.html`), and the office and the president read every site, answer needs, reply and print the day, on a new **Daily Reports** page.

**Architecture:** One migration (`0130`) adds closed `sr_*` tables and `SECURITY DEFINER` functions that decide every rule on the server (Manila day, due time, Late, who may see a site). A new `supervisor` role signs in to `admin.html` and gets one view (`siteReport`); owner and office staff get one view (`dailyReports`) in the office v5 frame. One JS data file is the only caller of `sr_*`. Push reminders reuse the `dacs-notify` Cloudflare Worker with two new crons and a separate subscription table.

**Tech Stack:** Plain HTML + vanilla JS (no build step), Supabase Postgres (RLS, plpgsql), Supabase Edge Function (Deno/TS), Cloudflare Worker (Web Push via Web Crypto), Node tests, PGlite SQL tests.

**Spec:** `docs/superpowers/specs/2026-12-06-site-supervisor-daily-report-design.md` (approved 6 Dec 2026). Mockups: `docs/design/site-daily-report/supervisor-phone.html`, `docs/design/site-daily-report/president-daily-reports.html`.

## Global Constraints

- **No commits.** The owner commits by hand. Each task ends with its tests green and the changed files listed.
- **Never run `npm run build`.** Edit files directly.
- **Outside the money model:** no `sr_*` function or file reads or writes a peso, `expenses`, `payroll`, `purchases`, `projects`, `project_budgets`, the BOQ %, or Spent / Earned / Profit. BOQ items are read through `wr_boq_ids` (no %).
- **Manila days on the server:** `sr_manila_day(p_at) = (p_at at time zone 'Asia/Manila')::date`. A report is expected **Monday to Saturday** (`extract(isodow) between 1 and 6`) while the site has a supervisor. Due time: company setting, default **`17:00`**. Never `toISOString().slice(0,10)` in JS.
- **Sites are `(project_system, project_id)`**: `'pc'` = `folders.id` (main folder: `parent_folder_id is null`), `'pm'` = `construction_projects.id`. Never compare across systems.
- **Main owner** = `profiles.role = 'owner' and owner_id is null and coalesce(status,'active') = 'active'`. Never `allowed_modules`.
- **Office** = `pr_is_office()` **and not OJT**. OJT check `sr_is_ojt(uid)` must work whether or not `0129` is applied (it is **not** live on 6 Dec 2026): guard with `to_regclass('public.ojt_accounts')`.
- **Tables are closed:** RLS on, no policies, `revoke all … from public, anon, authenticated`. All access through `sr_*` functions with `set search_path = public, pg_temp`.
- **Every write RPC takes `p_op uuid`** (unique on its table); a repeat with the same op returns the first result and changes nothing.
- **Only `js/site-report-data.js` calls `rpc('sr_…')`** and touches `siteReports/` storage.
- **`0130` must not depend on `0128` or `0129`.** README order stays 0128 → 0129 → 0130.
- Words on screen are the `WORDS` table in Task 6. Supervisor names, sites and photos only, no amounts anywhere.
- `docs/DATABASE_SCHEMA.md`: keep its existing line endings (check `git diff --stat` shows only added lines).
- **Live steps need the owner:** applying `0130`, deploying the Edge Function, deploying the Worker, and creating test accounts. The plan stops and asks at each.

## Review Focus

1. **Sending just before midnight on a weak signal.** A retry that reaches the server after midnight must not file yesterday's draft as today's report. The body carries `day`; the server refuses `DAY_CLOSED` (Task 2 test E7), and the phone keeps the draft (Task 9).
2. **The phone's clock or time zone is wrong.** Day, Late and the draft key come from the server's `day` in `sr_home`, never `new Date()` (Task 6 test C5).
3. **Safari private mode or a full `localStorage`.** Saving the draft throws. Typing must keep working, with a banner (Task 6 test C6, Task 9).
4. **Two office people press "I'll handle it" at once.** Row lock; the second press is a take-over, and both names stay in the history (Task 3 test H4).
5. **A site with no BOQ, nobody timed in, or a folder later completed or removed.** Empty lists are not errors. A removed site shows `(site removed)` (Task 2 test E3, Task 3 test J4).

---

### Task 1: `0130` §1: tables, roles, sites, settings, profile guard

**Files:**
- Create: `supabase/migrations/0130_site_daily_report.sql` (sections 1–4 appended by Tasks 1–4)
- Create: `supabase/tests/sr_daily_report.pglite.mjs`
- Modify: `package.json` (`test:sql`: append `&& node supabase/tests/sr_daily_report.pglite.mjs`)

**Interfaces:**
- Produces tables (all closed): `sr_settings(owner_id pk, due_time time not null default '17:00', updated_by, updated_at)`; `sr_supervisor_sites(id uuid pk, owner_id, supervisor_id, project_system text check in ('pc','pm'), project_id uuid, assigned_by, assigned_at timestamptz, removed_by, removed_at)` with unique index `sr_one_supervisor_per_site on (project_system, project_id) where removed_at is null`; `sr_role_events(id bigint identity pk, owner_id, user_id, action check in ('created','site_assigned','site_removed','deactivated','reactivated'), project_system, project_id, by_user uuid null, at, op_id uuid unique null)`; plus `sr_reports`, `sr_report_events`, `sr_needs`, `sr_need_events`, `sr_replies` and `sr_push_subscriptions`, **with the full columns listed in Tasks 2–4**. All nine tables are created here, so §1 is the only table DDL; §2–§4 add functions only.
- Produces helpers (internal unless stated, `revoke all from public, anon, authenticated`):
  - `sr_manila_day(p_at timestamptz) returns date` (immutable)
  - `sr_expected_dow(p_day date) returns boolean` (Mon–Sat)
  - `sr_is_main_owner() returns boolean`
  - `sr_is_ojt(p_user uuid) returns boolean` (plpgsql, `to_regclass` guard)
  - `sr_is_supervisor() returns boolean` (granted to `authenticated`, used by storage rules)
  - `sr_supervisor_owner() returns uuid`: raises `SUPERVISOR_ONLY` unless the caller is an active supervisor; returns `profiles.owner_id`
  - `sr_office() returns uuid`: raises `OFFICE_ONLY` unless `pr_is_office() and not sr_is_ojt(auth.uid())`; returns `data_owner_id()`
  - `sr_company_sites(p_owner uuid) returns table(project_system text, project_id uuid, name text)`: pc main folders with `completed_at is null` and a non-blank name; pm `construction_projects` with `owner_id = p_owner or owner_id is null`, `coalesce(status,'active')='active'`, name `coalesce(nullif(btrim(project_name),''), client_name)`
  - `sr_site_name(p_owner, p_system, p_project) returns text` (null when not that company's site, **including completed or removed**)
  - `sr_site_supervisor(p_system, p_project) returns uuid` (current row)
  - `sr_can_see_site(p_user uuid, p_system, p_project) returns boolean`
  - `sr_due_time(p_owner) returns time`
- Produces RPCs (granted to `authenticated`), all main owner only (`MAIN_OWNER_ONLY`):
  - `sr_supervisor_list() returns jsonb` → `{due_time:'17:00', supervisors:[{id,name,email,status,sites:[{system,project_id,name,assigned_at}]}], sites:[{system,project_id,name,supervisor_id}], log:[{at,action,user_name,by_name,site_name}] (newest 50)}`
  - `sr_assign_site(p_op uuid, p_user uuid, p_system text, p_project uuid) returns jsonb` → `{ok:true, repeated:bool}`. Target must be an active supervisor of the company (`NOT_A_SUPERVISOR`), site must be a company site (`NOT_A_SITE`). Moving a site closes the old row and logs `site_removed` for the old supervisor, then `site_assigned`.
  - `sr_unassign_site(p_op uuid, p_system text, p_project uuid) returns jsonb`
  - `sr_set_due_time(p_time text) returns jsonb`: `'HH:MM'` between `'12:00'` and `'23:00'`, else `BAD_DUE_TIME`
- Produces trigger `profiles_sr_after` (`AFTER UPDATE OF status ON profiles FOR EACH ROW WHEN (old.role = 'supervisor' and old.status is distinct from new.status)`) → `sr_profiles_after()`:
  - With `auth.uid()` not null and not the main owner → raise `MAIN_OWNER_ONLY`.
  - To inactive: close all open `sr_supervisor_sites` rows of that user and log `site_removed` for each, then `deactivated`. To active: log `reactivated`. Sites are **not** restored. *(Plan call: an inactive supervisor would otherwise leave sites Late every day.)*

- [ ] **Step 1: Write the PGlite harness and failing tests**

Harness like `supabase/tests/mq_quotation.pglite.mjs`:
- Create roles `anon` / `authenticated` / `service_role`.
- Create `auth.uid()` reading `test.uid`.
- Create minimal tables:
  - `profiles(id, role, owner_id, status, allowed_modules jsonb, display_name, email, first_name, last_name)`
  - `folders(id, owner_id, name, parent_folder_id, completed_at)`
  - `construction_projects(id, project_name, client_name, owner_id, status, folder_id)`
  - `attendance_records(id, owner_id, worker_id, worker_name, work_date date, timein_project_system, timein_folder_id, timein_pm_project_id, abandoned_at)`
  - `boq_documents(id, owner_id, folder_id, cost_items jsonb, created_at)`
- Lift with `fnText`:
  - from `0002`: `auth_role`, `is_owner`, `is_staff`, `is_worker`, `data_owner_id`
  - from `0094`: `pr_is_office`
  - from `0125`: `wr_boq_ids`
  - from `0081`: `dacs_try_uuid`
- Then run `0130` **verbatim**.
- Accounts: `OWNER` (main), `SUB` (owner with owner_id), `STAFF`, `STAFF_OJT`, `SUP1`, `SUP2`, `SUP_OFF` (inactive supervisor), `WORKER`, `TL`, `CLIENT`, `OTHER_OWNER` + `OTHER_SUP` (another company).
- Sites: PC folder `F1`, PC folder `F2`, completed folder `F3`, PM project `P1`.

```js
// A. Closed tables
test('A1 every sr_ table has RLS on and no policy', ...)          // pg_class.relrowsecurity, pg_policies count 0
test('A2 authenticated cannot select sr_reports', ...)            // expect permission denied
// B. Who is who
test('B1 sr_office: owner and staff yes; worker, TL, client, supervisor OFFICE_ONLY', ...)
test('B2 sr_office refuses OJT staff once ojt_accounts exists', ...) // create table ojt_accounts(user_id uuid primary key, owner_id uuid); insert STAFF_OJT
test('B3 sr_office works before 0129 (no ojt_accounts table)', ...)
test('B4 sr_supervisor_owner: SUP1 -> OWNER; SUP_OFF, STAFF SUPERVISOR_ONLY', ...)
// C. Sites
test('C1 only the main owner assigns: SUB, STAFF -> MAIN_OWNER_ONLY', ...)
test('C2 assign F1 to SUP1, then to SUP2: one live row, SUP1 site_removed + SUP2 site_assigned logged', ...)
test('C3 same op twice -> repeated:true, one event', ...)
test('C4 NOT_A_SITE for F3 (completed), a sub-folder, OTHER_OWNER folder; NOT_A_SUPERVISOR for WORKER, OTHER_SUP', ...)
test('C5 sr_company_sites lists F1, F2, P1 (not F3), names from project_name/client_name', ...)
test('C6 sr_set_due_time: "16:30" ok, "11:00" and "5pm" BAD_DUE_TIME, staff MAIN_OWNER_ONLY', ...)
// D. Profile guard
test('D1 STAFF updating SUP1 status -> MAIN_OWNER_ONLY', ...)
test('D2 main owner deactivates SUP1: open sites closed, events site_removed + deactivated', ...)
test('D3 reactivating logs reactivated and restores no site', ...)
test('D4 a worker status change is untouched by the trigger', ...)
```

- [ ] **Step 2: Run `node supabase/tests/sr_daily_report.pglite.mjs`.** Expected: FAIL (`0130_site_daily_report.sql` missing).
- [ ] **Step 3: Write `0130` §1.** Use the header style of `0127`: spec and plan paths, "OUTSIDE THE MONEY MODEL", who may call what, "Idempotent: safe to re-run". `create table if not exists`, `create or replace function`, `drop trigger if exists`.
- [ ] **Step 4: Run the test.** Expected: A–D pass.

---

### Task 2: `0130` §2: reports (status, home, start, send, read, history)

**Files:**
- Modify: `supabase/migrations/0130_site_daily_report.sql` (append §2)
- Modify: `supabase/tests/sr_daily_report.pglite.mjs` (sections E–G)

**Interfaces:**
- Consumes Task 1 helpers.
- Tables (created in §1):
  - `sr_reports(id uuid pk, owner_id, project_system, project_id, report_day date, kind text check in ('report','no_work'), body jsonb not null, sent_by, sent_at, edited_by, edited_at)`, unique `(project_system, project_id, report_day)`
  - `sr_report_events(id bigint identity pk, report_id, op_id uuid not null unique, actor, at, action check in ('sent','edited'), body jsonb)`
- Internal, with an explicit clock (tests call these; public wrappers pass `auth.uid()` and `now()`):
  - `sr_due_at(p_owner, p_day date) returns timestamptz` = `(p_day + sr_due_time(p_owner)) at time zone 'Asia/Manila'`
  - `sr_assigned_on(p_system, p_project, p_day) returns uuid`: the supervisor whose row covers that Manila day (`sr_manila_day(assigned_at) <= p_day` and (`removed_at` null or `sr_manila_day(removed_at) > p_day`))
  - `sr_status(p_owner, p_system, p_project, p_day date, p_at timestamptz) returns jsonb` → `{status, report_id, kind, sent_at, edited_at, sent_late}`. Rules, first match wins:
    1. A `report` row → `sent`, with `sent_late = sent_at > sr_due_at`.
    2. A `no_work` row → `no_work`.
    3. Sunday, or no supervisor on that day → `not_expected`.
    4. `p_day <` today → `not_sent`.
    5. `p_at >= sr_due_at` → `late`.
    6. Otherwise → `not_sent`.
  - `sr_home_at(p_user, p_at)`, `sr_report_start_at(p_user, p_at, p_system, p_project)`, `sr_report_send_at(p_user, p_at, p_op, p_system, p_project, p_body)`, `sr_my_history_at(p_user, p_at, p_before date)`
  - `sr_clean_body(p_body jsonb) returns jsonb`: validates and returns the stored shape, raising codes below
- Public RPCs (supervisor; `SUPERVISOR_ONLY` otherwise; a site not currently assigned to the caller → `NOT_YOUR_SITE`):
  - `sr_home() returns jsonb`. Returns:
    - `owner_id, me:{id,name}, day, weekday (isodow), expected, due_at, now`
    - `sites:[{system,project_id,name,status,report_id,kind,sent_at,edited_at,sent_late}]`
    - `needs:[…]`: open needs and needs closed in the last 7 days. Shape in Task 3; filled after Task 3, empty array until then.
    - `replies:[{id,report_id,day,site_name,author_name,text,at}]`: last 7 days, filled after Task 3.
  - `sr_report_start(p_system, p_project) returns jsonb`. Returns:
    - `site:{system,project_id,name}, day, due_at, status`
    - `report: null|{id,kind,body,sent_at,edited_at}`
    - `plan_from: null|date, plan:[{text,boq_item_id}]`: from the **last `report`-kind row before today** of this site, skipping `no_work` days
    - `boq_items:[{id,label,group}]`: `wr_boq_ids(folder)`. For pm, `construction_projects.folder_id` when set, else `[]`. `id = sub_item_id, label = sub_label, group = cost_label`.
    - `timed_in:[{worker_id,name}]`: distinct workers of `attendance_records` with `work_date = day`, `abandoned_at is null`, and the time-in site equal to this site. `name` = `profiles.display_name` or `worker_name`.
    - `crew_choices:[{id,name,role}]`: active `worker` / `teamLeader` of the company, not OJT, ordered by name.
    - `needs_today:[…]`: filled after Task 3.
  - `sr_report_send(p_op uuid, p_system text, p_project uuid, p_body jsonb) returns jsonb` → `{report_id, day, status, sent_at, edited_at, repeated}`. Rules:
    - The day is always today (Manila).
    - `p_body.day` ≠ today → `DAY_CLOSED`.
    - Inserts the row (`sent`), or updates the existing row's `kind` and `body` and sets `edited_by` / `edited_at` (`edited`).
    - Sunday is allowed.
  - `sr_report_get(p_report uuid) returns jsonb`, for the office of that company **or** the supervisor currently assigned to the site. Returns:
    - `id, site:{…}, day, kind, body`
    - `sent_by:{id,name}, sent_at, edited_by, edited_at, sent_late`
    - `names:{uuid:name}`, covering every id in `body.workers` and `body.crew`
    - `needs:[…]`: that site, raised that day
    - `replies:[…]`
  - `sr_my_history(p_before date default null) returns jsonb` → `{days:[{day, sites:[{system,project_id,name,status,report_id,kind,work,problems}]}]}`: the caller's **current** sites, for the 30 days before `p_before` (default today), newest first.
- Stored body (`sr_clean_body`). Limits are characters; unknown keys are dropped. Two shapes:
  - `{kind:'report', day, work, photos, workers, problems, visitors, safety, plan, crew}`:
    - `work`: 1–40 items of `{text 1..200, boq_item_id|null, from_plan bool, state 'done'|'ongoing'|'not_yet', reason|null, note ≤300}`
    - `photos`: 1–6 paths, each `sr_photo_path_ok` for this owner and site (Task 4; until then, the regex check inline)
    - `workers`: `{timed_in:[uuid], added:[{worker_id|null, name 1..80}] ≤30, removed:[uuid]}`
    - `problems`: `{tags ⊆ none,rain,no_materials,waiting_permit,client_change,other, note ≤500}`
    - `visitors`: `[text ≤200] ≤10`
    - `safety`: `{incident bool, note ≤500}`
    - `plan`: `[{text 1..200, boq_item_id|null}] ≤40`
    - `crew`: `[uuid] ≤100`, each an active worker or team leader of the company
  - `{kind:'no_work', day, reason 'holiday'|'rain'|'no_crew'|'other', note ≤300}`
- Error codes:
  - `PHOTO_REQUIRED`: no photo
  - `REASON_REQUIRED`: a `not_yet` line without a reason
  - `NOTE_REQUIRED`: one of these without a note: a reason `other`, a problem tag `other`, safety `incident: true`, or a no-work reason `other`
  - `BAD_REPORT`, with `detail` naming the field: everything else (shape, limits, `none` together with another tag, a crew id that is not crew)

- [ ] **Step 1: Write the failing tests.** Clock: `const AT = (iso) => iso` and call the `_at` internals as `set test.uid`. Days: Fri `2026-12-04`, Sat `2026-12-05`, Sun `2026-12-06`, Mon `2026-12-07`. Manila 16:00 is `08:00Z`.

```js
// E. Status and sending
test('E1 Sat 16:00 no report -> not_sent; Sat 17:00 -> late; Sat next day -> not_sent', ...)
test('E2 Sun no report -> not_expected; Sun report allowed and shows sent', ...)
test('E3 site with no supervisor that day -> not_expected; completed folder start -> NOT_A_SITE', ...)
test('E4 send twice same day: one row, events sent then edited, edited_by set', ...)
test('E5 same op repeated -> repeated:true, no new event', ...)
test('E6 sent at 17:20 -> sent, sent_late:true; due time 16:30 setting moves late', ...)
test('E7 body.day = yesterday -> DAY_CLOSED (Review Focus 1)', ...)
test('E8 SUP2 sends for SUP1 site -> NOT_YOUR_SITE; after reassignment SUP2 edits, edited_by = SUP2', ...)
test('E9 no_work: holiday ok; other without note NOTE_REQUIRED; then a full report replaces it', ...)
// F. Validation
test('F1 PHOTO_REQUIRED, REASON_REQUIRED, NOTE_REQUIRED (each case above)', ...)
test('F2 BAD_REPORT: 41 work lines, 7 photos, none+rain, crew id of OTHER company, text 201 chars', ...)
test('F3 a photo path for another site -> BAD_REPORT', ...)
// G. Prefill and reading
test('G1 start: plan from last report day, skipping a no_work day in between', ...)
test('G2 start: timed_in only this site and day, abandoned excluded, pm site matched by pm id', ...)
test('G3 start: boq_items from wr_boq_ids; pm with folder_id uses that folder; none -> []', ...)
test('G4 report_get: office ok, assigned supervisor ok, SUP2 (not assigned) NOT_YOUR_SITE, worker SUPERVISOR_ONLY', ...)
test('G5 my_history: 30 days, current sites only, not_sent days included Mon-Sat', ...)
test('G6 home: Sat lists both sites with status; expected true; Sun expected false', ...)
```

- [ ] **Step 2: Run the test.** Expected: E–G FAIL.
- [ ] **Step 3: Append §2.** Lock the site's report row with `for update` while editing. Insert races resolve through the unique key (`on conflict do nothing`, then re-select and update).
- [ ] **Step 4: Run the test.** Expected: A–G pass.

---

### Task 3: `0130` §3: needs, replies, the office day board

**Files:**
- Modify: `supabase/migrations/0130_site_daily_report.sql` (append §3), `supabase/tests/sr_daily_report.pglite.mjs` (sections H–J)

**Interfaces:**
- Tables:
  - `sr_needs(id uuid pk, owner_id, project_system, project_id, op_id uuid not null unique, need_type check in ('permit_pullout','delivery','materials','tools','manpower','client_decision','other'), title text, needed_by date, note text default '', photo_path text, raised_by, raised_at, raised_day date, status check in ('waiting','handling','done','cant','cancelled') default 'waiting', handler_id, handled_at, reply text, closed_by, closed_at)`
  - `sr_need_events(id bigint identity pk, need_id, op_id uuid not null unique, actor, at, action check in ('raised','taken','taken_over','done','cant','cancelled'), note text)`
  - `sr_replies(id uuid pk, owner_id, report_id, op_id uuid not null unique, author_id, text, at)`
- Need JSON (used everywhere): `{id, site:{system,project_id,name}, raised_by:{id,name}, need_type, title, needed_by, note, photo_path, status, raised_at, handler:{id,name}|null, handled_at, reply, closed_at, due_soon}`. `due_soon` = `status = 'waiting'` and `needed_by <=` today + 1.
- Supervisor RPCs:
  - `sr_need_raise(p_op uuid, p_system text, p_project uuid, p_type text, p_title text, p_needed_by date, p_note text, p_photo text) returns jsonb`. Rules:
    - title 1..120, note ≤500, photo null or `sr_photo_path_ok`
    - `needed_by` from today to today + 60, else `BAD_NEED`
  - `sr_need_cancel(p_op uuid, p_need uuid) returns jsonb`: only while `waiting` (`NEED_NOT_WAITING`), by the supervisor currently on that site.
- Office RPCs:
  - `sr_need_take(p_op, p_need)`: from `waiting` → `taken`. From `handling` by someone else → `taken_over`. Closed → `NEED_CLOSED`.
  - `sr_need_done(p_op, p_need, p_reply text)`: only from `handling` (`NEED_NOT_HANDLING`), reply ≤300.
  - `sr_need_cant(p_op, p_need, p_reason text)`: from `handling`; a reason of 3..300 is required (`REASON_REQUIRED`).
  - `sr_needs_board() returns jsonb` → `{waiting:[need], handling:[need], done_week:[need]}`. `done_week` holds `done` / `cant` closed in the last 7 Manila days, newest first. `waiting` is ordered by `needed_by`, then `raised_at`.
  - `sr_reply(p_op, p_report uuid, p_text text) returns jsonb`: text 1..500, else `REPLY_EMPTY`.
  - `sr_day(p_day date default null, p_full boolean default false) returns jsonb` (internal `sr_day_at(p_owner, p_at, p_day, p_full)`). Returns:
    - `day, expected, due_at, now`
    - `tiles:{sent, late_or_not_sent, no_work, needs_waiting, sites_with_problems, workers_tomorrow}`
    - `sites:[{system, project_id, name, supervisor:{id,name}|null, status, report_id, kind, sent_at, edited_at, sent_late, work, problems, safety, plan, crew_count, no_work:{reason,note}|null, timed_in_count, last_report_day, needs_waiting, report?}]`
    - Sites included: every site with an assignment covering `p_day`, plus every site with a report that day. A site whose name is gone reads **`(site removed)`**.
    - Order: `late`, `not_sent`, then `sent`, `no_work`, `not_expected`; then by name.
    - `sites_with_problems` counts sent reports with a problem tag other than `none`, or `safety.incident`.
    - `workers_tomorrow` = the sum of `crew` lengths.
    - With `p_full`, each site carries `report` shaped like `sr_report_get`.
- Fill Task 2's placeholders: `sr_home.needs` and `.replies`, `sr_report_start.needs_today`, `sr_report_get.needs` and `.replies`.
- Every need action locks the need row (`for update`).

- [ ] **Step 1: Failing tests**

```js
// H. Needs
test('H1 raise: waiting, event raised; same op repeated returns the same id', ...)
test('H2 needed_by yesterday or +61 days -> BAD_NEED; staff raising -> SUPERVISOR_ONLY', ...)
test('H3 cancel while waiting ok; after take -> NEED_NOT_WAITING', ...)
test('H4 STAFF takes, OWNER takes again -> taken_over; events keep both actors (Review Focus 4)', ...)
test('H5 done without take -> NEED_NOT_HANDLING; cant without reason -> REASON_REQUIRED; done twice -> NEED_CLOSED', ...)
test('H6 board: due_soon only for waiting needed_by <= tomorrow; done_week drops needs closed 8 days ago', ...)
test('H7 OJT staff and supervisors get OFFICE_ONLY on board/take', ...)
// I. Replies and home
test('I1 reply shows in sr_home.replies and sr_report_get.replies; empty -> REPLY_EMPTY', ...)
test('I2 home.needs shows handler name after take', ...)
// J. Day board
test('J1 Sat 17:30: tiles sent/late_or_not_sent/no_work counted; order late first', ...)
test('J2 Sun: expected false, no site late', ...)
test('J3 past day: site assigned that day but since moved still listed under the old supervisor', ...)
test('J4 folder completed after its report: row kept, name (site removed) (Review Focus 5)', ...)
test('J5 p_full carries report with names; other company owner sees none of our sites', ...)
```

- [ ] **Step 2: Run the test.** Expected: H–J FAIL.
- [ ] **Step 3: Append §3.**
- [ ] **Step 4: Run the test.** Expected: A–J pass.

---

### Task 4: `0130` §4: photo storage rule and push subscriptions

**Files:**
- Modify: `supabase/migrations/0130_site_daily_report.sql` (append §4), `supabase/tests/sr_daily_report.pglite.mjs` (sections K–L), `tests/storage-access.test.js`

**Interfaces:**
- `sr_photo_path_ok(p_owner uuid, p_system text, p_project uuid, p_path text) returns boolean`. The path must match `^siteReports/<owner>/(pc|pm)/<project>/[0-9a-f-]{36}\.jpg$`, with the system and project equal to the arguments.
- `sr_file_ok(p_name text, p_write boolean) returns boolean` (security definer, granted to `authenticated`):
  - **write**: an active supervisor currently assigned to that site, in that company
  - **read**: the office (not OJT) of that company, or the supervisor currently assigned to that site
- `uploads_can_read` / `uploads_can_write`: redefine with 0110's bodies **unchanged**, plus these changes:
  - first branch: `if v_folder = 'siteReports' then return sr_file_ok(p_name, false|true); end if;`
  - read: `employeeTermsGlobal` becomes `coalesce(is_worker(), false) or sr_is_supervisor()`
  - write: the employee-signature `if` becomes `if coalesce(is_worker(), false) or sr_is_supervisor() then`
  - write: after the existing worker exit, add `if sr_is_supervisor() then return false; end if;`
  - keep the 0110 revoke and grant lines
  - *(Without these, a supervisor could not open or sign the first-login agreement: `js/admin.js` writes `signatures/employee_<uid>_<ts>.png`.)*
- `sr_push_subscriptions(id uuid pk, owner_id, user_id, kind check in ('reminder','summary'), endpoint text, p256dh text, auth text, created_at)`, unique `(user_id, kind, endpoint)`.
- RPCs:
  - `sr_push_save(p_endpoint text, p_p256dh text, p_auth text, p_kind text) returns jsonb`: `reminder` needs an active supervisor (`SUPERVISOR_ONLY`); `summary` needs an active owner-role account (`OWNER_ONLY`). Upsert.
  - `sr_push_remove(p_endpoint text, p_kind text) returns jsonb`
  - `sr_push_has(p_endpoint text, p_kind text) returns boolean`
- `sr_push_targets(p_kind text, p_at timestamptz default now()) returns table(sub_id uuid, endpoint text, p256dh text, auth text, payload jsonb)`. Revoke from `public, anon, authenticated`; grant to `service_role`. Nothing is returned on a Sunday.
  - **reminder:** one row per supervisor subscription whose current sites include any with status `not_sent` or `late` on today's day. Payload: `{title:"Today's report", body:"Not sent yet: <names joined ', '>. Due <h:mm AM>.", url:'/admin.html', tag:'sr-reminder'}`. The time comes from `to_char(due_time,'FMHH12:MI AM')`.
  - **summary:** one row per `summary` subscription of an active owner-role account whose company has at least 1 expected site. Payload: `{title:'Daily reports · <Dy FMDD Mon>', body:<parts>, url:'/admin.html', tag:'sr-summary'}`. `<parts>` is these pieces, joined with `', '`:
    - `'<sent> of <total> sites sent'`
    - `'<n> no work'`, only when n > 0
    - `'<n> need waiting'` or `'<n> needs waiting'`

- [ ] **Step 1: Failing tests**

```js
// K. Photos
test('K1 sr_photo_path_ok: good path true; .png, other owner, other site, ../ false', ...)
test('K2 sr_file_ok write: SUP1 on F1 true; SUP2 false; STAFF false; read: STAFF, OWNER true; STAFF_OJT, WORKER false', ...)
test('K3 uploads_can_read(siteReports/…) follows sr_file_ok; employeeTermsGlobal true for SUP1', ...)
test('K4 uploads_can_write signatures/employee_<SUP1>_1.png true; expenseInbox/x for SUP1 false', ...)
// L. Push
test('L1 push_save reminder by STAFF -> SUPERVISOR_ONLY; summary by SUB ok (owner role); upsert keeps one row', ...)
test('L2 targets reminder Sat 16:30: SUP1 with F1 not sent -> body "Not sent yet: Sample Residence. Due 5:00 PM."', ...)
test('L3 targets reminder: no row when every site sent or no_work; none on Sunday', ...)
test('L4 targets summary: "3 of 4 sites sent, 1 no work, 2 needs waiting"; "1 need waiting" singular; none on Sunday', ...)
test('L5 authenticated cannot execute sr_push_targets', ...)
```

In `tests/storage-access.test.js`:
- `FOLDERS`: add `siteReports: 'siteReports'`, with the comment `// 0130: Site Daily Report photos — the assigned supervisor writes; that company's office and the assigned supervisor read (sr_file_ok).`
- New test `'0130: siteReports goes through sr_file_ok first in both rules'`: in `lastFn('uploads_can_read')` and `lastFn('uploads_can_write')`, the `siteReports` branch comes before `'The uploader can always read'` and before `if is_owner() or is_staff()`.
- Existing checks (lines ~166–170) must still pass unchanged.

- [ ] **Step 2: Run** `node supabase/tests/sr_daily_report.pglite.mjs` and `node tests/storage-access.test.js`. Expected: K, L and the new storage test FAIL.
- [ ] **Step 3: Append §4**, then the closing `notify pgrst, 'reload schema';`.
- [ ] **Step 4: Run both.** Expected: pass. Then `npm run test:sql`. Expected: the whole SQL suite passes.

---

### Task 5: Only the main owner creates Supervisor accounts (Edge Function)

**Files:**
- Modify: `supabase/functions/admin-create-user/index.ts`
- Create: `tests/site-report.test.js` (section A; later tasks add sections)
- Modify: `package.json` (`test`: append `&& node tests/site-report.test.js`)

**Interfaces:**
- The caller profile select becomes `.select("role, owner_id, status")`.
- When `role === "supervisor"`:
  - refuse 403 `{ error: "Only the main owner can create a Supervisor account" }` unless the caller is `role === "owner"`, `owner_id == null` and `(status ?? "active") === "active"`
  - refuse 400 `"invalid kind"` unless `kind === "admin"`
  - force `owner_id` to the caller's id (ignore `body.ownerUid`)
  - after the profile upsert, insert `sr_role_events {owner_id: caller id, user_id: uid, action: 'created', by_user: caller id}`; on failure return 500 with the message (the account exists, and the log failure is shown)

- [ ] **Step 1: Failing source tests** (zero-dependency, same style as `tests/ojt-web.test.js`)

```js
console.log('\nA. admin-create-user: Supervisor accounts');
test('A1 selects role, owner_id, status of the caller', () => ok(/select\("role, owner_id, status"\)/.test(FN)));
test('A2 supervisor refused unless main owner, with the exact message', () => ok(FN.includes('Only the main owner can create a Supervisor account')));
test('A3 supervisor owner_id is the caller, never body.ownerUid', ...);
test('A4 logs sr_role_events action created', () => ok(/from\("sr_role_events"\)\.insert\(/.test(FN) && FN.includes("action: \"created\"")));
test('A5 staff still cannot create owners (unchanged)', () => ok(FN.includes('staff cannot create owners')));
```

- [ ] **Step 2: Run `node tests/site-report.test.js`.** Expected: A FAIL.
- [ ] **Step 3: Edit `index.ts`.**
- [ ] **Step 4: Run.** Expected: A passes. **Do not deploy** (Task 13).

---

### Task 6: `js/site-report-core.js`: the pure half

**Files:**
- Create: `js/site-report-core.js` (`window.SiteReportCore`, and `module.exports` in Node, like `materials-quotation-core.js`)
- Modify: `tests/site-report.test.js` (sections B–C)

**Interfaces (Produces):**
- `WORDS`: exact on-screen strings:
  - **Tabs:**
    - supervisor: `Today`, `Needs`, `History`
    - office: `Today's reports`, `Needs`, `History`, `Supervisors`
  - **Statuses:** `Not sent`, `Sent`, `Late`, `No work`, `No report expected today`, `Not sent: try again`
  - **Report page:**
    - title `Today's report`; buttons `Send report`, `No work today`
    - sections: `Work done today`, `Photos`, `Workers today`, `Problems today`, `Deliveries, visitors and inspections`, `Safety`, `Work planned for tomorrow`, `Who works tomorrow`, `What I need from the office`
    - `+ Add other work done`, `✓ Correct`, `Change`
    - safety question `Any accident or near-miss?`
    - work states `Done`, `Ongoing`, `Not yet`
  - **Reason lists:**
    - not-yet reasons: `Rain`, `No materials`, `Waiting for permit`, `Client change`, `No workers`, `Other`
    - problem tags: `None`, `Rain`, `No materials`, `Waiting for permit`, `Client change`, `Other`
    - no-work reasons: `Holiday`, `Rain`, `No crew`, `Other`
  - **Needs:**
    - types: `Permit / pullout`, `Delivery`, `Materials`, `Tools / equipment`, `Manpower`, `Client decision`, `Other`
    - `Ask the office for something`, `I'll handle it`
    - statuses `Waiting for someone`, `Being handled`, `Done`, `Can't`, `Cancelled`
    - `Done this week`
  - **Office page:**
    - `What to do now`, `Reply to the supervisor`, `Print the day`, `‹ Yesterday`
    - tiles `Sent`, `Late / not sent`, `Needs waiting`, `Sites with problems`, `Workers tomorrow`
    - `(site removed)`
- `timeLabel(iso: string) -> string`: Manila `h:mm AM/PM`, e.g. `'2026-12-05T08:42:00Z' -> '4:42 PM'`.
- `statusChip(st: {status, sent_at, sent_late}) -> {text, tone}`. Tones: `done | gold | red | none`.
  - `sent` → `'Sent 4:42 PM'`, done. If `sent_late`, the text adds `' · after due'`.
  - `late` → `'Late'`, red.
  - `not_sent` → `'Not sent'`, gold.
  - `no_work` → `'No work'`, none.
  - `not_expected` → `'No report expected today'`, none.
- `plannedVsDone(work: Array) -> {planned, plannedDone, done, ongoing, notYet}`. `planned` counts `from_plan` lines; `plannedDone` counts the `from_plan` lines that are `done`.
- `newDraft(start: object) -> Draft`. The work list comes from `start.report.body`, else `start.plan`:
  - from `start.plan`: each item becomes `{text, boq_item_id, from_plan: true, state: null, reason: null, note: ''}`
  - `workers.timed_in` = `start.timed_in` ids
  - `day` = `start.day`
  - `sendOp` = null; `pendingNeeds` = []
- `validate(draft) -> Array<{field, message}>`: the same rules as `sr_clean_body`. Messages:
  - `'Mark every line Done, Ongoing or Not yet.'`
  - `'Say why it was not done.'`
  - `'Add a short note.'`
  - `'Add at least one photo.'`
  - `'Add at least one line of work done.'`
  - `'Pick None or the problems, not both.'`
- `toBody(draft) -> object`: the stored shape from Task 2.
- `draftKey(uid, system, projectId, day) -> 'sr-draft:' + [uid, system, projectId, day].join(':')`
- `saveDraft(storage, key, draft) -> boolean`: false on any throw, never rethrows.
- `loadDraft(storage, key) -> Draft|null`
- `needDueSoon(need, today) -> boolean`
- `needLine(need) -> string`. Examples: `'Waiting for someone'`, `'Being handled · Ana is on it'` (first word of the handler's name), `'Done · <reply>'`, `"Can't · <reply>"`.
- `errorText(err) -> string`: maps `err.message` / `err.code` codes to sentences:
  - `SUPERVISOR_ONLY` → `'This page is for site supervisors.'`
  - `NOT_YOUR_SITE` → `'This site is no longer assigned to you. Ask the office.'`
  - `DAY_CLOSED` → `"That day is over, so this report can't be sent any more. It stays on this phone."`
  - `PHOTO_REQUIRED` → `'Add at least one photo.'`
  - `REASON_REQUIRED` → `'Give a reason.'`
  - `NOTE_REQUIRED` → `'Add a short note.'`
  - `NEED_NOT_WAITING` → `'Someone is already handling this, so it can no longer be cancelled.'`
  - `NEED_NOT_HANDLING` → `'Press "I\'ll handle it" first.'`
  - `NEED_CLOSED` → `'This need is already closed.'`
  - `MAIN_OWNER_ONLY` → `'Only the main owner can do this.'`
  - `OFFICE_ONLY` → `'Office accounts only.'`
  - `OWNER_ONLY` → `'Owner accounts only.'`
  - `REPLY_EMPTY` → `'Write a reply first.'`
  - `BAD_NEED` → `'Check the need: title, and a date within 60 days.'`
  - default → `"Couldn't reach the office. Check your signal and try again."`
- `showInstallGuide({ua, platform, maxTouchPoints, standalone, dismissed}) -> boolean`: true only on iOS / iPadOS, not standalone, not dismissed.
- `photoPath(owner, system, projectId, uuid) -> 'siteReports/<owner>/<system>/<projectId>/<uuid>.jpg'`

- [ ] **Step 1: Failing tests**

```js
console.log('\nB. Words and labels');
test('B1 WORDS has every string listed in the plan, verbatim', ...);   // compare against a frozen list in the test
test('B2 timeLabel 08:42Z -> 4:42 PM; 16:05Z -> 12:05 AM', ...);
test('B3 statusChip for all five statuses and sent_late', ...);
console.log('\nC. Draft');
test('C1 newDraft from plan: from_plan true, state null; from existing report: body kept', ...);
test('C2 plannedVsDone: 4 planned, 3 done of them, 1 extra done -> {planned:4, plannedDone:3, done:4}', ...);
test('C3 validate: each message above, and [] for a good draft', ...);
test('C4 toBody drops UI fields (sendOp, pendingNeeds, previews) and keeps day', ...);
test('C5 draftKey uses the server day passed in, never the device date (Review Focus 2)', ...);
test('C6 saveDraft returns false when storage.setItem throws (Review Focus 3)', ...);
test('C7 needLine and needDueSoon', ...);
test('C8 errorText for every code above and an unknown error', ...);
test('C9 showInstallGuide: iPhone Safari true; standalone false; Android false; iPad (MacIntel + touch) true', ...);
test('C10 photoPath shape matches the SQL regex of Task 4', ...);
```

- [ ] **Step 2: Run.** Expected: B, C FAIL. **Step 3: Write `js/site-report-core.js`.** **Step 4: Run.** Expected: pass.

---

### Task 7: `js/site-report-data.js`: the only `sr_*` caller, and the money fence

**Files:**
- Create: `js/site-report-data.js` (`window.SiteReportData`)
- Modify: `tests/site-report.test.js` (section D), `tests/money-math.test.js` (new §AC)

**Interfaces (Produces):** every function is `async`. Each one calls `sbClient.rpc(name, args)`, throws the `error` if any, and returns `data`. Argument names are the SQL parameter names.
- **Supervisor:**
  - `home()`
  - `start(system, projectId)`
  - `send(op, system, projectId, body)`
  - `report(id)`
  - `myHistory(before)`
  - `raiseNeed(op, system, projectId, {type, title, neededBy, note, photo})`
  - `cancelNeed(op, needId)`
- **Office:**
  - `day(dayOrNull, full)`
  - `needsBoard()`
  - `takeNeed(op, id)`
  - `needDone(op, id, reply)`
  - `needCant(op, id, reason)`
  - `reply(op, reportId, text)`
  - `supervisorList()`
  - `assignSite(op, userId, system, projectId)`
  - `unassignSite(op, system, projectId)`
  - `setDueTime(hhmm)`
- **Push:**
  - `pushSave(subscriptionJson, kind)`
  - `pushRemove(endpoint, kind)`
  - `pushHas(endpoint, kind)`
- **Photos:**
  - `uploadPhoto(owner, system, projectId, file) -> path`: `DacsReceipts.compressToBlob(file)`, then `sbClient.storage.from('uploads').upload(path, blob, {contentType:'image/jpeg', upsert:false})`
  - `signedUrl(path) -> string`: `createSignedUrl(path, 600)`
- `newOp() -> string`: `crypto.randomUUID()`

- [ ] **Step 1: Failing tests**

```js
console.log('\nD. Data layer and fences');
test('D1 every sr_ RPC in 0130 that is granted to authenticated has a wrapper here', ...); // parse grants from the migration
test('D2 no other js/*.js file calls rpc(\'sr_ or names siteReports/', ...);
test('D3 site-report-data.js names no money table or money function', ...); // expenses|payroll|purchases|_projSpent|_projMargin
atest('D4 send() calls rpc("sr_report_send", { p_op, p_system, p_project, p_body }) and rethrows the server error', ...); // vm sandbox with a stub sbClient
```

`tests/money-math.test.js` §AC "Site Daily Report moves no money". Copy §AB's shape:
- `buildProject`, `_projSpent`, `_projEarned`, `_projMargin`, `_recognisedProfit` and `_companyOverhead` mention no `sr_` and no `SiteReport`.
- The four money modules never name them.
- `0130` writes no money table. Use §AB's regex list, and add `boq_documents`.

- [ ] **Step 2: Run** `node tests/site-report.test.js` and `node tests/money-math.test.js`. Expected: D and §AC FAIL (the file is missing).
- [ ] **Step 3: Write `js/site-report-data.js`.**
- [ ] **Step 4: Run both, then `npm test`.** Expected: all green.

---

### Task 8: Sign-in, navigation and the page shell

**Files:**
- Modify: `js/admin.js`, `admin.html`
- Create: `css/site-report.css` (the shell rules; Tasks 9–10 add the rest)
- Modify: `tests/site-report.test.js` (section E)

**Interfaces / decisions:**
- `js/admin.js`:
  - `ADMIN_ROLES = ['owner', 'staff', 'supervisor']`
  - In the sign-in callback, skip the `pur_me` / `stk_status` / `tl_status` / `ojt_me` calls when `currentUserRole === 'supervisor'`.
  - The employee agreement gate still applies.
  - `showDashboard()`: right after `userEmail` is set, `if (currentUserRole === 'supervisor') { document.body.classList.add('sr-mode'); return; }`. No `initExpensesModule`, `loadProjects`, badges or appointments listener.
  - Both `loadNotifications()` call sites skip the supervisor.
  - `applyRoleBasedUI()`: a supervisor branch, `setTimeout(() => switchView('siteReport'), 100)`.
  - `PRIMARY_NAV` gains two entries, before `users`:
    - `{ id: 'mysite', label: 'Site Report', sub: 'Today · Needs · History', defaultView: 'siteReport', modules: [{ view: 'siteReport', label: 'Site Report', icon: 'clipboard-pen' }] }`
    - `{ id: 'sitereports', label: 'Daily Reports', sub: 'Sites · Needs', defaultView: 'dailyReports', modules: [{ view: 'dailyReports', label: 'Daily Reports', icon: 'clipboard-check' }] }`
  - `_visibleNav()`:
    - a supervisor sees only `mysite`
    - every other role never sees `mysite`
    - staff keep `sitereports` (D2)
    - OJT and focused accounts follow the existing rules, so OJT never sees it and a focused account sees it only with `'sitereports'`
  - **No `_FOCUS_SUBVIEWS` entry:** each section is one view, and items open in the pop-up, like Weekly reports. Add a comment saying so.
- `admin.html`:
  - TITLES `siteReport: 'Site Report'`, `dailyReports: 'Daily Reports'`.
  - Role guard: `else if (currentUserRole === 'supervisor') { if (view !== 'siteReport') view = 'siteReport'; }`. Every other role may not reach `siteReport`: it bounces to `dashboard`.
  - Init lines: `if (view === 'siteReport' && typeof initSiteReport === 'function') initSiteReport(document.getElementById('siteReportView'));`, and the same for `dailyReports` / `initDailyReports`.
  - Markup: `<div id="siteReportView" class="content-view"></div>` and `<div id="dailyReportsView" class="content-view"></div>`.
  - Script tags, after `materials-quotation.js`: `site-report-core.js`, `site-report-data.js`, `site-report-phone.js`, `daily-reports-admin.js`, with `?v=20261206a`.
  - `<link rel="stylesheet" href="css/site-report.css?v=20261206a">`.
  - In `<head>`, for the iPhone install:
    - `<link rel="apple-touch-icon" href="icons/icon-192.png">`
    - `<meta name="apple-mobile-web-app-capable" content="yes">`
    - `<meta name="apple-mobile-web-app-title" content="DAC's">`
- `css/site-report.css`: `body.sr-mode` hides the office chrome: the primary tabs row, the module pills, the notification bell, the sidebar and the page title bar. It keeps the account menu with Sign out. Find the chrome's ids in `admin.html`; list the ones hidden in a comment.

- [ ] **Step 1: Failing tests** (vm `NAV_SLICE` + `runNav` copied from `tests/ojt-web.test.js` §B)

```js
console.log('\nE. Sign-in and navigation');
test('E1 ADMIN_ROLES includes supervisor', ...);
test('E2 runNav supervisor -> ["mysite"]; owner -> has sitereports, not mysite; staff -> has sitereports', ...);
test('E3 OJT staff -> no sitereports; focus ["pm"] -> no sitereports; focus ["sitereports"] -> only it', ...);
test('E4 showDashboard returns for supervisor before initExpensesModule', ...);   // source order check
test('E5 admin.html guard forces siteReport for supervisor and bounces others from it', ...);
test('E6 both init lines, both view divs, four script tags in order, css link, apple tags', ...);
test('E7 sign-in skips pur_me/stk_status/tl_status/ojt_me for supervisor', ...);
```

- [ ] **Step 2: Run.** Expected: E FAIL. **Step 3: Edit the files.** **Step 4: Run `npm test`.** Expected: all green, including `tests/ojt-web.test.js`, `tests/split-view.test.js` and `tests/office-v5-keep.test.js`.

---

### Task 9: The supervisor's screens (Home, report page, needs, history)

**Files:**
- Create: `js/site-report-phone.js` (`window.initSiteReport(host)`)
- Modify: `css/site-report.css` (copy the `sr-*` rules from `docs/design/site-daily-report/supervisor-phone.html`, phone-first, readable at 375 px)
- Modify: `tests/site-report.test.js` (section F)

**Interfaces / behaviour:**
- `initSiteReport(host)` loads `SiteReportData.home()` and draws **Home**:
  - Tabs `Today · Needs · History`.
  - One card per site with `statusChip`, and `Due 5:00 PM` from `due_at`.
  - The start button opens the report page. A `No work today` link sits under it.
  - My needs, with `needLine`. Office replies.
  - `+ Ask the office for something`.
  - The install guide when `showInstallGuide(...)`: "Add to Home Screen: tap Share, then Add to Home Screen. Open it from the Home Screen and sign in once." The dismissal is stored in `localStorage` `sr-install-dismissed`.
  - When push is supported and the app is standalone, a `Turn on the 4:30 PM reminder` switch (`pushSave` / `pushRemove`, kind `reminder`). It reuses `_pmSwReg`, `_pmUrlB64ToUint8` and `PM_VAPID_PUBLIC_KEY` from `js/push-notify.js`.
- **Report page** (one scroll: ① Today, ② Tomorrow, ③ Needs, then `Send report`):
  - `start()` gives the prefill.
  - The draft is `loadDraft` for `draftKey(me.id, system, projectId, start.day)`, or `newDraft(start)`.
  - Every change calls `saveDraft`. On `false`, show the banner "This phone can't save drafts right now. Keep the page open until you send." and keep working.
  - BOQ items are offered through a search list; free text is always allowed.
  - Workers today shows `<n> timed in` with `✓ Correct` / `Change` (add a crew member or a typed name, or remove someone).
  - Photos upload when picked (`uploadPhoto`). With no signal: "No signal: this photo wasn't added. Try again when you have signal." (*Plan call: no offline photo queue in v1; the iPhone's Photos app keeps the pictures.*)
  - **Send:**
    1. `validate`. Messages show next to their fields; nothing is sent.
    2. For each `pendingNeeds` item, `raiseNeed` with its stored op; store the op before the call.
    3. `send(draft.sendOp ||= newOp(), …, toBody(draft))`.
    4. On success, delete the draft and show `Sent 4:42 PM`.
    5. On failure, keep the draft, show `Not sent: try again` and `errorText(err)`. On `DAY_CLOSED` the button is disabled; the draft stays.
- **No work today:** a sheet with the reason chips and a note, then `send(…, {kind:'no_work', day, reason, note})`.
- **Needs tab:** open and recent needs; `cancelNeed` only while waiting.
- **History tab:** `myHistory()`. A card opens `report(id)` read-only.

- [ ] **Step 1: Failing tests** (vm sandbox with stub `SiteReportData`, a `localStorage` that can throw, and a minimal DOM: the `tests/materials-quotation.test.js` approach)

```js
console.log('\nF. Supervisor screens');
atest('F1 home draws one card per site with the status chip text and Due 5:00 PM', ...);
atest('F2 send order: raiseNeed for each pending need before send; ops reused on retry', ...);
atest('F3 failed send keeps the draft and shows "Not sent: try again"', ...);
atest('F4 DAY_CLOSED disables Send and keeps the draft (Review Focus 1)', ...);
atest('F5 throwing localStorage shows the banner and typing still updates the draft (Review Focus 3)', ...);
atest('F6 empty boq_items and timed_in draw without error (Review Focus 5)', ...);
test('F7 site-report-phone.js calls no sbClient directly (only SiteReportData)', ...);
```

- [ ] **Step 2: Run.** Expected: F FAIL. **Step 3: Write `js/site-report-phone.js` and its CSS.** **Step 4: Run `npm test`.** Expected: all green.

---

### Task 10: The office's Daily Reports page (v5), print, evening summary switch

**Files:**
- Create: `js/daily-reports-admin.js` (`window.initDailyReports(host)`, `window.DailyReportsAdmin.printDay(day)`)
- Modify: `css/site-report.css` (`dr-*` rules from `docs/design/site-daily-report/president-daily-reports.html`), `tests/site-report.test.js` (section G)

**Interfaces / behaviour:**
- `SplitView.render(host, cfg)`: the cfg shape is in `docs/superpowers/plans/2026-11-16-office-v5-phase1.md` Task 2. It uses `key: 'dailyReports'`.
- **Header:** `Daily Reports`, the date, then two buttons:
  - `‹ Yesterday` steps one day back.
  - `Print the day`.
- **Owner-role accounts** (`currentUserRole === 'owner'`, push supported) also get an **Evening summary** switch: `pushSave` / `pushRemove`, kind `summary`.
- **Tiles:** from `day.tiles`, labelled with the `WORDS` tile names.
- **Tab `Today's reports`:** groups **Not sent yet** (late cards with a red edge), **Sent** and **No work today**.
  - A card shows the planned vs done bar (`plannedVsDone`), the problem tags, the needs waiting, the crew tomorrow and the plan.
  - On a day that is not expected, the group area says `No reports expected today`.
- **Pop-up** (`SplitView.panelHtml`):
  - who sent it and when, plus `edited <time>`
  - **What to do now**: the first waiting need, with `I'll handle it`
  - Today, Tomorrow, Needs, and the photos. Photos are signed on open, at most 6.
  - **Reply to the supervisor**: a text box, then `reply`.
- **Tab `Needs`:** three columns, `Waiting for someone`, `Being handled` and `Done this week`.
  - `due_soon` gets a red edge.
  - Actions: `I'll handle it`, `Done` (optional reply) and `Can't` (reason required).
- **Tab `History`:** a date picker and a site picker, then the same cards (`day(date)`).
- **Tab `Supervisors`:** only when `supervisorList()` succeeds, which happens for the main owner only. A refusal hides the tab.
  - Each supervisor with their sites.
  - Assign a site from the company sites: moving one asks "Move <site> from <A> to <B>?".
  - Remove a site.
  - The due time (`setDueTime`).
  - The log.
- **`printDay(day)`:** `day(day, true)`, a print window like `js/weekly-report-print.js`, one block per site. Photos are signed on open, small, at most 6 per site.
- Errors show `errorText(err)` in the pop-up (`SplitView.error`).

- [ ] **Step 1: Failing tests** (stub `SplitView` capturing cfg, stub `SiteReportData`)

```js
console.log('\nG. Office page');
atest('G1 tiles and groups from a sr_day fixture; late cards first with the red-edge class', ...);
atest('G2 Sunday fixture shows "No reports expected today" and no Late', ...);
atest('G3 Supervisors tab hidden when supervisorList rejects MAIN_OWNER_ONLY', ...);
atest('G4 Needs columns; due_soon gets the red edge; Can\'t without reason does not call needCant', ...);
atest('G5 printDay calls day(day, true) and writes one block per site incl. "(site removed)"', ...);
test('G6 daily-reports-admin.js prints no peso sign and calls no sbClient directly', ...);
```

- [ ] **Step 2: Run.** Expected: G FAIL. **Step 3: Write the page.** **Step 4: Run `npm test`.** Expected: all green.

---

### Task 11: User Navigator: the Supervisor role

**Files:**
- Modify: `admin.html` (`#unRoleFilter`, `#emp-create-role`), `js/user-navigator.js`, `tests/site-report.test.js` (section H)

**Behaviour:**
- **`#unRoleFilter`:** add `<option value="supervisor">Supervisor</option>`. Role labels render "Supervisor".
- **Add Employee:**
  - The `supervisor` option is added by JS when the form opens, only for `currentUserRole === 'owner'`. The server (Task 5) refuses anyone but the main owner.
  - With Supervisor picked, show: "Use the supervisor's own email address so 'Forgot password' works. Assign their sites in Daily Reports › Supervisors."
- **Supervisor rows:**
  - the edit form's `#un-edit-role` is disabled, with the note "A Supervisor account's role can't be changed."
  - the Deactivate / Activate button shows only for owner-role accounts
  - a server refusal (`MAIN_OWNER_ONLY`) alerts `Only the main owner can do this.`
- No Buyer or OJT switch on supervisor rows.

- [ ] **Step 1: Failing source tests:** H1 filter option. H2 the create option is added only under `currentUserRole === 'owner'`. H3 the hint text is verbatim. H4 edit role disabled for supervisor. H5 the status toggle is gated to owner for supervisor rows. H6 `_ojtRoles` is unchanged (`staff, teamLeader, worker`).
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Edit.** **Step 4: `npm test`.** Expected: all green, including `tests/ojt-web.test.js`.

---

### Task 12: Reminder and evening-summary pushes (`dacs-notify`)

**Files:**
- Modify: `cloudflare-worker-notify/worker.js`, `cloudflare-worker-notify/wrangler.toml`
- Create: `tests/site-report-push.test.js`; modify `package.json` (`test`: append `&& node tests/site-report-push.test.js`)

**Interfaces:**
- `wrangler.toml`: `crons = ["59 15 * * *", "30 8 * * *", "0 10 * * *"]`, with the comment: 16:30 and 18:00 Manila, every day; the server returns nothing on Sundays.
- `scheduled(event, env, ctx)`:
  - `'30 8 * * *'` → `srRun(env, 'reminder', false)`
  - `'0 10 * * *'` → `srRun(env, 'summary', false)`
  - anything else → the existing `run(env, false)`, unchanged
- `fetch`: `/run?key=…&job=reminder|summary&debug=1` runs `srRun`. Without `job`, it does what it does today.
- `srRun(env, kind, debug)`:
  1. `POST ${SUPABASE_URL}/rest/v1/rpc/sr_push_targets` with body `{"p_kind": kind}` and the service-role headers.
  2. For each row, `sendPush({endpoint, p256dh, auth}, JSON.stringify(payload), env)`.
  3. On 404 / 410, `DELETE sr_push_subscriptions?id=eq.<sub_id>`.
  4. With `debug`, return `{kind, targets, sends:[{status}]}`.
- `export { srRun }` (named export, for the test).

- [ ] **Step 1: Failing test.** Node ESM `import()` of the worker, a stubbed `globalThis.fetch`, VAPID and p256dh keys generated with `crypto.subtle` (P-256), `auth` = 16 random bytes:

```js
atest('P1 cron 30 8 * * * posts {"p_kind":"reminder"} to rpc/sr_push_targets', ...);
atest('P2 each target gets one aes128gcm POST to its endpoint with a vapid Authorization', ...);
atest('P3 a 410 deletes sr_push_subscriptions?id=eq.<sub_id>', ...);
atest('P4 cron 59 15 * * * still calls the old run (push_subscriptions), never sr_push_targets', ...);
test('P5 wrangler.toml has exactly the three crons', ...);
```

- [ ] **Step 2: Run `node tests/site-report-push.test.js`.** Expected: FAIL. **Step 3: Edit the worker.** **Step 4: Run `npm test`.** Expected: all green. **Do not deploy** (Task 13).

---

### Task 13: Docs, live apply, browser checks, speed

**Files:**
- Modify:
  - `docs/DATABASE_SCHEMA.md`: a new section, "Site Daily Reports (0130)": tables, functions and errors
  - `docs/ARCHITECTURE.md` §4: rows for **Daily Reports** (`dailyReports`) and **Site Report** (`siteReport`, supervisor)
  - `supabase/migrations/README.md`: the 0130 entry, "NOT applied yet", and "Run after 0129; does not depend on 0128/0129"
  - `CLAUDE.md`: under *Money invariants*
- The `CLAUDE.md` line:

```
- **Site Daily Reports (0130) are outside the money model.** A supervisor's report, "No work today", needs,
  replies and photos never read or write a peso, an expense, the BOQ % or Spent / Earned / Profit; marking work
  Done is the supervisor's word, not a BOQ update. Reports are expected Monday–Saturday while a site has a supervisor;
  Manila day, due time and Late are decided by the server. Only the main owner creates Supervisor accounts
  (`admin-create-user`), assigns sites (`sr_assign_site`) and changes a supervisor's status (`profiles_sr_after`).
  Only `js/site-report-data.js` calls `sr_*` (§AC of `money-math.test.js`). Spec:
  `docs/superpowers/specs/2026-12-06-site-supervisor-daily-report-design.md`.
```

- [ ] **Step 1: Write the docs.** Run `npm test` and `npm run test:sql`. Expected: all green. Run `node --check` on the four new JS files and the worker.
- [ ] **Step 2: Ask the owner** to apply `0130` (SQL editor). Then verify on live: every `sr_` function body is identical to the file once CR is stripped (md5), RLS is on with 0 policies on every `sr_` table, and the grants are as written. Report any difference before going on.
- [ ] **Step 3: Ask the owner** before deploying `admin-create-user`. Deploy only on a yes.
- [ ] **Step 4: Ask the owner** to create one **test Supervisor** account, or approve creating one, through User Navigator. Then assign it a test site.
- [ ] **Step 5: Browser check** (preview `dacs-web-static`, `http://127.0.0.1:8765/admin.html`), with the owner signing in where needed.
  - **As the test supervisor:**
    - The agreement gate signs.
    - Only Site Report shows.
    - A report with 1 photo sends.
    - Editing works.
    - No work today works.
    - A need raises and cancels.
    - `read_network_requests` shows **no** request to `expenses`, `payroll`, `folders`, `projects`, `appointments` or `notifications`.
  - **As the owner:**
    - Daily Reports shows the report.
    - I'll handle it → Done shows on the supervisor's Home with the name.
    - The reply shows there.
    - Print the day works.
    - The Supervisors tab assigns and removes.
  - **As staff:** Daily Reports, with no Supervisors tab.
  - **Phone width:** check at 375 px (`resize_window` mobile), then reset to desktop.
  - Screenshot each side.
- [ ] **Step 6: Speed** (Playwright, Chrome CDP `Network.emulateNetworkConditions` latency 562.5 ms, download 180000 B/s, upload 84375 B/s = Chrome's Slow 4G). Signed in as the test supervisor, time from navigation to the Home cards drawn:
  - **first open:** cache disabled
  - **daily open:** reload with the cache
  - Report both numbers and the five slowest requests.
  - If the daily open is over **5 s**, stop and bring the numbers and options to the owner. Do not change the script load order unasked: it touches every office screen.
- [ ] **Step 7: Ask the owner** before deploying `dacs-notify`. Check the account first (`npx wrangler whoami`, `npx wrangler deployments list` in `cloudflare-worker-notify/`). Then test with `/run?key=…&job=reminder&debug=1` on a test subscription.
- [ ] **Step 8: Record.** Write a memory note: status, what is live, what is uncommitted. List the changed files for the owner's commit.
