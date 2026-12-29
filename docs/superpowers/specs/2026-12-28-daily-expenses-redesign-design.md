# Daily Expenses redesign — plain questions and one running bill

**Date:** 28 Dec 2026 · **Status:** drawn and approved ("Build option A") 28 Dec 2026. Built the same day.
**Mockup:** Design canvas "Daily Expenses", option A on a computer and on a phone —
https://claude.ai/artifact/UsrSzgHKwWzrtCkLCp3Yzy.
**Screen:** Project Management › a project › Daily Expenses (`#ws-panel-week` in `admin.html`, `_pmWeek*` in
`js/pm-admin.js`, `.pmd-*` in `css/pm-admin.css`).

## 1. Why

The tab is hard for someone who is not techy: the same category tabs twice (one adds, one filters), tiny labels and
short codes ("RCPT ✓", "Uncategorized", "2 lines"), an × that removes a cost with no way back, and an Add button that
does nothing and says nothing when the amount is empty. The total and the send button sit apart from the list.

**Goal:** someone who is not techy writes down the day's costs and sends the bill without help, and always knows
whether the client has it.

## 2. Goals, non-goals, anti-goals

**Goals**
- Left: "What did you pay for?" (four boxes, each with an example), then only the questions that kind of cost needs.
- Right: the day's bill as one receipt: the costs, the fee, what the client pays, and Send under it.
- What is missing is said in words under its own question. What may stay empty is marked *(optional)*.

**Non-goals**
- No change to how a bill is saved, to the fee, to the totals or to how a payment draws down a contract job.
- No new data field, column or migration. No change to the client's own portal.
- Print still prints the page as it did. The statement page and its PDF keep their look.

**Anti-goals (a failure even if it works)**
- "Sent to client" must never show over changes the client has not received.
- A cost must never disappear without the person choosing it.
- A photo swapped for another one must count as a change.

## 3. Approaches

1. **One form and one running bill (chosen, option A).** Fastest for many costs in a row; the bill is always in view.
2. *Add inside each group (option B)* — hardest to put a cost in the wrong group, but a longer page, and the form
   moves around. Not chosen.
3. *A pop-up for every cost* — rejected: one more click for each of ten or twenty costs a day.

It is a new look over the old fields: every input keeps its id, so `pmWeekAddEntry`, `pmWeekEditEntry` and
`pmWeekSave` read what they always read.

## 4. What it does

| Part | Words and behaviour |
|---|---|
| Question by kind | Labor: Who did you pay? + How many days? + Is this for a contract job? · Materials: What did you buy? + How many? + Which work is it for? · Out Source: What was the job? + contract job · Overhead: What was it for? |
| Amount | "How much did you pay in all?" The button repeats it: **Add ₱340 to the bill**. Empty: "Type how much you paid first." |
| Contract job (Labor) | Still tick boxes, because one payment can be split over several jobs. Nothing ticked = regular pay |
| Changing a cost | The pencil puts it back in the form: "Change this cost", **Save this change**, Cancel. Its line on the bill is tinted |
| Removing a cost | The bin removes it and shows **Undo** until the next step |
| State of the bill | **Not sent yet** (no saved bill for the day) · **Change not sent** (saved, then changed) · **Different total** (same costs, but the fee changed after sending; "Send the new total") · **Sent to client** (nothing to send, so the button rests) |
| Line under Send | Not sent: "The client sees this bill only after you send it." Changed: "The client still sees the old bill until you send this." Sent: "The client can see this bill now. You can still change it and send it again." |
| Past bills, Statements | Two rows under the bill that open in place. "Sent this month" is inside Past bills |
| Phone | One column, 16px boxes, and a bar at the top: "Bill so far ₱3,358 · See bill" |

**Kept from the old screen:** the receipts inbox above the form, "Inputted By", the category list and its manager,
splitting a payment over jobs, Enter in a number box adds the cost, the search box (now only from 6 costs of one
kind), a day sent with no costs, and reading a past bill.

**Changes in behaviour**
1. **"Sent this month" is really this month.** It added up every bill ever sent. It now counts the bills dated in the
   current month (local days).
2. **Leaving with costs not sent asks first**, for the day arrows and the project's other tabs. Switching project
   already asked.
3. **A payment split over jobs stays split.** Opening a saved day dropped the split note, and sending the day again
   erased it.
4. A failed save puts the button's words back. It stayed on "Saving…".
5. An Overhead cost with no name is called "Overhead". It was called "Materials".
6. A contract job paid by the day says what was paid so far, not "₱0.00 left of ₱0.00 agreed".
7. Costs on a contract job name the job on their line.
8. **While a bill is being sent it cannot be changed**, and a message says why. The bill saved is the one on screen when
   Send was pressed, in the project it was made in, even if another project is opened before the photos are up.
9. **Sending with a cost still in the form asks first.** Yes sends the bill without it.
10. **Saved bills that did not load are said to be "Not loaded"**: no adding, no sending, and a **Try again** button.
    Before, the day looked empty, and sending it could have made a second bill for the same day.
11. The pencil asks before it writes over a cost being typed.
12. A cost typed but not added stays in the form, with its photos, when the day is changed.
13. The printed page shows the whole list of costs, not only the part in view.

## 5. Proof

`tests/pm-daily-expenses.test.js` runs the real `js/pm-admin.js` and reads the real markup. Existing fences stay as they
are: `money-math` §S (the amount box) and `pm-empty-daily-bill` (a day with no costs).

**Most likely to go wrong, and the test for each:** the bill says Sent while a change waits (B…) · Undo puts a cost back
in the wrong place (R…) · a field id lost in the new markup (M…) · names typed by the office drawn as HTML (E…).
