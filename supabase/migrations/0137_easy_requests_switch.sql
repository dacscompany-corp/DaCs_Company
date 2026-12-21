-- ════════════════════════════════════════════════════════════════════
-- 0137 — Easy Requests switch (a simpler Requests tab for chosen workers)
-- ════════════════════════════════════════════════════════════════════
--
-- Owner decisions, 15 Dec 2026: the main owner switches "Easy Requests" on
-- or off per worker or team leader. A worker with the switch on sees a
-- simpler Requests tab in the WorkMate phone app; the request engine and
-- everything the office sees are unchanged. A worker with it off sees no
-- difference.
--
-- Outside the money model: no peso column, and nothing here feeds
-- Spent / Earned / Profit.
--
-- "Main owner" = role owner, owner_id null, status active (ojt_is_main_owner,
-- 0129). Never read profiles.allowed_modules for this switch.
--
-- Same pattern as the OJT switch (0129), without an events table:
--   req_easy_accounts       a row present = the switch is on
--   req_easy_me()           the caller's own switch
--   req_easy_set()          main owner turns it on or off for one person
--   req_easy_company_list() the company's switched-on people (office only)
--
-- Spec: docs/superpowers/specs/2026-12-15-workmate-easy-requests-design.md (§5.1)
-- Test: supabase/tests/easy_requests.pglite.mjs
-- Run after 0129 (it needs ojt_is_main_owner; it does not need 0136).
-- Idempotent: safe to re-run.
-- ════════════════════════════════════════════════════════════════════

-- A row present = Easy Requests is on for that person.
create table if not exists req_easy_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  owner_id uuid not null,
  set_by uuid not null,
  set_at timestamptz not null default now()
);

alter table req_easy_accounts enable row level security;

-- No policies: only the security-definer functions below touch it.
-- Roles named explicitly (Supabase grants new tables to anon/authenticated).
revoke all on req_easy_accounts from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on req_easy_accounts from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on req_easy_accounts from authenticated';
  end if;
end $$;

-- The caller's own switch.
create or replace function req_easy_me() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from req_easy_accounts where user_id = auth.uid())
$$;

-- Main owner turns Easy Requests on or off for one person of their own company.
create or replace function req_easy_set(p_user uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_role text;
begin
  if not ojt_is_main_owner() then
    raise exception 'NOT_MAIN_OWNER' using errcode = 'P0001';
  end if;
  select role into v_role from profiles where id = p_user and owner_id = auth.uid();
  if not found then
    raise exception 'USER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_role is null or v_role not in ('worker', 'teamLeader') then
    raise exception 'EASY_ROLE_NOT_ALLOWED' using errcode = 'P0001';
  end if;

  if coalesce(p_on, false) then
    insert into req_easy_accounts (user_id, owner_id, set_by)
    values (p_user, auth.uid(), auth.uid())
    on conflict (user_id) do nothing;
  else
    delete from req_easy_accounts where user_id = p_user;
  end if;
  return jsonb_build_object('user_id', p_user, 'easy', coalesce(p_on, false));
end $$;

-- The switched-on people of the caller's company (office accounts only).
create or replace function req_easy_company_list() returns uuid[]
language plpgsql stable security definer set search_path = public as $$
declare
  v_company uuid;
begin
  if is_owner() then
    v_company := auth.uid();
  elsif is_staff() then
    select owner_id into v_company from profiles where id = auth.uid();
  end if;
  if v_company is null then
    raise exception 'NOT_ADMIN' using errcode = 'P0001';
  end if;
  return coalesce((select array_agg(user_id order by user_id)
                     from req_easy_accounts where owner_id = v_company), '{}'::uuid[]);
end $$;

-- Grants: authenticated only (Supabase also grants new functions to anon directly).
revoke all on function req_easy_me() from public;
revoke all on function req_easy_set(uuid, boolean) from public;
revoke all on function req_easy_company_list() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke execute on function req_easy_me() from anon';
    execute 'revoke execute on function req_easy_set(uuid, boolean) from anon';
    execute 'revoke execute on function req_easy_company_list() from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function req_easy_me() to authenticated';
    execute 'grant execute on function req_easy_set(uuid, boolean) to authenticated';
    execute 'grant execute on function req_easy_company_list() to authenticated';
  end if;
end $$;
