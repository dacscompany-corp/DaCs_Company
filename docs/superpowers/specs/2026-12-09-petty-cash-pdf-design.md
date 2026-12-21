# Petty cash report — Download PDF — design

Date: 9 Dec 2026 · Status: **approved 9 Dec 2026 ("Approved"), as written** · Migration: **none**

Sample the owner gave: `petty-cash-purchase-2026-11-21.pdf` (the hand-made report of 18–21 Nov,
also in `Documents\Dacs Reports\Daily (Petty Cash)`, with its HTML/CSS next to it).

## 1. Why

From 18 to 24 Nov the petty cash report was made by hand each day from the database and
screenshots. It took a long time and drifted from the app (a ₱3,290.50 gap on 23 Nov). The
owner wants the app to make it: one button, a PDF that looks like the sample.

## 2. Goals

1. A **Download PDF** button on the existing **Daily report** (Requests › Purchasing › Cash ›
   Daily report…), next to Print and CSV. Same Buyer / From / To boxes.
2. The file looks like the sample: green header, four cards, "How much petty cash is left" with
   the ring, spent per day, by project, then a page per day with a card per project.
3. Numbers are the app's own petty cash records — the same ones the Daily report table, Print and
   CSV show — so the PDF always agrees with the Cash screen and cash counts.

## 3. Non-goals

- **Project Management** projects (PM Daily Expenses). Project Control only, as the owner said.
- No database change, no new server function.
- No typed note on the PDF (the sample's notes explained hand-made estimates; the app's own
  notes cover voids, returns waiting and cash counts). Can be added later if asked.
- No change to Print or CSV.

## 4. Anti-goals

- Anything that writes: an expense, payment, petty cash record or Spent. **Read only.**
- A total on the PDF that disagrees with the Daily report table for the same buyer and days.
- A staff account seeing it (the Daily report is main-owner-only today and stays so).

## 5. Approaches (owner did not pick; going with A)

- **A — Build the design as a web page, turn it into a PDF with html2pdf.js (picked).** The app
  already does this for the Acknowledgement Receipt's Download PDF (`js/billing-receipts.js`,
  html2pdf 0.10.1 from cdnjs on first press). Matches the sample almost exactly. Text in the PDF is
  a picture (not searchable), about 1–2 MB for 4 pages.
- B — Draw it with jsPDF, like the PM report. Sharp, searchable, small, but the gradient, ring
  and rounded cards are hard, so it looks plainer than the sample, and it is more work.
- C — Print, then "Save as PDF". Exact and sharp, but not a one-click download; Print already
  exists.

## 6. Where the data comes from

1. `pur_cash_report(buyer, from, to)` — already called by the Daily report. Gives opening,
   closing, and per day: petty cash received, refunds in, purchase payments (with `purchase_id`,
   supplier, method, `proof_url`, `voided_on`), labor/overhead spends (`kind`, label, place),
   returns, voids, cash counts, returns waiting.
2. `pur_purchase(purchase_id)` — one call per petty-cash purchase payment in the range, for the
   item lines (item, quantity, unit, amount, project or warehouse) and delivery fee / discount
   shares. The main owner may call it (a buyer by `pur_buyer()`).

Nothing else is read. Project Control only falls out naturally: petty cash only pays Project
Control purchases, payroll and overhead.

## 7. What the PDF shows

