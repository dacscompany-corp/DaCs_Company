-- ════════════════════════════════════════════════════════════════════
-- 0124 · WORK READINESS (Release 1) — "Can buy now" / "On hold"
--
-- Spec: docs/superpowers/specs/2026-11-27-boq-work-readiness-design.md (§4 The
-- BOQ, §7 Data); the "Can buy now" rule is the link page's §2
-- (2026-11-27-work-readiness-materials-quotation-link.md), which wins.
--
-- Work Readiness MOVES NO MONEY and NEVER WRITES boq_documents. It only reads a
-- project's BOQ to list its scopes (BOQ sub-items), and keeps its own small
-- tables: which projects have it on, which scopes have started, who works on
-- which scope, which request line belongs to which scope, and the early buys.
-- Nothing here reads or writes a peso, an expense row, Spent / Earned / Profit.
--
-- This file grows in sections. Sections 1-3 (this part): tables, the BOQ
-- reader and the one rule. Later sections add the switches and the setup
-- operations, the line tagging, and the early-buy record.
-- ════════════════════════════════════════════════════════════════════

-- ════ 1. Tables ════════════════════════════════════════════════════
-- Every wr_* table: RLS on, NO policies, nothing granted to anon / authenticated.
-- All access goes through security-definer functions (added in later sections).

-- Which projects have Work Readiness on (a project here = a work folder id).
create table if not exists wr_folders (
  work_folder_id uuid primary key references folders(id) on delete cascade,
  owner_id       uuid not null references profiles(id),
  enabled        boolean not null default false,
  turned_on_by   uuid references profiles(id),
  turned_on_at   timestamptz,
  turned_off_by  uuid references profiles(id),
  turned_off_at  timestamptz
);

-- A scope = one BOQ sub-item. sub_item_id is the BOQ's own id; label is a copy
-- kept so "Scope no longer in the BOQ" can still name it.
create table if not exists wr_scopes (
  owner_id       uuid not null references profiles(id),
  work_folder_id uuid not null references folders(id) on delete cascade,
  sub_item_id    text not null,
  cost_item_id   text,
  label          text not null default '',
  state          text not null default 'not_started' check (state in ('not_started', 'started')),
  changed_by     uuid references profiles(id),
  changed_at     timestamptz not null default now(),
  changed_via    text check (changed_via in ('setup', 'office', 'phone')),
  primary key (work_folder_id, sub_item_id)
);

create table if not exists wr_scope_events (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null references profiles(id),
  work_folder_id uuid not null references folders(id) on delete cascade,
  sub_item_id    text not null,
  label          text not null default '',
  from_state     text,
  to_state       text,
  via            text,
  note           text not null default '',
  actor_id       uuid references profiles(id),
  created_at     timestamptz not null default now()
);

-- Who works on a scope: a whole team, or a position (e.g. "Carpenter").
create table if not exists wr_assignments (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null references profiles(id),
  work_folder_id uuid not null references folders(id) on delete cascade,
  sub_item_id    text not null,
  team_id        uuid references pr_teams(id),
  position       text,
  created_at     timestamptz not null default now(),
  check ((team_id is not null) <> (position is not null))
);

-- Which BOQ scope a labor contract's work covers.
create table if not exists wr_contract_scopes (
  id                uuid primary key default gen_random_uuid(),
  owner_id          uuid not null references profiles(id),
  labor_contract_id uuid not null references labor_contracts(id) on delete cascade,
  work_name         text not null default '',
  sub_item_id       text not null
);
create unique index if not exists wr_contract_scopes_uq
  on wr_contract_scopes (labor_contract_id, lower(btrim(work_name)), sub_item_id);

-- The scope a request line belongs to (or the scopes it may be picked from).
create table if not exists wr_line_scopes (
  line_id        uuid primary key references pr_lines(id) on delete cascade,
  owner_id       uuid not null references profiles(id),
  work_folder_id uuid not null references folders(id) on delete cascade,
  sub_item_id    text,
  pick_from      text[] not null default '{}',
  source         text not null check (source in ('contract', 'team', 'position', 'picked', 'office', 'none')),
  set_by         uuid references profiles(id),
  set_at         timestamptz not null default now()
);

create table if not exists wr_line_scope_events (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references profiles(id),
  line_id       uuid not null,
  from_sub_item text,
  to_sub_item   text,
  source        text,
  actor_id      uuid references profiles(id),
  created_at    timestamptz not null default now()
);

-- A purchase made for a line whose scope had not started (the "early buy").
create table if not exists wr_early_buys (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null references profiles(id),
  purchase_id     uuid not null references purchases(id),
  request_line_id uuid not null references pr_lines(id),
  sub_item_id     text,
  scope_label     text not null default '',
  reason          text check (reason is null or char_length(reason) between 1 and 300),
  via             text not null check (via in ('office', 'phone')),
  recorded_by     uuid references profiles(id),
  recorded_at     timestamptz not null default now(),
  reason_by       uuid references profiles(id),
  reason_at       timestamptz,
  unique (purchase_id, request_line_id)
);

-- One answer per operation id, so a retry records once.
create table if not exists wr_ops (
  op_id      uuid primary key,
  owner_id   uuid not null references profiles(id),
  actor_id   uuid,
  kind       text not null,
  result     jsonb,
  created_at timestamptz not null default now()
);

alter table wr_folders           enable row level security;
alter table wr_scopes            enable row level security;
alter table wr_scope_events      enable row level security;
alter table wr_assignments       enable row level security;
alter table wr_contract_scopes   enable row level security;
alter table wr_line_scopes       enable row level security;
alter table wr_line_scope_events enable row level security;
alter table wr_early_buys        enable row level security;
alter table wr_ops               enable row level security;

revoke all on table wr_folders, wr_scopes, wr_scope_events, wr_assignments, wr_contract_scopes,
                    wr_line_scopes, wr_line_scope_events, wr_early_buys, wr_ops
  from anon, authenticated;

-- ════ 2. The BOQ reader ════════════════════════════════════════════
-- One row per BOQ sub-item of the folder's OWN BOQ — the one ll_folder_progress
-- (0113) picks: the document with the most cost items. Additional Works is a
-- folder of its own, so it never reads the main project's BOQ.
-- pct is 0-100, weighted the way ll_folder_progress weights a whole project
-- (qty x (material + labor rate, unless overridden), times percentCompletion),
-- but per sub-item; null when the sub-item has no rated line items.
create or replace function wr_boq_scopes(p_folder uuid)
returns table (cost_item_id text, cost_label text, division_no text, cost_pos int,
               sub_item_id text, sub_label text, sub_pos int, pct numeric)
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
         (sio.n)::int as sub_pos,
         (select case when sum(x.t) > 0
                      then round(greatest(0, least(1, sum(x.t * x.pc / 100) / sum(x.t))) * 100, 4) end
            from (select ll_num(l -> 'qty')
                           * ((case when ll_truthy(l -> 'materialOverride') then 0 else ll_num(l -> 'materialRate') end)
                            + (case when ll_truthy(l -> 'laborOverride') then 0 else ll_num(l -> 'laborRate') end)) as t,
                         ll_num(l -> 'percentCompletion') as pc
                    from jsonb_array_elements(case when jsonb_typeof(si -> 'lineItems') = 'array'
                                                   then si -> 'lineItems' else '[]'::jsonb end) l) x) as pct
    from doc
    cross join lateral jsonb_array_elements(case when jsonb_typeof(doc.cost_items) = 'array'
                                                 then doc.cost_items else '[]'::jsonb end) with ordinality as cio(ci, n)
    cross join lateral jsonb_array_elements(case when jsonb_typeof(ci -> 'subItems') = 'array'
                                                 then ci -> 'subItems' else '[]'::jsonb end) with ordinality as sio(si, n)
   where nullif(si ->> 'id', '') is not null)
  -- a BOQ that repeats a sub-item id counts it once: the first in BOQ order
  select d.cost_item_id, d.cost_label, d.division_no, d.cost_pos, d.sub_item_id, d.sub_label, d.sub_pos, d.pct
    from (select distinct on (r.sub_item_id) r.* from raw r order by r.sub_item_id, r.cost_pos, r.sub_pos) d
   order by d.cost_pos, d.sub_pos
