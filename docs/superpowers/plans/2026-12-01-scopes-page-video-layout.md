# Scopes page in the video's layout — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild Requests › Scopes as the video's whole page. That means:
- a header with **Work readiness: On/Off**, **Recently started** and **Setup**;
- tiles with short lines;
- a **table per cost item** with a switch per scope;
- a **Shopping list** tab with Record purchase;
- **Lines to tag** cards with one-click picks;
- every open project listed.

**Architecture:** The page keeps the office frame (`js/split-view.js`) for its head, tiles, tabs, search,
pop-up and toasts.
- The Scopes, Shopping list and Lines to tag tabs draw their own body through the frame's existing
  `custom` / `onCustom` slot.
- New pure HTML builders live in a new `js/work-readiness-page.js` (`WR.page`), so they can be tested
  without a browser.
- The setup steps and Record purchase get small "open here" entry points, so they show over Scopes
  without leaving the page.

**Tech Stack:** Plain HTML + vanilla JS, no build step; tests are zero-dependency Node files run in a `vm` sandbox
(`tests/work-readiness.test.js`, `tests/split-view.test.js`); `npm test`.

**Spec:** `docs/superpowers/specs/2026-12-01-scopes-page-video-layout-design.md` (approved 1 Dec 2026). Rules it keeps:
`docs/superpowers/specs/2026-11-27-boq-work-readiness-design.md` and the "Work Readiness (0124)" bullet in `CLAUDE.md`.

## Global Constraints

- **No server or migration change** (0124–0126 stay). Only `js/work-readiness*.js` call `wr_*` (fence F1). Calling
  `pur_shopping_list` / `pur_me` from `js/work-readiness-screen.js` is allowed.
- **Words — today's, never the video's:**
  - Scopes · Scope · Started · Not started · On hold · Needs a scope · Pick a scope · Can buy now ·
    Can start now · Start all · Bought early · Reason missing.
  - No user-visible string in `js/work-readiness*.js` says "Waiting" or a bare "work" (fence F2;
    "Work readiness" is allowed).
- **Look:** the office's green v5 tokens; **no blue**.
  - The scope switch is the existing `att-switch` markup (`button.att-switch[role=switch][aria-checked]`
    with `span.att-switch-track`), as in Setup › Projects.
  - Tones: Started = green (`check`/`done`), Not started / On hold = gold, Needs a scope = red.
- **No peso amount anywhere on this page.**
  - The Shopping list tab shows only when `(await PurchasingAdmin.me()).canBuy`.
  - Bought early shows only when `view.bought_early_allowed`.
  - The Setup button shows only when `root.currentUserRole === 'owner'`.
- **Purchasing's own Shopping list does not change.** Record purchase keeps its rules: `wr_pur_record`
  only when a reason is typed.
- **Never run `npm run build`.** `npm test` stays green after every task.
- **Bump `?v=` to `20261201a`** (or a later letter) for every JS/CSS file a task changes, in `admin.html`.
- **The user commits by hand.** Make a checkpoint commit only if the user allowed commits for this work;
  never push.
- **Exact copy:**

| Where | Copy |
|---|---|
| Header | title **Scopes**; sub "Which BOQ scopes have started. Only their materials can be bought now; the rest are on hold until their scope starts."; live chip "Work readiness: On" / "Work readiness: Off"; buttons "Recently started" (+ count) and "Setup" |
| Tile hints | Can buy now "items of started scopes, plus tools" · On hold "can still be bought, with a reason" · Needs a scope "tag them once, then they follow their scope" |
| Tabs | Scopes · Shopping list · Lines to tag · Bought early |
| Cost item | "II · LABEL"; "1 of 4 started" / "All started"; button "Start all"; empty "Nothing to buy. This cost item has no materials." |
| Scope row | "No team or position yet"; "BOQ 35% done" (nothing when no %); "8 can buy now" / "5 on hold" / "Nothing requested yet"; "1 item bought early" / "2 items bought early"; "Started" + "by NAME · phone" or "by NAME, 27 Nov"; "Not started" + "not started yet"; switch label "Can start now"; link "History" |
| Switch off | title "Switch LABEL back to Not started?"; sub "N unbought item(s) go on hold again. Bought items stay bought." (first sentence only when N > 0); "Note (optional)" ≤ 300; button "Switch back" |
| Toasts | "LABEL started · N item(s) can be bought now" · "LABEL is not started · its items are on hold" · "Scope saved" |
| Off project | "Work readiness is off for this project."; owner button "Turn it on"; others "An owner can turn it on in Setup › Projects."; no BOQ "This project has no BOQ yet, so Work readiness can't be set up."; none "No open projects." |
| Shopping list | segment "Can buy now (N)" · "On hold (N)" · "All, one list (N)"; note "Items of started scopes, plus tools. Tools never wait."; row scope "Tool" for tools; link "Change"; button "Record purchase"; chips "Can buy now" / "On hold · SCOPE" / "Needs a scope" |
| Record warning (on-hold line) | "SCOPE hasn't started yet. You can still buy it. The owner will see who bought early and why." (no scope: "It has no scope yet. You can still buy it. The owner will see who bought early and why.") |
| Lines to tag why-line | pick_scope "N scopes fit TEAM. Pick the one this is for." (no team: "N scopes fit. Pick the one this is for.") · needs_scope "No contract, team or position gives it a scope." · gone "Its scope is no longer in the BOQ."; buttons: one per candidate (its label), then "Other scope…"; with no candidates "Choose a scope"; empty "Every open item has a scope." |
| Recently started pop-up | kicker "Recently started"; rows as today's phone rows; "Newest 100 shown" when 100 rows; button "Seen" |

