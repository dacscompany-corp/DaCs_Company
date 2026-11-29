-- ════════════════════════════════════════════════════════════════════
-- 0125 · WORK READINESS — fixes after the Release 1 review
--
-- 0124 is live, so it is never edited: every change here is a
-- `create or replace function` (same name, same arguments, same result
-- type) plus one new internal reader and one new internal card builder.
-- Safe to run on a database that has 0124; running it twice is harmless.
-- No table changes. Still no peso, no expense row, never boq_documents, and
-- NO pur_* function is touched.
--
--  1. wr_note_early: a reason typed for a line that covers nothing yet (a
--     different unit waiting for the office's unit check, or a substitute)
--     was dropped, and the line later read "Reason missing". The early buy is
--     now noted for every request line the purchase LINKS, at recording, with
--     its reason; the later unit check finds the row there and changes nothing.
--  2. Speed: wr_boq_ids reads the BOQ's ids and names without the % sum.
--     Every "is this scope in the BOQ / what is its name" lookup uses it;
--     wr_boq_scopes (with %) stays only where the % is shown. wr_line_state
--     reads the BOQ once; wr_scopes_view reads the BOQ, the open lines and
--     wr_on once and hands them to the card builder.
--  3. wr_setup lists only LINKED labor contracts (worker_id set): an unlinked
--     one can never match a requester (spec §6.1 "each linked labor contract").
--  4. wr_open_lines uses the Shopping list's open rule: line open, request sent.
--  5. wr_turn_on / wr_turn_off take the op-id lock the other writes take.
--  6. A scope card names only active teams.
-- ════════════════════════════════════════════════════════════════════

-- ════ The BOQ reader without the % ═════════════════════════════════
-- Exactly wr_boq_scopes's rows (same document, same "first in BOQ order" for
-- a repeated sub-item id, same order), minus pct.
create or replace function wr_boq_ids(p_folder uuid)
returns table (cost_item_id text, cost_label text, division_no text, cost_pos int,
               sub_item_id text, sub_label text, sub_pos int)
language sql stable security definer set search_path = public, pg_temp as $$
  with doc as (
    select b.cost_items from boq_documents b
     where b.folder_id = p_folder
     order by case when jsonb_typeof(b.cost_items) = 'array' then jsonb_array_length(b.cost_items) else 0 end desc,
              b.created_at, b.id
     limit 1),
  raw as (
  select ci ->> 'id' as cost_item_id,
         coalesce(ci ->> 'label', '') as cost_label,
         ci ->> 'divisionNo' as division_no,
         (cio.n)::int as cost_pos,
         si ->> 'id' as sub_item_id,
         coalesce(si ->> 'label', '') as sub_label,
         (sio.n)::int as sub_pos
    from doc
    cross join lateral jsonb_array_elements(case when jsonb_typeof(doc.cost_items) = 'array'
                                                 then doc.cost_items else '[]'::jsonb end) with ordinality as cio(ci, n)
    cross join lateral jsonb_array_elements(case when jsonb_typeof(ci -> 'subItems') = 'array'
                                                 then ci -> 'subItems' else '[]'::jsonb end) with ordinality as sio(si, n)
   where nullif(si ->> 'id', '') is not null)
  select d.cost_item_id, d.cost_label, d.division_no, d.cost_pos, d.sub_item_id, d.sub_label, d.sub_pos
    from (select distinct on (r.sub_item_id) r.* from raw r order by r.sub_item_id, r.cost_pos, r.sub_pos) d
   order by d.cost_pos, d.sub_pos
$$;

-- A BOQ with at least one scope.
create or replace function wr_has_boq(p_folder uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from wr_boq_ids(p_folder))
$$;

