# Payment method on Add payment (0141)

Date: 19 Dec 2026 · Status: **approved by the owner, 19 Dec 2026; 0141 live 20 Dec 2026, web code pushed (99a38ff); Project Control's part since replaced by 0142 / 0146** · Plan:
`docs/superpowers/plans/2026-12-19-payment-method-on-add-payment.md` · Changes the screen part of
`2026-12-19-receipt-paid-via-design.md` (0138).

## Why

0138 put a **Paid via** pick on every receipt. The owner (19 Dec 2026): wrong place. How a client
paid belongs to the **payment**, chosen once on Project Management's **Add payment** form (Money →
Payment), and the receipt should simply print it.

## Decisions (owner, 19 Dec 2026)

- **Add payment** gets a required **Payment method**: **BDO, GCash, Cash, Cheque**. Nothing picked
  at first. Reference box reads "Reference / Cheque no.".
- The **Project Management receipt reads the method from the payment** and shows it as a plain line
  ("Paid via: BDO"), no choice. A payment with **no method yet** (recorded before this, or sent by the
  client through the website) gets the four-way pick **once** in the receipt window; the answer is
  **saved on the payment** and never asked again.
- **Project Control** goes back to before 0138: receipts and Proof of Payments print **Settings'
  account**, no choice. 0138's `bar_*_paid_via` functions stay on the server, unused.
- Cheque prints "Payment Via: Cheque" (no account lines); BDO and GCash print their account
  details, Cash prints "Payment Via: Cash".

## My calls (stated to the owner with the design)

- **A saved method can't be changed** (the server refuses it, `PAYMENT_METHOD_LOCKED`). A wrong pick
  is fixed in the database on request.
- Only office accounts (owner / staff) may set a method (`PAYMENT_METHOD_OFFICE_ONLY`), so a client
  updating their own website payment can't choose one.
- Staff may pick the method on Add payment (it is not a peso amount).
- The server holds the list (0138's `ar_paid_via`, now with `cheque`); the column refuses anything else.
- The Payment list shows the method next to the reference.
- The one-time pick has nothing pre-picked (the old receipts all hold Settings' GCash, which is the
  mistake being fixed).

## Non-goals

No edit of a payment's method, date or amount on screen; no method on the client website's payment
form or on the self-payment review; nothing in Project Control's billing periods; no change to amounts,
Spent / Earned / Profit (outside the money model, like every receipt).

## Approaches

1. **Method on the payment, receipt reads it (picked).** One true record of how the money came in.
2. Keep the per-receipt pick (0138 as built) — the owner rejected the position.
3. Pick on Add payment but copy it to the receipt in the browser — the server would trust the browser
   again; rejected for the server-held list.

## Server (0141)

- `payment_requests.payment_method text` (null = not recorded), check: `bdo` / `gcash` / `cash` /
  `cheque`. Trigger `payreq_method_guard`: a saved method never changes; only office accounts set one.
- `ar_paid_via` and `ar_paid_via_options` gain `cheque` (order BDO, GCash, Cash, Cheque).
- `pmar_payment_method(payment)`: the payment's saved method (owner accounts), for the window.
- `pmar_issue_method` / `pmar_reissue_method`: 0138's `pmar_*_paid_via` reading the payment's method;
  `p_method` is used (and saved on the payment) only when none is saved, else ignored. Still never an
  amount; same locks, refusals and AR series.

## Going live

Apply 0141 → publish the web code → void and re-issue AR-202612-003 (the window asks once: BDO);
AR-202612-004 the same if that client paid BDO.
