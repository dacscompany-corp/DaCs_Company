# BOQ Work Readiness — buy only for scopes that can start

**Status:** **APPROVED by the owner, 27 Nov 2026** ("Approved"), including the words Scope / On hold and the fit with
the current screens (link page §6, §8). Not built: the build waits for a plan and the owner's go-ahead. · **Release:** 1 of 2

**Connected with Materials Quotation (27 Nov 2026):** the rules both features share are in
`2026-11-27-work-readiness-materials-quotation-link.md`: one "Can buy now" rule, the same words, who sees what, the
build order, and how both fit the current DAC's screens. Where this spec and that page disagree, that page wins.
Prototype of both together, drawn with the office's own screen code:
`tmp/work-readiness-quotation-prototype.html` (never commit it).

**Words (changed 27 Nov 2026, to fit the current system):** the owner calls *Ceiling Works* a "work", but in DAC's
**"work" already means Main Contract / Additional Works** (`work_name` on every request card; "PROJECT AND WORK" on
the WorkMate form). So on screen a BOQ sub-item is a **scope**, and the module is **Scopes**. And because WorkMate
already says "Waiting for the office", a line whose scope hasn't started is **On hold**, not "waiting". A scope is
**Started** or **Not started**. Full word list: link page §6.

## 1. Intent

Owner's words (27 Nov 2026): the company is a small business and "cannot abono lahat ng item
para bilihin ng isahan lamang". It cannot front the money to buy every requested item at once.
Today any requested item can be bought as soon as it's requested. Materials for work that can't
start yet get bought early and "dagdag lang sa warehouse": they sit there, holding the cash.

This feature makes buying follow the **BOQ / accomplishment report**. Each **scope** gets a
**"Can start now"** switch. A scope is a BOQ sub-item, such as *Ceiling Works* under
*ARCHITECTURAL / INTERIOR FINISHING WORKS*. Requested items tagged to a started scope
**can be bought now**; the others are **on hold**. The **admin, the site supervisor and the team leader**
keep the switches up to date. Owner: "they are the key of this idea".

**Where it sits:** step 2 of the owner's 9-step purchasing process ("Site Supervisor checks the
request against approved plans, actual site needs…"). That is after WorkMate Requests (step 1)
and before Materials Quotation (step 3, `2026-11-26-materials-quotation-design.md`).

```
Requests › Scopes                    Sample Residence ▾
[ Can buy now 11 ] [ On hold 7 ] [ Needs a scope 3 ]
Scopes 9 · Lines to tag 3 · Bought early 2
II · ARCHITECTURAL / INTERIOR FINISHING WORKS · 4                     [ Start all ]
  ┌ Started            5 can buy now ┐  ┌ Not started          5 on hold ┐
  │ Ceiling Works                    │  │ Wall Works                     │
  │ Team Mario · Carpenter           │  │ Team Mario · Team Toto         │
  │ BOQ 35% · by Mario Santos, phone │  │ BOQ 0%                         │
  │                        Open ›    │  │ [ Start it ]          Open ›   │
```

## 2. Decisions the owner made (27 Nov 2026)

The owner said "work"; it reads "scope" here (see Words above).

