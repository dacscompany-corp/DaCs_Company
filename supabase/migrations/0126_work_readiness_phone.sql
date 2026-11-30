-- ════════════════════════════════════════════════════════════════════
-- 0126 · WORK READINESS (Release 2) — what the WorkMate phone app and the
--        office need
--
-- Spec: docs/superpowers/specs/2026-11-27-boq-work-readiness-design.md §6.6, §9.
-- 0124 / 0125 are live and are never edited. This file adds only new
-- functions, one small table (wr_seen) and one redefinition (wr_counts).
-- Still no peso, no expense row, never boq_documents, and NO pur_* function
-- is touched. No function here returns an amount: names, ids, counts and
-- % complete only. Safe to run on a database that has 0124 + 0125; running
-- it twice is harmless.
--
--  1. wr_seen             the office's "Seen" mark for phone starts.
--  2. wr_leader_teams     the teams the caller leads NOW (internal).
--  3. wr_my_line_states   the worker's own open lines: Can buy now / On hold,
--                         and whether anything is still to buy (to_buy).
--  4. wr_my_scopes        what the phone caches to draft a request offline.
--  5. wr_pick_scopes      the worker's "Which scope is this for?" choice.
--  6. wr_team_scopes /    the team leader's list and switch. A leader acts only
--     wr_team_set_scope   for scopes assigned to a team they lead now, checked
--                         on every call (never the role alone).
--  7. wr_phone_starts, wr_mark_seen, wr_counts
--                         the office's "started from a phone" group (the
--                         newest 100) and count.
-- ════════════════════════════════════════════════════════════════════

-- ════ 1. The office's Seen mark ════════════════════════════════════
-- One row per office account: when it last marked the phone starts Seen.
-- RLS on, no policies, nothing granted: reached only through the functions below.
create table if not exists wr_seen (
  office_id uuid primary key references profiles(id),
  owner_id  uuid not null references profiles(id),
  seen_at   timestamptz not null default clock_timestamp()
);
alter table wr_seen enable row level security;
revoke all on table wr_seen from public, anon, authenticated;

-- ════ 2. Who leads a team now ══════════════════════════════════════
-- The teams of the caller's company that the caller leads NOW: an active team
-- and pr_is_current_leader, which is the office's own reading (0111's
-- pr_office_teams leader_problem): the current leader mark, the teamLeader
-- role and an account that is not switched off (a null status counts as
-- active, as everywhere else). No second role / status test here, so the
-- office's mark explains every refusal. Re-evaluated on every call; the role
-- alone grants nothing. Internal.
create or replace function wr_leader_teams() returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select t.id
    from pr_teams t
   where auth.uid() is not null
     and t.owner_id = attendance_data_owner()
     and t.active
     and pr_is_current_leader(t.id, auth.uid())
$$;

-- ════ 3. The worker: line states ═══════════════════════════════════
-- {line_id: wr_line_state + to_buy} for the OPEN lines of the caller's
-- requests: the lines wr_open_lines counts (request sent, line open, a
-- material), of the same last 100 requests pr_my_requests shows (the caller's
-- own, plus those of a team the caller leads now). to_buy = Still to buy > 0
-- (purchases + stock + tools), by wr_open_lines' exact expression: the figure
-- the office's tiles and the leader's counts use. Each entry keeps
-- wr_line_state's keys unchanged (state, why, sub_item_id, scope_name).
-- Work per project: wr_on is read once, and a project that is off (or has no
-- BOQ) is skipped whole: its lines get no entry, as a cancelled line, a tool
-- or a cancelled request gets none. The phone reads no entry as "nothing to
-- say", exactly as it reads why 'off'. wr_line_state still reads the BOQ once
-- per line: it takes only a line id, and reading the BOQ once per project
-- would mean copying its rule.
create or replace function wr_my_line_states() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_reqs uuid[];
  f record;
  v_out jsonb := '{}'::jsonb;
