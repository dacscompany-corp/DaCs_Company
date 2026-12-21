-- ════════════════════════════════════════════════════════════════════
-- 0139 · MATERIALS QUOTATION — items picked by hand for a supplier's buy list
--
-- Spec: docs/superpowers/specs/2026-12-19-supplier-buy-list-pdf-design.md
-- Plan: docs/superpowers/plans/2026-12-19-supplier-buy-list-pdf.md
--
-- The buy list (0127) holds requested items. The office can now also put a
-- catalogue item on a supplier's list by hand, with a quantity, whether or
-- not that supplier has a price for it (suppliers that price by quote).
-- The website shows both kinds in one box and downloads them as one PDF.
--
-- OUTSIDE THE MONEY MODEL, like 0127. A hand-picked item is never a request,
-- purchase, expense or payment, changes no Still to buy, and is linked to no
-- request: it stays until someone removes it. Removing keeps the row, with
-- who and when. Nothing here is ever deleted.
--
-- Who: owner and active office staff (mq_owner()). Workers and team leaders:
-- OFFICE_ONLY. The table is closed (RLS on, no policies, no grants): every
-- read and write goes through the security definer functions below.
--
-- Run after 0127. 0138 is reserved by the receipt "Paid via" work and is not
-- needed here. Safe to run twice.
-- ════════════════════════════════════════════════════════════════════

-- ════ 1. Table ══════════════════════════════════════════════════════

-- One item on one supplier's list. The same item may be on it twice (two
-- people picking never overwrite each other); the PDF adds them up.
-- unit: copied from the catalogue item when picked, so a later change of the
-- item's unit never turns 50 sheets into 50 boxes.
create table if not exists mq_extras (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id),
  op_id uuid not null,
  line_no int not null check (line_no between 1 and 100),
  supplier_id uuid not null references suppliers(id),
  catalog_item_id uuid not null references pr_catalog_items(id),
  unit text not null,
  quantity numeric(14,3) not null check (quantity > 0 and quantity <= 1000000),
  note text not null default '' check (char_length(note) <= 300),
  added_by uuid not null references profiles(id),
  added_at timestamptz not null default now(),
  changed_by uuid references profiles(id),
  changed_at timestamptz,
  removed_by uuid references profiles(id),
  removed_at timestamptz,
  unique (op_id, line_no)
);
create index if not exists mq_extras_live on mq_extras (owner_id, supplier_id) where removed_at is null;

alter table mq_extras enable row level security;
revoke all on table mq_extras from public, anon, authenticated;

-- ════ 2. Reading ════════════════════════════════════════════════════

-- Every hand-picked item still on a list, with that supplier's current price
-- for it (null: the supplier has none). A switched-off supplier or item stays
-- listed until someone removes it.
create or replace function mq_extras_list() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := mq_owner();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', e.id, 'supplier_id', e.supplier_id, 'name', s.name, 'branch', s.branch, 'contact', s.contact,
             'supplier_active', s.active, 'catalog_item_id', e.catalog_item_id,
             'item', jsonb_build_object('name', c.name, 'spec', c.spec, 'unit', c.unit),
             'unit', e.unit, 'quantity', e.quantity, 'note', e.note,
             'unit_price', k.unit_price, 'price_date', to_char(k.price_date, 'YYYY-MM-DD'),
             'added_by_name', pr_person_name(e.added_by), 'added_at', e.added_at,
             'changed_by_name', case when e.changed_by is null then null else pr_person_name(e.changed_by) end,
             'changed_at', e.changed_at)
           order by lower(s.name), lower(s.branch), lower(c.name), lower(c.spec), e.added_at, e.line_no, e.id)
      from mq_extras e
      join suppliers s on s.id = e.supplier_id
      join pr_catalog_items c on c.id = e.catalog_item_id
      left join mq_current(v_owner) k on k.supplier_id = e.supplier_id and k.catalog_item_id = e.catalog_item_id
     where e.owner_id = v_owner and e.removed_at is null), '[]'::jsonb);
end;
$$;

-- One supplier's current price per item, so the pick pop-up can show the
-- items that supplier sells first.
create or replace function mq_extra_prices(p_supplier uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := mq_owner();
begin
  if not exists (select 1 from suppliers s where s.id = p_supplier and s.owner_id = v_owner) then
    raise exception 'BAD_SUPPLIER' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('catalog_item_id', k.catalog_item_id, 'unit_price', k.unit_price,
                                        'price_date', to_char(k.price_date, 'YYYY-MM-DD')) order by k.catalog_item_id)
      from mq_current(v_owner) k where k.supplier_id = p_supplier), '[]'::jsonb);
