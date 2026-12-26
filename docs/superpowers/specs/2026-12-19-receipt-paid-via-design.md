# Acknowledgement Receipts: "Paid via" chosen per receipt (0138)

Date: 19 Dec 2026 · Status: **approved by the owner, 19 Dec 2026** · Plan: `docs/superpowers/plans/2026-12-19-receipt-paid-via.md`

**Superseded on screen (19-21 Dec 2026).** Project Management now takes the method from the payment (0141,
`2026-12-19-payment-method-on-add-payment-design.md`); Project Control from the billing period (0142 / 0146). Nothing is
pre-picked any more. The notes below describe 0138 as first built.

**As built (19 Dec 2026; 0138 applied and verified live the same day, web code not yet published).** Settled differently from this spec:
- The list is loaded only by the windows that pick (Issue, Void and Re-issue, Proof of Payments). Opening a
  receipt already issued needs no list, so old receipts stay viewable before 0138 is applied.
- The SQL tests are a new file, `supabase/tests/br_paid_via.pglite.mjs` (both kinds), plus `--with-0138` runs of
  `br_concurrency.mjs` and `pmar_concurrency.mjs`, not additions to `br_receipts` / `pmar_receipts`.
- The old "payment details on the page" note in the windows is gone (it named Settings).
- Every receipt issued before 0138 (ten live and one voided, by 19 Dec) holds the GCash account exactly, so Void and
  Re-issue pre-picks **GCash** for them. For AR-202612-003, switch it to **BDO** before pressing the button.
- The owner agreed (19 Dec 2026) that the GCash number and name may sit in the repo and served files, which anyone
  can read. 0138 must hold them, because the list is fixed on the server.

## Why

Every Acknowledgement Receipt prints a "Payment Details" block (Payment Via, the account
number, the account name). Today the server copies it from the one account saved in
Acknowledgement Settings (`settings.invoiceDefaults.paymentDetails`), which is **GCash, Cristher
Dacome, 09460074015**. Clients now pay into **BDO 013570037929** (the Billing Request's InstaPay
card), so a BDO payment printed as GCash: receipt **AR-202612-003** (Los Churreros, ₱389,000,
18 Dec 2026). All 9 receipts issued so far show GCash for the same reason.

The owner wants to pick, on each receipt, how the client paid.

## Goals

- When issuing **or** voiding-and-re-issuing a receipt, the owner picks **Paid via** from a
  fixed list. The receipt prints that account and keeps it with the receipt.
- One change covers both receipt kinds. They share one dialog and one printed page
  (`js/billing-receipts.js`):
  - Project Control billing receipts (0114 / 0117 / 0118, `bar_*`)
  - Project Management payment receipts (0116 / 0118, `pmar_*`)
