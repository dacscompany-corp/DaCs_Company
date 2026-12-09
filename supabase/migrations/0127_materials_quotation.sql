-- ════════════════════════════════════════════════════════════════════
-- 0127 · MATERIALS QUOTATION (Release 1) — supplier prices for requested items
--
-- Spec: docs/superpowers/specs/2026-11-26-materials-quotation-design.md
-- Plan: docs/superpowers/plans/2026-11-26-materials-quotation-release1.md
--
-- The office adds supplier price lists (typed, Excel or CSV). For every
-- request line still to buy, mq_list shows the 3 cheapest suppliers, the
-- saved supplier pick, and the line's Work Readiness state (read from
-- wr_line_state, exactly as pur_shopping_list does — never worked out here).
--
-- OUTSIDE THE MONEY MODEL. Nothing here writes an expense, purchase,
-- payment, billing period or budget, or feeds Spent / Earned / Profit. A
-- buy-list amount is an estimate. Separate from the client Quotations
-- module (0045): different tables, different names (mq_ prefix).
--
-- Who: owner and active office staff (pr_is_office()). Workers and team
-- leaders: OFFICE_ONLY. Staff may see supplier prices HERE (owner decision
-- 26 Nov 2026). Prices and lists are never edited — voided with a reason by
-- the person who added them or the main owner (owner role, owner_id null,
-- active; not is_owner()).
--
-- Tables are closed (RLS on, no policies, no grants): every read and write
-- goes through the security definer functions below.
-- Storage: uploaded lists go to supplierPrices/<owner>/…; the general office
-- rule in uploads_can_read / uploads_can_write already covers that folder.
-- ════════════════════════════════════════════════════════════════════

-- ════ 1. Tables ═════════════════════════════════════════════════════

-- One uploaded or typed price list from one supplier, dated as the quote.
create table if not exists mq_price_lists (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id),
  op_id uuid not null unique,
  supplier_id uuid not null references suppliers(id),
  price_date date not null,
  source text not null check (source in ('typed', 'excel', 'csv')),
  file_path text,
  note text not null default '' check (char_length(note) <= 500),
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  status text not null default 'active' check (status in ('active', 'void')),
  void_reason text,
  voided_by uuid references profiles(id),
  voided_at timestamptz
);
create index if not exists mq_price_lists_owner on mq_price_lists (owner_id, price_date desc, created_at desc);

-- One price line: always per the catalogue item's own unit.
create table if not exists mq_prices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id),
  price_list_id uuid not null references mq_price_lists(id),
  line_no int not null check (line_no between 1 and 500),
  catalog_item_id uuid not null references pr_catalog_items(id),
  unit_price numeric(14,2) not null check (unit_price > 0),
  supplier_text text not null default '' check (char_length(supplier_text) <= 300),
  brand text not null default '' check (char_length(brand) <= 80),
  note text not null default '' check (char_length(note) <= 300),
  status text not null default 'active' check (status in ('active', 'void')),
  void_reason text,
  voided_by uuid references profiles(id),
  voided_at timestamptz,
  unique (price_list_id, line_no)
);
create index if not exists mq_prices_item on mq_prices (owner_id, catalog_item_id) where status = 'active';

-- The current supplier pick per request line (one row while picked).
create table if not exists mq_picks (
  line_id uuid primary key references pr_lines(id),
  owner_id uuid not null references profiles(id),
  supplier_id uuid not null references suppliers(id),
  picked_by uuid not null references profiles(id),
  picked_at timestamptz not null default now()
);

-- Every pick, change and clear, append-only (supplier_id null = cleared).
create table if not exists mq_pick_events (
  id bigint generated always as identity primary key,
  owner_id uuid not null references profiles(id),
  line_id uuid not null references pr_lines(id),
  supplier_id uuid references suppliers(id),
  actor_id uuid not null references profiles(id),
  at timestamptz not null default now()
);
create index if not exists mq_pick_events_line on mq_pick_events (line_id, id);