end;
$$;

-- ════ 3. Add (safe to retry), change, remove ════════════════════════

-- p_lines: [{catalog_item_id, quantity, note}], 1 to 100. All or nothing.
create or replace function mq_extra_add(p_op uuid, p_supplier uuid, p_lines jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := mq_owner();
  v_prev_owner uuid;
  v_prev_n int;
  v_active boolean;
  v_l jsonb;
  v_i int := 0;
  v_item pr_catalog_items;
  v_qty numeric;
begin
  if p_op is null then
    raise exception 'BAD_OPERATION' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('mq_op:' || p_op::text));
  select e.owner_id, count(*) over () into v_prev_owner, v_prev_n from mq_extras e where e.op_id = p_op limit 1;
  if found then
    if v_prev_owner is distinct from v_owner then
      raise exception 'BAD_OPERATION' using errcode = 'P0001';
    end if;
    return jsonb_build_object('saved', v_prev_n, 'replayed', true);
  end if;

  select s.active into v_active from suppliers s where s.id = p_supplier and s.owner_id = v_owner;
  if not found then
    raise exception 'BAD_SUPPLIER' using errcode = 'P0001';
  end if;
  if not v_active then
    raise exception 'SUPPLIER_INACTIVE' using errcode = 'P0001';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'NO_ITEMS' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_lines) > 100 then
    raise exception 'TOO_MANY_ITEMS' using errcode = 'P0001';
  end if;

  for v_l in select value from jsonb_array_elements(p_lines) loop
    v_i := v_i + 1;
    select * into v_item from pr_catalog_items c
     where c.id = mq_try_uuid(v_l ->> 'catalog_item_id') and c.owner_id = v_owner and c.active;
    if not found then
      raise exception 'BAD_ITEM' using errcode = 'P0001';
    end if;
    v_qty := mq_try_num(v_l ->> 'quantity');
    if not coalesce(v_qty > 0 and v_qty <= 1000000 and v_qty = round(v_qty, 3), false) then
      raise exception 'BAD_QTY' using errcode = 'P0001';
    end if;
    insert into mq_extras (owner_id, op_id, line_no, supplier_id, catalog_item_id, unit, quantity, note, added_by)
    values (v_owner, p_op, v_i, p_supplier, v_item.id, v_item.unit, v_qty,
            left(btrim(coalesce(v_l ->> 'note', '')), 300), auth.uid());
  end loop;
  return jsonb_build_object('saved', v_i, 'replayed', false);
end;
$$;

create or replace function mq_extra_change(p_extra uuid, p_quantity numeric, p_note text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := mq_owner();
begin
  if not coalesce(p_quantity > 0 and p_quantity <= 1000000 and p_quantity = round(p_quantity, 3), false) then
    raise exception 'BAD_QTY' using errcode = 'P0001';
  end if;
  update mq_extras set quantity = p_quantity, note = left(btrim(coalesce(p_note, '')), 300),
                       changed_by = auth.uid(), changed_at = now()
   where id = p_extra and owner_id = v_owner and removed_at is null;
  if not found then
    raise exception 'EXTRA_GONE' using errcode = 'P0001';
  end if;
  return jsonb_build_object('id', p_extra);
end;
$$;

-- Off the list, still on record. Removing twice is fine: the first one counts.
create or replace function mq_extra_remove(p_extra uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := mq_owner();
begin
  update mq_extras set removed_by = auth.uid(), removed_at = now()
   where id = p_extra and owner_id = v_owner and removed_at is null;
  if not found and not exists (select 1 from mq_extras e where e.id = p_extra and e.owner_id = v_owner) then
    raise exception 'EXTRA_GONE' using errcode = 'P0001';
  end if;
  return jsonb_build_object('id', p_extra);
end;
$$;

-- ════ 4. Grants: office functions only, to signed-in accounts ═══════

revoke all on function mq_extras_list() from public, anon;
revoke all on function mq_extra_prices(uuid) from public, anon;
revoke all on function mq_extra_add(uuid, uuid, jsonb) from public, anon;
revoke all on function mq_extra_change(uuid, numeric, text) from public, anon;
revoke all on function mq_extra_remove(uuid) from public, anon;

grant execute on function mq_extras_list() to authenticated;
grant execute on function mq_extra_prices(uuid) to authenticated;
grant execute on function mq_extra_add(uuid, uuid, jsonb) to authenticated;
grant execute on function mq_extra_change(uuid, numeric, text) to authenticated;
grant execute on function mq_extra_remove(uuid) to authenticated;
