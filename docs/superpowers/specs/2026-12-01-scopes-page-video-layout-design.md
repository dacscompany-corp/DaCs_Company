# Scopes page in the video's layout — design

**Date:** 1 Dec 2026 · **Owner decision:** approach B ("copy the video's whole page"), 1 Dec 2026
**Replaces the look of:** Requests › Scopes (`js/work-readiness-screen.js`, Work Readiness Release 1, live)
**Look reference:** the office scenes of `Documents\work-readiness-video\out\work-readiness-prototype.mp4`
(frames ~780–1100 setup, ~1440–2010 the Works list, ~2150–2450 Shopping list and Record purchase,
~2750 Lines to tag). The React parts that drew them are in
`Documents\work-readiness-video\src\ui\office.tsx` and `src\scenes\Office.tsx`.
**Rules it must keep:** `docs/superpowers/specs/2026-11-27-boq-work-readiness-design.md` and the
"Work Readiness (0124)" bullet in `CLAUDE.md`.

## Why

The owner wants to **see every scope of a project at once** and **flip a scope's switch without
opening anything**. Today's Scopes tab shows each scope as a card. Starting one means pressing
Start it on the card or opening its pop-up. The video's page does both jobs on one screen: a
table row per scope, with its switch on the right. The owner chose to copy the video's **whole
page**, not just the list.

## What the page is

One page under **Requests › Scopes**, top to bottom:

```
SAMPLE RESIDENCE · MAIN CONTRACT                    [project picker when there are several]
Scopes                          ● Work readiness: On   [🔔 Recently started 1]   [⚙ Setup]
Which BOQ scopes have started. Only their materials can be bought now; the rest are on hold
until their scope starts.
┌ ✓ Can buy now ──────┐ ┌ ◷ On hold ──────────────┐ ┌ ⌂ Needs a scope ──────────────┐
│ 26                  │ │ 8                       │ │ 3                             │
│ items of started    │ │ can still be bought,    │ │ tag them once, then they      │
│ scopes, plus tools  │ │ with a reason           │ │ follow their scope            │
└─────────────────────┘ └─────────────────────────┘ └───────────────────────────────┘
 Scopes   Shopping list   Lines to tag 3   Bought early 1
```

### 1. Header

- **Kicker:** the project name and Main Contract / the Additional Works name.
- **Title:** Scopes. The subtitle is today's.
- **Project picker (owner decision, 1 Dec 2026): lists every open project**, not only the ones
  that are on. That means each open project's Main Contract and each Additional Works folder, as
  `wr_office_folders` returns them.
  - It is a segment for ≤ 5 entries and a dropdown above that, as today.
  - It opens on the last one chosen this session, else the first one that is on, else the first.
- **Work readiness: On / Off** chip for the project on screen.
- **A project that is off** shows the header, then one card in place of the tiles and tabs: "Work
  readiness is off for this project."
  - **Owner accounts** also see the **Setup** button there ("Turn it on"). It opens the same setup
    steps that Setup › Projects uses, and the page reloads when they finish.
  - Other accounts see "An owner can turn it on in Setup › Projects."
  - A project with no BOQ says "This project has no BOQ yet, so Work readiness can't be set up."
    It shows no Setup button.
- With no open projects at all: "No open projects."
- **Recently started (n):** replaces today's "Started from a phone (n)" group.
  - The count is today's unseen phone starts (`WR.navCount` source, `phone_unseen`).
  - Pressing it opens a pop-up listing the phone starts: who, which scope, when and the note, newest
    first, newest 100, with "Newest 100 shown" when capped.
  - The pop-up has the **Seen** button with today's behaviour (marks up to the newest start shown).
  - The button is hidden when the server has no `wr_phone_starts`, as the group is today.
- **Setup:** **owner accounts only**, with the same rule as Setup › Projects.
  - It opens the same setup steps as **Setup › Projects** for the project on screen: Scopes from
    the BOQ · Who does each scope · Already started · Preview.
  - On a project that is on, it edits the setup.
  - On a project that is off, it turns Work Readiness on through the same steps.
  - Turning a project off stays in Setup › Projects.
  - **Setup › Projects keeps its switch and setup too**; this is a second door to the same steps.

