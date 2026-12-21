# Receipt "Paid via" (0138) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When the owner issues or re-issues an Acknowledgement Receipt (Project Control or Project Management), or opens Proof of Payments, they pick **Paid via** from a fixed server list (BDO, GCash, Cash), and that account prints.

**Architecture:** Migration 0138 adds a server-held list (`ar_paid_via`, `ar_paid_via_options`) and four new issue/re-issue functions. These are 0118's `*_described` with `payment_details` taken from the list instead of `settings`. The shared dialog in `js/billing-receipts.js` fetches the list, shows a required three-way choice and sends only the tag. `js/pm-billing-docs.js` routes Project Management's calls to the new `pmar_*_paid_via`. 0114–0118's functions stay byte-for-byte unchanged.

**Tech Stack:** Supabase Postgres (plpgsql, security definer), plain browser JS (no build), Node test scripts (`npm test`), PGlite + embedded-postgres SQL tests (`npm run test:sql`).

**Spec:** `docs/superpowers/specs/2026-12-19-receipt-paid-via-design.md`

## Global Constraints

- The list, in this order, exactly:
  - `bdo` → label `BDO`, details `{"method":"bank","bank":"BDO","accountNo":"013570037929","accountName":"CRISTHER DACOME"}`
  - `gcash` → label `GCash`, details `{"method":"gcash","gcashNumber":"09460074015","gcashName":"Cristher Dacome"}`
  - `cash` → label `Cash`, details `{"method":"cash"}`
- Tags are exact (`btrim` only, no case folding). Blank or null → `PAID_VIA_REQUIRED`; anything else not listed → `PAID_VIA_UNKNOWN`.
- No new function accepts an amount. The amount is still read by the server.
- 0138 must not `create or replace` any function defined in 0114, 0116, 0117 or 0118.
- Owner accounts only (`bar_company()`). Staff, workers and clients get nothing.
- Receipts stay outside the money model: no `expenses`, payments, invoices, Spent / Earned / Profit.
- Screen copy: `Paid via` (field label), `Choose how the client paid.` (nothing picked),
  `That payment account is not on the list. Please refresh and choose again.` (unknown tag),
  `Choosing Paid via needs database update 0138 applied first.` (function missing).
- **Do not commit.** The owner commits by hand. Leave all changes in the working tree.
- Never apply 0138 to the live database as part of this plan. Going live is the owner's separate step.
- Never edit repo files with PowerShell `Get-Content`/`Set-Content` (it garbles ₱ and adds a BOM). Use the Edit tool.

## Review Focus

1. **Pressing Issue twice with different picks.** The second press returns the receipt already issued, with the first pick's account. It never makes a second receipt. → Task 1 test.
2. **Postgres re-orders JSON keys.** A saved `payment_details` comes back as `{"bank":…,"method":…}`. Re-issue's pre-pick must compare by content, not key order. → Task 2 test.
3. **The list can't load** (0138 not applied, offline, signed out). The window says why and sends nothing. A failed load is not cached, so the next try asks again. → Task 2 test.
4. **A Cash receipt with a reference** prints "Payment Via: Cash" plus the Reference No. row, and no empty GCash or bank rows. → Task 2 test.
5. **A bad tag on Void and Re-issue** must not void the old receipt. → Task 1 test.

---

### Task 1: Server list and paid-via functions (migration 0138)

**Files:**
- Create: `supabase/migrations/0138_receipt_paid_via.sql`
- Create: `supabase/tests/br_paid_via.pglite.mjs` (copy the harness of `supabase/tests/br_description.pglite.mjs`: `fresh()` runs `PMAR_SETUP`, then M114, M116, M117, M118, M138, then `seed`, `seedReceipts`, `seedPm`)
- Modify: `supabase/tests/br_concurrency.mjs`, `supabase/tests/pmar_concurrency.mjs` (add `--with-0138`; it implies `--with-0118`)
- Modify: `package.json` `test:sql`: append `&& node supabase/tests/br_paid_via.pglite.mjs && node supabase/tests/br_concurrency.mjs --with-0138 && node supabase/tests/pmar_concurrency.mjs --with-0138`
- Modify: `supabase/migrations/README.md` (0138 row), `docs/DATABASE_SCHEMA.md` (both receipt sections: "since 0138 `payment_details` is the owner's Paid via pick from `ar_paid_via`"), `CLAUDE.md` (one sentence in the 0114 bullet and one in the 0116 bullet: "Since 0138 the owner picks **Paid via** (BDO / GCash / Cash) from a fixed server list (`ar_paid_via`); Settings' payment details no longer reach receipts. Only `js/billing-receipts.js` calls `ar_*`.")

