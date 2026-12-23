# WorkMate Phone Alerts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** WorkMate reminds workers to Time In and Time Out and tells them about tasks and requests; Dacs Web tells the
office about new requests and problems.

**Architecture:** The phone makes the four reminders itself, from times the server gave it and the home-screen widget's
saved day, with no Flutter engine. The server collects news from the existing event tables into one queue, and a new
Edge Function sends it through Firebase. Office alerts leave the same queue through the existing browser-push worker.

**Tech Stack:** Postgres/Supabase (PGlite suites), Deno Edge Function, Cloudflare Worker, vanilla JS; Kotlin
(AlarmManager, firebase-messaging), Flutter/Dart (`permission_handler`, `shared_preferences`, both already in the app).

**Spec:** `docs/superpowers/specs/2026-12-22-workmate-phone-alerts-design.md` (Dacs Web, approved 22 Dec 2026). Read it
first. Its codes are used here: R1–R4 reminders, N1–N9 news, S1–S3 office, §4 rules 1–11.

**Repos:** `WEB` = `C:\Users\John Aerol Tapales\Documents\Dacs Web`; `APP` = `C:\Users\John Aerol Tapales\Documents\Dacs WorkMate`.

## Global Constraints

- **No `git commit`, no `git push`.** The owner commits by hand. Each task ends with its suites green, uncommitted.
  Never stage, revert or reformat other uncommitted work in either repo; add only your own lines.
- **Nothing live.** Migrations, deploys, secrets, publishing and switches are Task 13, each with the owner's own yes.
- Migration: `supabase/migrations/0147_workmate_phone_alerts.sql`, one idempotent file. Check 0147 is still free.
  Start it `begin;`/end `commit;` only if neighbours do. Header comment in the style of 0137.
- **No existing database function, trigger or table changes.**
- No peso column; no price, total, pay or payment word in any alert. No client or project name in a worker's alert.
- Every `al_*` table: RLS on, no policies, all privileges revoked from `public`, `anon`, `authenticated`. Every
  function: `security definer`, `set search_path = public, pg_temp`, execute revoked from `public` and `anon`.
- Errors are `raise exception '<CODE>' using errcode = 'P0001'`: `NOT_MAIN_OWNER`, `NOT_ADMIN`, `USER_NOT_FOUND`,
  `ALERTS_ROLE_NOT_ALLOWED`, `BAD_TIMES`, `BAD_DAYS`, `BAD_DEVICE`.
- All days and hours are Manila (`Asia/Manila`). Alert words are the spec's §3 words, verbatim.
- `minSdk` stays 24. Do not upgrade Kotlin (2.2.20), AGP (8.11.1) or any pub package. Release APK under 50 MB.
- Attendance never depends on alerts: every alerts call in the app is caught, and the app starts without it.
- App version `0.24.0+1041`, set once, in Task 13.

## Decisions this plan makes (where the spec left the how open)

| # | Decision | Reason |
|---|---|---|
| P1 | The phone registers with its **Firebase installation id** (`fid`), not the old token | Google deprecated `getToken`, `onNewToken` and the `token` field |
| P2 | News is a data message with `android.priority = HIGH`, not `android_v2` | `android_v2`'s phone side is still a preview |
| P3 | `al_devices` is keyed by a random id WorkMate makes per install; the Firebase address may be empty | Reminders work on phones with no Google services, and the office still sees the phone |
| P4 | News arriving on the phone outside 7 AM–7 PM (it was offline) shows without sound | Keeps §4 rule 2 on the phone too |
| P5 | A tap never closes what is open: the task or request opens on top | A half-written request must not be lost |
| P6 | Navigator has a fourth phone state, "Reminders only" (allowed, but no Firebase address) | "Phone ready" would be untrue there |
| P7 | `wm-alerts` accepts the existing `REPORT_EMAIL_KEY` | It is already shared by that worker and the functions: one secret less to set |
| P8 | The app builds and runs without `google-services.json`; news is then simply off | Part 1 can be built and tested before the Firebase project exists |

## Review Focus

1. **The phone's clock is moved back** (or fixed after a wrong date): the same reminder must not show twice. → Task 4
2. **A task is published and cancelled overnight**, before 7 AM: the worker hears nothing. → Task 2
3. **A phone changes hands with no signal at sign-out:** the first worker's news never shows for the second. → Tasks 1, 9
4. **A tap while a request is half written:** the target opens on top and the request is still there after. → Task 8
5. **The owner turns off the project "Notify me daily" bell:** their office alerts keep working (one browser
   subscription serves both). → Task 12

## Before Task 1

- **Owner:** commit the WorkMate work already live as 0.22.0 and 0.23.0 (34 changed or new files; the last commit is 0.21.0). Without that,
  the alerts changes mix with it in the same files (`main.dart`, `app_controller.dart`, `home_shell.dart`) and cannot be undone alone.
- Save `git status --short` of both repos to compare at the end.

## File Structure

| File | Job |
|---|---|
| WEB `supabase/migrations/0147_workmate_phone_alerts.sql` | §1 switch, times, phones · §2 news queue · §3 office alerts · §4 grants |
| WEB `supabase/tests/al_base.mjs`, `al_alerts.pglite.mjs` | Stand-in tables and seed · all server tests |
| WEB `supabase/functions/wm-alerts/index.ts`, `fcm.mjs` | The sender · pure Firebase message, key and answer rules |
| WEB `cloudflare-worker-notify/worker.js` | Wakes `wm-alerts`; sends office alerts |
| WEB `js/phone-alerts.js`, `css/phone-alerts.css` | All `al_*` calls, the settings card, the device switch, opening an alert's page |
| WEB `js/user-navigator.js`, `js/attendance-admin.js`, `js/requests-admin-queue.js`, `js/push-notify.js`, `service-worker.js`, `admin.html` | Small hooks only |
| WEB `tests/phone-alerts-web.test.js`, `tests/wm-alerts-fcm.test.mjs` | Website and sender tests |
| APP `android/app/src/main/kotlin/com/dacs/workmate/alerts/` | `ReminderRules.kt`, `NewsRules.kt` (pure) · `AlertStore.kt` · `ReminderScheduler.kt` · `ReminderReceiver.kt` · `AlertNotifier.kt` · `NewsService.kt` · `AlertsBridge.kt` |
| APP `lib/alerts/` | `alerts_remote.dart` · `alerts_native.dart` · `alerts_controller.dart` · `alert_target.dart` · `ui/alerts_ask_sheet.dart` · `ui/alerts_sheet.dart` |