begin
  if auth.uid() is null or not coalesce(pr_is_requester(), false) then
    raise exception 'NOT_A_REQUESTER' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(q.id), '{}') into v_reqs
    from (select r.id
            from pr_requests r
           where r.owner_id = attendance_data_owner()
             and (r.requester_id = auth.uid()
                  or (r.team_id is not null and pr_is_current_leader(r.team_id, auth.uid())))
           order by r.received_at desc
           limit 100) q;
  for f in select distinct r.work_folder_id from pr_requests r where r.id = any (v_reqs) loop
    continue when not wr_on(f.work_folder_id);
    -- wr_open_lines' own open rule and Still to buy, word for word (the
    -- wr_phone test P20 holds them to its definition), for the caller's
    -- requests only: the function itself would figure every line of the project.
    v_out := v_out || coalesce((
      select jsonb_object_agg(o.line_id::text, wr_line_state(o.line_id) || jsonb_build_object('to_buy', o.still > 0))
        from (select pl.id as line_id,
                     (select coalesce(sum(greatest(0, p.quantity - p.pending_reduction - pr_portion_bought(p.id))), 0)
                        from pr_line_portions p where p.line_id = pl.id) as still
                from pr_lines pl join pr_requests r on r.id = pl.request_id
               where r.work_folder_id = f.work_folder_id and r.status = 'submitted' and pl.status = 'open' and pl.kind = 'material'
                 and r.id = any (v_reqs)) o), '{}'::jsonb);
  end loop;
  return v_out;
end;
$$;

-- ════ 4. The worker: scopes to draft offline ═══════════════════════
-- For each project (Main Contract / Additional Works) the caller may request on
-- (pr_destinations) that has Work Readiness on:
--   scopes    every BOQ scope, in BOQ order: {sub_item_id, label, cost_label}
--   contract  scopes the caller's own linked, not-ended labor contracts cover
--   teams     {team_id: [sub_item_id]} for each team the caller is in now
--   position  scopes assigned to the caller's position (trimmed, any case)
-- The phone applies wr_fits's own order (contract, then the request's team,
-- then position); the server re-checks on submit. Only scopes still in the
-- BOQ are listed. Ids and names only.
create or replace function wr_my_scopes() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  d record;
  v_pos text;
  v_out jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not coalesce(pr_is_requester(), false) then
    raise exception 'NOT_A_REQUESTER' using errcode = 'P0001';
  end if;
  select lower(btrim(p.position)) into v_pos from profiles p where p.id = auth.uid();
  for d in select x.work_id from pr_destinations() x order by x.project_name, x.is_main desc, x.work_name loop
    continue when not wr_on(d.work_id);
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'work_folder_id', d.work_id,
      'scopes', coalesce((select jsonb_agg(jsonb_build_object('sub_item_id', b.sub_item_id, 'label', b.sub_label, 'cost_label', b.cost_label)
                                           order by b.cost_pos, b.sub_pos)
                            from wr_boq_ids(d.work_id) b), '[]'::jsonb),
      'contract', coalesce((select jsonb_agg(b.sub_item_id order by b.cost_pos, b.sub_pos)
                              from wr_boq_ids(d.work_id) b
                             where exists (select 1 from labor_contracts lc join wr_contract_scopes cs on cs.labor_contract_id = lc.id
                                            where lc.folder_id = d.work_id and lc.worker_id = auth.uid() and lc.ended_at is null
                                              and cs.sub_item_id = b.sub_item_id)), '[]'::jsonb),
      'teams', coalesce((select jsonb_object_agg(tm.team_id::text, tm.subs)
                           from (select t.id as team_id,
                                        coalesce((select jsonb_agg(b.sub_item_id order by b.cost_pos, b.sub_pos)
                                                    from wr_boq_ids(d.work_id) b
                                                   where exists (select 1 from wr_assignments a
                                                                  where a.work_folder_id = d.work_id and a.team_id = t.id
                                                                    and a.sub_item_id = b.sub_item_id)), '[]'::jsonb) as subs
                                   from pr_teams t join pr_team_members m on m.team_id = t.id
                                  where t.active and t.owner_id = attendance_data_owner()
                                    and m.worker_id = auth.uid() and m.removed_at is null) tm), '{}'::jsonb),
      'position', case when v_pos is null or v_pos = '' then '[]'::jsonb else coalesce((
                    select jsonb_agg(b.sub_item_id order by b.cost_pos, b.sub_pos)
                      from wr_boq_ids(d.work_id) b
                     where exists (select 1 from wr_assignments a
                                    where a.work_folder_id = d.work_id and a.position is not null
                                      and lower(btrim(a.position)) = v_pos and a.sub_item_id = b.sub_item_id)), '[]'::jsonb) end));
  end loop;
  return v_out;