$$;

-- A BOQ with at least one scope.
create or replace function wr_has_boq(p_folder uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from wr_boq_scopes(p_folder))
$$;

-- Work Readiness is on for this project: switched on AND it has a BOQ.
create or replace function wr_on(p_folder uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select f.enabled from wr_folders f where f.work_folder_id = p_folder), false)
         and wr_has_boq(p_folder)
$$;

-- ════ 3. The one rule: Can buy now / On hold ═══════════════════════
-- First match wins (link page §2):
--   tool line                          -> now,  tool
--   project switched off               -> now,  off
--   project has no BOQ                 -> now,  no_boq
--   no scope tag / nothing picked      -> hold, needs_scope
--   scope to be picked from a list     -> hold, pick_scope
--   scope no longer in the BOQ         -> hold, gone  (scope_name = the saved label)
--   scope started                      -> now,  started
--   otherwise                          -> hold, not_started
create or replace function wr_line_state(p_line uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  l record;
  v_enabled boolean;
  v_scope record;
  v_tag record;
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
  if not wr_has_boq(l.work_folder_id) then
    return jsonb_build_object('state', 'now', 'why', 'no_boq', 'sub_item_id', null, 'scope_name', null);
  end if;
  select * into v_tag from wr_line_scopes where line_id = p_line;
  if not found or (v_tag.sub_item_id is null and coalesce(array_length(v_tag.pick_from, 1), 0) = 0) then
    return jsonb_build_object('state', 'hold', 'why', 'needs_scope', 'sub_item_id', null, 'scope_name', null);
  end if;
  if v_tag.sub_item_id is null then
    return jsonb_build_object('state', 'hold', 'why', 'pick_scope', 'sub_item_id', null, 'scope_name', null);
  end if;
  select * into v_scope from wr_scopes where work_folder_id = l.work_folder_id and sub_item_id = v_tag.sub_item_id;
  if not exists (select 1 from wr_boq_scopes(l.work_folder_id) s where s.sub_item_id = v_tag.sub_item_id) then
    return jsonb_build_object('state', 'hold', 'why', 'gone', 'sub_item_id', v_tag.sub_item_id, 'scope_name', v_scope.label);
  end if;
  -- the BOQ's current name for the scope (falls back to the saved copy)
  select coalesce(s.sub_label, v_scope.label) into v_name
    from wr_boq_scopes(l.work_folder_id) s where s.sub_item_id = v_tag.sub_item_id;
  return jsonb_build_object(
    'state', case when coalesce(v_scope.state, 'not_started') = 'started' then 'now' else 'hold' end,
    'why',   case when coalesce(v_scope.state, 'not_started') = 'started' then 'started' else 'not_started' end,
    'sub_item_id', v_tag.sub_item_id, 'scope_name', v_name);
end;
$$;

revoke all on function wr_boq_scopes(uuid) from public, anon, authenticated;
revoke all on function wr_has_boq(uuid)    from public, anon, authenticated;
revoke all on function wr_on(uuid)         from public, anon, authenticated;
revoke all on function wr_line_state(uuid) from public, anon, authenticated;

-- ════ 4. Automatic scope pick, setup, preview, Turn on / off ═══════
-- Spec §6.1 (turning it on) and §6.2 (which scope a request line is for).
-- Still no pesos, no expense rows, never boq_documents.

-- Who may use the office setup: office staff or owner of THIS project's company.
create or replace function wr_office(p_folder uuid) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_owner uuid;
begin
  if auth.uid() is null or not coalesce(pr_is_office(), false) then
    raise exception 'NOT_OFFICE' using errcode = 'P0001';
  end if;
  select f.owner_id into v_owner from folders f where f.id = p_folder;
  if v_owner is null or v_owner is distinct from data_owner_id() then
    raise exception 'FOLDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  return v_owner;
end;
$$;

-- The scopes a request line may belong to, from the FIRST source that gives any,
-- always in BOQ order and only for scopes still in the BOQ:
--   1 the requester's linked labor contracts on the line's folder, not ended
--     (a contract with no named works links with work_name '' and covers the job)
--   2 the assignments of the request's team
--   3 the assignments of the requester's position (trimmed, case-insensitive)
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
      from wr_boq_scopes(v_folder) b
     where exists (select 1 from labor_contracts lc join wr_contract_scopes cs on cs.labor_contract_id = lc.id
                    where lc.folder_id = v_folder and lc.worker_id = v_req and lc.ended_at is null
                      and cs.sub_item_id = b.sub_item_id)
     order by b.cost_pos, b.sub_pos;
  if found then return; end if;

  if v_team is not null then
    return query
      select b.sub_item_id, 'team'::text
        from wr_boq_scopes(v_folder) b
       where exists (select 1 from wr_assignments a where a.work_folder_id = v_folder
                        and a.team_id = v_team and a.sub_item_id = b.sub_item_id)
       order by b.cost_pos, b.sub_pos;
    if found then return; end if;
  end if;

  select lower(btrim(p.position)) into v_pos from profiles p where p.id = v_req;
  if v_pos is not null and v_pos <> '' then
    return query
      select b.sub_item_id, 'position'::text
        from wr_boq_scopes(v_folder) b
       where exists (select 1 from wr_assignments a where a.work_folder_id = v_folder
                        and a.position is not null and lower(btrim(a.position)) = v_pos
                        and a.sub_item_id = b.sub_item_id)
       order by b.cost_pos, b.sub_pos;
  end if;
end;
$$;

-- Tag one line from wr_fits. One fit sets the scope and its source; several leave
-- the choice to the office (sub_item_id null, pick_from = the candidates, source
-- 'none'); none leaves "Needs a scope". Only touches a line with no row yet or
-- with source 'none': a contract / team / position / picked / office tag stays.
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
    from wr_fits(p_line) f join wr_boq_scopes(l.work_folder_id) b on b.sub_item_id = f.sub_item_id;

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

-- A line sent to a project whose Work Readiness is on is picked on arrival, so
-- today's app works unchanged. A failure here must never refuse a request: the
-- line then simply reads "Needs a scope".
create or replace function wr_lines_autopick() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- Everything, wr_on included, sits inside the protected block: nothing here
  -- can ever refuse a request. A failure only leaves the line "Needs a scope",
  -- and says so in the log.
  begin
    if new.kind = 'material'
       and wr_on((select r.work_folder_id from pr_requests r where r.id = new.request_id)) then
      perform wr_autopick(new.id, null);
    end if;
  exception when others then
    raise warning 'wr_lines_autopick: line % not picked: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists wr_lines_autopick on pr_lines;
create trigger wr_lines_autopick after insert on pr_lines
  for each row execute function wr_lines_autopick();

-- Open material lines of a project that still have something to buy
-- (Still to buy > 0, as Purchasing figures it).
create or replace function wr_open_lines(p_folder uuid) returns table (line_id uuid, still numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  select pl.id,
         (select coalesce(sum(greatest(0, p.quantity - p.pending_reduction - pr_portion_bought(p.id))), 0)
            from pr_line_portions p where p.line_id = pl.id)
    from pr_lines pl join pr_requests r on r.id = pl.request_id
   where r.work_folder_id = p_folder and r.status = 'submitted' and pl.kind = 'material'
$$;

-- The ONE counting function: Preview and Turn on both end here.
-- now = Can buy now; hold = scope known but not started; needs = no scope to
-- go by (none, several to pick from, or no longer in the BOQ).
create or replace function wr_folder_counts(p_folder uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  o record; s jsonb;
  v_now int := 0; v_hold int := 0; v_needs int := 0;
begin
  for o in select * from wr_open_lines(p_folder) where still > 0 loop
    s := wr_line_state(o.line_id);
    if s ->> 'state' = 'now' then v_now := v_now + 1;
    elsif s ->> 'why' = 'not_started' then v_hold := v_hold + 1;
    else v_needs := v_needs + 1;
    end if;
  end loop;
  return jsonb_build_object('now', v_now, 'hold', v_hold, 'needs', v_needs);
end;
$$;

-- The setup page's data.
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
                    from labor_contracts c where c.folder_id = p_folder and c.owner_id = v_owner), '[]'::jsonb));
