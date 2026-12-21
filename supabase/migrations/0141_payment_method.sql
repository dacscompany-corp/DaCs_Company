-- 0141 — Payment method on Project Management's Add payment.
--
-- Spec: docs/superpowers/specs/2026-12-19-payment-method-on-add-payment-design.md
--       (owner, 19 Dec 2026; changes where 0138's Paid via is chosen).
--
-- How a client paid is chosen once, on the payment (Money → Payment → Add payment):
-- BDO, GCash, Cash or Cheque. The Project Management Acknowledgement Receipt prints
-- the payment's method. A payment without one (recorded before this, or sent by the
-- client through the website) is asked once in the receipt window, and the answer is
-- saved on the payment. Project Control goes back to Settings' account in the web
-- code; 0138's bar_*_paid_via functions stay, unused.
--
--   payment_requests.payment_method  null = not recorded; else bdo / gcash / cash / cheque
--   payreq_method_guard               a saved method never changes; only office accounts set one
--   ar_paid_via / ar_paid_via_options  0138's fixed list, plus cheque
--   pmar_payment_method(payment)      the saved method, for the receipt window (owner accounts)
--   pmar_issue_method / pmar_reissue_method
--                                     0138's pmar_*_paid_via, reading the payment's method; the
--                                     one-time pick is used (and saved) only when none is saved
--
-- Still never an amount (the server reads the paid amount), the same locks, refusals,
-- owner-only access and the one AR series. No other 0114–0138 function changes.
--
-- OUTSIDE THE MONEY MODEL. A method is a label on a payment: nothing here writes an
-- expense, invoice, budget or billing period, or feeds Spent / Earned / Profit.

set local lock_timeout = '5s';

-- ════ 1. The column and its guard ════════════════════════

alter table payment_requests add column if not exists payment_method text;
alter table payment_requests add constraint payment_requests_payment_method_check
  check (payment_method is null or payment_method in ('bdo', 'gcash', 'cash', 'cheque'));

-- A saved method is the record of how the money came in: it is never changed or
-- cleared (a wrong pick is corrected in the database by hand), and only office
-- accounts set one, so a client updating their own website payment cannot.
create or replace function payreq_method_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and new.payment_method is not distinct from old.payment_method then return new; end if;
  if tg_op = 'INSERT' and new.payment_method is null then return new; end if;
  if tg_op = 'UPDATE' and old.payment_method is not null then
    raise exception 'PAYMENT_METHOD_LOCKED' using errcode = 'P0001';
  end if;
  -- coalesce: with no signed-in account the role checks answer null, which must refuse.
  if not coalesce(is_owner() or is_staff() or can_access(new.owner_id), false) then
    raise exception 'PAYMENT_METHOD_OFFICE_ONLY' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists payreq_method_guard_trg on payment_requests;
create trigger payreq_method_guard_trg before insert or update of payment_method on payment_requests
  for each row execute function payreq_method_guard();

-- ════ 2. The fixed list, plus Cheque ═════════════════════

create or replace function ar_paid_via(p_key text) returns jsonb
language plpgsql immutable set search_path = public, pg_temp as $$
declare v text := btrim(coalesce(p_key, ''));
begin
  case v
    when '' then raise exception 'PAID_VIA_REQUIRED' using errcode = 'P0001';
    when 'bdo' then return jsonb_build_object('method', 'bank', 'bank', 'BDO', 'accountNo', '013570037929', 'accountName', 'CRISTHER DACOME');
    when 'gcash' then return jsonb_build_object('method', 'gcash', 'gcashNumber', '09460074015', 'gcashName', 'Cristher Dacome');
    when 'cash' then return jsonb_build_object('method', 'cash');
    when 'cheque' then return jsonb_build_object('method', 'cheque');
    else raise exception 'PAID_VIA_UNKNOWN' using errcode = 'P0001';
  end case;
end;
$$;

create or replace function ar_paid_via_options() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform bar_company();
  return jsonb_build_array(
    jsonb_build_object('key', 'bdo', 'label', 'BDO', 'details', ar_paid_via('bdo')),
    jsonb_build_object('key', 'gcash', 'label', 'GCash', 'details', ar_paid_via('gcash')),
    jsonb_build_object('key', 'cash', 'label', 'Cash', 'details', ar_paid_via('cash')),
    jsonb_build_object('key', 'cheque', 'label', 'Cheque', 'details', ar_paid_via('cheque')));
