# Work Readiness × Materials Quotation: how the two connect, and how they fit DAC's

**Status:** written 27 Nov 2026 at the owner's request: "make it match and connect the boq work readiness and
materials quotation" … "theres no conflict and match", then "now next is connect and match to the current system
Dacs" → "Fix the design first". **APPROVED by the owner, 27 Nov 2026** ("Approved"), together with the two specs.

**Updated 1 Dec 2026:** Work Readiness is built and live (0124–0126), so §7 now records that order. "Choose a scope"
became **Pick a scope** / **Change** (the words Work Readiness uses). Materials Quotation's own words are all in its
spec's §13. No rule changed.

Both specs point here:
- `2026-11-27-boq-work-readiness-design.md` (Work Readiness, "WR")
- `2026-11-26-materials-quotation-design.md` (Materials Quotation, "MQ")

This page holds the rules the two share and how they sit on the current DAC's screens. If a spec disagrees with
this page, this page wins until the spec is fixed.

**Prototype (both features together, sample data):** `tmp/work-readiness-quotation-prototype.html`. It loads the
office's **own** stylesheets and screen code (`css/*.css`, `js/split-view.js`), so its cards, pop-ups, tabs, tick bar
and module row are the real ones. Open it from the project folder (it reads `../css` and `../js`). Never commit it.
The earlier version is kept as `tmp/work-readiness-quotation-prototype-v1.html`; the first two prototypes stay as
they were (`tmp/materials-quotation-prototype.html`, the Work Readiness design canvas).

## 1. Where each one sits (owner's 9-step purchasing process)

```
1 Request          2 Can the scope start?    3 Where to buy it?          6–9 Order, pay, receive, record
WorkMate Requests  Requests › Scopes (WR)    Requests › Materials        Requests › Purchasing
                                             Quotation (MQ)              (Shopping list, Record purchase)
```

Work Readiness decides **what** may be bought now. Materials Quotation decides **where** to buy it. Neither one
buys anything; only a recorded purchase does.

## 2. One rule: "Can buy now"

Every request line that still has something to buy is in exactly one state:

| State | When |
|---|---|
| **Can buy now** | its work folder has Work Readiness **off** or **no BOQ**; or the line is a **tool**; or its scope is **Started** |
| **On hold** | its scope is **Not started** ("On hold · Wall Works"), or it has no scope yet: **Needs a scope** · **Pick a scope** · **Scope no longer in the BOQ** |