alter table mq_price_lists enable row level security;
alter table mq_prices enable row level security;
alter table mq_picks enable row level security;
alter table mq_pick_events enable row level security;
revoke all on table mq_price_lists from public, anon, authenticated;
revoke all on table mq_prices from public, anon, authenticated;
revoke all on table mq_picks from public, anon, authenticated;
revoke all on table mq_pick_events from public, anon, authenticated;

-- ════ 2. Internal helpers ═══════════════════════════════════════════

-- The caller's company, or OFFICE_ONLY.
create or replace function mq_owner() returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not coalesce(pr_is_office(), false) then
    raise exception 'OFFICE_ONLY' using errcode = 'P0001';
  end if;
  return data_owner_id();
end;
$$;

-- The main owner: owner role, no owner_id, active. Never allowed_modules.
create or replace function mq_is_main_owner() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from profiles p
                  where p.id = auth.uid() and p.role = 'owner' and p.owner_id is null
                    and coalesce(p.status, 'active') = 'active')
$$;

create or replace function mq_try_uuid(p_text text) returns uuid
language plpgsql immutable set search_path = public, pg_temp as $$
begin
  return nullif(btrim(p_text), '')::uuid;
exception when invalid_text_representation then
  return null;
end;
$$;

create or replace function mq_try_num(p_text text) returns numeric
language plpgsql immutable set search_path = public, pg_temp as $$
begin
  return nullif(btrim(p_text), '')::numeric;
exception when invalid_text_representation or numeric_value_out_of_range then
  return null;
end;
$$;

-- Each active supplier's CURRENT price per catalogue item: from the
-- supplier's newest active list (price_date, then created_at) that has an
-- active line for the item, the cheapest of that list's lines for it
-- (two brands on one list count once, at the cheaper; tie → lower line_no).
create or replace function mq_current(p_owner uuid)
returns table (supplier_id uuid, catalog_item_id uuid, unit_price numeric, price_id uuid, price_list_id uuid,
               price_date date, brand text, supplier_text text, added_by uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  with act as (
    select pl.supplier_id as sup, p.catalog_item_id as itm, p.unit_price as price, p.id as pid, pl.id as lid,
           pl.price_date as pdate, pl.created_at as lcreated, p.brand as pbrand, p.supplier_text as ptext,
           pl.created_by as pby, p.line_no as lno
      from mq_prices p
      join mq_price_lists pl on pl.id = p.price_list_id
      join suppliers s on s.id = pl.supplier_id
     where p.owner_id = p_owner and p.status = 'active' and pl.status = 'active' and s.active
  ),
  newest as (
    select distinct on (a.sup, a.itm) a.sup, a.itm, a.lid
      from act a
     order by a.sup, a.itm, a.pdate desc, a.lcreated desc, a.lid
  )
  select distinct on (a.sup, a.itm) a.sup, a.itm, a.price, a.pid, a.lid, a.pdate, a.pbrand, a.ptext, a.pby
    from act a join newest n on n.sup = a.sup and n.itm = a.itm and n.lid = a.lid
   order by a.sup, a.itm, a.price, a.lno
$$;

revoke all on function mq_owner() from public, anon, authenticated;
revoke all on function mq_is_main_owner() from public, anon, authenticated;
revoke all on function mq_try_uuid(text) from public, anon, authenticated;
revoke all on function mq_try_num(text) from public, anon, authenticated;
revoke all on function mq_current(uuid) from public, anon, authenticated;

-- ════ 3. Suppliers (add-only here; Purchasing keeps editing) ═════════

create or replace function mq_suppliers() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := mq_owner();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'branch', s.branch, 'contact', s.contact)
                     order by lower(s.name), lower(s.branch))
      from suppliers s
     where s.owner_id = v_owner and s.active), '[]'::jsonb);
end;
$$;

