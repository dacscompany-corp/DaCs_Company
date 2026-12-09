-- ════════════════════════════════════════════════════════════════════
-- 0129 — OJT accounts and the Office place (attendance)
-- ════════════════════════════════════════════════════════════════════
--
-- Owner decisions, 3 Dec 2026: OJT interns clock in at a fenced Office
-- (a place, not a project). The main owner switches OJT on or off per
-- person; an OJT account may look at the office screens but not change
-- them. Crew (non-OJT) behaviour is unchanged.
--
-- Outside the money model, like all of attendance: no peso column, and
-- nothing here feeds Spent / Earned / Profit.
--
-- "Main owner" = role owner, owner_id null, status active. Never read
-- profiles.allowed_modules for OJT.
--
-- Sections (later tasks append to this same file):
--   1. OJT switch, Office table, new columns and checks      (this section)
--   2-4. appended by later tasks
--
-- Spec: docs/superpowers/specs/2026-12-03-ojt-office-attendance-design.md
-- Test: supabase/tests/ojt_office.pglite.mjs
-- Idempotent: safe to re-run.
-- ════════════════════════════════════════════════════════════════════

-- ── 1. OJT switch, Office table, new columns ─────────────────────────

-- A row present = OJT is on for that person.
create table if not exists ojt_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  owner_id uuid not null,
  set_by uuid not null,
  set_at timestamptz not null default now()
);

-- Append-only log of every change of the switch.
create table if not exists ojt_events (
  id bigint generated always as identity primary key,
  owner_id uuid not null,
  user_id uuid not null,
  turned_on boolean not null,
  by_user uuid not null,
  at timestamptz not null default now()
);

alter table ojt_accounts enable row level security;
alter table ojt_events enable row level security;

-- No policies: only the security-definer functions below touch them.
-- Roles named explicitly (Supabase grants new tables to anon/authenticated).
revoke all on ojt_accounts from public;
revoke all on ojt_events from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on ojt_accounts, ojt_events from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on ojt_accounts, ojt_events from authenticated';
  end if;
end $$;

-- The Office: a fenced place interns clock in at.
create table if not exists att_offices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  name text not null,
  active boolean not null default true,
  created_at timestamptz default now(),
  created_by uuid,
  updated_at timestamptz default now(),
  constraint att_offices_name_ck check (btrim(name) <> '' and length(name) <= 80)
);
create unique index if not exists att_offices_name_uniq
  on att_offices (owner_id, lower(btrim(name)));

alter table att_offices enable row level security;

-- Reads only. Writes go through att_office_save.
drop policy if exists att_offices_admin_select on att_offices;
create policy att_offices_admin_select on att_offices for select
  using ((is_owner() or is_staff()) and can_access(owner_id));
drop policy if exists att_offices_worker_select on att_offices;
create policy att_offices_worker_select on att_offices for select
  using (is_worker() and owner_id = attendance_data_owner());

revoke all on att_offices from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on att_offices from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on att_offices from authenticated';
    execute 'grant select on att_offices to authenticated';
  end if;
end $$;

-- Where an Office fence and an Office Time In / Time Out are stored.
alter table attendance_project_geofence
  add column if not exists office_id uuid references att_offices(id);
alter table attendance_records
  add column if not exists timein_office_id uuid references att_offices(id);
alter table attendance_records
  add column if not exists timeout_office_id uuid references att_offices(id);

-- 'office' is a third place kind: it needs its office id and no project id;
-- 'pc' and 'pm' must now have no office id. (Drop and re-add by name.)
alter table attendance_project_geofence drop constraint if exists attendance_geofence_system_ck;
alter table attendance_project_geofence add constraint attendance_geofence_system_ck
  check (project_system = any (array['pc'::text, 'pm'::text, 'office'::text]));  -- 0129

alter table attendance_project_geofence drop constraint if exists attendance_geofence_target_ck;
alter table attendance_project_geofence add constraint attendance_geofence_target_ck check (  -- 0129
     (project_system = 'pc'     and folder_id is not null and pm_project_id is null and office_id is null)
  or (project_system = 'pm'     and pm_project_id is not null and folder_id is null and office_id is null)
  or (project_system = 'office' and office_id is not null and folder_id is null and pm_project_id is null));

alter table attendance_records drop constraint if exists attendance_timein_project_ck;
alter table attendance_records add constraint attendance_timein_project_ck check (  -- 0129
  (
     (timein_project_system is null and timein_folder_id is null and timein_pm_project_id is null and timein_office_id is null)
  or (timein_project_system = 'pc' and timein_folder_id is not null and timein_pm_project_id is null and timein_office_id is null)
  or (timein_project_system = 'pm' and timein_pm_project_id is not null and timein_folder_id is null and timein_office_id is null)
  or (timein_project_system = 'office' and timein_office_id is not null and timein_folder_id is null and timein_pm_project_id is null))
  -- the branches above give NULL (which a CHECK lets through) when the system is NULL, so say it outright:
  and (timein_project_system is not null or timein_office_id is null));

alter table attendance_records drop constraint if exists attendance_timeout_project_ck;
alter table attendance_records add constraint attendance_timeout_project_ck check (  -- 0129
  (
     (timeout_project_system is null and timeout_folder_id is null and timeout_pm_project_id is null and timeout_office_id is null)
  or (timeout_project_system = 'pc' and timeout_folder_id is not null and timeout_pm_project_id is null and timeout_office_id is null)
  or (timeout_project_system = 'pm' and timeout_pm_project_id is not null and timeout_folder_id is null and timeout_office_id is null)
  or (timeout_project_system = 'office' and timeout_office_id is not null and timeout_folder_id is null and timeout_pm_project_id is null))
  -- the branches above give NULL (which a CHECK lets through) when the system is NULL, so say it outright:
  and (timeout_project_system is not null or timeout_office_id is null));

-- ── Functions ────────────────────────────────────────────────────────

create or replace function ojt_is(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from ojt_accounts where user_id = p_user)
$$;

create or replace function ojt_is_main_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles
                  where id = auth.uid() and role = 'owner'
                    and owner_id is null and status = 'active')
$$;

-- The caller's own switch.
create or replace function ojt_me() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from ojt_accounts where user_id = auth.uid())
$$;

-- Main owner turns OJT on or off for one person of their own company.
create or replace function ojt_set(p_user uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_role text;
  v_rows integer;
begin
  if not ojt_is_main_owner() then
    raise exception 'NOT_MAIN_OWNER' using errcode = 'P0001';
  end if;
  select role into v_role from profiles where id = p_user and owner_id = auth.uid();
  if not found then
    raise exception 'USER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_role is null or v_role not in ('worker', 'teamLeader', 'staff') then
    raise exception 'OJT_ROLE_NOT_ALLOWED' using errcode = 'P0001';
  end if;

  if coalesce(p_on, false) then
    insert into ojt_accounts (user_id, owner_id, set_by)
    values (p_user, auth.uid(), auth.uid())
    on conflict (user_id) do nothing;
  else
    delete from ojt_accounts where user_id = p_user;
  end if;
  get diagnostics v_rows = row_count;

  if v_rows > 0 then   -- an event only when the state changed
    insert into ojt_events (owner_id, user_id, turned_on, by_user)
    values (auth.uid(), p_user, coalesce(p_on, false), auth.uid());
  end if;
  return jsonb_build_object('user_id', p_user, 'ojt', ojt_is(p_user));
end $$;

-- The OJT people of the caller's company (office accounts only).
create or replace function ojt_company_list() returns uuid[]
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
                     from ojt_accounts where owner_id = v_company), '{}'::uuid[]);