---

## Part 1 — Reminders

### Task 1: Migration 0147 §1 — switch, reminder times, phones

**Files:** Create WEB `supabase/migrations/0147_workmate_phone_alerts.sql`, `supabase/tests/al_base.mjs`,
`supabase/tests/al_alerts.pglite.mjs`. Modify WEB `package.json` (append the suite to `test:sql`).

**Interfaces — Produces:**
- `al_accounts(user_id pk → auth.users cascade, owner_id, set_by, set_at)`
- `al_settings(owner_id pk, in1 time, in2 time, out1 time, out2 time, days smallint[], paused boolean, updated_by, updated_at)`.
  No row = `08:50, 09:20, 17:30, 20:00, {1,2,3,4,5}, false`. A null time = that reminder is off.
- `al_devices(install_id uuid pk, user_id, owner_id, address text unique null, allowed boolean, app_version int, seen_at)`
- Internal: `al_config(p_owner uuid) returns al_settings` (row or defaults), `al_live(p_user uuid) returns boolean`
  (row in `al_accounts`, profile active, role `worker`/`teamLeader`), `al_work_day(p_owner uuid, p_day date) returns boolean`
- `al_me(p_now timestamptz default now()) returns jsonb` → `{"on": bool, "reminders": [{"kind":"in1","at":"<UTC ISO>","day":"2026-12-23"}]}`
- `al_device_save(p_install uuid, p_address text, p_allowed boolean, p_version int) returns jsonb`, `al_device_remove(p_install uuid) returns jsonb`
- `al_set(p_user uuid, p_on boolean) returns jsonb`, `al_settings_save(p jsonb) returns jsonb`, `al_settings_get() returns jsonb`
- `al_company_list() returns jsonb` → `[{"user_id","on","phone":"ready"|"reminders"|"off"|"none"}]`, switched-on people only

**Rules:** `al_work_day` = the ISO weekday is in `days`, and not (at least one open site exists and every open site has an
`attendance_project_closure` row that day). Open sites = `attendance_projects_for_worker()`'s two site branches (0135)
with `p_owner` in place of `attendance_data_owner()`, without its geofence and OJT clauses. `in1`/`in2` are given on
work days only, `out1`/`out2` on every day, 14 days from today. `al_device_save` upserts by `install_id`, clears the
same `address` from any other row, and for a caller who is not `al_live` deletes the row instead. `al_set` copies
`req_easy_set` (0137) and also deletes that person's `al_devices` rows when turning off.

- [ ] **Step 1: Write `al_base.mjs`.** Export `alBase(ROOT)` (SQL text) and `IDS`. Roles, `auth.uid()` and `profiles` as
  in `easy_requests.pglite.mjs`; stand-in tables with the columns read from 0065 (`attendance_project_config`,
  `attendance_project_closure`), 0085 (`pr_teams`, `pr_team_members`, `pr_requests` + 0136's `entered_by`, `pr_lines`,
  `pr_batches`, `pr_line_portions`, `pr_events`), 0093 (`wp_tasks`, `wp_task_people`, `wp_acks`, `wp_blockers`,
  `wp_dependencies`, `wp_events`), 0107/0111 (`tl_tools`, `tl_problems`), 0129 (`ojt_accounts`), `folders`,
  `construction_projects`. Lift with `fnText` (from `pr_base.mjs`): `is_owner`, `is_staff`, `data_owner_id`,
  `pr_is_office`, `pr_person_name`, `pr_is_current_leader`, `wp_can_check`, `wp_task_blocked`, `ojt_is_main_owner`,
  `ojt_is`. Seed: main owner, sub-owner, active staff, worker A, worker B, team leader L (leads a team with A), OJT
  worker O, inactive worker X, and a second company with an owner and a worker.
- [ ] **Step 2: Write the failing tests** (run 0147 twice first: idempotent). `at(s)` = that Manila time.

```js
test('A1 al_set: main owner only; worker and leader allowed; staff, other company refused', …)
  // STAFF, SUB → NOT_MAIN_OWNER · target STAFF → ALERTS_ROLE_NOT_ALLOWED · OUTSIDER → USER_NOT_FOUND
test('A2 al_me: off → {on:false, reminders:[]}; inactive X → the same', …)
test('A3 al_me on Wed 23 Dec 2026 6:00: 14 days; Wed has in1 08:50, in2 09:20, out1 17:30, out2 20:00 Manila', …)
  // first item eq {kind:'in1', at:'2026-12-23T00:50:00Z', day:'2026-12-23'}
test('A4 Saturday and Sunday carry only out1 and out2', …)
test('A5 every open site closed on 25 Dec → no in1/in2 that day, out1/out2 stay; one site still open → all four', …)
test('A6 a site hidden from workers does not keep the day open', …)
test('A7 settings: a null time drops that kind; days {1..6} adds Saturday in1/in2; paused → on:true, reminders:[]', …)
test('A8 al_settings_save: staff NOT_MAIN_OWNER; in2 before in1 BAD_TIMES; days [] or [8] BAD_DAYS', …)
test('A9 al_settings_get: owner and staff read the defaults with no row; worker NOT_ADMIN', …)
test('A10 device: saved by A then by B on the same install → one row, B\'s; the same address on a new install → old row loses it', …)
test('A11 device: a person whose switch is off leaves no row; remove deletes only the caller\'s own row', …)
test('A12 company list: ready (allowed+address), reminders (allowed, no address), off (not allowed), none (no row)', …)
test('A13 anon can run nothing; authenticated cannot select any al_ table', …)
```