-- Same name and branch (trimmed, any case) = the existing supplier. Never edits.
create or replace function mq_add_supplier(p_name text, p_branch text, p_contact text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := mq_owner();
  v_name text := btrim(coalesce(p_name, ''));
  v_branch text := left(btrim(coalesce(p_branch, '')), 120);
  v_contact text := left(btrim(coalesce(p_contact, '')), 200);
  v_sup suppliers;
begin
  if char_length(v_name) < 1 or char_length(v_name) > 120 then
    raise exception 'BAD_NAME' using errcode = 'P0001';
  end if;
  select * into v_sup from suppliers s
   where s.owner_id = v_owner and lower(btrim(s.name)) = lower(v_name) and lower(btrim(s.branch)) = lower(v_branch);
  if not found then
    insert into suppliers (owner_id, name, branch, contact, created_by)
    values (v_owner, v_name, v_branch, v_contact, auth.uid())
    on conflict (owner_id, lower(btrim(name)), lower(btrim(branch))) do nothing
    returning * into v_sup;
    if v_sup.id is not null then
      return jsonb_build_object('id', v_sup.id, 'existing', false);
    end if;
    select * into v_sup from suppliers s
     where s.owner_id = v_owner and lower(btrim(s.name)) = lower(v_name) and lower(btrim(s.branch)) = lower(v_branch);
  end if;
  if not v_sup.active then
    raise exception 'SUPPLIER_INACTIVE' using errcode = 'P0001';
  end if;
  return jsonb_build_object('id', v_sup.id, 'existing', true);
end;
$$;

-- ════ 4. Price lists: save (safe to retry) and void ══════════════════

create or replace function mq_save_price_list(p_op uuid, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := mq_owner();
  v_prev mq_price_lists;
  v_sup suppliers;
  v_date date;
  v_source text := p_body ->> 'source';
  v_file text := nullif(btrim(coalesce(p_body ->> 'file_path', '')), '');
  v_prefix text;
  v_lines jsonb := p_body -> 'lines';
  v_id uuid;
  v_l jsonb;
  v_i int := 0;
  v_item uuid;
  v_price numeric;
begin
  if p_op is null then
    raise exception 'BAD_OPERATION' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('mq_op:' || p_op::text));
  select * into v_prev from mq_price_lists where op_id = p_op;
  if found then
    if v_prev.owner_id is distinct from v_owner then
      raise exception 'BAD_OPERATION' using errcode = 'P0001';
    end if;
    return jsonb_build_object('list_id', v_prev.id, 'replayed', true);
  end if;

  select * into v_sup from suppliers s where s.id = mq_try_uuid(p_body ->> 'supplier_id') and s.owner_id = v_owner;
  if not found then
    raise exception 'BAD_SUPPLIER' using errcode = 'P0001';
  end if;
  if not v_sup.active then
    raise exception 'SUPPLIER_INACTIVE' using errcode = 'P0001';
  end if;
  begin
    v_date := (p_body ->> 'price_date')::date;
  exception when others then
    v_date := null;
  end;
  if v_date is null or v_date > (now() at time zone 'Asia/Manila')::date then
    raise exception 'BAD_DATE' using errcode = 'P0001';
  end if;
  if v_source is null or v_source not in ('typed', 'excel', 'csv') then
    raise exception 'BAD_SOURCE' using errcode = 'P0001';
  end if;
  v_prefix := 'supplierPrices/' || v_owner::text || '/';
  if v_file is not null and (left(v_file, char_length(v_prefix)) <> v_prefix or position('..' in v_file) > 0
                             or char_length(v_file) > 300) then
    raise exception 'BAD_FILE' using errcode = 'P0001';
  end if;
  if v_lines is null or jsonb_typeof(v_lines) <> 'array' or jsonb_array_length(v_lines) = 0 then
    raise exception 'NO_LINES' using errcode = 'P0001';
  end if;
  if jsonb_array_length(v_lines) > 500 then
    raise exception 'TOO_MANY_LINES' using errcode = 'P0001';
  end if;

  insert into mq_price_lists (owner_id, op_id, supplier_id, price_date, source, file_path, note, created_by)
  values (v_owner, p_op, v_sup.id, v_date, v_source, v_file, left(btrim(coalesce(p_body ->> 'note', '')), 500), auth.uid())
  returning id into v_id;

  for v_l in select value from jsonb_array_elements(v_lines) loop
    v_i := v_i + 1;
    v_item := mq_try_uuid(v_l ->> 'catalog_item_id');
    if v_item is null or not exists (select 1 from pr_catalog_items c
                                      where c.id = v_item and c.owner_id = v_owner and c.active) then
      raise exception 'BAD_ITEM' using errcode = 'P0001';
    end if;
    v_price := round(mq_try_num(v_l ->> 'unit_price'), 2);
    if v_price is null or v_price <= 0 or v_price > 9999999.99 then
      raise exception 'BAD_PRICE' using errcode = 'P0001';
    end if;
    insert into mq_prices (owner_id, price_list_id, line_no, catalog_item_id, unit_price, supplier_text, brand, note)
    values (v_owner, v_id, v_i, v_item, v_price,
            left(btrim(coalesce(v_l ->> 'supplier_text', '')), 300),
            left(btrim(coalesce(v_l ->> 'brand', '')), 80),
            left(btrim(coalesce(v_l ->> 'note', '')), 300));
  end loop;
  return jsonb_build_object('list_id', v_id, 'replayed', false, 'saved', v_i);
end;
$$;

-- Void one price line: by the list's author or the main owner, with a reason.
create or replace function mq_void_price(p_price uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := mq_owner();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_p mq_prices;
  v_l mq_price_lists;
begin
  select * into v_p from mq_prices where id = p_price and owner_id = v_owner for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if char_length(v_reason) < 1 or char_length(v_reason) > 300 then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  select * into v_l from mq_price_lists where id = v_p.price_list_id;
  if not (v_l.created_by = auth.uid() or mq_is_main_owner()) then
    raise exception 'NOT_ALLOWED' using errcode = 'P0001';
  end if;
  if v_p.status = 'void' or v_l.status = 'void' then
    raise exception 'ALREADY_VOID' using errcode = 'P0001';
  end if;
  update mq_prices set status = 'void', void_reason = v_reason, voided_by = auth.uid(), voided_at = now()
   where id = p_price;
  return jsonb_build_object('id', p_price, 'status', 'void');
end;
$$;

-- Void a whole price list: same rules. Its lines stay as they are, unused.
create or replace function mq_void_price_list(p_list uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := mq_owner();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_l mq_price_lists;
begin
  select * into v_l from mq_price_lists where id = p_list and owner_id = v_owner for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if char_length(v_reason) < 1 or char_length(v_reason) > 300 then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  if not (v_l.created_by = auth.uid() or mq_is_main_owner()) then
    raise exception 'NOT_ALLOWED' using errcode = 'P0001';
  end if;
  if v_l.status = 'void' then
    raise exception 'ALREADY_VOID' using errcode = 'P0001';
  end if;
  update mq_price_lists set status = 'void', void_reason = v_reason, voided_by = auth.uid(), voided_at = now()
   where id = p_list;
  return jsonb_build_object('id', p_list, 'status', 'void');
end;
$$;

-- ════ 5. The Items list: open lines, their top 3, pick, scope ═══════
-- The Shopping list's open lines (line open, request sent) with Still to buy
-- > 0 in the batch filter, in the Shopping list's order. scope = the one
-- Work Readiness rule (wr_line_state), read once per listed line.
create or replace function mq_list(p_batch uuid default null, p_folder uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := mq_owner();
  v_on boolean := stk_on(v_owner);
  v_wh uuid := (select id from stk_locations where owner_id = v_owner and kind = 'warehouse');
begin
  return (
    with cur as (select * from mq_current(v_owner)),
    ranked as (
      select c.*, s.name as sname, s.branch as sbranch, s.contact as scontact,
             row_number() over (partition by c.catalog_item_id
                                order by c.unit_price, c.price_date desc, lower(s.name), c.supplier_id) as rn,
             count(*) over (partition by c.catalog_item_id) as n
        from cur c join suppliers s on s.id = c.supplier_id
    ),
    open_l as (
      select l.id, l.kind, l.description, l.spec, l.unit, l.catalog_item_id, l.urgent, l.needed_by, l.position,
             r.id as request_id, r.folder_id, r.work_folder_id, r.requester_id, r.received_at,
             (select coalesce(sum(greatest(0, p.quantity - p.pending_reduction - pr_portion_bought(p.id))), 0)
                from pr_line_portions p
               where p.line_id = l.id and (p_batch is null or p.batch_id = p_batch)) as still,
             (select min(b.cutoff_at) from pr_line_portions p join pr_batches b on b.id = p.batch_id
               where p.line_id = l.id and (p_batch is null or p.batch_id = p_batch)) as first_cutoff
        from pr_lines l
        join pr_requests r on r.id = l.request_id
       where l.owner_id = v_owner and l.status = 'open' and r.status = 'submitted'
         and (p_folder is null or r.folder_id = p_folder)
         and (p_batch is null or exists (select 1 from pr_line_portions p where p.line_id = l.id and p.batch_id = p_batch))
    ),
    listed as (
      select o.*, f.name as project_name, w.name as work_folder_name
        from open_l o
        join folders f on f.id = o.folder_id
        join folders w on w.id = o.work_folder_id
       where o.still > 0
       order by o.urgent desc, o.needed_by nulls last, o.first_cutoff nulls last, f.name, o.received_at, o.position
       limit 500
    )
    select coalesce(jsonb_agg(x.doc order by x.urgent desc, x.needed_by nulls last, x.first_cutoff nulls last,
                                              x.project_name, x.received_at, x.position), '[]'::jsonb)
      from (
        select o.urgent, o.needed_by, o.first_cutoff, o.project_name, o.received_at, o.position,
          jsonb_build_object(
            'line_id', o.id, 'request_id', o.request_id, 'kind', o.kind,
            'description', o.description, 'spec', o.spec, 'unit', o.unit,
            'catalog_item_id', o.catalog_item_id,
            'item', case when c.id is null then null
                         else jsonb_build_object('name', c.name, 'spec', c.spec, 'unit', c.unit) end,
            'units_differ', c.id is not null and lower(btrim(c.unit)) <> lower(btrim(o.unit)),
            'project_id', o.folder_id, 'project_name', o.project_name, 'work_id', o.work_folder_id,
            'work_name', case when o.work_folder_id = o.folder_id then 'Main Contract' else o.work_folder_name end,
            'requester_name', pr_person_name(o.requester_id),
            'still_to_buy', o.still,
            'scope', st.s,
            'in_warehouse', case when v_on and v_wh is not null and o.catalog_item_id is not null
                                 then stk_item_balance(v_owner, o.catalog_item_id, v_wh) else 0 end,
            'in_warehouse_unit', c.unit,
            'top', coalesce((
               select jsonb_agg(jsonb_build_object(
                        'supplier_id', k.supplier_id, 'name', k.sname, 'branch', k.sbranch, 'contact', k.scontact,
                        'unit_price', k.unit_price, 'price_date', to_char(k.price_date, 'YYYY-MM-DD'),
                        'brand', k.brand, 'supplier_text', k.supplier_text,
                        'added_by_name', pr_person_name(k.added_by)) order by k.rn)
                 from ranked k where k.catalog_item_id = o.catalog_item_id and k.rn <= 3), '[]'::jsonb),
            'more', coalesce((select greatest(0, max(k.n) - 3) from ranked k where k.catalog_item_id = o.catalog_item_id), 0),
            'pick', (
               select jsonb_build_object(
                        'supplier_id', pk.supplier_id, 'name', s.name, 'branch', s.branch, 'contact', s.contact,
                        'picked_by_name', pr_person_name(pk.picked_by), 'picked_at', pk.picked_at,
                        'pick_price', (select k.unit_price from cur k
                                        where k.supplier_id = pk.supplier_id and k.catalog_item_id = o.catalog_item_id))
                 from mq_picks pk join suppliers s on s.id = pk.supplier_id
                where pk.line_id = o.id)
          ) as doc
          from listed o
          left join pr_catalog_items c on c.id = o.catalog_item_id
          cross join lateral (select wr_line_state(o.id) as s) st
      ) x
  );
end;
$$;

-- Every active price for one catalogue item: each active supplier's current
-- list's lines first (cheapest_of_supplier marks the one that counts), then
-- their older lines (kept, not counted).
create or replace function mq_item_prices(p_item uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := mq_owner();
begin
  if not exists (select 1 from pr_catalog_items c where c.id = p_item and c.owner_id = v_owner) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return coalesce((
    with cur as (select * from mq_current(v_owner) c where c.catalog_item_id = p_item),
    lines as (
      select p.id as price_id, pl.id as list_id, pl.supplier_id as sup, p.unit_price as price, p.brand as pbrand,
             p.supplier_text as ptext, pl.price_date as pdate, pl.created_by as pby, s.name as sname, s.branch as sbranch,
             exists (select 1 from cur c where c.price_list_id = pl.id and c.supplier_id = pl.supplier_id) as is_current,
             exists (select 1 from cur c where c.price_id = p.id) as is_cheapest
        from mq_prices p
        join mq_price_lists pl on pl.id = p.price_list_id
        join suppliers s on s.id = pl.supplier_id
       where p.owner_id = v_owner and p.catalog_item_id = p_item
         and p.status = 'active' and pl.status = 'active' and s.active
    )
    select jsonb_agg(jsonb_build_object(
             'supplier_id', l.sup, 'name', l.sname, 'branch', l.sbranch, 'price_id', l.price_id, 'price_list_id', l.list_id,
             'unit_price', l.price, 'brand', l.pbrand, 'supplier_text', l.ptext,
             'price_date', to_char(l.pdate, 'YYYY-MM-DD'), 'added_by_name', pr_person_name(l.pby),
             'current', l.is_current, 'cheapest_of_supplier', l.is_cheapest)
           order by l.is_current desc, l.price, l.pdate desc, lower(l.sname))
      from lines l), '[]'::jsonb);
end;
$$;

-- ════ 6. Picks ══════════════════════════════════════════════════════
-- Save, change (p_supplier) or clear (null) the supplier pick for an open
-- line. On-hold lines can be picked: a pick is not a purchase. A pick never
-- touches the request line, a buyer or anything arranged.
create or replace function mq_pick(p_line uuid, p_supplier uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := mq_owner();
  v_item uuid;
begin
  select l.catalog_item_id into v_item
    from pr_lines l join pr_requests r on r.id = l.request_id
   where l.id = p_line and l.owner_id = v_owner and l.status = 'open' and r.status = 'submitted'
     for update of l;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_supplier is null then
    delete from mq_picks where line_id = p_line;
    if found then
      insert into mq_pick_events (owner_id, line_id, supplier_id, actor_id) values (v_owner, p_line, null, auth.uid());
    end if;
    return jsonb_build_object('line_id', p_line, 'supplier_id', null);
  end if;
  if v_item is null or not exists (select 1 from mq_current(v_owner) c
                                    where c.supplier_id = p_supplier and c.catalog_item_id = v_item) then
    raise exception 'NO_PRICE' using errcode = 'P0001';
  end if;
  insert into mq_picks (line_id, owner_id, supplier_id, picked_by, picked_at)
  values (p_line, v_owner, p_supplier, auth.uid(), now())
  on conflict (line_id) do update set supplier_id = excluded.supplier_id, picked_by = excluded.picked_by, picked_at = excluded.picked_at;
  insert into mq_pick_events (owner_id, line_id, supplier_id, actor_id) values (v_owner, p_line, p_supplier, auth.uid());
  return jsonb_build_object('line_id', p_line, 'supplier_id', p_supplier);
end;
$$;

-- One line's picks, changes and clears, newest first (the pop-up's Pick history).
create or replace function mq_pick_history(p_line uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := mq_owner();
begin
  if not exists (select 1 from pr_lines l where l.id = p_line and l.owner_id = v_owner) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'supplier_name', case when e.supplier_id is null then null
                                   else s.name || case when btrim(s.branch) <> '' then ' – ' || s.branch else '' end end,
             'actor_name', pr_person_name(e.actor_id), 'at', e.at)
           order by e.id desc)
      from mq_pick_events e
      left join suppliers s on s.id = e.supplier_id
     where e.line_id = p_line and e.owner_id = v_owner), '[]'::jsonb);
end;
$$;

-- ════ 7. The Price lists tab ════════════════════════════════════════

create or replace function mq_price_lists_page(p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := mq_owner();
  v_main boolean := mq_is_main_owner();
begin
  return coalesce((
    select jsonb_agg(x.doc order by x.price_date desc, x.created_at desc)
      from (
        select pl.price_date, pl.created_at, jsonb_build_object(
                 'id', pl.id, 'supplier_name', s.name, 'branch', s.branch,
                 'price_date', to_char(pl.price_date, 'YYYY-MM-DD'), 'source', pl.source,
                 'file_path', pl.file_path, 'note', pl.note,
                 'lines', (select count(*) from mq_prices p where p.price_list_id = pl.id and p.status = 'active'),
                 'created_by_name', pr_person_name(pl.created_by), 'created_at', pl.created_at,
                 'status', pl.status, 'void_reason', pl.void_reason,
                 'voided_by_name', case when pl.voided_by is null then null else pr_person_name(pl.voided_by) end,
                 'voided_at', pl.voided_at,
                 'mine', pl.created_by = auth.uid(),
                 'can_void', pl.status = 'active' and (pl.created_by = auth.uid() or v_main)) as doc
          from mq_price_lists pl
          join suppliers s on s.id = pl.supplier_id
         where pl.owner_id = v_owner
         order by pl.price_date desc, pl.created_at desc
         limit greatest(1, least(coalesce(p_limit, 50), 500))
      ) x), '[]'::jsonb);
end;
$$;

create or replace function mq_price_list_lines(p_list uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := mq_owner();
  v_main boolean := mq_is_main_owner();
  v_l mq_price_lists;
begin
  select * into v_l from mq_price_lists where id = p_list and owner_id = v_owner;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', p.id, 'line_no', p.line_no, 'catalog_item_id', p.catalog_item_id,
             'item_label', c.name || case when btrim(c.spec) <> '' then ' · ' || c.spec else '' end || ' (' || c.unit || ')',
             'unit_price', p.unit_price, 'brand', p.brand, 'supplier_text', p.supplier_text, 'note', p.note,
             'status', p.status, 'void_reason', p.void_reason,
             'can_void', p.status = 'active' and v_l.status = 'active' and (v_l.created_by = auth.uid() or v_main))
           order by p.line_no)
      from mq_prices p
      join pr_catalog_items c on c.id = p.catalog_item_id
     where p.price_list_id = p_list), '[]'::jsonb);