end;
$$;

-- ════ 5. The worker's pick ═════════════════════════════════════════
-- The phone sends "Which scope is this for?" after the request is sent. The
-- request is the caller's own, found by its client_op_id. A pick applies only
-- to a line that still has source 'none', whose candidate list holds that
-- scope, and where the scope is still in the BOQ; then source = 'picked', with
-- an event. Anything else is skipped silently, so an office tag is never
-- overwritten by a late pick. An unknown request: NOT_FOUND.
-- p_picks = [{position, sub_item_id}]. A retry with the same p_op answers the
-- first answer.
create or replace function wr_pick_scopes(p_op uuid, p_client_op uuid, p_picks jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid;
  v_req record;
  v_prev jsonb;
  v_pick jsonb;
  v_pos int;
  v_sub text;
  v_line uuid;
  v_tag record;
  v_applied int := 0;
  v_skipped int := 0;
  v_res jsonb;
begin
  if auth.uid() is null or not coalesce(pr_is_requester(), false) then
    raise exception 'NOT_A_REQUESTER' using errcode = 'P0001';
  end if;
  v_owner := attendance_data_owner();
  if p_op is null or p_client_op is null then
    raise exception 'BAD_OPERATION' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('wr_op:' || p_op::text));
  select o.result into v_prev from wr_ops o where o.op_id = p_op and o.owner_id = v_owner and o.actor_id = auth.uid();
  if found then return v_prev; end if;
  select r.id, r.work_folder_id into v_req from pr_requests r
   where r.client_op_id = p_client_op and r.requester_id = auth.uid() and r.owner_id = v_owner;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_picks is null or jsonb_typeof(p_picks) <> 'array' then
    raise exception 'BAD_PICKS' using errcode = 'P0001';
  end if;

  for v_pick in select * from jsonb_array_elements(p_picks) loop
    v_pos := null; v_sub := null; v_line := null;
    if jsonb_typeof(v_pick) = 'object'
       and jsonb_typeof(v_pick -> 'position') = 'number'
       and jsonb_typeof(v_pick -> 'sub_item_id') = 'string' then
      begin
        v_pos := (v_pick ->> 'position')::int;
      exception when others then v_pos := null; end;
      v_sub := v_pick ->> 'sub_item_id';
    end if;
    if v_pos is not null then
      select pl.id into v_line from pr_lines pl where pl.request_id = v_req.id and pl.position = v_pos limit 1;
    end if;
    if v_line is null then
      v_skipped := v_skipped + 1; continue;
    end if;
    select * into v_tag from wr_line_scopes t where t.line_id = v_line for update;
    if not found or v_tag.source <> 'none' or not (v_sub = any (v_tag.pick_from))
       or not exists (select 1 from wr_boq_ids(v_req.work_folder_id) b where b.sub_item_id = v_sub) then
      v_skipped := v_skipped + 1; continue;
    end if;
    update wr_line_scopes set sub_item_id = v_sub, pick_from = '{}', source = 'picked', set_by = auth.uid(), set_at = now()
     where line_id = v_line;
    insert into wr_line_scope_events (owner_id, line_id, from_sub_item, to_sub_item, source, actor_id)
      values (v_owner, v_line, v_tag.sub_item_id, v_sub, 'picked', auth.uid());
    v_applied := v_applied + 1;
  end loop;

  v_res := jsonb_build_object('applied', v_applied, 'skipped', v_skipped);
  insert into wr_ops (op_id, owner_id, actor_id, kind, result) values (p_op, v_owner, auth.uid(), 'pick_scopes', v_res);
  return v_res;
end;
$$;