- [ ] **Step 3:** Run `node supabase/tests/al_alerts.pglite.mjs`. Expected: FAIL, `0147…sql` not found.
- [ ] **Step 4:** Write §1 and its grants.
- [ ] **Step 5:** Run it again. Expected: every `A` test `ok`, exit 0.

### Task 2: Migration 0147 §2 — the news queue (N1–N9)

**Files:** Modify WEB 0147 (add §2) and `al_alerts.pglite.mjs`.

**Interfaces — Consumes:** Task 1's tables and `al_live`, `al_config`, `al_work_day`. **Produces:**
- `al_queue(id bigserial pk, owner_id, user_id, audience 'worker'|'office', source 'wp'|'pr'|'tl'|'unread', source_id text,
  kind 'N1'…'S3', target text, line_id uuid null, due_at, state 'waiting'|'sending'|'sent'|'dropped'|'failed', why text,
  tries int, claimed_at, sent_at, created_at)`, `unique (source, source_id, user_id)`.
  `target` = `task:<uuid>`, `request:<uuid>`, `work`, `blocker:<uuid>` or `problem:<uuid>`.
- `al_send_at(p timestamptz) returns timestamptz`: p itself inside Mon–Sat 7:00–19:00, else the next 7:00 of those days
- `al_collect(p_now timestamptz default now()) returns int` (rows added)
- `al_claim(p_limit int default 20, p_now timestamptz default now()) returns jsonb` →
  `[{"ids":[…],"user_id","devices":[{"install_id","address"}],"title","body","open","tag"}]`
- `al_done(p_ids bigint[])`, `al_failed(p_ids bigint[], p_error text)`, `al_device_gone(p_install uuid)`, each `returns jsonb`
- All five: execute for `service_role` only.

**Collect** (an advisory transaction lock; events with `created_at > p_now - 24 h`; receiver `al_live`, not OJT, not the
event's actor, and `created_at >= al_accounts.set_at`; `on conflict do nothing`; company paused → insert as `dropped`,
why `paused`; rows older than 30 days are deleted):

| Kind | From | To |
|---|---|---|
| N1 | `published`; or `revised` for a person **new to the task**: their `added_at = e.created_at` (same transaction) and no other row of theirs on that task was open until then (`removed_at = e.created_at` = only their role changed → N2) | People on the task (`removed_at is null`) |
| N2 | `revised`, everyone else on the task | 〃 |
| N3 | `sent_back`, `reopened` | 〃 |
| N4 | `blocker_cleared` and not `wp_task_blocked` | 〃 |
| N5 | `cancelled`, only when the task was published (`version > 0`) | 〃 |
| N6 | `reported_done` | Switched-on people for whom `wp_can_check` is true |
| N7 | `portion_arranged` (`line_id` = the line) | `pr_requests.requester_id` |
| N8 | `office_quantity_changed`, `office_line_cancelled`, `portion_moved`, `conflict_resolved`, `reduction_resolved` | 〃 |
| N9 | Between 7:30 and 12:00 on an `al_work_day`; `source_id` = the date, target `work` | Anyone with a task counted below |

N9 counts, at collect and again at claim: tasks to read (the person is on it, live, no `wp_acks` row for its current
version) whose `version_at` day, and tasks to check (`wp_can_check`) whose last `reported_done` day, is 1 to 3
`al_work_day`s before today. That is what stops it after three mornings, with nothing to store.

**Claim** (returns `[]` when `al_send_at(p_now) <> p_now`; first returns `sending` rows older than 10 minutes to
`waiting`; groups waiting due rows by person and target; at most `p_limit` groups; `for update skip locked`):
1. Older than 24 h past `due_at` → `dropped`, why `old`.
2. Rechecks, else `dropped`, why `changed`: the person is still `al_live`; N1/N2 still on the task, task live, current
   version not acknowledged; N3 still `sent_back` and `in_progress`; N4 still live and not blocked; N5 still
   `cancelled`; N6 `wp_can_check`; N7 that line has an arranged portion and the request is not cancelled; N8 the request
   was not cancelled by its worker (`pr_events` `request_cancelled` without `"by":"office"`); N9 a count above zero.
3. A group with an unsent N1 and an N5 → all `dropped`, why `changed`. A group with an N1 → N1's words. Otherwise the
   newest row's words. The others in the group go out with it (same `ids`).
4. No phone with `allowed` and an address → `dropped`, why `no_phone`.

**Words:** the spec's §3.1 titles. Body: the task's title; N7 `"<n> item(s) · expected Fri 26 Dec"` (`n` = distinct lines in
the group still arranged; the date is their earliest `pr_batches.delivery_on` from today on, left out when none); N8
"Open it to see what changed"; N9 `"2 tasks to read · 1 to check"`, a zero part left out, `1 task`. `open` = `target`,
except N5 → `work`. `tag` = `target`.

`al_failed`: tries 1, 2, 3 → `waiting`, due 5, 15, 60 minutes later; try 4 → `failed`, why = the error (max 300 letters).

- [ ] **Step 1: Write the failing tests.**