end;
$$;

-- ════ 8. Grants: office functions only, to signed-in accounts ═══════

revoke all on function mq_suppliers() from public, anon;
revoke all on function mq_add_supplier(text, text, text) from public, anon;
revoke all on function mq_save_price_list(uuid, jsonb) from public, anon;
revoke all on function mq_void_price(uuid, text) from public, anon;
revoke all on function mq_void_price_list(uuid, text) from public, anon;
revoke all on function mq_list(uuid, uuid) from public, anon;
revoke all on function mq_item_prices(uuid) from public, anon;
revoke all on function mq_pick(uuid, uuid) from public, anon;
revoke all on function mq_price_lists_page(int) from public, anon;
revoke all on function mq_price_list_lines(uuid) from public, anon;
revoke all on function mq_pick_history(uuid) from public, anon;

grant execute on function mq_suppliers() to authenticated;
grant execute on function mq_add_supplier(text, text, text) to authenticated;
grant execute on function mq_save_price_list(uuid, jsonb) to authenticated;
grant execute on function mq_void_price(uuid, text) to authenticated;
grant execute on function mq_void_price_list(uuid, text) to authenticated;
grant execute on function mq_list(uuid, uuid) to authenticated;
grant execute on function mq_item_prices(uuid) to authenticated;
grant execute on function mq_pick(uuid, uuid) to authenticated;
grant execute on function mq_price_lists_page(int) to authenticated;
grant execute on function mq_price_list_lines(uuid) to authenticated;
grant execute on function mq_pick_history(uuid) to authenticated;
