# Partial Downpayments: design

**Owner, 20 Dec 2026:** "theres a Downpayment and if another Downpayment again is it will Partial Downpayment 1, 2, etc.."

**Status:** built 20 Dec 2026. Web files uncommitted. Migration **0144 is live** (applied and checked 20 Dec 2026).

## What the owner sees

- A project's **first** downpayment is called **Downpayment**. Each one after it is **Partial Downpayment 1**,
  **Partial Downpayment 2**, and so on. A project with one downpayment looks exactly as before.
- "First" goes by **billing month**, then by which was added first when two share a month.
- Both windows (Add and Edit billing period) show the name on the Downpayment choice and on the amount box, and the name
  follows the month and year typed. Adding an earlier downpayment makes that one the first, and the others move up by one.
- A project can have **two downpayments in the same month**. Every other billing type still refuses a second one.
  *(Changed 21 Dec 2026, owner: two **progress billings** may share a month too, numbered #N as always. Mobilization and
  Final Payment still refuse a second one. A reference number already on another billing of the project now stops the
  save instead; see the billing payment details spec.)*
- The same name shows on the billing cards, the overview, the pickers, the printed report, the Billing Request and the
  client's page. With 0144 it also shows on Proof of Payments and on new Acknowledgement Receipts.

## Choosing which one is the Downpayment (0145)

**Owner, 20 Dec 2026:** "make it swap, the Downpayment is the 50,000 and the Partial Downpayment is the 185,000"
(De Leon Residence, both September 2026).

- A Partial Downpayment shows a tick box in both windows: **Make this one the Downpayment**, with what the other one
  becomes. The names change at once on screen and are saved with Save Changes.
- The choice is the time it was made (`projects.downpayment_first_at`). The newest choice wins; the rest stay in date order.
- `created_at` is not touched. It is part of the order in which a month's billings pay for a purchase (0096), so changing it
  would move costs between the two billings.
- Status: built 20 Dec 2026, migration **0145 is live** (applied and checked 20 Dec 2026), and the De Leon swap was made the
  same day. No amount, cost or issued receipt changed.

## How it works

- The number is **worked out, never stored**: `pfNumberDownpayments` (`js/project-finance.js`) sets `partialNo` on the
  billing periods as they load, and `pfDownpaymentName` turns it into words. `billing_number` is not used: one old
  downpayment carries a 1, and numbering downpayments there would raise false "Billing #1 is used by 2 periods" warnings.
- `bar_period_name` (0144, restated in 0145) is the same rule in the database. `supabase/tests/partial_downpayments.pglite.mjs` checks that
  both give every downpayment the same name, including equal months and times.
- An **issued receipt keeps the words it was issued with**. To change them, void and re-issue it.
- Labels only: nothing here feeds Spent / Earned / Profit, an amount or a payment.

## Other reading, not built

"Once there are two, call them all Partial Downpayment 1, 2, …" would rename the first one as well. The owner's words keep
the first as Downpayment. Changing it later is one line in each of the two rules.