### 2. Tiles

Three tiles: **Can buy now · On hold · Needs a scope**, with today's numbers (`wr_scopes_view`
tiles). Each tile gets the video's short line under its number:

| Tile | Line under the number |
|---|---|
| Can buy now | "items of started scopes, plus tools" |
| On hold | "can still be bought, with a reason" |
| Needs a scope | "tag them once, then they follow their scope" |

Needs a scope opens the Lines to tag tab, as today.

### 3. Tabs

**Scopes · Shopping list · Lines to tag (n) · Bought early (n)**

- **Shopping list** shows only to accounts that may buy (`pur_buyer()` — `pur_shopping_list` refuses
  others with `BUYER_REQUIRED`).
- **Bought early** keeps today's rule (owner accounts and buyers).

### 4. Scopes tab: one table per cost item (the main change)

Each cost item is a section, in BOQ order.

**Section header:** "II · ARCHITECTURAL / INTERIOR FINISHING WORKS", then on the right
"1 of 4 started" or "All started", and **Start all** while any scope is not started. A cost item
with no scopes shows the line "Nothing to buy. This cost item has no materials."

**One row per scope**, five columns:

```
Ceiling Works              BOQ 35% done        8 can buy now       ✓ Started                  [●━ Can start now]
Team Mario · Carpenter     ▓▓▓▓░░░░░░░                             by Mario Santos (team leader) · phone
Floor Works                BOQ 0% done         3 on hold           ◷ Not started              [━○ Can start now]
Team Ben · Tile setter  History (2)  ░░░░  1 item bought early     not started yet
```

1. **Name.** The team and position under it, or "No team or position yet". A **History (n)** link
   shows when the scope has switch history.
2. **BOQ % bar.** "BOQ n% done" and a thin bar. With no BOQ %, it shows nothing (never "BOQ"
   alone).
3. **Count.**
   - Started: "n can buy now".
   - Not started: "n on hold".
   - No items: "Nothing requested yet".
   - A second small line, "n item(s) bought early", when that scope has early buys and the account
     may see Bought early.
4. **State.**
   - "✓ Started" (green), with "by NAME · phone" or "by NAME, d MMM" under it.
   - "◷ Not started" (gold), with "not started yet" under it.
5. **The switch, labelled "Can start now"** (`WR.WORDS.canStart`): on = Started, off = Not started.

**What clicking does:**

- **Switch on:** starts the scope at once (`wr_set_scope`, `p_started: true`, a fresh op id). The
  toast is today's: "X started · n items can be bought now". The row and the tiles update.
- **Switch off:** asks first, with today's text: "Switch X back to Not started? n unbought items go
  on hold again. Bought items stay bought." There is an optional note (≤ 300). Cancel leaves the
  switch on.
- **While a switch call is running:** the switch is disabled. A failure shows today's error message
  and puts the switch back.
- **Start all:** today's confirm and `wr_start_all`.
- **The scope name, or History (n):** opens today's scope pop-up (Facts, Items, History, "Not
  started yet…"). History (n) lands on the history part.
- **Search scopes…** stays and filters rows by name.

Who may switch: every office account that sees Scopes today (the office switches any scope). The
server's rules are unchanged.

### 5. Shopping list tab (buyers only)

The video's simple list. **Purchasing › Shopping list stays exactly as it is.** Buyers still tick
several items onto one receipt there.

- **Segment:** "Can buy now (n) · On hold (n) · All, one list (n)". It opens on Can buy now every
  time. Beside it: "Items of started scopes, plus tools. Tools never wait."
- **Lines:** the open request lines of this project from `pur_shopping_list` (this folder), sorted
  like Purchasing's list. On hold follows `WR`'s rule: state `hold`, any why.
