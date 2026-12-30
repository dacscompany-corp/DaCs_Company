# Overhead screen redesign — tiles and a daily list

**Date:** 30 Dec 2026 · **Status:** the owner chose Option C from three drawings ("Option C, tiles"); built 30 Dec 2026.
**Mockup:** Design canvas, computer and phone (https://claude.ai/artifact/J24iGwNkopLcF7xUofCf26).
**Screen:** Project Control › a project › Overhead (`OverheadDrill` in `js/portal-app.compiled.js`).

## 1. Why

The page lists every category name as it was typed, and every entry, at once. Many names mean the same thing ("Allowance", "Allowance DaCs",
"DaCs Allowance"), the words are accounting words (Indirect Labor, Operating Costs, Priced Allowance), and the allowance is asked for in a
browser pop-up.

**Goal:** someone who is not techy sees what the overhead went to, and finds an entry, without training.

## 2. What the page shows

1. **Total overhead so far**, with the number of entries and their first and last dates.
2. **Tiles:** up to eight plain groups, biggest first, *Everything else* last. Each has an icon, its total, and a ring for its share of the
   overhead. A group with no entry has no tile.
3. **Overhead allowance:** set on the page itself, then "₱ X left" or "₱ X over".
4. **The entries**, newest first, by day, with a total for each day. Twelve at first, then *Show 20 more*. A day is never cut in half, so its
   total always matches the rows under it.

Pressing a tile lists only that group. Pressing it again, the total, or *Show all entries* brings everything back. With a tile pressed, a second
box picks one name inside the group. Where the two columns do not fit side by side, a pressed tile takes the whole screen.

**Non-goals:** no change to any money rule, saved record, print, CSV or server call. No new field, column or migration. The Add and Edit forms,
the Expense Inbox and the company's own Overhead page stay as they are.

**Anti-goals**
- Staff never see a peso here, nor any share of the contract. They keep the share of the overhead, which they had.
- A group is never saved. It is worked out on screen from the category name, and the name stays as it was typed.
- The search box, the dates and the tiles never change the total, the tiles' figures or the allowance.

## 3. Approaches

1. **C, tiles and a daily list (chosen by the owner).** The totals and the entries are on screen together, and nothing has to be opened first.
2. *A, one list of groups that open in place.* Works like the Labor page, but the entries are hidden until a group is opened.
3. *B, month by month.* Best for "which month cost the most", but it keeps the long list of typed names.

## 4. The groups

| Group | Goes here |
|---|---|
| Office and supervision pay | every entry recorded in Payroll as Overhead / Indirect Labor, and nothing else |
| Loans, taxes and permits | loan, BIR, tax, ITR, PCAB, permit, license |
| Rent, power, water and phone | rent, electricity, utilities, water, internet, load, postpaid |
| Delivery and hauling | delivery, hauling, Lalamove, mobilization, pull-out |
| Allowances and food | allowance, incentive, food, meals, merienda |
| Toll, gas and transport | toll, RFID, gas, transpo, Grab, parking, car, site visit |
| Supplies and tools | supplies, paper, tools, equipment, machine, materials |
| Everything else | any other name |

The first match wins, in the order written in `OVH_RULES`: "Gas Allowance" is transport, "Load Allowance" is phone, "Grab Food" is food,
"Delivery Fee of Phone" is delivery. A wrong guess is fixed by editing the entry's category, or by adding a word to `OVH_RULES`.

## 5. How the figures read

- Whole pesos, as before.
- The date filter at the top of Project Control still limits the page. The total then names it ("Total overhead, This Month").
- The allowance always counts every date (`_ocmStatus`), and says so while that filter is on.
- The search finds a category, description, billing period, "payroll", "petty cash" or "no receipt". Only owner accounts can search an amount.
- Dates: all, one month, or *Choose dates* from and to (either side alone works; backwards reads the same).
- Names that differ only in capital letters are one name in the second box.

## 6. Old words to new

Overhead Expenses → Overhead · Indirect Labor → Office and supervision pay · Operating Costs → the other tiles · Site overhead allowance,
Priced Allowance → Overhead allowance, Allowed · Unallocated → Not in a billing (the Add form still says Unallocated; searching either finds it)
· By Category → the tiles · Expense Records → the entries. **Average Per Entry** is gone: it does not help anyone decide anything.

## 7. Phone

Two tiles to a row. The dots beside an entry open its own buttons, each with its word: Receipt, Edit, Delete. Text boxes use 16px so an iPhone
does not zoom in.