| # | Decision |
|---|---|
| W1 | Follow the BOQ: cost item → its scopes (sub-items) → requested materials. General Requirements has nothing to buy. |
| W2 | One **"Can start now"** switch per scope. A cost item that can be done at once (owner's example: Electrical, "kaya nang iisahan") can be started whole. |
| W3 | Only items of **started** scopes can be bought now. |
| W4 | Each requested item's scope is **picked automatically from the requester's account**: the works of a linked labor contract first, then the position. The requester picks only when more than one scope fits. The team leader or office can correct it. |
| W5 | **Soft, not a block:** an item whose scope hasn't started **can still be bought**. Buying it shows a warning and needs a **reason**. The admin sees who bought early and why. |
| W6 | A team leader switches on **only their own team's scopes**, directly from the phone. The **admin and site supervisor are notified** at once and can switch it back. Every change is logged. Owner: "yes if this is user friendly". |

**Calls made in writing this up (owner may overrule):**
- The BOQ order is **shown, not enforced**. Several scopes may be started at the same time.
- A work folder (Main Contract or Additional Works) **with no BOQ works as today**: nothing is on hold.
- The **site supervisor is an office staff account**; there is no new role. Any active office
  account (`pr_is_office()`) may switch any scope of its company.
- The **request's team is a source for the automatic pick**, between the contract and the
  position. A request already carries its team (`pr_requests.team_id`), and the team is also
  what decides which scopes a leader may switch (W6).
- **A line with no scope counts as on hold**, so only "tagged to a started scope" can be bought now.
  The office tags it in one click.
- **Switching a scope back to Not started:** items already bought stay bought; unbought items go on hold again.
- The worker sees **why** an item is on hold: "On hold until Wall Works starts".
- **Off by default, turned on per project**, in **Setup › Projects** beside *Allow requests* and *Item history*.
  Turning it on starts a setup (who does which scope; which scopes already started) with a preview of what will
  be on hold. That way the open requests of a running project don't all suddenly stop.
- **Two releases.** Release 1 is the server and office screens. It works with **today's WorkMate
  app**, because the server does the automatic pick when a request arrives. Release 2 is the
  WorkMate app: the scope shown and changed on requests, the on-hold status, the team leader's
  switch, and the buyer's phone Shopping list.
- The phone shows **scope names only**, never BOQ amounts, in **English** (WorkMate's rule: screen copy is English;
  only failure messages are English then Tagalog).
- **Materials only.** Tool lines are never on hold: a tool is bought once and moves between jobs.
- **Who turns it on:** owner accounts (owner role, active), per work folder. It's a project
  setting, not a company-wide switch.
- **The "Bought early" list is for owner accounts and Buyer staff only.** Purchase rows are
  buyer-only today, so non-buyer staff don't see who bought what.

## 3. Goals, non-goals, anti-goals

**Goals (Release 1)**
- **Per project:** turn it on, say who does each scope (teams, positions, linked contract works) and
  mark scopes already started.
- Every open request line gets its scope automatically, or shows **"Needs a scope"** for the office.
- A new Requests module, **Scopes**, with the switches, "Start all" per cost item, item counts and history.
- The Purchasing **Shopping list** gets **Can buy now · On hold · All**.
- Recording a purchase for an on-hold item needs a reason. A **"Bought early"** list shows them.
- Materials Quotation follows the same "Can buy now" rule (link page §2–§3).

**Goals (Release 2)** — WorkMate: the scope on the request form, the on-hold status for the worker, the
team leader's switch, the office notification, and the buyer's phone Shopping list.

**Non-goals**
- Forcing the BOQ order, or "this scope waits for that one" (Work Plan already has dependencies).
- Marking a scope finished automatically from the BOQ % (shown as information only).
- Dates and schedules (Work Plan).
- Budget or cash checks (steps 4–5 of the owner's process).
- Supplier prices, picks and the buy list: they belong to Materials Quotation, which reads this feature's "Can buy
  now" state (link page).
- Renaming anything that exists: "work" keeps meaning Main Contract / Additional Works.

**Anti-goals — the feature fails if any of these happen, even if it "works"**
- A switch, tag or reason **moves money**: Spent / Earned / Profit, an expense, a purchase's cost,
  what a purchase covers, or a payment.
- It **writes to the BOQ** (`boq_documents`). The BOQ is **read-only** here.
- A purchase is **blocked** because a scope hasn't started (W5 is soft; only the office screens ask for the reason).
- The system **guesses a scope from the item's name**. Only the account's links or a person's pick count.
- Staff, team leaders or workers see **BOQ amounts or prices** through this feature.
- Turning it on puts a project's open requests **all on hold without warning**.
- A team leader switches **another team's** scope, or a **former** leader still can.
- The new words collide with the old ones: "work" for a BOQ item, or "waiting" for an on-hold line.

## 4. Constraints from the project (read CLAUDE.md first)

- **Stack:** plain HTML + vanilla JS, no build step. Office v5 frame: screens are drawn by
  `SplitView.render` (`js/split-view.js`) as cards + one pop-up, like Queue and Purchasing. Follow "Adding a nav
  section / module" in CLAUDE.md, including `_FOCUS_SUBVIEWS`.
- **Migration number:** the next free one at build time. Materials Quotation may take 0124 first
  (link page §7). Never reuse a number.
- **Database rules:** new tables get RLS in the same migration, and writes go through
  `security definer` functions. Phone writes carry an operation id (the `pr_ops` / `wp_ops` pattern).
- **Request rules stay untouched:**
  - a line keeps its id forever;
  - `pr_lines.version` catches stale offline edits;
  - Still to buy is never negative;
  - the catalogue lock holds.
  Prefer a **separate table** for a line's scope over a new `pr_lines` column, so line versions and
  the phone's offline edits aren't disturbed (builder's call, with reason).
- **The BOQ:**
  - `boq_documents.cost_items` is JSON: cost item `{id, label, divisionNo, subItems}` → sub-item
    `{id, label, lineItems}` → line items. The BOQ screen calls the level a "Sub-item".
  - Ids come from `genId()` in `js/boq-module.js`. A re-import (`tools/boq-import/`) or deleting and
    re-adding a sub-item makes **new ids**.
  - A folder may have several BOQ documents. Use **the same rule as project progress**
    (`ll_folder_progress` in 0113 / `_folderCompletion`): the folder's **own** BOQ with the most
    cost items. Additional Works uses its own folder's BOQ, never the main project's.
- **Where a request goes:** `pr_requests.folder_id` + `work_folder_id` (Main Contract = the project
  itself, or one Additional Works child). Scopes are per `work_folder_id`.
- **What ties a person to a scope today:**
  - `profiles.position`: typed trade text;
  - `pr_teams` / `pr_team_members` (Setup › Teams): not tied to a project;
  - linked labor contracts: `labor_contracts.worker_id` (0113, linked by the main owner only), whose
    `works` are typed names.
  None of them points to a BOQ id yet.
- **Purchase recording:** purchases cover request lines through `pur_record` and its correction /
  replace / change-request paths (`js/purchasing-admin-record.js`, `pur_cover_lines`). Its money
  and cover rules, op ids and Reconciliation **must not change**. Only the early-buy reason is added. Project
  Control's Add Expense records through `pur_record` too, but a new expense there covers no request line.
- **WorkMate** is a separate Flutter repo (`dacscompany-corp/DAC-S-Workmate`):
  - requests are drafted offline; the buyer's purchases are queued offline (`lib/purchasing/`);
  - old app versions must keep working;
  - publishing a new version is a separate approval;
  - screen copy is English; failure copy is English then Tagalog (`requests_copy.dart`).
- **Notifications:** the office has **no notification bell** for this. It has the red "needs you" counts on its
  modules (`NavCounts`, `js/split-view.js`). The `notifications` table is the client-facing one.

## 5. Approaches considered

| Way | What | Trade-off | Picked? |
|---|---|---|---|
| **1. Switch per BOQ sub-item id** | New tables keyed by the BOQ's own sub-item id; the BOQ stays read-only | Always matches the BOQ people see; must handle a scope whose id disappears | **Yes** |
| 2. Copy the BOQ's sub-items into a table | Stable own ids | Drifts from the BOQ whenever it's edited; someone has to re-sync | No |
| 3. Reuse Work Plan tasks | Phone screens, statuses, dependencies already exist | Tasks come from meetings, not the BOQ; mixing the two confuses both | No |

## 6. How it works (Release 1)

### 6.1 Turning it on, per project

In **Requests › Setup ▾ › Projects**, a project's pop-up already has two switches (*Allow requests*, *Item
history*). It gets a third, **Work readiness**, for owner accounts, per **work folder** (Main Contract, or an
Additional Works job with its own BOQ). A work folder with no BOQ shows the switch off and greyed: "No BOQ saved".

Switching it on opens the setup in the same pop-up (a kept page: a stray click never closes it):

1. **Scopes from the BOQ:** in BOQ order, grouped by cost item, with each scope's open items.
2. **Who does each scope:** tap the teams (from Setup › Teams) and positions. Each linked labor contract on this
   folder has its works linked to BOQ scopes here.
3. **Already started:** tick the scopes under way.
4. **Preview:** "N can be bought now · M will be on hold · K need a scope". Then **Turn on**.

Until a work folder is turned on, nothing changes for it. Turning it off brings back today's
behaviour; switches, tags and history are kept.

### 6.2 Which scope a request line is for (automatic pick)

For a line of a request to work folder W, made by person R on team T:

1. R's **linked labor contracts** on W (not ended) whose works are linked to BOQ scopes → those scopes.
2. Otherwise: the scopes assigned to **team T**.
3. Otherwise: the scopes assigned to **R's position** (trimmed, case-insensitive).

- **Exactly one** → tagged (source: contract / team / position).
- **Several** → "Pick a scope" for the office (Release 2: the worker picks among them on the phone).
- **None** → "Needs a scope" for the office.

More rules:
- **When:** the server does this when a request (or a new line) arrives, so today's app works
  unchanged.
- **Corrections:** the office can change any line's scope. Release 2 adds the team leader (lines of
  their team's requests) and the requester (while editing their own request). Every change is
  logged: who, from, to, when.
- **A scope that disappears:** a tagged scope no longer in the BOQ shows **"Scope no longer in the
  BOQ"** and counts as "Needs a scope" until it is re-tagged.
- **On hold:** a line with no scope counts as on hold (calls, §2).

### 6.3 The switches

- **States:** **Not started** (the default) or **Started**. The BOQ % complete is shown beside each scope as
  information (a percentage, never an amount).
- **Office:** may switch any scope, and "Start all" per cost item (one log row per scope); may switch back to
  Not started, with an optional note.
- **History:** append-only, never edited (who, when, from → to, office or phone, note).
- **Switching back:** bought items stay bought; the rest go on hold again. Arranged portions stay
  arranged and show the On hold chip. Materials Quotation keeps their supplier picks.

### 6.4 What changes in Purchasing

- **One rule, one place:** a line's state (Can buy now / On hold, its scope and why) comes from one server
  function, suggested `wr_line_state(line_id)`. `pur_shopping_list` and Materials Quotation's `mq_list` both call
  it; neither works it out on its own (link page §2).
- **Shopping list** (the real one: cards under their weekly cutoff, tick boxes, "Record purchase (N)"):
  - `pur_shopping_list` adds, per line, its scope (name, state) and `can_buy_now`, from that function. Today's
    WorkMate buyer app reads this list too; it ignores the new fields and shows one list, as now;
  - the toolbar gets **Can buy now · On hold · All** beside the batch, project and Mine / Unassigned / Urgent
    filters. It opens on Can buy now;
  - each card gets one more chip: the scope ("Ceiling Works") when it can be bought now, **"On hold · Wall Works"**
    when not, or **"Needs a scope"**;
  - the line's pop-up gets a **Scope** section (state, source, **Change**) under Figures and Weekly portions.
- **Assigning a buyer or marking arranged:** still allowed on on-hold lines, with the chip.
- **Recording a purchase that newly covers an on-hold line** (a line it didn't cover before), by any
  path (Record purchase, a correction, a replace, an applied change request):
  - in Record purchase's **"What was bought"** card for that item, one more row appears, like "Why more than
    needed?": **"Why buy it before Wall Works starts?"** (1–300 characters). The office screen requires it;
  - the server stores it per covered line (purchase, line, scope, who, when);
  - the server **never refuses** a purchase because of Work Readiness. A purchase that arrives without a reason
    (today's WorkMate buyer app, or one queued offline on the phone) is recorded and shows on Bought early as
    **"Reason missing"**. The buyer who recorded it, or an owner account, adds the reason once, and that step is
    logged. *(Changed 27 Nov 2026: refusing would make an already-paid purchase fail to send from the phone. See
    link page §5.)*
  - **nothing else in recording changes**: cost, covers, op ids, Cover / funding.
- **Stock and tools:** issuing from the warehouse is not affected; those items were bought already.
- **The "Bought early" list:** line, scope, who bought, when, from the office or the phone, reason (or **Reason
  missing**, with **Add reason**). No pesos. Owner accounts and Buyer staff only (calls, §2).
- **Materials Quotation** (link page §3): its Items tab has the same Can buy now · On hold · All switch, and its buy
  list holds Can buy now lines only. Each scope's pop-up on the Scopes screen has **Compare prices**, which opens it
  filtered to that scope.

### 6.5 Office screens (all in the v5 frame, `SplitView.render`)

- **Requests modules:** Queue · **Scopes** · **Materials Quotation** · Purchasing · Stock · Tools · Setup ▾ — in
  the order the work flows (request → can it start → where to buy → record). *(My call: Purchasing moves after the
  two new modules; nothing else about it changes. Purchasing stays buyer-only.)*
- **Scopes** (view id e.g. `reqScopes`), owner and office staff:
  - header: title, sub-line, project picker; **tiles** Can buy now · On hold · Needs a scope (click → Materials
    Quotation filtered, or Lines to tag);
  - **tabs:** Scopes (count) · Lines to tag (a "needs you" count) · Bought early (owner accounts and Buyer staff);
  - **Scopes tab:** one group per cost item ("II · ARCHITECTURAL / INTERIOR FINISHING WORKS"), its **Start all**
    button in the group's line; one **card** per scope: pill Started / Not started, the count on the right
    ("5 can buy now" / "5 on hold"), title, teams and positions, "BOQ 35% done · started by …", and a **Start it**
    button on not-started cards;
  - **a scope's pop-up:** What to do now (start it, or switch it back), Facts (state, teams, positions, BOQ %),
    its items (with **Compare prices**), and History;
  - **started from a phone** (Release 2): a group at the top of the Scopes tab until an office account presses
    **Seen**.
- **The Requests "needs you" count** (`NavCounts`): the Scopes module counts the lines that need a scope (and, in
  Release 2, phone switches not yet seen). A count of items, never an amount.
- **Queue → a request's pop-up:** in **Items (n)**, each line shows **Scope: Ceiling Works** with **Change**, and the
  On hold chip when it is. The request's **Work** fact (Main Contract / Additional Works) stays as it is.
- **Setup › Projects:** the Work readiness switch and setup (§6.1).
- **Purchasing:** the Shopping list and Record purchase changes above.

### 6.6 Release 2 — WorkMate (outline; English screen copy)

- **Request form** (the real one: "PROJECT AND WORK", then "ITEMS"): each item shows **Scope: Ceiling Works**
  (picked automatically). When more than one scope fits, a choice appears: "Which scope is this for?" with
  "Not sure? Leave it — the office picks."
  - The phone caches each project's scope list (names, ids, who does them) for offline drafting.
  - The server re-checks on submit; a scope that is no longer valid becomes "Needs a scope".
- **Worker — Requests → a request:** under each item's progress line ("Arranged for purchase", "Waiting for the
  office"…), a scope line: **Scope: Ceiling Works**, and when on hold, **"On hold until Wall Works starts"**.
- **Team leader — a Home shortcut, "Team scopes"** (in Home's shortcut row after My proposals, opening a tall sheet
  like My tools; `home_shell.dart` `_shortcuts()`, `ui/wm_sheet.dart`):
  - It shows only the scopes assigned to a team they **currently** lead (re-checked on every call,
    like 0111's `tl_i_lead`): each with its state, its item count, and **Start this scope** (or **Not started
    yet** to switch back).
  - Online only, with a confirm dialog (like the app's other confirms): "Start Wall Works? Its 5 items can be bought
    now. The office is told at once and can switch it back."
  - Failure messages are English then Tagalog, like every WorkMate failure.
- **Office notification:** the "started from a phone" group and count (§6.5), per office account. A Messenger or
  push alert is out of scope.
- **Buyer on the phone** (WorkMate's existing Purchasing screens, which read `pur_shopping_list` and record with
  `pur_record`, queued when offline): the Shopping list gets the same Can buy now · On hold · All, and Record
  purchase gets the reason box for an on-hold line. Until then a phone purchase without a reason shows as **Reason
  missing** (§6.4).

## 7. Data (suggested names, prefix `wr_`)

- `wr_folders`: `work_folder_id` (pk), `owner_id`, `enabled`, `turned_on_by/at`, `turned_off_by/at`.
- `wr_scopes`: `work_folder_id`, `cost_item_id`, `sub_item_id` (text, the BOQ's ids), `label` (a
  copy, for history and "no longer in the BOQ"), `state` (`not_started` | `started`), `changed_by/at`.
  Unique per (`work_folder_id`, `sub_item_id`).
- `wr_scope_events`: append-only switch history.
- `wr_assignments`: `work_folder_id`, `sub_item_id`, and either `team_id` or `position`.
- `wr_contract_scopes`: `labor_contract_id`, the contract's work (its name or index), `sub_item_id`.
- `wr_line_scopes`: `line_id` (pk), `sub_item_id` (null = needs a scope), `source` (`contract` | `team`
  | `position` | `picked` | `office`), `set_by/at`, plus an append-only change log.
- `wr_early_buys`: `purchase_id`, `purchase_line_id`, `request_line_id`, `sub_item_id`, `reason`
  (empty = Reason missing), `via` (`office` | `phone`), `recorded_by/at`. A reason added later is set once, by the
  buyer who recorded it or an owner account, with `reason_by/at`. It is never edited after that.
- `wr_seen` (Release 2): per office account, when the "started from a phone" group was last marked Seen.

**Server functions:**
- **Office:** the list, setup, switch, start-all, tag a line, Bought early, add a missing reason.
- **Release 2:** the leader's list and switch, the worker's line states.

Only `js/work-readiness*.js` (and the WorkMate app) calls `wr_*`. The early-buy check inside
`pur_record` and its family is the one place Purchasing touches this feature. The scope picker (Change) is a
function of `js/work-readiness.js`; the Queue, the Shopping list and Materials Quotation only open it.

## 8. Money model

**Work Readiness is outside the money model.** It decides what is *suggested* to buy now, never
what anything costs:
- nothing in `wr_*` or `js/work-readiness*.js` writes an expense, purchase, cover, payment, billing
  period or budget;
- nothing in it feeds `_projSpent` / `_projEarned` / `_projMargin` / `_recognisedProfit`;
- the BOQ is read, never written.

Add a `money-math.test.js` section that fails if a money function mentions a `wr_` symbol, and a
test that only `js/work-readiness*.js` calls `wr_*`.

## 9. Who sees what

- **Office** (owner and active staff with Requests): Scopes, Lines to tag, the Scope on every line. Bought early is
  owner accounts and Buyer staff only. No pesos are involved.
- **Turning it on** (Setup › Projects): owner accounts.
- **The Shopping list stays buyer-only** (`pur_buyer()`, as today). A non-buyer site supervisor sees what can be
  bought now on the Scopes screen and in Materials Quotation (link page §4).
- **Team leader** (Release 2): the scope names, states and counts of their teams' scopes, and their
  team's lines.
- **Worker** (Release 2): their own lines' scope and state.
- **BOQ amounts never leave the server through `wr_*`** (names, ids and % complete only).

## 10. Files the builder will touch (fan-out list)

- **Database:** the migration (tables, RLS, functions; the `pur_shopping_list` additions; the
  early-buy reason in `pur_record` and every path that newly covers a line) +
  `supabase/migrations/README.md`.
- **New office module:** `js/work-readiness.js` (Scopes screen, setup, the scope picker, Bought early).
- **Changed office screens:**
  - `js/requests-admin-detail.js` (Scope per line, Change) and `js/requests-admin-queue.js` (the count);
  - `js/requests-admin-setup.js` (the Work readiness switch in a project's pop-up);
  - `js/purchasing-admin-list.js` (Can buy now · On hold · All, the chip, the Scope section);
  - `js/purchasing-admin-record.js` and `js/purchasing-admin-purchases.js` (the reason row);
  - if Materials Quotation is built already: `mq_list` (replaced in this migration to call `wr_line_state`) and
    `js/materials-quotation*.js` (the switch, the scope on each card, the buy list's on-hold part). Link page §7.
- **Navigation:** `js/admin.js` (PRIMARY_NAV module and its count, `_FOCUS_SUBVIEWS`, `_visibleNav`) and
  `admin.html` (`REQ_VIEWS`, markup, script tags, the view title).
- **Tests:** `tests/money-math.test.js` (new section), a new `tests/work-readiness.test.js`, a SQL
  test for the server rules.
- **Docs:** `docs/DATABASE_SCHEMA.md`, `docs/ARCHITECTURE.md` §4, and a money-model line in
  `CLAUDE.md`.
- **Release 2:** the WorkMate app (request form, request sheet, the Team scopes tile and screen, the buyer's
  Shopping list and Record purchase) and the office "started from a phone" group.

## 11. Left to the builder

- Exact names.
- How a contract's typed works are identified for linking (by name or position in the list).
- The setup pages' layout within the v5 pop-up.
- Whether "Start all" asks for a confirm.
- The reason length limit.
- How the Can buy now · On hold · All choice is remembered.
- How the JS files are split.

## 12. Done when (Release 1)

- **Turning it on:** an owner account turns it on for one project in Setup › Projects, and the preview's
  numbers match what is then on hold.
- **Automatic pick:** a request sent from **today's** WorkMate app gets its scope automatically
  (contract → team → position). Several → "Pick a scope"; none → "Needs a scope".
- **Switches:** the office starts a scope, and its items move to **Can buy now** on the Shopping
  list. "Start all" works per cost item. History shows who and when.
- **Buying early:**
  - Record purchase asks for the reason on the item's card; a purchase from today's phone app is **recorded
    anyway** and shows as Reason missing, and its reason can be added once;
  - the purchase's cost, covers and Reconciliation are **unchanged** from today;
  - Bought early lists it.
- **Materials Quotation agrees:** the same line is Can buy now (or On hold) on the Shopping list and in Materials
  Quotation, because both read `wr_line_state` (a test checks it).
- **The BOQ:** byte-for-byte unchanged before and after; a re-imported BOQ shows "Scope no longer in
  the BOQ" instead of losing lines.
- **No BOQ:** a project without one, or not turned on, behaves exactly as today.
- **Words:** no screen calls a BOQ sub-item a "work", and no on-hold line says "Waiting".
- **Tests:** `npm test` is green, including the new money fence. Project Control and Purchasing
  numbers are unchanged before and after.