end;
$$;

-- A uuid from text, or null when the text is not one (a malformed id is a bad
-- setup, never a raw cast error).
create or replace function wr_try_uuid(p_text text) returns uuid
language plpgsql immutable set search_path = public, pg_temp as $$
begin
  return nullif(p_text, '')::uuid;
exception when invalid_text_representation then
  return null;
end;
$$;

-- Save a setup and switch the project on, then pick the open lines. Used by
-- Turn on (for real) and by Preview (inside a sub-transaction that is rolled
-- back), so both count with the same code. Checks nothing about WHO calls.
create or replace function wr_apply(p_owner uuid, p_actor uuid, p_folder uuid, p_setup jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  e jsonb; b record; o record;
  v_assign jsonb := coalesce(p_setup -> 'assign', '[]'::jsonb);
  v_links  jsonb := coalesce(p_setup -> 'contracts', '[]'::jsonb);
  v_started jsonb := coalesce(p_setup -> 'started', '[]'::jsonb);
  v_old text; v_start boolean; v_pos text;
begin
  if not exists (select 1 from wr_boq_scopes(p_folder)) then
    raise exception 'NO_BOQ' using errcode = 'P0001';
  end if;
  if jsonb_typeof(v_assign) <> 'array' or jsonb_typeof(v_links) <> 'array' or jsonb_typeof(v_started) <> 'array' then
    raise exception 'BAD_SETUP' using errcode = 'P0001';
  end if;

  -- validate everything before writing anything
  for e in select * from jsonb_array_elements(v_assign) loop
    if not exists (select 1 from wr_boq_scopes(p_folder) s where s.sub_item_id = e ->> 'sub_item_id') then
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
    if not exists (select 1 from wr_boq_scopes(p_folder) s where s.sub_item_id = e ->> 'sub_item_id') then
      raise exception 'BAD_SCOPE' using errcode = 'P0001';
    end if;
    if not exists (select 1 from labor_contracts c where c.id = wr_try_uuid(e ->> 'labor_contract_id')
                    and c.folder_id = p_folder and c.owner_id = p_owner) then
      raise exception 'BAD_SETUP' using errcode = 'P0001';
    end if;
  end loop;
  for e in select * from jsonb_array_elements(v_started) loop
    if jsonb_typeof(e) <> 'string' or not exists (select 1 from wr_boq_scopes(p_folder) s where s.sub_item_id = e #>> '{}') then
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
  for b in select * from wr_boq_scopes(p_folder) loop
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

-- Preview: "N can be bought now · M on hold · K need a scope", as if the setup
-- were saved. The setup is applied inside a sub-transaction that is always
-- rolled back, so nothing is written; the counts come from the same code as
-- Turn on (wr_apply -> wr_folder_counts).
create or replace function wr_setup_preview(p_folder uuid, p_setup jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := wr_office(p_folder);
  v_res jsonb;
begin
  begin
    v_res := wr_apply(v_owner, auth.uid(), p_folder, coalesce(p_setup, '{}'::jsonb));
    raise exception 'WR_PREVIEW_DONE' using errcode = 'P0001';
  exception when others then
    if sqlerrm <> 'WR_PREVIEW_DONE' then raise; end if;
  end;
  return v_res;
end;
$$;

-- Turn on, or save an edited setup while on. Owner accounts only.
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
  select o.result into v_prev from wr_ops o where o.op_id = p_op and o.owner_id = v_owner;
  if found then return v_prev; end if;
  v_res := wr_apply(v_owner, auth.uid(), p_folder, coalesce(p_setup, '{}'::jsonb));
  insert into wr_ops (op_id, owner_id, actor_id, kind, result) values (p_op, v_owner, auth.uid(), 'turn_on', v_res);
  return v_res;
end;
$$;

-- Turn off: today's behaviour returns; every switch, tag and history row stays.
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
  select o.result into v_prev from wr_ops o where o.op_id = p_op and o.owner_id = v_owner;
  if found then return v_prev; end if;
  update wr_folders set enabled = false, turned_off_by = auth.uid(), turned_off_at = now()
   where work_folder_id = p_folder and enabled;
  v_res := jsonb_build_object('enabled', false);
  insert into wr_ops (op_id, owner_id, actor_id, kind, result) values (p_op, v_owner, auth.uid(), 'turn_off', v_res);
  return v_res;
end;
$$;

-- Internal pieces: only the office functions below call them.
revoke all on function wr_office(uuid)                   from public, anon, authenticated;
revoke all on function wr_fits(uuid)                     from public, anon, authenticated;
revoke all on function wr_autopick(uuid, uuid)           from public, anon, authenticated;
revoke all on function wr_lines_autopick()               from public, anon, authenticated;
revoke all on function wr_open_lines(uuid)               from public, anon, authenticated;
revoke all on function wr_folder_counts(uuid)            from public, anon, authenticated;
revoke all on function wr_try_uuid(text)                 from public, anon, authenticated;
revoke all on function wr_apply(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
-- The office setup calls.
revoke all on function wr_setup(uuid)                    from public, anon;
revoke all on function wr_setup_preview(uuid, jsonb)     from public, anon;
revoke all on function wr_turn_on(uuid, uuid, jsonb)     from public, anon;
revoke all on function wr_turn_off(uuid, uuid)           from public, anon;
grant execute on function wr_setup(uuid)                 to authenticated;
grant execute on function wr_setup_preview(uuid, jsonb)  to authenticated;
grant execute on function wr_turn_on(uuid, uuid, jsonb)  to authenticated;
grant execute on function wr_turn_off(uuid, uuid)        to authenticated;

-- ════ 5. Switches, tagging and the office reads ════════════════════
-- Spec §6.3 (the switches), §6.5 (office screens), §9 (who sees what).
-- All of these are for the office of the PROJECT'S company: `OFFICE_REQUIRED`
-- otherwise (a worker, a team leader, or another company's office alike).
-- Names, ids, % complete and quantities only: no peso leaves through wr_*.

-- The company owner of a project, for the caller if (and only if) the caller is
-- active office staff or an owner of that company.
create or replace function wr_office_req(p_folder uuid) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_owner uuid;
begin
  if auth.uid() is null or not coalesce(pr_is_office(), false) then
    raise exception 'OFFICE_REQUIRED' using errcode = 'P0001';
  end if;
  select f.owner_id into v_owner from folders f where f.id = p_folder;
  if v_owner is null or v_owner is distinct from data_owner_id() then
    raise exception 'OFFICE_REQUIRED' using errcode = 'P0001';
  end if;
  return v_owner;
end;
$$;

-- One scope as the screens show it. Internal: callers have already checked who.
-- now / hold = the open lines (Still to buy > 0) tagged to this scope, by the
-- same rule as wr_line_state.
create or replace function wr_scope_card(p_folder uuid, p_sub text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  b record;
  s record;
  v_open int;
  v_started boolean;
begin
  select * into b from wr_boq_scopes(p_folder) x where x.sub_item_id = p_sub;
  if not found then return null; end if;
  select * into s from wr_scopes w where w.work_folder_id = p_folder and w.sub_item_id = p_sub;
  v_started := coalesce(s.state, 'not_started') = 'started';
  select count(*) into v_open
    from wr_open_lines(p_folder) o join wr_line_scopes t on t.line_id = o.line_id
   where o.still > 0 and t.sub_item_id = p_sub;
  return jsonb_build_object(
    'sub_item_id', p_sub,
    'label', b.sub_label,
    'state', coalesce(s.state, 'not_started'),
    'pct', b.pct,
    'teams', coalesce((select jsonb_agg(x.name order by x.name)
                         from (select distinct t.name from wr_assignments a join pr_teams t on t.id = a.team_id
                                where a.work_folder_id = p_folder and a.sub_item_id = p_sub and a.team_id is not null) x), '[]'::jsonb),
    'positions', coalesce((select jsonb_agg(x.pos order by x.pos)
                             from (select distinct btrim(a.position) as pos from wr_assignments a
                                    where a.work_folder_id = p_folder and a.sub_item_id = p_sub and a.position is not null) x), '[]'::jsonb),
    'now',  case when v_started or not wr_on(p_folder) then v_open else 0 end,
    'hold', case when v_started or not wr_on(p_folder) then 0 else v_open end,
    'changed_by_name', case when s.changed_by is null then null else pr_person_name(s.changed_by) end,
    'changed_at', s.changed_at,
    'changed_via', s.changed_via);
end;
$$;

-- Switch one scope. A change writes one history row (via 'office'); asking for
-- the state it already has writes nothing. Retries with the same op id answer
-- the first time's answer.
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
  select * into b from wr_boq_scopes(p_folder) x where x.sub_item_id = p_sub_item;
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

-- "Start all" for one cost item: starts the scopes of that cost item that are
-- not started (one history row each); the others are left alone.
create or replace function wr_start_all(p_op uuid, p_folder uuid, p_cost_item text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := wr_office_req(p_folder);
  v_prev jsonb;
  b record;
  v_old text;
  v_n int := 0;
  v_res jsonb;
begin
  if p_op is null then
    raise exception 'BAD_OPERATION' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('wr_op:' || p_op::text));
  select o.result into v_prev from wr_ops o where o.op_id = p_op and o.owner_id = v_owner;
  if found then return v_prev; end if;
  if not exists (select 1 from wr_boq_scopes(p_folder) x where x.cost_item_id = p_cost_item) then
    raise exception 'BAD_SCOPE' using errcode = 'P0001';
  end if;
  for b in select * from wr_boq_scopes(p_folder) x where x.cost_item_id = p_cost_item order by x.cost_pos, x.sub_pos loop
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
  v_res := jsonb_build_object('started', v_n);
  insert into wr_ops (op_id, owner_id, actor_id, kind, result) values (p_op, v_owner, auth.uid(), 'start_all', v_res);
  return v_res;
end;
$$;

-- Tag a request line with a scope (source 'office'). The scope must be in the
-- line's own project's BOQ. A tool is never tagged. A change writes one line event.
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
  if not exists (select 1 from wr_boq_scopes(l.work_folder_id) x where x.sub_item_id = p_sub_item) then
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

-- The project picker: the project and its Additional Works, main first.
-- now / hold / needs only when Work Readiness is on for that folder.
create or replace function wr_office_folders(p_project uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_owner uuid := wr_office_req(p_project);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'work_folder_id', x.id, 'name', x.name, 'is_main', x.parent_folder_id is null,
             'has_boq', x.has_boq, 'enabled', x.enabled,
             'now',   case when x.on_ then (x.c ->> 'now')::int else 0 end,
             'hold',  case when x.on_ then (x.c ->> 'hold')::int else 0 end,
             'needs', case when x.on_ then (x.c ->> 'needs')::int else 0 end)
           order by (x.parent_folder_id is not null), x.name, x.id)
      from (select f.id, f.name, f.parent_folder_id,
                   wr_has_boq(f.id) as has_boq,
                   coalesce((select w.enabled from wr_folders w where w.work_folder_id = f.id), false) as enabled,
                   wr_on(f.id) as on_,
                   case when wr_on(f.id) then wr_folder_counts(f.id) end as c
              from folders f
             where f.owner_id = v_owner and (f.id = p_project or f.parent_folder_id = p_project)) x), '[]'::jsonb);
end;
$$;

-- The Scopes screen: tiles, the groups of scope cards in BOQ order, the lines
-- to tag, and whether the caller may see Bought early (owner accounts and
-- Buyer staff only).
create or replace function wr_scopes_view(p_folder uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := wr_office_req(p_folder);
  v_on boolean := wr_on(p_folder);
  v_c jsonb;
begin
  v_c := case when v_on then wr_folder_counts(p_folder) else '{"now":0,"hold":0,"needs":0}'::jsonb end;
  return jsonb_build_object(
    'folder', (select jsonb_build_object('id', f.id, 'name', f.name,
                        'enabled', coalesce((select w.enabled from wr_folders w where w.work_folder_id = f.id), false),
                        'has_boq', wr_has_boq(f.id))
                 from folders f where f.id = p_folder),
    'tiles', v_c,
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object('cost_item_id', g.cost_item_id, 'label', g.cost_label,
                                          'division_no', g.division_no, 'scopes', g.scopes) order by g.cost_pos)
        from (select b.cost_item_id, min(b.cost_label) as cost_label, min(b.division_no) as division_no, min(b.cost_pos) as cost_pos,
                     jsonb_agg(wr_scope_card(p_folder, b.sub_item_id) order by b.sub_pos) as scopes
                from wr_boq_scopes(p_folder) b group by b.cost_item_id) g), '[]'::jsonb),
    'to_tag', case when not v_on then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object(
               'line_id', o.line_id, 'request_id', r.id, 'description', pl.description, 'unit', pl.unit,
               'still_to_buy', o.still,
               'requester_name', pr_person_name(r.requester_id), 'team_name', t.name,
               'why', st.s ->> 'why',
               'pick_from', coalesce((select jsonb_agg(jsonb_build_object('sub_item_id', b.sub_item_id, 'label', b.sub_label) order by b.cost_pos, b.sub_pos)
                                        from wr_boq_scopes(p_folder) b
                                       where tg.sub_item_id is null and b.sub_item_id = any (tg.pick_from)), '[]'::jsonb))
             order by r.received_at, pl.position, o.line_id)
        from wr_open_lines(p_folder) o
        join pr_lines pl on pl.id = o.line_id
        join pr_requests r on r.id = pl.request_id
        left join pr_teams t on t.id = r.team_id
        left join wr_line_scopes tg on tg.line_id = o.line_id
        cross join lateral (select wr_line_state(o.line_id) as s) st
       where o.still > 0 and st.s ->> 'why' in ('needs_scope', 'pick_scope', 'gone')), '[]'::jsonb) end,
    'bought_early_allowed', coalesce(is_owner(), false) or coalesce(pur_buyer(), false));