- The **Proof of Payments** printout (Project Control's Overall Billing Acknowledgement) gets the
  same choice. It also prints the Settings account today.

## Non-goals

- No editable list of accounts (owner chose the fixed list, option A). Adding or changing an
  account later is a new migration plus a code change.
- Receipts already issued are not touched. A receipt only changes by void and re-issue, as now.
  AR-202612-003 is fixed **by the owner, after this goes live**: Void and Re-issue with BDO.
- Invoices, labor invoices, quotations and the Billing Request keep what they print today.
  Acknowledgement Settings still sets the business name, TIN and address on receipts, and the
  payment details on invoices.
- The payment's **Reference No.** is not changed. On the ₱389,000 payment it holds our own BDO
  account number, so with BDO picked that number prints twice. Fixing that row is a separate data
  correction, done only on the owner's word.
- No payment method is added to `payment_requests` or billing periods.

## Anti-goals (would be a failure even if it works)

- A receipt whose account the server did not choose from the list. The browser never sends
  account details for a saved receipt.
- Any amount accepted by a new function, or anything that feeds Spent / Earned / Profit,
  an invoice or a payment. Receipts stay **outside the money model**.
- Breaking the live site before the new page is out. 0114–0118's functions stay unchanged.

## Approaches considered

1. **The server holds the list (picked by the owner, 19 Dec 2026).** The browser sends a tag
   (`gcash` / `bdo` / `cash`). The server turns it into the account details, saves them on the
   receipt and refuses any other tag. This matches how the amount already works: the server
   decides what is printed. Cost: changing an account needs a migration.
2. **The browser holds the list.** The browser sends the full details and the server checks
   their shape. An account change is code-only, but the server would save whatever a browser
   sends, which is looser than every other receipt rule. Not picked.
3. **An editable list in Acknowledgement Settings (option B).** Not picked: the owner wants a
   fixed list.

## The list (fixed)

| Tag | Prints | Saved `payment_details` |
|---|---|---|
| `gcash` | Payment Via: GCash · GCash No. 09460074015 · Account Name: Cristher Dacome | `{"method":"gcash","gcashNumber":"09460074015","gcashName":"Cristher Dacome"}` |
| `bdo` | Payment Via: BDO · Bank Transfer No. 013570037929 · Account Name: CRISTHER DACOME | `{"method":"bank","bank":"BDO","accountNo":"013570037929","accountName":"CRISTHER DACOME"}` |
| `cash` | Payment Via: Cash | `{"method":"cash"}` |

The GCash row is the Settings account as it is today. The BDO row is the Billing Request's
`REQUEST_PAY_TO` (bank, number, name as printed on the card). The order on screen is BDO, GCash,
Cash, because BDO is where clients are asked to pay.

## Server (migration `0138_receipt_paid_via.sql`)

Same pattern as 0118: new functions, the old ones left as they are.

- `ar_paid_via(p_key text) returns jsonb`: the table above. Blank or null raises
  `PAID_VIA_REQUIRED`; any other unknown tag raises `PAID_VIA_UNKNOWN`. Internal (revoked from
  everyone).
- `ar_paid_via_options() returns jsonb`: the list for the screen, as
  `[{key, label, details}]` in the order above. Owner accounts only (`bar_company()`). This is the
  browser's only copy of the list, so the screen can never show an account the server would not
  save.
- Project Control: `bar_issue_paid_via(p_period, p_received_from, p_received_by, p_paid_on,
  p_reference, p_description, p_paid_via)` and `bar_reissue_paid_via(p_receipt, p_reason, …same…,
  p_paid_via)`. These are 0118's `bar_*_described` with one change: `payment_details` comes from
  `ar_paid_via(p_paid_via)` instead of `settings`. Same locks, refusals, amount read by the
  server, one AR series.
- Project Management: `pmar_issue_paid_via(p_payment, p_received_from, p_received_by,
  p_description, p_paid_via)` and `pmar_reissue_paid_via(p_receipt, p_reason, p_received_from,
  p_received_by, p_description, p_paid_via)`. Same change to 0118's `pmar_*_described`.
- The tag is checked **before** any lock or write, like the description is today. A bad tag
  never voids the old receipt.
- Grants: execute to `authenticated` on the four issue/re-issue functions and on
  `ar_paid_via_options`. Everything internal revoked.
- No new table or column. The choice is saved in the existing `payment_details` snapshot.

## Screen (`js/billing-receipts.js`, `js/pm-billing-docs.js`)

**Issue window** (both kinds). The note "Payment details on the page: … Change them in
Acknowledgement Settings" is replaced by a required choice:

```
Paid via
┌───────────────────┐ ┌───────────────────┐ ┌──────────┐
│ BDO               │ │ GCash             │ │ Cash     │
│ 013570037929      │ │ 09460074015       │ │          │
└───────────────────┘ └───────────────────┘ └──────────┘
```

- **Nothing is picked at first.** Issuing without a pick shows "Choose how the client paid." (my
  call: a default is how AR-202612-003 went wrong).
- **Void and Re-issue window:** the same choice, pre-picked with the old receipt's account when
  it matches a list entry exactly. Otherwise nothing is picked.
- **Proof of Payments window:** the same choice, required, used only for that printout and
  never saved (the printout itself is not saved).
- The options come from `ar_paid_via_options()`, fetched when the window opens. If it fails
  (0138 not applied yet), the window says the receipt can't be issued yet and nothing is called.
- The printed page: `paymentLines` learns `method: 'cash'` → one row, "Payment Via: Cash". Gcash
  and bank print as today.
- Calls: Project Control uses `bar_issue_paid_via` / `bar_reissue_paid_via`; Project Management
  uses `pmar_issue_paid_via` / `pmar_reissue_paid_via`. Only `js/billing-receipts.js` calls
  `bar_*` and `ar_*`, and only `js/pm-billing-docs.js` calls `pmar_*`. `ar_paid_via_options` is
  called from `js/billing-receipts.js` for both.
- The new error codes get plain messages in `MESSAGES` and the refusal pattern.
- Owner accounts only, as now. Staff never see receipts.

## Docs and tests

- `CLAUDE.md`: one line in each of the 0114 and 0116 receipt bullets ("since 0138 the owner picks
  Paid via from a fixed server list; Settings' payment details no longer reach receipts").
- `docs/DATABASE_SCHEMA.md` (both receipt sections), `supabase/migrations/README.md`.
- `tests/billing-receipts.test.js`, `tests/pm-billing-docs.test.js`: pick required, re-issue
  pre-pick, the new function names called, Cash prints one row, Proof of Payments uses the pick.
- `supabase/tests/br_receipts.pglite.mjs`, `pmar_receipts.pglite.mjs`: each tag saves its
  details, an unknown or blank tag is refused before anything is written (the old receipt stays
  live), the amount is still the server's, options are owner-only.
- `npm test` green. The money suite must stay untouched (nothing here is money code).

## Left to the builder

Whether the new functions copy 0118's bodies or share one internal helper (the old functions
must stay byte-for-byte as they are); the exact CSS for the three choice buttons (follow the
`br-dlg` look); test names.

## Going live (owner's steps, in order)

1. Apply 0138 (check it is live before step 2).
2. Publish the web code.
3. Void AR-202612-003 with a reason and re-issue it with **BDO**. It becomes the next number in
   the AR series.
