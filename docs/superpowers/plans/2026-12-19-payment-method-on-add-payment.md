# Payment method on Add payment (0141) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** How a client paid is chosen once on Project Management's Add payment form and printed by the receipt; Project Control receipts go back to Settings' account.

**Architecture:** New nullable column `payment_requests.payment_method` (tags from 0138's server list plus `cheque`), guarded by a trigger. New `pmar_issue_method` / `pmar_reissue_method` read the payment's method (saving a one-time pick when none is saved) and reuse 0138's `pmar_new_paid_via_receipt`. The shared receipt window in `js/billing-receipts.js` shows Paid via only when the caller's ops ask for it (Project Management); Project Control's ops don't, so it behaves as before 0138.

**Tech Stack:** Plain JS, no build; Supabase Postgres plpgsql; Node vm tests (`npm test`), PGlite tests (`npm run test:sql`).

**Spec:** `docs/superpowers/specs/2026-12-19-payment-method-on-add-payment-design.md`

## Global Constraints

- Tags exactly `bdo`, `gcash`, `cash`, `cheque`; labels `BDO`, `GCash`, `Cash`, `Cheque`; order BDO, GCash, Cash, Cheque.
- Copy: `Payment method`, `Choose how the client paid.`, `Reference / Cheque no. (optional)`, `Paid via`, `Saved on this payment, so you won't be asked again.`, `Recording the payment method needs database update 0141 applied first.`
- Server errors: `PAYMENT_METHOD_LOCKED`, `PAYMENT_METHOD_OFFICE_ONLY`; 0138's `PAID_VIA_REQUIRED` / `PAID_VIA_UNKNOWN` for a missing / bad one-time pick.
- No function accepts an amount. 0114–0138's functions are not redefined except `ar_paid_via` and `ar_paid_via_options` (gain `cheque`).
- No commits (the owner commits by hand). Never apply 0141 live without the owner's go-ahead. Never PowerShell Get-Content/Set-Content on repo files.

## Review Focus

1. A website payment (no method) issued twice in two tabs with different picks: one receipt, one saved method, the first.
2. A payment that already has a method: a one-time pick sent by a stale window is ignored, never overwrites.
3. Void and Re-issue of AR-202612-003 (payment has no method): asks once, saves BDO on the payment, old receipt void with reason; a refusal leaves the old receipt live and the payment's method empty.
4. Project Control: issue / re-issue / Proof of Payments call no `ar_*` / `*_paid_via` function and print Settings' account, exactly as before 0138.
5. Add payment with no method chosen: nothing is uploaded or saved.

---

### Task 1: Database update 0141

**Files:** Create `supabase/migrations/0141_payment_method.sql`, `supabase/tests/pm_payment_method.pglite.mjs`; modify `supabase/tests/pmar_concurrency.mjs` (`--with-0141`), `package.json` (`test:sql`), `supabase/migrations/README.md`, `docs/DATABASE_SCHEMA.md`.

**Produces:** column `payment_requests.payment_method`; `payreq_method_guard()` + trigger; `ar_paid_via` / `ar_paid_via_options` with cheque; `pmar_payment_method(p_payment uuid) returns text`; internal `pmar_resolve_method(p_payment uuid, p_method text) returns text`; `pmar_issue_method(p_payment uuid, p_received_from text, p_received_by text, p_description text, p_method text) returns jsonb`; `pmar_reissue_method(p_receipt uuid, p_reason text, p_received_from text, p_received_by text, p_description text, p_method text) returns jsonb`.

- [ ] Write `pm_payment_method.pglite.mjs` (0114, 0116, 0117, 0118, 0138, 0141 verbatim over `pmar_base.mjs`): stored method prints (bdo / gcash / cash / cheque details); a stale pick is ignored when one is saved; no method + pick saves it and prints it; no method + blank / bad pick → PAID_VIA_REQUIRED / UNKNOWN, nothing written; pressing again returns the same receipt; re-issue with no method saves the pick, old void; a refused re-issue leaves the old live and the method empty; `pmar_payment_method` returns the saved tag, owner only; trigger: a saved method can't change (LOCKED), no-JWT write refused (OFFICE_ONLY), staff may set one on insert; options list four in order; grants; 0141 redefines no 0114–0138 function but `ar_paid_via` / `ar_paid_via_options`.
- [ ] Run it: FAIL (no 0141). Write 0141. Run: all pass. Add `--with-0141` to `pmar_concurrency.mjs` (races on `pmar_issue_method`), pass. Add both to `test:sql`.

### Task 2: Add payment form and Payment list

**Files:** `admin.html` (Add payment modal; `?v=` bumps), `js/pm-admin.js` (`pmOpenAddPaymentModal`, `pmSaveManualPayment`, Payment table), `css/pm-admin.css`, `tests/pm-payment-section.test.js`.

**Produces:** radios `name="pmAddPayMethod"` values the four tags, error `err-pmAddPayMethod`; `paymentMethod` saved on the row; Payment list shows the label.

- [ ] Tests first: the modal has the four choices in order, none checked, the new Reference label; saving with none picked shows `Choose how the client paid.` and adds nothing (no upload); a pick saves `paymentMethod: 'bdo'`; opening the modal clears the pick; the table shows `BDO` for a row with `paymentMethod: 'bdo'` and nothing for none. RED, then implement, GREEN.

### Task 3: Receipt window

**Files:** `js/billing-receipts.js`, `js/pm-billing-docs.js`, `css/billing-periods.css`, `tests/billing-receipts.test.js`, `tests/pm-billing-docs.test.js`.

**Consumes:** Task 1's functions. **Produces:** `ops.paidVia = { method(plan) → Promise<tag|''> }` on PM's OPS only; `paymentLines` cheque branch; PM `actions.issue/reissue(..., description, paidVia)` → `pmar_issue_method` / `pmar_reissue_method` with `p_method` (tag or null).

- [ ] Tests first: PC issue / re-issue / Proof of Payments load no list and call `bar_issue_described` / `bar_reissue_described` / `bar_set_parties` (as before 0138), and the Settings note is back; cheque prints one line; PM with a saved method shows "Paid via BDO" and sends `p_method: null`; PM with none shows the four-way pick, nothing pre-picked, and sends the tag; PGRST202 for `pmar_issue_method` / `pmar_payment_method` → the 0141 sentence. RED, implement, GREEN.

### Task 4: Docs and whole check

- [ ] CLAUDE.md (0114 and 0116 bullets), the 0138 spec's As built note, memory. `npm test` exit 0; `npm run test:sql` exit 0. Fresh whole-change review. Report: 0141 not applied; going-live order from the spec.
