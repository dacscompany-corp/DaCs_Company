# Materials Quotation — supplier price suggestions for requested items

**Status:** design **APPROVED** by the user, 26 Nov 2026 · **Date:** 26 Nov 2026 · **Release:** 1 of 2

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
  with a **"units differ"** warning and **no estimate**, and is left out of buy-list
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
- **Migration number: the next free one at build time.** 0124 is free today (0123 exists locally, unapplied; never
  reuse it). Work Readiness may take it first (link page §7).
- New tables need RLS in the same migration; writes go through `security definer`
  functions, like `pur_*` / `stk_*`.
- New nav module: follow "Adding a nav section / module" in CLAUDE.md (PRIMARY_NAV module
  entry, `_FOCUS_SUBVIEWS`, `REQ_VIEWS` in `admin.html`, `_visibleNav()`, markup + script tag,
  ARCHITECTURE.md §4).
- A new Storage top folder needs `uploads_can_read` / `uploads_can_write` rules **and** a
  `FOLDERS` entry in `tests/storage-access.test.js`.
- Dates are Manila local dates (never `toISOString().slice(0,10)`).
- Request-side rules stay untouched: the catalogue's kind/unit lock (0092), item history
  (0090), Still to buy never negative (0097/0104/0107).
- The existing `suppliers` table (0097) is reused — one supplier list for Purchasing and
  Materials Quotation. Today its readers/writers (`pur_suppliers`, `pur_save_supplier`) are
  **buyer-only**.
- Live data today (26 Nov): 1 supplier, 3 catalogue materials, 2 open request lines, none
  linked to the catalogue. The feature starts empty; that's expected.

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

### 6.2 Data (migration 0124) — names are a suggestion, prefix `mq_`

- **`mq_price_lists`** — one row per upload/typed batch: `owner_id`, `supplier_id`
  (→ `suppliers`), `price_date` (date, Manila), `source` (`typed` | `excel` | later `pdf` |
  `photo`), `file_path` (nullable, Storage), `note`, `created_by`, `created_at`, `status`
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
Supplier: [ Wilcon – Malolos ▾ ] [+ New supplier]   Price date: [26 Nov 2026]
[ Upload Excel / CSV ]   [ Type it in ]

  Supplier's line                  Unit   Price      Matches item
  PVC pipe 1/2" x 3m (Neltex)      piece  ₱145.00    PVC pipe | 1/2 in, 3 m | piece ✓
  Cement Portland 40kg             bag    ₱265.00    Cement | 40 kg | bag ✓
  Deform bar 10mm                  pc     ₱185.00    ⚠ pick an item / add new / skip
                                                     [ Save 2 prices ]
```

- **Excel/CSV:** the browser reads the file. On the first upload the staff member tells it
  **which column is the item, the unit and the price** (and which row the data starts);
  the choice is remembered per supplier *(builder's call where: e.g. a jsonb on the
  supplier or in `localStorage`)*. Only the first sheet unless the user picks another.
- **Type it in:** the same table, starting empty — for handwritten and phone quotes.
- **Matches item:** the browser suggests the closest catalogue item by name (simple text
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
Items 19 · Buy list 6 · Price lists 7
[ Can buy now 19 | On hold 8 | All 27 ]   Search…  [Cutoff ▾] [Project ▾]
Pick a supplier · 15
  ┌ Picked  Ceiling Works      ₱435.00 / sheet ┐  ┌ Cheapest  In warehouse   ₱92.00 / length ┐
  │ Gypsum board · 1/2 in, 4 x 8 ft (sheet)    │  │ Metal furring · 12 ft (length)          │
  │ Sample Residence · Main Contract · 24 sheet│  │ Sample Residence · Main Contract · 40   │
  │ Buy from Bayanihan Hardware · by Ana Reyes │  │ Cheapest: Golden Rod · 3 suppliers      │
  │ [ Pick supplier… ]             Open ›      │  │ [ Pick supplier… ]           Open ›     │
Match to the item list first · 1      No supplier prices yet · 2
```

*(Changed 27 Nov 2026, to fit the current office: the items are v5 cards like the Shopping list's, and the 3
cheapest suppliers with their **Pick** buttons sit in the item's pop-up, drawn by `SplitView` like every other
Requests screen. Link page §8.)*

The item's pop-up:

```
Requested item · REQ-0141                               Picked · Ceiling Works
Gypsum board · 1/2 in, 4 x 8 ft (sheet)
Sample Residence · Main Contract · requested by Mario Santos · 24 sheet still to buy
What to do now: Bayanihan Hardware is picked. Change it below if another is better.
Suppliers (3 cheapest)
  1 San Isidro Builders Depot  ₱410.00 / sheet  3 Sep 2026 · Old price      [ Pick ]
  2 Bayanihan Hardware         ₱435.00 / sheet  24 Nov 2026 · Picked         Picked
  3 Golden Rod Construction    ₱448.00 / sheet  21 Nov 2026                  [ Pick ]
Older prices · Pick history                                   [ + Add prices for this item ]  Next item ›
```

- **Which items:** the same lines as the Purchasing Shopping list's "open" scope — open
  request lines (materials and tools — *my call: tools are bought from the same suppliers*)
  with **Still to buy > 0**,
  using the **same Still to buy rule** the Shopping list uses. Filters: weekly batch and
  project, like the Shopping list.
- One card per **request line** (two projects needing cement = two cards; the buy list adds
  them up per supplier).