end;
$$;

-- One scope's pop-up: its card, its open items, its history (newest first).
create or replace function wr_scope_detail(p_folder uuid, p_sub_item text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := wr_office_req(p_folder);
  v_card jsonb := wr_scope_card(p_folder, p_sub_item);
begin
  if v_card is null then
    raise exception 'BAD_SCOPE' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'card', v_card,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'line_id', o.line_id, 'request_id', pl.request_id, 'description', pl.description, 'unit', pl.unit,
               'still_to_buy', o.still, 'state', wr_line_state(o.line_id) ->> 'state')
             order by r.received_at, pl.position, o.line_id)
        from wr_open_lines(p_folder) o
        join pr_lines pl on pl.id = o.line_id
        join pr_requests r on r.id = pl.request_id
        join wr_line_scopes t on t.line_id = o.line_id
       where o.still > 0 and t.sub_item_id = p_sub_item), '[]'::jsonb),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object(
               'from_state', e.from_state, 'to_state', e.to_state, 'via', e.via, 'note', e.note,
               'actor_name', case when e.actor_id is null then null else pr_person_name(e.actor_id) end,
               'created_at', e.created_at)
             order by e.created_at desc, e.id desc)
        from wr_scope_events e
       where e.work_folder_id = p_folder and e.sub_item_id = p_sub_item), '[]'::jsonb));
