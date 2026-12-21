# Materials Quotation — supplier price suggestions for requested items

**Status:** design **APPROVED** by the user, 26 Nov 2026 · **Date:** 26 Nov 2026 · **Updated:** 1 Dec 2026 · **Release:** 1 of 2

**Updated 1 Dec 2026** (owner: "terms and workings also labels make it sure that user friendly and clear"), and
**APPROVED by the owner the same day** ("its okay to me"), including §13 and the four calls listed in §13's tables
(Pick a scope / Change; Compare prices opens on All; unpicked items go on the buy list at the cheapest; `csv` as a
source). No owner decision (D1–D11) changed. What changed:
- **Matched to the code as built.** Work Readiness is live (0124–0126), so this feature is built with the
  Can buy now rule from day one. Its migration is **0127**. Its money-test section is **AB** (AA is Work Readiness's).
  **Compare prices** on a scope's pop-up is now part of the build.
- **Plain words everywhere.** Every word on screen, every "what to do now" line and every error message is now in
  **§13**, in plain words, reusing words the office already sees: **Catalogue**, **Match**, **Void…**,
  **Still to buy**, **In warehouse**, and the Scopes words. Where an older section or a prototype words something
  differently, **§13 wins**.

**Prototype first (owner, 26 Nov 2026):** a clickable prototype with sample data is at
`tmp/materials-quotation-prototype.html` (not part of the site — never commit it). The build
(plan: `docs/superpowers/plans/2026-11-26-materials-quotation-release1.md`) waits until the
owner has reviewed the prototype and asks for it.

**Connected with BOQ Work Readiness (27 Nov 2026; the changes below were APPROVED by the owner on 27 Nov 2026):** the
rules both features share are in
`2026-11-27-work-readiness-materials-quotation-link.md`: one "Can buy now" rule, the same words, who sees what, the
build order. Where this spec and that page disagree, that page wins. The prototype of both together is
`tmp/work-readiness-quotation-prototype.html` (never commit it). The earlier one above is kept as it was.

## 1. Intent

Workers request materials from WorkMate. Today, deciding **where to buy** each item is
guesswork: nobody has the suppliers' prices side by side. This feature lets the office
**upload supplier price lists** and then shows, for every requested item still to buy, the
**3 cheapest suppliers with their price per unit**. Staff tick which supplier to buy each
item from, and print a **buy list grouped by supplier** to take when buying.

It is a **staff tool** (owner's words, 26 Nov 2026): "so that staff know where to buy".

## 2. Decisions the owner made (26 Nov 2026)

| # | Decision |
|---|---|
| D1 | It is for the office staff side. |
| D2 | **Staff may see supplier prices in this feature.** Not only Buyer staff: any active office staff. This is a new, narrow exception to "staff see no peso amounts" (see §9). |
| D3 | Prices come **only from uploaded supplier price lists**. Recorded purchases do **not** feed prices automatically. |
| D4 | Price lists arrive as **Excel/CSV, PDF, photo/screenshot, and handwritten/verbal**. All four must be supported (Excel + typing in Release 1; PDF + photo in Release 2). |
| D5 | A supplier's price line is **linked to an item in the company item list (Catalogue)**. No guessing by name when showing suggestions. |
| D6 | The 3 suggestions are ranked by **cheapest price per unit only**. No distance ranking. |
| D7 | After seeing the suggestions, staff build a **buy list per supplier** (printable). |
| D8 | A staff member's supplier pick is **saved** and visible to the other office staff. |
| D9 | Built in **two releases** (Way 1): Release 1 exact parts, Release 2 AI reading of PDF/photo. |
| D10 | Excel is read with **SheetJS, copied into the project** (current build from its own site, cdn.sheetjs.com — not the old npm 0.18.5). The download itself is asked for again at build time, with file name and size. |
| D11 | When one supplier lists **several prices for the same item** (e.g. two brands), that supplier counts **once, with its cheapest current price**; the top 3 are always 3 different suppliers. The other prices show under "+ more". |

**Calls made in writing this up (owner may overrule):**
- **Unit mismatch** — a request line whose unit differs from its matched catalogue item's
  unit (possible because `pr_office_match_item` keeps the worker's unit) shows the prices
  with a **"Units don't match"** warning and **no estimate**, and is left out of buy-list
  subtotals. Same rule as stock's `UNIT_MISMATCH` (0104).
- **Who may void** a price or price list: the person who added it, or the **main owner**
  (owner role, `owner_id` null, active — like `pm_set_sharing`; **not** `is_owner()`).
- Tools are included as well as materials (they're bought from the same suppliers).
- "Old price" after 60 days.
- Any office staff may add prices and add suppliers (add-only).

## 3. Goals, non-goals, anti-goals

**Goals (Release 1)**
- Office staff add supplier prices by **typing** or **uploading Excel/CSV**, check them in a
  table, and save.
- A **Materials Quotation** screen lists every open requested item with Still to buy > 0 and
  shows its **3 cheapest suppliers** (price per unit, price date, who added it).
- Staff **pick a supplier per requested line** (saved), and print a **buy list per supplier**
  with estimated amounts.

**Goals (Release 2)** — PDF and photo price lists read by AI into the same check table.

**Non-goals**
- Ranking by distance, delivery time, stock availability or supplier rating (D6).
- Learning prices from recorded purchases (D3).
- Pre-filling Record purchase with the picked supplier (offered, not chosen).
- Deciding whether a work can start, or asking for an early-buy reason: that is Work Readiness (link page). A pick
  is not a purchase.
- Suppliers sending prices themselves (no supplier logins).
- Anything on the WorkMate phone. Workers and team leaders never see this.

**Anti-goals — the feature fails if any of these happen, even if it "works"**
- A price, pick or buy-list estimate **feeds Spent, Earned, Profit, a budget, an expense, a
  purchase or a payment**. It is information only, like the client Quotations (0045).
- The system **shows a price for the wrong item** because it guessed a match by name (D5).
- **A misread price is saved without a person checking it** (AI or Excel column mix-up).
- Staff see **anything else** with pesos that they don't see today (profit, contract, project
  totals, Purchasing amounts for non-buyers).
- It gets mixed up with the client **Quotations** module (0045): different tables, different
  files, different name in code.

## 4. Constraints from the project (read CLAUDE.md first)

- Plain HTML + vanilla JS, no build step. Office v5 card + pop-up look (`PA.frame` / the
  Requests frame) like the other Requests screens.
- **Migration 0127.** It is the next free number on 1 Dec 2026: 0124–0126 are Work Readiness, all live. Never reuse
  a number. If another migration lands first, take the next free one.
- New tables need RLS in the same migration; writes go through `security definer`
  functions, like `pur_*` / `stk_*`.
- New nav module: follow "Adding a nav section / module" in CLAUDE.md (PRIMARY_NAV module
  entry, `_FOCUS_SUBVIEWS`, `REQ_VIEWS` in `admin.html`, `_visibleNav()`, markup + script tag,
  ARCHITECTURE.md §4).
- Uploaded price-list files go in a new Storage top folder, `supplierPrices/`. **No storage migration is needed.**
  The general office rule in `uploads_can_read` / `uploads_can_write` already lets owner and staff accounts in and
  keeps workers and clients out, as it does for `tools/` and `paymentReceipts/`. The folder still needs a `FOLDERS`
  entry (`'admin'`) in `tests/storage-access.test.js`.
- Dates are Manila local dates (never `toISOString().slice(0,10)`).
- Request-side rules stay untouched: the catalogue's kind/unit lock (0092), item history
  (0090), Still to buy never negative (0097/0104/0107).
- The existing `suppliers` table (0097) is reused — one supplier list for Purchasing and
  Materials Quotation. Today its readers/writers (`pur_suppliers`, `pur_save_supplier`) are
  **buyer-only**.
- Live data, checked 1 Dec 2026 (the same as on 26 Nov):
  - 1 supplier, 3 catalogue materials, 0 catalogue tools;
  - 2 open request lines, **neither matched to the catalogue**;
  - Work Readiness switched on for 0 projects.

  The feature starts empty, and that's expected. The first jobs after going live are to **Match** those two lines
  and add one supplier price list.

## 5. Approaches considered

| Way | What | Trade-off | Picked? |
|---|---|---|---|
| **1. Two releases** | R1: screen, top 3, picks, buy list, typed + Excel prices. R2: AI reading of PDF/photo into the same check table. | Lower risk; staff start using it sooner; AI part can't hold up the rest. | **Yes (D9)** |
| 2. All at once | Same pieces in one release. | Full feature sooner, bigger test, the whole release waits if AI reading needs work. | No |
| 3. AI for everything | Excel and typed prices also go through AI. | One path, but Excel loses its exactness and every upload depends on AI. | Dropped |

## 6. How it works (Release 1)

### 6.1 Where it lives and who can use it

- New module **Materials Quotation** in the **Requests** section (beside Queue, Purchasing,
  Stock, Tools). View ids e.g. `reqQuotation` (screen) — name it so it can never be confused
  with the client `quotations` views.
- **Who:** the owner and **active office staff** (`pr_is_office()`: owner or staff, active).
  Workers and team leaders: never (no nav, server refuses).
- `allowed_modules` accounts: visible when their focus includes `requests`.

### 6.2 Data (migration 0127) — names are a suggestion, prefix `mq_`

- **`mq_price_lists`** — one row per upload/typed batch: `owner_id`, `supplier_id`
  (→ `suppliers`), `price_date` (date, Manila), `source` (`typed` | `excel` | `csv` | later `pdf` |
  `photo`; `csv` added 1 Dec 2026 so the Price lists card can say which kind of file it was), `file_path` (nullable, Storage), `note`, `created_by`, `created_at`, `status`
  (`active` | `void`), `void_reason`, `voided_by`, `voided_at`.
- **`mq_prices`** — one row per saved price line: `owner_id`, `price_list_id`,
  `catalog_item_id` (→ `pr_catalog_items`, **required**), `unit_price` numeric(14,2) > 0
  (**per the catalogue item's own unit**), `supplier_text` (the line exactly as the supplier
  wrote it, for checking later), `brand` (text, optional), `note` (optional), `status`
  (`active` | `void`) + void fields.
- **`mq_picks`** — the saved supplier pick per request line: `owner_id`, `line_id`
  (→ `pr_lines`, unique while current), `supplier_id`, `picked_by`, `picked_at`. Changing a
  pick replaces the current one; an append-only `mq_pick_events` (or history column) keeps
  who changed it.
- **Never edited in place.** A wrong price line or a whole wrong list is **voided with a
  reason** (by the person who added it, or the **main owner** — owner role, `owner_id` null,
  active; not `is_owner()`), never deleted — the repo's usual rule.

### 6.3 Which price counts

- A supplier's **current prices** for an item are the non-voided price lines from that
  supplier's **newest price list that has the item** (by `price_date`, tie → newest
  `created_at`). Older lists stay as history.
- One list may hold **several lines for the same item** (brands, D11). The supplier's
  **current price** for the item is the **cheapest** of those current lines; the rest show
  under "+ more" with their brand.
- The 3 suggestions = the **3 different suppliers** with the lowest current price per unit
  for that item. Ties: older `price_date` loses to newer, then supplier name.
- The pick, the buy list and its estimate always use the supplier's current (cheapest) price.
- **"Old price" label** on a price whose `price_date` is more than **60 days** before today
  (Manila). It still counts and still ranks — the label only warns. *(Builder's call: keep
  the 60 as one constant; owner can change it later.)*
- Inactive suppliers (`suppliers.active = false`) are left out of suggestions.
- "+ N more suppliers" opens the full price list for that item.

### 6.4 Adding prices (typing and Excel/CSV)

One pop-up, **Add supplier prices**:

```
Add supplier prices
Supplier [ Wilcon – Malolos ▾ ] [ + New supplier ]     Price date [ 26 Nov 2026 ]
                                                       The date on the supplier's quote.
[ Upload Excel / CSV ]   [ Type it in ]

  As the supplier wrote it         Unit   Price      Catalogue item
  PVC pipe 1/2" x 3m (Neltex)      piece  ₱145.00    PVC pipe · 1/2 in, 3 m (piece) ✓
  Cement Portland 40kg             bag    ₱265.00    Cement · Portland, 40 kg (bag) ✓
  Deform bar 10mm                  pc     ₱185.00    [ Pick a catalogue item ▾ ]   ← Add new catalogue item… · Skip this line
                                                     [ Save 2 prices ]
```

*(Words changed 1 Dec 2026: "Supplier's line" → **As the supplier wrote it**, "Matches item" → **Catalogue item**, the
office's own word. All the pop-up's words are in §13.3.)*

- **Excel/CSV:** the browser reads the file. On the first upload the staff member tells it
  **which column is the item, the unit and the price** (and which row the data starts);
  the choice is remembered per supplier *(builder's call where: e.g. a jsonb on the
  supplier or in `localStorage`)*. Only the first sheet unless the user picks another.
  *(Built 1 Dec 2026, after the SheetJS yes: the workbook's sheets with something in them are listed, and the
  pop-up starts on the first one with an item and a price heading, so a terms sheet in front doesn't get in the
  way. Rows and columns are read from A1, so "row 8" and "Column C" are what Excel shows. A row with no price at
  all is a heading or a note and is left out; a price that is there but can't be read stays, flagged. Remembered
  columns can be chosen again with **Change columns**. The pop-up holds at most 500 prices, as the server does.)*
- **Type it in:** the same table, starting empty — for handwritten and phone quotes.
- **Catalogue item:** the browser suggests the closest catalogue item by name (simple text
  similarity); staff **confirm**, **pick another**, **add a new catalogue item** (through the
  existing catalogue save, so the 0092 identity/kind/unit rules hold), or **skip**. Only
  confirmed lines are saved; skipped lines are not stored.
- **Units:** a price is always **per the catalogue item's unit**. If the supplier's unit
  differs (box vs piece), the line shows a warning and staff either type the price per the
  item's unit or link it to a different item that has that unit. No automatic conversion.
- **Nothing saves until Save is pressed.** Prices that look wrong are flagged before saving:
  zero, blank, not a number, or more than 3× / less than ⅓ of that item's current cheapest
  price *(builder's call on exact thresholds; it is a warning, not a block)*.
- The uploaded file is kept for reference in a new Storage folder **`supplierPrices/`**
  (office read/write; workers none). Typed lists have no file.
- **New supplier:** office staff may **add** a supplier (name, branch, contact) from this
  pop-up. Editing or deactivating suppliers stays where it is today (buyer-only
  `pur_save_supplier`) — Materials Quotation gets its own add-only function, so Purchasing's
  rules don't change.

### 6.5 The Materials Quotation screen

```
Requests › Materials Quotation                                  [ + Add supplier prices ]
Compare supplier prices for requested materials and tools. See the 3 cheapest for each item,
pick where to buy, and print a buy list for each supplier.
Items 19 · Buy list 6 · Price lists 7
[ Can buy now · 19 | On hold · 8 | All · 27 ]   Item, scope, project or supplier…  [All weekly batches ▾] [All projects ▾]
Pick a supplier · 15        Cheapest first. If nobody picks, the cheapest goes on the buy list.
  ┌ Picked   Ceiling Works        ₱435.00 / sheet ┐  ┌ No pick yet   In warehouse   ₱92.00 / length ┐
  │ Gypsum board · 1/2 in, 4 x 8 ft (sheet)       │  │ Metal furring · 12 ft (length)              │
  │ Sample Residence · Main Contract ·            │  │ Sample Residence · Main Contract ·          │
  │ 24 sheet still to buy · requested by M. Santos│  │ 40 length still to buy · requested by B. Cruz│
  │ Buy from Bayanihan Hardware · picked by Ana   │  │ Cheapest: Golden Rod · 3 suppliers have a price│
  │ [ Pick supplier… ]                            │  │ [ Pick supplier… ]                          │
Match to the catalogue first · 1      No supplier prices yet · 2
```

*(Changed 27 Nov 2026, to fit the current office: the items are v5 cards like the Shopping list's, and the 3
cheapest suppliers with their **Pick** buttons sit in the item's pop-up, drawn by `SplitView` like every other
Requests screen. Link page §8.)*

The item's pop-up:

```
Requested item                                          Picked · Ceiling Works
Gypsum board · 1/2 in, 4 x 8 ft (sheet)
Sample Residence · Main Contract · requested by Mario Santos · 24 sheet still to buy
What to do now: Bayanihan Hardware is picked. Pick another below if it's better.
Scope      Ceiling Works  [Started]                                   Change
Suppliers (3 cheapest)
  1 San Isidro Builders Depot  ₱410.00 / sheet · est. ₱9,840.00  3 Sep 2026 · Old price   [ Pick ]
  2 Bayanihan Hardware         ₱435.00 / sheet · est. ₱10,440.00 24 Nov 2026 · Picked
  3 Golden Rod Construction    ₱448.00 / sheet · est. ₱10,752.00 21 Nov 2026              [ Pick ]
  + 1 more supplier
Older prices (kept, not counted) · Pick history         [ + Add prices for this item ] [ Clear pick ]  Next item ›
```

*(No request number in the kicker: the office shows none anywhere today. All the screen's words are in §13.2.)*

- **Which items:** the same lines as the Purchasing Shopping list's "open" scope — open
  request lines (materials and tools — *my call: tools are bought from the same suppliers*)
  with **Still to buy > 0**,
  using the **same Still to buy rule** the Shopping list uses. Filters: weekly batch and
  project, like the Shopping list.
- One card per **request line** (two projects needing cement = two cards; the buy list adds
  them up per supplier).
- **Line typed by a worker (no catalogue item):** it sits under **Match to the catalogue first**, with the pill
  **Not matched** and the button **Match…**. Match opens the request in the Queue, where the office already matches
  lines to the catalogue (`pr_office_match_item`). Never a guess.
- **Units don't match:** a matched line whose unit is not its catalogue item's unit shows the
  prices with the warning **Units don't match** ("Requested in pcs, but prices are per bag…", §13.2). It gets **no
  estimate**, and is left out of buy-list subtotals (listed under the supplier as **no estimate**).
- **Pick:** until someone picks, the card says **No pick yet** and the cheapest is used. When staff press **Pick** on
  a supplier in the item's pop-up (the card's **Pick supplier…** opens it), the pick is **saved** (D8) and the card
  says **Picked**. Other staff see "Buy from Wilcon · picked by Ana Reyes". Anyone in the office can change or
  **Clear pick**. A pick never assigns a buyer, never marks anything arranged, and never touches the request line.
- A line drops off the screen when its Still to buy reaches 0; its pick is kept as history.
  If the line reopens (a purchase is voided), the pick shows again.
- **Can buy now · On hold · All** (Work Readiness, link page §2–§3). The Items tab opens on **Can buy now**, with
  the same switch, words and rules as the Purchasing Shopping list (it reuses the Shopping list's own helpers,
  `WR.shopSwitch` / `WR.filterLines` / `WR.chip`, so the two can never word or count it differently):
  - every card carries its scope chip, as the Shopping list's does: "Ceiling Works" (started),
    **"On hold · Wall Works"**, **"Needs a scope"**, **"Pick a scope"**, **"Scope no longer in the BOQ"**, or nothing
    for a tool or a project without Work Readiness. ("Scope", not "work": in DAC's, "work" is Main Contract /
    Additional Works, which the card's sub-line keeps showing. Link page §6.)
  - an **on-hold** item still shows its 3 cheapest and **can be picked**. Its pop-up says "On hold · Wall Works
    hasn't started — Not on the buy list until it starts. You can still pick a supplier now." Picking never asks for
    a reason;
  - the pop-up has a **Scope** section, as the Shopping list's has. Its button reads **Pick a scope** when the line
    has no scope yet, and **Change** when it has one. Both open Work Readiness's own picker (`WR.pickScope`), then
    the list reloads. *(Call made 1 Dec 2026: the Shopping list says "Change" in both cases; "Pick a scope" is
    clearer when there is nothing to change. The Shopping list is not changed by this feature.)*
  - the switch shows only when some line is held or released by a real scope (the Shopping list's own rule). A
    project with Work Readiness off, or with no BOQ, shows one list, like today.
- **Compare prices** (link page §3). A scope's pop-up in **Scopes** gets a **Compare prices** button when the scope
  has items. It opens Materials Quotation › Items showing only that scope's items, on **All** (so on-hold items show
  too), with the filter chip **Scope: Ceiling Works ✕**. Pressing ✕ shows every item again. The button only opens
  the screen: Scopes never reads a price.
- **In warehouse** (stock, 0104): an item whose catalogue item is in the warehouse carries the Shopping list's own
  **In warehouse** chip, and its pop-up says "In warehouse: 12 bag — check before buying", so nobody prices what is
  already in stock. `mq_list` returns `in_warehouse` the way `pur_shopping_list` does. A hint only: nothing is
  reserved, and the buy list is unchanged.
- **Filters** use the real weekly batch labels ("Cutoff Fri 28 Nov · Buy Sat 29 Nov") and the project list, like
  the Shopping list.

### 6.6 The buy list

```
Materials Quotation › Buy list                     [All weekly batches ▾] [All projects ▾] [ Print buy list ]
Estimate — not a purchase
Still to buy × each supplier's latest price. Only items that can be bought now are listed.
Nothing is bought or paid until you record the purchase in Purchasing.

Wilcon – Malolos · 0917…                                    3 items · est. ₱9,870.00
  Item                        Qty       Price      Estimate    Project · scope      Why this supplier
  Cement · Portland, 40 kg    30 bag    ₱258.00    ₱7,740.00   Sample Residence     Picked by Ana Reyes
  Tie wire · #16 (kg)          5 kg     ₱95.00       ₱475.00   Sample Residence     Cheapest (no pick)
CW Home – Bulacan                                           2 items · est. ₱2,580.00
All suppliers, estimate: ₱12,450.00
Can buy now, but not on this list: 1 not matched to the catalogue · 2 with no supplier prices

On hold: not on this buy list · 4 items · Wall Works 3 · Needs a scope 1                       [ See them ]
```

- Groups lines by supplier: the **picked** supplier, or the cheapest when nobody picked ("Cheapest (no pick)").
  Quantity = Still to buy (for the batch/project filter in use); amount = quantity × that supplier's current price;
  supplier subtotal; a grand total for all suppliers.
- Labelled **"Estimate — not a purchase"** on screen and on the printout, with the plain line under it (§13.4).
- Printable page (A4, the existing print helpers' look), with a ☐ tick column to carry to the store. No CSV in
  Release 1.
- **Can buy now lines only** (link page §3). On-hold lines are listed underneath, under **"On hold: not on this
  buy list"**, with their scope and any pick, and no estimate total. The printout says how many were left off and
  why (§13.4). It never says "do not buy": buying early is allowed, and Record purchase asks for the reason.

### 6.7 Server functions (all `security definer`, all `pr_is_office()`-guarded)

Suggested: `mq_list(p_batch, p_folder)` (screen data incl. top 3 + picks),
`mq_item_prices(p_item)` (all suppliers for one item), `mq_suppliers()` (active suppliers,
names only — no purchase data), `mq_add_supplier(...)`, `mq_save_price_list(p_body)` (one
transaction: list + lines; validates supplier, catalogue items active, price > 0, at most N
lines *(builder's call, e.g. 500)*), `mq_void_price(p_id, p_reason)`,
`mq_void_price_list(p_id, p_reason)`, `mq_pick(p_line, p_supplier)`, `mq_buy_list(...)`.
Saving a price list should be safe to retry (an operation id, as Add Expense / `pur_op_*`
do) so a double click or a dropped connection doesn't save it twice.

Only `js/materials-quotation*.js` calls `mq_*` functions.

`mq_list` returns, per line, its Work Readiness state (Can buy now / On hold, the scope's name and why) from the one
shared server function (link page §2). It never works the state out itself, so the screen never calls a `wr_*`
function.

## 7. Release 2 (outline — designed in detail when Release 1 is live)

- **PDF and photo/screenshot** go to the existing AI helper (`cloudflare-worker/worker.js`,
  Workers AI, deployed on the separate `dacsbuilding` Cloudflare account — check `whoami` +
  deployments before deploying) as a new feature, e.g. `price_list_read`, using a model that
  reads images. The result fills **the same check table** as Excel, with every line the AI
  was unsure about flagged ⚠. Still nothing saves without a person pressing Save.
- Open for Release 2: text PDFs vs scanned PDFs, page limits, cost per read, the model.

## 8. Money model

**Materials Quotation is outside the money model.** Nothing in `mq_*` or
`js/materials-quotation*.js` writes an expense, purchase, payment, billing period or budget,
or feeds `_projSpent` / `_projEarned` / `_projMargin` / `_recognisedProfit`. A buy-list amount
is an estimate. Add `money-math.test.js` section **AB** (AA is Work Readiness's; same style as §Y / §Z / §AA) that
fails if any money function mentions an `mq_` symbol, and a test that only `js/materials-quotation*.js` calls
`mq_*`.

## 9. Staff visibility (new exception — D2)

Add to CLAUDE.md's staff rules, as an owner decision of 26 Nov 2026: **active office staff
may see supplier names, prices per unit and buy-list estimates in Materials Quotation only.**
It shows no project cost, no purchase totals, no profit, no contract value, and gives no
access to Purchasing for non-buyers. Workers and team leaders see nothing of it.
`tests/project-control-staff.test.js`-style fence: the Materials Quotation readers return no
project totals or purchase rows.

## 10. Files the builder will touch (fan-out list)

- `supabase/migrations/0127_materials_quotation.sql` (tables, RLS, functions; no storage rule, §4)
  + `supabase/migrations/README.md`
- `js/materials-quotation.js` (+ split files if large: list, add-prices, buy-list/print)
- `js/admin.js` (PRIMARY_NAV module between Scopes and Purchasing; `_FOCUS_SUBVIEWS` and `_visibleNav` need no
  change, checked 1 Dec 2026), `admin.html` (`REQ_VIEWS`, title map, section markup, script tags)
- `js/work-readiness-screen.js`: the **Compare prices** button on a scope's pop-up (opens the screen only; no `mq_`
  call, no price)
- An Excel reader for the browser (no build step): **SheetJS, current build from
  cdn.sheetjs.com, copied into `js/vendor/`** (D10). Ask the user before downloading, stating
  file name, source and size; note the version in the file header. CSV is read without it.
  *(Done 1 Dec 2026 with the user's yes: SheetJS Community Edition 0.20.3, `js/vendor/xlsx.full.min.js`,
  951,904 bytes plus a one-line header with its source and sha256, Apache-2.0 licence in
  `js/vendor/LICENSE-sheetjs.txt`. Loaded on demand, not by a script tag; `js/vendor/` is outside CI's syntax check
  and every test's `js/` scan.)*
- `tests/storage-access.test.js` (`FOLDERS`), `tests/money-math.test.js` (new section), a new
  `tests/materials-quotation.test.js`, CI picks it up
- `docs/DATABASE_SCHEMA.md`, `docs/ARCHITECTURE.md` §4, `CLAUDE.md` (money-model line +
  staff exception)

## 11. Left to the builder

Exact table/column/function names; the text-similarity method for suggesting a catalogue
match; where the per-supplier Excel column choice is remembered; the "looks wrong" price
thresholds; max lines per upload; card layout details within the office v5 look; split of
the JS files.

## 12. Done when (Release 1)

- An office staff account (not a buyer) can add a supplier, upload an Excel price list,
  link each line to a catalogue item, and save; a typed list works the same way.
- The Materials Quotation screen shows the right 3 cheapest suppliers per open requested
  item, "Old price" after 60 days, and **Match to the catalogue first** for unmatched lines.
- A pick is saved, seen by another staff account, and changeable; the buy list groups and
  prints correctly with "Estimate — not a purchase".
- A worker / team leader account gets nothing (nav hidden, server refuses).
- With Work Readiness on for a project: the Items tab's Can buy now / On hold counts match the Shopping list's for
  the same filters, an on-hold line is left off the buy list (its pick kept), and starting its scope puts it back.
- The screen is drawn by `SplitView.render` like the other Requests screens (cards, one pop-up, Next item), and an
  item in the warehouse shows **In warehouse**.
- **Compare prices** on a scope's pop-up opens Items showing only that scope's items, on All, with the
  **Scope: … ✕** chip.
- Every word on screen, in the pop-ups, on the printout and in every error matches §13. No screen shows
  "Release 2", a code name (`mq_…`, `NO_PRICE`) or a raw error.
- `npm test` green including the new money fence; Project Control and Purchasing numbers
  are unchanged before/after.

## 13. Words on screen (exact copy, added 1 Dec 2026)

**One rule for every word:** say what it means in everyday office words, and reuse the word the office already sees
for the same thing. Where this section and an older one differ, this section wins. The words shared with Work
Readiness (link page §6) come from `WR.WORDS`, never retyped.

**Words the office already knows, kept as they are:**

| Word | Where staff already see it | Meaning here |
|---|---|---|
| **Catalogue** · **catalogue item** | Requests › Setup › Catalogue | the company's item list. A price is always for a catalogue item |
| **Match** · **Match…** | a request's pop-up in the Queue ("Match to the catalogue") | link a worker's typed line to a catalogue item |
| **Still to buy** | Purchasing's Shopping list | quantity not yet bought, same rule everywhere |
| **In warehouse** | Shopping list chip | the company already has some in stock |
| **Void…** · **Voided** | Purchasing (petty cash, supplier credits) | cancel with a reason; it stays on record, never deleted |
| **Can buy now** · **On hold** · **Needs a scope** · **Pick a scope** · **Scope no longer in the BOQ** | Scopes, Shopping list | Work Readiness's words (`WR.WORDS`) |
| **Canvass** | everyday Philippine purchasing word | ask suppliers for prices |

**Words changed from the earlier design and the prototypes:**

| Was | Now | Why |
|---|---|---|
| Match to the item list first | **Match to the catalogue first** | the office calls it the Catalogue |
| No prices — match this item first | **Not matched** (pill) + **Match…** (button) | shorter; "Match" is the Queue's own button |
| Units differ — fix the request's unit or the match | **Units don't match** + a sentence naming both units | says what is wrong and what to do |
| Not picked | **No pick yet** | says a pick can still be made |
| No pick yet = the cheapest goes on the buy list | **If nobody picks, the cheapest goes on the buy list.** | a sentence, not a sign |
| Supplier's line · Matches item | **As the supplier wrote it** · **Catalogue item** | plain words; the office's word |
| Choose a scope | **Pick a scope** (no scope yet) · **Change** (has one) | the words Work Readiness already uses |
| Requested item · REQ-0141 | **Requested item** | the office shows no request number anywhere |
| "PDF and photo reading by AI comes in Release 2" | *(removed)* | users never see release names |
| Left off … Do not buy these yet. | **Left off: … They join the list when their scope starts.** | buying early is allowed, with a reason |

### 13.1 The module, the help and the tabs

- Module (nav and title): **Materials Quotation**
- Line under the title: **Compare supplier prices for requested materials and tools. See the 3 cheapest for each
  item, pick where to buy, and print or download a buy list for each supplier.** ("or download": 19 Dec 2026)
- Main button: **+ Add supplier prices**
- Tabs: **Items** · **Buy list** · **Price lists**
- Help panel, **How Materials Quotation works** (closed until opened):

| Row | Text |
|---|---|
| Where prices come from | From supplier price lists the office adds: typed in, or uploaded as an Excel or CSV file. Recorded purchases don't add prices. |
| Which price counts | Each supplier's newest price for the item. If one price list has two brands, the cheaper one counts. The 3 shown are always 3 different suppliers. |
| Can buy now · On hold | The same as the Shopping list. On-hold items still show their prices and can be picked. They join the buy list when their scope starts. |
| Picking a supplier | Pick where to buy each item. Everyone in the office sees the pick and can change it. If nobody picks, the cheapest is used. |
| Old price | A price more than 60 days old. It still counts. Check with the supplier before buying. |
| Not money | Prices, picks and the buy list are estimates. Nothing is bought or paid until a purchase is recorded in Purchasing. |

### 13.2 Items tab and the item's pop-up

**Toolbar:** the switch **Can buy now · 19** | **On hold · 8** | **All · 27** (Shopping list format);
search **Item, scope, project or supplier…**; **All weekly batches** ▾ (real labels, e.g. "Cutoff Fri 28 Nov · Buy Sat
29 Nov"); **All projects** ▾; from Compare prices, the chip **Scope: Ceiling Works ✕**.

**Groups:**

| Group title | Line beside it |
|---|---|
| **Pick a supplier** | Cheapest first. If nobody picks, the cheapest goes on the buy list. |
| **Compare now, buy when the scope starts** *(on the On hold view)* | You can pick now. The item joins the buy list when its scope starts. |
| **Match to the catalogue first** | A worker typed these. Their prices show once the office matches each one to a catalogue item. |
| **No supplier prices yet** | No price list has these items yet. Canvass a supplier, then add the prices. |

**A card:**
- Title: the catalogue item, e.g. **Cement · Portland, 40 kg (bag)**; a worker's typed line in quotes, e.g.
  **"semento 40kg"**.
- Under it: **Sample Residence · Main Contract · 20 bag still to buy · requested by Mario Santos**
- Pill: **Picked** · **No pick yet** · **Not matched** · **No prices**
- Chips: the scope chip (`WR.chip`) · **In warehouse** · **Old price** · **Units don't match**
- Right: the price in use, **₱258.00 / bag**
- Last line: **Buy from Wilcon – Malolos · picked by Ana Reyes** · **Cheapest: Wilcon – Malolos · 3 suppliers have a
  price** · **Typed by a worker. Match it to the catalogue to see prices.** · **No supplier's price list has it yet.**
- Button: **Pick supplier…** · **Match…** · **Add prices…**

**The pop-up:**
- Kicker **Requested item**; title and the card's line, then "· the worker wrote "semento 40kg"" when the words differ.
- **What to do now**, one of:

| When | Text | Button |
|---|---|---|
| picked | Bayanihan Hardware is picked. Pick another below if it's better. | — |
| not picked | Pick where to buy it. Until someone picks, the cheapest (Wilcon – Malolos) goes on the buy list. | — |
| the pick lost its price | Your pick (CW Home) has no price now, so the cheapest (Wilcon – Malolos) is used. Pick again below. | — |
| no prices | No supplier has a price for it yet. Canvass one, then add the price. | **Add prices** |
| not matched | A worker typed this. Match it to a catalogue item to see its prices. | **Match…** |

- Notices (above the suppliers, when they apply):
  - On hold: **On hold · Wall Works hasn't started** — "Not on the buy list until it starts. You can still pick a
    supplier now."
  - No scope: **Needs a scope** — "It has no scope yet, so it counts as on hold."
  - Warehouse: **In warehouse: 12 bag — check before buying** (the Shopping list's own line)
  - Units: **Units don't match** — "Requested in pcs, but prices are per bag. Change the request's unit, or match it
    to a catalogue item sold per pcs. Until then there is no estimate."
- **Scope** section: the scope's name once, then its state (**Started** / **Not started**), and **Change**; a line with
  no scope shows Work Readiness's chip ("Needs a scope") and **Pick a scope**. *(Built 1 Dec 2026: the name is not
  repeated in a chip.)*
- **Suppliers (3 cheapest)**: "1 Wilcon – Malolos", under it "Malolos · 24 Nov 2026 · Atlanta · added by Ana Reyes ·
  "Cement Portland 40kg"". Facts **Per bag ₱258.00** and **Estimate ₱5,160.00** (or **no estimate**). Pills
  **Cheapest** · **Old price** · **Picked**. Button **Pick**. Note when one list has two brands: "Also on this list:
  Holcim ₱262.00 (the cheaper price counts)". Link **+ 2 more suppliers**.
- **Older prices (kept, not counted)**: Supplier · Price · Date · Why not counted ("A newer price list replaced it").
- History, **Pick history**: "Ana Reyes picked Wilcon – Malolos" · "Ana Reyes cleared the pick".
- Actions: **+ Add prices for this item** · **Clear pick** · **Next item**
- Empty lists: **Nothing still to buy here.** · On hold view: **Nothing is on hold here.**
- Item gone: **This item is no longer on the list. It may be bought already.**
- Toasts: **Picked Wilcon – Malolos for Cement.** · **Pick cleared. The cheapest will be used.**

### 13.3 Add supplier prices (pop-up)

- Title **Add supplier prices**. Fields: **Supplier** ▾ with **+ New supplier**; **Price date** (help: "The date on
  the supplier's quote."); **Note** (optional, help: "e.g. valid until 15 Dec, delivery free over ₱10,000").
- Buttons **Upload Excel / CSV** · **Type it in**. The Excel reader ships with the site and is opened only when an
  Excel file is picked; while a file is read the row says **Opening the file…**. *(Updated 1 Dec 2026: SheetJS is
  installed, so the "Upload CSV" fallback is gone.)*
- A workbook with two or more sheets with something in them: **Which sheet has the prices?** ▾ (the sheet names),
  starting on the first sheet with an item and a price heading.
- After the columns are set (or remembered): **Change columns** asks the column questions again.
- A file that can't be read gets one sentence, shown in the pop-up:
  - **The Excel reader didn't load. Check the internet connection and try again, or save the file as CSV.**
  - **This Excel file can't be opened. If it has a password, remove it and try again, or save it as CSV.**
  - **There's nothing to read in this file.** · **Pick an Excel or CSV file.**
- More than 500 lines ready: Save waits, with the `TOO_MANY_LINES` sentence from §13.6.
- Column picker, first upload from a supplier: **Which column has the item name?** · **Which column has the unit?**
  (optional) · **Which column has the price?** · **The prices start on row**. Help: "Remembered for this supplier next
  time."
- Check table columns: **As the supplier wrote it** · **Unit** · **Price** · **Catalogue item** · **Brand**
  (optional). Catalogue item choices: the suggestions, then **Add new catalogue item…**, then **Skip this line**.
- Warnings (they never block saving):
  - **Enter a price.**
  - **Check this price: over 3× the cheapest now (₱145.00).** · **Check this price: under a third of the cheapest
    now (₱145.00).**
  - **The supplier sells per box; this item is per piece. Type the price per piece, or pick another item.**
- Save button: **Save 12 prices**. Disabled, with the line "Pick a catalogue item and a price for at least one line."
  when none is ready.
- New supplier form: **Name** · **Branch** (optional) · **Contact** (optional) · **Add supplier**. Same name and branch
  already listed: "Wilcon – Malolos is already on the list, so it's picked."
- After saving: toast **Saved 12 prices from Wilcon – Malolos.** Lines that were skipped are not saved, and the
  toast says so: "3 lines skipped."

### 13.4 Buy list tab and the printout

- Banner **Estimate — not a purchase**: "Still to buy × each supplier's latest price. Only items that can be bought
  now are listed. Nothing is bought or paid until you record the purchase in Purchasing."
- Supplier heading: **Wilcon – Malolos · 0917… · 3 items · est. ₱9,870.00**
- Columns **Item** · **Qty** · **Price** · **Estimate** · **Project · scope** · **Why this supplier** ("Picked by Ana
  Reyes" / "Cheapest (no pick)"). A row with no estimate shows **no estimate**; an old price shows **Old price**.
- Total line: **All suppliers, estimate: ₱12,450.00**
- Footer: **Can buy now, but not on this list: 1 not matched to the catalogue · 2 with no supplier prices**
- On-hold box **On hold: not on this buy list** · "4 items · Wall Works 3 · Needs a scope 1" · **See them**. Under it:
  "Their scope hasn't started, so they're left off. They join the buy list when it starts. You can still buy one
  early: Record purchase asks why. Their estimates aren't added up."
- Empty: **Nothing that can be bought now has prices yet.**
- Since 19 Dec 2026 the tab also has **+ Pick items by hand**, **+ Add item** and **Download PDF**: words and rules in
  `2026-12-19-supplier-buy-list-pdf-design.md`.
- Button **Print buy list**. Printout: title **Buy list — 1 Dec 2026**; under it **Estimate — not a purchase · only
  items that can be bought now**; a ☐ column; at the end, **Left off: 4 items on hold (Wall Works 3 · Needs a scope
  1). They join the list when their scope starts.**

### 13.5 Price lists tab

- Help line: **A wrong price is never edited. Void it with a reason, and it stays on record.**
- Toolbar: **Show voided**
- A card: **Wilcon – Malolos**; "12 prices · added by Ana Reyes · wilcon-nov.xlsx · valid until 15 Dec"; the date on
  the right; pill **Typed** / **Excel** / **CSV**; chips **Voided** (with "Voided by Ana Reyes: wrong supplier") and
  **Old price**.
- Its pop-up: table **Catalogue item** · **Price** · **Brand** · **As the supplier wrote it**; the file as **Open
  file**; buttons **Void price…** (a line) and **Void list…**, only for the person who added it or the main owner.
- Void form: **Why are you voiding it?** (required, up to 300 characters) · **Void**. Toast: **Voided. It stays on
  record.**
- Empty: **No price lists yet. Press + Add supplier prices to add the first one.**

### 13.6 Error messages (one plain sentence per server refusal)

| Code | Message |
|---|---|
| `OFFICE_ONLY` | Only office accounts can use Materials Quotation. |
| `NOT_FOUND` | This item or price list is no longer listed. Reload the page. |
| `BAD_SUPPLIER` | Pick a supplier from the list. |
| `SUPPLIER_INACTIVE` | This supplier is no longer active. Pick another supplier. |
| `BAD_DATE` | The price date can't be later than today. |
| `BAD_SOURCE` | Something went wrong. Reload the page and try again. |
| `NO_LINES` | Add at least one line with a catalogue item and a price. |
| `TOO_MANY_LINES` | One price list can hold up to 500 prices. Split it into two. |
| `BAD_ITEM` | One of the catalogue items is no longer active. Pick another item. |
| `BAD_PRICE` | Each price must be more than ₱0 and less than ₱10,000,000. |
| `BAD_FILE` | The file couldn't be attached. Upload it again. |
| `REASON_REQUIRED` | Type a reason (up to 300 characters). |
| `NOT_ALLOWED` | Only the person who added it, or the main owner, can void it. |
| `ALREADY_VOID` | It's already voided. |
| `NO_PRICE` | This supplier has no current price for this item. Pick another supplier. |
| `BAD_NAME` *(added at build)* | Type the supplier's name (up to 120 characters). |
| `BAD_OPERATION` *(added at build)* | Something went wrong. Reload the page and try again. |
| anything else | Something went wrong: *the server's message*. |

Every message reaches the screen through one function (`errorText`); no screen shows a code.
