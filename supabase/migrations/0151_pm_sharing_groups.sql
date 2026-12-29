-- 0151 — Profit Sharing groups: a named set of projects.
--
-- Project Management → Profit Sharing → Groups. The main owner ticks several completed
-- projects, sees one combined total and saves the set with a name.
-- Spec: docs/superpowers/specs/2026-12-28-profit-sharing-groups-design.md
--
--   A group holds its NAME and WHICH PROJECTS are in it, never an amount. Its total is
--   worked out on the page each time (PMShare.combine), so it follows later payments,
--   costs and split changes. Outside the money model: nothing here is a payout, a bill
--   or an amount owed, and no money function reads it.
--
--   Save and remove: the main owner only (pm_main_owner_id, 0098).
--   Read: owner-role accounts of the same company (pm_owner_company, 0098).
--   Everyone else: nothing. The table has RLS on, no policies and no privileges.
--
-- Changes no existing table, function, policy or row. Run after 0098.
-- Safe to run twice.

-- ── 1. Table ──────────────────────────────────────────────────────────
create table if not exists pm_sharing_groups (
  id               uuid primary key,              -- made by the browser, so a retry saves once
  company_owner_id uuid not null,
  name             text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  project_ids      uuid[] not null check (cardinality(project_ids) between 1 and 200),
  version          int  not null default 1 check (version >= 1),
  created_by       uuid not null,
  created_at       timestamptz not null default now(),
  updated_by       uuid not null,
  updated_at       timestamptz not null default now(),
  removed_by       uuid,
  removed_at       timestamptz,                   -- null = live
  check ((removed_at is null) = (removed_by is null))
);
comment on table pm_sharing_groups is
  'Profit Sharing groups: a name and the projects in it, never an amount. Written only by pm_sg_save / pm_sg_remove.';

-- Two live groups of one company cannot share a name (capital letters aside).
create unique index if not exists pm_sharing_groups_name_uq
  on pm_sharing_groups (company_owner_id, lower(name)) where removed_at is null;

-- ── 2. Functions ──────────────────────────────────────────────────────
create or replace function pm_sg_json(g pm_sharing_groups) returns jsonb
language sql stable set search_path = public, pg_temp as $$
  select jsonb_build_object('id', g.id, 'name', g.name, 'project_ids', to_jsonb(g.project_ids),
                            'version', g.version, 'updated_at', g.updated_at)
$$;

create or replace function pm_sg_list() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_co uuid := pm_owner_company();
begin
  return coalesce((select jsonb_agg(pm_sg_json(g) order by lower(g.name), g.id)
                     from pm_sharing_groups g
                    where g.company_owner_id = v_co and g.removed_at is null), '[]'::jsonb);
end;
$$;

-- Version 0 creates; any other version changes the group that has it.
create or replace function pm_sg_save(p_id uuid, p_expected_version int, p_name text, p_project_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_co   uuid := pm_main_owner_id();
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_ids  uuid[];
  g      pm_sharing_groups;
begin
  if p_id is null or p_expected_version is null or p_expected_version < 0 then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_name = '' then raise exception 'NAME_REQUIRED' using errcode = 'P0001'; end if;
  if char_length(v_name) > 60 then raise exception 'NAME_TOO_LONG' using errcode = 'P0001'; end if;
  -- Sorted and distinct, so "the same projects" is one comparison.
  select array_agg(d.x order by d.x) into v_ids
    from (select distinct u.x from unnest(p_project_ids) u(x) where u.x is not null) d;
  if v_ids is null then raise exception 'NO_PROJECTS' using errcode = 'P0001'; end if;
  if cardinality(v_ids) > 200 then raise exception 'TOO_MANY_PROJECTS' using errcode = 'P0001'; end if;

  -- One save at a time per company: the same new group sent twice at once is one group.
  perform pg_advisory_xact_lock(hashtextextended('pm_sharing_groups:' || v_co::text, 0));

  select * into g from pm_sharing_groups where id = p_id for update;
  if found then
    if g.company_owner_id <> v_co or g.removed_at is not null then
      raise exception 'NOT_FOUND' using errcode = 'P0001';
    end if;
    -- The same save sent again (its first answer was lost), or nothing to change.
    if g.name = v_name and g.project_ids = v_ids and g.version in (p_expected_version, p_expected_version + 1) then
      return pm_sg_json(g);
    end if;
    if g.version <> p_expected_version then raise exception 'GROUP_CHANGED' using errcode = 'P0001'; end if;
  elsif p_expected_version > 0 then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  if exists (select 1 from unnest(v_ids) u(x)
              where not exists (select 1 from pm_project_companies m where m.project_id = u.x)) then
    raise exception 'PROJECT_UNMAPPED' using errcode = 'P0001';
  end if;
  if exists (select 1 from pm_project_companies m where m.project_id = any (v_ids) and m.company_owner_id <> v_co) then
    raise exception 'WRONG_COMPANY' using errcode = 'P0001';
  end if;
  if exists (select 1 from pm_sharing_groups o
              where o.company_owner_id = v_co and o.removed_at is null and o.id <> p_id and lower(o.name) = lower(v_name)) then
    raise exception 'NAME_TAKEN' using errcode = 'P0001';
  end if;

  if g.id is null then
    insert into pm_sharing_groups (id, company_owner_id, name, project_ids, created_by, updated_by)
    values (p_id, v_co, v_name, v_ids, auth.uid(), auth.uid())
    returning * into g;
  else
    update pm_sharing_groups
       set name = v_name, project_ids = v_ids, version = version + 1, updated_by = auth.uid(), updated_at = now()
     where id = p_id
    returning * into g;
  end if;
  return pm_sg_json(g);
end;
$$;

-- Removes the group only. The projects are not touched and the row is kept, marked.
create or replace function pm_sg_remove(p_id uuid, p_expected_version int) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_co uuid := pm_main_owner_id(); g pm_sharing_groups;
begin
  select * into g from pm_sharing_groups where id = p_id and company_owner_id = v_co for update;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  if g.removed_at is null then
    if g.version is distinct from p_expected_version then
      raise exception 'GROUP_CHANGED' using errcode = 'P0001';
    end if;
    update pm_sharing_groups set removed_by = auth.uid(), removed_at = now() where id = p_id;
  end if;
  return jsonb_build_object('id', p_id, 'removed', true);
end;
$$;

-- ── 3. Privileges ─────────────────────────────────────────────────────
alter table pm_sharing_groups enable row level security;
revoke all on table pm_sharing_groups from public, anon, authenticated;
revoke all on function pm_sg_json(pm_sharing_groups) from public, anon, authenticated;
revoke all on function pm_sg_list(), pm_sg_save(uuid, int, text, uuid[]), pm_sg_remove(uuid, int) from public, anon;
grant execute on function pm_sg_list(), pm_sg_save(uuid, int, text, uuid[]), pm_sg_remove(uuid, int) to authenticated;
