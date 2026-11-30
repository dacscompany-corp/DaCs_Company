# Work Readiness — Release 2 (WorkMate) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** WorkMate gets three things:
- the **team leader** starts and stops their own team's scopes from the phone;
- the **worker** sees each item's scope (and why it is on hold), and picks a scope when more than one fits;
- the **buyer's** phone Shopping list gets **Can buy now · On hold · All**, with an early-buy reason on Record purchase.

The office sees the phone starts.

**Architecture:**
- A second migration (**0126**) adds the phone and office functions on top of Release 1's `wr_*` model. Every phone read and write goes through one of these functions; leadership is re-checked on every call.
- WorkMate gets a small shared `lib/scopes/` feature (models, remote, Team scopes sheet). The existing Home, Requests and Purchasing screens get hooks that use it.
- Old app versions keep working, because every server change is additive.

**Tech Stack:** Supabase Postgres (PGlite tests), vanilla JS office, Flutter/Dart WorkMate (`flutter test`).

**Spec:**
- `docs/superpowers/specs/2026-11-27-boq-work-readiness-design.md` §6.6 and §9, plus the link page `2026-11-27-work-readiness-materials-quotation-link.md` §5–§6 and §8.
- **Phone design** (the look to build): https://claude.ai/artifact/HS43FdzG2X4tKLQGfNTYFe. Its clickable version is `#play-Prototype`. Build to its **Home shortcut redesign** (Team scopes row + 2×2 grid), Team scopes sheet, confirm dialogs, No signal / Switch back, worker request sheet, New request scope pick, buyer Shopping list and Record purchase.

**Prerequisite:** Release 1 (`2026-11-29-work-readiness-release1.md`) is built, and 0124 is applied. WorkMate's working tree is clean or on its own branch. Today it holds uncommitted attendance changes (0.19.3+1033); the user decides what happens to them first.

## Global Constraints

- **Never commit, push or publish.** The user commits by hand. Publishing an APK is a **separate approval**. Every built APK goes to `Documents\WorkMate releases\dacs-workmate-<ver>-<code>.apk`.
- Migration **0126** (0124 is Release 1, live 29 Nov; 0125 is its review fixes; re-check before writing). Applying it is a separate step the user approves.
- **Phone screen copy is English. Failure copy is English, then Tagalog** (the `Bilingual` pattern in `lib/purchasing/domain/pur_failure.dart`).
- **The phone shows scope names and BOQ % only.** It never shows an amount, a price, or another team's scopes.
- **A team leader switches only scopes assigned to a team they lead now.** This is re-checked on **every** call, with 0111's rule: an active team, the same company, `pr_is_current_leader`, and the caller's profile `role = 'teamLeader'` and `status = 'active'`. The role alone gives nothing.
- **The leader's switch is online only.** It uses a confirm dialog and an op id, so a retry records once.
- **The server never refuses a purchase over Work Readiness.** The phone asks for the reason before sending. An old app or an offline-queued record still lands as Reason missing.
- **Old apps keep working:** no existing RPC changes its arguments or removes a field.
- Version **0.20.0+1034** (pubspec today: 0.19.3+1033).
- **Exact copy** (from the design):

