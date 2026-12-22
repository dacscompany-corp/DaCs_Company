# Payment details on billing periods (0142)

Date: 20 Dec 2026 · Status: **built; 0142 and 0143 live 20 Dec 2026, web code not published yet** · Asked by the owner, 20 Dec 2026: "add both new
billing and edit a payment method, Reference Number, and Upload receipt".

## What it does

Project Control → Billing Periods. **Add billing period** and **Edit billing period** both get, under the amount:

- **Payment method**: Bank Transfer, GCash, Cash, Cheque. Nothing picked at first; **Clear** takes a pick away.
  (First built with BDO in place of Bank Transfer; the owner changed it the same day.)
- **Which bank?** opens under Bank Transfer: BDO, BPI, Metrobank or **Other bank** (typed), the same banks as
  Add Expense. It is needed once Bank Transfer is picked: half an answer is most likely a slip.
- **Reference number**: up to 100 characters.
- **Receipt photo**: one photo or screenshot, with Replace and Remove.

The billing's card then shows "Paid via Bank Transfer (BDO) · Ref. 123" and **View receipt**.

## My calls (stated to the owner)

- **All three are optional.** Billings already on record have none, and requiring them would block editing those.
- **They can be changed in Edit**, unlike 0141's locked method on a Project Management payment: the owner asked
  for them in the Edit window.
- **Owner accounts only.** They are saved on `project_budgets`, beside the amount they describe, and a receipt
  photo shows that amount, which staff never see. The photo folder `billingReceipts/` is closed to staff too.
- **Cover Expenses asks for none**: no client paid. Switching a billing to Cover leaves what was saved, hidden.
- The photo is uploaded first; if that fails, nothing is saved. Only changed fields are sent, so a billing saved
  without them works the same before and after 0142.
- Replacing or removing a photo leaves the old file in storage (files are not deleted from the screens).
- **Same reference twice (added 21 Dec 2026, owner).** A reference number typed in Add or Edit that another billing
  of the same project already holds stops the save, naming that billing, before the photo is uploaded. Spaces and
  letter case are ignored; another project's billings and Cover periods do not count; a reference saved before is
  not re-checked. It replaced "one progress billing a month" (De Leon's October ₱190,000 was being entered a second
  time), so a month may now hold two progress billings. A billing saved with no reference is not checked.

## Not included

The Acknowledgement Receipt and Billing Request do **not** read these details. Receipts still print Settings'
account and ask for their own reference (owner decision, 19 Dec 2026). **Proof of Payments does** (owner, 20 Dec
2026): the method, bank and reference print under each billing, never the photo. **Outside the money model**:
labels only, never an amount, and nothing here feeds Spent / Earned / Profit.

## Server (0142)

`project_budgets.payment_method` / `payment_reference` / `payment_receipt_path`, each with a check constraint (the
path must be this account's own `billingReceipts/<owner>/<yyyy-mm>/<uuid>.jpg`). The table's row rules are unchanged:
the owner account writes, the project's client may read their own row but never open the photo. The three storage
rules are 0130's text plus the `billingReceipts` lines.

**0143** adds `payment_bank` and turns the method `bdo` into `bank_transfer`. The bank is allowed only beside
`bank_transfer`; the database checks the pair on the row a save sends, so the web sends both when the bank changes.
Project Management's Add payment (0141) keeps BDO: its receipt prints the company's BDO account.

Tests: `tests/billing-payment-details.test.js`, `supabase/tests/billing_payment_details.pglite.mjs`,
`tests/storage-access.test.js`, `tests/billing-allocation.test.js` (the card).

## Going live

0142 and 0143 applied 20 Dec 2026 → publish the web code. Without 0143, saving a billing with Bank Transfer is
refused with "needs database update 0143"; everything else still saves.