**Interfaces:**
- Produces (SQL):
  - `ar_paid_via(p_key text) returns jsonb`: immutable, internal (revoked from public, anon, authenticated)
  - `ar_paid_via_options() returns jsonb`: `security definer`, `set search_path = public, pg_temp`, calls `bar_company()` first. Returns `[{"key":"bdo","label":"BDO","details":{…}}, {"key":"gcash",…}, {"key":"cash",…}]`
  - `bar_issue_paid_via(p_period uuid, p_received_from text, p_received_by text, p_paid_on date, p_reference text, p_description text, p_paid_via text) returns jsonb`
  - `bar_reissue_paid_via(p_receipt uuid, p_reason text, p_received_from text, p_received_by text, p_paid_on date, p_reference text, p_description text, p_paid_via text) returns jsonb`
  - `pmar_issue_paid_via(p_payment uuid, p_received_from text, p_received_by text, p_description text, p_paid_via text) returns jsonb`
  - `pmar_reissue_paid_via(p_receipt uuid, p_reason text, p_received_from text, p_received_by text, p_description text, p_paid_via text) returns jsonb`
  - Internal: `bar_new_paid_via_receipt(p_company uuid, p_period uuid, p_from text, p_by text, p_paid_on date, p_reference text, p_description text, p_paid_via text) returns billing_receipts`, `pmar_new_paid_via_receipt(p_company uuid, p_payment uuid, p_from text, p_by text, p_description text, p_paid_via text) returns pm_billing_receipts`

- [ ] **Step 1: Write the failing tests** in `br_paid_via.pglite.mjs`. Helpers mirror `br_description`'s `pcIssue` / `pmIssue` with a trailing `p_paid_via`. Constants: `BDO`, `GCASH`, `CASH` = the Global Constraints details.

```js
await test('each tag saves its own account (Project Control)', ...)   // fresh db per tag on P.BILL3
  // eq(r.payment_details, BDO) / GCASH / CASH; Number(r.amount) === 159000
await test('each tag saves its own account (Project Management)', ...) // PAY.V1: payment_details BDO; amount 389000
await test('Settings no longer reach the new receipts', ...)           // seed settings is 'Sample Bank'; pcIssue 'gcash' → GCASH, never 'Sample Bank'
await test('blank and unknown tags are refused', ...)
  // pcIssue tag '' and null → 'PAID_VIA_REQUIRED'; 'paypal' and 'BDO' → 'PAID_VIA_UNKNOWN'; same for pmIssue
await test('pressing again with another pick returns the receipt already issued', ...)  // Review Focus 1
  // a = pcIssue('bdo'); b = pcIssue('gcash'); eq(b.id, a.id); eq(b.payment_details, BDO)
await test('a bad tag on re-issue leaves the old receipt live', ...)    // Review Focus 5, both kinds
  // a = pcIssue('gcash'); err(pcReissue(a.id, 'x')) includes 'PAID_VIA_UNKNOWN';
  // admin: billing_receipts where id=a.id → voided_at null; one live receipt
await test('re-issue takes the new pick; the old receipt keeps its own', ...)
  // a = pmIssue('gcash'); r = pmReissue(a.id, 'bdo'); eq(r.payment_details, BDO); old row payment_details still GCASH and voided
await test('the options list: owner only, fixed order', ...)
  // owner: select ar_paid_via_options() → keys ['bdo','gcash','cash'], labels ['BDO','GCash','Cash'], details as constants
  // as I.STAFF → 'OWNER_ONLY'
await test('there is no way to pass an amount', ...)
  // pg_get_function_identity_arguments of the four public functions equal the Interfaces signatures above
await test('who may call what', ...)
  // authenticated: execute on the four + ar_paid_via_options = true; anon = false;
  // authenticated on ar_paid_via(text), bar_new_paid_via_receipt(...), pmar_new_paid_via_receipt(...) = false
await test('0114–0118 are left as they were', ...)
  // M138 text contains none of: 'function bar_issue(', 'bar_reissue(', 'bar_issue_with_payment', 'bar_reissue_with_payment',
  //   'bar_issue_described', 'bar_reissue_described', 'pmar_issue(', 'pmar_reissue(', 'pmar_issue_described', 'pmar_reissue_described',
  //   'bar_new_receipt', 'bar_new_paid_receipt', 'bar_new_described_receipt', 'pmar_new_receipt', 'pmar_new_described_receipt', 'bar_state', 'pmar_state'
  // and bar_issue_described still saves the settings account ('Sample Bank')
await test('one AR series across both kinds', ...)  // PC then PM → AR-<ym>-001, AR-<ym>-002
```

