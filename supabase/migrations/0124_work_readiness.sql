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
     limit 1)
  select ci ->> 'id',
         coalesce(ci ->> 'label', ''),
         ci ->> 'divisionNo',
         (cio.n)::int,
         si ->> 'id',
         coalesce(si ->> 'label', ''),
         (sio.n)::int,
         (select case when sum(x.t) > 0
                      then round(greatest(0, least(1, sum(x.t * x.pc / 100) / sum(x.t))) * 100, 4) end
            from (select ll_num(l -> 'qty')
                           * ((case when ll_truthy(l -> 'materialOverride') then 0 else ll_num(l -> 'materialRate') end)
                            + (case when ll_truthy(l -> 'laborOverride') then 0 else ll_num(l -> 'laborRate') end)) as t,
                         ll_num(l -> 'percentCompletion') as pc
                    from jsonb_array_elements(case when jsonb_typeof(si -> 'lineItems') = 'array'
                                                   then si -> 'lineItems' else '[]'::jsonb end) l) x)
    from doc
    cross join lateral jsonb_array_elements(case when jsonb_typeof(doc.cost_items) = 'array'
                                                 then doc.cost_items else '[]'::jsonb end) with ordinality as cio(ci, n)
    cross join lateral jsonb_array_elements(case when jsonb_typeof(ci -> 'subItems') = 'array'
                                                 then ci -> 'subItems' else '[]'::jsonb end) with ordinality as sio(si, n)
   where nullif(si ->> 'id', '') is not null
   order by cio.n, sio.n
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