-- ════ The one rule, reading the BOQ once ═══════════════════════════
-- Same answers as 0124, in the same order (first match wins):
--   tool -> now, tool · off -> now, off · no BOQ -> now, no_boq ·
--   no scope / nothing picked -> hold, needs_scope · a list -> hold, pick_scope ·
--   not in the BOQ -> hold, gone (the saved label) · started -> now, started ·
--   otherwise -> hold, not_started
create or replace function wr_line_state(p_line uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  l record;
  v_enabled boolean;
  v_scope record;
  v_tag record;
  v_has_tag boolean;
  v_has_boq boolean;
  v_in_boq boolean;
  v_name text;
begin
  select pl.kind, r.work_folder_id into l
    from pr_lines pl join pr_requests r on r.id = pl.request_id where pl.id = p_line;
  if not found then return null; end if;
  if l.kind = 'tool' then
    return jsonb_build_object('state', 'now', 'why', 'tool', 'sub_item_id', null, 'scope_name', null);
  end if;
  select f.enabled into v_enabled from wr_folders f where f.work_folder_id = l.work_folder_id;
  if not coalesce(v_enabled, false) then
    return jsonb_build_object('state', 'now', 'why', 'off', 'sub_item_id', null, 'scope_name', null);
  end if;
  select * into v_tag from wr_line_scopes where line_id = p_line;
  v_has_tag := found;
  -- the one BOQ read: has it a scope; is the tagged scope there, and its current name
  select count(*) > 0,
         coalesce(bool_or(b.sub_item_id = v_tag.sub_item_id), false),
         max(b.sub_label) filter (where b.sub_item_id = v_tag.sub_item_id)
    into v_has_boq, v_in_boq, v_name
    from wr_boq_ids(l.work_folder_id) b;
  if not v_has_boq then
    return jsonb_build_object('state', 'now', 'why', 'no_boq', 'sub_item_id', null, 'scope_name', null);
  end if;
  if not v_has_tag or (v_tag.sub_item_id is null and coalesce(array_length(v_tag.pick_from, 1), 0) = 0) then
    return jsonb_build_object('state', 'hold', 'why', 'needs_scope', 'sub_item_id', null, 'scope_name', null);
  end if;
  if v_tag.sub_item_id is null then
    return jsonb_build_object('state', 'hold', 'why', 'pick_scope', 'sub_item_id', null, 'scope_name', null);
  end if;
  select * into v_scope from wr_scopes where work_folder_id = l.work_folder_id and sub_item_id = v_tag.sub_item_id;
  if not v_in_boq then
    return jsonb_build_object('state', 'hold', 'why', 'gone', 'sub_item_id', v_tag.sub_item_id, 'scope_name', v_scope.label);
  end if;
  -- the BOQ's current name for the scope (falls back to the saved copy)
  v_name := coalesce(v_name, v_scope.label);
  return jsonb_build_object(
    'state', case when coalesce(v_scope.state, 'not_started') = 'started' then 'now' else 'hold' end,
    'why',   case when coalesce(v_scope.state, 'not_started') = 'started' then 'started' else 'not_started' end,
    'sub_item_id', v_tag.sub_item_id, 'scope_name', v_name);
end;
$$;

-- ════ Automatic pick: ids only ═════════════════════════════════════
-- 0124's rule unchanged (contract, then team, then position; BOQ order;
-- scopes still in the BOQ only), reading wr_boq_ids.
create or replace function wr_fits(p_line uuid) returns table (sub_item_id text, source text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_folder uuid; v_req uuid; v_team uuid; v_pos text;
begin
  select r.work_folder_id, r.requester_id, r.team_id into v_folder, v_req, v_team
    from pr_lines pl join pr_requests r on r.id = pl.request_id where pl.id = p_line;
  if v_folder is null then return; end if;

  return query
    select b.sub_item_id, 'contract'::text
      from wr_boq_ids(v_folder) b
     where exists (select 1 from labor_contracts lc join wr_contract_scopes cs on cs.labor_contract_id = lc.id
                    where lc.folder_id = v_folder and lc.worker_id = v_req and lc.ended_at is null
                      and cs.sub_item_id = b.sub_item_id)
     order by b.cost_pos, b.sub_pos;
  if found then return; end if;

  if v_team is not null then
    return query
      select b.sub_item_id, 'team'::text
        from wr_boq_ids(v_folder) b
       where exists (select 1 from wr_assignments a where a.work_folder_id = v_folder
                        and a.team_id = v_team and a.sub_item_id = b.sub_item_id)
       order by b.cost_pos, b.sub_pos;
    if found then return; end if;
  end if;

  select lower(btrim(p.position)) into v_pos from profiles p where p.id = v_req;
  if v_pos is not null and v_pos <> '' then
    return query
      select b.sub_item_id, 'position'::text
        from wr_boq_ids(v_folder) b
       where exists (select 1 from wr_assignments a where a.work_folder_id = v_folder
                        and a.position is not null and lower(btrim(a.position)) = v_pos
                        and a.sub_item_id = b.sub_item_id)
       order by b.cost_pos, b.sub_pos;
  end if;
end;
$$;

-- 0124's wr_autopick, reading wr_boq_ids for the BOQ order.
create or replace function wr_autopick(p_line uuid, p_actor uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  l record;
  v_old record;
  v_ids text[];
  v_src text;
  v_sub text;
  v_from text[];
  v_source text;
  v_had boolean;
begin
  select pl.owner_id, pl.kind, r.work_folder_id into l
    from pr_lines pl join pr_requests r on r.id = pl.request_id where pl.id = p_line;
  if not found or l.kind <> 'material' then return; end if;
  select * into v_old from wr_line_scopes where line_id = p_line;
  v_had := found;
  if v_had and v_old.source <> 'none' then return; end if;

  select array_agg(f.sub_item_id order by b.cost_pos, b.sub_pos), min(f.source)
    into v_ids, v_src
    from wr_fits(p_line) f join wr_boq_ids(l.work_folder_id) b on b.sub_item_id = f.sub_item_id;

  if coalesce(array_length(v_ids, 1), 0) = 1 then
    v_sub := v_ids[1]; v_from := '{}'; v_source := v_src;
  elsif coalesce(array_length(v_ids, 1), 0) > 1 then
    v_sub := null; v_from := v_ids; v_source := 'none';
  else
    v_sub := null; v_from := '{}'; v_source := 'none';
  end if;

  if v_had and v_old.sub_item_id is not distinct from v_sub and v_old.pick_from = v_from then
    return;   -- nothing new to record
  end if;
  insert into wr_line_scopes (line_id, owner_id, work_folder_id, sub_item_id, pick_from, source, set_by, set_at)
    values (p_line, l.owner_id, l.work_folder_id, v_sub, v_from, v_source, p_actor, now())
    on conflict (line_id) do update
      set sub_item_id = excluded.sub_item_id, pick_from = excluded.pick_from, source = excluded.source,
          set_by = excluded.set_by, set_at = excluded.set_at;
  insert into wr_line_scope_events (owner_id, line_id, from_sub_item, to_sub_item, source, actor_id)
    values (l.owner_id, p_line, v_old.sub_item_id, v_sub, v_source, p_actor);
end;
$$;

-- Open material lines of a project, by the Shopping list's open rule (the line
-- open, its request sent), with Still to buy as Purchasing figures it.
-- Callers that count keep only still > 0.
create or replace function wr_open_lines(p_folder uuid) returns table (line_id uuid, still numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  select pl.id,
         (select coalesce(sum(greatest(0, p.quantity - p.pending_reduction - pr_portion_bought(p.id))), 0)
            from pr_line_portions p where p.line_id = pl.id)
    from pr_lines pl join pr_requests r on r.id = pl.request_id
   where r.work_folder_id = p_folder and r.status = 'submitted' and pl.status = 'open' and pl.kind = 'material'
$$;

-- ════ Setup: linked contracts only ═════════════════════════════════
-- 0124's wr_setup; `contracts` lists only contracts linked to a worker's
-- account (labor_contracts.worker_id, 0113) — the only ones wr_fits can match.
create or replace function wr_setup(p_folder uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_owner uuid := wr_office(p_folder);
begin
  return jsonb_build_object(
    'folder', (select jsonb_build_object('id', f.id, 'name', f.name, 'is_main', f.parent_folder_id is null)
                 from folders f where f.id = p_folder),
    'enabled', coalesce((select w.enabled from wr_folders w where w.work_folder_id = p_folder), false),
    'scopes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'cost_item_id', b.cost_item_id, 'cost_label', b.cost_label, 'division_no', b.division_no,
               'sub_item_id', b.sub_item_id, 'label', b.sub_label, 'pct', b.pct,
               'open_items', (select count(*) from wr_open_lines(p_folder) o
                               join wr_line_scopes t on t.line_id = o.line_id
                              where o.still > 0 and t.sub_item_id = b.sub_item_id),
               'teams', coalesce((select jsonb_agg(distinct a.team_id) from wr_assignments a
                                   where a.work_folder_id = p_folder and a.sub_item_id = b.sub_item_id and a.team_id is not null), '[]'::jsonb),
               'positions', coalesce((select jsonb_agg(distinct a.position) from wr_assignments a
                                       where a.work_folder_id = p_folder and a.sub_item_id = b.sub_item_id and a.position is not null), '[]'::jsonb),
               'started', coalesce((select s.state = 'started' from wr_scopes s
                                     where s.work_folder_id = p_folder and s.sub_item_id = b.sub_item_id), false))
             order by b.cost_pos, b.sub_pos)
        from wr_boq_scopes(p_folder) b), '[]'::jsonb),
    'teams', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.name)
                         from pr_teams t where t.owner_id = v_owner and t.active), '[]'::jsonb),
    'positions', coalesce((select jsonb_agg(x.pos order by x.pos)
                             from (select distinct btrim(p.position) as pos from profiles p
                                    where coalesce(p.owner_id, p.id) = v_owner and p.role in ('worker', 'teamLeader')
                                      and coalesce(p.status, 'active') = 'active'
                                      and nullif(btrim(p.position), '') is not null) x), '[]'::jsonb),
    'contracts', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', c.id, 'worker_name', c.worker_name, 'scope', c.scope, 'ended', c.ended_at is not null,
                    'works', case when jsonb_typeof(c.works) = 'array' then c.works else '[]'::jsonb end,
                    'links', coalesce((select jsonb_agg(jsonb_build_object('work_name', cs.work_name, 'sub_item_id', cs.sub_item_id) order by cs.work_name, cs.sub_item_id)
                                         from wr_contract_scopes cs where cs.labor_contract_id = c.id), '[]'::jsonb))
                    order by c.worker_name, c.id)
                    from labor_contracts c
                   where c.folder_id = p_folder and c.owner_id = v_owner and c.worker_id is not null), '[]'::jsonb));
