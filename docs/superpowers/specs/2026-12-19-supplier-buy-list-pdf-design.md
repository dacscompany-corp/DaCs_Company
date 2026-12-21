# Supplier buy list: pick by hand + Download PDF (Materials Quotation)

Status: **approved by the owner and built, 19 Dec 2026.** Migration 0139 is **live** (applied and
verified 19 Dec 2026). The website files are not committed yet. Plan: `docs/superpowers/plans/2026-12-19-supplier-buy-list-pdf.md`.

Settled while building:
- The note is **for the supplier** and prints under the item; its box says "prints on the PDF".
- Picking the same item again adds a second row, so two people never overwrite each other; the PDF adds them up.
- Download PDF loads the list again first. With a project or weekly-batch filter on, the tab and the message both
  say some requested items may be missing.
- The server sends at most 500 requested items (0127). At that limit the tab and the message say so too.
- If the hand-picked items can't be loaded, the screen shows the error instead of a shorter list.

## Why

Staff need an easy way to send a supplier the items to buy, above all suppliers that price by quote
(Excelcon). Owner, 19 Dec 2026: every supplier has a download button for a PDF; the buy list holds the
requested items **and** the items staff pick by hand; the PDF is the **complete and final** buy list.

Today the Buy list tab groups requested items by supplier but only prints one paper for all suppliers
together, with our price estimates. It is filled only from requests matched to the catalogue that have a
supplier price, so on 19 Dec 2026 it shows no supplier at all (2 open lines, both ZZ tests).

## What staff get (Buy list tab)

1. **+ Pick items by hand** (top of the tab, and **+ Add item** in each supplier's box). Choose the supplier,
   search the catalogue, type a quantity for each item, add a note if needed, save. Items that supplier has a
   price for come first, but any active item can be picked (that is the point of asking for a quote).
2. **One box per supplier**, as now, with both kinds of rows. A hand-picked row says **Picked by hand · <name>**
   where a requested row shows its project, and has **Change** and **Remove**. A supplier with only
   hand-picked items also gets a box.
3. **Download PDF** in each supplier's box. One press downloads that supplier's list.

## The PDF

- A4, DAC's letterhead, title **Buy list**, under it **Request for quotation**; To (supplier, branch, contact),
  date, prepared by.
- Columns: number, item, quantity, unit, **Unit price** and **Total** (both blank, for the supplier to fill in).
- It holds **exactly what that supplier's box shows**, so it is the complete and final list: requested +
  hand-picked. The same item in the same unit becomes one line with the quantities added up.
- **Never on it:** our prices or estimates, other suppliers, project names, workers' names. Items on hold are
  not on it (as on the tab).
- Footer: "This is a request for quotation, not a purchase order." and page numbers. Long lists continue on
  more pages with the heading row repeated.
- File name: `Buy list - <supplier> - 2026-12-19.pdf`. Staff send it themselves; the system sends nothing.

## Rules

- **Outside the money model**, like the rest of Materials Quotation: a hand-picked item is never a request,
  purchase, expense or payment, and changes no Still to buy.
- A requested item leaves the list by itself once it is bought. **A hand-picked item stays until someone
  removes it**, because it is linked to no request.
- If the same item is both requested and hand-picked, the box says so ("Also requested: 50 sheets") so
  nobody orders twice by mistake.
- Hand-picked items have no project and no weekly batch: they show under every filter.
- Saved for the whole office: owner and active staff see, change and remove them. Workers and team leaders
  never. Removing keeps the row on record with who and when.
- The existing **Print buy list** stays, and includes the hand-picked items.

## Approaches

| Way | Trade-off |
|---|---|
| **1. Save hand-picked items in the database (picked)** | Everyone in the office sees one list, on any device. Needs a new table (migration 0139) and the owner's OK to apply it. |
| 2. Keep them in the browser only | No migration, but each person would have their own list and clearing the browser loses it: not a "complete and final" list. |
| 3. Make every hand pick an office-entered request (0136) | Bought items would drop off by themselves, but it needs a project and a worker each time, and 0136 is not live. Too slow for a quick price check. |

## Left to the builder

- Migration **0139** (0138 is taken by the receipt Paid via plan): table `mq_extras` (supplier, catalogue item,
  quantity > 0, note, added / changed / removed by and when, operation id so a retry saves once), no direct
  table access, `mq_extra*` functions checked by `mq_owner()`.
- `js/materials-quotation-core.js` (`buyList` merges both kinds; a pure function builds the PDF lines),
  `js/materials-quotation.js` (rows, pop-up, button) and a new `js/materials-quotation-pdf.js`. If 0139 is not
  applied yet, the tab works as today.
- Tests: `tests/materials-quotation.test.js`, `supabase/tests/mq_quotation.pglite.mjs`, §AB of
  `money-math.test.js` (must stay green), and a check that no price or project name reaches the PDF.
- Docs: CLAUDE.md's Materials Quotation rule, ARCHITECTURE.md, DATABASE_SCHEMA.md.

## Not in this work

Sending by email or Messenger from the system, reading the supplier's filled-in PDF back, saved PDF history,
and the phone app.