| Where | Copy |
|---|---|
| Home row | **Team scopes** · "{n} items on hold" / "Nothing on hold" / "Needs signal" |
| Sheet | title **Team scopes**, subtitle "{team} · {project}"; intro "Start a scope when its work can begin on site. Its requested items can then be bought."; tiles "items can be bought now" / "items on hold" |
| Scope card | pill Started / Not started; "{n} items can be bought now" / "Nothing left to buy" / "{n} items on hold" / "No items requested yet"; "BOQ {pct}% done" (+ " · started {d MMM} by {name}"); buttons **Start this scope** / **Not started yet** |
| Info line | "Only the scopes of the team you lead show here. Starting one needs signal. The office is told at once and can switch it back." |
| Start dialog | "Start {scope}?" — "Its {n} items can be bought now. The office is told at once and can switch it back." (no items: "It has no items yet. The office is told at once and can switch it back."); buttons Cancel / Start |
| Back dialog | "Switch {scope} back to Not started?" — "Its {n} items not bought yet go on hold again. Items already bought stay bought. The office is told at once."; "Note for the office (optional)"; Cancel / Switch back |
| Toasts | "{scope} started. The office was told." / "{scope} is Not started again. The office was told." |
| Failures | No signal (start): "No signal. {scope} was not started. Try again when you have signal." / "Walang signal. Hindi nasimulan ang {scope}. Subukan ulit kapag may signal." · No signal (back): "No signal. {scope} was not switched back. Try again when you have signal." / "Walang signal. Hindi naibalik ang {scope}. Subukan ulit kapag may signal." · `NOT_TEAM_SCOPE`: "You no longer lead the team for this scope. Ask the office." / "Hindi ka na ang lider ng team para sa scope na ito. Magtanong sa opisina." |
| Worker | "Scope: {scope}" · "On hold until {scope} starts" · "Scope: the office picks" · card chip "{n} on hold · {scope}" (several scopes: "{n} on hold") · box "Why on hold?" + "The office buys these once {scope} starts. Your team leader or the office starts it. You don't need to send the request again." |
| New request | "Scope: {scope}" + "picked for you" · "Which scope is this for?" · "Not sure? Leave it — the office picks." |
| Buyer | segment "Can buy now · On hold · All"; chips "{scope}" / "On hold · {scope}" / "Needs a scope"; "Buying it now asks for a reason."; Record: "Why buy it before {scope} starts?" / "Why buy it before it has a scope?"; refusal "Add why you are buying it early." / "Ilagay kung bakit maagang binibili." |

## Review Focus

1. **A team leader removed from the team, or whose role is changed, while the sheet is open:** Start is refused with `NOT_TEAM_SCOPE` (bilingual), the scope does not change, and the sheet reloads without that team. *Test: Task 1 P6 + Task 3 widget test.*
2. **Starting with no signal:** nothing changes on the phone or the server, the bilingual No signal message shows, and pressing again once online starts it **once** (same op id reused on retry within that dialog). *Test: Task 3.*
3. **A request drafted offline with a scope pick, sent later after the office already tagged the line:** the office's tag stays, and the pick is skipped without an error. *Test: Task 1 P4 + Task 5.*
4. **A phone purchase queued offline with a reason, sent after the scope started:** it is recorded, and no early-buy row is made (the line is no longer on hold). **The same purchase sent by an old app with no reason** lands as Reason missing. *Test: Task 1 P8–P9.*
5. **0126 not applied yet when the new app ships** (the new functions are missing): Home hides Team scopes, the request sheet shows no scope lines, compose sends no pick op, and the buyer records through plain `pur_record`. Nothing errors. *Test: Tasks 2, 5 and 6, each with a "function missing" fake.*

---

## File structure

**Dacs Web**

| File | Responsibility |
|---|---|
| `supabase/migrations/0126_work_readiness_phone.sql` (create) | Phone reads/writes, the leader rule, the office's "started from a phone" group, `wr_counts` with unseen phone starts |
| `supabase/tests/wr_phone.pglite.mjs` (create) | Checks P1–P10 |
| `js/work-readiness.js`, `js/work-readiness-screen.js` (modify) | The "Started from a phone" group + **Seen**; NavCounts adds unseen |

**WorkMate** (`Documents\Dacs WorkMate`)