end;
$$;

-- The state of several lines at once (Purchasing and Materials Quotation read
-- it): only lines of the caller's company are answered.
create or replace function wr_lines_state(p_lines uuid[]) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not coalesce(pr_is_office(), false) then
    raise exception 'OFFICE_REQUIRED' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_object_agg(pl.id::text, wr_line_state(pl.id))
      from pr_lines pl
     where pl.id = any (coalesce(p_lines, '{}'::uuid[])) and pl.owner_id = data_owner_id()), '{}'::jsonb);
end;
$$;

-- The scopes a line may be tagged with, in BOQ order; fits = the line's own
-- contract / team / position points at it (wr_fits).
create or replace function wr_line_options(p_line uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  l record;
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
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'sub_item_id', b.sub_item_id, 'label', b.sub_label, 'cost_label', b.cost_label,
             'fits', exists (select 1 from wr_fits(p_line) f where f.sub_item_id = b.sub_item_id))
           order by b.cost_pos, b.sub_pos)
      from wr_boq_scopes(l.work_folder_id) b), '[]'::jsonb);
end;
$$;

-- The Requests "needs you" count: open material lines of this company's
-- enabled projects that still need a scope (none, several to pick from, or
-- one no longer in the BOQ). (The per-folder counter is wr_folder_counts.)
create or replace function wr_counts() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid;
  f record; o record;
  v_n int := 0;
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
  return jsonb_build_object('needs_scope', v_n);
end;
$$;

revoke all on function wr_office_req(uuid)       from public, anon, authenticated;
revoke all on function wr_scope_card(uuid, text) from public, anon, authenticated;
revoke all on function wr_set_scope(uuid, uuid, text, boolean, text) from public, anon;
revoke all on function wr_start_all(uuid, uuid, text)                from public, anon;
revoke all on function wr_tag_line(uuid, uuid, text)                 from public, anon;
revoke all on function wr_office_folders(uuid)                       from public, anon;
revoke all on function wr_scopes_view(uuid)                          from public, anon;
revoke all on function wr_scope_detail(uuid, text)                   from public, anon;
revoke all on function wr_lines_state(uuid[])                        from public, anon;
revoke all on function wr_line_options(uuid)                         from public, anon;
revoke all on function wr_counts()                                   from public, anon;
grant execute on function wr_set_scope(uuid, uuid, text, boolean, text) to authenticated;
grant execute on function wr_start_all(uuid, uuid, text)                to authenticated;
grant execute on function wr_tag_line(uuid, uuid, text)                 to authenticated;
grant execute on function wr_office_folders(uuid)                       to authenticated;
grant execute on function wr_scopes_view(uuid)                          to authenticated;
grant execute on function wr_scope_detail(uuid, text)                   to authenticated;
grant execute on function wr_lines_state(uuid[])                        to authenticated;
grant execute on function wr_line_options(uuid)                         to authenticated;
grant execute on function wr_counts()                                   to authenticated;

-- ════ 6. Purchasing: the Shopping list's state, early buys, reasons ═══
-- Spec §6.4; the link page's §5 wins: the server NEVER refuses a purchase
-- because of Work Readiness. A purchase that newly covers an on-hold line is
-- recorded as usual; one extra row (wr_early_buys) notes that it was bought
-- early, with the office's reason when it came with one ("Reason missing"
-- otherwise — the phone sends none). Cost, covers, op ids, Cover / funding are
-- exactly what they were: pur_record / pur_correct / pur_replace are NOT
-- touched, and pur_cover_lines is 0097's text plus ONE line. No peso anywhere.

-- Each reason added later is one append-only row (RLS on, no policies).
create table if not exists wr_reason_events (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references profiles(id),
  early_id   uuid not null references wr_early_buys(id),
  actor_id   uuid references profiles(id),
  created_at timestamptz not null default now()
);
alter table wr_reason_events enable row level security;
revoke all on table wr_reason_events from anon, authenticated;

-- Called by pur_cover_lines once the covers are rebuilt. For each request line
-- this purchase now covers that its history did not already have, and that is
-- On hold, notes the early buy. The wrappers below pass the office's reasons
-- in the transaction-local setting dacs.wr_reasons ({request_line_id: reason}).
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
      select distinct c.request_line_id
        from purchase_line_covers c join purchase_lines l on l.id = c.line_id
       where l.purchase_id = p_purchase and c.request_line_id is not null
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

-- A replaced purchase's early-buy rows move to its replacement (pur_replace
-- voids the old purchase, inserts the new one, then sets replaced_by on the old).
create or replace function wr_follow_replace() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  begin
    if new.replaced_by is not null and new.replaced_by is distinct from old.replaced_by then
      update wr_early_buys e set purchase_id = new.replaced_by
       where e.purchase_id = new.id
         -- only the lines the replacement still links; a dropped line's row stays on the old (void) purchase
         and exists (select 1 from purchase_lines pl
                      where pl.purchase_id = new.replaced_by and pl.request_line_id = e.request_line_id)
         and not exists (select 1 from wr_early_buys x where x.purchase_id = new.replaced_by and x.request_line_id = e.request_line_id);
    end if;
  exception when others then
    raise warning 'wr_follow_replace: purchase % not followed: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists wr_follow_replace on purchases;
create trigger wr_follow_replace after update of replaced_by on purchases
  for each row execute function wr_follow_replace();