```js
test('B1 al_send_at: Tue 10:00 same; Tue 19:00 → Wed 7:00; Sat 20:00 and Sun 9:00 → Mon 7:00; Mon 6:59 → 7:00', …)
test('B2 publish to A and B: two N1, "New task", body = title, open and tag task:<id>; collecting twice adds nothing', …)
test('B3 revised: A (already on it) gets "Task changed", B (added in it) gets "New task"', …)
test('B3b a helper made responsible in the same edit was already on it → "Task changed", not "New task"', …)
test('B4 an "edited" event sends nothing; the actor never gets their own event', …)
test('B5 A read the task before the claim → dropped "changed", nothing claimed', …)
test('B6 A was taken off the task before the claim → dropped', …)
test('B7 published 20:00, cancelled 21:00, claim 7:00 next day → [] (Review Focus 2)', …)
test('B8 published last week, cancelled today → "Task cancelled", open work, tag task:<id>', …)
test('B9 sent back and reopened → "Task sent back"; approved again before the claim → dropped', …)
test('B10 two blockers, one cleared → nothing; the second cleared → "You can continue"', …)
test('B11 A reports done → only leader L gets "Check this work"; L reports their own → nobody', …)
test('B12 eight portions of three lines arranged → one alert, "3 items · expected Fri 26 Dec"; past dates only → "3 items"', …)
test('B13 arranged, then unarranged before the claim → dropped; office changes a quantity → "The office changed your request"', …)
test('B14 the worker cancelled the request → N8 dropped; the office cancelled its last line → N8 sent', …)
test('B15 N9: unread since Mon → Tue, Wed, Thu 7:30 one each, Fri none; none on Sat/Sun; read in between → none', …)
test('B16 switch turned on after the event → nothing; OJT O and inactive X → nothing; other company → nothing', …)
test('B17 paused → dropped "paused"; unpausing sends nothing old', …)
test('B18 claim outside 7:00–19:00 → []; row 24 h past due → dropped "old"; no allowed phone → dropped "no_phone"', …)
test('B19 failed ×1,2,3 → due +5, +15, +60 min; ×4 → failed; a claim left 10 minutes comes back', …)
test('B20 no title or body contains ₱, a price or a folder name (seed folder "Agner Residence")', …)
test('B21 authenticated cannot execute al_collect, al_claim, al_done, al_failed, al_device_gone', …)
```

- [ ] **Step 2:** Run the suite. Expected: `B` tests FAIL (`al_send_at` does not exist).
- [ ] **Step 3:** Write §2 and its grants.
- [ ] **Step 4:** Run it. Expected: all `A` and `B` `ok`.

### Task 3: Migration 0147 §3 — office alerts (S1–S3)

**Files:** Modify WEB 0147 (add §3), `al_alerts.pglite.mjs`; add "Phone alerts (0147)" to WEB `docs/DATABASE_SCHEMA.md`
in the style of its 0137 section.

**Interfaces — Consumes:** `al_queue`, `al_send_at`, `al_done`, `al_failed`. **Produces:**
- `al_office_devices(id uuid pk, user_id, owner_id, endpoint, p256dh, auth, created_at, unique (user_id, endpoint))`
- `al_office_device_save(p_endpoint text, p_p256dh text, p_auth text)`, `al_office_device_remove(p_endpoint text)` →
  jsonb; `al_office_device_has(p_endpoint text) returns boolean`. Caller must be `pr_is_office()`, else `NOT_ADMIN`.
- `al_office_claim(p_limit int default 20, p_now timestamptz default now()) returns jsonb` (service_role) →
  `[{"ids":[…],"subs":[{"id","endpoint","p256dh","auth"}],"payload":{"title","body","url","view","tag"}}]`.
  `p_limit` counts **devices**, not people.
- `al_office_device_gone(p_id uuid)` (service_role)

`al_collect` also adds, for every active owner or staff member with a device older than the event, not the actor:
S1 `submitted` where `entered_by is null` (`target request:<id>`), S2 `blocker_reported` (`blocker:<id>`, from
`detail->>'blocker_id'`), S3 `tl_problems.reported_at` (source `tl`, `problem:<id>`). Recheck: request not cancelled;
blocker not cleared; problem not closed; person still active owner or staff.

All of one person's due alerts make **one** payload. One alone: S1 "New request", or "Urgent request" when an open line is
urgent, body `"<name> · 4 items"`, view `reqQueue`; S2 "Problem on a task", `"<name> · <task title>"`, `wpBoard`; S3 "Tool
problem", `"<name> · Tool 12"` (`tl_tools.number`), `reqTools`. Several: title `"3 new requests, 1 problem, 1 tool problem"`
(zero parts left out), body "Open Dacs Web to see them", the view of the first kind present in S1, S2, S3 order. Names from
`pr_person_name`. `url` = `/admin.html?alview=<view>`, `tag` = `wm-office`.

- [ ] **Step 1: Write the failing tests.**

```js
test('C1 device save/has/remove: owner and staff yes; worker, inactive staff NOT_ADMIN', …)
test('C2 one request of 4 lines → "New request", "Juan … · 4 items", view reqQueue; an urgent line → "Urgent request"', …)
test('C3 a request the office entered → nothing', …)
test('C4 3 requests + 1 blocker for one owner → one payload "3 new requests, 1 problem"', …)
test('C5 blocker cleared, problem closed, request cancelled before the claim → dropped', …)
test('C6 a device added after the event gets nothing; two devices of one person → one payload, two subs', …)
test('C7 p_limit 1 with two people → one person now, the other next claim; other company\'s events never', …)
test('C8 staff made inactive after collecting → dropped', …)
```

- [ ] **Step 2:** Run. Expected: `C` tests FAIL. **Step 3:** Write §3 and its grants. **Step 4:** Run. Expected: all `ok`.
- [ ] **Step 5:** Run `npm run test:sql`. Expected: exit 0.

### Task 4: Reminder rules on the phone (pure Kotlin)

**Files:** Create APP `android/app/src/main/kotlin/com/dacs/workmate/alerts/ReminderRules.kt`; test
`android/app/src/test/kotlin/com/dacs/workmate/alerts/ReminderRulesTest.kt`. No Context, no `java.time` in main code.

**Interfaces — Consumes:** `WidgetState`, `manilaIsoDate` (`widget/WidgetRules.kt`). **Produces:**

```kotlin
enum class ReminderKind(val wire: String) { IN1("in1"), IN2("in2"), OUT1("out1"), OUT2("out2") }
data class Reminder(val kind: ReminderKind, val at: Long)
const val LATE_LIMIT_MS = 2L * 60 * 60 * 1000
fun remindersFrom(items: List<Map<String, Any?>>): List<Reminder>          // unknown kind or missing at: skipped
fun nextReminder(plan: List<Reminder>, now: Long): Reminder?               // earliest at > now
fun dueReminder(plan: List<Reminder>, now: Long, lastShownAt: Long): Reminder?
fun reminderFits(kind: ReminderKind, state: WidgetState): Boolean          // IN* ↔ NotTimedIn, OUT* ↔ Working
```

