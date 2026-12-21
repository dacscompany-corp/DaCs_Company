-- 0144 — Partial Downpayment 1, 2, … on Project Control's receipts.
--
-- Spec: docs/superpowers/specs/2026-12-20-partial-downpayments-design.md (owner, 20 Dec 2026:
--       "theres a Downpayment and if another Downpayment again is it will Partial Downpayment 1, 2, etc..").
--
-- A project's first downpayment is "Downpayment"; each one after it is "Partial Downpayment 1",
-- "Partial Downpayment 2", … The number is worked out from the project's downpayments in date
-- order (billing month, then when it was added), the same rule as pfNumberDownpayments in
-- js/project-finance.js. Nothing is stored, so no saved billing changes.
--
--   bar_period_name(period)      0114's bar_period_label, with the partial number
--   bar_state                    0114's text, its labels from bar_period_name
--   bar_new_described_receipt    0118's text, its automatic line from bar_period_name
--
-- A receipt already issued keeps the words it was issued with. The older issue functions (0114,
-- 0117) and 0138's unused ones keep the plain name: no screen calls them.
--
-- OUTSIDE THE MONEY MODEL: words on a document, never an amount. Run after 0118.

set local lock_timeout = '5s';

create or replace function bar_period_name(p_period uuid) returns text
language sql stable set search_path = public, pg_temp as $$
  select case when n.earlier > 0
              then regexp_replace(l.label, '^Downpayment', 'Partial Downpayment ' || n.earlier)
              else l.label end
    from projects p
   cross join lateral (select bar_period_label(p.funding_type, p.billing_number, p.month, p.year) as label) l
   cross join lateral (
     select count(*) as earlier from projects q
      where p.funding_type = 'downpayment' and q.funding_type = 'downpayment'
        and q.folder_id = p.folder_id and q.owner_id = p.owner_id
        -- Milliseconds: what the browser keeps of a time, so both put a tie in the same order.
        and (coalesce(q.year, 0), coalesce(pur_month_no(q.month), 0), coalesce(date_trunc('milliseconds', q.created_at), 'infinity'), q.id)
          < (coalesce(p.year, 0), coalesce(pur_month_no(p.month), 0), coalesce(date_trunc('milliseconds', p.created_at), 'infinity'), p.id)) n
   where p.id = p_period;
$$;

-- 0114's bar_state; only the label expression differs.
create or replace function bar_state(p_folder uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_company uuid := bar_company();
  v_name text; v_description text;
  v_settings jsonb;
  v_from text; v_by text;
  v_periods jsonb; v_total numeric; v_receipts jsonb;
begin
  select name, description into v_name, v_description from folders where id = p_folder and owner_id = v_company;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;

  select value into v_settings from settings where key = 'invoiceDefaults';

  select received_from, received_by into v_from, v_by from billing_receipt_parties where folder_id = p_folder;
  if coalesce(v_by, '') = '' then
    select received_by into v_by from billing_receipt_parties
     where owner_id = v_company and received_by <> '' order by updated_at desc limit 1;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id,
           'label', bar_period_name(p.id),
           'amount', round(coalesce(b.monthly_budget, 0), 2))), '[]'::jsonb),
         coalesce(sum(round(coalesce(b.monthly_budget, 0), 2)), 0)
    into v_periods, v_total
    from projects p left join project_budgets b on b.project_id = p.id
   where p.folder_id = p_folder and p.owner_id = v_company
     and p.funding_type is distinct from 'president';

  select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc), '[]'::jsonb) into v_receipts
    from billing_receipts r where r.folder_id = p_folder and r.owner_id = v_company;

  return jsonb_build_object(
    'folder', jsonb_build_object('id', p_folder, 'name', v_name, 'description', v_description),
    'received_from', coalesce(v_from, ''),
    'received_by', coalesce(v_by, ''),
    'business', jsonb_build_object('name', coalesce(v_settings ->> 'businessName', ''),
                                   'tin', coalesce(v_settings ->> 'businessTin', ''),
                                   'address', coalesce(v_settings ->> 'businessAddress', '')),
    'payment_details', coalesce(v_settings -> 'paymentDetails', '{}'::jsonb),
    'periods', v_periods,
    'total_received', v_total,
    'receipts', v_receipts);
end;
$$;

-- 0118's bar_new_described_receipt; only the label expression differs.
create or replace function bar_new_described_receipt(p_company uuid, p_period uuid, p_from text, p_by text,
                                                     p_paid_on date, p_reference text, p_description text) returns billing_receipts
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_p projects%rowtype;
  v_amount numeric;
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

  select round(monthly_budget, 2) into v_amount from project_budgets where project_id = p_period;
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
          coalesce(v_settings -> 'paymentDetails', '{}'::jsonb),
          auth.uid(), v_paid_on, v_ref)
  returning * into v_row;

  perform bar_save_parties(p_company, v_p.folder_id, v_from, v_by);
  return v_row;
end;
$$;

revoke all on function bar_period_name(uuid) from public, anon, authenticated;
revoke all on function bar_new_described_receipt(uuid, uuid, text, text, date, text, text) from public, anon, authenticated;
revoke all on function bar_state(uuid) from public, anon, authenticated;
grant execute on function bar_state(uuid) to authenticated;