end;
$$;

-- 0124's wr_apply, with the scope checks and the scope rows read from
-- wr_boq_ids (once for the checks). The same refusals, in the same order.
create or replace function wr_apply(p_owner uuid, p_actor uuid, p_folder uuid, p_setup jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  e jsonb; b record; o record;
  v_assign jsonb := coalesce(p_setup -> 'assign', '[]'::jsonb);
  v_links  jsonb := coalesce(p_setup -> 'contracts', '[]'::jsonb);
  v_started jsonb := coalesce(p_setup -> 'started', '[]'::jsonb);
  v_ids text[] := array(select x.sub_item_id from wr_boq_ids(p_folder) x);
  v_old text; v_start boolean; v_pos text;
begin
  if coalesce(array_length(v_ids, 1), 0) = 0 then
    raise exception 'NO_BOQ' using errcode = 'P0001';
  end if;
  if jsonb_typeof(v_assign) <> 'array' or jsonb_typeof(v_links) <> 'array' or jsonb_typeof(v_started) <> 'array' then
    raise exception 'BAD_SETUP' using errcode = 'P0001';
  end if;

  -- validate everything before writing anything
  for e in select * from jsonb_array_elements(v_assign) loop
    if not coalesce((e ->> 'sub_item_id') = any (v_ids), false) then
      raise exception 'BAD_SCOPE' using errcode = 'P0001';
    end if;
    if (nullif(e ->> 'team_id', '') is null) = (nullif(btrim(e ->> 'position'), '') is null) then
      raise exception 'BAD_SETUP' using errcode = 'P0001';
    end if;
    if nullif(e ->> 'team_id', '') is not null
       and not exists (select 1 from pr_teams t where t.id = wr_try_uuid(e ->> 'team_id') and t.owner_id = p_owner) then
      raise exception 'BAD_SETUP' using errcode = 'P0001';
    end if;
  end loop;
  for e in select * from jsonb_array_elements(v_links) loop
    if not coalesce((e ->> 'sub_item_id') = any (v_ids), false) then
      raise exception 'BAD_SCOPE' using errcode = 'P0001';
    end if;
    if not exists (select 1 from labor_contracts c where c.id = wr_try_uuid(e ->> 'labor_contract_id')
                    and c.folder_id = p_folder and c.owner_id = p_owner) then
      raise exception 'BAD_SETUP' using errcode = 'P0001';
    end if;
  end loop;
  for e in select * from jsonb_array_elements(v_started) loop
    if jsonb_typeof(e) <> 'string' or not coalesce((e #>> '{}') = any (v_ids), false) then
      raise exception 'BAD_SCOPE' using errcode = 'P0001';
    end if;
  end loop;

  -- replace this project's assignments and contract links
  delete from wr_assignments where work_folder_id = p_folder;
  for e in select * from jsonb_array_elements(v_assign) loop
    v_pos := nullif(btrim(e ->> 'position'), '');
    if v_pos is null then
      insert into wr_assignments (owner_id, work_folder_id, sub_item_id, team_id)
        select p_owner, p_folder, e ->> 'sub_item_id', (e ->> 'team_id')::uuid
         where not exists (select 1 from wr_assignments a where a.work_folder_id = p_folder
                            and a.sub_item_id = e ->> 'sub_item_id' and a.team_id = (e ->> 'team_id')::uuid);
    else
      insert into wr_assignments (owner_id, work_folder_id, sub_item_id, position)
        select p_owner, p_folder, e ->> 'sub_item_id', v_pos
         where not exists (select 1 from wr_assignments a where a.work_folder_id = p_folder
                            and a.sub_item_id = e ->> 'sub_item_id' and lower(btrim(a.position)) = lower(v_pos));
    end if;
  end loop;
  delete from wr_contract_scopes where labor_contract_id in (select c.id from labor_contracts c where c.folder_id = p_folder);
  for e in select * from jsonb_array_elements(v_links) loop
    insert into wr_contract_scopes (owner_id, labor_contract_id, work_name, sub_item_id)
      values (p_owner, (e ->> 'labor_contract_id')::uuid, btrim(coalesce(e ->> 'work_name', '')), e ->> 'sub_item_id')
      on conflict do nothing;
  end loop;

  -- the project is on; a scope row for every BOQ sub-item; listed scopes start (never un-start)
  insert into wr_folders (work_folder_id, owner_id, enabled, turned_on_by, turned_on_at)
    values (p_folder, p_owner, true, p_actor, now())
    on conflict (work_folder_id) do update
      set enabled = true,
          turned_on_by = case when wr_folders.enabled then wr_folders.turned_on_by else excluded.turned_on_by end,
          turned_on_at = case when wr_folders.enabled then wr_folders.turned_on_at else excluded.turned_on_at end;
  for b in select * from wr_boq_ids(p_folder) loop
    v_start := v_started @> to_jsonb(b.sub_item_id);
    select s.state into v_old from wr_scopes s where s.work_folder_id = p_folder and s.sub_item_id = b.sub_item_id;
    if v_old is null then
      insert into wr_scopes (owner_id, work_folder_id, sub_item_id, cost_item_id, label, state, changed_by, changed_at, changed_via)
        values (p_owner, p_folder, b.sub_item_id, b.cost_item_id, b.sub_label,
                case when v_start then 'started' else 'not_started' end, p_actor, now(), 'setup');
    else
      update wr_scopes set cost_item_id = b.cost_item_id, label = b.sub_label
       where work_folder_id = p_folder and sub_item_id = b.sub_item_id;
      if v_start and v_old = 'not_started' then
        update wr_scopes set state = 'started', changed_by = p_actor, changed_at = now(), changed_via = 'setup'
         where work_folder_id = p_folder and sub_item_id = b.sub_item_id;
      end if;
    end if;
    if v_start and coalesce(v_old, 'not_started') = 'not_started' then
      insert into wr_scope_events (owner_id, work_folder_id, sub_item_id, label, from_state, to_state, via, actor_id)
        values (p_owner, p_folder, b.sub_item_id, b.sub_label, 'not_started', 'started', 'setup', p_actor);
    end if;
  end loop;

  -- pick the lines already open
  for o in select * from wr_open_lines(p_folder) loop
    perform wr_autopick(o.line_id, p_actor);
  end loop;
  return wr_folder_counts(p_folder);
end;
$$;

-- ════ Turn on / off: the op-id lock ════════════════════════════════
-- As 0124, plus the lock every other wr_* write takes, so a duplicate sent at
-- the same moment waits and then answers the first time's answer (never a raw
-- unique-key error). A missing op id is BAD_OPERATION.
create or replace function wr_turn_on(p_op uuid, p_folder uuid, p_setup jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid;
  v_prev jsonb; v_res jsonb;
begin
  if auth.uid() is null or not coalesce(pr_is_office(), false) then
    raise exception 'NOT_OFFICE' using errcode = 'P0001';
  end if;
  if not coalesce(is_owner(), false) then
    raise exception 'OWNER_REQUIRED' using errcode = 'P0001';
  end if;
  v_owner := wr_office(p_folder);
  if p_op is null then
    raise exception 'BAD_OPERATION' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('wr_op:' || p_op::text));
  select o.result into v_prev from wr_ops o where o.op_id = p_op and o.owner_id = v_owner;
  if found then return v_prev; end if;
  v_res := wr_apply(v_owner, auth.uid(), p_folder, coalesce(p_setup, '{}'::jsonb));
  insert into wr_ops (op_id, owner_id, actor_id, kind, result) values (p_op, v_owner, auth.uid(), 'turn_on', v_res);
  return v_res;
end;
$$;

create or replace function wr_turn_off(p_op uuid, p_folder uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid;
  v_prev jsonb; v_res jsonb;
begin
  if auth.uid() is null or not coalesce(pr_is_office(), false) then
    raise exception 'NOT_OFFICE' using errcode = 'P0001';
  end if;
  if not coalesce(is_owner(), false) then
    raise exception 'OWNER_REQUIRED' using errcode = 'P0001';
  end if;
  v_owner := wr_office(p_folder);
  if p_op is null then
    raise exception 'BAD_OPERATION' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('wr_op:' || p_op::text));
  select o.result into v_prev from wr_ops o where o.op_id = p_op and o.owner_id = v_owner;
  if found then return v_prev; end if;
  update wr_folders set enabled = false, turned_off_by = auth.uid(), turned_off_at = now()
   where work_folder_id = p_folder and enabled;
  v_res := jsonb_build_object('enabled', false);
  insert into wr_ops (op_id, owner_id, actor_id, kind, result) values (p_op, v_owner, auth.uid(), 'turn_off', v_res);
  return v_res;
end;
$$;

-- ════ Scope cards ══════════════════════════════════════════════════
-- The card builder: given the scope's BOQ name and %, how many open lines are
-- tagged to it, and whether Work Readiness is on, it reads only that scope's
-- own row and its teams / positions. Internal: callers have checked who.
-- Only active teams are named.
create or replace function wr_scope_card_json(p_folder uuid, p_sub text, p_label text, p_pct numeric, p_open int, p_on boolean)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  s record;
  v_started boolean;
begin
  select * into s from wr_scopes w where w.work_folder_id = p_folder and w.sub_item_id = p_sub;
  v_started := coalesce(s.state, 'not_started') = 'started';
  return jsonb_build_object(
    'sub_item_id', p_sub,
    'label', p_label,
    'state', coalesce(s.state, 'not_started'),
    'pct', p_pct,
    'teams', coalesce((select jsonb_agg(x.name order by x.name)
                         from (select distinct t.name from wr_assignments a join pr_teams t on t.id = a.team_id
                                where a.work_folder_id = p_folder and a.sub_item_id = p_sub and a.team_id is not null
                                  and t.active) x), '[]'::jsonb),
    'positions', coalesce((select jsonb_agg(x.pos order by x.pos)
                             from (select distinct btrim(a.position) as pos from wr_assignments a
                                    where a.work_folder_id = p_folder and a.sub_item_id = p_sub and a.position is not null) x), '[]'::jsonb),
    'now',  case when v_started or not p_on then p_open else 0 end,
    'hold', case when v_started or not p_on then 0 else p_open end,
    'changed_by_name', case when s.changed_by is null then null else pr_person_name(s.changed_by) end,
    'changed_at', s.changed_at,
    'changed_via', s.changed_via);
end;
$$;

-- One scope as the screens show it (0124's answer; wr_on read once).
create or replace function wr_scope_card(p_folder uuid, p_sub text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  b record;
  v_open int;
begin
  select * into b from wr_boq_scopes(p_folder) x where x.sub_item_id = p_sub;
  if not found then return null; end if;
  select count(*) into v_open
    from wr_open_lines(p_folder) o join wr_line_scopes t on t.line_id = o.line_id
   where o.still > 0 and t.sub_item_id = p_sub;
  return wr_scope_card_json(p_folder, p_sub, b.sub_label, b.pct, v_open, wr_on(p_folder));
end;
$$;

-- ════ Switches and tagging: ids only ═══════════════════════════════
-- 0124's wr_set_scope, the scope looked up in wr_boq_ids (the card it returns
-- still carries the %).
create or replace function wr_set_scope(p_op uuid, p_folder uuid, p_sub_item text, p_started boolean, p_note text default '')
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := wr_office_req(p_folder);
  v_prev jsonb;
  b record;
  v_old text;
  v_to text;
  v_note text := btrim(coalesce(p_note, ''));
  v_res jsonb;
begin
  if p_op is null or p_started is null then
    raise exception 'BAD_OPERATION' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('wr_op:' || p_op::text));
  select o.result into v_prev from wr_ops o where o.op_id = p_op and o.owner_id = v_owner;
  if found then return v_prev; end if;
  if char_length(v_note) > 300 then
    raise exception 'BAD_NOTE' using errcode = 'P0001';
  end if;
  select * into b from wr_boq_ids(p_folder) x where x.sub_item_id = p_sub_item;
  if not found then
    raise exception 'BAD_SCOPE' using errcode = 'P0001';
  end if;

  v_to := case when p_started then 'started' else 'not_started' end;
  insert into wr_scopes (owner_id, work_folder_id, sub_item_id, cost_item_id, label)
    values (v_owner, p_folder, b.sub_item_id, b.cost_item_id, b.sub_label)
    on conflict (work_folder_id, sub_item_id) do nothing;
  select s.state into v_old from wr_scopes s
   where s.work_folder_id = p_folder and s.sub_item_id = b.sub_item_id for update;
  if v_old is distinct from v_to then
    update wr_scopes set state = v_to, cost_item_id = b.cost_item_id, label = b.sub_label,
                         changed_by = auth.uid(), changed_at = now(), changed_via = 'office'
     where work_folder_id = p_folder and sub_item_id = b.sub_item_id;
    insert into wr_scope_events (owner_id, work_folder_id, sub_item_id, label, from_state, to_state, via, note, actor_id)
      values (v_owner, p_folder, b.sub_item_id, b.sub_label, v_old, v_to, 'office', v_note, auth.uid());
  end if;
  v_res := wr_scope_card(p_folder, b.sub_item_id);
  insert into wr_ops (op_id, owner_id, actor_id, kind, result) values (p_op, v_owner, auth.uid(), 'set_scope', v_res);
  return v_res;
end;
$$;

-- 0124's wr_start_all, reading wr_boq_ids once.
create or replace function wr_start_all(p_op uuid, p_folder uuid, p_cost_item text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := wr_office_req(p_folder);
  v_prev jsonb;
  b record;
  v_old text;
  v_n int := 0;
  v_any boolean := false;
  v_res jsonb;
begin
  if p_op is null then
    raise exception 'BAD_OPERATION' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('wr_op:' || p_op::text));
  select o.result into v_prev from wr_ops o where o.op_id = p_op and o.owner_id = v_owner;
  if found then return v_prev; end if;
  for b in select * from wr_boq_ids(p_folder) x where x.cost_item_id = p_cost_item order by x.cost_pos, x.sub_pos loop
    v_any := true;
    insert into wr_scopes (owner_id, work_folder_id, sub_item_id, cost_item_id, label)
      values (v_owner, p_folder, b.sub_item_id, b.cost_item_id, b.sub_label)
      on conflict (work_folder_id, sub_item_id) do nothing;
    select s.state into v_old from wr_scopes s
     where s.work_folder_id = p_folder and s.sub_item_id = b.sub_item_id for update;
    if v_old <> 'started' then
      update wr_scopes set state = 'started', cost_item_id = b.cost_item_id, label = b.sub_label,
                           changed_by = auth.uid(), changed_at = now(), changed_via = 'office'
       where work_folder_id = p_folder and sub_item_id = b.sub_item_id;
      insert into wr_scope_events (owner_id, work_folder_id, sub_item_id, label, from_state, to_state, via, actor_id)
        values (v_owner, p_folder, b.sub_item_id, b.sub_label, v_old, 'started', 'office', auth.uid());
      v_n := v_n + 1;
    end if;
  end loop;
  if not v_any then
    -- nothing was written: a cost item not in the BOQ is refused whole
    raise exception 'BAD_SCOPE' using errcode = 'P0001';
  end if;
  v_res := jsonb_build_object('started', v_n);
  insert into wr_ops (op_id, owner_id, actor_id, kind, result) values (p_op, v_owner, auth.uid(), 'start_all', v_res);
  return v_res;
end;
$$;

-- 0124's wr_tag_line, the scope checked in wr_boq_ids.
create or replace function wr_tag_line(p_op uuid, p_line uuid, p_sub_item text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  l record;
  v_owner uuid;
  v_prev jsonb;
  v_old record;
  v_res jsonb;
begin
  select pl.owner_id, pl.kind, r.work_folder_id into l
    from pr_lines pl join pr_requests r on r.id = pl.request_id where pl.id = p_line;
  if not found then
    if auth.uid() is null or not coalesce(pr_is_office(), false) then
      raise exception 'OFFICE_REQUIRED' using errcode = 'P0001';
    end if;
    raise exception 'BAD_LINE' using errcode = 'P0001';
  end if;
  v_owner := wr_office_req(l.work_folder_id);   -- a line of another company: OFFICE_REQUIRED
  if p_op is null then
    raise exception 'BAD_OPERATION' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('wr_op:' || p_op::text));
  select o.result into v_prev from wr_ops o where o.op_id = p_op and o.owner_id = v_owner;
  if found then return v_prev; end if;
  if l.kind <> 'material' then
    raise exception 'BAD_LINE' using errcode = 'P0001';
  end if;
  if not exists (select 1 from wr_boq_ids(l.work_folder_id) x where x.sub_item_id = p_sub_item) then
    raise exception 'BAD_SCOPE' using errcode = 'P0001';
  end if;

  select * into v_old from wr_line_scopes where line_id = p_line for update;
  if not found or v_old.sub_item_id is distinct from p_sub_item or v_old.source <> 'office'
     or coalesce(array_length(v_old.pick_from, 1), 0) > 0 then
    insert into wr_line_scopes (line_id, owner_id, work_folder_id, sub_item_id, pick_from, source, set_by, set_at)
      values (p_line, l.owner_id, l.work_folder_id, p_sub_item, '{}', 'office', auth.uid(), now())
      on conflict (line_id) do update
        set sub_item_id = excluded.sub_item_id, pick_from = '{}', source = 'office',
            set_by = excluded.set_by, set_at = excluded.set_at;
    insert into wr_line_scope_events (owner_id, line_id, from_sub_item, to_sub_item, source, actor_id)
      values (l.owner_id, p_line, v_old.sub_item_id, p_sub_item, 'office', auth.uid());
  end if;
  v_res := wr_line_state(p_line);
  insert into wr_ops (op_id, owner_id, actor_id, kind, result) values (p_op, v_owner, auth.uid(), 'tag_line', v_res);
  return v_res;
end;
$$;

-- ════ Office reads ═════════════════════════════════════════════════
-- The Scopes screen (0124's answer): the BOQ (with %) read once, the open
-- lines read once, each open line's state worked out once (for the tiles AND
-- the lines to tag), wr_on once; the cards are built from those.
create or replace function wr_scopes_view(p_folder uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := wr_office_req(p_folder);
  v_on boolean := wr_on(p_folder);
  v_res jsonb;
begin
  with boq as materialized (
         select * from wr_boq_scopes(p_folder)),
       open_l as materialized (
         select o.line_id, o.still from wr_open_lines(p_folder) o where o.still > 0),
       st as materialized (
         select o.line_id, o.still, case when v_on then wr_line_state(o.line_id) end as s from open_l o),
       per_scope as (
         select t.sub_item_id, count(*)::int as n
           from open_l o join wr_line_scopes t on t.line_id = o.line_id
          group by t.sub_item_id)
  select jsonb_build_object(
    'folder', (select jsonb_build_object('id', f.id, 'name', f.name,
                        'enabled', coalesce((select w.enabled from wr_folders w where w.work_folder_id = f.id), false),
                        'has_boq', exists (select 1 from boq))
                 from folders f where f.id = p_folder),
    -- wr_folder_counts's rule: now; else not_started = hold; else needs
    'tiles', case when v_on then (
               select jsonb_build_object(
                        'now',   count(*) filter (where st.s ->> 'state' = 'now'),
                        'hold',  count(*) filter (where st.s ->> 'state' is distinct from 'now' and st.s ->> 'why' = 'not_started'),
                        'needs', count(*) filter (where st.s ->> 'state' is distinct from 'now' and st.s ->> 'why' is distinct from 'not_started'))
                 from st)
             else '{"now":0,"hold":0,"needs":0}'::jsonb end,
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object('cost_item_id', g.cost_item_id, 'label', g.cost_label,
                                          'division_no', g.division_no, 'scopes', g.scopes) order by g.cost_pos)
        from (select b.cost_item_id, min(b.cost_label) as cost_label, min(b.division_no) as division_no, min(b.cost_pos) as cost_pos,
                     jsonb_agg(wr_scope_card_json(p_folder, b.sub_item_id, b.sub_label, b.pct, coalesce(ps.n, 0), v_on)
                               order by b.sub_pos) as scopes
                from boq b left join per_scope ps on ps.sub_item_id = b.sub_item_id
               group by b.cost_item_id) g), '[]'::jsonb),
    'to_tag', case when not v_on then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object(
               'line_id', st.line_id, 'request_id', r.id, 'description', pl.description, 'unit', pl.unit,
               'still_to_buy', st.still,
               'requester_name', pr_person_name(r.requester_id), 'team_name', t.name,
               'why', st.s ->> 'why',
               'pick_from', coalesce((select jsonb_agg(jsonb_build_object('sub_item_id', b.sub_item_id, 'label', b.sub_label) order by b.cost_pos, b.sub_pos)
                                        from boq b
                                       where tg.sub_item_id is null and b.sub_item_id = any (tg.pick_from)), '[]'::jsonb))
             order by r.received_at, pl.position, st.line_id)
        from st
        join pr_lines pl on pl.id = st.line_id
        join pr_requests r on r.id = pl.request_id
        left join pr_teams t on t.id = r.team_id
        left join wr_line_scopes tg on tg.line_id = st.line_id
       where st.s ->> 'why' in ('needs_scope', 'pick_scope', 'gone')), '[]'::jsonb) end,
    'bought_early_allowed', coalesce(is_owner(), false) or coalesce(pur_buyer(), false))
  into v_res;
  return v_res;