`dueReminder` = the latest item with `at <= now`, on today's Manila date, at most `LATE_LIMIT_MS` late, and
`at > lastShownAt`.

- [ ] **Step 1: Write the failing tests.**

```kotlin
@Test fun `on time shows R1`()                      // now = 8:50 → IN1
@Test fun `a late alarm shows only the newest`()    // now = 9:25, lastShown 0 → IN2, not IN1
@Test fun `more than two hours late shows nothing`()// now = 11:21 → null
@Test fun `yesterday's reminder never shows today`()
@Test fun `the clock moved back shows nothing twice`() // lastShownAt = 9:20, now = 8:50 → null (Review Focus 1)
@Test fun `next skips the past and is null at the end of the plan`()
@Test fun `time in reminders fit only a day with no time in`() // Working, Complete, Abandoned, Unknown, SignedOut → false
@Test fun `time out reminders fit only an open day`()
@Test fun `a kind this version does not know is skipped`()
```

- [ ] **Step 2:** Run `cd android && ./gradlew :app:testDebugUnitTest --tests "*ReminderRulesTest"`. Expected: FAIL, unresolved.
- [ ] **Step 3:** Write `ReminderRules.kt`. **Step 4:** Run again. Expected: BUILD SUCCESSFUL.

### Task 5: Reminders that fire (Android)

**Files:** Create `AlertStore.kt`, `ReminderScheduler.kt`, `ReminderReceiver.kt`, `AlertNotifier.kt`, `AlertsBridge.kt` in
`…/alerts/`; `android/app/src/main/res/values/alert_strings.xml`; `res/drawable/ic_alert.xml` (white Gable-frame mark, 24 dp).
Modify `AndroidManifest.xml`, `MainActivity.kt`, `widget/TimeWidgetProvider.kt` (`readSnapshot` becomes `internal`).

**Interfaces — Produces:**
- `AlertStore(context)`: SharedPreferences `workmate_alerts`: `userId: String?`, `plan: List<Reminder>`, `lastShownAt: Long`,
  `clear()`
- `ReminderScheduler.scheduleNext(context)`, `.cancel(context)`: one `RTC_WAKEUP` alarm, for `nextReminder`
- `AlertNotifier`: channels `time` "Time In and Time Out" and `news` "Tasks and requests" (both high importance);
  `showReminder(kind)`, `cancelReminder()`, `showNews(alert: NewsAlert)` (Task 9), `showTest()`, `cancelAll()`
- Channel `com.dacs.workmate/alerts` (`AlertsBridge`): `apply {userId, reminders:[{kind, at}]}` (saves, schedules),
  `clear` (store, alarm, shown alerts), `todayChanged` (cancels a shown reminder that no longer fits), `showTest`,
  `register` → `String?` (Task 9; returns null now)

**Fixed points:**
- Manifest: `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`, `USE_EXACT_ALARM`, and `SCHEDULE_EXACT_ALARM` with
  `android:maxSdkVersion="32"`. One receiver, `exported="false"`: the alarm's own action, `BOOT_COMPLETED`,
  `MY_PACKAGE_REPLACED`, `TIME_SET`, `TIMEZONE_CHANGED`. The last four only call `scheduleNext`.
- `setExactAndAllowWhileIdle` when allowed (`SDK < 31 || canScheduleExactAlarms()`), else, or on `SecurityException`,
  `setAndAllowWhileIdle`.
- On the alarm: read the widget snapshot and state for today; show if `dueReminder` is not null and `reminderFits`; save
  `lastShownAt`; always `scheduleNext`. Any exception is logged and never crashes the app.
- One notification id for all four reminders (R2 replaces R1), `setAutoCancel(true)`, `VISIBILITY_PUBLIC`. The tap is
  `MainActivity` with `EXTRA_START_FLOW` `IN`/`OUT`, flags as `TimeWidgetProvider.tapIntent`, its own request code,
  `FLAG_IMMUTABLE`.
- Strings: the spec's §3.1 R1–R4 words; test alert "Test alert" / "Gumagana ang alerts sa phone na ito."

- [ ] **Step 1:** Write them. **Step 2:** Run `./gradlew :app:testDebugUnitTest`. Expected: BUILD SUCCESSFUL (all suites).
- [ ] **Step 3:** Run `flutter build apk --debug`. Expected: `Built …app-debug.apk`.

### Task 6: `AlertsController` and sign-in / sign-out (Dart)

**Files:** Create APP `lib/alerts/alerts_remote.dart`, `alerts_native.dart`, `alerts_controller.dart`; tests
`test/alerts/alerts_controller_test.dart`, `test/alerts/alerts_fakes.dart`. Modify `lib/app_controller.dart`, `lib/main.dart`,
`lib/app.dart`, `test/app_controller_test.dart`.

**Interfaces — Consumes:** Task 1 rpcs; Task 5 channel. **Produces:**

```dart
class AlertsPlan { const AlertsPlan({required this.on, this.reminders = const []}); final bool on; final List<ReminderTime> reminders; }
class ReminderTime { const ReminderTime(this.kind, this.at); final String kind; final DateTime at; }
abstract interface class AlertsRemote {               // SupabaseAlertsRemote: 15 s timeout, throws with no session
  Future<AlertsPlan> me();
  Future<void> saveDevice({required String installId, String? address, required bool allowed, required int version});
  Future<void> removeDevice(String installId);
}
abstract interface class AlertsNative {               // ChannelAlertsNative
  Future<void> apply(String userId, List<ReminderTime> reminders);
  Future<void> clear(); Future<void> todayChanged(); Future<void> showTest(); Future<String?> register();
}
abstract interface class NotificationPermission { Future<bool> allowed(); Future<bool> request(); Future<void> openSettings(); }
class AlertsController extends ChangeNotifier {
  AlertsController({required AlertsRemote remote, required AlertsNative native, required NotificationPermission permission,
      required SharedPreferences prefs, required int versionCode, String Function()? newId});
  bool get on; bool get allowed; bool get shouldAsk;
  void onAppState(AppState state); Future<void> refresh(); Future<bool> turnOn(); Future<void> notNow();
  Future<void> sendTest(); Future<void> openPhoneSettings(); Future<void> signingOut();
}
```

`AppController` gains `Future<void> Function()? onSigningOut`, awaited in `signOut()` before `auth.signOut()`, at most 4
seconds, every error ignored. Phone keys: `alerts_on.<userId>`, `alerts_asked.<userId>`, `alerts_install` (random UUID, kept).

**Rules:** `Ready` → `refresh()`: `me()`, save `on`, `native.apply` (or `clear` when off), then `allowed`, `register()` when on and
allowed, `saveDevice`. `Starting`, `NeedsTerms`, `TermsUnavailable` → leave as is. Every other state → `native.clear()` and
forget `alerts_on.<that user>`. Unreachable → the saved `on`; the phone keeps the plan it has. An answer that arrives after
the account changed is thrown away. `shouldAsk` = on, not allowed, never asked for this user. `turnOn()` marks asked, requests,
and opens the phone's settings when Android no longer shows its question. No method throws.

- [ ] **Step 1: Write the failing tests.**

```dart
test('Ready with the switch on: plan applied for u1, device saved with allowed and version', …);
test('switch off: native cleared, no device saved, shouldAsk false', …);
test('offline: the saved answer counts and the phone keeps its plan (no apply, no clear)', …);
test('offline and nothing saved: off', …);
test('sign-out: signingOut removes the device, then SignedOut clears the phone and forgets alerts_on.u1', …);
test('the Terms screens and Starting change nothing; BuyerReady clears', …);
test('u1\'s answer arriving after u2 signed in is ignored', …);
test('shouldAsk once: after notNow or turnOn it stays false for u1, and is true for u2', …);
test('a throwing native or permission never escapes refresh, turnOn or sendTest', …);
// app_controller_test.dart
test('signOut waits for onSigningOut before the backend, and a hanging one delays it at most 4 seconds', …);
```

- [ ] **Step 2:** Run `flutter test test/alerts test/app_controller_test.dart`. Expected: FAIL (missing files).
- [ ] **Step 3:** Write them. In `main.dart`: build inside `try` (failure → `alerts` stays null), add the controller listener like
  `toolsWipe`, call `refresh()` from `onResumed`, and `native.todayChanged()` inside `publishWidget` after the publish.
- [ ] **Step 4:** Run again. Expected: PASS. Then `flutter analyze`: no issues.

### Task 7: Asking for permission, and Profile's Phone alerts

**Files:** Create APP `lib/alerts/ui/alerts_ask_sheet.dart`, `alerts_sheet.dart`; test `test/alerts/alerts_ui_test.dart`. Modify
`lib/ui/home_shell.dart`, `lib/profile/profile_screen.dart`.

**Interfaces — Consumes:** `AlertsController`. **Produces:** `showAlertsAskSheet(BuildContext, AlertsController)`,
`showAlertsSheet(BuildContext, AlertsController)`; `HomeShell(alerts:)`, `ProfileScreen(alerts:)`, both nullable.

- Ask sheet (`WmSheetFrame`): title "Get alerts from WorkMate?", text "We remind you to Time In and Time Out, and tell you about
  new tasks." (OJT: "We remind you to Time In and Time Out."), `WmSheetButton` "Turn on alerts", text button "Not now". Closing it
  any other way counts as "Not now".
- It opens over Home only: `shouldAsk`, tab Home, no flow, no route on top, `!(_prompt?.wanted ?? false)` and no password route. Checked
  when the controller changes, a flow ends, the password route closes, and after the first frame. Once per shell.
- Profile row under ACCOUNT, key `profile-alerts`, only when `alerts.on`: title "Phone alerts", subtitle "On" or "Off · Tap to turn on".
  Its sheet: the state, "Turn on alerts" or "Open phone settings", and "Send a test alert" (only when allowed).

- [ ] **Step 1: Write the failing tests:** asks once on Home and "Not now" never asks again; never during a Time In and asks when
  it ends; never over the password prompt; switch off shows no row and no question; the row says On / Off; the test button calls
  `showTest`; OJT text has no "tasks"; existing `home_shell_test.dart` and `profile_screen_test.dart` pass unchanged.
- [ ] **Step 2:** Run `flutter test test/alerts test/ui test/profile`. Expected: new tests FAIL. **Step 3:** Write. **Step 4:** Run.
  Expected: PASS.

---

## Part 2 — News

### Task 8: A tap opens the right screen

**Files:** Create APP `lib/alerts/alert_target.dart`; test `test/alerts/alert_target_test.dart`. Modify `MainActivity.kt`, `lib/app.dart`,
`lib/ui/home_shell.dart`, `lib/main.dart`.

**Interfaces — Produces:**
- Kotlin: extra `AlertNotifier.EXTRA_OPEN = "com.dacs.workmate.extra.OPEN"`; `com.dacs.workmate/launch` gains `takeOpen` →
  `String?`, taken once, with the same Recents and restore guards as `takeStartFlow`.
- Dart: `sealed class AlertTarget` (`OpenTask(id)`, `OpenRequest(id)`, `OpenWork()`), `AlertTarget? alertTargetFrom(String? raw)`,
  `class AlertInbox extends ChangeNotifier { AlertTarget? pending; void put(AlertTarget); void clear(); }`,
  `StartFlowDecision resolveAlert(AppState state, {required bool flowOpen, required bool promptOpen})`, `HomeShell(openRequests:)`.

**Rules:** `Starting` → wait; not `Ready`, a flow open, or the password prompt open → drop. Otherwise open without popping anything (P5):
with nothing on top, first select the tab (My Work or Requests). Task: refresh, then `openTask` when it is in the list, else just My Work.
Request: refresh, then the same opener `_openNeed` uses (easy or old), else just Requests. No My Work or Requests module → drop.
`app.dart` mirrors `_takeLaunch` and `_gateStartFlow`.

- [ ] **Step 1: Write the failing tests.**

```dart
test('task:<uuid>, request:<uuid> and work parse; empty, "task:", "tool:1" and null do not', …);
test('Starting waits; SignedOut, NeedsTerms, TermsUnavailable, BuyerReady drop', …);
testWidgets('a task target opens that task; an unknown id lands on My Work', …);
testWidgets('a request target opens it in the old look and in Easy Requests', …);
testWidgets('a target during Time In is dropped and the flow is untouched', …);
testWidgets('a target while Compose has typed text opens on top; closing it shows the text again', …); // Review Focus 4
```

- [ ] **Step 2:** Run `flutter test test/alerts test/widget test/ui`. Expected: FAIL. **Step 3:** Write. **Step 4:** Run. Expected: PASS.

### Task 9: News arrives on the phone (Firebase)

**Files:** Create APP `…/alerts/NewsRules.kt`, `NewsService.kt`; test `…/alerts/NewsRulesTest.kt`. Modify `AlertsBridge.kt`,
`AlertNotifier.kt`, `AndroidManifest.xml`, `android/settings.gradle.kts`, `android/app/build.gradle.kts`, APP `README.md`.

**Interfaces — Consumes:** `AlertStore.userId`, `EXTRA_OPEN`. **Produces:**

```kotlin
data class NewsAlert(val title: String, val body: String, val open: String, val tag: String, val silent: Boolean)
fun newsFrom(data: Map<String, String>, signedInAs: String?, now: Long): NewsAlert?
```

`newsFrom` is null when `data["user"] != signedInAs`, nobody is signed in, or the title is blank. `silent` = Manila hour outside 7–18 (P4).

**Fixed points:**
- `com.google.gms.google-services` `4.6.0 apply false` in settings; in the app module apply it only when `google-services.json` exists
  (P8). `platform("com.google.firebase:firebase-bom:35.1.0")` + `firebase-messaging`. If Kotlin 2.2.20 or AGP 8.11.1 refuses it, use the
  highest BoM that builds and has `onRegistered` (messaging 25.1.0 or later), and note it in the README; do not upgrade the toolchain.
- Manifest meta-data `firebase_messaging_installation_id_enabled` = true, `firebase_messaging_auto_init_enabled` = false: a phone
  contacts Google only once alerts are on. Service `exported="false"`, `com.google.firebase.MESSAGING_EVENT`. No Analytics.
- `register`: `FirebaseApp.getApps(context).isEmpty()` → null; else `FirebaseMessaging.getInstance().register()`, then the
  installation id; any failure or 15 seconds → null.
- `NewsService.onMessageReceived` → `newsFrom` → `AlertNotifier.showNews` (channel `news`, notification tag = `tag`, tap `EXTRA_OPEN`).
  No Flutter engine, no network.

- [ ] **Step 1: Write the failing tests:** right user → alert with all four fields; another user → null (Review Focus 3); signed out →
  null; blank title → null; 7:00 and 18:59 not silent, 19:00 and 6:59 silent.
- [ ] **Step 2:** Run `./gradlew :app:testDebugUnitTest --tests "*NewsRulesTest"`. Expected: FAIL. **Step 3:** Write.
- [ ] **Step 4:** Run `./gradlew :app:testDebugUnitTest`, then `flutter build apk --debug` **without** `google-services.json`.
  Expected: both succeed.

### Task 10: The sender — Edge Function `wm-alerts`

**Files:** Create WEB `supabase/functions/wm-alerts/index.ts`, `fcm.mjs`; test `tests/wm-alerts-fcm.test.mjs`.

**Interfaces — Consumes:** `al_collect`, `al_claim`, `al_done`, `al_failed`, `al_device_gone`. **Produces** (`fcm.mjs`, WebCrypto only, runs
in Node and Deno):

```js
export async function signedJwt(account, nowSeconds)      // RS256; scope https://www.googleapis.com/auth/firebase.messaging, aud = account.token_uri, exp +3600
export function messageFor(group, address, ttlSeconds)    // {message:{fid, data:{user,title,body,open,tag}, android:{priority:'HIGH', ttl:'<n>s'}}}
export function ttlUntilEvening(nowMs)                    // seconds to 19:00 Manila, at least 60
export function answerOf(status, body)                    // 'sent' | 'gone' (404 UNREGISTERED, 403 SENDER_ID_MISMATCH) | 'retry'
```

**`index.ts`** follows `sr-report-email`: POST only, `sameKey` against `REPORT_EMAIL_KEY` (P7), no secret ever in an answer or log.
Always runs `al_collect` (office alerts need it too). No `FIREBASE_SERVICE_ACCOUNT` → `{ok:true, skipped:"FIREBASE_SERVICE_ACCOUNT not set"}`
and nothing is claimed. Otherwise claim 20, get one access token, send each address to
`https://fcm.googleapis.com/v1/projects/<project_id>/messages:send`. A group with one `sent` → `al_done`; all `gone` →
`al_device_gone` each, `al_done`; otherwise `al_failed`. One failing group never stops the rest.