- [ ] **Step 2: Run it to see it fail**

Run: `node supabase/tests/br_paid_via.pglite.mjs`
Expected: FAIL. It can't read `0138_receipt_paid_via.sql` (ENOENT).

- [ ] **Step 3: Write `0138_receipt_paid_via.sql`**

Header comment in the style of 0118: what it does, spec path, "OUTSIDE THE MONEY MODEL", "0114–0118 left unchanged", "only js/billing-receipts.js calls bar_* and ar_*; only js/pm-billing-docs.js calls pmar_*". Start with `set local lock_timeout = '5s';`.
- `ar_paid_via`: a `case` on `btrim(p_key)` returning the three `jsonb_build_object`s. Raise `PAID_VIA_REQUIRED` / `PAID_VIA_UNKNOWN` with `errcode = 'P0001'`.
- The two `*_new_paid_via_receipt` are copies of 0118's `bar_new_described_receipt` / `pmar_new_described_receipt` with one change: `payment_details` = `ar_paid_via(p_paid_via)` (settings are still read for `business`).
- The four public functions are copies of 0118's `*_issue_described` / `*_reissue_described` with `perform ar_paid_via(p_paid_via);` added beside the other early checks (before any lock or write) and the new internal function called.
- Grants: same block shape as 0118 §4.

- [ ] **Step 4: Run the tests and see them pass**

Run: `node supabase/tests/br_paid_via.pglite.mjs`
Expected: `N passed, 0 failed`

- [ ] **Step 5: Add `--with-0138` to both concurrency scripts**

`WITH138 = process.argv.includes('--with-0138')`; `WITH118 = WITH138 || …`; load M138 after M118. ISSUE/REISSUE strings become `bar_issue_paid_via($1, 'MH', 'Ana', ${PAID}, 'Typed line', 'bdo')`, `bar_reissue_paid_via($1, 'changed', 'MH', 'Ana', ${PAID}, 'Typed line', 'bdo')`, `pmar_issue_paid_via($1, 'Sample Client', 'Ana', 'Typed line', 'bdo')` and `pmar_reissue_paid_via($1, 'changed', 'Sample Client', 'Ana', 'Typed line', 'bdo')`. Title line gains `' + 0138'`.

Run: `node supabase/tests/br_concurrency.mjs --with-0138 && node supabase/tests/pmar_concurrency.mjs --with-0138`
Expected: both end with 0 failed.

- [ ] **Step 6: Docs and `test:sql`.** Edit `package.json`, README, DATABASE_SCHEMA, CLAUDE.md as listed. Then run `npm run test:sql`.
Expected: exits 0.

- [ ] **Step 7: Leave uncommitted.**

---

### Task 2: The shared receipt window (`js/billing-receipts.js`)