-- ════ 6. The team leader: Team scopes ══════════════════════════════
-- Only scopes with a wr_assignments.team_id of a team the caller leads NOW, on
-- projects with Work Readiness on. now / hold = the open lines tagged to that
-- scope (Can buy now when the scope started, else On hold). No amounts.
create or replace function wr_team_scopes() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid;
  v_teams uuid[];
  f record;
  v_groups jsonb;
  v_now int; v_hold int;
  v_out jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then
    return jsonb_build_object('folders', '[]'::jsonb);
  end if;
  v_owner := attendance_data_owner();
  select coalesce(array_agg(x), '{}') into v_teams from wr_leader_teams() x;
  if coalesce(array_length(v_teams, 1), 0) = 0 then
    return jsonb_build_object('folders', '[]'::jsonb);
  end if;

  for f in
    select fo.id, fo.name, par.name as parent_name, (fo.parent_folder_id is null) as is_main
      from folders fo left join folders par on par.id = fo.parent_folder_id
     where fo.owner_id = v_owner
       and exists (select 1 from wr_assignments a where a.work_folder_id = fo.id and a.team_id = any (v_teams))
       and wr_on(fo.id)
     order by coalesce(par.name, fo.name), (fo.parent_folder_id is not null), fo.name, fo.id
  loop
    with open_ as (
           select t.sub_item_id, count(*)::int as n
             from wr_open_lines(f.id) o join wr_line_scopes t on t.line_id = o.line_id
            where o.still > 0 and t.sub_item_id is not null
            group by t.sub_item_id),
         mine as (
           select distinct a.sub_item_id from wr_assignments a
            where a.work_folder_id = f.id and a.team_id = any (v_teams)),
         sc as (
           select b.cost_item_id, b.cost_label, b.cost_pos, b.sub_pos, b.sub_item_id, b.sub_label, b.pct,
                  coalesce(s.state, 'not_started') as state, s.changed_at, s.changed_by,
                  coalesce(op.n, 0) as n
             from wr_boq_scopes(f.id) b
             join mine m on m.sub_item_id = b.sub_item_id
             left join wr_scopes s on s.work_folder_id = f.id and s.sub_item_id = b.sub_item_id
             left join open_ op on op.sub_item_id = b.sub_item_id)
    select (select coalesce(sum(case when c.state = 'started' then c.n else 0 end), 0)::int from sc c),
           (select coalesce(sum(case when c.state = 'started' then 0 else c.n end), 0)::int from sc c),
           (select coalesce(jsonb_agg(g.doc order by g.cost_pos), '[]'::jsonb)
              from (select min(c.cost_pos) as cost_pos,
                           jsonb_build_object('cost_label', min(c.cost_label),
                             'scopes', jsonb_agg(jsonb_build_object(
                                 'sub_item_id', c.sub_item_id, 'label', c.sub_label, 'state', c.state, 'pct', c.pct,
                                 'now',  case when c.state = 'started' then c.n else 0 end,
                                 'hold', case when c.state = 'started' then 0 else c.n end,
                                 'changed_at', c.changed_at,
                                 'changed_by_name', case when c.changed_by is null then null else pr_person_name(c.changed_by) end)
                               order by c.sub_pos)) as doc
                      from sc c group by c.cost_item_id) g)
      into v_now, v_hold, v_groups;

    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'work_folder_id', f.id,
      'project_name', coalesce(f.parent_name, f.name),
      'work_name', case when f.is_main then 'Main Contract' else f.name end,
      'team_names', coalesce((select jsonb_agg(x.name order by x.name)
                                from (select distinct t.name from wr_assignments a join pr_teams t on t.id = a.team_id
                                       where a.work_folder_id = f.id and a.team_id = any (v_teams)) x), '[]'::jsonb),
      'tiles', jsonb_build_object('now', v_now, 'hold', v_hold),
      'groups', v_groups));
  end loop;
  return jsonb_build_object('folders', v_out);
end;
$$;

-- Start (or switch back) one scope as its team's leader. The leadership is
-- re-checked here, on every call, for THAT scope: it must be assigned to a team
-- the caller leads now (NOT_TEAM_SCOPE otherwise, whatever else is wrong), on a
-- project of the caller's company; WR_OFF when Work Readiness is off there. The change is
-- wr_set_scope's own (one history row, via 'phone'; asking for the state it
-- already has writes nothing). A retry with the same op id answers the first
-- time's answer. Returns the scope card (names, % complete and counts only).
create or replace function wr_team_set_scope(p_op uuid, p_folder uuid, p_sub_item text, p_started boolean, p_note text default '')
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid;
  v_teams uuid[];
  v_prev jsonb;
  b record;
  v_old text;
  v_to text;
  v_note text := btrim(coalesce(p_note, ''));
  v_res jsonb;
