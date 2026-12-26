-- 0150_office_only_writes.sql
-- Office records are written by office accounts only.
--
-- can_access(owner_id) asks one thing: is this row's owner me (or, for staff, my
-- company)? It never asks whether I am an office account. The tables added since the
-- attendance work already ask both. This file gives the first tables the same rule:
--
--   §1 payment_requests   Office accounts only, by role. A client may still start a
--                         payment for review, and send the few changes the portal sends.
--   §2 the office tables  is_owner() or is_staff(), AND can_access(owner_id).
--   §3 invoice_items      The client reads the lines of their own invoice, and that is all.
--   §4 budgets            Owner accounts only.
--
-- What each account can READ does not change, and nothing the website or WorkMate does
-- changes. On 24 Dec 2026 no row in these tables belonged to an account outside the
-- office. No table, column or row is added or changed, and no amount is read or written.
-- (select ...) makes the database work the role out once for each query, not each row.
--
-- Restates payreq_transition_guard (0002). Do not run 0002 or 0060 again after this
-- file. Safe to run twice.
-- Test: supabase/tests/office_writes.pglite.mjs

set local lock_timeout = '5s';

-- ════ §1 Payments ══════════════════════════════════════════════════════

alter policy payreq_admin on payment_requests
  using ((select is_owner() or is_staff()))
  with check ((select is_owner() or is_staff()));

-- A client starts a payment: for themselves, for review, for an office account (or
-- nobody yet) and a project they are named on, with nothing filled in that only the
-- office decides.
drop policy if exists payreq_client_create on payment_requests;
create policy payreq_client_create on payment_requests for insert
  with check (
    lower(client_email) = auth_email()
    and client_uid = auth.uid()
    and status = 'submitted'
    and (owner_id is null
         or exists (select 1 from profiles o
                     where o.id = payment_requests.owner_id and o.role in ('owner', 'staff')))
    and (construction_project_id is null
         or exists (select 1 from construction_projects c
                     where c.id = payment_requests.construction_project_id
                       and (lower(c.client_email) = auth_email() or lower(c.partner_email) = auth_email())))
    and coalesce(source, 'self_payment') = 'self_payment'
    and coalesce(amount_paid, 0) = 0
    and coalesce(carryover, 0) = 0
    and approved_partial_amount is null and partial_approved_by is null and partial_approved_at is null
    and verified_at is null and verified_by is null
    and rejected_at is null and rejected_reason is null
    and invoice_snapshot is null and proof_url is null and payment_method is null);

create or replace function payreq_transition_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  -- What the client portal sends (js/client-payment.js). The test compares the two lists.
  v_client constant text[] := array[
    'status', 'requested_partial_amount', 'partial_reason', 'partial_requested_at',
    'proof_base64', 'reference_number', 'paid_amount', 'submitted_at', 'updated_at'];
begin
  -- By role, never by the row's owner_id. coalesce: an account with no role answers null.
  if coalesce(is_owner() or is_staff(), false) then
    return new;
  end if;
  if not coalesce(
       (old.status = 'pending'         and new.status = 'partial_pending')
    or (old.status = 'partial_pending' and new.status = 'pending')
    or (old.status in ('pending','partial_approved') and new.status = 'submitted')
    or (old.status = 'rejected'        and new.status = 'submitted'), false) then
    raise exception 'illegal payment status transition % -> %', old.status, new.status;
  end if;
  -- Nobody signed in = the SQL editor or the server itself, as before.
  if auth.uid() is not null
     and (to_jsonb(new) - v_client) is distinct from (to_jsonb(old) - v_client) then
    raise exception 'PAYMENT_OFFICE_FIELDS' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- ════ §2 The office tables ═════════════════════════════════════════════

alter policy boq_rw on boq_documents
  using ((select is_owner() or is_staff()))
  with check ((select is_owner() or is_staff()) and can_access(owner_id));

do $$
declare
  r record;
begin
  for r in select * from (values
      ('boq_templates',     'boq_templates_rw'),
      ('categories',        'categories_rw'),
      ('expenses',          'expenses_rw'),
      ('folders',           'folders_rw'),
      ('invoices',          'invoices_rw'),
      ('labor_invoices',    'labor_invoices_rw'),
      ('overhead_expenses', 'overhead_rw'),
      ('payroll',           'payroll_rw'),
      ('pm_categories',     'pm_categories_rw'),
      ('projects',          'projects_rw')) t(tbl, pol)
  loop
    execute format(
      'alter policy %I on %I using ((select is_owner() or is_staff()) and can_access(owner_id))
                          with check ((select is_owner() or is_staff()) and can_access(owner_id))', r.pol, r.tbl);
  end loop;
end $$;

-- ════ §3 Invoice lines ═════════════════════════════════════════════════
-- labor_invoice_items follows labor_invoices, so §2 already covers it.

alter policy invoice_items_rw on invoice_items
  using ((select is_owner() or is_staff())
         and exists (select 1 from invoices i where i.id = invoice_items.invoice_id and can_access(i.owner_id)))
  with check ((select is_owner() or is_staff())
         and exists (select 1 from invoices i where i.id = invoice_items.invoice_id and can_access(i.owner_id)));

drop policy if exists invoice_items_client_read on invoice_items;
create policy invoice_items_client_read on invoice_items for select
  using (exists (select 1 from invoices i
                  where i.id = invoice_items.invoice_id
                    and (lower(i.client_email) = auth_email() or i.client_uid = auth.uid())));

-- ════ §4 Budgets ═══════════════════════════════════════════════════════

alter policy project_budgets_owner on project_budgets
  using ((select is_owner()) and owner_id = auth.uid())
  with check ((select is_owner()) and owner_id = auth.uid());

alter policy folder_budgets_owner on folder_budgets
  using ((select is_owner()) and owner_id = auth.uid())
  with check ((select is_owner()) and owner_id = auth.uid());