**Files:**
- Modify: `js/billing-receipts.js`: `paymentLines` (~line 50), `MESSAGES` / `refusalText` (~396–429), `actions` (~454–496), dialogs (~535–776), exports (~910)
- Modify: `css/billing-periods.css`: a `.br-via` group of three choice cards in the `br-dlg` look (stacked on a phone)
- Test: `tests/billing-receipts.test.js`

**Interfaces:**
- Consumes: Task 1's `ar_paid_via_options`, `bar_issue_paid_via`, `bar_reissue_paid_via`, and the option shape `{key, label, details}`.
- Produces (exported on `BillingReceipts`, used by Task 3):
  - `paidViaOptions(): Promise<Array<{key,label,details}>>`: `rpc('ar_paid_via_options', {})`, cached after the first success only
  - `paidViaFieldHTML(options, selectedKey): string`: radios `name="brVia"`, `value=<key>`, `id="brVia-<key>"`, a `checked` attribute only on `selectedKey`. Each shows the label, then `details.accountNo || details.gcashNumber || ''`. The legend reads `Paid via`. Everything is escaped.
  - `paidViaKeyFor(details, options): string`: the key whose details hold the same keys and values (order ignored), else `''`
  - `checkPaidVia(key, options): {key} | {error}`: `{error: 'Choose how the client paid.'}` unless `key` is one of the options' keys
  - `actions.issue(popup, periodId, from, by, payment, description, paidVia)` and `actions.reissue(popup, receiptId, reason, from, by, payment, description, paidVia)`. When `paidVia !== undefined`, they call `bar_issue_paid_via` / `bar_reissue_paid_via` with all their 0118 arguments plus `p_paid_via`. Otherwise they behave as today.
  - `actions.overall(popup, state, from, by, payment)` and `overallHTML(state, from, by, dateKey, payment)`. When `payment === undefined`, `state.payment_details` is used, as today.
  - `openReceiptDialog(state, plan, ops)`: now awaits `paidViaOptions()`. If that fails, it shows `messageDialog('Acknowledgement Receipt', '', <refusal text>)` and returns. Ops' `issue` / `reissue` receive the picked key as their 7th / 8th argument.

- [ ] **Step 1: Write the failing tests** (`OPTIONS` = the three Global Constraints entries)

