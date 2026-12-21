-- 0142 — Payment details on Project Control's billing periods.
--
-- Spec: docs/superpowers/specs/2026-12-20-billing-payment-details-design.md (owner, 20 Dec 2026:
--       "add both new billing and edit a payment method, Reference Number, and Upload receipt").
--
-- How the client paid a billing: the method (0141's list), its reference number and a photo of
-- the receipt. They are saved beside the amount they describe, on project_budgets, so they
-- follow its rules: the owner account reads and writes them, staff never see them, and the
-- project's own client may read their row (never the photo).
--
--   project_budgets.payment_method        null = not recorded; else bdo / gcash / cash / cheque
--   project_budgets.payment_reference     null = none; up to 100 characters
--   project_budgets.payment_receipt_path  null = none; billingReceipts/<owner>/<yyyy-mm>/<uuid>.jpg
--   billingReceipts/ (storage)            that owner account only: staff, clients and other
--                                         companies never; a photo is never overwritten
--
-- The three storage rules are 0130's text plus the billingReceipts lines, nothing else.
--
-- OUTSIDE THE MONEY MODEL. These are labels on a billing: nothing here writes an amount, expense,
-- invoice or payment, or feeds Spent / Earned / Profit, and no receipt (AR) function reads them.
--
-- Run after 0130 (it does not need 0136-0141). Go live before publishing the web code.

set local lock_timeout = '5s';

-- ════ 1. The three columns ═══════════════════════════════

alter table project_budgets add column if not exists payment_method text;
alter table project_budgets add column if not exists payment_reference text;
alter table project_budgets add column if not exists payment_receipt_path text;

alter table project_budgets drop constraint if exists project_budgets_payment_method_check;
alter table project_budgets add constraint project_budgets_payment_method_check
  check (payment_method is null or payment_method in ('bdo', 'gcash', 'cash', 'cheque'));

alter table project_budgets drop constraint if exists project_budgets_payment_reference_check;
alter table project_budgets add constraint project_budgets_payment_reference_check
  check (payment_reference is null or char_length(payment_reference) between 1 and 100);

-- Only a file of this account, in this folder: never a web address or another company's photo.
alter table project_budgets drop constraint if exists project_budgets_payment_receipt_path_check;
alter table project_budgets add constraint project_budgets_payment_receipt_path_check
  check (payment_receipt_path is null
      or payment_receipt_path ~ ('^billingReceipts/' || owner_id::text || '/[0-9]{4}-[0-9]{2}/[0-9a-f-]{36}\.jpg$'));

-- ════ 2. Who may open and upload a receipt photo ═════════
-- 0130's rules, plus the billingReceipts folder (first branch of each).

create or replace function public.uploads_can_read(p_name text, p_owner_id text)
returns boolean language plpgsql stable set search_path = public as $$
declare
  v_uid    uuid := auth.uid();
  v_folder text := split_part(p_name, '/', 1);
  v_pid    uuid := dacs_try_uuid(split_part(p_name, '/', 2));
begin
  if v_uid is null then return false; end if;

  -- 0142: billing payment receipts — only the owner account the billing amount belongs to
  -- (the same test as project_budgets_owner). First, so nothing below can open one.
  if v_folder = 'billingReceipts' then
    return coalesce(is_owner(), false) and split_part(p_name, '/', 2) = v_uid::text;
  end if;

  -- 0130: Site Daily Report photos — that company's office and the assigned supervisor.
  if v_folder = 'siteReports' then
    return sr_file_ok(p_name, false);
  end if;

  -- 0097: purchase receipts — buyers of THAT company only (not even the uploader once the switch is off).
  if v_folder = 'purchases' then
    return pur_buyer() and split_part(p_name, '/', 2) = data_owner_id()::text;
  end if;

  -- 0102: petty cash return photos — the main owner and the uploading buyer only.
  if v_folder = 'pettyCash' then
    return pur_petty_reader(p_name);
  end if;

  -- 0110: PM sharing personal-item receipts — owner-role accounts of THAT company only.
  if v_folder = 'pmSharing' then
    return pm_si_file_ok(p_name, false);
  end if;

  -- The uploader can always read back their own file.
  if p_owner_id is not null and p_owner_id = v_uid::text then return true; end if;

  -- Owner-only modules (quotations 0045, reimbursements 0041).
  if v_folder in ('quotations', 'reimbursementReceipts') then return is_owner(); end if;

  -- 0089: expense/payroll receipts — owner/staff of THAT company only.
  if v_folder in ('expenseReceipts', 'payrollReceipts') then
    return (is_owner() or is_staff()) and split_part(p_name, '/', 2) = data_owner_id()::text;
  end if;

  -- Owner and staff: everything else (staff encode receipts from here).
  if is_owner() or is_staff() then return true; end if;

  -- Construction client / partner: files filed under THEIR project. Same
  -- test as the weekly_bills _client_read / _partner_read policies.
  if v_folder in ('weeklyBillReceipts', 'procurementReceipts', 'accomplishmentReports', 'projectTerms') then
    return v_pid is not null
       and (cproj_client_can_read(v_pid) or cproj_partner_can_read(v_pid));
  end if;

  -- Employee agreement PDF: every non-owner admin role (staff, worker,
  -- teamLeader, 0130 supervisor) signs it at first login in admin.html (js/admin.js).
  if v_folder = 'employeeTermsGlobal' then return coalesce(is_worker(), false) or sr_is_supervisor(); end if;

  -- Agreement templates shown at the client/partner signing gates.
  -- coalesce: a profile with a NULL role must not be denied (NOT NULL = NULL).
  if v_folder = 'agreementDocs' then return not coalesce(is_worker(), false); end if;

  return false;
end $$;

create or replace function public.uploads_can_write(p_name text)
returns boolean language plpgsql stable set search_path = public as $$
declare
  v_uid    uuid := auth.uid();
  v_folder text := split_part(p_name, '/', 1);
  v_seg2   text := split_part(p_name, '/', 2);
begin
  if v_uid is null then return false; end if;

  -- 0142: billing payment receipts — that same owner account, under the one name shape the app uses.
  if v_folder = 'billingReceipts' then
    return coalesce(is_owner(), false)
       and p_name ~ ('^billingReceipts/' || v_uid::text || '/[0-9]{4}-[0-9]{2}/[0-9a-f-]{36}\.jpg$');
  end if;

  -- 0130: Site Daily Report photos — the supervisor assigned to that site.
  if v_folder = 'siteReports' then
    return sr_file_ok(p_name, true);
  end if;

  -- 0097: purchase receipts — buyers of THAT company only.
  if v_folder = 'purchases' then
    return pur_buyer() and v_seg2 = data_owner_id()::text;
  end if;

  -- 0102: petty cash return photos — buyers of THAT company (read back through the ledger).
  if v_folder = 'pettyCash' then
    return pur_buyer() and v_seg2 = data_owner_id()::text;
  end if;

  -- 0110: PM sharing personal-item receipts — the main owner only.
  if v_folder = 'pmSharing' then
    return pm_si_file_ok(p_name, true);
  end if;

  if v_folder in ('quotations', 'reimbursementReceipts') then return is_owner(); end if;

  -- 0089: expense/payroll receipts — owner/staff of THAT company only.
  if v_folder in ('expenseReceipts', 'payrollReceipts') then
    return (is_owner() or is_staff()) and split_part(p_name, '/', 2) = data_owner_id()::text;
  end if;

  if is_owner() or is_staff() then return true; end if;
  -- Signatures. Clients/partners (js/client-management-app.js):
  --   signatures/<uid>_<ts>.png  and  signatures/proj_<project>_<uid>_<ts>.png
  -- Workers/team leaders/supervisors (employee agreement gate, js/admin.js):
  --   signatures/employee_<uid>_<ts>.png  only
  if v_folder = 'signatures' then
    if coalesce(is_worker(), false) or sr_is_supervisor() then
      return p_name ~ ('^signatures/employee_' || v_uid::text || '_[0-9]+\.png$');
    end if;
    return p_name ~ ('^signatures/(proj_[0-9a-f-]{36}_)?' || v_uid::text || '_[0-9]+\.png$');
  end if;
  --   signed-terms/<uid>/<ts>_<name>.pdf   (dacsSnapshotPdf, every signing gate)
  if v_folder = 'signed-terms'  then return v_seg2 = v_uid::text; end if;

  -- Workers and team leaders upload nothing else.
  if coalesce(is_worker(), false) then return false; end if;
  -- 0130: nor does a site supervisor (their photos went through the first branch).
  if sr_is_supervisor() then return false; end if;
  --   procurementReceipts/<project>/…  (client "bought by client" receipt; clients only,
  --   partners are read-only, same as the procurement_client_update table policy)
  if v_folder = 'procurementReceipts' then
    return dacs_try_uuid(v_seg2) is not null and cproj_client_can_read(dacs_try_uuid(v_seg2));
  end if;

  return false;
end $$;

revoke all on function public.uploads_can_read(text, text) from public;
revoke all on function public.uploads_can_write(text) from public;
revoke all on function public.uploads_can_read(text, text) from anon;
revoke all on function public.uploads_can_write(text) from anon;
grant execute on function public.uploads_can_read(text, text) to authenticated;
grant execute on function public.uploads_can_write(text) to authenticated;

-- 0130's overwrite policy; a billing receipt is never overwritten either (each upload is a new uuid).
drop policy if exists "uploads_admin_update" on storage.objects;
create policy "uploads_admin_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'uploads' and
         case when split_part(name, '/', 1) = 'purchases'
                then pur_buyer() and split_part(name, '/', 2) = data_owner_id()::text
              when split_part(name, '/', 1) = 'pettyCash' then false
              when split_part(name, '/', 1) = 'pmSharing' then false
              when split_part(name, '/', 1) = 'siteReports' then false
              when split_part(name, '/', 1) = 'billingReceipts' then false
              when split_part(name, '/', 1) in ('quotations', 'reimbursementReceipts') then is_owner()
              when split_part(name, '/', 1) in ('expenseReceipts', 'payrollReceipts')
                then (is_owner() or is_staff()) and split_part(name, '/', 2) = data_owner_id()::text
              else (is_owner() or is_staff()) end)
  with check (bucket_id = 'uploads' and
         case when split_part(name, '/', 1) = 'purchases'
                then pur_buyer() and split_part(name, '/', 2) = data_owner_id()::text
              when split_part(name, '/', 1) = 'pettyCash' then false
              when split_part(name, '/', 1) = 'pmSharing' then false
              when split_part(name, '/', 1) = 'siteReports' then false
              when split_part(name, '/', 1) = 'billingReceipts' then false
              when split_part(name, '/', 1) in ('quotations', 'reimbursementReceipts') then is_owner()
              when split_part(name, '/', 1) in ('expenseReceipts', 'payrollReceipts')
                then (is_owner() or is_staff()) and split_part(name, '/', 2) = data_owner_id()::text
              else (is_owner() or is_staff()) end);