begin
  if auth.uid() is null then
    raise exception 'NOT_TEAM_SCOPE' using errcode = 'P0001';
  end if;
  v_owner := attendance_data_owner();
  select coalesce(array_agg(x), '{}') into v_teams from wr_leader_teams() x;
  if coalesce(array_length(v_teams, 1), 0) = 0
     or not exists (select 1 from folders fo where fo.id = p_folder and fo.owner_id = v_owner)
     or not exists (select 1 from wr_assignments a
                     where a.work_folder_id = p_folder and a.sub_item_id = p_sub_item and a.team_id = any (v_teams)) then
    raise exception 'NOT_TEAM_SCOPE' using errcode = 'P0001';
  end if;
  if p_op is null or p_started is null then
    raise exception 'BAD_OPERATION' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('wr_op:' || p_op::text));
  select o.result into v_prev from wr_ops o where o.op_id = p_op and o.owner_id = v_owner and o.actor_id = auth.uid();
  if found then return v_prev; end if;
  if char_length(v_note) > 300 then
    raise exception 'BAD_NOTE' using errcode = 'P0001';
  end if;
  if not wr_on(p_folder) then
    raise exception 'WR_OFF' using errcode = 'P0001';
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
                         changed_by = auth.uid(), changed_at = now(), changed_via = 'phone'
     where work_folder_id = p_folder and sub_item_id = b.sub_item_id;
    insert into wr_scope_events (owner_id, work_folder_id, sub_item_id, label, from_state, to_state, via, note, actor_id, created_at)
      values (v_owner, p_folder, b.sub_item_id, b.sub_label, v_old, v_to, 'phone', v_note, auth.uid(), clock_timestamp());
  end if;
  v_res := wr_scope_card(p_folder, b.sub_item_id);
  insert into wr_ops (op_id, owner_id, actor_id, kind, result) values (p_op, v_owner, auth.uid(), 'team_set_scope', v_res);
  return v_res;
end;
$$;

-- ════ 7. The office: "started from a phone" ════════════════════════
-- The phone events (a leader started a scope, or switched it back) since the
-- caller's own Seen mark (an account that never marked Seen gets the last 14
-- days): the newest 100, newest first. wr_counts' phone_unseen counts them
-- all, so it can be more than the list shows. Office accounts of the company
-- only.
create or replace function wr_phone_starts() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid;
  v_seen timestamptz;
begin
  if auth.uid() is null or not coalesce(pr_is_office(), false) then
    raise exception 'OFFICE_REQUIRED' using errcode = 'P0001';
  end if;
  v_owner := data_owner_id();
  select s.seen_at into v_seen from wr_seen s where s.office_id = auth.uid();
  return coalesce((
    select jsonb_agg(x.doc order by x.created_at desc, x.id desc)
      from (select e.id, e.created_at,
                   jsonb_build_object(
                     'id', e.id, 'work_folder_id', e.work_folder_id,
                     'project_name', coalesce(par.name, fo.name),
                     'work_name', case when fo.parent_folder_id is null then 'Main Contract' else fo.name end,
                     'sub_item_id', e.sub_item_id, 'label', e.label,
                     'from_state', e.from_state, 'to_state', e.to_state, 'note', e.note,
                     'actor_name', case when e.actor_id is null then null else pr_person_name(e.actor_id) end,
                     'created_at', e.created_at) as doc
              from wr_scope_events e
              join folders fo on fo.id = e.work_folder_id
              left join folders par on par.id = fo.parent_folder_id
             where e.owner_id = v_owner and e.via = 'phone'
               and e.created_at > coalesce(v_seen, clock_timestamp() - interval '14 days')
             order by e.created_at desc, e.id desc
             limit 100) x), '[]'::jsonb);
end;
$$;