- [ ] **Step 1: Write the failing tests** (`node tests/wm-alerts-fcm.test.mjs`, a key pair made in the test): the JWT verifies with the
  public key and has the exact scope, `aud` and `exp`; `messageFor` deep-equals the shape above and every `data` value is a string;
  `ttlUntilEvening` at 18:59:30 → 60, at 10:00 → 32400; `answerOf(404, UNREGISTERED)` → gone, `(400)`, `(429)`, `(503)` → retry,
  `(200)` → sent.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Write both files. **Step 4:** Run. Expected: PASS.

---

## Part 3 — Office

### Task 11: The `dacs-notify` worker

**Files:** Modify WEB `cloudflare-worker-notify/worker.js`, `SETUP.md`; test in `tests/phone-alerts-web.test.js` (load the worker and
stub `fetch` as `tests/site-report-push.test.js` does).

**Interfaces — Consumes:** `wm-alerts`; `al_office_claim`, `al_done`, `al_failed`, `al_office_device_gone`. **Produces:** `alNewsRun(env)`,
`alOfficeRun(env)`, exported like `srRun`; `/run?job=alerts`.

The `*/5` branch becomes `Promise.allSettled([srEmailRun(env), alNewsRun(env).then(() => alOfficeRun(env))])`; if `alNewsRun` fails,
`alOfficeRun` still runs. No new cron. `alOfficeRun` claims 20 devices, sends with `sendPush`, 404/410 → `al_office_device_gone`; a person
with one accepted push, or only dead devices → `al_done`; else `al_failed`. Payloads get the existing `icon` and `badge`.