end;
$$;

-- ════ 3. The receipt reads the payment's method ══════════

-- The payment's saved method ('' never: null when none), for the receipt window.
create or replace function pmar_payment_method(p_payment uuid) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_company uuid := bar_company();
  v_project uuid;
  v_method text;
begin
  select construction_project_id, payment_method into v_project, v_method from payment_requests
   where id = p_payment and construction_project_id is not null and (owner_id is null or owner_id = v_company);
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  perform pmar_project(v_company, v_project);
  return v_method;
end;
$$;

-- The method a new receipt prints: the payment's saved one, else the one-time pick,
-- which is checked against the list and saved on the payment. A pick sent while a
-- method is saved (a stale window) is ignored. The caller holds the payment's row lock.
create or replace function pmar_resolve_method(p_payment uuid, p_method text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v text;
begin
  select payment_method into v from payment_requests where id = p_payment;
  if v is not null then return v; end if;
  perform ar_paid_via(p_method);
  v := btrim(p_method);
  update payment_requests set payment_method = v where id = p_payment;
  return v;
end;
$$;

create or replace function pmar_issue_method(p_payment uuid, p_received_from text, p_received_by text,
                                             p_description text, p_method text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_company uuid := bar_company();
  v_project uuid;
  v_live pm_billing_receipts%rowtype;
begin
  perform bar_clean_description(p_description);

  select construction_project_id into v_project from payment_requests
   where id = p_payment and construction_project_id is not null and (owner_id is null or owner_id = v_company)
     for no key update;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  perform pmar_project(v_company, v_project);

  select * into v_live from pm_billing_receipts where payment_id = p_payment and voided_at is null;
  if found then return to_jsonb(v_live); end if;

  return to_jsonb(pmar_new_paid_via_receipt(v_company, p_payment, p_received_from, p_received_by, p_description,
                                            pmar_resolve_method(p_payment, p_method)));
end;
$$;

create or replace function pmar_reissue_method(p_receipt uuid, p_reason text, p_received_from text,
                                               p_received_by text, p_description text, p_method text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_company uuid := bar_company();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_payment uuid;
  v_old pm_billing_receipts%rowtype;
begin
  if v_reason = '' then raise exception 'REASON_REQUIRED' using errcode = 'P0001'; end if;
  if char_length(v_reason) > 500 then raise exception 'REASON_TOO_LONG' using errcode = 'P0001'; end if;
  perform bar_clean_description(p_description);

  select payment_id into v_payment from pm_billing_receipts where id = p_receipt and owner_id = v_company;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;

  perform 1 from payment_requests where id = v_payment for no key update;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;

  select * into v_old from pm_billing_receipts where id = p_receipt for update;
  if v_old.voided_at is not null then raise exception 'ALREADY_VOID' using errcode = 'P0001'; end if;

  update pm_billing_receipts set voided_at = clock_timestamp(), voided_by = auth.uid(), void_reason = v_reason
   where id = p_receipt;

  return to_jsonb(pmar_new_paid_via_receipt(v_company, v_payment, p_received_from, p_received_by, p_description,
                                            pmar_resolve_method(v_payment, p_method)));
end;
$$;

-- ════ 4. Who may call what ══════════════════════════════

revoke all on function payreq_method_guard() from public, anon, authenticated;
revoke all on function ar_paid_via(text) from public, anon, authenticated;
revoke all on function pmar_resolve_method(uuid, text) from public, anon, authenticated;

revoke all on function ar_paid_via_options() from public, anon, authenticated;
revoke all on function pmar_payment_method(uuid) from public, anon, authenticated;
revoke all on function pmar_issue_method(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function pmar_reissue_method(uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function ar_paid_via_options() to authenticated;
grant execute on function pmar_payment_method(uuid) to authenticated;
grant execute on function pmar_issue_method(uuid, text, text, text, text) to authenticated;
grant execute on function pmar_reissue_method(uuid, text, text, text, text, text) to authenticated;