```js
test('Cash prints one line, and a reference still prints', () => {          // Review Focus 4
  const html = api.receiptHTML({ ...RECEIPT, payment_details: { method: 'cash' }, billing_label: 'Payment received (Dec 17, 2026) · Ref. X-1' });
  assert(html.includes('Payment Via') && html.includes('Cash') && html.includes('X-1'));
  assert(!html.includes('GCash No.') && !html.includes('Bank Transfer No.'));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(api.paymentLines({ method: 'cash' }))), [['Payment Via', 'Cash']]);
});
test('the BDO pick prints as BDO with its number and name', () => {
  const html = api.receiptHTML({ ...RECEIPT, payment_details: OPTIONS[0].details });
  for (const t of ['BDO', '013570037929', 'CRISTHER DACOME']) assert(html.includes(t), t);
});
test('issuing with a pick uses 0138, still never an amount', async () => {
  // h.api.actions.issue(h.popup, 'p1', 'MH', 'Ana', { paidOn: '2026-12-17', reference: '' }, 'Line', 'bdo')
  // calls == [['bar_issue_paid_via', { p_period:'p1', p_received_from:'MH', p_received_by:'Ana', p_paid_on:'2026-12-17', p_reference:'', p_description:'Line', p_paid_via:'bdo' }]]
});
test('re-issuing with a pick uses 0138', async () => { /* bar_reissue_paid_via with p_receipt, p_reason, …, p_paid_via:'gcash' */ });
test('the list is asked for once; a failed ask is asked again', async () => {   // Review Focus 3
  // respond: first ar_paid_via_options → error PGRST202 'Could not find the function public.ar_paid_via_options'
  // await assert.rejects(api.paidViaOptions(), /0138/); then success → OPTIONS; then a third call makes no new rpc
});
test('the choice: three options, none picked unless asked, escaped', () => {
  const html = api.paidViaFieldHTML(OPTIONS, '');
  assert(html.includes('Paid via') && (html.match(/name="brVia"/g) || []).length === 3 && !html.includes('checked'));
  assert(/value="gcash"[^>]*checked/.test(api.paidViaFieldHTML(OPTIONS, 'gcash')));
  assert(!api.paidViaFieldHTML([{ key: 'x', label: '<b>', details: { method: 'cash' } }], '').includes('<b>'));
});
test('re-issue pre-picks the old account whatever the key order', () => {      // Review Focus 2
  assert.strictEqual(api.paidViaKeyFor({ bank: 'BDO', method: 'bank', accountName: 'CRISTHER DACOME', accountNo: '013570037929' }, OPTIONS), 'bdo');
  assert.strictEqual(api.paidViaKeyFor({ gcashName: 'Cristher Dacome', method: 'gcash', gcashNumber: '09460074015' }, OPTIONS), 'gcash');
  assert.strictEqual(api.paidViaKeyFor(RECEIPT.payment_details, OPTIONS), '');   // Security Bank with a branch: no pick
});
test('nothing picked is refused with plain words', () => {
  assert.deepStrictEqual({ ...api.checkPaidVia('', OPTIONS) }, { error: 'Choose how the client paid.' });
  assert.deepStrictEqual({ ...api.checkPaidVia('paypal', OPTIONS) }, { error: 'Choose how the client paid.' });
  assert.deepStrictEqual({ ...api.checkPaidVia('cash', OPTIONS) }, { key: 'cash' });
});
test('the server\'s refusals read plainly', () => {
  assert.strictEqual(api.refusalText({ message: 'PAID_VIA_REQUIRED' }), 'Choose how the client paid.');
  assert.strictEqual(api.refusalText({ message: 'PAID_VIA_UNKNOWN' }), 'That payment account is not on the list. Please refresh and choose again.');
  assert(/0138/.test(api.refusalText({ code: 'PGRST202', message: 'Could not find the function public.bar_issue_paid_via' })));
});
test('Proof of Payments prints the pick, not Settings', async () => {
  // h.api.actions.overall(h.popup, STATE, 'MH', 'Ana', OPTIONS[0].details) → popup html includes '013570037929', not '0917'
});
test('the windows send the pick and no longer point at Acknowledgement Settings', () => {
  assert(!/Change them in Acknowledgement Settings/.test(source));
  assert(/paidViaKeyFor\(plan\.live\.payment_details/.test(source), 're-issue pre-picks');
});
```

Update the existing test `payment details follow the saved settings` so it still passes unchanged: `overallHTML` without a 5th argument keeps using `state.payment_details`.

- [ ] **Step 2: Run them to see them fail**

Run: `node tests/billing-receipts.test.js`
Expected: FAIL on the first new test (`paymentLines` has no Cash branch).

- [ ] **Step 3: Implement** the Produces list:
  - `paymentLines` gains `if (p.method === 'cash') return [['Payment Via', 'Cash']];` and `paymentSummary` returns `'Cash'` for it.
  - Add `PAID_VIA_REQUIRED` / `PAID_VIA_UNKNOWN` to `MESSAGES` and to the refusal regex. Add `/_paid_via\b|ar_paid_via/` → the 0138 sentence, placed before the 0118 check.
  - In `issueDialog`, `reissueDialog` and `openOverall`, replace `paymentNote(state)` with `paidViaFieldHTML(options, …)`. Nothing is picked in issue and Overall; re-issue uses `paidViaKeyFor(plan.live.payment_details, options)`. Read the pick with `checkPaidVia` before the window opens (an error goes through `showErr`). Delete the now-unused `paymentNote`.
  - `openOverall` also awaits `paidViaOptions()` and passes the picked option's `details` to `actions.overall`. `PC_OPS.issue` / `reissue` pass the key straight through.

