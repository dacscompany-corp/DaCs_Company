# Easy Requests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Workers the office switches on get a shopping-style Requests tab ("Easy Requests") in WorkMate; everyone
else keeps today's screens.

**Architecture:**
- **One server switch** (migration 0137, the OJT switch's pattern without its events table), set by the main owner in
  Users → Navigator. The phone reads it at launch, sign-in and Terms (`EasyRequestsAccess`, a copy of `OjtAccess`).
- **New screens in `lib/requests/easy/`** on top of the unchanged request engine:
  - `EasyRequestsController` holds the basket (one draft, edited through today's `ComposeController`) and the
    Deliver to choice.
  - Pure rule files decide the type tiles, card looks, tracking status and Fix it.
- `HomeShell` builds the Easy tab or today's tab from that launch's answer.
- **Two repos:** Dacs Web (migration, Navigator) and Dacs WorkMate (Flutter, base `0b9f15d`, 0.21.0+1035).

**Tech Stack:** Flutter/Dart (`flutter test`, `flutter analyze`), `shared_preferences`; Postgres/Supabase (PGlite
suites, `npm run test:sql`); vanilla JS (`npm test`).

**Spec:** `docs/superpowers/specs/2026-12-15-workmate-easy-requests-design.md` (Dacs Web; approved 15 Dec 2026). Read
it first; this plan argues from it and cites its sections (§) and calls (C1–C23).
- Layout, sizes and colours come from the canvas board **"Modern version"**
  (https://claude.ai/code/artifact/70aa147a-7833-4056-86b1-e133d5833e33).
- The board uses sample data only.

## Global Constraints

- **No `git commit` or `git push`.** The owner commits by hand. Leave every change uncommitted.
  - Never stage or revert the uncommitted edits other people have in Dacs Web (`CLAUDE.md`, `admin.html`,
    `docs/DATABASE_SCHEMA.md`, `js/*` …).
  - In those files, only add your own lines.
- **The old look does not change.** `requests_screen.dart`, `compose_screen.dart`, `item_editor_screen.dart`,
  `request_sheet.dart` and `request_openers.dart` keep their behaviour. A worker with the switch off sees no
  difference.
- **The engine does not change** except C22's additive method (Task 4) and the attendance read (Task 5).
  - Easy screens call `ComposeController`, `RequestsController` and `RequestsApi` methods with the same arguments the
    old look would for the same choices.
  - Existing tests stay untouched. The only exceptions are the shared fakes (`test/requests/request_fakes.dart`,
    `test/attendance/fakes.dart`), which gain the new methods.
- **Words:** every new string lives in `lib/requests/easy/easy_copy.dart`, English only, and uses the spec's words
  verbatim (§6). No Tagalog, no mono capital labels.
- **Look** (§7):
  - `WmColors` and Barlow.
  - Body 15–17 pt; titles 21–24 pt, weight 800.
  - Main buttons 56–64 px tall; every tap target at least 44 px.
  - Cards are white, 20–22 px corners, a soft shadow and no hard border.
  - Every icon has a word next to it.
- **Migration:** `supabase/migrations/0137_easy_requests_switch.sql`. Check that 0137 is still the next free number.
  It must be idempotent. **The implementer never applies it live** (Task 14 is the owner's step).
- **Error codes** are exact strings, raised as `raise exception '<CODE>' using errcode = 'P0001'`:
  - `NOT_MAIN_OWNER`, `USER_NOT_FOUND`, `EASY_ROLE_NOT_ALLOWED` for the set function;
  - `NOT_ADMIN` for the company list.
- **Never read `profiles.allowed_modules`** for this switch (0098, F5).
- **Phone keys,** per account, in `SharedPreferences`:
  - `req_easy.<workerId>`: the switch;
  - `req_easy.basket.<workerId>`: the basket pointer;
  - `req_easy.deliver.<workerId>`: the last Deliver to.
- **Dates:** Manila days come from `WorkDate.of(...)`. Calendar dates show with `calendarDay` (request_status.dart).
  Instants show with `dayMonth` / `clockTime` (attendance/ui/formats.dart).
- **Version** `0.22.0+1036`. Build with `flutter build apk --release`, never `--split-per-abi`.
- **Green means:**
  - WorkMate: `flutter analyze && flutter test`;
  - Dacs Web: `npm test` and `npm run test:sql`.

## Decisions this plan makes (where the spec left the how open)

- **P1, See my request (C22, second half).** The Sent screen follows the request by **`drafted_at`**:
  - The server keeps the draft's `createdAt` as `drafted_at` (`submitPayload`), and `RemoteRequest.draftedAt` reads
    it back.
  - `request_link` cannot be used: the repository deletes it as soon as a fresh list shows the request
    (`request_repository.dart` `myRequests`).
  - So this half needs no API change.
- **P2, Ask again (C7)** comes from the worker's **own** recent requests:
  - Only lines whose catalogue item is still in the list.
  - The link is `ref_kind 'request_line'` with the line's id. 0090 accepts it, and drops it quietly if it is not
    visible.
  - This gives "Last time: <amount> <unit>" (`HistoryLatest` has no amount) and works offline.
  - **See all** still opens Find previous.
- **P3, Basket pointer (C16, C21).** Stored per account, with three values:
  - never set → C16's rule: the last-changed draft;
  - `''` → empty (after Send, Save for later, Empty);
  - an id → that draft, while it is still unsent.
- **P4, when the switch is read.** At launch, sign-in and Terms only.
  - `refreshOjt` keeps the answer it has.
  - `HomeShell` reads it once, in `initState`.
- **P5, held items wait for different scopes.** The chip reads "<n> items wait for their part of the work to start".
- **P6, opening a draft over a basket that has items.** It says "Your earlier basket is kept in My requests."
- **P7, Fix it when `returnToDrafts` refuses.** Nothing changes, and a toast says "This request can't be changed
  now. Pull down to refresh."
- **P8, Sent screen wait.** It waits up to 4 s for the request to reach the office before it shows "Saved on this
  phone".
- **P9, photos before the basket exists.** A new item's photos are filed under the basket's future draft id, taken
  from `api.newDraft()` and held, not saved. Closing the sheet with X discards them.

## Review Focus

1. **The app comes back to the front after the office changed the worker's OJT answer.**
   - `refreshOjt` re-emits `Ready`, and it must keep `easyRequests`. Otherwise the look flips mid-request.
   - *Pinned in Task 3:* `refreshOjt keeps easyRequests`.
2. **A saved basket pointer names a draft that is no longer unsent.** It was sent or deleted from the old look while
   the switch was off.
   - Expected: an empty basket, no crash, and the pointer reset to `''`.
   - *Pinned in Task 9:* `a stale basket pointer gives an empty basket`.
3. **Send is tapped twice quickly.**
   - Expected: one request queued.
   - *Pinned in Task 11:* `Send twice queues one request`.
4. **Fix it on a request that has in fact landed, or is still sending** (`returnToDrafts` false).
   - Expected: the basket is untouched and nothing is duplicated.
   - *Pinned in Task 9* (`fixIt refused leaves the basket alone`) and *in Task 11* (`Fix it refused shows the toast`).
5. **Decimal and typed amounts.**
   - "2.5" with + gives "3.5". − is off at 1 and at 0.5.
   - Typed "abc" blocks Add with "Enter how many.".
   - *Pinned in Task 10:* `stepper keeps decimals` and `a typed amount the server would refuse blocks Add`.

---

## File Structure

**Dacs Web**

| File | Change | Responsibility |
|---|---|---|
| `supabase/migrations/0137_easy_requests_switch.sql` | Create | Table and three functions |
| `supabase/tests/easy_requests.pglite.mjs` | Create | Server tests |
| `js/user-navigator.js` | Modify | The Easy Requests switch |
| `tests/easy-requests-web.test.js` | Create | Navigator and migration source checks |
| `package.json` | Modify | Add both suites |
| `supabase/migrations/README.md`, `docs/DATABASE_SCHEMA.md` | Modify | Documentation |

**Dacs WorkMate**

| File | Change | Responsibility |
|---|---|---|
| `lib/requests/easy_requests_access.dart` | Create | Learn and keep the switch |
| `lib/app_controller.dart`, `lib/app.dart`, `lib/main.dart` | Modify | `Ready.easyRequests` |
| `lib/requests/data/requests_db.dart`, `request_repository.dart`, `requests_api.dart` | Modify | C22: last-changed draft |
| `lib/attendance/domain/attendance_record.dart`, `data/attendance_api.dart`, `data/attendance_repository.dart`, `lib/widget/widget_aware_attendance.dart` | Modify | C23: today's time-in folder |
| `lib/requests/easy/easy_copy.dart` | Create | Every Easy string |
| `lib/requests/easy/type_tiles.dart` | Create | C14 tiles, icons, colours, search |
| `lib/requests/easy/easy_status.dart` | Create | Card looks, tracking status, tracker, item pills |
| `lib/requests/easy/easy_rules.dart` | Create | Deliver to default, Ask again, Fix it plan, urgent days, landed request |
| `lib/requests/easy/easy_basket_store.dart` | Create | The basket pointer and last Deliver to |
| `lib/requests/easy/easy_controller.dart` | Create | `EasyRequestsController` |
| `lib/requests/easy/easy_widgets.dart` | Create | Tiles, pills, 4-part bar, basket bar, big stepper, cards |
| `lib/requests/easy/easy_item_list_screen.dart`, `easy_item_sheet.dart`, `easy_write_it_sheet.dart`, `easy_deliver_to_sheet.dart` | Create | §6.3–6.5 |
| `lib/requests/easy/easy_basket_screen.dart`, `easy_sent_screen.dart`, `easy_track_screen.dart`, `easy_openers.dart` | Create | §6.6–6.7 |
| `lib/requests/easy/easy_home_screen.dart` | Create | §6.1 |
| `lib/ui/home_shell.dart` | Modify | Pick the tab's look; Home shortcuts (C10) |
| `pubspec.yaml` | Modify | `0.22.0+1036` |

Tests go in `test/requests/easy/` unless a task names another file.

---

## Part A — Server and office (Dacs Web)

### Task 1: Migration 0137 and its tests

**Files:**
- Create: `supabase/migrations/0137_easy_requests_switch.sql`
- Create: `supabase/tests/easy_requests.pglite.mjs`
- Modify:
  - `package.json`: append `&& node supabase/tests/easy_requests.pglite.mjs` to `test:sql`;
  - `supabase/migrations/README.md`: canonical order, 0137;
  - `docs/DATABASE_SCHEMA.md`: a new section for the table and its functions. Add only.

**Interfaces:**
- **Produces:**
  - **Table** `req_easy_accounts(user_id uuid primary key references auth.users(id) on delete cascade, owner_id uuid
    not null, set_by uuid not null, set_at timestamptz not null default now())`.
    - A row present means the switch is on.
    - RLS on, no policies, and all privileges revoked from `public`, `anon` and `authenticated`.
  - **`req_easy_me() returns boolean`:** `auth.uid() is not null and exists (row for auth.uid())`.
  - **`req_easy_set(p_user uuid, p_on boolean) returns jsonb`** returns `{"user_id": p_user, "easy": p_on}`. Checks, in
    order:
    - `ojt_is_main_owner()` → `NOT_MAIN_OWNER`;
    - the target exists with `profiles.owner_id = auth.uid()` → `USER_NOT_FOUND`;
    - the target's role is in (`worker`, `teamLeader`) → `EASY_ROLE_NOT_ALLOWED`.
    - Then: on inserts with `on conflict do nothing`; off deletes.
  - **`req_easy_company_list() returns uuid[]`:** like `ojt_company_list` (0129):
    - an owner reads their own company; staff read their `owner_id`'s company;
    - anyone else gets `NOT_ADMIN`;
    - the ids come back sorted, `'{}'` when none.
  - All three are `security definer set search_path = public`. `revoke all … from public`, and from `anon` in the
    guarded `do` block. `grant execute … to authenticated`. Copy the block shape of 0129 lines 272–297.

- [ ] **Step 1: Write the failing tests** in `supabase/tests/easy_requests.pglite.mjs`. Copy the SETUP of
  `ojt_office.pglite.mjs`:
  - PGlite with an `auth` schema, `auth.uid()` from `test.uid`, roles `anon` and `authenticated`, and an `as(db, uid)`
    helper;
  - `profiles` with live columns;
  - `is_owner()`, `is_staff()` and `ojt_is_main_owner()` lifted verbatim from 0129.

  Then run 0137 verbatim. People: `OWNER` (main owner); `SUB` (owner role, `owner_id = OWNER`); `STAFF`, `WORKER`,
  `LEADER` (`owner_id = OWNER`); `OUTSIDER` (another company).

```js
await test('E1 req_easy_set: main owner turns it on and off; on twice is one row', async () => {
  await as(db, OWNER);
  eq((await one(db, `select req_easy_set($1, true) r`, [WORKER])).r, { user_id: WORKER, easy: true });
  await one(db, `select req_easy_set($1, true)`, [WORKER]);
  await as(db, null);
  eq((await one(db, `select count(*)::int n from req_easy_accounts where user_id = $1`, [WORKER])).n, 1);
  await as(db, OWNER);
  eq((await one(db, `select req_easy_set($1, false) r`, [WORKER])).r, { user_id: WORKER, easy: false });
});
await test('E2 req_easy_set: staff and a sub-owner are refused NOT_MAIN_OWNER', ...);
await test('E3 req_easy_set: staff or owner target → EASY_ROLE_NOT_ALLOWED; leader target is allowed', ...);
await test('E4 req_easy_set: a person of another company → USER_NOT_FOUND', ...);
await test('E5 req_easy_me: true for the caller only when their own switch is on; false with no session', ...);
await test('E6 req_easy_company_list: owner and staff get the ids; a worker → NOT_ADMIN', ...);
await test('E7 req_easy_accounts: authenticated cannot select or insert directly', ...);   // "permission denied"
await test('E8 anon cannot execute any of the three functions', ...);
```

- [ ] **Step 2: Run** `node supabase/tests/easy_requests.pglite.mjs`. Expected: FAIL, because 0137 does not exist.
- [ ] **Step 3: Write 0137.**
  - **Header in house style:** purpose; owner decisions with the date (15 Dec 2026, from spec §2); "outside the money
    model"; spec path; test path; "Run after 0136."; "Idempotent: safe to re-run."
  - **Table:** `create table if not exists`.
  - **Functions:** `create or replace function`.
- [ ] **Step 4: Run** `node supabase/tests/easy_requests.pglite.mjs`, then `npm run test:sql`. Expected: E1–E8 pass,
  and every other suite still passes.

### Task 2: The Easy Requests switch in Users → Navigator

**Files:**
- Modify `js/user-navigator.js`, beside the OJT switch:
  - state near line 31;
  - load near line 117;
  - button near line 190;
  - row near line 219;
  - handler near line 238.
- Create `tests/easy-requests-web.test.js` (source-level, like `tests/ojt-web.test.js`), and append
  `&& node tests/easy-requests-web.test.js` to `package.json` `test`.

**Interfaces:**
- **Consumes:** `req_easy_company_list()` and `req_easy_set(uuid, boolean)` from Task 1.
- **Produces:**
  - **State:** `_easy` (a Set), `_easyLoaded`, `const _easyRoles = ['worker', 'teamLeader']`.
  - **Loading:** exactly like `_ojt`, only when `window.currentUserRole === 'owner'`. On failure:
    `console.warn('UserNavigator: Easy Requests switch unavailable —', …)`, and the switch stays hidden.
  - **Row button:** `Easy Requests: On` / `Easy Requests: Off`, same classes as the OJT button, only for
    `_easyRoles`. Tooltips:
    - On: `"Easy Requests: this worker's Requests tab uses the easy look. It changes the next time WorkMate opens. Click to turn off."`
    - Off: `"Click to give this worker the easy Requests look."`
  - **`window.unToggleEasy(uid, on)`** calls `rpc('req_easy_set', { p_user: uid, p_on: !!on })` and updates `_easy`.
    On error it shows `alert('Could not change the Easy Requests switch: ' + …)` with these words:
    - `NOT_MAIN_OWNER`: "Only the main owner can change the Easy Requests switch."
    - `EASY_ROLE_NOT_ALLOWED`: "Easy Requests is only for workers and team leaders."
    - `USER_NOT_FOUND`: "That person was not found in your company."

- [ ] **Step 1: Write the failing tests:**

```js
test('navigator: the button calls req_easy_set with the uid and the new state', () => {
  ok(/rpc\('req_easy_set', \{ p_user: uid, p_on: !!on \}\)/.test(read('js/user-navigator.js')));
});
test('navigator: the list loads only for the owner role, and a failure hides the switch', ...);
test("navigator: the button shows only for _easyRoles = ['worker', 'teamLeader']", ...);
test('navigator: each error code has its sentence', ...);
test('0137: every function is security definer with search_path public; no allowed_modules', ...);
```

- [ ] **Step 2: Run** `node tests/easy-requests-web.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.

---

## Part B — Phone groundwork (WorkMate)

### Task 3: `EasyRequestsAccess` and `Ready.easyRequests`

**Files:**
- Create: `lib/requests/easy_requests_access.dart`
- Modify:
  - `lib/app_controller.dart`;
  - `lib/app.dart` (the `Ready` branch at line 161);
  - `lib/main.dart:164`;
  - `lib/ui/home_shell.dart` (the new constructor parameter only; Task 13 uses it).
- Test: `test/requests/easy_requests_access_test.dart` (new, mirroring `test/auth/ojt_access_test.dart`);
  `test/app_controller_test.dart` (add tests)

**Interfaces:**
- **Consumes:** `rpc('req_easy_me')` (Task 1).
- **Produces:**

```dart
abstract class EasyRequestsBackend { Future<bool> isEasy(); }   // throws when it cannot ask
class SupabaseEasyRequestsBackend implements EasyRequestsBackend { SupabaseEasyRequestsBackend(SupabaseClient client); }
class EasyRequestsAccess {
  EasyRequestsAccess({required EasyRequestsBackend backend, required SharedPreferences prefs});
  Future<bool> decide(String workerId);   // server (saved as req_easy.<id>), else saved, else false
  Future<void> forget(String workerId);
}
Ready(this.worker, {this.ojt = false, this.easyRequests = false});
AppController({..., this.easy});   // final EasyRequestsAccess? easy;
HomeShell({..., this.easyRequests = false});
```

- **`SupabaseEasyRequestsBackend.isEasy`** follows `SupabaseOjtAccessBackend.isOjt`: no session → throw; 15 s
  timeout; `== true`.
- **`AppController`:**
  - `_afterWorker` and `acceptTerms` start `easy?.decide` beside `_decideOjt`, before the Terms await, and pass it to
    `Ready`.
  - `refreshOjt` builds `Ready(after.worker, ojt: now, easyRequests: after.easyRequests)`.
  - Every `ojt?.forget(id)` gains `easy?.forget(id)`: ineligible, sign-out, and the late answer after sign-out.
- **`app.dart`:** passes `easyRequests` through the `ReadyHome` builder to `HomeShell`. `ReadyHome`'s key stays as it
  is (P4).
- **`main.dart`:** `easy: EasyRequestsAccess(backend: SupabaseEasyRequestsBackend(client), prefs: prefs)`.

- [ ] **Step 1: Write the failing tests.** Mirror the five `ojt_access_test` tests with the key `req_easy.<id>`. Then
  add to `app_controller_test.dart`:

```dart
test('Easy worker: Ready.easyRequests is true and survives an offline restart', ...);
test('req_easy_me unreachable with nothing saved → the old look', ...);
test('acceptTerms sets easyRequests', ...);
test('refreshOjt keeps easyRequests', () async {   // Review Focus 1
  // start with ojt false, easy true; the OJT backend now answers true
  await c.refreshOjt();
  expect((c.state as Ready).ojt, isTrue);
  expect((c.state as Ready).easyRequests, isTrue);
});
test('sign-out forgets req_easy.<id>', ...);
```

- [ ] **Step 2: Run** `flutter test test/requests/easy_requests_access_test.dart test/app_controller_test.dart`.
  Expected: FAIL.
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run** `flutter analyze && flutter test`. Expected: PASS.

### Task 4: The last-changed draft (C22)

**Files:**
- Modify:
  - `lib/requests/data/requests_db.dart`;
  - `lib/requests/data/request_repository.dart`;
  - `lib/requests/data/requests_api.dart`;
  - `test/requests/request_fakes.dart`.
- Test: `test/requests/data/requests_db_test.dart`, `test/requests/data/request_repository_test.dart` (add tests)

**Interfaces:**
- **Produces:**
  - `RequestsDb.lastChangedDraftId(String workerId) → Future<String?>`: the unsent (`queued = 0`) draft with the
    highest `updated_at`; ties go to `created_at desc`.
  - `RequestsDb.unqueueDraft(String workerId, String draftId, {DateTime? now})`: when `now` is given, it also sets
    `updated_at`. Existing callers and tests are unchanged.
  - `RequestsApi.lastChangedDraft() → Future<String?>`, documented "The unsent draft changed most recently (saved,
    or returned to editing), or null."
  - `RequestRepository.returnToDrafts` passes `now: _now()`.
  - **`FakeRequestsApi`:**
    - `lastChangedDraft()` returns the id most recently passed to `saveDraft`, or accepted by `returnToDrafts`, that
      is still in `savedDrafts`.
    - It returns null when there is none.
- `drafts()` keeps its order (`created_at desc`). The old look's list does not move.

- [ ] **Step 1: Write the failing tests:**

```dart
test('lastChangedDraftId: the unsent draft saved last; a queued one never', ...);
test('unqueueDraft with now makes the draft the last changed; without now, updated_at stays', ...);
test('returnToDrafts makes the draft the last changed', ...);   // repository
```

- [ ] **Step 2: Run** `flutter test test/requests/data`. Expected: FAIL.
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run** `flutter analyze && flutter test`. Expected: PASS, with no existing test edited.

### Task 5: Today's time-in folder (C15, C23)

**Files:**
- Modify:
  - `lib/attendance/domain/attendance_record.dart`;
  - `lib/attendance/data/attendance_api.dart`;
  - `lib/attendance/data/attendance_repository.dart`;
  - `lib/widget/widget_aware_attendance.dart` (delegates);
  - `test/attendance/fakes.dart`: `FakeAttendance` gets `String? timeInFolder;` and returns it.
- Test: `test/attendance/domain/attendance_record_test.dart`, `test/attendance/data/attendance_repository_test.dart`

**Interfaces:**
- **Produces:**
  - `AttendanceRecord.timeInFolderId` (`String?`).
    - `fromRow` sets it to `row['timein_folder_id']` only when `row['timein_project_system'] == 'pc'`, else null.
    - `copyWith` keeps it.
    - `AttendanceRecord.columns` gains `,timein_project_system,timein_folder_id`.
  - `AttendanceApi.timeInFolderToday() → Future<String?>`, which never throws. In the repository:
    1. this worker's `db.sendable(...)` rows with `direction == TimeDirection.timeIn.wire`,
       `WorkDate.of(capturedAt).iso == today` and `projectSystem == ProjectSystem.pc.wire` → the latest row's
       `projectId`;
    2. else `today()` → `record?.timeInFolderId`;
    3. any error → null.
- **The attendance database is not changed:** no new column and no version bump. Offline, the mirror's record has no
  folder id; that is accepted by C23.

- [ ] **Step 1: Write the failing tests:**

```dart
test('fromRow: a pc time-in gives its folder id; pm and office give null', ...);
test('columns ask for timein_project_system and timein_folder_id', ...);
test('timeInFolderToday: an unsent pc Time In today wins, with no signal', ...);
test("timeInFolderToday: the server's row when nothing is unsent", ...);
test("timeInFolderToday: yesterday's unsent Time In is ignored", ...);
test('timeInFolderToday: no signal and nothing unsent → null, never throws', ...);
```

- [ ] **Step 2: Run** `flutter test test/attendance`. Expected: FAIL.
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run** `flutter analyze && flutter test`. Expected: PASS.

---

## Part C — Easy rules (pure Dart)

### Task 6: Type tiles (C14, §6.2)

**Files:** Create `lib/requests/easy/type_tiles.dart`. Test `test/requests/easy/type_tiles_test.dart`.

**Interfaces:**
- **Consumes:** `CatalogItem`, `ItemKind`; `searchCatalog(catalog, kind, text)` (catalog_match.dart).
- **Produces:**

```dart
enum TileIcon { bag, bars, plank, screw, pipe, bolt, roof, brush, box, wrench }
class TypeTile {
  const TypeTile({required this.label, required this.icon, this.categoryKey, this.tools = false});
  final String label; final TileIcon icon;
  final String? categoryKey;   // trimmed, lower-cased category; null for Tools
  final bool tools;
}
List<TypeTile> typeTiles(List<CatalogItem> catalog);
TileIcon tileIconFor(String category);
({Color bg, Color fg}) tileColors(TileIcon icon);
List<CatalogItem> itemsOfTile(List<CatalogItem> catalog, TypeTile? tile);   // null = Everything
List<CatalogItem> searchAll(List<CatalogItem> catalog, String text);         // materials, then tools
```

- **Grouping:**
  - Only `material` items with a non-blank trimmed category count.
  - Group by `category.trim().toLowerCase()`.
  - Label = the category as spelled on the group's first item, A–Z by name.
- **Choosing and ordering:**
  - Keep the 7 groups with the most items. Ties go A–Z by label. Show them in that order.
  - Then one `Tools` tile (`TileIcon.wrench`) when any `tool` item exists.
- **Icons:** substring match, case ignored, first match wins:
  1. `cement|sand|gravel|concrete|block` → bag
  2. `steel|rebar|bar` → bars
  3. `wood|lumber|plywood|board` → plank
  4. `nail|screw|bolt|hardware` → screw
  5. `pipe|plumb|pvc` → pipe
  6. `electric|wire|cable|light` → bolt
  7. `roof|gi sheet` → roof
  8. `paint` → brush
  9. anything else → box
- **Colours (bg / fg), from the board:**

  | Icon | bg | fg |
  |---|---|---|
  | bag | `#EFE8DA` | `#7C5E2A` |
  | bars | `#E3E8EE` | `#44566B` |
  | plank | `#F1E6D6` | `#8A5A2B` |
  | screw | `#E8E6F0` | `#5A4E86` |
  | pipe | `#DDEEF0` | `#2F6C76` |
  | bolt | `#FBF0D2` | `#8F6200` |
  | roof | `#F3E1DC` | `#9A4A36` |
  | wrench | `#E2EEE5` | `#1A5C3A` |
  | box | `#ECEDE8` | `#55554F` |
  | brush (not on the board) | `#F0E4EE` | `#8A3F78` |
- **Lists:** `itemsOfTile` is sorted A–Z by name, then spec.

- [ ] **Step 1: Write the failing tests:**

```dart
test('one tile per material category, most items first, A–Z on ties, at most 7', ...);
test('categories that differ only by case or spaces are one tile', ...);
test('Tools is last when any tool exists; no Tools tile without tools', ...);
test('blank categories make no tile, but their items are in Everything and in search', ...);
test('icons: Cement & sand → bag, Steel & wire → bars, Plumbing → pipe, Paint → brush, Misc → box', ...);
test('searchAll finds materials and tools', ...);
```

- [ ] **Step 2: Run** `flutter test test/requests/easy/type_tiles_test.dart`. Expected: FAIL.
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run it again.** Expected: PASS.

### Task 7: Card looks, tracking status, tracker and item pills (§6.1, §6.7, C9, C17, C18, C20)

**Files:**
- Create `lib/requests/easy/easy_status.dart` and `lib/requests/easy/easy_copy.dart` (start it here; later tasks add to
  it).
- Test `test/requests/easy/easy_status_test.dart`.

**Interfaces:**
- **Consumes:** `RequestEntry`, `SyncState`, `lineProgress`, `requestClosed`, `nextDelivery`, `calendarDay`,
  `heldLines`, `isHeld`, `sharedHeldScope`, `requestFailureCopy`, `opFailureCopy`, `RequestFailure.fromStored`,
  `OpKind`, `dayMonth`, `clockTime`.
- **Produces:**

```dart
enum EasyTone { green, brown, red, grey }
bool refusedRequest(RequestEntry e);   // failed, and a failed op is OpKind.submit
bool refusedChange(RequestEntry e);    // failed otherwise
class EasyChip { const EasyChip(this.text, {required this.held}); final String text; final bool held; }
class EasyCardLook { final String pill; final EasyTone tone; final int barParts; final EasyTone barTone;
                     final String line; final EasyChip? chip; }      // barParts 0 = no bar
EasyCardLook easyCardLook(RequestEntry e, Map<String, LineScope> scopes, DateTime now);
List<RequestEntry> easyOrder(List<RequestEntry> all, {String? basketId});
int easyAttentionCount(List<RequestEntry> all);
enum EasyAction { none, fixIt, ok }
enum EasyStatusIcon { truck, ok, hold, clock, block, problem }
class EasyStatus { final EasyTone tone; final EasyStatusIcon icon; final String title; final String body; final EasyAction action; }
EasyStatus easyStatus(RequestEntry e, Map<String, LineScope> scopes, DateTime now);
enum StepState { done, now, todo }
class EasyStep { final String title; final String sub; final StepState state; }
List<EasyStep> trackerSteps(RequestEntry e, DateTime now);
({String text, EasyTone tone}) itemPill(RequestEntry e, RemoteLine l, Map<String, LineScope> scopes);
```

- **Progress terms:**
  - *live* = the remote lines that are not cancelled.
  - *a* = live lines whose `lineProgress` is `arranged`.
  - *some arranged* = any live line `arranged` or `partlyArranged`, but not all `arranged`.
  - A request with `requestClosed` reads as **cancelled**.
- **`easyCardLook`:**
  - Pill, bar and line follow the §6.1 table, row by row, with its words.
  - Bar parts: 2 when nothing is arranged, 3 when some are, 4 when all are. Pending: 1, brown.
  - A refused change and a line conflict take the received bar and chip, or none when there is no remote yet.
- **The chip (C18):**
  - *Held lines first:* `"1 item waits for X to start"` / `"<n> items wait for X to start"`. X is
    `sharedHeldScope(held)`. When the scopes differ, X is `their part of the work` (P5).
  - *Otherwise:* `nextDelivery([remote], now)` → `"Expected delivery ${calendarDay(d)}"`.
- **`easyOrder`:**
  - Groups in this order: refused (failed), drafts, pending, then the rest.
  - Newest first inside each group (`sortTime`).
  - The basket's draft is left out.
- **`easyAttentionCount`:** failed entries where `remote?.mine ?? true`. Conflicts are not counted.
- **`easyStatus`:** the first match wins, in the order of §6.7. Titles and bodies are verbatim.
  - **Refused request:** title "There is a problem". Body = `requestFailureCopy(RequestFailure.fromStored(submitOp.lastError)).english`.
    Action `fixIt`.
  - **Refused change:** title "Something was not saved". Body = `opFailureCopy(firstFailedOp).english`. Action `ok`.
  - **Line conflict:** title "The office is sorting it out", body "You don't need to do anything.", action `none`.
  - Then pending, cancelled, and on hold.
  - **Progress:**
    - Title: "The office got it" when none are arranged, "Being arranged" when some are, "All arranged" when all are.
    - Body: "Expected delivery: <calendarDay>", or "They will arrange your items." with no date.
- **`trackerSteps`:**

  | Case | Sent | The office got it | Being arranged | Delivery |
  |---|---|---|---|---|
  | none arranged | done | now | todo | todo |
  | some arranged | done | done | now | todo |
  | all arranged | done | done | done | done |

  - Sent's sub is `"${dayMonth(receivedAt)}, ${clockTime(receivedAt)}"`.
  - Being arranged's sub is `"<a> of <n> items arranged"`.
  - Delivery's sub is `"Expected ${calendarDay(next)}"`, or `''` with no date.
  - **Pending:** Saved on this phone (done), Sent (now, sub "When there is signal"), The office got it (todo).
- **`itemPill`:** the first match wins:

  | Condition | Text | Tone |
  |---|---|---|
  | conflict | The office is sorting it out | red |
  | request cancelled | Cancelled | grey |
  | line cancelled or `cancelPending` | Removed | grey |
  | `pendingQuantity != null` | Changing to <n> · waiting for signal | brown |
  | `officeChecking` | The office is checking your change | brown |
  | held | On hold until <scope> starts | brown |
  | `arranged` | Arranged · expected <calendarDay of the line's earliest portion> | green |
  | `partlyArranged` | Partly arranged | green |
  | `waiting` with `fromStock > 0` | From stock | green |
  | `waiting` | Waiting for the office | grey |

  - Add `" · Urgent"` when the line is urgent and not Removed or Cancelled.

- [ ] **Step 1: Write the failing tests:**

```dart
test('card: every row of the §6.1 table (pill, bar parts, line)', ...);   // table-driven, 9 entries
test('a refused change keeps the received bar and chip and reads Not saved', ...);
test('chip: held outranks expected delivery; differing scopes read "their part of the work"', ...);
test('chip: expected delivery is the earliest open portion from today on', ...);
test('a request with every line cancelled reads as cancelled', ...);
test('order: refused, drafts, waiting, the rest; newest first in each; the basket left out', ...);
test('attention count: own refused requests and refused changes; not conflicts', ...);
test('status: first match wins; Fix it / OK / no button with the English reason', ...);
test('tracker: none, some and all arranged; waiting for signal', ...);
test('item pills, with the Urgent suffix', ...);
```

- [ ] **Step 2: Run** `flutter test test/requests/easy/easy_status_test.dart`. Expected: FAIL.
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run it again.** Expected: PASS.

### Task 8: Basket rules (C8, C15, C19, P1, P2)

**Files:** Create `lib/requests/easy/easy_rules.dart`. Test `test/requests/easy/easy_rules_test.dart`.

**Interfaces:**
- **Consumes:** `Destination`, `MyTeam`, `CatalogItem`, `DraftLine`, `RequestDraft`, `draftIssues`,
  `withValidPick`, `RequestFailure`, `WorkDate`.
- **Produces:**

```dart
Destination? defaultDeliverTo({required List<Destination> open, String? timeInFolderId, Destination? last});
class AskAgainItem { final CatalogItem item; final String lineId; final double lastQuantity; }
List<AskAgainItem> askAgainItems(List<RequestEntry> entries, List<CatalogItem> catalog, {int max = 6});
DraftLine askAgainLine(String id, AskAgainItem a);
RemoteRequest? landedRequestFor(RequestDraft sent, Iterable<RequestEntry> entries);
List<({String iso, String label})> urgentDays(DateTime now);
enum FixOpen { none, deliverTo }
class FixPlan { final FixOpen open; final Set<String> markLines; final bool dropRefs; }
FixPlan fixPlanFor(RequestFailure reason, RequestDraft draft, List<CatalogItem> catalog);
List<String> choicesCleared({required RequestDraft draft, required Destination to, required MyTeam? team,
                             required List<FolderScopes> scopes});
```

- **`defaultDeliverTo`:**
  1. Open destinations whose `projectId == timeInFolderId`, preferring `isMain`.
  2. Else `last`, if it is still open.
  3. Else null.
- **`askAgainItems`:**
  - Entries with a `remote` where `mine` is true, newest `receivedAt` first; lines by position.
  - Skip cancelled lines, lines without `catalogItemId`, and items not in `catalog`.
  - One item per catalogue id. At most `max`.
  - `lastQuantity` = `line.needed`.
- **`askAgainLine`:** `DraftLine.fromCatalog(id, a.item).copyWith(refKind: 'request_line', refId: a.lineId)`.
- **`landedRequestFor`:** the first `remote` with `mine` and `draftedAt.isAtSameMomentAs(sent.createdAt)`.
- **`urgentDays`:** the Manila day of `now` and the next three, as ISO dates. Labels: `Today`, `Tomorrow`, then
  weekday short names (`Thu`).
- **`fixPlanFor`** (the §6.7 table):

  | Reason | `open` | `markLines` | `dropRefs` |
  |---|---|---|---|
  | `destinationClosed`, `notInTeam`, `notTeamLeader`, `badMember` | `deliverTo` | none | false |
  | `badCatalogItem` | `none` | ids of lines whose `catalogItemId` is not in `catalog` | false |
  | `badReference` | `none` | none | true |
  | `incomplete`, `badQuantity`, `urgentNeedsReason` | `none` | ids of the lines at the indexes `draftIssues` reports | false |
  | anything else | `none` | none | false |

- **`choicesCleared`:** the descriptions, unique and in line order, of the lines that would lose a member or a scope
  pick:
  - **A member** is lost unless `team?.iLead == true` and the member is in `team.members`.
  - **A pick** is lost when `withValidPick(scopes, draftWith(to, team), line).scopePick` is null but
    `line.scopePick` was not.

- [ ] **Step 1: Write the failing tests:**

```dart
test('Deliver to: the time-in folder, Main Contract preferred', ...);
test('Deliver to: no time-in match (PM or Office) → the last one if still open → none', ...);
test("Ask again: newest first, one per item, own only, cancelled, typed-in and gone items skipped, max 6", ...);
test("Ask again line: the catalogue item's fields with ref ('request_line', line id)", ...);
test("landed request: matched by drafted_at to the draft's createdAt, mine only", ...);
test("urgent days: a Tuesday 23:30 Manila → Today, Tomorrow, Thu, Fri", ...);
test('fix plan: every reason row', ...);
test("choices cleared: a leader's member under another team; a pick that no longer fits", ...);
```

- [ ] **Step 2: Run** `flutter test test/requests/easy/easy_rules_test.dart`. Expected: FAIL.
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run it again.** Expected: PASS.

### Task 9: The basket store and `EasyRequestsController` (C15, C16, C19, C21, C22, P3, P6, P9)

**Files:**
- Create `lib/requests/easy/easy_basket_store.dart` and `lib/requests/easy/easy_controller.dart`.
- Test `test/requests/easy/easy_controller_test.dart`, with `FakeRequestsApi`, a real `RequestsController` and
  `SharedPreferences.setMockInitialValues`.

**Interfaces:**
- **Consumes:**
  - Tasks 4 and 8;
  - `ComposeController` (all of its methods, unchanged);
  - `RequestsController.entry` / `.all` / `.refresh` / `.returnToDrafts`.
- **Produces:**

```dart
class EasyBasketStore {
  EasyBasketStore({required SharedPreferences prefs, required String workerId});
  String? readBasket();                         // null never set · '' empty · else a draft id
  Future<void> writeBasket(String idOrEmpty);
  ({Destination destination, String? teamId})? readDeliverTo();
  Future<void> writeDeliverTo(Destination d, String? teamId);   // JSON: d.toRow() + team_id
}
class EasyRequestsController extends ChangeNotifier {
  EasyRequestsController({required RequestsController list, required RequestsApi api, required String workerId,
      required Future<String?> Function() timeInFolder,
      Future<SharedPreferences> Function() prefs = SharedPreferences.getInstance});
  Future<void> start();
  bool get loading; RequestReferences? get refs; RequestFailure? get refsFailure;
  ComposeController? get basket;          // null = empty basket
  int get basketCount;
  Destination? get deliverTo; MyTeam? get team; List<MyTeam> get teams;
  bool timedInAt(Destination d);
  List<String> clearedBy(Destination d, MyTeam? team);
  Future<void> chooseDeliverTo(Destination d, MyTeam? team);
  String get pendingDraftId;              // P9: the basket's id, or the held future id
  DraftLine? lineFor(String catalogItemId);
  List<ScopeOption> scopeFits(DraftLine line);
  Future<void> putLine(DraftLine line);   // starts the basket on the first item
  Future<void> removeLine(String lineId);
  Future<void> setNote(String note);
  Future<bool> send();  RequestDraft? get lastSent;
  Future<void> saveForLater();
  Future<void> emptyBasket();
  Future<bool> openDraft(String draftId); // true: a basket with items was set aside (P6)
  RequestFailure? get basketRefusal; Set<String> get markedLines; FixOpen get fixOpen;
  Future<bool> fixIt(RequestEntry e);     // false: returnToDrafts refused, nothing changed (P7)
  RequestEntry? follow(String key);       // list.entry(key), else the landed request (P1)
}
```

- **`start()`:**
  - Opens the store and reads `api.references()` (keeping `refsFailure` on error) and `api.folderScopes()`.
  - **Picks the basket (P3):**
    - pointer null → `api.lastChangedDraft()`;
    - an id → that id, if it is a `SyncState.draft` entry of `list.all`;
    - otherwise no basket, and `writeBasket('')`.
  - The basket is a `ComposeController(api, draft)` with `load()`.
- **`deliverTo` / `team`:**
  - With a basket: the basket draft's own.
  - Without one: `defaultDeliverTo(open: refs.destinations, timeInFolderId: await timeInFolder(), last: stored)`.
    The stored team is kept only while it is in `refs.teams`.
- **`chooseDeliverTo`:**
  - With a basket: `basket.setTeam(team)` then `basket.setDestination(d)`.
  - Always: `writeDeliverTo`.
- **The first `putLine`:**
  - Builds the draft from the held `api.newDraft()` (P9) with `copyWith(destination, teamId, teamName)`.
  - Then opens the `ComposeController`, calls `putLine`, and `writeBasket(id)`.
- **`send`:**
  - Returns `basket.send()`.
  - On true: `lastSent` = that draft; `writeBasket('')`; dispose the compose controller; refusal and marks are
    cleared; `list.refresh()`.
- **`saveForLater` and `emptyBasket`:**
  - `saveForLater` only does `writeBasket('')`.
  - `emptyBasket` calls `basket.discard()` first.
  - Both clear the refusal and refresh the list. Deliver to stays.
- **`fixIt(e)`:**
  1. Read the reason from the failed submit op **before** anything else; `unqueueDraft` deletes it.
  2. `list.returnToDrafts(id)`. False → return false.
  3. `openDraft(id)`; `fixPlanFor(reason, draft, refs.catalog)`.
  4. `dropRefs` → `putLine(l.withoutRef())` for every line with a `refKind`.
  5. Set `basketRefusal`, `markedLines` and `fixOpen`.

- [ ] **Step 1: Write the failing tests:**

```dart
test('the first item starts a basket draft with the Deliver to and team, and saves the pointer', ...);
test('the basket is the last-changed draft when no pointer was ever saved', ...);
test('a stale basket pointer gives an empty basket', ...);            // Review Focus 2
test('Deliver to: time-in project, else the last used, else none', ...);
test('choosing Deliver to moves the basket and is remembered for the next basket', ...);
test('send queues the basket as the old look would; the basket empties', () async {
  // a ComposeController on the same draft would send exactly fake.sent.single; pointer is ''
});
test('save for later keeps the draft and empties the basket', ...);
test('opening a draft over a basket with items returns true; the old basket stays a draft', ...);
test('fixIt: closed project opens Deliver to; a gone item is marked; a bad reference drops refs', ...);
test('fixIt refused leaves the basket alone', ...);                    // Review Focus 4
test('follow finds the request after it lands (drafted_at)', ...);
test('a draft made in the old look opens as the basket with every field and sends the same payload', ...); // §10
```

- [ ] **Step 2: Run** `flutter test test/requests/easy/easy_controller_test.dart`. Expected: FAIL.
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run** `flutter analyze && flutter test`. Expected: PASS.

---

## Part D — Easy screens

Widget tests use `FakeRequestsApi`, `RequestsController`, `EasyRequestsController` and
`SharedPreferences.setMockInitialValues`. Pumping follows `test/requests/list/requests_screen_test.dart`. Find
elements by the spec's words and by `Key`s. Name each new key after its spec item, e.g. `Key('easy-basket-bar')`.

### Task 10: Shared pieces, item list, item sheet, Write it, Deliver to (§6.2–6.5, C3, C4, C5, C8, C11, C12, C13)

**Files:**
- Create `lib/requests/easy/easy_widgets.dart`, `easy_item_list_screen.dart`, `easy_item_sheet.dart`,
  `easy_write_it_sheet.dart` and `easy_deliver_to_sheet.dart`.
- Add to `easy_copy.dart`.
- Test `test/requests/easy/easy_item_flow_test.dart`.

**Interfaces:**
- **Consumes:** Tasks 6, 8 and 9; `RequestsServices.takePhoto`; `RequestsApi.keepPhoto` / `discardPhoto`;
  `controller.scopeFits`; `ScopeOption`; `parseQuantity`; `formatQuantity`.
- **Produces:**

```dart
// easy_widgets.dart — used by every Easy screen
class BigStepper extends StatelessWidget {
  const BigStepper({required this.text, required this.unit, required this.onChanged});
  // − is off when parseQuantity(text) is null or ≤ 1; + adds 1 and keeps decimals (formatQuantity);
  // the middle is a number field.
}
// Also: EasyPill(text, tone), EasyBar4(parts, tone), BasketBar(count, onView), TypeTileButton(tile, onTap),
// PictureTile(TileIcon), EasyCard(child).

Future<void> openItemList(BuildContext context, EasyRequestsController c, RequestsServices s,
    {TypeTile? tile, String text = '', bool focusSearch = false, VoidCallback? onViewBasket});
Future<CatalogItem?> pickItem(BuildContext context, EasyRequestsController c);   // C13 "Change the item"
Future<void> openItemSheet(BuildContext context, EasyRequestsController c, RequestsServices s, DraftLine line,
    {required bool isNew});
Future<DraftLine?> openWriteIt(BuildContext context, {String name = '', DraftLine? editing});
Future<void> openDeliverTo(BuildContext context, EasyRequestsController c);
```

- **Item list** (§6.3):
  - Its title is the tile's label with **All types**; "Results" while searching; "Everything" with no tile.
  - Rows come from `itemsOfTile` or `searchAll`. A row whose item has `c.lineFor(id) != null` shows "In your basket:
    <amount> <unit>" and **Edit**.
  - Then the no-results text, and **Can't find it? · Write it**, which carries the search text into Write it.
  - The basket bar shows here too, when `onViewBasket` is given and the basket has items. Its **View** calls it.
    The home passes `openBasket`. The basket's **Add more items** passes a pop back to the basket.
- **Item sheet** (§6.5, in order):
  1. **Amount:** a new line starts at `'1'`.
  2. **Normal / Urgent:** Urgent shows the reason field and the 4 `urgentDays` buttons, plus **Other day**, which
     opens `showDatePicker` from today.
  3. **Scope:** only when `scopeFits(line).length > 1`, with "Not sure? Leave it. The office picks.". The pick goes
     through `scopePick` on the line.
  4. **Member:** only for a `material` while `c.team?.iLead == true`.
  5. **Photos:** up to 3, via `s.takePhoto` then `api.keepPhoto(c.pendingDraftId, path)`.
     - Closing a **new** item's sheet with X discards the photos it took (P9).
  6. **Add note.**
  7. **The missing-field line:** "Enter how many." / "Say why it is urgent, or choose Normal." / "Pick the day you
     need it.". Add stays blocked until it is clear.
  8. **The button:** "Add to basket · <amount> <unit>" for a new item, or **Save** when editing. Adding shows the
     toast "<name> is in your basket.".
  9. **Editing adds:**
     - **Change the item** (C13): `pickItem` → `line.copyWith(kind, catalogItemId, description, spec, unit, category,
       refKind: null, refId: null, refCoverPath: null)`, keeping amount, urgent, photos, notes, member and pick. A
       typed-in item opens Write it, filled in.
     - **Add it again as another item** (C11): a new id, the same item, amount `'1'`, no photos, opened as new.
     - **Remove** (C12): with photos, it confirms first ("Remove this item?" / "Its photos are deleted from this
       phone." / **Keep** / **Remove**); without photos, it removes at once with a SnackBar "Removed <name>." and
       **Undo**, which puts the line back.
- **Write it** (§6.3):
  - Material / Tool, default Material.
  - Unit chips: `pc bag box kg m set can L`, plus **Other** with a typed unit.
  - Messages: "Write what the item is." / "Pick how it is counted.".
  - **Next: how many** opens the item sheet with `DraftLine(id, kind, description, unit)`.
- **Deliver to** (§6.4):
  - "Who is it for?" only when `c.teams` is not empty: **Just me**, then one button per team.
  - Then one card per open destination: the project, then the work, with "· Additional works" when it is not
    `isMain`. The time-in match carries the tag "You timed in here today".
  - When `c.clearedBy(...)` is not empty, it asks first: "Some choices on your items will be cleared: <list>." with
    **Change it** / **Keep it**.
  - **Done** closes it.

- [ ] **Step 1: Write the failing tests:**

```dart
testWidgets('stepper keeps decimals: 2.5 + → 3.5; − off at 1 and at 0.5', ...);   // Review Focus 5
testWidgets('list → + Add → sheet → Add to basket: one line, amount 1, the toast', ...);
testWidgets('search finds materials and tools; nothing found; Write it carries the text', ...);
testWidgets('an item in the basket shows In your basket and Edit', ...);
testWidgets('urgent blocks Add until a reason and a day; Other day opens the date picker', ...);
testWidgets('a typed amount the server would refuse blocks Add with Enter how many.', ...);   // Review Focus 5
testWidgets("scope shows only with several fits; member only for a leader's material", ...);
testWidgets('photos: up to 3; X on a new item discards them', ...);
testWidgets('Change the item keeps amount, urgent, photos and note', ...);
testWidgets('Add it again makes a second line of the same item', ...);
testWidgets('remove with photos asks first; without photos it goes with Undo', ...);
testWidgets('Write it needs a name and a unit; Other takes a typed unit; Tool is kept', ...);
testWidgets('Deliver to: team first, then projects with Additional works and the time-in tag; Done', ...);
testWidgets('Deliver to warns before clearing a member or a pick; Keep it changes nothing', ...);
```

- [ ] **Step 2: Run** `flutter test test/requests/easy/easy_item_flow_test.dart`. Expected: FAIL.
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run it again.** Expected: PASS.

### Task 11: Basket, Sent and tracking (§6.6, §6.7, C9, C12, C19, C20, C21, P1, P6, P7, P8)

**Files:**
- Create `lib/requests/easy/easy_basket_screen.dart`, `easy_sent_screen.dart`, `easy_track_screen.dart` (with its
  change sheet) and `easy_openers.dart`.
- Test `test/requests/easy/easy_basket_track_test.dart`.

**Interfaces:**
- **Consumes:** Tasks 7–10; `canChangeLine`; `canCancelRequest`; `RequestEntry.pendingQuantity` / `cancelPending`;
  `RequestsApi.changeQuantity` / `cancelLine` / `cancelRequest` / `photoUrl`; `RequestsController.dismissFailed`;
  `draftIssueText`.
- **Produces:**

```dart
Future<void> openBasket(BuildContext context, EasyRequestsController c, RequestsController list, RequestsServices s);
Future<void> openTrack(BuildContext context, EasyRequestsController c, RequestsController list,
    RequestsServices s, String key);
/// The Easy home and Home's rows open entries through this (C10).
Future<void> easyOpenEntry(BuildContext context, EasyRequestsController c, RequestsController list,
    RequestsServices s, RequestEntry e);   // draft → openDraft (+ P6 toast) → basket; else → track
```

- **Basket** (§6.6):
  - **The red box:** `requestFailureCopy(basketRefusal).english`. When `fixOpen == deliverTo`, Deliver to opens by
    itself after the first frame. Marked lines get a red border, and a gone item shows **Change it**.
  - **The Deliver to card** has a red border when nothing is chosen.
  - **Item cards:**
    - Tags: `URGENT · by <calendarDay>`, `<n> photos`, `Note`.
    - **Edit** opens `openItemSheet`.
    - A `BigStepper` row. At 1, − becomes a bin: with photos it confirms first, otherwise it removes with Undo (C12).
  - **Add more items** calls `openItemList` with no tile, and `onViewBasket` pops back to the basket.
  - **Add a note for the office** opens a sheet with a text field and **Save** (`c.setNote`).
  - **Send** stays tappable while it looks grey (`draftIssues` not empty). A tap says:
    - `noLines` → "Add something to the basket first.";
    - `noDestination` → "Choose where it goes." and opens Deliver to;
    - `badQuantity` → "Enter how many for each item.";
    - anything else → `draftIssueText`, above the button, and a red border on the item.
  - **While sending,** the button is disabled.
  - **Save for later** shows the toast "Saved for later. You'll find it in My requests.".
  - **Empty the basket** confirms with the spec's words.
- **Sent screen** (P8): it waits up to 4 s for `list.refresh()` to show the request as received, through
  `c.follow(lastSent.id)`.
  - **Reached:** "Sent to the office!". **Still queued:** "Saved on this phone".
  - **See my request** calls `openTrack` with the key `follow` gives.
- **Tracking page:**
  - **Status card** from `easyStatus`:
    - **Fix it** → `c.fixIt(e)`. On true, pop and `openBasket`. On false, the toast from P7.
    - **OK** → `list.dismissFailed(op)` for each failed op.
  - **Tracker** from `trackerSteps`.
  - **Items:** each with its `itemPill`. **Change** shows only where `canChangeLine` holds and no cancel is pending,
    and only for `remote.mine`.
  - **Change sheet:**
    - The line's photos; "How many do you still need?"; `BigStepper` starting at `pendingQuantity ?? needed`.
    - "If the office already bought some, they will sort it out."
    - **Save** → `api.changeQuantity`.
    - **I don't need it anymore** confirms ("Remove <name> from the request?" / **Yes, remove it** / **Keep it**),
      then `api.cancelLine`.
  - **Your note.**
  - **Cancel the whole request** shows only when `canCancelRequest` holds and no cancel is pending. It confirms
    first, then `api.cancelRequest`.
  - **A team member's request:** "<Name>'s request" under the title; no Change and no cancel.

- [ ] **Step 1: Write the failing tests:**

```dart
testWidgets('Send twice queues one request', (tester) async {   // Review Focus 3
  // two taps before the first send settles → fake.sent.length == 1
});
testWidgets('Send blocked: each missing thing says its words; no project opens Deliver to', ...);
testWidgets('basket items: tags, Edit, stepper; − at 1 is a bin', ...);
testWidgets('Sent: reached → Sent to the office!; queued → Saved on this phone; See my request follows it', ...);
testWidgets('Save for later and Empty the basket', ...);
testWidgets('Fix it on a closed project: the basket with the red box and Deliver to open', ...);
testWidgets('Fix it refused shows the toast and changes nothing', ...);   // Review Focus 4
testWidgets('the status card for each state; OK dismisses a refused change', ...);
testWidgets('the tracker steps', ...);
testWidgets("item change: Save calls changeQuantity; I don't need it anymore confirms, then cancelLine", ...);
testWidgets('Cancel the whole request confirms, then cancelRequest; hidden when it cannot be cancelled', ...);
testWidgets("a team member's request: name line, no Change, no cancel", ...);
```

- [ ] **Step 2: Run** `flutter test test/requests/easy/easy_basket_track_test.dart`. Expected: FAIL.
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run it again.** Expected: PASS.

### Task 12: The Easy home (§6.1, §7, C7, C20)

**Files:**
- Create `lib/requests/easy/easy_home_screen.dart`.
- Add to `easy_copy.dart`.
- Test `test/requests/easy/easy_home_screen_test.dart`.

**Interfaces:**
- **Consumes:** Tasks 6–11; `greetingAt` (`.text`); `FindPreviousScreen`; `DraftLine.fromHistory`.
- **Produces:**
  `EasyHomeScreen({required EasyRequestsController controller, required RequestsController list, required
  RequestsServices services, required String firstName, DateTime Function() now = DateTime.now})`.
- **The page,** in §6.1 order with its words:
  - **Greeting:** `"${greetingAt(now()).text},"` and `firstName`.
  - **Deliver to card:** **Change** calls `openDeliverTo`.
  - **Search bar:** `openItemList(focusSearch: true, onViewBasket: () => openBasket(...))`. The tiles pass the
    same `onViewBasket`.
  - **Red card:** uses `easyAttentionCount`, and opens the first such entry through `easyOpenEntry`.
  - **Type tiles:** each calls `openItemList(tile: …)`.
  - **Ask again:**
    - Cards from `askAgainItems`; a card opens the item sheet with `askAgainLine`.
    - A **See all** card shows when `services.history != null`. It pushes `FindPreviousScreen`; its pick opens the
      item sheet with `DraftLine.fromHistory`.
  - **My requests:**
    - `easyOrder(list.all, basketId: …)`, each card drawn from `easyCardLook`.
    - A tap calls `easyOpenEntry`.
    - A team member's card has the meta line "<First name>'s request".
  - **Offline:**
    - With a saved list: "No signal. Showing what this phone saved on <dayMonth>, <clockTime>."
    - With nothing saved: today's failure text for `list.failure`, English only (`requestFailureCopy(f).english`).
    - When the references fail with nothing saved, the tiles and search are hidden, with the same English failure
      line.
  - **Basket bar:** shown when `basketCount > 0`; it calls `openBasket`.
  - **Pull to refresh:** `list.refresh()` and `controller.start()`.

- [ ] **Step 1: Write the failing tests:**

```dart
testWidgets('the header greets by Manila time and first name', ...);
testWidgets('Deliver to shows project, work · team and Change; with none: Choose a project', ...);
testWidgets('type tiles come from the catalogue; a tile opens its list', ...);
testWidgets('the red card counts what needs the worker and opens the first', ...);
testWidgets('Ask again: up to 6 cards with Last time; See all only with history', ...);
testWidgets("My requests: each state's pill, bar and line; a team member's says <Name>'s request", ...);
testWidgets('offline with a saved list: the no-signal line', ...);
testWidgets('references unavailable with nothing saved: the English failure line, no tiles, no crash', ...);
testWidgets('no requests: Nothing here yet…', ...);
testWidgets('the basket bar shows the count and opens the basket', ...);
```

- [ ] **Step 2: Run** `flutter test test/requests/easy/easy_home_screen_test.dart`. Expected: FAIL.
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run** `flutter analyze && flutter test`. Expected: PASS.

---

## Part E — Wiring, build, go live

### Task 13: The Easy tab and Home's shortcuts (§5.3, C10, P4)

**Files:** Modify `lib/ui/home_shell.dart`. Test: add to `test/ui/home_shell_test.dart`.

**Interfaces:**
- **Consumes:**
  - `HomeShell.easyRequests` (Task 3);
  - `EasyRequestsController` (Task 9);
  - `EasyHomeScreen` (Task 12);
  - `easyOpenEntry` (Task 11);
  - `AttendanceApi.timeInFolderToday` (Task 5).
- **Changes:**
  - **The answer, read once:** `late final bool _easy = widget.easyRequests && widget.requests != null;`.
  - **The controller:** created in `initState` after `_requests`, as
    `EasyRequestsController(list: _requests!, api: r.api, workerId: widget.worker.id, timeInFolder:
    s.attendance.timeInFolderToday)..start()`.
    - It is disposed in `dispose`.
    - It is restarted wherever `_requests?.refresh()` runs on tab select and in `_refreshAll`.
  - **The tab:** `_Tab.requests => _easy ? EasyHomeScreen(firstName: <first word of worker.displayName, else ''>, ...) : RequestsScreen(...)`.
  - **The `new-request` shortcut,** when `_easy`, calls `_selectTab(_Tab.requests)`.
  - **`_openNeed`:** for `fixRequest` / `finishDraft`, when `_easy`, it calls `easyOpenEntry(...)`.
  - **The badge:** `_RequestsIcon` and its count are unchanged.
  - Nothing else changes when `_easy` is false.

- [ ] **Step 1: Write the failing tests:**

```dart
testWidgets('switch on: the Requests tab is the Easy home', ...);
testWidgets("switch off: today's Requests screen, unchanged", ...);
testWidgets('switch on: Home New request opens the Easy tab; Fix opens tracking; Finish opens the basket', ...);
testWidgets('the look never changes while the shell is up', (tester) async {
  // pump HomeShell(easyRequests: false), then the same shell with true → still RequestsScreen
});
```

- [ ] **Step 2: Run** `flutter test test/ui/home_shell_test.dart`. Expected: FAIL.
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run** `flutter analyze && flutter test`. Expected: no issues, and every test passes.

### Task 14: Build 0.22.0+1036, check it on a phone, go live

**Files:** Modify `pubspec.yaml` (`version: 0.22.0+1036`).

- [ ] **Step 1: Build.** Set the version. Run `flutter build apk --release`.
  - If Gradle fails on loopback, use the memory's fix: a short TEMP, `unixdomain.tmpdir`, JDK 21.
  - Copy the APK to `C:\Users\John Aerol Tapales\Documents\WorkMate releases\dacs-workmate-0.22.0-1036.apk`.
  - Check it is under the 50 MB bucket limit.
- [ ] **Step 2: Device checklist, after 0137 is live (Step 4).** Record pass or fail for each line under Execution
  notes.
  - **Switch off:**
    - the Requests tab and Home are exactly as in 1035;
    - an old draft still opens in the old look.
  - **Switch on:**
    - a type tile → + Add → basket → Send with signal reads "Sent to the office!";
    - in airplane mode it reads "Saved on this phone", then sends by itself;
    - Deliver to starts at today's time-in project;
    - urgent and photos work;
    - Fix it works for a closed project;
    - Change and cancel on a sent item work;
    - a team leader's member pick works.
  - **Round trip:** a draft made with the switch off, with member, urgent, photos and note, opens as the basket with
    the switch on and sends.
  - **APK 1035 against 0137:** no change.
- [ ] **Step 3: Stop.** The steps below are the owner's. Each needs the owner's go-ahead.
- [ ] **Step 4: The owner applies 0137,** and it is verified live:
  - the table exists, with RLS on;
  - the three functions exist and are `security definer`;
  - `select req_easy_me()` as a worker returns false.
- [ ] **Step 5: The owner commits and pushes both repos** (CI must be green), then publishes 1036 from the releases
  folder. Release order does not matter (§5.3).
- [ ] **Step 6: The owner turns Easy Requests on** for one worker in Users → Navigator. That worker reopens WorkMate
  and makes one real request with the owner watching (§10).

---

## Execution notes
