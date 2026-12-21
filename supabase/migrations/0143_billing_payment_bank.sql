-- 0143 — Bank Transfer, and which bank, on a billing period's payment details.
--
-- Spec: docs/superpowers/specs/2026-12-20-billing-payment-details-design.md (owner, 20 Dec 2026:
--       "not BDO, make it Bank Transfer and theres a selection again what bank transfer").
--
-- 0142's method list had BDO in it. It is now Bank Transfer, GCash, Cash, Cheque, and a bank
-- transfer names its bank (BDO, BPI, Metrobank, or a typed name).
--
--   project_budgets.payment_method  'bdo' becomes 'bank_transfer'; a saved 'bdo' is kept as
--                                   Bank Transfer with the bank BDO
--   project_budgets.payment_bank    null = none; 1-60 characters, only beside 'bank_transfer'
--
-- The row rules and the billingReceipts photo rules are 0142's, unchanged. Project Management's
-- payments (0141) keep their own list: their receipt prints the company's BDO account.
--
-- OUTSIDE THE MONEY MODEL, like 0142: labels on a billing, never an amount.
--
-- Run after 0142. Go live before publishing the web code.

set local lock_timeout = '5s';

alter table project_budgets add column if not exists payment_bank text;

alter table project_budgets drop constraint if exists project_budgets_payment_method_check;
update project_budgets set payment_method = 'bank_transfer', payment_bank = 'BDO' where payment_method = 'bdo';
alter table project_budgets add constraint project_budgets_payment_method_check
  check (payment_method is null or payment_method in ('bank_transfer', 'gcash', 'cash', 'cheque'));

-- coalesce: with no method the comparison would be null, which a check lets through.
alter table project_budgets drop constraint if exists project_budgets_payment_bank_check;
alter table project_budgets add constraint project_budgets_payment_bank_check
  check (payment_bank is null
      or (coalesce(payment_method, '') = 'bank_transfer' and char_length(payment_bank) between 1 and 60));