- [ ] **Step 4: Run them to see them pass**

Run: `node tests/billing-receipts.test.js && node --check js/billing-receipts.js`
Expected: all ok, no syntax error.

- [ ] **Step 5: Leave uncommitted.**

---

### Task 3: Project Management receipts (`js/pm-billing-docs.js`)

**Files:**
- Modify: `js/pm-billing-docs.js`: `refusalText` (~195), `actions.issue` / `actions.reissue` (~225–244)
- Test: `tests/pm-billing-docs.test.js`

**Interfaces:**
- Consumes: Task 1's `pmar_issue_paid_via` / `pmar_reissue_paid_via`. Task 2's `openReceiptDialog` passes the key as the 7th argument (issue) or 8th argument (re-issue) of `OPS.issue` / `OPS.reissue`.
- Produces: `actions.issue(popup, paymentId, from, by, _payment, description, paidVia)` and `actions.reissue(popup, receiptId, reason, from, by, _payment, description, paidVia)`. When `paidVia !== undefined` they call `pmar_issue_paid_via` with `{p_payment, p_received_from, p_received_by, p_description, p_paid_via}` / `pmar_reissue_paid_via` with `{p_receipt, p_reason, p_received_from, p_received_by, p_description, p_paid_via}`. Otherwise they behave as today.

- [ ] **Step 1: Write the failing tests**

```js
test('issue and reissue with a pick use 0138, still never an amount', async () => {
  const h = harness('owner', () => ({ data: RECEIPT, error: null }));
  await h.api.actions.issue(popup(), 'v1', 'Julienne Camba', 'Ana', undefined, 'Line', 'bdo');
  await h.api.actions.reissue(popup(), 'r1', 'Wrong account', 'Julienne Camba', 'Ana', undefined, 'Line', 'bdo');
  same(h.calls, [
    ['pmar_issue_paid_via', { p_payment: 'v1', p_received_from: 'Julienne Camba', p_received_by: 'Ana', p_description: 'Line', p_paid_via: 'bdo' }],
    ['pmar_reissue_paid_via', { p_receipt: 'r1', p_reason: 'Wrong account', p_received_from: 'Julienne Camba', p_received_by: 'Ana', p_description: 'Line', p_paid_via: 'bdo' }]]);
});
test('a database without 0138 says 0138, not 0116', () => {
  assert(/0138/.test(api.refusalText({ code: 'PGRST202', message: 'Could not find the function public.pmar_issue_paid_via' })));
});
test('only js/pm-billing-docs.js calls pmar_*; only js/billing-receipts.js calls ar_*', () => {
  // grep every js/*.js except these two: none contains /\bpmar_[a-z_]+/ or /\bar_paid_via/
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `node tests/pm-billing-docs.test.js`
Expected: FAIL. The first test's calls show `pmar_issue_described`.

- [ ] **Step 3: Implement.** Add the `paidVia` branch to both actions. In `refusalText`, change `/_described\b/` to `/_described\b|_paid_via\b/`. It must stay **before** the `pmar_` → `NEEDS_0116` line, or `pmar_issue_paid_via` would be reported as 0116.

- [ ] **Step 4: Run them to see them pass**

Run: `node tests/pm-billing-docs.test.js && node --check js/pm-billing-docs.js`
Expected: all ok.

- [ ] **Step 5: Leave uncommitted.**

---

### Task 4: Whole check

- [ ] **Step 1:** Run `npm test`. Expected: exit 0. The money suite is unchanged, since no money file is touched.
- [ ] **Step 2:** Run `npm run test:sql`. Expected: exit 0.
- [ ] **Step 3:** Add a short "As built" note under the spec's status line, listing anything the build settled differently from the spec (or "none").
- [ ] **Step 4:** Report what is ready, and that 0138 is **not applied**. The going-live order is the spec's last section (apply 0138 and check it is live → publish → void and re-issue AR-202612-003 with BDO). A browser check needs 0138 live, because issuing on the live database uses a real AR number, so it waits for the owner's go-ahead.
