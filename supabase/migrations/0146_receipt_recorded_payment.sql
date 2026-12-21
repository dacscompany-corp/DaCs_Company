-- 0146 — Project Control's Acknowledgement Receipts print how their own billing was paid.
--
-- Spec: docs/superpowers/specs/2026-12-20-receipt-recorded-payment-design.md (owner, 20 Dec 2026:
--       "Yes, fix receipts").
--
-- Every receipt copied the one account saved in Acknowledgement Settings, so it said GCash whatever
-- the client used. These functions copy the billing period's own payment (0142 / 0143) instead:
--
--   payment_details   {"from": "billing", "method": "bank_transfer", "bank": "BPI"}, or
--                     {} when the billing has none recorded: the receipt then prints no Payment Via
--
-- The browser still sends no payment method and no amount: both are read here, from the same row.
--
--   bar_new_recorded_receipt (private)   0144's bar_new_described_receipt; only payment_details differs
--   bar_issue_recorded                   0118's bar_issue_described, on the function above
--   bar_reissue_recorded                 0118's bar_reissue_described, on the function above
--
-- New names on purpose. The published website keeps calling 0118's functions, unchanged, until the
-- web code that uses these goes live; and that web code is refused (never a wrong account saved)
-- if it goes live before this file. Receipts already issued are not touched. Only
-- js/billing-receipts.js calls these. No table or column is added.
--
-- OUTSIDE THE MONEY MODEL: words on a document, never an amount. Run after 0143 and 0145.

set local lock_timeout = '5s';

-- The caller must already hold the billing period's row lock.
create or replace function bar_new_recorded_receipt(p_company uuid, p_period uuid, p_from text, p_by text,
                                                    p_paid_on date, p_reference text, p_description text) returns billing_receipts
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_p projects%rowtype;
  v_amount numeric;
  v_payment jsonb;
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_ym text := to_char((now() at time zone 'Asia/Manila')::date, 'YYYYMM');
  v_n integer;
  v_settings jsonb;
  v_from text := bar_clean_name(p_from);
  v_by text := bar_clean_name(p_by);
  v_paid_on date := bar_check_paid_on(p_paid_on);
  v_ref text := bar_clean_reference(p_reference);
  v_desc text := bar_clean_description(p_description);
  v_row billing_receipts%rowtype;
begin
  select * into v_p from projects where id = p_period and owner_id = p_company;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  if v_p.funding_type = 'president' then raise exception 'COVER_PERIOD' using errcode = 'P0001'; end if;

  select round(b.monthly_budget, 2),
         case when b.payment_method is null then '{}'::jsonb
              else jsonb_strip_nulls(jsonb_build_object('from', 'billing', 'method', b.payment_method, 'bank', b.payment_bank)) end
    into v_amount, v_payment
    from project_budgets b where b.project_id = p_period;
  if coalesce(v_amount, 0) <= 0 then raise exception 'NO_FUND_ALLOCATED' using errcode = 'P0001'; end if;

  select value into v_settings from settings where key = 'invoiceDefaults';

  insert into billing_receipt_counters as c (owner_id, year_month, last_no)
  values (p_company, v_ym, 1)
  on conflict (owner_id, year_month) do update set last_no = c.last_no + 1
  returning c.last_no into v_n;

  insert into billing_receipts (owner_id, folder_id, period_id, receipt_no, issued_on, billing_label, amount,
                                received_from, received_by, business, payment_details, created_by,
                                paid_on, payment_reference)
  values (p_company, v_p.folder_id, p_period,
          'AR-' || v_ym || '-' || lpad(v_n::text, greatest(3, char_length(v_n::text)), '0'),
          v_today,
          coalesce(v_desc,
                   left(bar_period_name(v_p.id)
                        || ' · Payment received (' || to_char(v_paid_on, 'Mon FMDD, YYYY') || ')'
                        || coalesce(' · Ref. ' || v_ref, ''), 200)),
          v_amount, v_from, v_by,
          jsonb_build_object('name', coalesce(v_settings ->> 'businessName', ''),
                             'tin', coalesce(v_settings ->> 'businessTin', ''),
                             'address', coalesce(v_settings ->> 'businessAddress', '')),
          v_payment,
          auth.uid(), v_paid_on, v_ref)
  returning * into v_row;

  perform bar_save_parties(p_company, v_p.folder_id, v_from, v_by);
  return v_row;
end;
$$;

create or replace function bar_issue_recorded(p_period uuid, p_received_from text, p_received_by text,
                                              p_paid_on date, p_reference text, p_description text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_company uuid := bar_company();
  v_live billing_receipts%rowtype;
begin
  perform bar_check_paid_on(p_paid_on);
  perform bar_clean_reference(p_reference);
  perform bar_clean_description(p_description);

  perform 1 from projects where id = p_period and owner_id = v_company and folder_id is not null for no key update;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;

  select * into v_live from billing_receipts where period_id = p_period and voided_at is null;
  if found then return to_jsonb(v_live); end if;

  return to_jsonb(bar_new_recorded_receipt(v_company, p_period, p_received_from, p_received_by,
                                           p_paid_on, p_reference, p_description));
end;
$$;

create or replace function bar_reissue_recorded(p_receipt uuid, p_reason text, p_received_from text, p_received_by text,
                                                p_paid_on date, p_reference text, p_description text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_company uuid := bar_company();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_period uuid;
  v_old billing_receipts%rowtype;
begin
  if v_reason = '' then raise exception 'REASON_REQUIRED' using errcode = 'P0001'; end if;
  if char_length(v_reason) > 500 then raise exception 'REASON_TOO_LONG' using errcode = 'P0001'; end if;
  perform bar_check_paid_on(p_paid_on);
  perform bar_clean_reference(p_reference);
  perform bar_clean_description(p_description);

  select period_id into v_period from billing_receipts where id = p_receipt and owner_id = v_company;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;

  perform 1 from projects where id = v_period and owner_id = v_company for no key update;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;

  select * into v_old from billing_receipts where id = p_receipt for update;
  if v_old.voided_at is not null then raise exception 'ALREADY_VOID' using errcode = 'P0001'; end if;

  update billing_receipts set voided_at = clock_timestamp(), voided_by = auth.uid(), void_reason = v_reason
   where id = p_receipt;

  return to_jsonb(bar_new_recorded_receipt(v_company, v_period, p_received_from, p_received_by,
                                           p_paid_on, p_reference, p_description));
end;
$$;

revoke all on function bar_new_recorded_receipt(uuid, uuid, text, text, date, text, text) from public, anon, authenticated;
revoke all on function bar_issue_recorded(uuid, text, text, date, text, text) from public, anon, authenticated;
revoke all on function bar_reissue_recorded(uuid, text, text, text, date, text, text) from public, anon, authenticated;
grant execute on function bar_issue_recorded(uuid, text, text, date, text, text) to authenticated;
grant execute on function bar_reissue_recorded(uuid, text, text, text, date, text, text) to authenticated;