-- Mark the phone starts up to p_upto Seen, for the caller only. The office
-- screen passes the newest created_at it showed, so a start that arrived after
-- it loaded stays unseen; no p_upto = now. A mark never moves backwards (the
-- newer of the old and the new stays) and never goes past now. A retry with the
-- same op id answers the first time's answer.
drop function if exists wr_mark_seen(uuid);
create or replace function wr_mark_seen(p_op uuid, p_upto timestamptz default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid;
  v_prev jsonb;
  v_now timestamptz := clock_timestamp();
  v_at timestamptz;
  v_res jsonb;
begin
  if auth.uid() is null or not coalesce(pr_is_office(), false) then
    raise exception 'OFFICE_REQUIRED' using errcode = 'P0001';
  end if;
  v_owner := data_owner_id();
  if p_op is null then
    raise exception 'BAD_OPERATION' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('wr_op:' || p_op::text));
  select o.result into v_prev from wr_ops o where o.op_id = p_op and o.owner_id = v_owner and o.actor_id = auth.uid();
  if found then return v_prev; end if;
  insert into wr_seen (office_id, owner_id, seen_at) values (auth.uid(), v_owner, least(coalesce(p_upto, v_now), v_now))
    on conflict (office_id) do update set seen_at = greatest(wr_seen.seen_at, excluded.seen_at), owner_id = excluded.owner_id
    returning seen_at into v_at;
  v_res := jsonb_build_object('seen_at', v_at);
  insert into wr_ops (op_id, owner_id, actor_id, kind, result) values (p_op, v_owner, auth.uid(), 'mark_seen', v_res);
  return v_res;
end;
$$;

-- The Requests "needs you" counts: 0124's needs_scope (open material lines of
-- this company's enabled projects that still need a scope: none, several to
-- pick from, or one no longer in the BOQ) plus phone_unseen (phone starts the
-- caller has not marked Seen). Same name, arguments and grants.
create or replace function wr_counts() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid;
  v_seen timestamptz;
  f record; o record;
  v_n int := 0;
  v_p int;
begin
  if auth.uid() is null or not coalesce(pr_is_office(), false) then
    raise exception 'OFFICE_REQUIRED' using errcode = 'P0001';
  end if;
  v_owner := data_owner_id();
  for f in select w.work_folder_id from wr_folders w where w.owner_id = v_owner and w.enabled and wr_has_boq(w.work_folder_id) loop
    for o in select * from wr_open_lines(f.work_folder_id) where still > 0 loop
      if wr_line_state(o.line_id) ->> 'why' in ('needs_scope', 'pick_scope', 'gone') then
        v_n := v_n + 1;
      end if;
    end loop;
  end loop;
  select s.seen_at into v_seen from wr_seen s where s.office_id = auth.uid();
  select count(*)::int into v_p
    from wr_scope_events e join folders fo on fo.id = e.work_folder_id
   where e.owner_id = v_owner and e.via = 'phone' and e.created_at > coalesce(v_seen, clock_timestamp() - interval '14 days');
  return jsonb_build_object('needs_scope', v_n, 'phone_unseen', v_p);
end;
$$;

-- ════ Grants ═══════════════════════════════════════════════════════
revoke all on function wr_leader_teams()                                  from public, anon, authenticated;
revoke all on function wr_my_line_states()                                from public, anon;
revoke all on function wr_my_scopes()                                     from public, anon;
revoke all on function wr_pick_scopes(uuid, uuid, jsonb)                  from public, anon;
revoke all on function wr_team_scopes()                                   from public, anon;
revoke all on function wr_team_set_scope(uuid, uuid, text, boolean, text) from public, anon;
revoke all on function wr_phone_starts()                                  from public, anon;
revoke all on function wr_mark_seen(uuid, timestamptz)                      from public, anon;
revoke all on function wr_counts()                                        from public, anon;
grant execute on function wr_my_line_states()                                to authenticated;
grant execute on function wr_my_scopes()                                     to authenticated;
grant execute on function wr_pick_scopes(uuid, uuid, jsonb)                  to authenticated;
grant execute on function wr_team_scopes()                                   to authenticated;
grant execute on function wr_team_set_scope(uuid, uuid, text, boolean, text) to authenticated;
grant execute on function wr_phone_starts()                                  to authenticated;
grant execute on function wr_mark_seen(uuid, timestamptz)                      to authenticated;
grant execute on function wr_counts()                                        to authenticated;