- **One row per line:**
  - the item, with "qty unit · REQ-xxxx · requester" under it;
  - the scope name, or "Tool", with "Change" beside a scope;
  - the chip: "Can buy now" / "On hold · X" / "Needs a scope" (Release 1's chips);
  - a **Record purchase** button.
- **Change:** opens today's "Pick a scope" choice (`WR` tag flow).
- **Record purchase:** opens **today's Record purchase form** (`PurchasingAdmin.openRecord`) with
  that one line picked, **over the Scopes page**. The office stays on Scopes afterwards.
  - For an on-hold line, the form shows the warning "X hasn't started yet — You can still buy it.
    The owner will see who bought early and why." It also shows Release 1's required reason box.
  - Saving follows Release 1's rule: `wr_pur_record` only when a reason is typed.
  - The form's own permission and price rules apply unchanged.
- The video shows "Auto · Mario Santos's contract" under the scope. That needs a field no reader
  gives today, so it is **left out**. Nothing in this release adds a migration.

### 6. Lines to tag tab

**One card per line:**

- the item, with a chip: "Needs a scope" / "Pick a scope" / "Scope no longer in the BOQ";
- "qty unit · requester" under it, plus the request number if the reader has it;
- one plain line saying why, for example "Two scopes fit Team Mario. Pick the one this is for.";
- buttons on the right:
  - When the line has candidates (`pick_from`): **one button per candidate scope**. One click tags
    the line (`wr_tag_line`, fresh op id), with toast "Scope saved". After them comes an
    "Other scope…" button that opens today's full picker.
  - With no candidates: **Choose a scope**, which opens today's picker.
- "Every open item has a scope." when empty.

### 7. Bought early tab

Today's list and pop-up, restyled to sit on the same page. No behaviour change.

## Words and look

- **Words:** today's, not the video's.

  | The video says | The page says |
  |---|---|
  | Works | **Scopes** |
  | Waiting / Waiting for its work | **On hold** / **Not started** |
  | Needs a work | **Needs a scope** |
  | Choose a work | **Choose a scope** |

  The switch label "Can start now" is kept: it is already `WR.WORDS.canStart`. The office and the
  WorkMate phone app (Release 2, built on these words) stay in step.
- **Look:** the video's layout in the office's own **green v5** colours, fonts and controls. There is
  **no blue**.
  - The switch is the office's existing switch style (the one Setup › Projects uses), if there is
    one.
  - Started = green, Not started / On hold = gold, Needs a scope = red, as the tiles use today.
- The video's step bar (Set up · Switch on · Buy · Check), its browser frame and its captions belong
  to the video only. They are **not** part of the page.

## Goals

- Every scope of the project visible in one scroll, with its state, count and BOQ %.
- One click to start a scope; switching back asks first.
- The office can buy from this page (buyers) and tag lines in one click.
- Nothing about money, the server or the phone changes.

## Non-goals

- No server or migration change (0124–0126 stay as they are).
- No change to the WorkMate phone app.
- No change to Purchasing's Shopping list, Record purchase rules or permissions.
- No new words; no blue theme.
- No "Auto · contract" source line (needs new data).

## Anti-goals (failure even if it works)

- Any peso amount on this page. Staff and every other account must see names, counts and BOQ %
  only, as today. The Record purchase form keeps its own rules.
- A switch that changes a scope without a clear result: no toast, or the row not updating.
- Switching back without the confirm.
- Breaking `wr_*` call rules: only `js/work-readiness*.js` call `wr_*` (CLAUDE.md).
- Losing anything today's screen does: the pop-up, the history, the phone starts and Seen, Start
  all, Lines to tag, Bought early, and a clear message for a project that is off.

## Constraints

- Plain HTML + vanilla JS, no build step. Bump the `?v=` cache-busters for every changed JS and CSS
  file in `admin.html`.
- `npm test` must stay green. Today's Scopes tests (`tests/work-readiness.test.js`, for example X4
  and WR-P2/P3/P4) change with the page. Keep what they protect:
  - no "BOQ" without a %;
  - "Start 1 scope" for one;
  - the group/button hidden when the server lacks `wr_phone_starts`;
  - Seen sends one op and the newest shown `created_at`;
  - the newest-100 note.
- Narrow screens (a laptop at 1280 px) must still work. Rows may wrap their second lines, but the
  switch stays reachable.
- Staff see the page without pesos, as today. The Shopping list tab shows only for buyers.

## Approaches considered