- **Line typed by a worker (no catalogue item):** shows "No prices — match this item
  first" with **Match**, which uses the existing `pr_office_match_item` (office may already do
  this). Never a guess.
- **Units differ:** a matched line whose unit is not its catalogue item's unit shows the
  prices with a **"units differ — fix the request's unit or the match"** warning, gets **no
  estimate**, and is left out of buy-list subtotals (listed under the supplier as "no
  estimate").
- **Pick:** the cheapest is shown as the default; when staff press **Pick** on one in the item's pop-up (or on the
  card's **Pick supplier…**), the pick is **saved** (D8). Other staff see "Buy from Wilcon · picked by Ana".
  Anyone in the office can change it. A pick never assigns a buyer, never marks anything
  arranged, and never touches the request line.
- A line drops off the screen when its Still to buy reaches 0; its pick is kept as history.
  If the line reopens (a purchase is voided), the pick shows again.
- **Can buy now · On hold · All** (Work Readiness, link page §2–§3). The Items tab opens on **Can buy now**, with
  the same switch and words as the Purchasing Shopping list:
  - every card carries its scope chip: "Ceiling Works" (started), **"On hold · Wall Works"**, **"Needs a scope"**,
    or nothing for a tool or a project without Work Readiness. ("Scope", not "work": in DAC's, "work" is Main
    Contract / Additional Works, which the card's sub-line keeps showing. Link page §6.)
  - an **on-hold** item still shows its 3 cheapest and **can be picked**: "Not on the buy list until Wall Works
    starts". Picking never asks for a reason;
  - a **Needs a scope** item offers **Choose a scope**, which opens Work Readiness's own picker;
  - a filter chip **Scope: Ceiling Works ✕** appears when the screen is opened from a scope's **Compare prices**;
  - until Work Readiness exists (or for a project without it), every line is Can buy now and the switch is hidden.
- **In warehouse** (stock, 0104): an item whose catalogue item is in the warehouse carries the Shopping list's own
  **In warehouse** chip, and its pop-up says "In warehouse: 12 bag — check before buying", so nobody prices what is
  already in stock. `mq_list` returns `in_warehouse` the way `pur_shopping_list` does. A hint only: nothing is
  reserved, and the buy list is unchanged.
- **Filters** use the real weekly batch labels ("Cutoff Fri 28 Nov · Buy Sat 29 Nov") and the project list, like
  the Shopping list.

### 6.6 The buy list

```
Materials Quotation › Buy list                                [ Print ]

Wilcon – Malolos · Malolos · 0917…                 3 items · est. ₱9,870.00
  Cement | 40 kg | bag      30 bags × ₱258.00   ₱7,740.00   Sample Residence
  Tie wire | #16 | kg        5 kg  × ₱95.00       ₱475.00   Sample Residence
CW Home – Bulacan                                   2 items · est. ₱2,580.00
```

- Groups the **picked** lines by supplier. Quantity = Still to buy (for the batch/project
  filter in use); amount = quantity × that supplier's current price; supplier subtotal.
- Labelled **"Estimate — not a purchase"** on screen and on the printout.
- Printable page (A4, the existing print helpers' look). No CSV in Release 1.
- **Can buy now lines only** (link page §3). On-hold lines are listed underneath, under **"On hold: not on this
  buy list"**, with their scope and any pick, and no estimate total. The printout says how many were left off and why.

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
is an estimate. Add a `money-math.test.js` section (like §Y / §Z) that fails if any money
function mentions an `mq_` symbol, and a test that only `js/materials-quotation*.js` calls
`mq_*`.

## 9. Staff visibility (new exception — D2)

Add to CLAUDE.md's staff rules, as an owner decision of 26 Nov 2026: **active office staff
may see supplier names, prices per unit and buy-list estimates in Materials Quotation only.**
It shows no project cost, no purchase totals, no profit, no contract value, and gives no
access to Purchasing for non-buyers. Workers and team leaders see nothing of it.
`tests/project-control-staff.test.js`-style fence: the Materials Quotation readers return no
project totals or purchase rows.

## 10. Files the builder will touch (fan-out list)

- `supabase/migrations/0124_materials_quotation.sql` (tables, RLS, functions, storage rule
  for `supplierPrices/`) + `supabase/migrations/README.md`
- `js/materials-quotation.js` (+ split files if large: list, add-prices, buy-list/print)
- `js/admin.js` (PRIMARY_NAV module, `_FOCUS_SUBVIEWS`, `_visibleNav`), `admin.html`
  (`REQ_VIEWS`, section markup, script tags, `switchView`)
- An Excel reader for the browser (no build step): **SheetJS, current build from
  cdn.sheetjs.com, copied into `js/vendor/`** (D10). Ask the user before downloading, stating
  file name, source and size; note the version in the file header. CSV is read without it.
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
  item, "Old price" after 60 days, and "match this item first" for unmatched lines.
- A pick is saved, seen by another staff account, and changeable; the buy list groups and
  prints correctly with "Estimate — not a purchase".
- A worker / team leader account gets nothing (nav hidden, server refuses).
- With Work Readiness on for a project: the Items tab's Can buy now / On hold counts match the Shopping list's for
  the same filters, an on-hold line is left off the buy list (its pick kept), and starting its scope puts it back.
- The screen is drawn by `SplitView.render` like the other Requests screens (cards, one pop-up, Next item), and an
  item in the warehouse shows **In warehouse**.
- `npm test` green including the new money fence; Project Control and Purchasing numbers
  are unchanged before/after.