**Page 1 — summary** (sample page 1)
- Header: "DAC'S BUILDING DESIGN · DAILY REPORT", **Petty Cash & Expenses**, the days ("Wednesday
  18 – Saturday 21 November 2026 · Project Control"), chips: "Petty cash holder: <name>",
  "<n> projects · <n> days".
- Four cards: **Petty cash received** (in the range) · **Paid out · <n> days** · **Petty cash
  left** (the app's closing; "<x>% left") · **Spent today** when To is today, else **Spent on
  <day>** (the last day).
- **How much petty cash is left**: "Opening ₱X → Closing ₱Y", the bar and ring, and a list in day
  order: + petty cash received (method · day), − spent on each day, + refunds, − returns to the
  owner, ± voids ("Correction: … voided"), ending with **Petty cash left**.
- **Spent per day**: a tile per day that has spending; the last day in green.
- **By project**: a row per project, a column per day, a Total column and row.
- Small print at the bottom: returns waiting for confirmation, cash counts in the range (counted
  vs recorded), voided entries — each only when there is one.

**Then a section per day, newest first** (sample pages 2–4). Each day starts on a new page with
the green band ("Today · Saturday 21 Nov" or "Friday 20 Nov", "Spent ₱X").
- A **card per project**: name, PROJECT CONTROL and PETTY CASH tags, a line under the name
  (supplier · paid by <method>, or the worker for labor), the card total, then ITEM / QTY / AMOUNT.
  Item sub-lines: "Materials · receipt attached" / "Labor payroll · <role>" / "Overhead".
- Warehouse lines go on a **Company stock** card; overhead with no project on a **Company
  overhead** card.
- The newest day also gets the **breakdown**: Materials / Overhead / Labor payroll.
- Page footer: "DAC's Building Design · Petty Cash & Expenses · <range>" and "Page X of N".

## 8. Rules (so the PDF always agrees with the app)

- **Spent on a day** = that day's petty cash purchase payments + labor/overhead spends, exactly
  as the Daily report counts them. Petty cash left = the report's closing.
- **A voided entry stays on its own day**, marked "Voided <day>"; the void is a "Correction" line
  on the day it was made (the existing report's rule, so a past day never changes).
- **Part payment** (a purchase not fully paid from petty cash that day): the card total is the
  payment; the items show their full amounts with "Part payment ₱X of ₱Y" under them.
- **A purchase for several projects**: the payment is split by each project's share of the
  purchase (items + delivery − discount); each project's card lists its own items.
- Cash left below ₱0 shows ₱0 and a red "Unreconciled shortfall ₱X", as the Cash screen does.
- "% left" = petty cash left ÷ (opening + received in the range), between 0 and 100.
- A payroll entry split into parts shows as one row (the existing `groupSpends`), never "(1/2)".
- A payment whose purchase was later voided is marked "purchase voided", as in the CSV.
- Days and dates are Manila days, built from local parts (never `toISOString().slice(0,10)`).

## 9. Who and limits

- Main owner only, like the Daily report itself. Staff and buyers see nothing new.
- **Up to 7 days** per PDF (the by-project table has one column per day). Longer: the button
  says "Download PDF works for up to 7 days — use Print or CSV".
- The button is disabled while loading, then "Preparing…"; if html2pdf cannot load, the same
  message as the receipt: check the internet, or use Print.
- File name: `petty-cash-<buyer>-<from>-to-<to>.pdf`.

## 10. Build notes (left to the builder)

- New file `js/petty-cash-pdf.js`: pure functions (shape the report + purchases into pages) kept
  apart from the DOM part, so a node test can check the numbers. `purchasing-admin-cash.js` only
  adds the button and calls it. Script tag in `admin.html` after `purchasing-admin-cash.js`.
- Look and CSS from the hand-made report's HTML (Inter, the green palette, A4 pages).
- Test `tests/petty-cash-pdf.test.js`, added to `npm test`: totals equal the Daily report's for
  sample data (part payment, split purchase, void, refund, shortfall); the file calls only
  `pur_cash_report` and `pur_purchase`; no write calls.
- Docs: `docs/ARCHITECTURE.md` module map; a line in CLAUDE.md's petty cash rule.

## 11. After review (owner, 9 Dec 2026: "Fix them now")

- One purchase paid more than once on a day: its items once, with the payments' sum; the note says
  "Part payment ₱X of ₱Y in N payments" or "Paid in N payments". A voided payment stays apart, marked.
- Paid more than the purchase total: "Paid ₱X, more than the purchase total of ₱Y" (never "Part payment").
- More than 24 ledger lines: one line per unit, so the list continues on the next page under
  "How much petty cash is left · continued" and its end is never cut.
- Counts never call Company stock or Company overhead a project: "2 projects + company stock &
  overhead", "Company overhead", or "nothing spent".
- Time limits: the page (font stylesheet) 15 s, the PDF library 30 s; past them the button shows the
  "could not be made" notice instead of staying on "Preparing…".
- When no purchase's lines can be read (for example the sign-in expired), it stops with that error
  instead of making a PDF of one-line guesses; one unreadable purchase is still one line with a note.
- Pages are drawn one at a time (one picture per page): a single tall picture comes out blank on
  phones on a busy week.

## 12. Voided entries left out; the balance section is the summary card (owner, 17 Dec 2026)

The owner asked for the PDF to show "just this" (the Daily report's summary card) instead of the long
list of receipts and corrections, and then, after two tries that dropped the rest of the report
("still wrong design layout"), pointed at the 9 Dec PDF: "this is what i want design layout". So the
PDF keeps §7's pages, design and 7-day limit, and changes only this:

- **How much petty cash is left** holds the summary card's lines, from `PA.reportGroups` (the
  function the screen's card, `reportRail`, is drawn from): Opening, each kind's total (+ Money in,
  − Paid to suppliers, − Paid labor, − Paid overhead, − Returned to the owner, ± Voids) and Petty
  cash left — never every receipt and correction. Its bar and ring show what is left in green, then
  where the money went in the card's colours (Suppliers, Labor, Overhead, Returned, Voids), with a
  legend in pesos; the ring's middle is the share left (left ÷ (left + money out)).
- Everything else on the pages — the four boxes, Spent per day, By project, each day's cards and
  breakdown — is built from the report with those voided entries left out (`pcpLive`), so a voided
  Dacs Delivery is not listed four times and ₱4,000 received then voided is not ₱8,000.
- **Voided entries are netted out (owner, 17 Dec 2026: "paid overhead many times even it already
  voided").** In the card, the PDF and the screen's By kind view (`PA.reportGroups`), an entry voided
  within the chosen days is not counted and its void is not listed again: the 17 Dec card reads
  Opening ₱965 + Money in ₱4,000 − Paid overhead ₱249 − Returned ₱965 = Closing ₱3,751, not
  ₱8,000 / ₱996 / Voids ₱3,253. On screen the voided entry stays in its list, crossed out and tagged
  "Voided on … · not counted". A void of an entry from **before** the From day is still listed under
  Voids (that entry is not in the list), and an entry voided **after** the To day still counts. The
  closing is the server's either way; Day by day, Print and CSV keep every entry and void.