end;
$$;

-- The scopes a line may be tagged with, in BOQ order (ids only); fits is
-- worked out once for the line, not once per scope.
create or replace function wr_line_options(p_line uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  l record;
  v_fits text[];
begin
  select pl.kind, r.work_folder_id into l
    from pr_lines pl join pr_requests r on r.id = pl.request_id where pl.id = p_line;
  if not found then
    if auth.uid() is null or not coalesce(pr_is_office(), false) then
      raise exception 'OFFICE_REQUIRED' using errcode = 'P0001';
    end if;
    raise exception 'BAD_LINE' using errcode = 'P0001';
  end if;
  perform wr_office_req(l.work_folder_id);
  if l.kind <> 'material' then
    raise exception 'BAD_LINE' using errcode = 'P0001';
  end if;
  v_fits := array(select f.sub_item_id from wr_fits(p_line) f);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'sub_item_id', b.sub_item_id, 'label', b.sub_label, 'cost_label', b.cost_label,
             'fits', b.sub_item_id = any (v_fits))
           order by b.cost_pos, b.sub_pos)
      from wr_boq_ids(l.work_folder_id) b), '[]'::jsonb);
end;
$$;

-- ════ Early buys: every LINKED line ════════════════════════════════
-- 0124's wr_note_early, looping over the request lines this purchase LINKS
-- (not only the ones it covers yet). A different-unit or substitute line
-- covers nothing until the office's unit check, so its row — and the reason
-- typed for it — is written now, at recording; the unit check later finds the
-- row and changes nothing (on conflict do nothing). "Covered before" is still
-- read from the history: a line whose history entry covered something is
-- skipped, so a correction never adds a row for a line already bought.
-- Nothing in here may refuse a purchase: a failure is logged and the purchase
-- goes through without the note.
create or replace function wr_note_early(p_purchase uuid, p_actor uuid, p_hist jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  pu purchases;
  v_hist jsonb := case when jsonb_typeof(p_hist) = 'array' then p_hist else '[]'::jsonb end;
  v_reasons jsonb;
  v_line uuid;
  v_state jsonb;
  v_reason text;
begin
  begin
    select * into pu from purchases where id = p_purchase;
    if not found or pu.status <> 'recorded' then
      return;
    end if;
    begin
      v_reasons := nullif(current_setting('dacs.wr_reasons', true), '')::jsonb;
    exception when others then
      v_reasons := null;   -- a malformed setting only means "no reasons"
    end;
    if v_reasons is null or jsonb_typeof(v_reasons) <> 'object' then
      v_reasons := '{}'::jsonb;
    end if;
    -- keys matched as uuids, so an upper-case or padded key still finds its line
    select coalesce(jsonb_object_agg(wr_try_uuid(btrim(j.key))::text, j.value), '{}'::jsonb) into v_reasons
      from jsonb_each(v_reasons) j where wr_try_uuid(btrim(j.key)) is not null;
    for v_line in
      select distinct l.request_line_id
        from purchase_lines l
       where l.purchase_id = p_purchase and l.request_line_id is not null
       order by 1
    loop
      -- covered before = the history has an entry for the line AND that entry covered something
      continue when exists (select 1 from jsonb_array_elements(v_hist) h
                             where h ->> 'request_line_id' = v_line::text
                               and coalesce((select sum((c ->> 'quantity')::numeric)
                                               from jsonb_array_elements(case when jsonb_typeof(h -> 'covers') = 'array' then h -> 'covers' else '[]'::jsonb end) c), 0) > 0);
      v_state := wr_line_state(v_line);
      continue when v_state is null or v_state ->> 'state' <> 'hold';
      v_reason := case when jsonb_typeof(v_reasons -> v_line::text) = 'string' then nullif(btrim(v_reasons ->> v_line::text), '') else null end;
      if v_reason is not null and char_length(v_reason) > 300 then
        v_reason := null;
      end if;
      insert into wr_early_buys (owner_id, purchase_id, request_line_id, sub_item_id, scope_label, reason, via, recorded_by)
      values (pu.owner_id, p_purchase, v_line, v_state ->> 'sub_item_id', coalesce(v_state ->> 'scope_name', ''), v_reason,
              case when pu.source = 'workmate' then 'phone' else 'office' end, coalesce(pu.bought_by, pu.recorded_by))
      on conflict (purchase_id, request_line_id) do nothing;
    end loop;
  exception when others then
    raise warning 'wr_note_early: purchase % not noted: %', p_purchase, sqlerrm;
  end;
end;
$$;

-- ════ Who may call what ════════════════════════════════════════════
-- Exactly 0124's grants for every function replaced here (create or replace
-- keeps them; restated so they can never drift), and the two new internal
-- functions closed to everyone.
revoke all on function wr_boq_ids(uuid)                                   from public, anon, authenticated;
revoke all on function wr_scope_card_json(uuid, text, text, numeric, int, boolean) from public, anon, authenticated;
revoke all on function wr_has_boq(uuid)                                   from public, anon, authenticated;
revoke all on function wr_line_state(uuid)                                from public, anon, authenticated;
revoke all on function wr_fits(uuid)                                      from public, anon, authenticated;
revoke all on function wr_autopick(uuid, uuid)                            from public, anon, authenticated;
revoke all on function wr_open_lines(uuid)                                from public, anon, authenticated;
revoke all on function wr_apply(uuid, uuid, uuid, jsonb)                  from public, anon, authenticated;
revoke all on function wr_scope_card(uuid, text)                          from public, anon, authenticated;
revoke all on function wr_note_early(uuid, uuid, jsonb)                   from public, anon, authenticated;
revoke all on function wr_setup(uuid)                                     from public, anon;
revoke all on function wr_turn_on(uuid, uuid, jsonb)                      from public, anon;
revoke all on function wr_turn_off(uuid, uuid)                            from public, anon;
revoke all on function wr_set_scope(uuid, uuid, text, boolean, text)      from public, anon;
revoke all on function wr_start_all(uuid, uuid, text)                     from public, anon;
revoke all on function wr_tag_line(uuid, uuid, text)                      from public, anon;
revoke all on function wr_scopes_view(uuid)                               from public, anon;
revoke all on function wr_line_options(uuid)                              from public, anon;
grant execute on function wr_setup(uuid)                                  to authenticated;
grant execute on function wr_turn_on(uuid, uuid, jsonb)                   to authenticated;
grant execute on function wr_turn_off(uuid, uuid)                         to authenticated;
grant execute on function wr_set_scope(uuid, uuid, text, boolean, text)   to authenticated;
grant execute on function wr_start_all(uuid, uuid, text)                  to authenticated;
grant execute on function wr_tag_line(uuid, uuid, text)                   to authenticated;
grant execute on function wr_scopes_view(uuid)                            to authenticated;
grant execute on function wr_line_options(uuid)                           to authenticated;