end $$;

-- Create (p_id null) or change an Office. Owner or staff; OJT accounts only look.
create or replace function att_office_save(p_id uuid, p_name text, p_active boolean default true)
returns att_offices
language plpgsql security definer set search_path = public as $$
declare
  v_company uuid;
  v_name text := btrim(coalesce(p_name, ''));
  v_row att_offices;
begin
  if is_owner() then
    v_company := auth.uid();
  elsif is_staff() then
    select owner_id into v_company from profiles where id = auth.uid();
  end if;
  if v_company is null then
    raise exception 'NOT_ADMIN' using errcode = 'P0001';
  end if;
  if ojt_is(auth.uid()) then
    raise exception 'OJT_VIEW_ONLY' using errcode = 'P0001';
  end if;
  if v_name = '' or length(v_name) > 80 then
    raise exception 'OFFICE_NAME_REQUIRED' using errcode = 'P0001';
  end if;

  begin
    if p_id is null then
      insert into att_offices (owner_id, name, active, created_by)
      values (v_company, v_name, coalesce(p_active, true), auth.uid())
      returning * into v_row;
    else
      update att_offices
         set name = v_name, active = coalesce(p_active, true), updated_at = now()
       where id = p_id and owner_id = v_company
       returning * into v_row;
      if not found then
        raise exception 'OFFICE_NOT_FOUND' using errcode = 'P0001';
      end if;
    end if;
  exception when unique_violation then
    raise exception 'OFFICE_NAME_TAKEN' using errcode = 'P0001';
  end;
  return v_row;
end $$;

create or replace function att_office_list() returns setof att_offices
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
  return query select * from att_offices where owner_id = v_company order by lower(name);
end $$;

-- Grants: authenticated only (Supabase also grants new functions to anon directly).
revoke all on function ojt_is(uuid) from public;
revoke all on function ojt_is_main_owner() from public;
revoke all on function ojt_me() from public;
revoke all on function ojt_set(uuid, boolean) from public;
revoke all on function ojt_company_list() from public;
revoke all on function att_office_save(uuid, text, boolean) from public;
revoke all on function att_office_list() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke execute on function ojt_is(uuid) from anon';
    execute 'revoke execute on function ojt_is_main_owner() from anon';
    execute 'revoke execute on function ojt_me() from anon';
    execute 'revoke execute on function ojt_set(uuid, boolean) from anon';
    execute 'revoke execute on function ojt_company_list() from anon';
    execute 'revoke execute on function att_office_save(uuid, text, boolean) from anon';
    execute 'revoke execute on function att_office_list() from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function ojt_is(uuid) to authenticated';
    execute 'grant execute on function ojt_is_main_owner() to authenticated';
    execute 'grant execute on function ojt_me() to authenticated';
    execute 'grant execute on function ojt_set(uuid, boolean) to authenticated';
    execute 'grant execute on function ojt_company_list() to authenticated';
    execute 'grant execute on function att_office_save(uuid, text, boolean) to authenticated';
    execute 'grant execute on function att_office_list() to authenticated';
  end if;
end $$;


-- ── 2. Office as a place: name, owner, fence ─────────────────────────
--
-- Each body below is the LIVE body (read 3 Dec 2026) plus the lines marked
-- -- 0129. Signatures and return types are unchanged, so create or replace
-- swaps them in place. Every 'pc' / 'pm' branch behaves exactly as before.
-- No grant or revoke is stated for any of them: create or replace keeps each live ACL.
--
-- An Office stores a name and a fence only (owner, 3 Dec 2026): working
-- days, start time, closures and hide stay 'pc' / 'pm' only, and the tables
-- behind them refuse 'office'. attendance_schedule_owner still gains the
-- OJT refusal and the office owner lookup because those functions call it.

create or replace function attendance_project_name(p_system text, p_id uuid, p_owner uuid)
returns text
language sql stable security definer set search_path = public as $$
  select case p_system
    when 'pc' then (
      select f.name from folders f
       where f.id = p_id and f.owner_id = p_owner and f.parent_folder_id is null
    )
    when 'pm' then (
      select coalesce(nullif(btrim(c.project_name), ''), c.client_name)
        from construction_projects c
       where c.id = p_id
         and (c.owner_id is null or c.owner_id = p_owner)
         and coalesce(c.status, 'active') = 'active'
    )
    when 'office' then (   -- 0129
      select o.name from att_offices o
       where o.id = p_id and o.owner_id = p_owner and o.active
    )
  end;
$$;


create or replace function attendance_schedule_owner(p_system text, p_project_id uuid)
returns uuid
language plpgsql stable security definer set search_path = public as $$
declare
  v_owner uuid;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;

  -- 0129: an OJT account may look at the office screens, never change them.
  if ojt_is(auth.uid()) then
    raise exception 'OJT_VIEW_ONLY' using errcode = 'P0001';
  end if;

  if not (is_owner() or is_staff()) then
    raise exception 'NOT_ADMIN' using errcode = 'P0001';
  end if;

  if coalesce(p_system, '') not in ('pc', 'pm', 'office') then   -- 0129: office added
    raise exception 'PROJECT_SYSTEM_INVALID' using errcode = 'P0001';
  end if;

  v_owner := data_owner_id();

  -- The project must actually belong to this tenant. Without this an
  -- admin could attach a schedule to another company's project id.
  -- (0129: for 'office' this is the att_offices lookup, active offices only.)
  if attendance_project_name(p_system, p_project_id, v_owner) is null then
    raise exception 'PROJECT_UNAVAILABLE' using errcode = 'P0001';
  end if;

  return v_owner;
end $$;


create or replace function attendance_geofence_at(p_system text, p_id uuid, p_owner uuid, p_at timestamptz)
returns attendance_project_geofence
language sql stable security definer set search_path = public as $$
  select g.*
    from attendance_project_geofence g
   where g.owner_id = p_owner
     and g.project_system = p_system
     and ((p_system = 'pc' and g.folder_id     = p_id)
       or (p_system = 'pm' and g.pm_project_id = p_id)
       or (p_system = 'office' and g.office_id = p_id))   -- 0129
     and g.effective_from <= p_at
   order by g.effective_from desc
   limit 1;
$$;