- [ ] **Step 1: Write the failing tests:** the five-minute run calls all three; a failing `sr-report-email` does not stop alerts, and
  the reverse; 410 removes the device; `wrangler.toml` still has exactly the four crons. **Step 2:** Run
  `node tests/phone-alerts-web.test.js`. Expected: FAIL. **Step 3:** Write. **Step 4:** Run. Expected: PASS.

### Task 12: Dacs Web screens

**Files:** Create WEB `js/phone-alerts.js`, `css/phone-alerts.css`. Modify `js/user-navigator.js`, `js/attendance-admin.js` (`attRenderProjects`),
`js/requests-admin-queue.js`, `js/push-notify.js`, `service-worker.js` (`SW_VERSION`, `data.view`), `admin.html` (script, style, `?v=`
bumps). Test: `tests/phone-alerts-web.test.js`.

**Interfaces — Produces:** `window.PhoneAlerts = { companyList(), set(uid, on), settings(), saveSettings(s), phoneWords(state), settingsCardHtml(s),
wireSettingsCard(host), deviceSwitchHtml(state), wireDeviceSwitch(host), deviceHas(endpoint) }`, the only caller of `al_*` in the site, with a
pure half exported for Node as in `site-report-core.js`.

- **Navigator:** a "Phone alerts: On / Off" button copied from the Easy Requests one (main owner; worker and team leader rows), and under it, when
  on: `ready` "Phone ready", `reminders` "Reminders only", `off` "Alerts are off on the phone", `none` "Not set up yet".