- **Computed in one place on the server.** One function (suggested name `wr_line_state(line_id)`, returning the
  state, the scope's id and name and the reason) is called by **both** `pur_shopping_list` and `mq_list`. Neither of
  them works the state out on its own, so the Shopping list and Materials Quotation can never disagree. A test fails if
  either list stops calling it, or if either computes it another way.
- **"Still to buy" is unchanged:** the same `pr_portion_bought` rule in both lists (purchases + stock + tools issued).
  A line drops off both lists when it reaches 0.

## 3. What each screen does with it

| Screen | What it shows |
|---|---|
| **Scopes** (WR) | each scope's count of items that can be bought now or are on hold; its pop-up has **Compare prices**, which opens Materials Quotation filtered to that scope |
| **Materials Quotation › Items** (MQ) | the same three-way switch as the Shopping list: **Can buy now** (opens first) · **On hold** · **All**. Every card names its scope and state. An on-hold item **still shows its prices and can be picked**, so the office can plan ahead. Its pop-up's Scope section offers **Pick a scope** (no scope yet) or **Change** |
| **Materials Quotation › Buy list** and its printout | **Can buy now lines only**. On-hold lines are listed underneath, under "On hold: not on this buy list", with their scope and any pick, and **no estimate total** |
| **Purchasing › Shopping list** (WR §6.4) | Can buy now · On hold · All in the toolbar, a scope chip on each card |
| **Record purchase** | asks for the early-buy reason on the item's card (§5). Materials Quotation never asks: **a pick is not a purchase** |

More rules:
- **A pick survives a switch.** When a scope goes back to Not started, its lines' picks stay. They leave the buy list
  and come back when the scope starts again.
- **"Pick a scope" / "Change"** opens Work Readiness's own picker (`WR.pickScope`), which lives in `js/work-readiness.js`.
  `js/materials-quotation*.js` never calls a `wr_*` function itself: it gets each line's state inside `mq_list`. This
  keeps both "only this file calls these functions" rules true.
- A project with Work Readiness off, or with no BOQ, shows no switch ("Work readiness is off for this project: one
  list, like today").

## 4. Who sees what (connecting them changes nothing)

| Who | Scopes | Materials Quotation | Shopping list / Record purchase | Bought early | Turn it on |
|---|---|---|---|---|---|
| Owner accounts | ✓ | ✓ | ✓ | ✓ | ✓ (Setup › Projects) |
| Office staff with the **Buyer** switch | ✓ | ✓ | ✓ | ✓ | ✗ |
| Other office staff (e.g. the site supervisor) | ✓ | ✓ | ✗ (buyer-only today, `pur_buyer()`) | ✗ | ✗ |
| Team leader (phone, WR Release 2) | own teams' scopes | ✗ | ✗ | ✗ | ✗ |
| Worker (phone, WR Release 2) | own lines' state | ✗ | ✗ | ✗ | ✗ |

- A non-buyer site supervisor sees what can be bought now through **Scopes** and **Materials Quotation**, never through
  Purchasing.
- Work Readiness adds **no pesos** anywhere. Materials Quotation's prices stay inside Materials Quotation (MQ D2).

## 5. Clash fixed: the WorkMate buyer app (found 27 Nov 2026)

WorkMate's buyer screens read `pur_shopping_list` and record with `pur_record`, **queued on the phone when it is
offline** (`Dacs WorkMate/lib/purchasing/`). WR §6.4 said the server **refuses** a purchase of an on-hold line without
a reason (`WORK_NOT_STARTED_REASON`). With that rule, a purchase the buyer has **already paid for at the store** would
fail to send from today's app. That breaks "Release 1 works with today's app" and W5 ("soft, never a block").

**Fixed rule:**
- The **server never refuses** a purchase because of Work Readiness.
- The **office screens** require the reason before they send (a row on the item's card in Record purchase).
- A purchase that arrives **without** a reason (today's phone app, or one queued offline before the scope changed) is
  recorded and shows on **Bought early** as **"Reason missing"**. The buyer who recorded it, or an owner account, adds
  the reason once. That step is logged.
- **WR Release 2** adds the same switch and the reason box to the phone's Shopping list and Record purchase.

## 6. Shared words (exact copy, both features)

Two words already mean something in DAC's, so the new features must not reuse them:
- **"Work"** = Main Contract / Additional Works (`work_name` on every request card and pop-up; "PROJECT AND WORK" and
  "Choose the project and the work." on the WorkMate form).
- **"Waiting"** = WorkMate's "Waiting for the office" (a line the office hasn't arranged), and the Queue's "Waiting on
  the office" group.

| Word | Means |
|---|---|
| **Scope** · **Scopes** | a BOQ sub-item (*Ceiling Works*) · the new Requests module |
| **Can start now** | the switch on a scope |
| **Started** / **Not started** | a scope's state |
| **Start it** · **Start all** | the office buttons (a card, a cost item) |
| **Can buy now** | a line whose scope started (or a tool, or Work Readiness off) |
| **On hold** · "On hold · Wall Works" | a line whose scope hasn't started |
| **Needs a scope** · **Pick a scope** · **Scope no longer in the BOQ** | a line with no scope yet (counts as on hold) |
| **Bought early** · **Reason missing** | purchases of on-hold lines |
| **Still to buy** | quantity left, same rule everywhere |
| **Estimate — not a purchase** | the buy list and its printout |
| Phone (English, WorkMate's rule): **Scope: Ceiling Works** · **On hold until Wall Works starts** · **Team scopes** · **Start this scope** · **Not started yet** | WR Release 2 |

Materials Quotation's own words (its tabs, cards, pop-ups, buy list, printout and error messages) are in its spec's
**§13**. The shared words above reach its screen through `WR.WORDS` and `WR.chip`, never retyped.

## 7. Build order and migration numbers

- **What happened (1 Dec 2026): Work Readiness was built first.** 0124, 0125 and 0126 are its migrations, all live.
  `wr_line_state` exists, and `pur_shopping_list` returns it as each line's `scope`.
- **So Materials Quotation is built with the rule from day one,** as migration **0127** (the next free number;
  **never reuse a number**). `mq_list` returns `scope` from `wr_line_state`, exactly as `pur_shopping_list` does,
  and the screen uses the Shopping list's own helpers (`WR.shopSwitch`, `WR.filterLines`, `WR.chip`, `WR.pickScope`).
- **Either way**, both features keep their own fences: §R / §Y / §Z-style money sections in `money-math.test.js`,
  where no money function may mention `mq_` or `wr_`, and the "only this file calls these functions" tests.

## 8. How it fits the current DAC's screens (27 Nov 2026)

Checked against the code on 27 Nov: `js/admin.js` (PRIMARY_NAV, `_visibleNav`), `js/split-view.js`, Requests
(`js/requests-admin-*.js`), Purchasing (`js/purchasing-admin-*.js`), Setup › Projects, and the WorkMate app
(`home_shell.dart`, `requests_screen.dart`, `request_sheet.dart`, `requests_copy.dart`).

| Piece | Where it goes in today's system | Built with |
|---|---|---|
| The two new modules | Requests: Queue · **Scopes** · **Materials Quotation** · Purchasing · Stock · Tools · Setup ▾ (the order the work flows; Purchasing stays buyer-only) | PRIMARY_NAV module entries, `_FOCUS_SUBVIEWS`, `REQ_VIEWS` |
| "Needs you" counts | the red count on Scopes = lines that need a scope (+ unseen phone starts in WR Release 2). No new bell | `NavCounts` |
| Every list | v5 cards under group titles, one pop-up per item with "What to do now", Facts, item lines, History, Next | `SplitView.render`, `panelHtml`, `facts`, `lines`, `history`, `nextStep` |
| Turning WR on | Setup › Projects → a project's pop-up: a third switch **Work readiness** beside *Allow requests* and *Item history*; the 4-step setup opens in the same pop-up | `att-switch`, `SplitView.page` (kept) |
| Who does each scope | the teams of **Setup › Teams**, positions, linked labor contracts | existing `pr_teams`, `labor_contracts` |
| A line's scope | the request's pop-up (Queue) → **Items (n)**: "Scope: Ceiling Works · Change"; the **Work** fact stays Main Contract / Additional Works | `requests-admin-detail.js` |
| Shopping list | unchanged layout (weekly cutoff groups, tick + **Record purchase (N)**, buyer per weekly portion, Mark arranged); adds the switch, a scope chip, and a Scope section in the pop-up | `purchasing-admin-list.js` |
| Early-buy reason | Record purchase → **What was bought** → the item's card: "Why buy it before Wall Works starts?", beside "Why more than needed?" | `purchasing-admin-record.js` |
| MQ Items | v5 cards: pill Picked / Cheapest, the price per unit on the right, the scope chip, "In warehouse", "Old price"; the pop-up lists every supplier with **Pick** | `SplitView` lines + `lbtn` |
| MQ Buy list / print | per supplier tables; then "On hold: not on this buy list" | `SplitView.table`, `print-utils.js` look |
| Warehouse | MQ shows the Shopping list's own **In warehouse** chip and "In warehouse: 12 bag — check before buying", so nobody prices what is already in stock | `in_warehouse` (0104) |
| Weekly batches | the real labels: "Cutoff Fri 28 Nov · Buy Sat 29 Nov" | `pr_office_batches`, `RA.cutoffLabel` |
| Phone (WR R2) | WorkMate's real screens stay as they are (Home = the attendance screen with NEEDS YOU and the shortcut row; tabs Home · My Work · Requests · History · Profile). Team leader: one more Home **shortcut**, **Team scopes**, after My proposals, opening a tall sheet. Worker: the scope line under each item in a request's sheet, and a scope choice per item in New request. Buyer: the switch in the phone Shopping list | `home_shell.dart` `_shortcuts()`, `wm_sheet.dart`, `request_sheet.dart`, `compose_screen.dart` |

## 9. What changed (27 Nov 2026)

- **First pass (connect the two):** one rule; the WorkMate clash (§5); MQ's buy list Can buy now only; the
  migration number "next free"; the MQ plan note.
- **Second pass (fit DAC's):**
  - words: **Scope / Scopes**, **Not started**, **On hold** (§6);
  - WR's screens now sit on the real ones (§8): the switch in Setup › Projects, the reason on Record purchase's item
    card, the Shopping list keeps its tick-and-record layout, red counts instead of a bell, English phone copy in
    WorkMate's real tabs;
  - MQ's Items become v5 cards with the suppliers in the pop-up, and show **In warehouse**.