create or replace function attendance_project_geofence_set(
  p_system text, p_project_id uuid, p_latitude double precision, p_longitude double precision,
  p_radius_m numeric default 150, p_enabled boolean default true)
returns attendance_project_geofence
language plpgsql security definer set search_path = public as $$
declare
  -- Reuses 0070's guard: admin-only, and the project must belong to this
  -- tenant. Sharing it means the schedule and the fence cannot drift into
  -- disagreeing about who may edit a project.
  v_owner uuid := attendance_schedule_owner(p_system, p_project_id);
  v_row   attendance_project_geofence;
begin
  if p_latitude is null or p_longitude is null then
    raise exception 'COORDINATES_REQUIRED' using errcode = 'P0001';
  end if;

  -- Checked here as well as by the table constraint so the admin gets a
  -- code the screen can word, rather than a raw constraint name.
  if p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
    raise exception 'COORDINATES_INVALID' using errcode = 'P0001';
  end if;

  if coalesce(p_radius_m, 0) not between 10 and 5000 then
    raise exception 'RADIUS_OUT_OF_RANGE' using errcode = 'P0001';
  end if;

  insert into attendance_project_geofence (
    owner_id, project_system, folder_id, pm_project_id, office_id,   -- 0129: office_id
    effective_from, latitude, longitude, radius_m, enabled, created_by
  ) values (
    v_owner, p_system,
    case when p_system = 'pc' then p_project_id end,
    case when p_system = 'pm' then p_project_id end,
    case when p_system = 'office' then p_project_id end,   -- 0129
    now(), p_latitude, p_longitude, coalesce(p_radius_m, 150),
    coalesce(p_enabled, true), auth.uid()
  )
  returning * into v_row;

  return v_row;
end $$;


create or replace function attendance_project_geofence_current(p_system text, p_project_id uuid)
returns attendance_project_geofence
language sql stable security definer set search_path = public as $$
  select g.*
    from attendance_project_geofence g
   where g.project_system = p_system
     and ((p_system = 'pc' and g.folder_id     = p_project_id)
       or (p_system = 'pm' and g.pm_project_id = p_project_id)
       or (p_system = 'office' and g.office_id = p_project_id))   -- 0129
     and can_access(g.owner_id)
   order by g.effective_from desc
   limit 1;
$$;



-- ── 3. Time In / Time Out at the Office, place rule, strict fence ────
-- Each function below is the LIVE body (read 3 Dec 2026) with only the
-- lines marked -- 0129 added. Signatures and return types are unchanged, and no
-- grant or revoke is stated: create or replace keeps each live ACL. attendance_check_location and attendance_location_refuses
-- are NOT changed: sites keep 0069/0078's rule.