| | Approach | Trade-off | Outcome |
|---|---|---|---|
| A | Swap only today's card grid for table rows; keep the shared frame's header, tiles, tabs, search and pop-up | Least work and risk; the page stays mostly like the other office screens | Not picked |
| B | Copy the video's whole page: own header with Recently started and Setup buttons, Shopping list tab, Lines-to-tag cards with one-click picks | More work; Scopes looks different from the other office screens; Shopping list in two places | **Picked by the owner, 1 Dec 2026** |
| C | Keep cards and add a Cards / Table switch | Two layouts to keep working, no clear gain | Not picked |

Under B, the Shopping list sits in **both** Scopes (the simple list) and Purchasing (the full list
for grouped buying). Recommended and accepted, 1 Dec 2026.

## Calls made after the builder check (1 Dec 2026)

These are the controller's calls; the owner can overrule any of them.

1. **No new data, so a few of the video's labels change.**
   - **History link:** shown as "History" with **no count**, and only on scopes that have been
     switched (`changed_at` set). A count would need one read per scope.
   - **"n item(s) bought early"** under a scope's count: kept, for owner accounts and buyers only.
     It is worked out from **one** `WR.boughtEarly({ folder })` read, grouped by scope.
     `wr_bought_early` gives only the scope's **name** (`scope_label`), so the rows are matched by
     name. Two scopes with the same name share a count, and a renamed scope loses its old early
     buys. Matching by id would need a server change.
   - **"by NAME · phone":** shown **without the role**. "(team leader)" isn't in the data, and a
     phone start is always a team leader's.
   - **"REQ-xxxx":** **dropped**. The office shows no request number anywhere today.
2. **Several teams or positions:** they are joined as today's card does: teams, then positions,
   with " · " between them. They can't be paired.
3. **Shopping list counts:** worked out from the list itself, as the video does.
   - Its "On hold (n)" counts every line that can't be bought yet: Not started **and** Needs a
     scope. So it equals the On hold tile plus the Needs a scope tile (the video's 8 + 3 = 11).
   - Tools always count in Can buy now.

## Left to the builder

- Whether the page still uses `js/split-view.js` for its pop-up, toasts and tabs, or draws its own
  header and tabs. The pop-up, forms and toasts must look like the rest of the office.
- How Record purchase opens over Scopes (`PurchasingAdmin.openRecord` today expects the Purchasing
  frame).
- How the setup steps open from Scopes (`WR.buildSetup` today keeps `openSetup` inside Setup ›
  Projects).
- The CSS structure and class names, and how rows wrap on narrow screens.
- Test changes, keeping what today's tests protect.

## Addendum — the setup steps in the video's layout (owner, 1 Dec 2026)

The owner asked for the 4 setup steps to match the video's setup frames too (approved: "yes please"). The steps
open from Setup › Projects and from Scopes, so both change. **Look only: what the steps send (`wr_turn_on` with
`{ assign, contracts, started }`) and every rule they follow stay the same.**

- **Head:** the kicker "Setup · Owner accounts" over the project label ("Sample Residence · Main Contract").
- **Step bar:** numbered pills, with ✓ on finished steps and the current one highlighted in green.
- **Step titles:**
  1. "The scopes, from the BOQ" — "In BOQ order. Read only: nothing here changes the BOQ." (today's sentence; the project is already in the head)
  2. "Who does each scope" (today's text)
  3. "Which scopes already started?" (today's text)
  4. "Preview" (today's text)
- **Steps 1 and 3:** **one card per cost item, side by side**, with each scope's open items on the right. Step 3
  has a tick box per scope; a scope the server has as Started stays ticked and locked, as today.
- **Step 2:** one row per scope, with its team and position chips beside it. The linked contracts are listed
  under the rows, as today.
- **Step 4:** the preview's three numbers as tiles: can be bought now · will be on hold · need a scope.
- **Footer:** Cancel on the left; Back and Next / Turn on (Save setup) on the right.
- **Colours:** office green, not the video's blue.
- **Left out:** the video's "BOQ saved 14 Nov 2026". `wr_setup` doesn't return the BOQ's date, and reading it
  would need a server change or a second guess at which BOQ document counts.