## Review Focus

1. **A switch pressed twice, or while its call is still running.** Expect exactly one `wr_set_scope`; the switch
   is disabled until the answer; a failure shows the error and puts the switch back. *Test: Task 3, SC2–SC3.*
2. **A pop-up is open while the page redraws** (a switch elsewhere, a search). Expect the pop-up to stay open on
   the same item, because the `custom` body still passes `groups` with every row id. *Test: Task 3, SC5.*
3. **Record purchase opened from Scopes, then Cancel or Save.** Expect the office to stay on Scopes, with no
   `switchView('reqPurchasing')`. Opened from Purchasing, it behaves exactly as today. *Test: Task 6, SH4–SH5.*
4. **A project that is off, has no BOQ, or a company with no open projects.** Expect the right sentence; only an
   owner sees "Turn it on". *Test: Task 4, SU1–SU4.*
5. **A server without `wr_phone_starts`** (today's WR-P2 case). Expect the Recently started button hidden quietly
   and the rest of the page working. *Test: Task 3, WR-P2 rewritten.*

---

### Task 1: The page's pure parts (`WR.page`)

**Files:**
- Create: `js/work-readiness-page.js` (adds `WR.page`; loaded after `js/work-readiness.js` and before
  `js/work-readiness-screen.js`)
- Modify: `admin.html` (one `<script src="js/work-readiness-page.js?v=20261201a">` tag in that place)
- Modify: `tests/work-readiness.test.js`:
  - `loadWith` also loads `work-readiness-page.js`;
  - N2's script-order check includes the new file;
  - new section "SP".

**Interfaces — Produces** `WR.page = {...}` (all pure, every text escaped with `SplitView.esc`):

| Function | Returns |
|---|---|
| `TILE_HINTS` | `{ now, hold, needs }` |
| `scopeRowHtml(sc, opts)` | `string` |
| `costItemHtml(g, rowsHtml)` | `string` |
| `earlyCounts(rows)` | `{ [scope_label]: n }` |
| `shopCounts(lines)` | `{ now, hold, all }` |
| `shopRowHtml(line)` | `string` |
| `tagCardHtml(l)` | `string` |
| `whyLine(l)` | `string` |

- `sc` is a `wr_scopes_view` scope:
  `{ sub_item_id, label, state, pct, teams, positions, now, hold, changed_by_name, changed_at, changed_via }`.
- `opts = { earlyCount: number, busy: boolean }`.
- `scopeRowHtml` markup the screen relies on: row `div.wr-row[data-wr-scope=SUB]`; name
  `button.wr-row-name[data-wr-open=SUB]`; `button.att-link[data-wr-history=SUB]` only when `changed_at`; switch
  `button.att-switch[data-wr-toggle=SUB][role=switch][aria-checked]` (`disabled` when `busy`).
- `costItemHtml`: the head shows "1 of 4 started" / "All started", plus `button[data-wr-startall=COST_ITEM_ID]`
  while any scope is not started.
- `shopCounts` uses `WR.filterLines`' rule: `scope.state === 'hold'` (any why) is hold; no scope, or a tool, is now.
- `shopRowHtml` carries `button[data-wr-record=LINE]` and `button.att-link[data-wr-change=LINE]` (not for tools).
- `tagCardHtml`: one `button[data-wr-pick=LINE][data-sub=SUB]` per `pick_from` entry, then
  `button[data-wr-other=LINE]` "Other scope…"; with no `pick_from`, only `button[data-wr-other=LINE]` "Choose a scope".
- **Consumes:** `WR.WORDS`, `WR.chip`, `WR.filterLines`, `SplitView.esc`, `RequestsAdmin.formatQty`,
  `RequestsAdmin.formatDay`.

- [ ] **Step 1: Write the failing tests** (section "SP" in `tests/work-readiness.test.js`):

```js
test('SP1: a started scope row: BOQ %, count, by-line, switch on, History', () => {
  const { WR } = loadWith({});
  const h = WR.page.scopeRowHtml({ sub_item_id: 'a', label: 'Ceiling', state: 'started', pct: 35.2, teams: ['Team Mario'], positions: ['Carpenter'],
    now: 8, hold: 0, changed_by_name: 'Mario Santos', changed_via: 'phone', changed_at: '2026-11-27T02:00:00Z' }, { earlyCount: 0 });
  ok(/Team Mario · Carpenter/.test(h) && /BOQ 35% done/.test(h) && /8 can buy now/.test(h), h);
  ok(/by Mario Santos · phone/.test(h) && /data-wr-history="a"/.test(h), 'by-line + History');
  ok(/class="att-switch[^"]*"[^>]*role="switch"[^>]*aria-checked="true"[^>]*data-wr-toggle="a"|data-wr-toggle="a"[^>]*aria-checked="true"/.test(h), 'switch on');
  ok(/Can start now/.test(h), 'switch label');
});
test('SP2: a not-started row with no %, no team, nothing requested', () => {
  const { WR } = loadWith({});
  const h = WR.page.scopeRowHtml({ sub_item_id: 'b', label: 'Painting', state: 'not_started', pct: null, teams: [], positions: [], now: 0, hold: 0 }, { earlyCount: 0 });
  ok(!/BOQ/.test(h) && /No team or position yet/.test(h) && /Nothing requested yet/.test(h) && /not started yet/.test(h), h);
  ok(/aria-checked="false"/.test(h) && !/data-wr-history/.test(h), 'off, no History');
});
test('SP3: early count line, singular and plural; never for 0', () => {
  const { WR } = loadWith({});
  const base = { sub_item_id: 'c', label: 'Floor', state: 'not_started', pct: 0, teams: [], positions: [], now: 0, hold: 3 };
  ok(/1 item bought early/.test(WR.page.scopeRowHtml(base, { earlyCount: 1 })), 'one');
  ok(/2 items bought early/.test(WR.page.scopeRowHtml(base, { earlyCount: 2 })), 'two');
  ok(!/bought early/.test(WR.page.scopeRowHtml(base, { earlyCount: 0 })), 'none');
  eq(WR.page.earlyCounts([{ scope_label: 'Floor' }, { scope_label: 'Floor' }, { scope_label: null }]), { Floor: 2 }, 'grouped by scope');
});
test('SP4: cost item head: "1 of 2 started" + Start all; all started has no button; empty text', () => {
  const { WR } = loadWith({});
  const g = { cost_item_id: 'c1', label: 'Arch', division_no: 'II', scopes: [{ state: 'started' }, { state: 'not_started' }] };
  const h = WR.page.costItemHtml(g, '');
  ok(/II · Arch/.test(h) && /1 of 2 started/.test(h) && /data-wr-startall="c1"/.test(h), h);
  const all = WR.page.costItemHtml(Object.assign({}, g, { scopes: [{ state: 'started' }] }), '');
  ok(/All started/.test(all) && !/data-wr-startall/.test(all), all);
  ok(/Nothing to buy\. This cost item has no materials\./.test(WR.page.costItemHtml(Object.assign({}, g, { scopes: [] }), '')), 'empty');
});
test('SP5: shopping counts: needs-scope counts as on hold, tools and no-scope lines as can buy now', () => {
  const { WR } = loadWith({});
  const L = (why, state, kind) => ({ line_id: why + kind, kind: kind || 'material', scope: why ? { state, why } : undefined });
  eq(WR.page.shopCounts([L('started', 'now'), L('not_started', 'hold'), L('needs_scope', 'hold'), L('tool', 'now', 'tool'), L(null)]),
     { now: 3, hold: 2, all: 5 }, 'counts');
});
test('SP6: tag card: one button per candidate + Other scope…; none -> Choose a scope; why-lines', () => {
  const { WR } = loadWith({});
  const two = WR.page.tagCardHtml({ line_id: 'l1', description: 'Plywood', unit: 'pcs', still_to_buy: 6, requester_name: 'Rey', team_name: 'Team Mario',
    why: 'pick_scope', pick_from: [{ sub_item_id: 'a', label: 'Ceiling' }, { sub_item_id: 'b', label: 'Wall' }] });
  ok(/data-wr-pick="l1" data-sub="a"[^>]*>Ceiling/.test(two) && /data-wr-other="l1"[^>]*>Other scope…/.test(two), two);
  ok(/2 scopes fit Team Mario\. Pick the one this is for\./.test(two), 'why pick');
  const none = WR.page.tagCardHtml({ line_id: 'l2', description: 'Cement', why: 'needs_scope', pick_from: [] });
  ok(/>Choose a scope</.test(none) && !/data-wr-pick/.test(none), none);
  eq(WR.page.whyLine({ why: 'needs_scope' }), 'No contract, team or position gives it a scope.', 'needs');
  eq(WR.page.whyLine({ why: 'gone' }), 'Its scope is no longer in the BOQ.', 'gone');
});
test('SP7: shop row: tool says Tool and has no Change; a held line has the On hold chip; no peso sign', () => {
  const { WR } = loadWith({});
  const tool = WR.page.shopRowHtml({ line_id: 't', kind: 'tool', description: 'Drill', unit: 'unit', still_to_buy: 1, requester_name: 'Mario', scope: { state: 'now', why: 'tool' } });
  ok(/>Tool</.test(tool) && !/data-wr-change/.test(tool) && /data-wr-record="t"/.test(tool), tool);
  const held = WR.page.shopRowHtml({ line_id: 'h', kind: 'material', description: 'Tile', unit: 'box', still_to_buy: 38, requester_name: 'Lito',
    scope: { state: 'hold', why: 'not_started', scope_name: 'Floor Works' } });
  ok(/On hold · Floor Works/.test(held) && /data-wr-change="h"/.test(held) && !/₱/.test(held), held);
});
```

- [ ] **Step 2: Run:** `node tests/work-readiness.test.js`. Expected: FAIL. The SP tests throw because
  `WR.page` is undefined.
- [ ] **Step 3: Implement** `js/work-readiness-page.js` with the functions above. Add the script tag in
  `admin.html` and update `loadWith` / N2.
- [ ] **Step 4: Run:** `node tests/work-readiness.test.js`, then `npm test`. Expected: all pass, including F1 and F2.
- [ ] **Step 5: Checkpoint** (commit only if allowed).

---

### Task 2: The frame takes a kicker, header buttons and tile hints

**Files:**
- Modify: `js/split-view.js` (`render`, ~lines 444–525)
- Modify: `css/split-view.css`, or whichever CSS file holds `.sv-tile-label`: style `.sv-kicker` in the head,
  `.sv-head-actions` and `.sv-tile-hint`
- Modify: `tests/split-view.test.js`

**Interfaces — Produces** three optional `cfg` fields, which other screens never set:
- `cfg.kicker` (plain text): drawn as `<div class="sv-kicker">` above the title.
- `cfg.headHtml`: already-escaped HTML, drawn inside `.sv-head` after the seg as `<div class="sv-head-actions">`.
- `tiles[i].hint` (plain text): drawn as `<span class="sv-tile-hint">` after the label.

- [ ] **Step 1: Failing test** in `tests/split-view.test.js`, with the file's own harness:

```js
test('kicker, head actions and tile hints are drawn only when given', () => {
  // render once with { kicker:'P · Main', headHtml:'<button data-x>Setup</button>', tiles:[{n:1,label:'Can buy now',hint:'items of started scopes'}] }
  // expect: '<div class="sv-kicker">P · Main</div>' before 'sv-title'; '<div class="sv-head-actions"><button data-x>Setup</button></div>';
  //         '<span class="sv-tile-hint">items of started scopes</span>'
  // render again without them: none of the three class names appear
});
```

- [ ] **Step 2: Run:** `node tests/split-view.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** the three fields in `render`. Escape `kicker` and `hint`; insert `headHtml` as given.
- [ ] **Step 4: Run:** `node tests/split-view.test.js && npm test`. Expected: PASS. `office-v5-keep` is unchanged.
- [ ] **Step 5: Checkpoint.**

---

### Task 3: The Scopes tab: header, tiles, tables, switches, Recently started

**Files:**
- Modify: `js/work-readiness-screen.js` (`render`; replace `scopeCard` / `phoneRow` group use; add the switch handlers)
- Modify: `css/requests-admin.css` (`.wr-table`, `.wr-row`, `.wr-row-name`, `.wr-bar`, the count and state columns;
  rows wrap at ≤ 1280 px with the switch kept reachable)
- Modify: `tests/work-readiness.test.js` (rewrite X4, WR-P2, WR-P3, WR-P4; add SC1–SC5)

**Interfaces:**
- **Consumes:** `WR.page.*` (Task 1); `cfg.kicker`, `cfg.headHtml`, `tiles[].hint` (Task 2); the existing `WR.rpc`,
  `WR.counts`, `WR.navCount`, `WR.phoneStarts`, `WR.markSeen`, `WR.boughtEarly`, `WR.PHONE_STARTS_MAX`,
  `SplitView.open(key, id)`.
- **Produces:**
  - pop-up item ids `s:SUB` (scope, unchanged) and `recent` (Recently started);
  - `ui.tab` ids `scopes` | `shop` | `tag` | `early`;
  - the screen key `reqScopes` (unchanged).

**Behaviour:**
- **Load the page.** Read `wr_scopes_view` (as today). When `view.bought_early_allowed` and the tab is Scopes, make
  **one** `WR.boughtEarly({ folder })` read and pass `WR.page.earlyCounts(rows)[sc.label]` into each row. Then call
  `SV.render` with:
  - `kicker` = the folder label (as `loadFolders` builds it today);
  - `live` = "Work readiness: On";
  - `headHtml` = the Recently started button (`button.att-btn[data-wr-recent]` with "Recently started" and the count
    in a badge). It is hidden when `WR.phoneStarts()` answered null. The count is `phone_unseen` from `WR.counts()`,
    shown when > 0;
  - `tiles` with `hint`s;
  - `tabs`;
  - for the Scopes tab, `custom: true` plus `onCustom`, which writes `WR.page.costItemHtml(g, rows)` for each
    cost-item group whose scopes match the search, then wires its clicks.
- **Keep `groups`.** Still pass `groups` (one row `{ id: 's:' + sub, title: label }` per shown scope, in table order),
  so the frame's selection and Next keep working.
- **The "Started from a phone" group is removed** from the list.
- **Switch on.** Disable that switch, then call `wr_set_scope` with `{ p_op: WR.newOp(), p_folder, p_sub_item,
  p_started: true, p_note: '' }`. Toast "LABEL started · N item(s) can be bought now" and reload. On failure:
  `SV.toast(WR.errorMessage(e))` and redraw with the switch off. A second click while the call runs does nothing.
- **Switch off.** Open `RequestsAdmin.modal` with the Switch off copy and a note `textarea` (`maxlength="300"`). On
  submit, call `wr_set_scope` with `p_started: false` and the trimmed note, then toast and reload. Cancel changes
  nothing.
- **Start all.** Today's `startAll`, unchanged.
- **Bought early tab.** Unchanged: today's cards and pop-up. `custom` is not set for this tab.
- **The name, or History.** `SV.open('reqScopes', 's:' + sub)` opens today's `scopePanel`. History also scrolls the
  panel to its history section once filled.
- **Recently started.** `SV.open('reqScopes', 'recent')`. `onSelect('recent')` draws `SV.page(panel, { kicker:
  'Recently started', … })` listing today's phone rows: the newest 100, the "Newest 100 shown" note when 100, and a
  `button[data-wr-seen]` that calls `WR.markSeen(WR.newOp(), newestAt(phone))` and then reloads.

- [ ] **Step 1: Failing tests.** Rewrite X4 and WR-P2..P4 for the new structure (`seen.render.custom === true`;
  the HTML comes from `onCustom`, with a fake element whose `innerHTML` is captured), and add:

```js
atest('X4: Scopes tab: tables per cost item; no "BOQ" without a %; Start all titles; pop-up item pills', async () => {
  // same view/detail fixtures as today's X4
  // expect: seen.render.custom === true; captured innerHTML has 'II · Arch', '1 of 3 started', 'data-wr-startall="c1"',
  //         'BOQ 40% done' and no 'BOQ started'/'BOQ not started';
  // seen.render.groups ids === ['s:a','s:b','s:d','s:x'];
  // Start all handlers give 'Start all 2 scopes of Arch?' / 'Start 1 scope of Str?';
  // onSelect('s:b') item pills [{text:'On hold',tone:'gold'},{text:'Can buy now',tone:'done'}]
});
atest('SC1: header: kicker = folder label, live chip, Recently started with the unseen count, tile hints', async () => {
  // wr_counts { needs_scope:0, phone_unseen:2 }, wr_phone_starts: two rows
  // expect: seen.render.kicker === 'Proj · Main Contract'; seen.render.live === 'Work readiness: On';
  //         /data-wr-recent/.test(seen.render.headHtml) && /Recently started/.test(..) && />2</.test(..);
  //         seen.render.tiles.map(t => t.hint) deep-equals the three TILE_HINTS
});
atest('SC2: switch on sends one wr_set_scope (p_started true, fresh uuid op) even when clicked twice', async () => {
  // click [data-wr-toggle="b"] twice before the rpc resolves -> calls.filter(n => n === 'wr_set_scope').length === 1
});
atest('SC3: a failed switch-on toasts the error and draws the switch off again', async () => {
  // wr_set_scope rejects -> toast text === WR.errorMessage(err); last captured html has data-wr-toggle="b" with aria-checked="false"
});
atest('SC4: switch off asks first: modal title "Switch A back to Not started?", note sent trimmed, p_started false', async () => {});
atest('SC5: a redraw while a scope pop-up is open keeps it: groups still carry every row id', async () => {
  // render with selectedId 's:b'; type a search that still shows B -> seen.render.selectedId === 's:b' and 's:b' in group ids
});
atest('WR-P2: a server without wr_phone_starts hides Recently started quietly; other failures are thrown', async () => {
  // as today for WR.phoneStarts(); and !/data-wr-recent/.test(seen.render.headHtml || '')
});
atest('WR-P3: Recently started lists each start; Seen sends one fresh op and the newest created_at', async () => {
  // onSelect('recent', panel) -> body lists 'Wall' and 'Slab'; clicking [data-wr-seen] sends p_upto '2026-11-29T05:00:00Z' once
});
atest('WR-P4: 100 starts say "Newest 100 shown"; 99 do not; never "all"', async () => {});
```

- [ ] **Step 2: Run:** `node tests/work-readiness.test.js`. Expected: FAIL. The new and rewritten tests fail on
  the old card render.
- [ ] **Step 3: Implement** the behaviour above in `js/work-readiness-screen.js`, and the row CSS in
  `css/requests-admin.css`.
- [ ] **Step 4: Run:** `node tests/work-readiness.test.js && npm test`. Expected: PASS (F1/F2 included).
- [ ] **Step 5: Checkpoint.**

---

### Task 4: Every open project is listed; a project that is off; Setup from Scopes

**Files:**
- Modify: `js/work-readiness-setup.js`. Move `openSetup` / `runSetup` out of `setupSection` into a module-level
  `WR.openSetupPage(f, ctx)`; `setupSection` calls it, with its behaviour unchanged.
- Modify: `js/work-readiness-screen.js`: `loadFolders` keeps every open project's folders; the off state; the Setup
  button and pop-up item `setup`.
- Modify: `tests/work-readiness.test.js` (SU1–SU5; X5 and X6 must still pass unchanged)

**Interfaces — Produces** `WR.openSetupPage(f, { panel, onChange }) -> Promise<void>`:
- `f` is a `wr_office_folders` row: `{ work_folder_id, name, is_main, enabled, has_boq }`.
- It reads `wr_setup`, then draws the 4 steps in `panel` exactly as Setup › Projects does today.
- `onChange` is called after Turn on, Save or Cancel.

**Behaviour:**
- `loadFolders()` returns every open project's folders as `{ id, label, enabled, has_boq }`, not only the enabled
  ones.
- The picker opens on `ui.folder` when it is still listed, else the first enabled folder, else the first folder.
- Pick `cfg.off` from the folder on screen, using the Off project copy:

  | Situation | Title | Owner sees | Others see |
  |---|---|---|---|
  | No open projects | "No open projects." | | |
  | Folder has no BOQ | "This project has no BOQ yet, so Work readiness can't be set up." | | |
  | Folder is off | "Work readiness is off for this project." | the "Turn it on" button | "An owner can turn it on in Setup › Projects." |

  When the folder is off, `live` reads "Work readiness: Off".
- The **Setup** button (`button.att-btn[data-wr-setup]` in `headHtml`) shows only for owners, and only on a folder
  that is on.
- Setup and "Turn it on" both call `SV.open('reqScopes', 'setup')`. `onSelect('setup')` calls
  `WR.openSetupPage(folderRow, { panel, onChange: () => { SV.closePop(); cache = null; render(host); } })`.

- [ ] **Step 1: Failing tests:**

```js
atest('SU1: an off project: "Work readiness is off for this project.", Off chip; an owner gets Turn it on, which opens the setup', async () => {
  // wr_office_folders: [{F1 enabled:false, has_boq:true}], currentUserRole 'owner'
  // expect seen.render.off.title, seen.render.live === 'Work readiness: Off', seen.render.off.button.label === 'Turn it on';
  // onSelect('setup', panel) -> seen.calls includes 'wr_setup'
});
atest('SU2: staff on an off project see the owner sentence and no button; no Setup button anywhere', async () => {});
atest('SU3: a project with no BOQ says it cannot be set up, with no button', async () => {});
atest('SU4: no open projects -> "No open projects."', async () => {});
atest('SU5: the picker lists off projects too and opens on the first one that is on', async () => {
  // folders [off F1, on F2] -> seen.render.seg.options has both; the first wr_scopes_view call is for F2
});
```

- [ ] **Step 2: Run:** `node tests/work-readiness.test.js`. Expected: FAIL (SU1–SU5).
- [ ] **Step 3: Implement** `WR.openSetupPage` (move, don't rewrite: `buildSetup` / `stateFrom` and the step HTML
  stay as they are) and the screen changes above.
- [ ] **Step 4: Run:** `node tests/work-readiness.test.js && npm test`. Expected: PASS, with X5 and X6 unchanged.
- [ ] **Step 5: Checkpoint.**

---

### Task 5: Lines to tag as cards with one-click picks

**Files:**
- Modify: `js/work-readiness.js` (add `tagLine`)
- Modify: `js/work-readiness-screen.js` (the `tag` tab becomes `custom`)
- Modify: `css/requests-admin.css` (`.wr-tagcard`)
- Modify: `tests/work-readiness.test.js` (TG1–TG3)

**Interfaces — Produces:**
- `WR.tagLine(op, lineId, subItemId) -> Promise` calls `wr_tag_line` with `{ p_op, p_line, p_sub_item }`.
- The `tag` tab draws `WR.page.tagCardHtml(l)` for each `view.to_tag` line matching the search, and passes `groups`
  rows `{ id: 'l:' + line_id, title }`.
- `button[data-wr-pick]`: disables every pick button on that card, then calls
  `WR.tagLine(WR.newOp(), line, sub)`. It toasts "Scope saved" and reloads. On failure: toast
  `WR.errorMessage(e)` and enable the card's buttons again.
- `button[data-wr-other]`: `SV.open('reqScopes', 'l:' + line)`, which opens today's `tagPanel`, unchanged.

- [ ] **Step 1: Failing tests:**

```js
atest('TG1: one click on a candidate sends wr_tag_line once with a fresh uuid op, then "Scope saved"', async () => {});
atest('TG2: a line with no candidates shows only Choose a scope, which opens the l: pop-up', async () => {});
atest('TG3: no lines -> "Every open item has a scope."', async () => {});
```

- [ ] **Step 2: Run:** `node tests/work-readiness.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run:** `node tests/work-readiness.test.js && npm test`. Expected: PASS.
- [ ] **Step 5: Checkpoint.**

---

### Task 6: Shopping list tab, and Record purchase over Scopes

**Files:**
- Modify: `js/purchasing-admin-record.js`:
  - add `PA.recordIn(host, me, c)`;
  - honour `c.back` in the three places that today call `root.switchView('reqPurchasing')` / `PA.openPurchase` for
    a new purchase: save done, Cancel, and no ctx;
  - add the Record warning line above the existing early-reason box.
- Modify: `js/work-readiness-screen.js` (the `shop` tab; pop-up item `rec:LINE`)
- Modify: `css/requests-admin.css` (`.wr-shoprow`)
- Modify: `tests/work-readiness.test.js` (SH1–SH5); `tests/office-v5-keep.test.js` fixtures are untouched, because
  strings are only added.

**Interfaces — Produces** `PA.recordIn(host, me, c) -> Promise`:
- `c = { requestLines: [shoppingRow], back: () => void }`.
- It sets the module's `ctx = c`, `st = null`, and draws today's form in `host`.
- **When `ctx.back` is set**, Save done and Cancel call `ctx.back()` (after clearing `ctx`/`st`). They do **not** call
  `switchView` or `openPurchase`. A replayed save still shows its notice. With `back` unset, behaviour is exactly
  today's.
- **The Record warning** (copy table) shows on every form row where the early-reason box shows, in Purchasing too.

**Consumes:**
- `PurchasingAdmin.me()` → `{ canBuy, isOwner, userId }`;
- `pur_shopping_list({ p_batch: null, p_folder: folder, p_scope: 'open' })`;
- `WR.page.shopRowHtml`, `WR.page.shopCounts`, `WR.filterLines`.

**Behaviour:**
- **The tab.** Added only when `me.canBuy`. `ui.shop` resets to `'now'` each time the tab is opened, with no storage.
  The segment uses the frame's `seg` with the counts. The note line comes from the copy table.
- **Change.** Opens the `l:LINE` pop-up. `tagPanel` accepts a shopping row as well as a `to_tag` row.
- **Record purchase.** `SV.open('reqScopes', 'rec:' + line)`. Its `onSelect` draws
  `body = SV.page(panel, { kicker: 'Purchasing', title: 'Record purchase', wide: true, keep: true })`, adds the
  classes `pur-tab req-detail` to `body`, then calls
  `PA.recordIn(body, me, { requestLines: [row], back: () => { SV.closePop(); cache = null; render(host); } })`.

- [ ] **Step 1: Failing tests:**

```js
atest('SH1: no Shopping list tab, and no pur_shopping_list call, for an account that cannot buy', async () => {});
atest('SH2: the segment counts Can buy now / On hold / All, one list, with needs-scope lines on hold and tools can-buy', async () => {});
atest('SH3: the tab opens on Can buy now every time it is opened', async () => {});
atest('SH4: Record purchase from Scopes calls PA.recordIn with [row] and back; Cancel calls back, never switchView', async () => {
  // load purchasing-admin-record.js in the sandbox with a fake switchView counter (see the R tests' loader)
});
atest('SH5: PA.openRecord with no back still ends in switchView("reqPurchasing") (Purchasing unchanged)', async () => {});
```

- [ ] **Step 2: Run:** `node tests/work-readiness.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.** The record file changes are navigation and the warning line only. Do not change the
  body, reasons or save path (R1–R9 must pass unchanged).
- [ ] **Step 4: Run:** `node tests/work-readiness.test.js && npm test`. Expected: PASS, R1–R9 and `office-v5-keep`
  included.
- [ ] **Step 5: Checkpoint.**

---

### Task 7: Cache-busters, docs and the browser check

**Files:**
- Modify: `admin.html`. Every file changed in Tasks 1–6 is at `?v=20261201a` or later: `split-view.js`,
  `purchasing-admin-record.js`, `work-readiness.js`, `work-readiness-page.js`, `work-readiness-screen.js`,
  `work-readiness-setup.js`, `css/requests-admin.css` and the split-view CSS file.
- Modify: `tests/work-readiness.test.js`. X7 also requires `≥ '20261201a'` for those files, and includes
  `js/work-readiness-page.js`.
- Modify: `docs/ARCHITECTURE.md` line 153. Add `work-readiness-page.js` (`WR.page`, pure parts). Note that Scopes is
  the video's page: tables with switches, a Shopping list tab (buyers), Lines-to-tag cards, every open project, and
  Setup from Scopes.

- [ ] **Step 1:** Update X7 (failing until the busters move).
- [ ] **Step 2:** Bump the busters. Run `npm test`. Expected: exit 0.
- [ ] **Step 3: Syntax check:** `node --check` each changed JS file. Expected: no output.
- [ ] **Step 4: Browser check** (serve the folder locally, `admin.html`, signed in as the owner; then as staff). Check:
  - the page matches the video's office frames ~1440–2010 in the office's green;
  - the switch flips a scope and the tiles move;
  - switching back asks first;
  - Recently started opens and Seen works;
  - Setup opens the steps;
  - an off project shows Turn it on (owner only);
  - Lines to tag one-click works;
  - Shopping list (owner) Record purchase opens over Scopes and Cancel stays on Scopes;
  - at 1280 px every switch is reachable;
  - staff see no peso and no Setup.

  Note anything not checked.
- [ ] **Step 5: Checkpoint.**

---

### Task 8 (added 1 Dec 2026): the setup steps in the video's layout

**Files:**
- Modify: `js/work-readiness-setup.js` (`runSetup`'s `stepHtml` / `draw`)
- Modify: `css/requests-admin.css` (`.wrs-steps`, `.wrs-setup-*`)
- Modify: `js/work-readiness-screen.js` and `setupSection` (pass `ctx.label`)
- Modify: `tests/work-readiness.test.js` (ST1–ST5; X6 must still pass)

**Interfaces:** `WR.openSetupPage(f, { panel, onChange, onError, label })`. `label` is the project label shown
in the head (falls back to `f.name`). Nothing else changes.

- [ ] **Step 1: Failing tests:**
  - ST1 head + step bar + step 1 cards;
  - ST2 step 3 cards with tick boxes, and ✓ on finished steps;
  - ST3 footer: Cancel left, Back and Next right;
  - ST4 step 4 tiles;
  - ST5 Setup › Projects passes "PROJECT · Main Contract".
- [ ] **Step 2: Implement.** The markup changes only; the step logic, `data-wr-*` hooks and `buildSetup` /
  `stateFrom` are untouched.
- [ ] **Step 3: Run** `node tests/work-readiness.test.js && npm test`, check in the preview, and bump the cache tags.