CREATE OR REPLACE FUNCTION public.attendance_time_in(p_project_system text, p_project_id uuid, p_captured_at timestamp with time zone, p_photo_path text, p_event_id uuid, p_description text DEFAULT NULL::text, p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision, p_accuracy_m double precision DEFAULT NULL::double precision, p_was_offline boolean DEFAULT false, p_is_mock boolean DEFAULT false, p_permission_denied boolean DEFAULT false, p_trusted_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS attendance_records
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid     uuid := auth.uid();
  v_prof    record;
  v_owner   uuid;
  v_date    date;
  v_name    text;
  v_row     attendance_records;
  v_loc     record;
  v_req     boolean;
  v_trusted timestamptz;   -- 0078
  v_offline boolean;       -- 0078
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;
  if p_event_id is null then
    raise exception 'EVENT_ID_REQUIRED' using errcode = 'P0001';
  end if;
  if coalesce(p_project_system, '') not in ('pc', 'pm', 'office') then   -- 0129
    raise exception 'PROJECT_SYSTEM_INVALID' using errcode = 'P0001';
  end if;

  select * into v_row from attendance_records where timein_event_id = p_event_id;
  if found then
    if v_row.worker_id <> v_uid then
      raise exception 'EVENT_ID_CONFLICT' using errcode = 'P0001';
    end if;
    return v_row;
  end if;

  select p.id,
         p.role,
         p.owner_id,
         p.display_name,
         p.position                    as job_position,
         coalesce(p.status,'active')   as status
    into v_prof
    from profiles p where p.id = v_uid;

  if not found or coalesce(v_prof.role,'') not in ('worker','teamLeader') then
    raise exception 'NOT_A_WORKER' using errcode = 'P0001';
  end if;
  if v_prof.status <> 'active' then
    raise exception 'ACCOUNT_INACTIVE' using errcode = 'P0001';
  end if;
  if v_prof.owner_id is null then
    raise exception 'NO_OWNER_ASSIGNED' using errcode = 'P0001';
  end if;
  v_owner := v_prof.owner_id;

  -- 0129: the place rule. An OJT account clocks in only at an Office; nobody else ever does.
  if (p_project_system = 'office') is distinct from ojt_is(v_uid) then
    raise exception 'PLACE_NOT_ALLOWED' using errcode = 'P0001';
  end if;

  if p_captured_at > now() + interval '2 minutes' then
    raise exception 'CAPTURED_IN_FUTURE' using errcode = 'P0001';
  end if;

  v_name := attendance_project_name(p_project_system, p_project_id, v_owner);
  if v_name is null then
    raise exception 'PROJECT_UNAVAILABLE' using errcode = 'P0001';
  end if;

  v_date := (p_captured_at at time zone 'Asia/Manila')::date;

  if exists (
    select 1 from attendance_records
     where worker_id = v_uid and work_date = v_date and session_seq = 1
  ) then
    raise exception 'ALREADY_TIMED_IN' using errcode = 'P0001';
  end if;

  v_req := coalesce(
    (select a.require_geofence from attendance_config a where a.owner_id = v_owner),
    false
  );

  select * into v_loc from attendance_check_location(
    p_project_system, p_project_id, v_owner, p_captured_at,
    p_lat, p_lng, p_accuracy_m, p_is_mock, p_permission_denied
  );

  -- 0078: offline softens the fence only when it is TRUE -- the capture is
  -- more than 3 minutes old by the best clock we have.
  v_trusted := attendance_sane_trusted_at(p_trusted_at);
  v_offline := coalesce(p_was_offline, false)
               and coalesce(v_trusted, p_captured_at) < now() - interval '3 minutes';

  -- 0129: the Office fence is strict: only a fix the server can place inside the fence counts,
  -- online or offline. Sites keep 0069/0078's rule below unchanged.
  if p_project_system = 'office' and v_loc.status <> 'verified' then
    raise exception '%', case when v_loc.status in ('low_accuracy', 'location_unavailable')
                              then 'OFFICE_LOCATION_UNSURE' else upper(v_loc.status) end
      using errcode = 'P0001';
  end if;

  if attendance_location_refuses(v_loc.status, v_offline, v_req) then
    raise exception '%', upper(v_loc.status) using errcode = 'P0001';
  end if;

  insert into attendance_records (
    owner_id, worker_id, worker_name, worker_position,
    work_date, session_seq, status,
    timein_project_system, timein_folder_id, timein_pm_project_id,
    timein_office_id,                                       -- 0129
    timein_project_name, timein_at, timein_photo_path,
    timein_description, timein_lat, timein_lng, timein_accuracy_m,
    timein_event_id, timein_was_offline, timein_received_at,
    timein_location_status, timein_distance_m, timein_is_mock,
    timein_geofence_lat, timein_geofence_lng, timein_geofence_radius_m,
    timein_trusted_at, timein_app_version                   -- 0078
  ) values (
    v_owner, v_uid, v_prof.display_name, v_prof.job_position,
    v_date, 1, 'working',
    p_project_system,
    case when p_project_system = 'pc' then p_project_id end,
    case when p_project_system = 'pm' then p_project_id end,
    case when p_project_system = 'office' then p_project_id end,   -- 0129
    v_name, p_captured_at, p_photo_path,
    nullif(btrim(coalesce(p_description,'')), ''), p_lat, p_lng, p_accuracy_m,
    p_event_id, coalesce(p_was_offline,false), now(),
    v_loc.status, v_loc.distance_m, coalesce(p_is_mock,false),
    v_loc.fence_lat, v_loc.fence_lng, v_loc.fence_radius_m,
    v_trusted, nullif(attendance_request_app_version(), 0)  -- 0078
  )
  returning * into v_row;

  return v_row;
end $function$;


CREATE OR REPLACE FUNCTION public.attendance_time_out(p_project_system text, p_project_id uuid, p_captured_at timestamp with time zone, p_photo_path text, p_event_id uuid, p_description text DEFAULT NULL::text, p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision, p_accuracy_m double precision DEFAULT NULL::double precision, p_was_offline boolean DEFAULT false, p_is_mock boolean DEFAULT false, p_permission_denied boolean DEFAULT false, p_trusted_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_extra_photo_paths text[] DEFAULT NULL::text[])
 RETURNS attendance_records
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid     uuid := auth.uid();
  v_prof    record;
  v_owner   uuid;
  v_date    date;
  v_name    text;
  v_row     attendance_records;
  v_loc     record;
  v_req     boolean;
  v_trusted timestamptz;   -- 0078
  v_offline boolean;       -- 0078
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;
  if p_event_id is null then
    raise exception 'EVENT_ID_REQUIRED' using errcode = 'P0001';
  end if;
  if coalesce(p_project_system, '') not in ('pc', 'pm', 'office') then   -- 0129
    raise exception 'PROJECT_SYSTEM_INVALID' using errcode = 'P0001';
  end if;

  select * into v_row from attendance_records where timeout_event_id = p_event_id;
  if found then
    if v_row.worker_id <> v_uid then
      raise exception 'EVENT_ID_CONFLICT' using errcode = 'P0001';
    end if;
    return v_row;
  end if;

  -- 0119: work photos. Checked ONLY when the app sends them: the old
  -- Attendance app and a Time Out queued before the update send none, and
  -- refusing those would leave the worker unable to Time Out at all.
  if p_extra_photo_paths is not null then
    if cardinality(p_extra_photo_paths) < 2 then
      raise exception 'WORK_PHOTOS_REQUIRED' using errcode = 'P0001';
    end if;
    if cardinality(p_extra_photo_paths) > 5 then
      raise exception 'WORK_PHOTOS_TOO_MANY' using errcode = 'P0001';
    end if;
    if p_photo_path is null
       or exists (select 1 from unnest(array_prepend(p_photo_path, p_extra_photo_paths)) as x(p)
                   where x.p is null
                      or left(x.p, length(v_uid::text) + 1) <> v_uid::text || '/'
                      or right(x.p, 4) <> '.jpg'
                      or strpos(x.p, '..') > 0)
       or (select count(distinct x.p) from unnest(array_prepend(p_photo_path, p_extra_photo_paths)) as x(p))
          <> cardinality(p_extra_photo_paths) + 1 then
      raise exception 'WORK_PHOTO_PATH_INVALID' using errcode = 'P0001';
    end if;
    if char_length(btrim(coalesce(p_description, ''), E' \t\r\n')) < 15 then
      raise exception 'WORK_NOTE_REQUIRED' using errcode = 'P0001';
    end if;
  end if;

  select p.id, p.role, p.owner_id, coalesce(p.status,'active') as status
    into v_prof
    from profiles p where p.id = v_uid;

  if not found or coalesce(v_prof.role,'') not in ('worker','teamLeader') then
    raise exception 'NOT_A_WORKER' using errcode = 'P0001';
  end if;
  if v_prof.status <> 'active' then
    raise exception 'ACCOUNT_INACTIVE' using errcode = 'P0001';
  end if;
  if v_prof.owner_id is null then
    raise exception 'NO_OWNER_ASSIGNED' using errcode = 'P0001';
  end if;
  v_owner := v_prof.owner_id;

  -- 0129: the place rule. An OJT account clocks in only at an Office; nobody else ever does.
  if (p_project_system = 'office') is distinct from ojt_is(v_uid) then
    raise exception 'PLACE_NOT_ALLOWED' using errcode = 'P0001';
  end if;

  if p_captured_at > now() + interval '2 minutes' then
    raise exception 'CAPTURED_IN_FUTURE' using errcode = 'P0001';
  end if;

  v_name := attendance_project_name(p_project_system, p_project_id, v_owner);
  if v_name is null then
    raise exception 'PROJECT_UNAVAILABLE' using errcode = 'P0001';
  end if;

  v_date := (p_captured_at at time zone 'Asia/Manila')::date;

  select * into v_row
    from attendance_records
   where worker_id = v_uid
     and session_seq = 1
     and work_date in (v_date, v_date - 1)
     and status = 'working'
   order by work_date desc
   limit 1
     for update;

  if not found then
    if exists (
      select 1 from attendance_records
       where worker_id = v_uid and work_date = v_date
         and session_seq = 1 and status = 'complete'
    ) then
      raise exception 'ALREADY_COMPLETE' using errcode = 'P0001';
    end if;
    raise exception 'NOT_TIMED_IN' using errcode = 'P0001';
  end if;

  if p_captured_at < v_row.timein_at then
    raise exception 'TIMEOUT_BEFORE_TIMEIN' using errcode = 'P0001';
  end if;

  if p_captured_at - v_row.timein_at > interval '18 hours' then
    raise exception 'SHIFT_TOO_LONG' using errcode = 'P0001';
  end if;

  v_req := coalesce(
    (select a.require_geofence from attendance_config a where a.owner_id = v_owner),
    false
  );

  select * into v_loc from attendance_check_location(
    p_project_system, p_project_id, v_owner, p_captured_at,
    p_lat, p_lng, p_accuracy_m, p_is_mock, p_permission_denied
  );

  -- 0078: see attendance_time_in.
  v_trusted := attendance_sane_trusted_at(p_trusted_at);
  v_offline := coalesce(p_was_offline, false)
               and coalesce(v_trusted, p_captured_at) < now() - interval '3 minutes';

  -- 0129: the Office fence is strict: only a fix the server can place inside the fence counts,
  -- online or offline. Sites keep 0069/0078's rule below unchanged.
  if p_project_system = 'office' and v_loc.status <> 'verified' then
    raise exception '%', case when v_loc.status in ('low_accuracy', 'location_unavailable')
                              then 'OFFICE_LOCATION_UNSURE' else upper(v_loc.status) end
      using errcode = 'P0001';
  end if;

  if attendance_location_refuses(v_loc.status, v_offline, v_req) then
    raise exception '%', upper(v_loc.status) using errcode = 'P0001';
  end if;

  update attendance_records
     set status                = 'complete',
         timeout_project_system = p_project_system,
         timeout_folder_id      = case when p_project_system = 'pc' then p_project_id end,
         timeout_pm_project_id  = case when p_project_system = 'pm' then p_project_id end,
         timeout_office_id      = case when p_project_system = 'office' then p_project_id end,   -- 0129
         timeout_project_name  = v_name,
         timeout_at            = p_captured_at,
         timeout_photo_path    = p_photo_path,
         timeout_extra_photo_paths = p_extra_photo_paths,       -- 0119
         timeout_description   = nullif(btrim(coalesce(p_description,'')), ''),
         timeout_lat           = p_lat,
         timeout_lng           = p_lng,
         timeout_accuracy_m    = p_accuracy_m,
         timeout_event_id      = p_event_id,
         timeout_was_offline   = coalesce(p_was_offline,false),
         timeout_received_at   = now(),
         timeout_location_status   = v_loc.status,
         timeout_distance_m        = v_loc.distance_m,
         timeout_is_mock           = coalesce(p_is_mock,false),
         timeout_geofence_lat      = v_loc.fence_lat,
         timeout_geofence_lng      = v_loc.fence_lng,
         timeout_geofence_radius_m = v_loc.fence_radius_m,
         timeout_trusted_at        = v_trusted,                -- 0078
         timeout_app_version       = nullif(attendance_request_app_version(), 0),
         total_minutes         = floor(extract(epoch from (p_captured_at - timein_at)) / 60)::int
   where id = v_row.id
  returning * into v_row;

  return v_row;
end $function$;


CREATE OR REPLACE FUNCTION public.attendance_projects_for_worker()
 RETURNS TABLE(project_system text, project_id uuid, project_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with cfg as (
    select coalesce(
      (select a.require_geofence from attendance_config a
        where a.owner_id = attendance_data_owner()),
      false
    ) as require_geofence
  ),
  who as (   -- 0129
    select coalesce((select p.role in ('worker', 'teamLeader') and ojt_is(p.id)
                       from profiles p where p.id = auth.uid()), false) as is_ojt
  )
  select 'pc'::text, f.id, f.name
    from folders f, cfg, who   -- 0129
   where f.owner_id = attendance_data_owner()
     and not who.is_ojt   -- 0129
     and f.parent_folder_id is null
     and coalesce(btrim(f.name), '') <> ''
     and (not cfg.require_geofence or exists (
       select 1 from attendance_project_geofence g
        where g.project_system = 'pc' and g.folder_id = f.id
          and g.owner_id = f.owner_id and g.enabled
     ))
     and not exists (
       select 1 from attendance_project_config h
        where h.project_system = 'pc' and h.folder_id = f.id
          and h.owner_id = f.owner_id and not h.attendance_enabled
     )
  union all
  select 'pm'::text, c.id, coalesce(nullif(btrim(c.project_name), ''), c.client_name)
    from construction_projects c, cfg, who   -- 0129
   where (c.owner_id is null or c.owner_id = attendance_data_owner())
     and not who.is_ojt   -- 0129
     and coalesce(c.status, 'active') = 'active'
     and coalesce(nullif(btrim(c.project_name), ''), c.client_name) is not null
     and (not cfg.require_geofence or exists (
       select 1 from attendance_project_geofence g
        where g.project_system = 'pm' and g.pm_project_id = c.id
          and g.owner_id = attendance_data_owner() and g.enabled
     ))
     and not exists (
       select 1 from attendance_project_config h
        where h.project_system = 'pm' and h.pm_project_id = c.id
          and h.owner_id = attendance_data_owner() and not h.attendance_enabled
     )
  union all   -- 0129: an OJT worker gets the active offices instead of sites, nobody else ever does
  select 'office'::text, o.id, o.name
    from att_offices o, who
   where who.is_ojt
     and o.owner_id = attendance_data_owner()
     and o.active
  order by 3;
$function$;



-- ── 4. OJT office accounts are view-only; interns are out of the Weekly bonus; Office in weekly reports ──
-- Each function below is the LIVE body (read 3 Dec 2026) with only the lines marked -- 0129 added.
-- Signatures and return types are unchanged, and no grant or revoke is stated: create or replace keeps each live ACL.

-- The OJT clause calls ojt_caller(), not ojt_is(): Postgres checks EXECUTE on every function in a policy when
-- the query starts, and ojt_is is revoked from everyone but authenticated. ojt_caller() answers false without a
-- sign-in and only ever tells a caller about their own switch. The policies below are all TO authenticated,
-- so anon never evaluates them: an anon query keeps today's empty result (no policy applies to it).
create or replace function ojt_caller() returns boolean
language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then false else ojt_is(auth.uid()) end
$$;
revoke all on function ojt_caller() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke execute on function ojt_caller() from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function ojt_caller() to authenticated';
  end if;
end $$;

-- Policies. The live admin_all policy of each table (one for every command, all roles) is replaced by one policy per
-- command, TO authenticated, built from its LIVE text (read 3 Dec 2026): select keeps the live qual, so OJT staff
-- still read; insert, update and delete add "not an OJT account". The live worker select policies are untouched.
drop policy if exists attendance_config_admin_all on attendance_config;
drop policy if exists attendance_config_ojt_select on attendance_config;
drop policy if exists attendance_config_admin_select on attendance_config;
drop policy if exists attendance_config_admin_insert on attendance_config;
drop policy if exists attendance_config_admin_update on attendance_config;
drop policy if exists attendance_config_admin_delete on attendance_config;
create policy attendance_config_admin_select on attendance_config for select to authenticated
  using ((is_owner() or is_staff()) and can_access(owner_id));
create policy attendance_config_admin_insert on attendance_config for insert to authenticated
  with check ((is_owner() or is_staff()) and can_access(owner_id) and not ojt_caller());   -- 0129
create policy attendance_config_admin_update on attendance_config for update to authenticated
  using ((is_owner() or is_staff()) and can_access(owner_id) and not ojt_caller())   -- 0129
  with check ((is_owner() or is_staff()) and can_access(owner_id) and not ojt_caller());   -- 0129
create policy attendance_config_admin_delete on attendance_config for delete to authenticated
  using ((is_owner() or is_staff()) and can_access(owner_id) and not ojt_caller());   -- 0129

drop policy if exists attendance_project_closure_admin_all on attendance_project_closure;
drop policy if exists attendance_project_closure_ojt_select on attendance_project_closure;
drop policy if exists attendance_project_closure_admin_select on attendance_project_closure;
drop policy if exists attendance_project_closure_admin_insert on attendance_project_closure;
drop policy if exists attendance_project_closure_admin_update on attendance_project_closure;
drop policy if exists attendance_project_closure_admin_delete on attendance_project_closure;
create policy attendance_project_closure_admin_select on attendance_project_closure for select to authenticated
  using ((is_owner() or is_staff()) and can_access(owner_id));
create policy attendance_project_closure_admin_insert on attendance_project_closure for insert to authenticated
  with check ((is_owner() or is_staff()) and can_access(owner_id) and not ojt_caller());   -- 0129
create policy attendance_project_closure_admin_update on attendance_project_closure for update to authenticated
  using ((is_owner() or is_staff()) and can_access(owner_id) and not ojt_caller())   -- 0129
  with check ((is_owner() or is_staff()) and can_access(owner_id) and not ojt_caller());   -- 0129
create policy attendance_project_closure_admin_delete on attendance_project_closure for delete to authenticated
  using ((is_owner() or is_staff()) and can_access(owner_id) and not ojt_caller());   -- 0129

drop policy if exists attendance_project_config_admin_all on attendance_project_config;
drop policy if exists attendance_project_config_ojt_select on attendance_project_config;
drop policy if exists attendance_project_config_admin_select on attendance_project_config;
drop policy if exists attendance_project_config_admin_insert on attendance_project_config;
drop policy if exists attendance_project_config_admin_update on attendance_project_config;
drop policy if exists attendance_project_config_admin_delete on attendance_project_config;
create policy attendance_project_config_admin_select on attendance_project_config for select to authenticated
  using ((is_owner() or is_staff()) and can_access(owner_id));
create policy attendance_project_config_admin_insert on attendance_project_config for insert to authenticated
  with check ((is_owner() or is_staff()) and can_access(owner_id) and not ojt_caller());   -- 0129
create policy attendance_project_config_admin_update on attendance_project_config for update to authenticated
  using ((is_owner() or is_staff()) and can_access(owner_id) and not ojt_caller())   -- 0129
  with check ((is_owner() or is_staff()) and can_access(owner_id) and not ojt_caller());   -- 0129
create policy attendance_project_config_admin_delete on attendance_project_config for delete to authenticated
  using ((is_owner() or is_staff()) and can_access(owner_id) and not ojt_caller());   -- 0129

drop policy if exists attendance_geofence_admin_all on attendance_project_geofence;
drop policy if exists attendance_project_geofence_ojt_select on attendance_project_geofence;
drop policy if exists attendance_geofence_admin_select on attendance_project_geofence;
drop policy if exists attendance_geofence_admin_insert on attendance_project_geofence;
drop policy if exists attendance_geofence_admin_update on attendance_project_geofence;
drop policy if exists attendance_geofence_admin_delete on attendance_project_geofence;
create policy attendance_geofence_admin_select on attendance_project_geofence for select to authenticated
  using ((is_owner() or is_staff()) and can_access(owner_id));
create policy attendance_geofence_admin_insert on attendance_project_geofence for insert to authenticated
  with check ((is_owner() or is_staff()) and can_access(owner_id) and not ojt_caller());   -- 0129
create policy attendance_geofence_admin_update on attendance_project_geofence for update to authenticated
  using ((is_owner() or is_staff()) and can_access(owner_id) and not ojt_caller())   -- 0129
  with check ((is_owner() or is_staff()) and can_access(owner_id) and not ojt_caller());   -- 0129
create policy attendance_geofence_admin_delete on attendance_project_geofence for delete to authenticated
  using ((is_owner() or is_staff()) and can_access(owner_id) and not ojt_caller());   -- 0129

drop policy if exists attendance_weekly_rewards_admin_all on attendance_weekly_rewards;
drop policy if exists attendance_weekly_rewards_ojt_select on attendance_weekly_rewards;
drop policy if exists attendance_weekly_rewards_admin_select on attendance_weekly_rewards;
drop policy if exists attendance_weekly_rewards_admin_insert on attendance_weekly_rewards;
drop policy if exists attendance_weekly_rewards_admin_update on attendance_weekly_rewards;
drop policy if exists attendance_weekly_rewards_admin_delete on attendance_weekly_rewards;
create policy attendance_weekly_rewards_admin_select on attendance_weekly_rewards for select to authenticated
  using ((is_owner() or is_staff()) and can_access(owner_id));
create policy attendance_weekly_rewards_admin_insert on attendance_weekly_rewards for insert to authenticated
  with check ((is_owner() or is_staff()) and can_access(owner_id) and not ojt_caller());   -- 0129
create policy attendance_weekly_rewards_admin_update on attendance_weekly_rewards for update to authenticated
  using ((is_owner() or is_staff()) and can_access(owner_id) and not ojt_caller())   -- 0129
  with check ((is_owner() or is_staff()) and can_access(owner_id) and not ojt_caller());   -- 0129
create policy attendance_weekly_rewards_admin_delete on attendance_weekly_rewards for delete to authenticated
  using ((is_owner() or is_staff()) and can_access(owner_id) and not ojt_caller());   -- 0129
-- Direct updates to attendance records: office accounts that are not OJT only (select stays as live).
drop policy if exists attendance_records_admin_update on attendance_records;
create policy attendance_records_admin_update on attendance_records for update to authenticated
  using (can_access(owner_id) and not ojt_caller())   -- 0129
  with check (can_access(owner_id) and not ojt_caller());   -- 0129

CREATE OR REPLACE FUNCTION public.attendance_abandon(p_record_id uuid, p_note text DEFAULT NULL::text)
 RETURNS attendance_records
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid   uuid := auth.uid();
  v_today date;
  v_row   attendance_records;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;
  -- 0129: OJT office accounts are view-only
  if ojt_is(v_uid) then
    raise exception 'OJT_VIEW_ONLY' using errcode = 'P0001';
  end if;

  -- Owner or staff only. Workers hold a select policy on their own
  -- records and must not be able to close their own open day.
  if not (is_owner() or is_staff()) then
    raise exception 'NOT_ADMIN' using errcode = 'P0001';
  end if;

  select * into v_row
    from attendance_records
   where id = p_record_id
     for update;

  -- can_access is checked AFTER the row is found, and the same error
  -- is raised either way: telling a caller "that record exists but
  -- belongs to another tenant" is a fact they have no use for.
  if not found or not can_access(v_row.owner_id) then
    raise exception 'RECORD_NOT_FOUND' using errcode = 'P0001';
  end if;

  -- 'complete' has a real Time Out; 'abandoned' is already closed.
  -- Neither is a forgotten Time Out, and overwriting one would destroy
  -- either a captured event or an existing trail.
  if v_row.status <> 'working' then
    raise exception 'NOT_OPEN' using errcode = 'P0001';
  end if;

  -- A record still open on TODAY's date is far more likely a worker
  -- who is on site right now than one who forgot. Closing it would
  -- delete a live day's Time Out before it happens — and the worker's
  -- app would then get NOT_TIMED_IN when they try, because
  -- attendance_time_out only closes rows on status 'working'.
  --
  -- Manila, not UTC: work_date is a Manila date key (0050 §8), and
  -- comparing it against a UTC "today" would free up today's records
  -- for closing from 08:00 local (see CLAUDE.md).
  v_today := (now() at time zone 'Asia/Manila')::date;
  if v_row.work_date >= v_today then
    raise exception 'STILL_TODAY' using errcode = 'P0001';
  end if;

  update attendance_records
     set status         = 'abandoned',
         abandoned_by   = v_uid,
         abandoned_at   = now(),
         abandoned_note = nullif(btrim(coalesce(p_note, '')), '')
         -- total_minutes and timeout_at are NOT set, and that is the
         -- whole point: nobody knows when this worker left, so the
         -- record never says.
   where id = v_row.id
  returning * into v_row;

  return v_row;
end $function$;

CREATE OR REPLACE FUNCTION public.attendance_project_closure_remove(p_closure_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_row attendance_project_closure;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;
  -- 0129: OJT office accounts are view-only
  if ojt_is(auth.uid()) then
    raise exception 'OJT_VIEW_ONLY' using errcode = 'P0001';
  end if;
  if not (is_owner() or is_staff()) then
    raise exception 'NOT_ADMIN' using errcode = 'P0001';
  end if;

  select * into v_row from attendance_project_closure where id = p_closure_id;

  -- Not found and belongs-to-someone-else answer identically: telling a
  -- caller a row exists in another tenant is a fact they have no use for.
  -- 0061 makes the same choice.
  if not found or not can_access(v_row.owner_id) then
    raise exception 'CLOSURE_NOT_FOUND' using errcode = 'P0001';
  end if;

  delete from attendance_project_closure where id = p_closure_id;
  return true;
end $function$;

CREATE OR REPLACE FUNCTION public.attendance_reward_mark_paid(p_reward_id uuid, p_paid boolean DEFAULT true)
 RETURNS attendance_weekly_rewards
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_row attendance_weekly_rewards;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;
  -- 0129: OJT office accounts are view-only
  if ojt_is(auth.uid()) then
    raise exception 'OJT_VIEW_ONLY' using errcode = 'P0001';
  end if;

  select * into v_row from attendance_weekly_rewards where id = p_reward_id for update;

  if not found or not can_access(v_row.owner_id) then
    raise exception 'REWARD_NOT_FOUND' using errcode = 'P0001';
  end if;

  if not (is_owner() or is_staff()) then
    raise exception 'NOT_ADMIN' using errcode = 'P0001';
  end if;

  -- Nothing was owed, so nothing can be paid. Without this the flag
  -- could be set on a disqualified week and the export would ask
  -- payroll for ₱0.
  if p_paid and v_row.status <> 'qualified' then
    raise exception 'NOT_QUALIFIED' using errcode = 'P0001';
  end if;

  update attendance_weekly_rewards
     set paid    = p_paid,
         paid_at = case when p_paid then now() else null end,
         paid_by = case when p_paid then auth.uid() else null end
   where id = v_row.id
  returning * into v_row;

  return v_row;
end $function$;

CREATE OR REPLACE FUNCTION public.attendance_evaluate_week(p_owner uuid, p_week_start date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_grace  integer;
  v_amount numeric(12,2);
  v_due    timestamptz;
  v_count  integer := 0;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;
  -- 0129: OJT office accounts are view-only
  if ojt_is(auth.uid()) then
    raise exception 'OJT_VIEW_ONLY' using errcode = 'P0001';
  end if;

  if not ((is_owner() or is_staff()) and can_access(p_owner)) then
    raise exception 'NOT_ADMIN' using errcode = 'P0001';
  end if;

  if extract(isodow from p_week_start) <> 1 then
    raise exception 'WEEK_START_NOT_MONDAY' using errcode = 'P0001';
  end if;

  select coalesce(a.evaluation_grace_hours, 60), coalesce(a.reward_amount, 500)
    into v_grace, v_amount
    from attendance_config a where a.owner_id = p_owner;

  v_grace  := coalesce(v_grace, 60);
  v_amount := coalesce(v_amount, 500);

  v_due := ((p_week_start + 5)::timestamp at time zone 'Asia/Manila')
           + make_interval(hours => v_grace);

  if now() < v_due then
    raise exception 'WEEK_NOT_READY' using errcode = 'P0001';
  end if;

  with roster as (
    select p.id, p.display_name, p.position
      from profiles p
     where coalesce(p.owner_id, p.id) = p_owner
       and p.role in ('worker','teamLeader')
       and not ojt_is(p.id)   -- 0129: OJT interns are left out of the Weekly bonus
       and coalesce(p.status, 'active') = 'active'
  ),
  tally as (
    select r.id      as worker_id,
           r.display_name,
           r.position,
           count(*) filter (where d.required)                                      as required_days,
           -- 0078: an unverified day was still a day worked.
           count(*) filter (where d.day_status in ('on_time','late','unverified')) as completed_days,
           count(*) filter (where d.day_status = 'on_time')                        as on_time_days,
           count(*) filter (where d.day_status = 'late')                           as late_days,
           count(*) filter (where d.required and d.day_status = 'missing')         as missing_days,
           count(*) filter (where d.required and d.day_status = 'unverified')      as unverified_days
      from roster r
      cross join lateral attendance_week_days(r.id, p_week_start) d
     group by r.id, r.display_name, r.position
  ),
  scored as (
    select t.*,
           (t.required_days > 0 and t.on_time_days >= t.required_days
            and t.late_days = 0 and t.missing_days = 0
            and t.unverified_days = 0) as qualified          -- 0078
      from tally t
  ),
  ins as (
    insert into attendance_weekly_rewards (
      owner_id, worker_id, worker_name, worker_position,
      week_start, week_end,
      required_days, completed_days, on_time_days, late_days, missing_days,
      unverified_days,                                       -- 0078
      status, amount, evaluated_at
    )
    select p_owner, s.worker_id, s.display_name, s.position,
           p_week_start, p_week_start + 4,
           s.required_days, s.completed_days, s.on_time_days, s.late_days, s.missing_days,
           s.unverified_days,
           case when s.qualified then 'qualified' else 'disqualified' end,
           case when s.qualified then v_amount else 0 end,
           now()
      from scored s
    on conflict (worker_id, week_start) do nothing
    returning 1
  )
  select count(*) into v_count from ins;

  return v_count;
end $function$;

CREATE OR REPLACE FUNCTION public.att_duty_save(p_position text, p_duties text, p_active boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner uuid := att_report_owner();
  v_pos   text := att_position_trade(p_position);
  v_txt   text := btrim(coalesce(p_duties, ''));
  v_row   att_position_duties%rowtype;
begin
  -- 0129: OJT office accounts are view-only
  if ojt_is(auth.uid()) then
    raise exception 'OJT_VIEW_ONLY' using errcode = 'P0001';
  end if;
  if char_length(v_pos) < 1 or char_length(v_pos) > 80 then
    raise exception 'DUTY_POSITION_INVALID' using errcode = 'P0001';
  end if;
  if char_length(v_txt) < 1 or char_length(v_txt) > 2000 then
    raise exception 'DUTY_TEXT_INVALID' using errcode = 'P0001';
  end if;
  insert into att_position_duties (owner_id, position, duties, active, updated_by, updated_at)
  values (v_owner, v_pos, v_txt, coalesce(p_active, true), auth.uid(), now())
  on conflict (owner_id, lower(position)) do update
     set duties = excluded.duties, active = excluded.active,
         updated_by = auth.uid(), updated_at = now()
  returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'position', v_row.position, 'duties', v_row.duties,
                            'active', v_row.active, 'updated_at', v_row.updated_at);
end $function$;

CREATE OR REPLACE FUNCTION public.att_week_report(p_week_start date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner uuid := att_report_owner();
  v_end   date;
  v_hist  date;
  v_roster jsonb;
  v_recs   jsonb;
  v_duties jsonb;
  v_projects jsonb;
begin
  if p_week_start is null or extract(isodow from p_week_start) <> 1 then
    raise exception 'WEEK_START_NOT_MONDAY' using errcode = 'P0001';
  end if;
  v_end := p_week_start + 6;

  select min(effective_on) into v_hist from att_report_eligibility where owner_id = v_owner;

  with ev as (select worker_id, eligible, effective_on, id from att_report_eligibility
               where owner_id = v_owner and effective_on <= v_end),
  start_state as (select distinct on (worker_id) worker_id, eligible from ev
                   where effective_on < p_week_start order by worker_id, effective_on desc, id desc),
  elig as (select worker_id from start_state where eligible
           union select worker_id from ev where eligible and effective_on between p_week_start and v_end),
  recs as (select distinct worker_id from attendance_records
            where owner_id = v_owner and work_date between p_week_start and v_end),
  members as (select coalesce(e.worker_id, r.worker_id) as worker_id,
                     case when e.worker_id is not null then 'eligible' else 'records' end as in_roster
                from elig e full join recs r on r.worker_id = e.worker_id)
  select coalesce(jsonb_agg(jsonb_build_object(
           'worker_id', m.worker_id, 'worker_no', p.worker_no,
           'name', coalesce(nullif(btrim(p.display_name), ''), split_part(p.email, '@', 1)),
           'position', p.position, 'role', p.role,
           'active', coalesce(p.status, 'active') = 'active',
           'in_roster', m.in_roster)
         order by lower(coalesce(nullif(btrim(p.display_name), ''), split_part(p.email, '@', 1))), m.worker_id), '[]'::jsonb)
    into v_roster
    from members m left join profiles p on p.id = m.worker_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id, 'worker_id', r.worker_id, 'worker_name', r.worker_name,
           'worker_position', r.worker_position, 'work_date', r.work_date, 'status', r.status,
           'timein_at', r.timein_at, 'timein_project_system', r.timein_project_system,
           'timein_folder_id', r.timein_folder_id, 'timein_pm_project_id', r.timein_pm_project_id,
           'timein_office_id', r.timein_office_id,   -- 0129
           'timein_project_name', r.timein_project_name, 'timein_photo_path', r.timein_photo_path,
           'timein_description', r.timein_description, 'timein_location_status', r.timein_location_status,
           'timein_is_mock', r.timein_is_mock, 'timein_was_offline', r.timein_was_offline,
           'timeout_at', r.timeout_at, 'timeout_project_system', r.timeout_project_system,
           'timeout_folder_id', r.timeout_folder_id, 'timeout_pm_project_id', r.timeout_pm_project_id,
           'timeout_office_id', r.timeout_office_id,   -- 0129
           'timeout_project_name', r.timeout_project_name, 'timeout_photo_path', r.timeout_photo_path,
           'timeout_extra_photo_paths', to_jsonb(r.timeout_extra_photo_paths),
           'timeout_description', r.timeout_description, 'timeout_event_id', r.timeout_event_id,
           'timeout_location_status', r.timeout_location_status, 'timeout_is_mock', r.timeout_is_mock,
           'timeout_was_offline', r.timeout_was_offline, 'total_minutes', r.total_minutes,
           'abandoned_at', r.abandoned_at, 'abandoned_note', r.abandoned_note)
         order by r.work_date, r.timein_at, r.id), '[]'::jsonb)
    into v_recs
    from attendance_records r
   where r.owner_id = v_owner and r.work_date between p_week_start and v_end;

  select coalesce(jsonb_agg(jsonb_build_object('position', d.position, 'duties', d.duties, 'updated_at', d.updated_at)
         order by lower(d.position)), '[]'::jsonb)
    into v_duties
    from att_position_duties d where d.owner_id = v_owner and d.active;

  -- Every Attendance site of the company, from the same function the Time In
  -- picker's admin list uses. The browser decides which to show: hidden sites
  -- are flagged, and 'completed' is Project Control's folders.completed_at
  -- (PM sites are listed active-only by 0072, so never completed).
  -- 0129: the active Offices are listed beside the sites, in the same lower(name) order.
  select coalesce(jsonb_agg(x.obj order by lower(x.pname), x.psys, x.pid), '[]'::jsonb)
    into v_projects
    from (
      select jsonb_build_object(
               'project_system', s.project_system, 'project_id', s.project_id,
               'project_name', s.project_name, 'hidden', coalesce(s.hidden, false),
               'completed', (s.project_system = 'pc' and f.completed_at is not null)) as obj,
             s.project_name as pname, s.project_system::text as psys, s.project_id as pid
        from attendance_projects_for_admin() s
        left join folders f on s.project_system = 'pc' and f.id = s.project_id
      union all
      select jsonb_build_object(
               'project_system', 'office', 'project_id', o.id,
               'project_name', o.name, 'hidden', false, 'completed', false),
             o.name, 'office'::text, o.id
        from att_offices o
       where o.owner_id = v_owner and o.active
    ) x;

  return jsonb_build_object(
    'week_start', to_char(p_week_start, 'YYYY-MM-DD'), 'week_end', to_char(v_end, 'YYYY-MM-DD'),
    'generated_at', now(), 'history_starts_on', to_char(v_hist, 'YYYY-MM-DD'),
    'roster', v_roster, 'records', v_recs, 'duties', v_duties, 'projects', v_projects);
end $function$;