-- 0097's pur_cover_lines, UNCHANGED, plus one line before the final return.
create or replace function pur_cover_lines(p_purchase uuid, p_actor uuid, p_history jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_hist jsonb := coalesce(p_history, pur_cover_history(p_purchase));
  pu purchases;
  v_buyer uuid;
  v_owner_caller boolean := coalesce(is_owner(), false);
  v_may_buy boolean := pur_buyer();
  v_may_assign boolean;
  v_line record;
  v_req record;
  v_h jsonb;
  v_pick jsonb;
  v_p record;
  v_direct boolean;
  v_picked boolean;
  v_repicked boolean;
  v_had uuid[];
  v_target numeric;
  v_left numeric;
  v_auto numeric;
  v_cap numeric;
  v_take numeric;
  v_extra numeric;
  v_out jsonb := '[]'::jsonb;
begin
  select * into pu from purchases where id = p_purchase;
  v_buyer := coalesce(pu.bought_by, pu.recorded_by);
  v_may_assign := v_may_buy and pur_can_buy(v_buyer, pu.owner_id);
  delete from purchase_line_covers c using purchase_lines l where l.id = c.line_id and l.purchase_id = p_purchase;
  if pu.status <> 'recorded' then
    return v_out;
  end if;

  for v_line in select * from purchase_lines where purchase_id = p_purchase and request_line_id is not null order by line_no loop
    select ln.id, ln.unit, ln.request_id, ln.owner_id, ln.status as line_status, rq.status as request_status into v_req
      from pr_lines ln join pr_requests rq on rq.id = ln.request_id
     where ln.id = v_line.request_line_id for update of ln;
    -- This line's history: its request, and its place among this purchase's
    -- lines for that request (1st line for X ↔ 1st history entry for X), so
    -- a line inserted ahead of it changes nothing.
    v_h := (select e.h from (select h, row_number() over (order by (h ->> 'line_no')::int) rn
                               from jsonb_array_elements(v_hist) h
                              where h ->> 'request_line_id' = v_line.request_line_id::text) e
             where e.rn = (select count(*) from purchase_lines x
                            where x.purchase_id = p_purchase and x.request_line_id = v_line.request_line_id
                              and x.line_no <= v_line.line_no));
    -- A NEW link to a cancelled line or request is refused; a line that was
    -- bought before it was cancelled keeps working (it has history).
    if v_h is null and (v_req.line_status <> 'open' or v_req.request_status <> 'submitted') then
      raise exception 'LINE_CLOSED' using errcode = 'P0001',
        hint = 'Line ' || v_line.line_no || ': that request line was cancelled.';
    end if;
    if not v_may_buy and (v_h is null or v_line.portion_picks is distinct from v_h -> 'picks') then
      raise exception 'BUYER_REQUIRED' using errcode = 'P0001',
        hint = 'Line ' || v_line.line_no || ': linking a purchase to a request needs the Buyer switch.';
    end if;
    v_direct := lower(btrim(v_line.unit)) = lower(btrim(v_req.unit)) and not v_line.substitute;
    v_picked := jsonb_array_length(v_line.portion_picks) > 0;
    -- Picks made in THIS change: none before, or different from before.
    v_repicked := v_picked and (v_h is null or v_line.portion_picks is distinct from v_h -> 'picks');
    -- The portions this line covered before. Any other portion is a new
    -- choice, and another buyer's is the owner's alone to give.
    v_had := coalesce((select array_agg((c ->> 'portion_id')::uuid) from jsonb_array_elements(v_h -> 'covers') c), '{}');
    v_target := case when v_direct then v_line.quantity
                     when v_line.unit_check = 'confirmed' then coalesce(v_line.unit_covers, 0)
                     else 0 end;
    v_left := v_target;
    v_auto := case when v_repicked then 0
                   when v_h is null then v_target
                   else greatest(0, v_target - (v_h ->> 'target')::numeric) end;

    if v_repicked then
      -- The portions picked on the form, in the order given — and only those.
      for v_pick in select value from jsonb_array_elements(v_line.portion_picks) loop
        exit when v_left <= 0;
        select * into v_p from pr_line_portions
         where id = (v_pick ->> 'portion_id')::uuid and line_id = v_line.request_line_id for update;
        if v_p.id is null then
          continue when (v_pick ->> 'portion_id')::uuid = any (v_had);   -- covered before, removed since
          raise exception 'BAD_PORTION' using errcode = 'P0001';
        end if;
        if not (v_p.id = any (v_had)) and not v_owner_caller and v_p.buyer_id is not null and v_p.buyer_id <> v_buyer then
          raise exception 'ASSIGNED_TO_OTHER' using errcode = 'P0001';
        end if;
        v_cap := greatest(0, v_p.quantity - v_p.pending_reduction - pr_portion_bought(v_p.id));
        v_take := least(v_left, (v_pick ->> 'quantity')::numeric, v_cap);
        continue when v_take <= 0;
        insert into purchase_line_covers (owner_id, line_id, request_line_id, portion_id, buyer_id, quantity)
        values (v_line.owner_id, v_line.id, v_line.request_line_id, v_p.id, v_buyer, v_take);
        v_left := v_left - v_take;
        if v_p.buyer_id is null and v_may_assign then
          update pr_line_portions set buyer_id = v_buyer, assigned_by = p_actor, assigned_at = now() where id = v_p.id;
          insert into pr_events (owner_id, request_id, line_id, actor_id, kind, detail)
          values (v_req.owner_id, v_req.request_id, v_req.id, p_actor, 'portion_claimed',
                  jsonb_build_object('portion_id', v_p.id, 'quantity', v_p.quantity, 'to_buyer', pur_person_name(v_buyer),
                                     'by_purchase', p_purchase));
        end if;
      end loop;
    else
      if v_h is not null then
        -- What this line covered before: the same portions, in their old
        -- order, and at most the SAME quantity of each — room freed since
        -- (another purchase voided) never pulls coverage from one week to
        -- another. Nothing is taken over: they were this purchase's already.
        for v_pick in select value from jsonb_array_elements(v_h -> 'covers') loop
          exit when v_left <= 0;
          select * into v_p from pr_line_portions
           where id = (v_pick ->> 'portion_id')::uuid and line_id = v_line.request_line_id for update;
          continue when v_p.id is null;
          v_cap := greatest(0, v_p.quantity - v_p.pending_reduction - pr_portion_bought(v_p.id));
          v_take := least(v_left, (v_pick ->> 'quantity')::numeric, v_cap);
          continue when v_take <= 0;
          insert into purchase_line_covers (owner_id, line_id, request_line_id, portion_id, buyer_id, quantity)
          values (v_line.owner_id, v_line.id, v_line.request_line_id, v_p.id, v_buyer, v_take);
          v_left := v_left - v_take;
        end loop;
      end if;

      -- Quantity the change ADDS, on a line whose picks are unchanged: more
      -- of the picked portions only, up to each pick.
      if v_left > 0 and v_auto > 0 and v_picked then
        for v_pick in select value from jsonb_array_elements(v_line.portion_picks) loop
          exit when v_left <= 0 or v_auto <= 0;
          select * into v_p from pr_line_portions
           where id = (v_pick ->> 'portion_id')::uuid and line_id = v_line.request_line_id for update;
          continue when v_p.id is null;
          if not (v_p.id = any (v_had)) and not v_owner_caller and v_p.buyer_id is not null and v_p.buyer_id <> v_buyer then
            raise exception 'ASSIGNED_TO_OTHER' using errcode = 'P0001';
          end if;
          v_cap := greatest(0, v_p.quantity - v_p.pending_reduction - pr_portion_bought(v_p.id));
          v_take := least(v_left, v_auto, v_cap,
                          (v_pick ->> 'quantity')::numeric - (select coalesce(sum(c.quantity), 0) from purchase_line_covers c
                                                               where c.line_id = v_line.id and c.portion_id = v_p.id));
          continue when v_take <= 0;
          insert into purchase_line_covers (owner_id, line_id, request_line_id, portion_id, buyer_id, quantity)
          values (v_line.owner_id, v_line.id, v_line.request_line_id, v_p.id, v_buyer, v_take);
          v_left := v_left - v_take;
          v_auto := v_auto - v_take;
          if v_p.buyer_id is null and v_may_assign then
            update pr_line_portions set buyer_id = v_buyer, assigned_by = p_actor, assigned_at = now() where id = v_p.id;
            insert into pr_events (owner_id, request_id, line_id, actor_id, kind, detail)
            values (v_req.owner_id, v_req.request_id, v_req.id, p_actor, 'portion_claimed',
                    jsonb_build_object('portion_id', v_p.id, 'quantity', v_p.quantity, 'to_buyer', pur_person_name(v_buyer),
                                       'by_purchase', p_purchase));
          end if;
        end loop;
      end if;
    end if;

    -- Then automatically (a line without picks), up to v_auto: own,
    -- unassigned, (owner only) others'.
    if v_left > 0 and v_auto > 0 and not v_picked then
      for v_p in
        select p.* from pr_line_portions p join pr_batches b on b.id = p.batch_id
         where p.line_id = v_line.request_line_id
           and (p.buyer_id = v_buyer
                or (p.buyer_id is null and v_may_assign)
                or (p.buyer_id is not null and v_owner_caller))
         order by case when p.buyer_id = v_buyer then 0 when p.buyer_id is null then 1 else 2 end,
                  b.cutoff_at, p.created_at, p.id
         for update of p
      loop
        exit when v_left <= 0 or v_auto <= 0;
        v_cap := greatest(0, v_p.quantity - v_p.pending_reduction - pr_portion_bought(v_p.id));
        v_take := least(v_left, v_auto, v_cap);
        continue when v_take <= 0;
        insert into purchase_line_covers (owner_id, line_id, request_line_id, portion_id, buyer_id, quantity)
        values (v_line.owner_id, v_line.id, v_line.request_line_id, v_p.id, v_buyer, v_take);
        v_left := v_left - v_take;
        v_auto := v_auto - v_take;
        if v_p.buyer_id is null then
          update pr_line_portions set buyer_id = v_buyer, assigned_by = p_actor, assigned_at = now() where id = v_p.id;
          insert into pr_events (owner_id, request_id, line_id, actor_id, kind, detail)
          values (v_req.owner_id, v_req.request_id, v_req.id, p_actor, 'portion_claimed',
                  jsonb_build_object('portion_id', v_p.id, 'quantity', v_p.quantity, 'to_buyer', pur_person_name(v_buyer),
                                     'by_purchase', p_purchase));
        end if;
      end loop;
    end if;
    v_extra := case when v_direct then v_line.quantity - (v_target - v_left) else 0 end;
    -- The line's target did not rise since its history: the extra comes from
    -- the request shrinking after buying — say so, never ask the person
    -- fixing a price for a buying reason they never had.
    if v_extra > 0 and v_h is not null and v_target <= (v_h ->> 'target')::numeric and btrim(v_line.extra_reason) = '' then
      update purchase_lines set extra_reason = 'The request was reduced after this was bought',
                                extra_location = coalesce(extra_location, 'project')
       where id = v_line.id
      returning * into v_line;
    end if;
    if v_extra > 0 and (btrim(v_line.extra_reason) = '' or v_line.extra_location is null) then
      raise exception 'EXTRA_REASON_REQUIRED' using errcode = 'P0001',
        hint = 'Line ' || v_line.line_no || ': ' || v_extra || ' more than ' || case when v_picked then 'the portions picked' else 'Still to buy' end || '.';
    end if;
    update purchase_lines
       set covered_qty = v_target - v_left,
           extra_qty = v_extra,
           unit_check = case when v_direct then 'none' when unit_check = 'confirmed' then 'confirmed' else 'pending' end
     where id = v_line.id;
    v_out := v_out || jsonb_build_object('line', v_line.line_no, 'covered', v_target - v_left, 'extra', v_extra,
                                         'unit_check', case when v_direct then 'none' when v_line.unit_check = 'confirmed' then 'confirmed' else 'pending' end);
  end loop;
  perform wr_note_early(p_purchase, p_actor, v_hist);
  return v_out;
end;
$$;

-- 0104's pur_shopping_list, UNCHANGED, plus one key in the line: the line's state.
create or replace function pur_shopping_list(p_batch uuid default null, p_folder uuid default null, p_scope text default 'open')
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_owner uuid;
  v_on boolean;
  v_wh uuid;
begin
  if not pur_buyer() then
    raise exception 'BUYER_REQUIRED' using errcode = 'P0001';
  end if;
  v_owner := data_owner_id();
  v_on := stk_on(v_owner);
  v_wh := (select id from stk_locations where owner_id = v_owner and kind = 'warehouse');
  return (
    select coalesce(jsonb_agg(x.doc order by x.urgent desc, x.needed_by nulls last, x.first_cutoff nulls last, x.project_name, x.received_at, x.position), '[]'::jsonb)
      from (
        select l.urgent, l.needed_by, l.position, r.received_at, f.name as project_name,
               (select min(b.cutoff_at) from pr_line_portions p join pr_batches b on b.id = p.batch_id
                 where p.line_id = l.id and (p_batch is null or p.batch_id = p_batch)) as first_cutoff,
               jsonb_build_object(
                 'line_id', l.id, 'request_id', r.id, 'kind', l.kind,
                 'description', l.description, 'spec', l.spec, 'unit', l.unit, 'category', l.category,
                 'catalog_item_id', l.catalog_item_id, 'catalog_name', c.name,
                 'urgent', l.urgent, 'urgent_reason', l.urgent_reason, 'needed_by', l.needed_by, 'notes', l.notes,
                 'project_id', r.folder_id, 'project_name', f.name, 'work_id', r.work_folder_id,
                 'work_name', case when r.work_folder_id = r.folder_id then 'Main Contract' else w.name end,
                 'requester_name', pr_person_name(r.requester_id),
                 'scope', wr_line_state(l.id),
                 'needed', (select coalesce(sum(p.quantity - p.pending_reduction), 0) from pr_line_portions p where p.line_id = l.id),
                 'bought', pr_line_purchased(l.id),
                 'from_stock', pr_line_from_stock(l.id),
                 'in_warehouse', case when v_on and v_wh is not null and l.catalog_item_id is not null
                                      then stk_item_balance(v_owner, l.catalog_item_id, v_wh) else 0 end,
                 'in_warehouse_unit', c.unit,
                 'still_to_buy', (select coalesce(sum(greatest(0, p.quantity - p.pending_reduction - pr_portion_bought(p.id))), 0)
                                    from pr_line_portions p where p.line_id = l.id),
                 'extra', (select coalesce(sum(pl.extra_qty), 0) from purchase_lines pl join purchases pu on pu.id = pl.purchase_id
                            where pl.request_line_id = l.id and pu.status = 'recorded'),
                 'unit_checks', (select count(*) from purchase_lines pl join purchases pu on pu.id = pl.purchase_id
                                  where pl.request_line_id = l.id and pu.status = 'recorded' and pl.unit_check = 'pending'),
                 'portions', (
                   select coalesce(jsonb_agg(jsonb_build_object(
                            'id', p.id, 'batch_id', p.batch_id, 'cutoff_at', b.cutoff_at, 'purchase_on', b.purchase_on,
                            'delivery_on', b.delivery_on, 'quantity', p.quantity, 'pending_reduction', p.pending_reduction,
                            'bought', pr_portion_purchased(p.id),
                            'from_stock', pr_portion_from_stock(p.id),
                            'still_to_buy', greatest(0, p.quantity - p.pending_reduction - pr_portion_bought(p.id)),
                            'arranged', p.arranged_at is not null,
                            'buyer_id', p.buyer_id, 'buyer_name', case when p.buyer_id is null then null else pur_person_name(p.buyer_id) end,
                            'mine', p.buyer_id = auth.uid(), 'assigned_at', p.assigned_at,
                            'changed', p.assigned_at is not null and exists (
                               select 1 from pr_events e
                                where e.line_id = l.id and e.created_at > p.assigned_at
                                  and e.kind in ('quantity_changed', 'office_quantity_changed', 'conflict_resolved',
                                                 'line_cancelled', 'office_line_cancelled', 'reduction_resolved')))
                          order by b.cutoff_at, p.created_at), '[]'::jsonb)
                     from pr_line_portions p join pr_batches b on b.id = p.batch_id
                    where p.line_id = l.id and (p_batch is null or p.batch_id = p_batch))
               ) as doc
          from pr_lines l
          join pr_requests r on r.id = l.request_id
          join folders f on f.id = r.folder_id
          join folders w on w.id = r.work_folder_id
          left join pr_catalog_items c on c.id = l.catalog_item_id
         where l.owner_id = v_owner
           and (p_folder is null or r.folder_id = p_folder)
           and (p_batch is null or exists (select 1 from pr_line_portions p where p.line_id = l.id and p.batch_id = p_batch))
           and (coalesce(p_scope, 'open') = 'all'
                or (l.status = 'open' and r.status = 'submitted'
                    and exists (select 1 from pr_line_portions p
                                 where p.line_id = l.id and (p_batch is null or p.batch_id = p_batch)
                                   and p.quantity - p.pending_reduction - pr_portion_bought(p.id) > 0))
                or exists (select 1 from purchase_lines pl join purchases pu on pu.id = pl.purchase_id
                            where pl.request_line_id = l.id and pu.status = 'recorded' and pl.unit_check = 'pending'))
         order by l.urgent desc, l.needed_by nulls last, first_cutoff nulls last, f.name, r.received_at, l.position
         limit 500
      ) x);
end;
$$;

-- A reasons object from a caller: {request_line_id: reason}; each reason a
-- string; trimmed, blank = absent, over 300 characters = BAD_REASON. Null / none = {}.
create or replace function wr_clean_reasons(p_reasons jsonb) returns jsonb
language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v_out jsonb := '{}'::jsonb;
  k text;
  v jsonb;
  t text;
begin
  if p_reasons is null or jsonb_typeof(p_reasons) = 'null' then
    return v_out;
  end if;
  if jsonb_typeof(p_reasons) <> 'object' then
    raise exception 'BAD_REASON' using errcode = 'P0001';
  end if;
  for k, v in select * from jsonb_each(p_reasons) loop
    if jsonb_typeof(v) <> 'string' then
      raise exception 'BAD_REASON' using errcode = 'P0001';
    end if;
    t := btrim(v #>> '{}');
    if char_length(t) > 300 then
      raise exception 'BAD_REASON' using errcode = 'P0001';
    end if;
    if t = '' then
      continue;   -- a blank reason is no reason: the line is recorded as "Reason missing"
    end if;
    v_out := v_out || jsonb_build_object(coalesce(wr_try_uuid(btrim(k))::text, btrim(k)), t);
  end loop;
  return v_out;
end;
$$;

-- The three recording paths, with the office's reasons. Each sets
-- dacs.wr_reasons for this transaction only, returns the pur_* answer
-- UNCHANGED and clears the setting. Only a malformed reason is refused here;
-- every other answer (and refusal) is pur_*'s own.
create or replace function wr_pur_record(p_op uuid, p_body jsonb, p_reasons jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_res jsonb;
begin
  perform set_config('dacs.wr_reasons', wr_clean_reasons(p_reasons)::text, true);
  v_res := pur_record(p_op, p_body);
  perform set_config('dacs.wr_reasons', '', true);
  return v_res;
end;
$$;

create or replace function wr_pur_correct(p_op uuid, p_purchase uuid, p_body jsonb, p_reason text, p_reasons jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_res jsonb;
begin
  perform set_config('dacs.wr_reasons', wr_clean_reasons(p_reasons)::text, true);
  v_res := pur_correct(p_op, p_purchase, p_body, p_reason);
  perform set_config('dacs.wr_reasons', '', true);
  return v_res;
end;
$$;

create or replace function wr_pur_replace(p_op uuid, p_purchase uuid, p_body jsonb, p_reason text, p_reasons jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_res jsonb;
begin
  perform set_config('dacs.wr_reasons', wr_clean_reasons(p_reasons)::text, true);
  v_res := pur_replace(p_op, p_purchase, p_body, p_reason);
  perform set_config('dacs.wr_reasons', '', true);
  return v_res;
end;
$$;

-- The Bought early list: purchases (recorded ones only) that newly covered an
-- on-hold line. Owner accounts and buyers only. NO amounts of any kind.
create or replace function wr_bought_early(p_folder uuid default null, p_purchase uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid;
  v_owner_acct boolean;
begin
  if auth.uid() is null then
    raise exception 'BUYER_OR_OWNER' using errcode = 'P0001';
  end if;
  v_owner_acct := coalesce(is_owner(), false);
  if not (v_owner_acct or coalesce(pur_buyer(), false)) then
    raise exception 'BUYER_OR_OWNER' using errcode = 'P0001';
  end if;
  v_owner := data_owner_id();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', e.id, 'purchase_id', e.purchase_id, 'purchase_date', pu.purchase_date, 'supplier', pu.supplier,
             'request_line_id', e.request_line_id, 'description', pl.description, 'scope_label', e.scope_label,
             'reason', e.reason, 'via', e.via,
             'recorded_by_name', pur_person_name(e.recorded_by), 'recorded_at', e.recorded_at,
             'reason_by_name', case when e.reason_by is null then null else pur_person_name(e.reason_by) end,
             'can_add_reason', coalesce(e.reason is null and (v_owner_acct or e.recorded_by = auth.uid() or pu.recorded_by = auth.uid()), false))
           order by e.recorded_at desc, e.id), '[]'::jsonb)
      from wr_early_buys e
      join purchases pu on pu.id = e.purchase_id
      join pr_lines pl on pl.id = e.request_line_id
      join pr_requests r on r.id = pl.request_id
     where e.owner_id = v_owner
       and pu.status = 'recorded'
       -- only while the purchase still links the line (a shrunk request stays listed)
       and exists (select 1 from purchase_lines x where x.purchase_id = e.purchase_id and x.request_line_id = e.request_line_id)
       and (p_folder is null or r.work_folder_id = p_folder)
       and (p_purchase is null or e.purchase_id = p_purchase));
end;
$$;

-- The reason is added ONCE, later, by the buyer who recorded the purchase or
-- an owner account; the step is logged (wr_reason_events, append-only).
create or replace function wr_add_reason(p_op uuid, p_early uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid;
  v_prev jsonb;
  e wr_early_buys;
  pu purchases;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_res jsonb;
begin
  if auth.uid() is null then
    raise exception 'NOT_ALLOWED' using errcode = 'P0001';
  end if;
  if p_op is null then
    raise exception 'BAD_OPERATION' using errcode = 'P0001';
  end if;
  v_owner := data_owner_id();
  perform pg_advisory_xact_lock(hashtext('wr_op:' || p_op::text));
  select o.result into v_prev from wr_ops o where o.op_id = p_op and o.owner_id = v_owner;
  if found then return v_prev; end if;
  select * into e from wr_early_buys where id = p_early and owner_id = v_owner for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  select * into pu from purchases where id = e.purchase_id;
  if pu.status <> 'recorded' then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not (coalesce(is_owner(), false) or e.recorded_by = auth.uid() or pu.recorded_by = auth.uid()) then
    raise exception 'NOT_ALLOWED' using errcode = 'P0001';
  end if;
  if e.reason is not null then
    raise exception 'REASON_SET' using errcode = 'P0001';
  end if;
  if char_length(v_reason) not between 1 and 300 then
    raise exception 'BAD_REASON' using errcode = 'P0001';
  end if;
  update wr_early_buys set reason = v_reason, reason_by = auth.uid(), reason_at = now() where id = p_early;
  insert into wr_reason_events (owner_id, early_id, actor_id) values (v_owner, p_early, auth.uid());
  v_res := jsonb_build_object('id', p_early, 'reason', v_reason, 'reason_by_name', pur_person_name(auth.uid()),
                              'reason_at', (select reason_at from wr_early_buys where id = p_early), 'can_add_reason', false);
  insert into wr_ops (op_id, owner_id, actor_id, kind, result) values (p_op, v_owner, auth.uid(), 'add_reason', v_res);
  return v_res;
end;
$$;

-- Who may call what. (create or replace keeps the two replaced functions'
-- permissions; restated so they can never drift.)
revoke all on function wr_note_early(uuid, uuid, jsonb)     from public, anon, authenticated;
revoke all on function wr_follow_replace()                  from public, anon, authenticated;
revoke all on function wr_clean_reasons(jsonb)              from public, anon, authenticated;
revoke all on function pur_cover_lines(uuid, uuid, jsonb)   from public, anon, authenticated;
revoke all on function pur_shopping_list(uuid, uuid, text)  from public, anon;
grant execute on function pur_shopping_list(uuid, uuid, text) to authenticated;
revoke all on function wr_pur_record(uuid, jsonb, jsonb)                      from public, anon;
revoke all on function wr_pur_correct(uuid, uuid, jsonb, text, jsonb)         from public, anon;
revoke all on function wr_pur_replace(uuid, uuid, jsonb, text, jsonb)         from public, anon;
revoke all on function wr_bought_early(uuid, uuid)                            from public, anon;
revoke all on function wr_add_reason(uuid, uuid, text)                        from public, anon;
grant execute on function wr_pur_record(uuid, jsonb, jsonb)                   to authenticated;
grant execute on function wr_pur_correct(uuid, uuid, jsonb, text, jsonb)      to authenticated;
grant execute on function wr_pur_replace(uuid, uuid, jsonb, text, jsonb)      to authenticated;
grant execute on function wr_bought_early(uuid, uuid)                         to authenticated;
grant execute on function wr_add_reason(uuid, uuid, text)                     to authenticated;