| File | Responsibility |
|---|---|
| `lib/scopes/domain/line_scope.dart` (create) | `LineScope` (state, why, scope name) + labels |
| `lib/scopes/domain/folder_scopes.dart` (create) | `FolderScopes` + `fitsFor(teamId)` (the server's contract → team → position rule) |
| `lib/scopes/domain/team_scope.dart` (create) | `TeamScopesView`, `TeamScopeCard` |
| `lib/scopes/data/scopes_remote.dart` (create) | `wr_my_line_states`, `wr_my_scopes`, `wr_pick_scopes`, `wr_team_scopes`, `wr_team_set_scope` |
| `lib/scopes/ui/scopes_copy.dart` (create) | All copy above + `ScopesFailure` (bilingual) |
| `lib/scopes/ui/team_scopes_sheet.dart` (create) | The tall `WmSheet`, dialogs, toasts |
| `lib/home/shortcut_row.dart` (modify) | 2×2 grid of one-line buttons (52 px, white, 16 px radius) |
| `lib/home/team_scopes_row.dart` (create) | The full-width Team scopes row with its status line |
| `lib/ui/home_shell.dart` (modify) | Shows the row for leaders; loads `wr_team_scopes` with Home's refresh |
| `lib/requests/data/requests_db.dart`, `request_repository.dart`, `requests_api.dart`, `request_remote.dart` (modify) | Cache line states and folder scopes; expose them in `RequestsView` |
| `lib/requests/detail/request_sheet.dart`, `lib/requests/list/*` (modify) | Scope line per item, the hold chip, the "Why on hold?" box |
| `lib/requests/compose/compose_screen.dart`, `compose_controller.dart`, `lib/requests/domain/request_draft.dart` (modify) | Per-item scope (auto / pick) |
| `lib/requests/domain/request_op.dart`, `lib/requests/sync/request_sync.dart` (modify) | `OpKind.pickScopes` |
| `lib/purchasing/domain/pur_models.dart`, `purchase_draft.dart`, `lib/purchasing/list/shopping_list_screen.dart`, `shopping_controller.dart`, `lib/purchasing/record/record_screen.dart`, `record_controller.dart`, `lib/purchasing/data/purchasing_remote.dart` (modify) | Switch, chip, reason, `wr_pur_record` / `wr_pur_correct` |
| `pubspec.yaml` (modify) | 0.20.0+1034 |

---

### Task 1: Server 0126 — phone reads, picks, the leader's switch, phone starts

**Files:** Create `supabase/migrations/0126_work_readiness_phone.sql` and `supabase/tests/wr_phone.pglite.mjs`. Modify `package.json` (`test:sql`).

**Interfaces:**
- Consumes: 0124 (`wr_line_state`, `wr_fits`, tables, `wr_ops`).
- Produces (all `security definer`, `revoke … from public, anon`, `grant … to authenticated`):
  - `wr_my_line_states() returns jsonb` → `{line_id: wr_line_state}` for the caller's own requests (the same last 100 as `pr_my_requests`). Requires `pr_is_requester()`.
  - `wr_my_scopes() returns jsonb` → `[{work_folder_id, scopes:[{sub_item_id,label,cost_label}], contract:[sub_item_id], teams:{team_id:[sub_item_id]}, position:[sub_item_id]}]`, for enabled folders among the caller's `pr_destinations`.
  - `wr_pick_scopes(p_op uuid, p_client_op uuid, p_picks jsonb) returns jsonb` → `{applied, skipped}`. The request is the caller's, by `client_op_id`; `p_picks = [{position, sub_item_id}]`. A pick applies only when that line's `source = 'none'` and `sub_item_id ∈ pick_from`. Then `source = 'picked'`, with an event. Anything else is skipped silently. An unknown request is refused `NOT_FOUND`.
  - `wr_team_scopes() returns jsonb` → `{folders:[{work_folder_id, project_name, work_name, team_names:[text], tiles:{now,hold}, groups:[{cost_label, scopes:[{sub_item_id,label,state,pct,now,hold,changed_at,changed_by_name}]}]}]}`. Only scopes with a `wr_assignments.team_id` the caller leads now (the Global Constraints rule), on enabled folders. **No amounts.**
  - `wr_team_set_scope(p_op uuid, p_folder uuid, p_sub_item text, p_started boolean, p_note text default '') returns jsonb` → the card. It re-checks leadership for that scope (`NOT_TEAM_SCOPE`) and writes the event `via 'phone'`.
  - `wr_seen(office_id uuid pk, owner_id, seen_at)` (RLS on, no policies). `wr_phone_starts() returns jsonb` (office) → the phone events since the caller's `seen_at`. `wr_mark_seen(p_op uuid) returns jsonb`.
  - **Redefine `wr_counts()`** → `{needs_scope, phone_unseen}`.

- [ ] **Step 1: Write the failing checks**

```js
ok(Object.keys(await asWorker(W, 'wr_my_line_states')).every(id => ownLines(W).includes(id)), 'P1 a worker sees only their own lines\' states');
ok(deepEq(fitsFromMyScopes(W, folder, team), await serverFits(lineOf(W, team))), 'P2 wr_my_scopes gives the phone the server\'s own fits');
ok((await pick(W, clientOp, [{ position: 0, sub_item_id: 's-wall' }])).applied === 1 && sourceOf(line0) === 'picked', 'P3 a pick applies to a Pick a scope line');
ok((await tagLine(line1, 's-ceil'), (await pick(W, clientOp, [{ position: 1, sub_item_id: 's-wall' }])).skipped === 1) && scopeOf(line1) === 's-ceil', 'P4 an office tag is never overwritten by a late pick');
ok(teamScopes(TL).folders[0].groups.flatMap(g => g.scopes).every(s => assignedTo(s, TEAM_TL)), 'P5 a leader sees only their teams\' scopes');
await removeFromTeam(TL); ok(await refused(() => teamSet(TL, 's-wall', true), 'NOT_TEAM_SCOPE'), 'P6 a former leader is refused');
await setRole(TL2, 'worker'); ok(await refused(() => teamSet(TL2, 's-wall', true), 'NOT_TEAM_SCOPE'), 'P7 named leader without the role is refused');
ok(earlyRows(await phoneRecordAfterStart()).length === 0, 'P8 a queued phone purchase sent after the scope started makes no early-buy row');
ok(earlyFor(await oldAppRecord(), wallLine).reason === null, 'P9 an old app\'s purchase lands as Reason missing');
ok((await teamSet(TL, 's-wall', true), (await officeCounts()).phone_unseen === 1) && (await markSeen(), (await officeCounts()).phone_unseen === 0), 'P10 phone starts show to the office until Seen');
```

(`phoneRecordAfterStart` records through `wr_pur_record` with `source 'workmate'` and a reason, after the scope was started; `oldAppRecord` uses plain `pur_record`.)

- [ ] **Step 2: Run** `node supabase/tests/wr_phone.pglite.mjs`. **Expected:** FAIL.
- [ ] **Step 3: Write 0126.**
- [ ] **Step 4: Run** the suite, `node supabase/tests/wr_readiness.pglite.mjs` and `npm run test:sql`. **Expected:** PASS. Add the new suite to `test:sql`.
- [ ] **Step 5: Checkpoint** (list the files; do not commit).

---

### Task 2: Office — "Started from a phone"

**Files:** Modify `js/work-readiness.js`, `js/work-readiness-screen.js`, `tests/work-readiness.test.js`.

**Interfaces:**
- Consumes: `wr_phone_starts`, `wr_mark_seen`, `wr_counts`.
- Produces: at the top of the Scopes tab, a group **Started from a phone ({n})**. Each row reads "{scope} · {Started|Not started} by {leader} · {time}" with its note. The group has one **Seen** button. NavCounts `scopes` = `needs_scope + phone_unseen`. When `wr_phone_starts` is missing (0126 not applied), the group is hidden and no error shows.

- [ ] **Step 1: Add WR-P1:** the count adds both numbers. **WR-P2:** a fake RPC answering `PGRST202` hides the group.
- [ ] **Step 2–4:** Run (FAIL) → implement → `node --check` + `npm test` (PASS).
- [ ] **Step 5: Checkpoint.**

---

### Task 3: WorkMate — scope models, remote, Team scopes sheet, Home redesign

**Files:**
- Create: `lib/scopes/domain/line_scope.dart`, `folder_scopes.dart`, `team_scope.dart`, `lib/scopes/data/scopes_remote.dart`, `lib/scopes/ui/scopes_copy.dart`, `team_scopes_sheet.dart`, `lib/home/team_scopes_row.dart`
- Modify: `lib/home/shortcut_row.dart`, `lib/ui/home_shell.dart`
- Test: `test/scopes/team_scopes_sheet_test.dart`, `test/scopes/scopes_models_test.dart`, `test/home/home_widgets_test.dart`

**Interfaces:**
- Produces:
  - `class LineScope { final String state; final String why; final String? scopeName; bool get onHold; String? scopeLine(); factory LineScope.fromJson(Map) }`. `scopeLine()` gives: `started` → "Scope: X"; `not_started` → "On hold until X starts"; `needs_scope` / `pick_scope` / `gone` → "Scope: the office picks"; `off` / `no_boq` / `tool` → null.
  - `class FolderScopes { String workFolderId; List<ScopeOption> scopes; List<String> fitsFor(String? teamId) }`: contract first, else the team's, else position.
  - `abstract interface class ScopesRemote { Future<Map<String, LineScope>> myLineStates(); Future<List<FolderScopes>> myScopes(); Future<void> pickScopes(String opId, String clientOpId, List<ScopePick> picks); Future<TeamScopesView> teamScopes(); Future<TeamScopeCard> setScope(String opId, String folderId, String subItemId, bool started, String note); }`. Missing function (`PGRST202`) → `ScopesUnavailable`.
  - `ShortcutRow`: a 2-column grid (gap 10) of buttons 52 px tall: white background, a 1 px `#E6E7E1` border, 16 px radius, the icon (22, green), and a **one-line** label (14.5, w700, ellipsis). Keys stay `shortcut-$id`. Null tiles close up.
  - `TeamScopesRow(status: String, statusColor: Color, onTap)`, key `team-scopes-row`. It shows only when `teamScopes` returned at least one folder. Its status line is "{n} items on hold" (brown) or "Nothing on hold" (green), or "Needs signal" when this session has no successful fetch.
  - `showTeamScopesSheet(context, remote)`: the tall `WmSheet`, built as in the design. Its dialogs are `AlertDialog`s. One op id is minted per dialog, and a retry reuses it.
- In `home_shell.dart`, `_isLeader` shows `TeamScopesRow` above `ShortcutRow`. Workers keep the four shortcuts.

- [ ] **Step 1: Write failing tests:**
  - `LineScope.scopeLine` for every `why`;
  - `fitsFor` order (contract beats team beats position);
  - ShortcutRow puts 4 tiles in 2 rows and never wraps a label (`maxLines: 1`);
  - TeamScopesRow is hidden on `ScopesUnavailable`;
  - the sheet: Start → dialog copy exact → confirm → toast; a no-signal fake → bilingual message and the card unchanged; `NOT_TEAM_SCOPE` → bilingual message and the sheet reloads.
- [ ] **Step 2: Run** `flutter test test/scopes test/home`. **Expected:** FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `flutter test test/scopes test/home && flutter analyze`. **Expected:** PASS, no new analyzer issues.
- [ ] **Step 5: Checkpoint.**

---

### Task 4: WorkMate — the worker's request: scope per item

**Files:**
- Modify: `lib/requests/data/requests_db.dart` (new tables `line_scopes(line_id pk, json)` and `folder_scopes(work_folder_id pk, json)`, schema version +1), `request_repository.dart`, `requests_api.dart` (`RequestsView.lineScopes: Map<String, LineScope>`, `folderScopes: List<FolderScopes>`), `request_remote.dart`, `lib/requests/detail/request_sheet.dart`, the requests list card
- Test: `test/requests/detail/request_screens_test.dart`, `test/requests/data/*`

**Interfaces:**
- Consumes: `ScopesRemote.myLineStates`, `myScopes`, `LineScope`.
- Produces:
  - the request sheet: under each line's progress label, `LineScope.scopeLine()` (on hold: brown, pause icon), plus the "Why on hold?" box when any line is on hold;
  - the list card: the chip "{n} on hold · {scope}".
  - Both are refreshed with `myRequests()` and cached for offline viewing. With `ScopesUnavailable`, they show nothing new.

- [ ] **Step 1: Write failing widget tests** (copy exact; the cache survives a restart; the unavailable server shows today's screen).
- [ ] **Step 2–4:** `flutter test test/requests` FAIL → implement → PASS (+ `flutter analyze`).
- [ ] **Step 5: Checkpoint.**

---

### Task 5: WorkMate — New request: the scope pick

**Files:**
- Modify: `lib/requests/domain/request_draft.dart` (draft line `scopePick: String?`, JSON `scope_pick`), `compose_controller.dart`, `compose_screen.dart`, `request_op.dart` (`OpKind.pickScopes`), `lib/requests/sync/request_sync.dart`
- Test: `test/requests/compose/compose_test.dart`, `test/requests/sync/*`

**Interfaces:**
- Consumes: `FolderScopes.fitsFor`, `ScopesRemote.pickScopes`.
- Produces:
  - Each item card shows "Scope: X · picked for you" when exactly one fits. With several, it shows "Which scope is this for?", one chip per fit (tap again to clear) and "Not sure? Leave it — the office picks.". With none, it shows nothing.
  - On send, when any line has a pick, enqueue `OpKind.pickScopes` **after** the submit op, with `body: {client_op: <the id the submit op sends as pr_requests.client_op_id>, picks: [{position, sub_item_id}]}`.
  - The sync runs it only after its submit succeeded. `NOT_FOUND` and `ScopesUnavailable` drop the op without showing a failure.

- [ ] **Step 1: Write failing tests:**
  - chip copy and toggle;
  - the pick survives a draft save and reload;
  - op order (submit before pickScopes);
  - `NOT_FOUND` drops the op silently;
  - no pick → no op.
- [ ] **Step 2–4:** `flutter test test/requests` FAIL → implement → PASS.
- [ ] **Step 5: Checkpoint.**

---

### Task 6: WorkMate — the buyer: switch, chip, early-buy reason

**Files:**
- Modify: `lib/purchasing/domain/pur_models.dart` (`ShoppingLine.scope: LineScope?` from `scope`), `purchase_draft.dart` (line `earlyReason`, JSON `early_reason`), `shopping_controller.dart`, `shopping_list_screen.dart`, `record_controller.dart`, `record_screen.dart`, `lib/purchasing/data/purchasing_remote.dart`
- Test: `test/purchasing/list/*`, `test/purchasing/record/*`, `test/purchasing/data/*`

**Interfaces:**
- Consumes: `LineScope`.
- Produces:
  - The Shopping list segment **Can buy now · On hold · All** with counts, shown only when some line's scope is active. It opens on Can buy now every launch (no storage).
  - The chip on each card, and "Buying it now asks for a reason." on on-hold cards.
  - Record: on a line whose shopping line is on hold, the reason field (1–300). Send is blocked with the bilingual refusal until it is filled; saving a draft is allowed.
  - `send` calls `wr_pur_record(p_op, p_body, p_reasons)`, and corrections call `wr_pur_correct`, with `p_reasons = {request_line_id: reason}`. On `PGRST202`, it falls back to `pur_record` / `pur_correct` with the same op id and body.
  - **The body is unchanged** from today.

- [ ] **Step 1: Write failing tests:**
  - the segment filters and its counts;
  - a line with no `scope` key counts as Can buy now;
  - Send is blocked until a reason is filled;
  - the body sent equals today's body;
  - the `PGRST202` fallback uses the same op id.
- [ ] **Step 2–4:** `flutter test test/purchasing` FAIL → implement → PASS.
- [ ] **Step 5: Checkpoint.**

---

### Task 7: Version, full checks, APK, device check

**Files:** Modify `pubspec.yaml` (`version: 0.20.0+1034`).

- [ ] **Step 1: Run** the full WorkMate suite and `flutter analyze` (both PASS). Then run Dacs Web's `npm test` and `npm run test:sql` (PASS).
- [ ] **Step 2: Build the release APK.** If gradle shows "Unable to establish loopback connection", use JDK 21, a short TEMP and `-Djdk.net.unixdomain.tmpdir`. Copy the APK to `Documents\WorkMate releases\dacs-workmate-0.20.0-1034.apk`.
- [ ] **Step 3: Device check** on the user's phone, with 0126 applied (with approval) and a test project turned on. Sign in as:
  - a **team leader:** Home row → sheet → Start → the office Scopes shows "Started from a phone"; Not started yet with a note; signal off → the bilingual message;
  - a **worker:** a request sheet shows the scope lines; New request with two fitting scopes → pick → the office shows the picked scope;
  - a **buyer:** the On hold tab → tick → Record → the reason is required → Bought early shows the reason.
- [ ] **Step 4: Checkpoint.** Give the file lists for both repos and the APK path. Publishing is a separate approval.

---

## Self-review notes

- **Spec §6.6 coverage:**
  - request form → Task 5;
  - worker's request → Task 4;
  - Team scopes → Task 3;
  - office notification → Tasks 1–2;
  - buyer → Task 6.
- **§9:** leader rule (P5–P7); worker sees only own lines (P1); no amounts (Global Constraints + P5's shape).
- **Left out (spec mentions, design didn't draw):** the team leader correcting a line's scope, and the requester changing a scope while editing a sent request. Both are left for a later release. The office's **Change** covers both today.