- **Sites & schedule:** `aside:` card "Phone alerts": four time boxes with a switch each, seven day chips, "Pause all alerts", Save. Staff see it
  read-only. Text under it: "Phones get a change the next time WorkMate opens with internet." `BAD_TIMES` → "The times must go from earliest to
  latest."; `BAD_DAYS` → "Choose at least one day."
- **Request queue:** "Alert this device" in `toolbar`, beside the batch box, for owner and staff. Copy `togglePush` from `daily-reports-admin.js`
  (ask permission inside the tap, before any await).
- **`push-notify.js`:** `_srEndpointStillUsed` also asks `PhoneAlerts.deviceHas` (Review Focus 5).
- **Tap:** the service worker passes `view`; an open window gets `{type:'al-open', view}`, a new one opens `?alview=`. `phone-alerts.js` calls
  `switchView(view)` once the app is ready (retry like `_pmRunDeepLink`), only for `reqQueue`, `wpBoard`, `reqTools`, then cleans the address.

- [ ] **Step 1: Write the failing tests:** `phoneWords` for the four states; card HTML from defaults and with an empty time; only the three views
  open; `_srEndpointStillUsed` is true when only `deviceHas` is; no `rpc('al_` outside `phone-alerts.js`; 0147 has no `allowed_modules`, no peso column,
  and every function sets `search_path`.
- [ ] **Step 2:** Run it. Expected: FAIL. **Step 3:** Write. **Step 4:** Run it, then `npm test` and every `tests/*web*.test.js`. Expected: PASS.
- [ ] **Step 5:** Serve the site locally and look at all three places at 1440 and 390 px wide. Expected: nothing overlaps, existing buttons unchanged.

---

## Part 4 — Finish

### Task 13: Version, build, live steps

- [ ] **Step 1:** Set `version: 0.24.0+1041`. Confirm 1041 is above the newest row in live `app_releases`.
- [ ] **Step 2:** Run `flutter analyze`, `flutter test`, `./gradlew :app:testDebugUnitTest`, WEB `npm test`, `npm run test:sql`. Expected: all pass.
- [ ] **Step 3 (owner):** Create the Firebase project; add Android apps `com.dacs.workmate` and `com.dacs.workmate.debug`; put
  `google-services.json` in APP `android/app/`; save the private key as the Supabase secret `FIREBASE_SERVICE_ACCOUNT`. Never in chat or git.
- [ ] **Step 4:** Run `flutter build apk --release`. Expected: under 50 MB. Over → stop and tell the owner.
- [ ] **Step 5: Live, one yes each, in this order:** migration 0147 → `wm-alerts` (`--no-verify-jwt`) → the worker → Dacs Web. Everyone's switch is off,
  so nothing is sent.
- [ ] **Step 6: Phone test** with the debug APK, switch on for W-0005 and W-0007 only. For reminders, set the four times a few minutes ahead.

| Check | Expected |
|---|---|
| Not timed in, app closed | R1, then R2 in its place; the tap opens Time In |
| Time In with no signal | No R2; R3 comes later |
| Restart the phone before a reminder | It still comes |
| Publish a task to W-0005 | "New task" within about 5 minutes; the tap opens it |
| Sign out in airplane mode, sign in as W-0007, publish to W-0005 | Nothing shows |
| Tap a news alert with a half-written request open | Task on top; the request is still there |
| Send a request from the phone | "New request" on the owner's device |

- [ ] **Step 7:** Owner's yes → publish `0.24.0+1041` (required for every phone) → turn the switch on for the crew, person by person.
- [ ] **Step 8:** Record the result in the spec's Status line.
