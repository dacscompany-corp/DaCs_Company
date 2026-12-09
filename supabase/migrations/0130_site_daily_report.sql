-- ════════════════════════════════════════════════════════════════════
-- 0130 · SITE SUPERVISOR DAILY REPORT
--
-- Spec: docs/superpowers/specs/2026-12-06-site-supervisor-daily-report-design.md
-- Plan: docs/superpowers/plans/2026-12-06-site-supervisor-daily-report.md
--
-- A site supervisor (profiles.role = 'supervisor') sends one daily report per
-- assigned site, raises needs for the office, and reads the office's replies.
-- The office reads the reports and works a needs board.
--
-- OUTSIDE THE MONEY MODEL. No sr_ function reads or writes a peso, an
-- expense, payroll, a purchase, a billing period, a budget or the BOQ %.
-- Names, sites, words and photos only.
--
-- Who: the MAIN OWNER (owner role, owner_id null, active; never
-- allowed_modules) assigns sites, sets the due time and changes a
-- supervisor's status. Office accounts (owner / active staff, not OJT)
-- read the reports. A supervisor sees only their own sites.
--
-- Tables are closed (RLS on, no policies, no grants): every read and write
-- goes through the security definer functions in this file.
-- A day is a Manila day; a report is expected Monday to Saturday.
--
-- Built in four sections (1 tables, roles, sites; 2 reports; 3 needs and the
-- office board; 4 storage and push). Does not depend on 0128 or 0129.
-- Idempotent: safe to re-run.
-- ════════════════════════════════════════════════════════════════════

-- ════ 1. Tables, roles, sites, settings, profile guard ═══════════════

-- One row per company: when a day's report is due (Manila time).
create table if not exists sr_settings (
  owner_id uuid primary key references profiles(id),
  due_time time not null default '17:00',
  updated_by uuid references profiles(id),
  updated_at timestamptz not null default now()
);

-- Who looks after which site. One live supervisor per site.
create table if not exists sr_supervisor_sites (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id),
  supervisor_id uuid not null references profiles(id),
  project_system text not null check (project_system in ('pc', 'pm')),
  project_id uuid not null,
  assigned_by uuid not null references profiles(id),
  assigned_at timestamptz not null default now(),
  removed_by uuid references profiles(id),
  removed_at timestamptz
);
create unique index if not exists sr_one_supervisor_per_site
  on sr_supervisor_sites (project_system, project_id) where removed_at is null;
create index if not exists sr_supervisor_sites_sup
  on sr_supervisor_sites (supervisor_id) where removed_at is null;

-- Append-only log of who was given or lost what. by_user is null when the
-- change was made with no signed-in user (service role / SQL editor).
create table if not exists sr_role_events (
  id bigint generated always as identity primary key,
  owner_id uuid not null references profiles(id),
  user_id uuid not null references profiles(id),
  action text not null check (action in ('created', 'site_assigned', 'site_removed', 'deactivated', 'reactivated')),
  project_system text check (project_system in ('pc', 'pm')),
  project_id uuid,
  by_user uuid references profiles(id),
  at timestamptz not null default now(),
  op_id uuid unique
);
create index if not exists sr_role_events_owner on sr_role_events (owner_id, id desc);

-- Reports (written by Task 2's functions).
create table if not exists sr_reports (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id),
  project_system text not null check (project_system in ('pc', 'pm')),
  project_id uuid not null,
  report_day date not null,
  kind text not null check (kind in ('report', 'no_work')),
  body jsonb not null,
  sent_by uuid not null references profiles(id),
  sent_at timestamptz not null,
  edited_by uuid references profiles(id),
  edited_at timestamptz,
  unique (project_system, project_id, report_day)
);
create index if not exists sr_reports_owner_day on sr_reports (owner_id, report_day desc);

create table if not exists sr_report_events (
  id bigint generated always as identity primary key,
  report_id uuid not null references sr_reports(id),
  op_id uuid not null unique,
  actor uuid not null references profiles(id),
  at timestamptz not null default now(),
  action text not null check (action in ('sent', 'edited')),
  body jsonb not null
);
create index if not exists sr_report_events_report on sr_report_events (report_id, id);

-- Needs raised by a supervisor, worked by the office (Task 3).
create table if not exists sr_needs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id),
  project_system text not null check (project_system in ('pc', 'pm')),
  project_id uuid not null,
  op_id uuid not null unique,
  need_type text not null check (need_type in
    ('permit_pullout', 'delivery', 'materials', 'tools', 'manpower', 'client_decision', 'other')),
  title text not null,
  needed_by date not null,
  note text not null default '',
  photo_path text,
  raised_by uuid not null references profiles(id),
  raised_at timestamptz not null default now(),
  raised_day date not null,
  status text not null default 'waiting' check (status in ('waiting', 'handling', 'done', 'cant', 'cancelled')),
  handler_id uuid references profiles(id),
  handled_at timestamptz,
  reply text,
  closed_by uuid references profiles(id),
  closed_at timestamptz
);
create index if not exists sr_needs_owner_status on sr_needs (owner_id, status, needed_by);
create index if not exists sr_needs_site on sr_needs (project_system, project_id, raised_at desc);

create table if not exists sr_need_events (
  id bigint generated always as identity primary key,
  need_id uuid not null references sr_needs(id),
  op_id uuid not null unique,
  actor uuid not null references profiles(id),
  at timestamptz not null default now(),
  action text not null check (action in ('raised', 'taken', 'taken_over', 'done', 'cant', 'cancelled')),
  note text
);
create index if not exists sr_need_events_need on sr_need_events (need_id, id);

-- The office's answers under a report (Task 3).
create table if not exists sr_replies (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id),
  report_id uuid not null references sr_reports(id),
  op_id uuid not null unique,
  author_id uuid not null references profiles(id),
  text text not null,
  at timestamptz not null default now()
);
create index if not exists sr_replies_report on sr_replies (report_id, at);

-- Web push subscriptions (Task 4).
create table if not exists sr_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id),
  user_id uuid not null references profiles(id),
  kind text not null check (kind in ('reminder', 'summary')),
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  unique (user_id, kind, endpoint)
);

alter table sr_settings enable row level security;
alter table sr_supervisor_sites enable row level security;
alter table sr_role_events enable row level security;
alter table sr_reports enable row level security;
alter table sr_report_events enable row level security;
alter table sr_needs enable row level security;
alter table sr_need_events enable row level security;
alter table sr_replies enable row level security;
alter table sr_push_subscriptions enable row level security;
revoke all on table sr_settings from public, anon, authenticated;
revoke all on table sr_supervisor_sites from public, anon, authenticated;
revoke all on table sr_role_events from public, anon, authenticated;
revoke all on table sr_reports from public, anon, authenticated;
revoke all on table sr_report_events from public, anon, authenticated;
revoke all on table sr_needs from public, anon, authenticated;
revoke all on table sr_need_events from public, anon, authenticated;
revoke all on table sr_replies from public, anon, authenticated;
revoke all on table sr_push_subscriptions from public, anon, authenticated;

-- ── Internal helpers ────────────────────────────────────────────────

-- The Manila calendar day of a moment. Never worked out in JS.
create or replace function sr_manila_day(p_at timestamptz) returns date
language sql immutable set search_path = public, pg_temp as $$
  select (p_at at time zone 'Asia/Manila')::date
$$;

-- A report is expected Monday to Saturday.
create or replace function sr_expected_dow(p_day date) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select extract(isodow from p_day) between 1 and 6
$$;

-- The main owner: owner role, no owner_id, active. Never allowed_modules.
create or replace function sr_is_main_owner() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from profiles p
                  where p.id = auth.uid() and p.role = 'owner' and p.owner_id is null
                    and coalesce(p.status, 'active') = 'active')
$$;

-- An OJT intern (0129). 0129 may not be applied, so the table is looked up
-- by name and its absence means "nobody is OJT".
create or replace function sr_is_ojt(p_user uuid) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v boolean;
begin
  if p_user is null or to_regclass('public.ojt_accounts') is null then
    return false;
  end if;
  execute 'select exists (select 1 from public.ojt_accounts where user_id = $1)' into v using p_user;
  return coalesce(v, false);
end;
$$;

-- An active site supervisor. Granted to authenticated: storage rules call it.
create or replace function sr_is_supervisor() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from profiles p
                  where p.id = auth.uid() and p.role = 'supervisor'
                    and coalesce(p.status, 'active') = 'active')
$$;

-- The supervisor's company, or SUPERVISOR_ONLY.
create or replace function sr_supervisor_owner() returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  select coalesce(p.owner_id, p.id) into v
    from profiles p
   where p.id = auth.uid() and p.role = 'supervisor' and coalesce(p.status, 'active') = 'active';
  if auth.uid() is null or v is null then
    raise exception 'SUPERVISOR_ONLY' using errcode = 'P0001';
  end if;
  return v;
end;
$$;

-- The office caller's company (attendance_data_owner rule: owner_id, else
-- the account itself), or OFFICE_ONLY. OJT interns are not office here.
create or replace function sr_office() returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  if auth.uid() is null or not coalesce(pr_is_office(), false) or sr_is_ojt(auth.uid()) then
    raise exception 'OFFICE_ONLY' using errcode = 'P0001';
  end if;
  select coalesce(p.owner_id, p.id) into v from profiles p where p.id = auth.uid();
  return v;
end;
$$;

-- The sites a company can have a supervisor on: running main project
-- folders (pc) and active Project Management projects (pm).
create or replace function sr_company_sites(p_owner uuid)
returns table (project_system text, project_id uuid, name text)
language sql stable security definer set search_path = public, pg_temp as $$
  select 'pc'::text, f.id, btrim(f.name)
    from folders f
   where f.owner_id = p_owner and f.parent_folder_id is null and f.completed_at is null
     and nullif(btrim(f.name), '') is not null
  union all
  select 'pm'::text, c.id, coalesce(nullif(btrim(c.project_name), ''), btrim(c.client_name))
    from construction_projects c
   where (c.owner_id = p_owner or c.owner_id is null)
     and coalesce(c.status, 'active') = 'active'
     and coalesce(nullif(btrim(c.project_name), ''), nullif(btrim(c.client_name), '')) is not null
$$;

-- A site's name, or null when it is not one of this company's sites
-- (completed and removed ones included).
create or replace function sr_site_name(p_owner uuid, p_system text, p_project uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select s.name from sr_company_sites(p_owner) s
   where s.project_system = p_system and s.project_id = p_project
$$;

-- The site's current supervisor, or null.
create or replace function sr_site_supervisor(p_system text, p_project uuid) returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select s.supervisor_id from sr_supervisor_sites s
   where s.project_system = p_system and s.project_id = p_project and s.removed_at is null
$$;

-- May this person see the site? A supervisor: only their own live site.
-- An office account (not OJT): any site of its company.
create or replace function sr_can_see_site(p_user uuid, p_system text, p_project uuid) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_role text; v_status text; v_company uuid;
begin
  select p.role, coalesce(p.status, 'active'), coalesce(p.owner_id, p.id)
    into v_role, v_status, v_company
    from profiles p where p.id = p_user;
  if v_role is null or v_status <> 'active' then
    return false;
  end if;
  if v_role = 'supervisor' then
    return sr_site_supervisor(p_system, p_project) = p_user;
  end if;
  if v_role in ('owner', 'staff') and not sr_is_ojt(p_user) then
    return sr_site_name(v_company, p_system, p_project) is not null;
  end if;
  return false;
end;
$$;

-- When a day's report is due (Manila time). Default 17:00.
create or replace function sr_due_time(p_owner uuid) returns time
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select s.due_time from sr_settings s where s.owner_id = p_owner), time '17:00')
$$;

-- The main owner's company, or MAIN_OWNER_ONLY.
create or replace function sr_main_owner_company() returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not sr_is_main_owner() then
    raise exception 'MAIN_OWNER_ONLY' using errcode = 'P0001';
  end if;
  return auth.uid();
end;
$$;

revoke all on function sr_manila_day(timestamptz) from public, anon, authenticated;
revoke all on function sr_expected_dow(date) from public, anon, authenticated;
revoke all on function sr_is_main_owner() from public, anon, authenticated;
revoke all on function sr_is_ojt(uuid) from public, anon, authenticated;
revoke all on function sr_supervisor_owner() from public, anon, authenticated;
revoke all on function sr_office() from public, anon, authenticated;
revoke all on function sr_company_sites(uuid) from public, anon, authenticated;
revoke all on function sr_site_name(uuid, text, uuid) from public, anon, authenticated;
revoke all on function sr_site_supervisor(text, uuid) from public, anon, authenticated;
revoke all on function sr_can_see_site(uuid, text, uuid) from public, anon, authenticated;
revoke all on function sr_due_time(uuid) from public, anon, authenticated;
revoke all on function sr_main_owner_company() from public, anon, authenticated;
revoke all on function sr_is_supervisor() from public, anon;
grant execute on function sr_is_supervisor() to authenticated;

-- ── Main owner: supervisors, sites, due time ────────────────────────

-- Everything the supervisors screen needs in one read.
create or replace function sr_supervisor_list() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_owner uuid := sr_main_owner_company();
begin
  return jsonb_build_object(
    'due_time', to_char(sr_due_time(v_owner), 'HH24:MI'),
    'supervisors', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id,
               'name', coalesce(nullif(btrim(p.display_name), ''),
                                nullif(btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''), p.email),
               'email', p.email,
               'status', coalesce(p.status, 'active'),
               'sites', coalesce((
                 select jsonb_agg(jsonb_build_object(
                          'system', s.project_system, 'project_id', s.project_id,
                          'name', sr_site_name(v_owner, s.project_system, s.project_id),
                          'assigned_at', s.assigned_at) order by s.assigned_at)
                   from sr_supervisor_sites s
                  where s.supervisor_id = p.id and s.removed_at is null), '[]'::jsonb))
             order by coalesce(nullif(btrim(p.display_name), ''), p.email))
        from profiles p where p.role = 'supervisor' and p.owner_id = v_owner), '[]'::jsonb),
    'sites', coalesce((
      select jsonb_agg(jsonb_build_object(
               'system', c.project_system, 'project_id', c.project_id, 'name', c.name,
               'supervisor_id', sr_site_supervisor(c.project_system, c.project_id))
             order by c.name)
        from sr_company_sites(v_owner) c), '[]'::jsonb),
    'log', coalesce((
      select jsonb_agg(jsonb_build_object(
               'at', e.at, 'action', e.action,
               'user_name', (select coalesce(nullif(btrim(u.display_name), ''), u.email) from profiles u where u.id = e.user_id),
               'by_name', (select coalesce(nullif(btrim(b.display_name), ''), b.email) from profiles b where b.id = e.by_user),
               'site_name', case when e.project_id is null then null
                                 else sr_site_name(v_owner, e.project_system, e.project_id) end)
             order by e.id desc)
        from (select * from sr_role_events where owner_id = v_owner order by id desc limit 50) e), '[]'::jsonb));
end;
$$;

-- Give a site to a supervisor (moving it closes the old supervisor's row).
create or replace function sr_assign_site(p_op uuid, p_user uuid, p_system text, p_project uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_owner uuid := sr_main_owner_company(); v_old sr_supervisor_sites%rowtype;
begin
  if p_op is null then raise exception 'BAD_OP' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('sr_sites:' || v_owner::text, 0));
  if exists (select 1 from sr_role_events where op_id = p_op) then
    return jsonb_build_object('ok', true, 'repeated', true);
  end if;
  if not exists (select 1 from profiles p
                  where p.id = p_user and p.role = 'supervisor' and p.owner_id = v_owner
                    and coalesce(p.status, 'active') = 'active') then
    raise exception 'NOT_A_SUPERVISOR' using errcode = 'P0001';
  end if;
  if p_system is null or p_project is null or sr_site_name(v_owner, p_system, p_project) is null then
    raise exception 'NOT_A_SITE' using errcode = 'P0001';
  end if;
  select * into v_old from sr_supervisor_sites
   where project_system = p_system and project_id = p_project and removed_at is null for update;
  if found then
    -- A pm project with no owner is open to every company: never touch another company's row.
    if v_old.owner_id <> v_owner then raise exception 'NOT_A_SITE' using errcode = 'P0001'; end if;
    if v_old.supervisor_id = p_user then
      return jsonb_build_object('ok', true, 'repeated', true);
    end if;
    update sr_supervisor_sites set removed_by = auth.uid(), removed_at = now() where id = v_old.id;
    insert into sr_role_events (owner_id, user_id, action, project_system, project_id, by_user)
    values (v_owner, v_old.supervisor_id, 'site_removed', p_system, p_project, auth.uid());
  end if;
  insert into sr_supervisor_sites (owner_id, supervisor_id, project_system, project_id, assigned_by)
  values (v_owner, p_user, p_system, p_project, auth.uid());
  insert into sr_role_events (owner_id, user_id, action, project_system, project_id, by_user, op_id)
  values (v_owner, p_user, 'site_assigned', p_system, p_project, auth.uid(), p_op);
  return jsonb_build_object('ok', true, 'repeated', false);
end;
$$;

-- Take a site off its supervisor.
create or replace function sr_unassign_site(p_op uuid, p_system text, p_project uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_owner uuid := sr_main_owner_company(); v_old sr_supervisor_sites%rowtype;
begin
  if p_op is null then raise exception 'BAD_OP' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('sr_sites:' || v_owner::text, 0));
  if exists (select 1 from sr_role_events where op_id = p_op) then
    return jsonb_build_object('ok', true, 'repeated', true);
  end if;
  select * into v_old from sr_supervisor_sites
   where owner_id = v_owner and project_system = p_system and project_id = p_project and removed_at is null for update;
  if not found then
    return jsonb_build_object('ok', true, 'repeated', true);
  end if;
  update sr_supervisor_sites set removed_by = auth.uid(), removed_at = now() where id = v_old.id;
  insert into sr_role_events (owner_id, user_id, action, project_system, project_id, by_user, op_id)
  values (v_owner, v_old.supervisor_id, 'site_removed', p_system, p_project, auth.uid(), p_op);
  return jsonb_build_object('ok', true, 'repeated', false);
end;
$$;

-- The day's due time, 'HH:MM' between 12:00 and 23:00.
create or replace function sr_set_due_time(p_time text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_owner uuid := sr_main_owner_company(); v_t time;
begin
  if p_time is null or p_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    raise exception 'BAD_DUE_TIME' using errcode = 'P0001';
  end if;
  v_t := p_time::time;
  if v_t < time '12:00' or v_t > time '23:00' then
    raise exception 'BAD_DUE_TIME' using errcode = 'P0001';
  end if;
  insert into sr_settings (owner_id, due_time, updated_by, updated_at)
  values (v_owner, v_t, auth.uid(), now())
  on conflict (owner_id) do update set due_time = excluded.due_time,
    updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  return jsonb_build_object('ok', true, 'due_time', to_char(v_t, 'HH24:MI'));
end;
$$;

revoke all on function sr_supervisor_list() from public, anon, authenticated;
revoke all on function sr_assign_site(uuid, uuid, text, uuid) from public, anon, authenticated;
revoke all on function sr_unassign_site(uuid, text, uuid) from public, anon, authenticated;
revoke all on function sr_set_due_time(text) from public, anon, authenticated;
grant execute on function sr_supervisor_list() to authenticated;
grant execute on function sr_assign_site(uuid, uuid, text, uuid) to authenticated;
grant execute on function sr_unassign_site(uuid, text, uuid) to authenticated;
grant execute on function sr_set_due_time(text) to authenticated;

-- ── Profile guard: only the main owner changes a supervisor's status ──
-- Deactivating closes every open site (an inactive supervisor would leave
-- the sites Late every day); reactivating restores none.
create or replace function sr_profiles_after() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_company uuid := coalesce(new.owner_id, new.id); r record;
begin
  if auth.uid() is not null and not sr_is_main_owner() then
    raise exception 'MAIN_OWNER_ONLY' using errcode = 'P0001';
  end if;
  if coalesce(new.status, 'active') <> 'active' then
    for r in select id, project_system, project_id from sr_supervisor_sites
              where supervisor_id = new.id and removed_at is null order by assigned_at loop
      update sr_supervisor_sites set removed_by = auth.uid(), removed_at = now() where id = r.id;
      insert into sr_role_events (owner_id, user_id, action, project_system, project_id, by_user)
      values (v_company, new.id, 'site_removed', r.project_system, r.project_id, auth.uid());
    end loop;
    insert into sr_role_events (owner_id, user_id, action, by_user)
    values (v_company, new.id, 'deactivated', auth.uid());
  else
    insert into sr_role_events (owner_id, user_id, action, by_user)
    values (v_company, new.id, 'reactivated', auth.uid());
  end if;
  return null;
end;
$$;
revoke all on function sr_profiles_after() from public, anon, authenticated;

drop trigger if exists profiles_sr_after on profiles;
create trigger profiles_sr_after after update of status on profiles
  for each row when (old.role = 'supervisor' and old.status is distinct from new.status)
  execute function sr_profiles_after();


-- ════ 2. Reports ═════════════════════════════════════════════════════
-- One report per site per Manila day (sr_reports' unique key). Sending is
-- idempotent by op id and editable the same day: the row is updated in
-- place, the first sender stays sent_by, the editor is edited_by, and every
-- send is one row in sr_report_events (sent, then edited).
--
-- The *_at functions take the user and the clock, so the tests drive them
-- with fixed moments; the public RPCs below pass auth.uid() and now().

-- A person's name for screens: display_name, else first + last, else ''.
-- NEVER the email: these names reach supervisors and the phone.
create or replace function sr_person_name(p_id uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select coalesce(nullif(btrim(p.display_name), ''),
                                   nullif(btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''))
                     from profiles p where p.id = p_id), '')
$$;

-- When the day's report is due.
create or replace function sr_due_at(p_owner uuid, p_day date) returns timestamptz
language sql stable security definer set search_path = public, pg_temp as $$
  select (p_day + sr_due_time(p_owner)) at time zone 'Asia/Manila'
$$;

-- The supervisor whose row covers that Manila day, or null.
create or replace function sr_assigned_on(p_owner uuid, p_system text, p_project uuid, p_day date) returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select s.supervisor_id from sr_supervisor_sites s
   where s.owner_id = p_owner and s.project_system = p_system and s.project_id = p_project
     and sr_manila_day(s.assigned_at) <= p_day
     and (s.removed_at is null or sr_manila_day(s.removed_at) > p_day)
   order by s.assigned_at desc
   limit 1
$$;

-- Was the report late? Measured from the first moment the row became a
-- 'report' (a no_work day sent early does not count), up to event p_upto
-- when given. Never late on a day that is not expected (Sunday, or no
-- supervisor on the site that day).
create or replace function sr_report_late(p_owner uuid, p_system text, p_project uuid, p_day date,
                                          p_report uuid, p_upto bigint default null) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select min(e.at) from sr_report_events e
                    where e.report_id = p_report and e.body ->> 'kind' = 'report'
                      and (p_upto is null or e.id <= p_upto)) > sr_due_at(p_owner, p_day), false)
     and sr_expected_dow(p_day) and sr_assigned_on(p_owner, p_system, p_project, p_day) is not null
$$;

-- One site-day's state, first match wins:
--   a report row -> sent (sent_late: after the due time) · a no_work row ->
--   no_work · Sunday or nobody on the site that day -> not_expected · a past
--   day -> not_sent · today from the due time -> late · otherwise not_sent.
create or replace function sr_status(p_owner uuid, p_system text, p_project uuid, p_day date, p_at timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r sr_reports%rowtype; v_due timestamptz := sr_due_at(p_owner, p_day); v_status text;
begin
  select * into r from sr_reports
   where owner_id = p_owner and project_system = p_system and project_id = p_project and report_day = p_day;
  if found then
    return jsonb_build_object(
      'status', case when r.kind = 'report' then 'sent' else 'no_work' end,
      'report_id', r.id, 'kind', r.kind, 'sent_at', r.sent_at, 'edited_at', r.edited_at,
      'sent_late', r.kind = 'report' and sr_report_late(p_owner, p_system, p_project, p_day, r.id));
  end if;
  if not sr_expected_dow(p_day) or sr_assigned_on(p_owner, p_system, p_project, p_day) is null then
    v_status := 'not_expected';
  elsif p_day < sr_manila_day(p_at) then
    v_status := 'not_sent';
  elsif p_at >= v_due then
    v_status := 'late';
  else
    v_status := 'not_sent';
  end if;
  return jsonb_build_object('status', v_status, 'report_id', null, 'kind', null,
                            'sent_at', null, 'edited_at', null, 'sent_late', false);
end;
$$;

-- The active supervisor's company, or SUPERVISOR_ONLY. (sr_supervisor_owner
-- reads auth.uid(); the *_at functions take the user.)
create or replace function sr_sup_company(p_user uuid) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  select coalesce(p.owner_id, p.id) into v
    from profiles p
   where p.id = p_user and p.role = 'supervisor' and coalesce(p.status, 'active') = 'active';
  if p_user is null or v is null then
    raise exception 'SUPERVISOR_ONLY' using errcode = 'P0001';
  end if;
  return v;
end;
$$;

-- A supervisor's own site: the company, or NOT_A_SITE (not a running site of
-- this company) / NOT_YOUR_SITE (someone else's, or nobody's).
create or replace function sr_assert_my_site(p_user uuid, p_system text, p_project uuid) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_owner uuid := sr_sup_company(p_user);
begin
  if p_system is null or p_project is null or sr_site_name(v_owner, p_system, p_project) is null then
    raise exception 'NOT_A_SITE' using errcode = 'P0001';
  end if;
  if sr_site_supervisor(p_system, p_project) is distinct from p_user then
    raise exception 'NOT_YOUR_SITE' using errcode = 'P0001';
  end if;
  return v_owner;
end;
$$;

-- ── Photo path and body validation ──────────────────────────────────

-- siteReports/<company>/<pc|pm>/<site>/<uuid>.jpg for exactly this site.
create or replace function sr_photo_path_ok(p_owner uuid, p_system text, p_project uuid, p_path text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select coalesce(p_path ~ ('^siteReports/' || p_owner::text || '/' || p_system || '/' || p_project::text
                            || '/[0-9a-f-]{36}\.jpg$'), false)
    and p_system in ('pc', 'pm')
$$;

-- Raise BAD_REPORT naming the field.
create or replace function sr_bad(p_field text) returns void
language plpgsql immutable set search_path = public, pg_temp as $$
begin
  raise exception 'BAD_REPORT' using errcode = 'P0001', detail = p_field;
end;
$$;

-- A required text of p_min..p_max characters (after trimming).
create or replace function sr_txt(p_val jsonb, p_field text, p_min int, p_max int) returns text
language plpgsql immutable set search_path = public, pg_temp as $$
declare v text;
begin
  if jsonb_typeof(p_val) is distinct from 'string' then perform sr_bad(p_field); end if;
  v := btrim(p_val #>> '{}');
  if char_length(v) < p_min or char_length(v) > p_max then perform sr_bad(p_field); end if;
  return v;
end;
$$;

-- An optional text (missing or null is ''), at most p_max characters.
create or replace function sr_opt_txt(p_val jsonb, p_field text, p_max int) returns text
language plpgsql immutable set search_path = public, pg_temp as $$
declare v text;
begin
  if p_val is null or jsonb_typeof(p_val) = 'null' then return ''; end if;
  if jsonb_typeof(p_val) <> 'string' then perform sr_bad(p_field); end if;
  v := btrim(p_val #>> '{}');
  if char_length(v) > p_max then perform sr_bad(p_field); end if;
  return v;
end;
$$;

-- A BOQ item id: null or a short string.
create or replace function sr_opt_id(p_val jsonb, p_field text) returns text
language plpgsql immutable set search_path = public, pg_temp as $$
begin
  if p_val is null or jsonb_typeof(p_val) = 'null' then return null; end if;
  return sr_txt(p_val, p_field, 1, 100);
end;
$$;

-- A uuid string, lower-cased.
create or replace function sr_uuid(p_val jsonb, p_field text) returns uuid
language plpgsql immutable set search_path = public, pg_temp as $$
begin
  if jsonb_typeof(p_val) is distinct from 'string'
     or (p_val #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    perform sr_bad(p_field);
  end if;
  return (p_val #>> '{}')::uuid;
end;
$$;

-- A list of at most p_max distinct uuids (missing is empty), as a jsonb array.
create or replace function sr_uuid_list(p_val jsonb, p_field text, p_max int) returns jsonb
language plpgsql immutable set search_path = public, pg_temp as $$
declare v jsonb := '[]'::jsonb; e jsonb; u uuid;
begin
  if p_val is null or jsonb_typeof(p_val) = 'null' then return v; end if;
  if jsonb_typeof(p_val) <> 'array' or jsonb_array_length(p_val) > p_max then perform sr_bad(p_field); end if;
  for e in select value from jsonb_array_elements(p_val) loop
    u := sr_uuid(e, p_field);
    if not v @> to_jsonb(u::text) then v := v || to_jsonb(u::text); end if;
  end loop;
  return v;
end;
$$;

-- The stored shape of a report body, or a refusal:
--   PHOTO_REQUIRED · REASON_REQUIRED · NOTE_REQUIRED · BAD_REPORT (detail =
--   the field). Unknown keys are dropped. A line's reason is kept only when
--   its state is not_yet (otherwise stored null).
-- (The plan sketched sr_clean_body(p_body); the photo path, the crew and the
-- site checks need the company and the site, so they are arguments.)
create or replace function sr_clean_body(p_owner uuid, p_system text, p_project uuid, p_body jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_kind text; v_day text; v_arr jsonb; v_it jsonb; v_e jsonb; v_i jsonb;
  v_text text; v_state text; v_reason text; v_note text; v_from boolean;
  v_work jsonb := '[]'::jsonb; v_photos jsonb := '[]'::jsonb; v_plan jsonb := '[]'::jsonb; v_vis jsonb := '[]'::jsonb;
  v_timed jsonb; v_added jsonb := '[]'::jsonb; v_removed jsonb; v_tags jsonb := '[]'::jsonb;
  v_tag text; v_incident boolean; v_crew jsonb; v_wid text; v_who text; v_pnote text;
begin
  if p_body is null or jsonb_typeof(p_body) <> 'object' then perform sr_bad('body'); end if;
  if jsonb_typeof(p_body -> 'day') is distinct from 'string'
     or (p_body ->> 'day') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    perform sr_bad('day');
  end if;
  begin
    v_day := ((p_body ->> 'day')::date)::text;
  exception when others then
    perform sr_bad('day');
  end;
  v_kind := p_body ->> 'kind';

  -- A day with no work.
  if v_kind = 'no_work' then
    v_reason := p_body ->> 'reason';
    if jsonb_typeof(p_body -> 'reason') is distinct from 'string'
       or v_reason not in ('holiday', 'rain', 'no_crew', 'other') then
      perform sr_bad('reason');
    end if;
    v_note := sr_opt_txt(p_body -> 'note', 'note', 300);
    if v_reason = 'other' and v_note = '' then
      raise exception 'NOTE_REQUIRED' using errcode = 'P0001';
    end if;
    return jsonb_build_object('kind', 'no_work', 'day', v_day, 'reason', v_reason, 'note', v_note);
  end if;
  if v_kind is distinct from 'report' then perform sr_bad('kind'); end if;

  -- Work done today.
  v_arr := p_body -> 'work';
  if jsonb_typeof(v_arr) is distinct from 'array' or jsonb_array_length(v_arr) not between 1 and 40 then
    perform sr_bad('work');
  end if;
  for v_it in select value from jsonb_array_elements(v_arr) loop
    if jsonb_typeof(v_it) <> 'object' then perform sr_bad('work'); end if;
    v_text := sr_txt(v_it -> 'text', 'work.text', 1, 200);
    v_state := case when jsonb_typeof(v_it -> 'state') = 'string' then v_it ->> 'state' end;
    if v_state is null or v_state not in ('done', 'ongoing', 'not_yet') then perform sr_bad('work.state'); end if;
    if v_it -> 'from_plan' is null or jsonb_typeof(v_it -> 'from_plan') = 'null' then v_from := false;
    elsif jsonb_typeof(v_it -> 'from_plan') = 'boolean' then v_from := (v_it ->> 'from_plan')::boolean;
    else perform sr_bad('work.from_plan'); end if;
    v_note := sr_opt_txt(v_it -> 'note', 'work.note', 300);
    v_reason := null;
    if v_state = 'not_yet' then
      v_reason := case when jsonb_typeof(v_it -> 'reason') = 'string' then btrim(v_it ->> 'reason') end;
      if v_reason is null or v_reason = '' then
        raise exception 'REASON_REQUIRED' using errcode = 'P0001';
      end if;
      if v_reason not in ('rain', 'no_materials', 'waiting_permit', 'client_change', 'no_workers', 'other') then
        perform sr_bad('work.reason');
      end if;
      if v_reason = 'other' and v_note = '' then
        raise exception 'NOTE_REQUIRED' using errcode = 'P0001';
      end if;
    end if;
    v_work := v_work || jsonb_build_array(jsonb_build_object(
      'text', v_text, 'boq_item_id', sr_opt_id(v_it -> 'boq_item_id', 'work.boq_item_id'),
      'from_plan', v_from, 'state', v_state, 'reason', v_reason, 'note', v_note));
  end loop;

  -- Photos: one to six, all under this site's folder.
  v_arr := p_body -> 'photos';
  if v_arr is null or jsonb_typeof(v_arr) = 'null' or (jsonb_typeof(v_arr) = 'array' and jsonb_array_length(v_arr) = 0) then
    raise exception 'PHOTO_REQUIRED' using errcode = 'P0001';
  end if;
  if jsonb_typeof(v_arr) <> 'array' or jsonb_array_length(v_arr) > 6 then perform sr_bad('photos'); end if;
  for v_e in select value from jsonb_array_elements(v_arr) loop
    if jsonb_typeof(v_e) <> 'string' or not sr_photo_path_ok(p_owner, p_system, p_project, v_e #>> '{}') then
      perform sr_bad('photos');
    end if;
    v_photos := v_photos || v_e;
  end loop;

  -- Who worked: the timed-in list, people added by hand, people taken off.
  v_it := p_body -> 'workers';
  if v_it is null or jsonb_typeof(v_it) = 'null' then v_it := '{}'::jsonb; end if;
  if jsonb_typeof(v_it) <> 'object' then perform sr_bad('workers'); end if;
  v_timed := sr_uuid_list(v_it -> 'timed_in', 'workers.timed_in', 100);
  v_removed := sr_uuid_list(v_it -> 'removed', 'workers.removed', 100);
  v_arr := v_it -> 'added';
  if v_arr is not null and jsonb_typeof(v_arr) <> 'null' then
    if jsonb_typeof(v_arr) <> 'array' or jsonb_array_length(v_arr) > 30 then perform sr_bad('workers.added'); end if;
    for v_e in select value from jsonb_array_elements(v_arr) loop
      if jsonb_typeof(v_e) <> 'object' then perform sr_bad('workers.added'); end if;
      v_who := sr_txt(v_e -> 'name', 'workers.added', 1, 80);
      v_wid := null;
      if v_e -> 'worker_id' is not null and jsonb_typeof(v_e -> 'worker_id') <> 'null' then
        v_wid := sr_uuid(v_e -> 'worker_id', 'workers.added')::text;
      end if;
      v_added := v_added || jsonb_build_array(jsonb_build_object('worker_id', v_wid, 'name', v_who));
    end loop;
  end if;

  -- Everyone named must be a profile of this company (any role or status).
  for v_e in select value from jsonb_array_elements(v_timed || v_removed) loop
    if not exists (select 1 from profiles p where p.id = (v_e #>> '{}')::uuid and coalesce(p.owner_id, p.id) = p_owner) then
      perform sr_bad('workers');
    end if;
  end loop;
  for v_e in select value from jsonb_array_elements(v_added) loop
    if v_e ->> 'worker_id' is not null
       and not exists (select 1 from profiles p where p.id = (v_e ->> 'worker_id')::uuid and coalesce(p.owner_id, p.id) = p_owner) then
      perform sr_bad('workers');
    end if;
  end loop;

  -- Problems.
  v_it := p_body -> 'problems';
  if v_it is null or jsonb_typeof(v_it) = 'null' then v_it := '{}'::jsonb; end if;
  if jsonb_typeof(v_it) <> 'object' then perform sr_bad('problems'); end if;
  v_arr := v_it -> 'tags';
  if v_arr is not null and jsonb_typeof(v_arr) <> 'null' then
    if jsonb_typeof(v_arr) <> 'array' or jsonb_array_length(v_arr) > 6 then perform sr_bad('problems.tags'); end if;
    for v_e in select value from jsonb_array_elements(v_arr) loop
      v_tag := case when jsonb_typeof(v_e) = 'string' then v_e #>> '{}' end;
      if v_tag is null or v_tag not in ('none', 'rain', 'no_materials', 'waiting_permit', 'client_change', 'other') then
        perform sr_bad('problems.tags');
      end if;
      if not v_tags @> to_jsonb(v_tag) then v_tags := v_tags || to_jsonb(v_tag); end if;
    end loop;
  end if;
  if v_tags @> '"none"'::jsonb and jsonb_array_length(v_tags) > 1 then perform sr_bad('problems.tags'); end if;
  v_pnote := sr_opt_txt(v_it -> 'note', 'problems.note', 500);
  if v_tags @> '"other"'::jsonb and v_pnote = '' then
    raise exception 'NOTE_REQUIRED' using errcode = 'P0001';
  end if;

  -- Visitors.
  v_arr := p_body -> 'visitors';
  if v_arr is not null and jsonb_typeof(v_arr) <> 'null' then
    if jsonb_typeof(v_arr) <> 'array' or jsonb_array_length(v_arr) > 10 then perform sr_bad('visitors'); end if;
    for v_e in select value from jsonb_array_elements(v_arr) loop
      v_text := sr_opt_txt(v_e, 'visitors', 200);
      if v_text <> '' then v_vis := v_vis || to_jsonb(v_text); end if;
    end loop;
  end if;

  -- Safety.
  v_it := p_body -> 'safety';
  if v_it is null or jsonb_typeof(v_it) = 'null' then v_it := '{}'::jsonb; end if;
  if jsonb_typeof(v_it) <> 'object' then perform sr_bad('safety'); end if;
  if v_it -> 'incident' is null or jsonb_typeof(v_it -> 'incident') = 'null' then v_incident := false;
  elsif jsonb_typeof(v_it -> 'incident') = 'boolean' then v_incident := (v_it ->> 'incident')::boolean;
  else perform sr_bad('safety.incident'); end if;
  v_note := sr_opt_txt(v_it -> 'note', 'safety.note', 500);
  if v_incident and v_note = '' then
    raise exception 'NOTE_REQUIRED' using errcode = 'P0001';
  end if;

  -- Tomorrow's plan.
  v_arr := p_body -> 'plan';
  if v_arr is not null and jsonb_typeof(v_arr) <> 'null' then
    if jsonb_typeof(v_arr) <> 'array' or jsonb_array_length(v_arr) > 40 then perform sr_bad('plan'); end if;
    for v_e in select value from jsonb_array_elements(v_arr) loop
      if jsonb_typeof(v_e) <> 'object' then perform sr_bad('plan'); end if;
      v_plan := v_plan || jsonb_build_array(jsonb_build_object(
        'text', sr_txt(v_e -> 'text', 'plan.text', 1, 200), 'boq_item_id', sr_opt_id(v_e -> 'boq_item_id', 'plan.boq_item_id')));
    end loop;
  end if;

  -- Crew: active workers and team leaders of this company, not OJT interns.
  v_crew := sr_uuid_list(p_body -> 'crew', 'crew', 100);
  for v_e in select value from jsonb_array_elements(v_crew) loop
    if not exists (select 1 from profiles p
                    where p.id = (v_e #>> '{}')::uuid and coalesce(p.owner_id, p.id) = p_owner
                      and p.role in ('worker', 'teamLeader') and coalesce(p.status, 'active') = 'active')
       or sr_is_ojt((v_e #>> '{}')::uuid) then
      perform sr_bad('crew');
    end if;
  end loop;

  return jsonb_build_object(
    'kind', 'report', 'day', v_day, 'work', v_work, 'photos', v_photos,
    'workers', jsonb_build_object('timed_in', v_timed, 'added', v_added, 'removed', v_removed),
    'problems', jsonb_build_object('tags', v_tags, 'note', v_pnote),
    'visitors', v_vis,
    'safety', jsonb_build_object('incident', v_incident, 'note', v_note),
    'plan', v_plan, 'crew', v_crew);
end;
$$;

-- ── The supervisor's reads and the send ─────────────────────────────

-- The supervisor's home: today, each current site's state.
create or replace function sr_home_at(p_user uuid, p_at timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_owner uuid := sr_sup_company(p_user); v_day date := sr_manila_day(p_at);
begin
  return jsonb_build_object(
    'owner_id', v_owner,
    'me', jsonb_build_object('id', p_user, 'name', sr_person_name(p_user)),
    'day', v_day,
    'weekday', extract(isodow from v_day)::int,
    'expected', sr_expected_dow(v_day),
    'due_at', sr_due_at(v_owner, v_day),
    'now', p_at,
    'sites', coalesce((
      select jsonb_agg(jsonb_build_object('system', s.project_system, 'project_id', s.project_id, 'name', s.name)
                       || sr_status(v_owner, s.project_system, s.project_id, v_day, p_at) order by s.name, s.project_id)
        from (select ss.project_system, ss.project_id, sr_site_name(v_owner, ss.project_system, ss.project_id) as name
                from sr_supervisor_sites ss
               where ss.supervisor_id = p_user and ss.removed_at is null) s
       where s.name is not null), '[]'::jsonb),
    -- Needs of the caller's current sites (anyone may have raised them): open
    -- ones, and ones closed (done / can't / cancelled) in the last 7 Manila days.
    'needs', coalesce((
      select jsonb_agg(sr_need_json(n, v_day) order by n.raised_at desc, n.id)
        from sr_needs n
       where n.owner_id = v_owner
         and sr_site_name(v_owner, n.project_system, n.project_id) is not null
         and exists (select 1 from sr_supervisor_sites ss
                      where ss.supervisor_id = p_user and ss.removed_at is null
                        and ss.project_system = n.project_system and ss.project_id = n.project_id)
         and (n.status in ('waiting', 'handling') or sr_manila_day(n.closed_at) > v_day - 7)), '[]'::jsonb),
    -- The office's replies of the last 7 Manila days under reports of those sites, newest first.
    'replies', coalesce((
      select jsonb_agg(sr_reply_json(y) order by y.at desc, y.id)
        from sr_replies y
        join sr_reports rp on rp.id = y.report_id
       where y.owner_id = v_owner
         and exists (select 1 from sr_supervisor_sites ss
                      where ss.supervisor_id = p_user and ss.removed_at is null
                        and ss.project_system = rp.project_system and ss.project_id = rp.project_id)
         and sr_manila_day(y.at) > v_day - 7), '[]'::jsonb));
end;
$$;

-- Everything the report form starts from, for one site, today.
create or replace function sr_report_start_at(p_user uuid, p_at timestamptz, p_system text, p_project uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := sr_assert_my_site(p_user, p_system, p_project);
  v_day date := sr_manila_day(p_at);
  v_rep sr_reports%rowtype; v_has boolean; v_plan_from date; v_plan jsonb; v_folder uuid;
begin
  select * into v_rep from sr_reports
   where owner_id = v_owner and project_system = p_system and project_id = p_project and report_day = v_day;
  v_has := found;
  -- The last full report before today (a no_work day carries no plan).
  select r.report_day, r.body -> 'plan' into v_plan_from, v_plan from sr_reports r
   where r.owner_id = v_owner and r.project_system = p_system and r.project_id = p_project and r.kind = 'report' and r.report_day < v_day
   order by r.report_day desc limit 1;
  if p_system = 'pc' then
    v_folder := p_project;
  else
    select c.folder_id into v_folder from construction_projects c where c.id = p_project;
  end if;
  return jsonb_build_object(
    'site', jsonb_build_object('system', p_system, 'project_id', p_project, 'name', sr_site_name(v_owner, p_system, p_project)),
    'day', v_day,
    'due_at', sr_due_at(v_owner, v_day),
    'status', sr_status(v_owner, p_system, p_project, v_day, p_at) ->> 'status',
    'report', case when v_has then jsonb_build_object('id', v_rep.id, 'kind', v_rep.kind, 'body', v_rep.body,
                                                      'sent_at', v_rep.sent_at, 'edited_at', v_rep.edited_at) end,
    'plan_from', v_plan_from,
    'plan', coalesce(v_plan, '[]'::jsonb),
    'boq_items', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.sub_item_id, 'label', b.sub_label, 'group', b.cost_label)
                       order by b.cost_pos, b.sub_pos)
        from wr_boq_ids(v_folder) b), '[]'::jsonb),
    'timed_in', coalesce((
      select jsonb_agg(jsonb_build_object('worker_id', t.worker_id, 'name', t.name) order by t.name, t.worker_id)
        from (select distinct on (a.worker_id) a.worker_id,
                     coalesce(nullif(btrim(pr.display_name), ''), nullif(btrim(a.worker_name), '')) as name
                from attendance_records a left join profiles pr on pr.id = a.worker_id
               where a.work_date = v_day and a.owner_id = v_owner and a.abandoned_at is null and a.worker_id is not null
                 and ((p_system = 'pc' and a.timein_project_system = 'pc' and a.timein_folder_id = p_project)
                   or (p_system = 'pm' and a.timein_project_system = 'pm' and a.timein_pm_project_id = p_project))
               order by a.worker_id) t), '[]'::jsonb),
    'crew_choices', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'role', c.role) order by c.name, c.id)
        from (select p.id, sr_person_name(p.id) as name, p.role from profiles p
               where coalesce(p.owner_id, p.id) = v_owner and p.role in ('worker', 'teamLeader')
                 and coalesce(p.status, 'active') = 'active' and not sr_is_ojt(p.id)) c), '[]'::jsonb),
    -- This site's needs raised today (any status), oldest first.
    'needs_today', coalesce((
      select jsonb_agg(sr_need_json(n, v_day) order by n.raised_at, n.id)
        from sr_needs n
       where n.owner_id = v_owner and n.project_system = p_system and n.project_id = p_project
         and n.raised_day = v_day), '[]'::jsonb));
end;
$$;

-- Send (or edit) today's report for a site. A repeat of the op returns the
-- first answer with repeated:true and changes nothing.
create or replace function sr_report_send_at(p_user uuid, p_at timestamptz, p_op uuid, p_system text, p_project uuid, p_body jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := sr_sup_company(p_user);
  v_day date := sr_manila_day(p_at);
  v_bd date; v_body jsonb; v_id uuid; v_r sr_reports%rowtype; v_ev sr_report_events%rowtype; v_action text;
begin
  if p_op is null then raise exception 'BAD_OP' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('sr_op:' || p_op::text, 0));
  select * into v_ev from sr_report_events where op_id = p_op;
  if found then
    if v_ev.actor <> p_user then raise exception 'BAD_OP' using errcode = 'P0001'; end if;
    -- The first answer, rebuilt from the event: what this op did, as of then.
    select * into v_r from sr_reports where id = v_ev.report_id;
    return jsonb_build_object('report_id', v_r.id, 'day', v_r.report_day,
      'status', case v_ev.body ->> 'kind' when 'report' then 'sent' else 'no_work' end,
      'sent_at', v_r.sent_at,
      'edited_at', case when v_ev.action = 'edited' then v_ev.at end,
      'sent_late', v_ev.body ->> 'kind' = 'report'
                   and sr_report_late(v_r.owner_id, v_r.project_system, v_r.project_id, v_r.report_day, v_r.id, v_ev.id),
      'repeated', true);
  end if;

  perform sr_assert_my_site(p_user, p_system, p_project);

  -- Only today can be sent: a past (or future) day is closed.
  begin
    v_bd := (p_body ->> 'day')::date;
  exception when others then
    v_bd := null;
  end;
  if v_bd is not null and v_bd <> v_day then
    raise exception 'DAY_CLOSED' using errcode = 'P0001';
  end if;

  v_body := sr_clean_body(v_owner, p_system, p_project, p_body);

  insert into sr_reports (owner_id, project_system, project_id, report_day, kind, body, sent_by, sent_at)
  values (v_owner, p_system, p_project, v_day, v_body ->> 'kind', v_body, p_user, p_at)
  on conflict (project_system, project_id, report_day) do nothing
  returning id into v_id;
  if v_id is not null then
    v_action := 'sent';
  else
    select * into v_r from sr_reports
     where project_system = p_system and project_id = p_project and report_day = v_day for update;
    -- Same shared-project rule: never edit another company's report.
    if v_r.owner_id <> v_owner then raise exception 'NOT_A_SITE' using errcode = 'P0001'; end if;
    -- "No work today" turned into a full report: that is the first real send, so the
    -- sent time follows it (and agrees with the late flag). Same-kind edits keep sent_at.
    update sr_reports set kind = v_body ->> 'kind', body = v_body, edited_by = p_user, edited_at = p_at,
           sent_at = case when v_r.kind = 'no_work' and v_body ->> 'kind' = 'report' then p_at else sent_at end
     where id = v_r.id;
    v_id := v_r.id;
    v_action := 'edited';
  end if;
  insert into sr_report_events (report_id, op_id, actor, at, action, body)
  values (v_id, p_op, p_user, p_at, v_action, v_body);

  select * into v_r from sr_reports where id = v_id;
  return jsonb_build_object('report_id', v_r.id, 'day', v_r.report_day,
    'status', sr_status(v_owner, p_system, p_project, v_day, p_at) ->> 'status',
    'sent_at', v_r.sent_at, 'edited_at', v_r.edited_at,
    'sent_late', sr_status(v_owner, p_system, p_project, v_day, p_at) -> 'sent_late', 'repeated', false);
end;
$$;

-- The caller's current sites for the 30 days before p_before (excluded),
-- newest first. A null p_before means tomorrow, so today is the newest day.
-- work = the texts of the work lines; problems = the problem tags.
create or replace function sr_my_history_at(p_user uuid, p_at timestamptz, p_before date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := sr_sup_company(p_user);
  v_before date := coalesce(p_before, sr_manila_day(p_at) + 1);
  v jsonb;
begin
  with s as (
    select ss.project_system, ss.project_id, sr_site_name(v_owner, ss.project_system, ss.project_id) as name
      from sr_supervisor_sites ss
     where ss.supervisor_id = p_user and ss.removed_at is null),
  d as (select (v_before - g)::date as day from generate_series(1, 30) g)
  select jsonb_build_object('days', coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'sites', coalesce((
    select jsonb_agg(jsonb_build_object(
             'system', s.project_system, 'project_id', s.project_id, 'name', s.name,
             'status', x.st ->> 'status', 'report_id', x.st -> 'report_id', 'kind', x.st -> 'kind',
             'work', case when r.kind = 'report'
                          then coalesce((select jsonb_agg(w -> 'text') from jsonb_array_elements(r.body -> 'work') w), '[]'::jsonb)
                          else '[]'::jsonb end,
             'problems', case when r.kind = 'report' then coalesce(r.body -> 'problems' -> 'tags', '[]'::jsonb) else '[]'::jsonb end)
           order by s.name, s.project_id)
      from s
      cross join lateral (select sr_status(v_owner, s.project_system, s.project_id, d.day, p_at) as st) x
      left join sr_reports r on r.id = (x.st ->> 'report_id')::uuid
     where s.name is not null), '[]'::jsonb)) order by d.day desc), '[]'::jsonb))
    into v from d;
  return v;
end;
$$;

-- ── Reading one report (the office, or the site's supervisor) ───────

create or replace function sr_report_get(p_report uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid(); v_office boolean; v_owner uuid; r sr_reports%rowtype;
begin
  v_office := v_uid is not null and coalesce(pr_is_office(), false) and not sr_is_ojt(v_uid);
  if v_office then
    select coalesce(p.owner_id, p.id) into v_owner from profiles p where p.id = v_uid;
  else
    v_owner := sr_sup_company(v_uid);
  end if;
  select * into r from sr_reports where id = p_report;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  if v_office then
    if r.owner_id <> v_owner then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  elsif r.owner_id <> v_owner then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  elsif sr_site_supervisor(r.project_system, r.project_id) is distinct from v_uid then
    raise exception 'NOT_YOUR_SITE' using errcode = 'P0001';
  end if;

  return sr_report_json(r, now());
end;
$$;

-- ── Public RPCs: the signed-in user and the real clock ──────────────

create or replace function sr_home() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return sr_home_at(auth.uid(), now());
end;
$$;

create or replace function sr_report_start(p_system text, p_project uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return sr_report_start_at(auth.uid(), now(), p_system, p_project);
end;
$$;

create or replace function sr_report_send(p_op uuid, p_system text, p_project uuid, p_body jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return sr_report_send_at(auth.uid(), now(), p_op, p_system, p_project, p_body);
end;
$$;

create or replace function sr_my_history(p_before date default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return sr_my_history_at(auth.uid(), now(), p_before);
end;
$$;

revoke all on function sr_person_name(uuid) from public, anon, authenticated;
revoke all on function sr_report_late(uuid, text, uuid, date, uuid, bigint) from public, anon, authenticated;
revoke all on function sr_due_at(uuid, date) from public, anon, authenticated;
revoke all on function sr_assigned_on(uuid, text, uuid, date) from public, anon, authenticated;
revoke all on function sr_status(uuid, text, uuid, date, timestamptz) from public, anon, authenticated;
revoke all on function sr_sup_company(uuid) from public, anon, authenticated;
revoke all on function sr_assert_my_site(uuid, text, uuid) from public, anon, authenticated;
revoke all on function sr_photo_path_ok(uuid, text, uuid, text) from public, anon, authenticated;
revoke all on function sr_bad(text) from public, anon, authenticated;
revoke all on function sr_txt(jsonb, text, int, int) from public, anon, authenticated;
revoke all on function sr_opt_txt(jsonb, text, int) from public, anon, authenticated;
revoke all on function sr_opt_id(jsonb, text) from public, anon, authenticated;
revoke all on function sr_uuid(jsonb, text) from public, anon, authenticated;
revoke all on function sr_uuid_list(jsonb, text, int) from public, anon, authenticated;
revoke all on function sr_clean_body(uuid, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function sr_home_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function sr_report_start_at(uuid, timestamptz, text, uuid) from public, anon, authenticated;
revoke all on function sr_report_send_at(uuid, timestamptz, uuid, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function sr_my_history_at(uuid, timestamptz, date) from public, anon, authenticated;
revoke all on function sr_report_get(uuid) from public, anon, authenticated;
revoke all on function sr_home() from public, anon, authenticated;
revoke all on function sr_report_start(text, uuid) from public, anon, authenticated;
revoke all on function sr_report_send(uuid, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function sr_my_history(date) from public, anon, authenticated;
grant execute on function sr_home() to authenticated;
grant execute on function sr_report_start(text, uuid) to authenticated;
grant execute on function sr_report_send(uuid, text, uuid, jsonb) to authenticated;
grant execute on function sr_report_get(uuid) to authenticated;
grant execute on function sr_my_history(date) to authenticated;


-- ════ 3. Needs, replies, day board ═══════════════════════════════════
-- A supervisor raises a need (permit for pull-out, delivery, materials ...) on
-- one of their sites; the office takes it (waiting -> handling), then closes it
-- (done, or can't with a reason). The need list is shared: any office account
-- may take, take over or close any need of the company, and the events keep who
-- did what. A supervisor may cancel only while it is still waiting. The office
-- also answers a report (sr_replies) and reads a day board of every site.
--
-- Every write takes p_op: a repeat of the same op returns the first answer
-- (repeated:true) and changes nothing. Every action on an existing need locks
-- its row (for update). A need or a reply never reads or writes money.

-- A site's name for screens: the running site's name, else the folder / project
-- the name still lives in, else '(site removed)'.
create or replace function sr_site_label(p_owner uuid, p_system text, p_project uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    sr_site_name(p_owner, p_system, p_project),
    case p_system
      when 'pc' then (select btrim(f.name) from folders f where f.id = p_project)
      else (select coalesce(nullif(btrim(c.project_name), ''), btrim(c.client_name))
              from construction_projects c where c.id = p_project) end,
    '(site removed)')
$$;

-- The need as every screen reads it. due_soon: still waiting and wanted by
-- tomorrow (a Manila day) or earlier.
create or replace function sr_need_json(n sr_needs, p_today date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return jsonb_build_object(
    'id', n.id,
    'site', jsonb_build_object('system', n.project_system, 'project_id', n.project_id,
                               'name', sr_site_label(n.owner_id, n.project_system, n.project_id)),
    'raised_by', jsonb_build_object('id', n.raised_by, 'name', sr_person_name(n.raised_by)),
    'need_type', n.need_type, 'title', n.title, 'needed_by', n.needed_by, 'note', n.note,
    'photo_path', n.photo_path, 'status', n.status, 'raised_at', n.raised_at,
    'handler', case when n.handler_id is null then null
                    else jsonb_build_object('id', n.handler_id, 'name', sr_person_name(n.handler_id)) end,
    'handled_at', n.handled_at, 'reply', n.reply, 'closed_at', n.closed_at,
    'due_soon', n.status = 'waiting' and n.needed_by <= p_today + 1);
end;
$$;

-- An office reply with the report it answers (day and site), for the supervisor's home.
create or replace function sr_reply_json(y sr_replies) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare rp sr_reports%rowtype;
begin
  select * into rp from sr_reports where id = y.report_id;
  return jsonb_build_object(
    'id', y.id, 'report_id', y.report_id, 'day', rp.report_day,
    'site', jsonb_build_object('system', rp.project_system, 'project_id', rp.project_id,
                               'name', sr_site_label(rp.owner_id, rp.project_system, rp.project_id)),
    'author', jsonb_build_object('id', y.author_id, 'name', sr_person_name(y.author_id)),
    'text', y.text, 'at', y.at);
end;
$$;

-- One report as sr_report_get and the day board show it: the body, who sent
-- and edited it, a name for every id in it, that site's needs raised that day
-- (oldest first) and the office's replies (oldest first).
create or replace function sr_report_json(r sr_reports, p_at timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_names jsonb;
begin
  -- A name for every id in the body (crew, timed in, taken off, added with an account).
  select coalesce(jsonb_object_agg(i.id::text, sr_person_name(i.id)), '{}'::jsonb) into v_names
    from (select distinct x::uuid as id from (
            select jsonb_array_elements_text(coalesce(r.body -> 'crew', '[]'::jsonb)) as x
            union all select jsonb_array_elements_text(coalesce(r.body -> 'workers' -> 'timed_in', '[]'::jsonb))
            union all select jsonb_array_elements_text(coalesce(r.body -> 'workers' -> 'removed', '[]'::jsonb))
            union all select a ->> 'worker_id'
                        from jsonb_array_elements(coalesce(r.body -> 'workers' -> 'added', '[]'::jsonb)) a
                       where a ->> 'worker_id' is not null) ids) i
    join profiles pp on pp.id = i.id and coalesce(pp.owner_id, pp.id) = r.owner_id;

  return jsonb_build_object(
    'id', r.id,
    'site', jsonb_build_object('system', r.project_system, 'project_id', r.project_id,
                               'name', sr_site_label(r.owner_id, r.project_system, r.project_id)),
    'day', r.report_day, 'kind', r.kind, 'body', r.body,
    'sent_by', jsonb_build_object('id', r.sent_by, 'name', sr_person_name(r.sent_by)),
    'sent_at', r.sent_at,
    'edited_by', case when r.edited_by is null then null
                      else jsonb_build_object('id', r.edited_by, 'name', sr_person_name(r.edited_by)) end,
    'edited_at', r.edited_at,
    'sent_late', r.kind = 'report' and sr_report_late(r.owner_id, r.project_system, r.project_id, r.report_day, r.id),
    'names', v_names,
    'needs', coalesce((
      select jsonb_agg(sr_need_json(n, sr_manila_day(p_at)) order by n.raised_at, n.id)
        from sr_needs n
       where n.owner_id = r.owner_id and n.project_system = r.project_system and n.project_id = r.project_id
         and n.raised_day = r.report_day), '[]'::jsonb),
    'replies', coalesce((
      select jsonb_agg(sr_reply_json(y) order by y.at, y.id) from sr_replies y where y.report_id = r.id), '[]'::jsonb));
end;
$$;

-- ── Need writes ─────────────────────────────────────────────────────

-- Lock one need of the company, or NOT_FOUND (also for another company's).
create or replace function sr_need_lock(p_owner uuid, p_need uuid) returns sr_needs
language plpgsql security definer set search_path = public, pg_temp as $$
declare n sr_needs%rowtype;
begin
  select * into n from sr_needs where id = p_need and owner_id = p_owner for update;
  if not found then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  return n;
end;
$$;

-- A repeated op: the need as it is now, repeated:true; null when the op is new.
-- An op that belongs to another person, need or kind of action is BAD_OP.
create or replace function sr_need_replay(p_user uuid, p_op uuid, p_need uuid, p_actions text[], p_day date) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare e sr_need_events%rowtype; n sr_needs%rowtype;
begin
  select * into e from sr_need_events where op_id = p_op;
  if not found then return null; end if;
  if e.actor <> p_user or e.need_id is distinct from p_need or not (e.action = any (p_actions)) then
    raise exception 'BAD_OP' using errcode = 'P0001';
  end if;
  select * into n from sr_needs where id = e.need_id;
  return sr_need_json(n, p_day) || jsonb_build_object('repeated', true);
end;
$$;

-- Raise a need on one of my sites.
create or replace function sr_need_raise(p_op uuid, p_system text, p_project uuid, p_type text, p_title text,
                                         p_needed_by date, p_note text, p_photo text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := auth.uid(); v_owner uuid := sr_sup_company(auth.uid());
  v_at timestamptz := now(); v_day date := sr_manila_day(now());
  n sr_needs%rowtype; v_title text := btrim(p_title); v_note text := coalesce(btrim(p_note), ''); v_photo text := nullif(btrim(p_photo), '');
begin
  if p_op is null then raise exception 'BAD_OP' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('sr_op:' || p_op::text, 0));
  select * into n from sr_needs where op_id = p_op;
  if found then
    if n.raised_by <> v_user then raise exception 'BAD_OP' using errcode = 'P0001'; end if;
    return sr_need_json(n, v_day) || jsonb_build_object('repeated', true);
  end if;
  if exists (select 1 from sr_need_events where op_id = p_op) then
    raise exception 'BAD_OP' using errcode = 'P0001';
  end if;

  perform sr_assert_my_site(v_user, p_system, p_project);
  if p_type is null or p_type not in ('permit_pullout', 'delivery', 'materials', 'tools', 'manpower', 'client_decision', 'other')
     or v_title is null or char_length(v_title) not between 1 and 120
     or char_length(v_note) > 500
     or (v_photo is not null and not sr_photo_path_ok(v_owner, p_system, p_project, v_photo))
     or p_needed_by is null or p_needed_by < v_day or p_needed_by > v_day + 60 then
    raise exception 'BAD_NEED' using errcode = 'P0001';
  end if;

  insert into sr_needs (owner_id, project_system, project_id, op_id, need_type, title, needed_by, note, photo_path,
                        raised_by, raised_at, raised_day)
  values (v_owner, p_system, p_project, p_op, p_type, v_title, p_needed_by, v_note, v_photo, v_user, v_at, v_day)
  returning * into n;
  insert into sr_need_events (need_id, op_id, actor, at, action) values (n.id, p_op, v_user, v_at, 'raised');
  return sr_need_json(n, v_day) || jsonb_build_object('repeated', false);
end;
$$;

-- Withdraw a need, only while it is still waiting, by the supervisor now on that site.
create or replace function sr_need_cancel(p_op uuid, p_need uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := auth.uid(); v_owner uuid := sr_sup_company(auth.uid());
  v_at timestamptz := now(); v_day date := sr_manila_day(now()); n sr_needs%rowtype; v_re jsonb;
begin
  if p_op is null then raise exception 'BAD_OP' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('sr_op:' || p_op::text, 0));
  v_re := sr_need_replay(v_user, p_op, p_need, array['cancelled'], v_day);
  if v_re is not null then return v_re; end if;

  n := sr_need_lock(v_owner, p_need);
  if sr_site_supervisor(n.project_system, n.project_id) is distinct from v_user then
    raise exception 'NOT_YOUR_SITE' using errcode = 'P0001';
  end if;
  if n.status <> 'waiting' then raise exception 'NEED_NOT_WAITING' using errcode = 'P0001'; end if;
  update sr_needs set status = 'cancelled', closed_by = v_user, closed_at = v_at where id = n.id
  returning * into n;
  insert into sr_need_events (need_id, op_id, actor, at, action) values (n.id, p_op, v_user, v_at, 'cancelled');
  return sr_need_json(n, v_day) || jsonb_build_object('repeated', false);
end;
$$;

-- The office takes a waiting need, or takes one over from a colleague. The
-- current handler pressing it again changes nothing and adds no event.
create or replace function sr_need_take(p_op uuid, p_need uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := sr_office(); v_user uuid := auth.uid();
  v_at timestamptz := now(); v_day date := sr_manila_day(now()); n sr_needs%rowtype; v_re jsonb; v_action text;
begin
  if p_op is null then raise exception 'BAD_OP' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('sr_op:' || p_op::text, 0));
  v_re := sr_need_replay(v_user, p_op, p_need, array['taken', 'taken_over'], v_day);
  if v_re is not null then return v_re; end if;

  n := sr_need_lock(v_owner, p_need);
  if n.status not in ('waiting', 'handling') then raise exception 'NEED_CLOSED' using errcode = 'P0001'; end if;
  if n.status = 'handling' and n.handler_id = v_user then
    return sr_need_json(n, v_day) || jsonb_build_object('repeated', false);
  end if;
  v_action := case n.status when 'waiting' then 'taken' else 'taken_over' end;
  update sr_needs set status = 'handling', handler_id = v_user, handled_at = v_at where id = n.id
  returning * into n;
  insert into sr_need_events (need_id, op_id, actor, at, action) values (n.id, p_op, v_user, v_at, v_action);
  return sr_need_json(n, v_day) || jsonb_build_object('repeated', false);
end;
$$;

-- Close a need that is being handled: p_action 'done' (p_text is the answer,
-- up to 300, may be empty) or 'cant' (p_text is the reason, 3 to 300). Any
-- office account may close it; closed_by and the event keep who did, the
-- handler stays as it was.
create or replace function sr_need_finish(p_op uuid, p_need uuid, p_action text, p_text text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := sr_office(); v_user uuid := auth.uid();
  v_at timestamptz := now(); v_day date := sr_manila_day(now()); n sr_needs%rowtype; v_re jsonb;
  v_text text := nullif(btrim(p_text), '');
begin
  if p_op is null then raise exception 'BAD_OP' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('sr_op:' || p_op::text, 0));
  v_re := sr_need_replay(v_user, p_op, p_need, array[p_action], v_day);
  if v_re is not null then return v_re; end if;

  n := sr_need_lock(v_owner, p_need);
  if n.status in ('done', 'cant', 'cancelled') then raise exception 'NEED_CLOSED' using errcode = 'P0001'; end if;
  if n.status <> 'handling' then raise exception 'NEED_NOT_HANDLING' using errcode = 'P0001'; end if;
  if p_action = 'cant' then
    if v_text is null or char_length(v_text) not between 3 and 300 then
      raise exception 'REASON_REQUIRED' using errcode = 'P0001';
    end if;
  elsif char_length(coalesce(v_text, '')) > 300 then
    raise exception 'BAD_NEED' using errcode = 'P0001';
  end if;
  update sr_needs set status = p_action, reply = v_text, closed_by = v_user, closed_at = v_at where id = n.id
  returning * into n;
  insert into sr_need_events (need_id, op_id, actor, at, action, note) values (n.id, p_op, v_user, v_at, p_action, v_text);
  return sr_need_json(n, v_day) || jsonb_build_object('repeated', false);
end;
$$;

create or replace function sr_need_done(p_op uuid, p_need uuid, p_reply text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return sr_need_finish(p_op, p_need, 'done', p_reply);
end;
$$;

create or replace function sr_need_cant(p_op uuid, p_need uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return sr_need_finish(p_op, p_need, 'cant', p_reason);
end;
$$;

-- ── The office's needs board and replies ────────────────────────────

-- Waiting (by the date wanted, then when raised), being handled (oldest taken
-- first) and done / can't closed in the last 7 Manila days (newest first).
create or replace function sr_needs_board() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_owner uuid := sr_office(); v_day date := sr_manila_day(now());
begin
  return jsonb_build_object(
    'waiting', coalesce((
      select jsonb_agg(sr_need_json(n, v_day) order by n.needed_by, n.raised_at, n.id)
        from sr_needs n where n.owner_id = v_owner and n.status = 'waiting'), '[]'::jsonb),
    'handling', coalesce((
      select jsonb_agg(sr_need_json(n, v_day) order by n.handled_at, n.raised_at, n.id)
        from sr_needs n where n.owner_id = v_owner and n.status = 'handling'), '[]'::jsonb),
    'done_week', coalesce((
      select jsonb_agg(sr_need_json(n, v_day) order by n.closed_at desc, n.id)
        from sr_needs n
       where n.owner_id = v_owner and n.status in ('done', 'cant') and sr_manila_day(n.closed_at) > v_day - 7), '[]'::jsonb));
end;
$$;

-- Answer a report (1 to 500 characters).
create or replace function sr_reply(p_op uuid, p_report uuid, p_text text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := sr_office(); v_user uuid := auth.uid(); v_text text := btrim(p_text); y sr_replies%rowtype;
begin
  if p_op is null then raise exception 'BAD_OP' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('sr_op:' || p_op::text, 0));
  select * into y from sr_replies where op_id = p_op;
  if found then
    if y.author_id <> v_user or y.report_id <> p_report then raise exception 'BAD_OP' using errcode = 'P0001'; end if;
    return sr_reply_json(y) || jsonb_build_object('repeated', true);
  end if;
  if not exists (select 1 from sr_reports where id = p_report and owner_id = v_owner) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_text is null or char_length(v_text) not between 1 and 500 then
    raise exception 'REPLY_EMPTY' using errcode = 'P0001';
  end if;
  insert into sr_replies (owner_id, report_id, op_id, author_id, text, at)
  values (v_owner, p_report, p_op, v_user, v_text, now())
  returning * into y;
  return sr_reply_json(y) || jsonb_build_object('repeated', false);
end;
$$;

-- ── The office day board ────────────────────────────────────────────
-- Every still-open site with an assignment covering the day, plus every site
-- with a report that day (a closed one only through that report), as it stood on p_day. Order: late, not sent, sent, no work, not
-- expected; then by name. work and plan are the texts of the lines; problems
-- the tags; crew_count the people planned for tomorrow; timed_in_count the
-- distinct people who timed in at the site that day; last_report_day the
-- latest report (either kind) on or before p_day; needs_waiting the site's
-- needs nobody has taken. With p_full each site carries `report` as sr_report_get.
create or replace function sr_day_at(p_owner uuid, p_at timestamptz, p_day date, p_full boolean) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_sites jsonb; v_tiles jsonb;
begin
  with s as (
    select ss.project_system, ss.project_id from sr_supervisor_sites ss
     where ss.owner_id = p_owner and sr_manila_day(ss.assigned_at) <= p_day
       and (ss.removed_at is null or sr_manila_day(ss.removed_at) > p_day)
       and sr_site_name(p_owner, ss.project_system, ss.project_id) is not null   -- R12: a closed site owes nothing
    union
    select r.project_system, r.project_id from sr_reports r where r.owner_id = p_owner and r.report_day = p_day),
  d as (
    select s.project_system as sys, s.project_id as pid,
           sr_site_name(p_owner, s.project_system, s.project_id) as site_name,
           sr_assigned_on(p_owner, s.project_system, s.project_id, p_day) as sup,
           t.st, r.id as rid, r.kind as rkind, r.body as rbody
      from s
     cross join lateral (select sr_status(p_owner, s.project_system, s.project_id, p_day, p_at) as st) t
      left join sr_reports r on r.id = (t.st ->> 'report_id')::uuid)
  select coalesce(jsonb_agg(z.obj order by z.ord, z.nm, z.pid), '[]'::jsonb) into v_sites
    from (select d.pid,
                 coalesce(d.site_name, '(site removed)') as nm,
                 case d.st ->> 'status' when 'late' then 1 when 'not_sent' then 2 when 'sent' then 3
                                        when 'no_work' then 4 else 5 end as ord,
                 jsonb_build_object(
                   'system', d.sys, 'project_id', d.pid, 'name', coalesce(d.site_name, '(site removed)'),
                   'supervisor', case when d.sup is null then null
                                      else jsonb_build_object('id', d.sup, 'name', sr_person_name(d.sup)) end,
                   'status', d.st ->> 'status', 'report_id', d.st -> 'report_id', 'kind', d.st -> 'kind',
                   'sent_at', d.st -> 'sent_at', 'edited_at', d.st -> 'edited_at', 'sent_late', d.st -> 'sent_late',
                   'work', case when d.rkind = 'report'
                                then coalesce((select jsonb_agg(w -> 'text') from jsonb_array_elements(d.rbody -> 'work') w), '[]'::jsonb)
                                else '[]'::jsonb end,
                   'problems', case when d.rkind = 'report' then coalesce(d.rbody -> 'problems' -> 'tags', '[]'::jsonb) else '[]'::jsonb end,
                   'safety', case when d.rkind = 'report' then d.rbody -> 'safety' end,
                   'plan', case when d.rkind = 'report'
                                then coalesce((select jsonb_agg(w -> 'text') from jsonb_array_elements(d.rbody -> 'plan') w), '[]'::jsonb)
                                else '[]'::jsonb end,
                   'crew_count', case when d.rkind = 'report' then jsonb_array_length(coalesce(d.rbody -> 'crew', '[]'::jsonb)) else 0 end,
                   'no_work', case when d.rkind = 'no_work'
                                   then jsonb_build_object('reason', d.rbody ->> 'reason', 'note', d.rbody ->> 'note') end,
                   'timed_in_count', (select count(distinct a.worker_id) from attendance_records a
                                       where a.work_date = p_day and a.owner_id = p_owner and a.abandoned_at is null and a.worker_id is not null
                                         and ((d.sys = 'pc' and a.timein_project_system = 'pc' and a.timein_folder_id = d.pid)
                                           or (d.sys = 'pm' and a.timein_project_system = 'pm' and a.timein_pm_project_id = d.pid))),
                   'last_report_day', (select max(x.report_day) from sr_reports x
                                        where x.owner_id = p_owner and x.project_system = d.sys and x.project_id = d.pid and x.report_day <= p_day),
                   'needs_waiting', (select count(*) from sr_needs n
                                      where n.owner_id = p_owner and n.project_system = d.sys and n.project_id = d.pid
                                        and n.status = 'waiting'))
                 || case when p_full
                         then jsonb_build_object('report', (select sr_report_json(rr, p_at) from sr_reports rr where rr.id = d.rid))
                         else '{}'::jsonb end as obj
            from d) z;

  select jsonb_build_object(
           'sent', count(*) filter (where e ->> 'status' = 'sent'),
           'late_or_not_sent', count(*) filter (where e ->> 'status' in ('late', 'not_sent')),
           'no_work', count(*) filter (where e ->> 'status' = 'no_work'),
           'needs_waiting', (select count(*) from sr_needs n where n.owner_id = p_owner and n.status = 'waiting'),
           'sites_with_problems', count(*) filter (where e ->> 'status' = 'sent'
              and (exists (select 1 from jsonb_array_elements_text(e -> 'problems') t where t <> 'none')
                   or coalesce((e -> 'safety' ->> 'incident')::boolean, false))),
           'workers_tomorrow', coalesce(sum((e ->> 'crew_count')::int), 0))
    into v_tiles
    from jsonb_array_elements(v_sites) e;

  return jsonb_build_object('day', p_day, 'expected', sr_expected_dow(p_day), 'due_at', sr_due_at(p_owner, p_day),
                            'now', p_at, 'tiles', v_tiles, 'sites', v_sites);
end;
$$;

-- p_day null means today (Manila).
create or replace function sr_day(p_day date default null, p_full boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_owner uuid := sr_office();
begin
  return sr_day_at(v_owner, now(), coalesce(p_day, sr_manila_day(now())), coalesce(p_full, false));
end;
$$;

revoke all on function sr_site_label(uuid, text, uuid) from public, anon, authenticated;
revoke all on function sr_need_json(sr_needs, date) from public, anon, authenticated;
revoke all on function sr_reply_json(sr_replies) from public, anon, authenticated;
revoke all on function sr_report_json(sr_reports, timestamptz) from public, anon, authenticated;
revoke all on function sr_need_lock(uuid, uuid) from public, anon, authenticated;
revoke all on function sr_need_replay(uuid, uuid, uuid, text[], date) from public, anon, authenticated;
revoke all on function sr_need_finish(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function sr_day_at(uuid, timestamptz, date, boolean) from public, anon, authenticated;
revoke all on function sr_need_raise(uuid, text, uuid, text, text, date, text, text) from public, anon, authenticated;
revoke all on function sr_need_cancel(uuid, uuid) from public, anon, authenticated;
revoke all on function sr_need_take(uuid, uuid) from public, anon, authenticated;
revoke all on function sr_need_done(uuid, uuid, text) from public, anon, authenticated;
revoke all on function sr_need_cant(uuid, uuid, text) from public, anon, authenticated;
revoke all on function sr_needs_board() from public, anon, authenticated;
revoke all on function sr_reply(uuid, uuid, text) from public, anon, authenticated;
revoke all on function sr_day(date, boolean) from public, anon, authenticated;
grant execute on function sr_need_raise(uuid, text, uuid, text, text, date, text, text) to authenticated;
grant execute on function sr_need_cancel(uuid, uuid) to authenticated;
grant execute on function sr_need_take(uuid, uuid) to authenticated;
grant execute on function sr_need_done(uuid, uuid, text) to authenticated;
grant execute on function sr_need_cant(uuid, uuid, text) to authenticated;
grant execute on function sr_needs_board() to authenticated;
grant execute on function sr_reply(uuid, uuid, text) to authenticated;
grant execute on function sr_day(date, boolean) to authenticated;

-- ════════════════════════════════════════════════════════════════════
-- §4 Photos and push
-- ════════════════════════════════════════════════════════════════════

-- ── Photo files: siteReports/<company>/<pc|pm>/<site>/<uuid>.jpg ────
-- Write: an active supervisor assigned (now) to that running site of THEIR
-- company. Read: the company's office (not OJT), or the supervisor assigned
-- to that site now. The path's company and the assignment are both checked,
-- because a pm project with no owner is one id shared by every company.
create or replace function sr_file_ok(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid(); m text[]; v_owner uuid; v_proj uuid; v_sys text;
  v_role text; v_company uuid; v_mine boolean;
begin
  if v_uid is null or p_name is null then return false; end if;
  m := regexp_match(p_name, '^siteReports/([0-9a-f-]{36})/(pc|pm)/([0-9a-f-]{36})/[0-9a-f-]{36}\.jpg$');
  if m is null then return false; end if;
  begin
    v_owner := m[1]::uuid;
    v_proj := m[3]::uuid;
  exception when others then
    return false;
  end;
  v_sys := m[2];
  if not sr_photo_path_ok(v_owner, v_sys, v_proj, p_name) then return false; end if;

  select p.role, coalesce(p.owner_id, p.id) into v_role, v_company
    from profiles p
   where p.id = v_uid and coalesce(p.status, 'active') = 'active';
  if v_company is distinct from v_owner then return false; end if;

  v_mine := v_role = 'supervisor' and exists (
    select 1 from sr_supervisor_sites s
     where s.owner_id = v_owner and s.supervisor_id = v_uid
       and s.project_system = v_sys and s.project_id = v_proj and s.removed_at is null);

  if coalesce(p_write, false) then
    return v_mine and sr_site_name(v_owner, v_sys, v_proj) is not null;
  end if;
  return v_mine
      or (v_role in ('owner', 'staff') and coalesce(pr_is_office(), false) and not sr_is_ojt(v_uid));
end;
$$;

revoke all on function sr_file_ok(text, boolean) from public, anon, authenticated;
grant execute on function sr_file_ok(text, boolean) to authenticated;

-- 0110's rules, plus the siteReports folder (first branch) and the
-- supervisor: reads / signs the first-login employee agreement, uploads
-- nothing else.
create or replace function public.uploads_can_read(p_name text, p_owner_id text)
returns boolean language plpgsql stable set search_path = public as $$
declare
  v_uid    uuid := auth.uid();
  v_folder text := split_part(p_name, '/', 1);
  v_pid    uuid := dacs_try_uuid(split_part(p_name, '/', 2));
begin
  if v_uid is null then return false; end if;

  -- 0130: Site Daily Report photos — that company's office and the assigned supervisor.
  if v_folder = 'siteReports' then
    return sr_file_ok(p_name, false);
  end if;

  -- 0097: purchase receipts — buyers of THAT company only (not even the uploader once the switch is off).
  if v_folder = 'purchases' then
    return pur_buyer() and split_part(p_name, '/', 2) = data_owner_id()::text;
  end if;

  -- 0102: petty cash return photos — the main owner and the uploading buyer only.
  if v_folder = 'pettyCash' then
    return pur_petty_reader(p_name);
  end if;

  -- 0110: PM sharing personal-item receipts — owner-role accounts of THAT company only.
  if v_folder = 'pmSharing' then
    return pm_si_file_ok(p_name, false);
  end if;

  -- The uploader can always read back their own file.
  if p_owner_id is not null and p_owner_id = v_uid::text then return true; end if;

  -- Owner-only modules (quotations 0045, reimbursements 0041).
  if v_folder in ('quotations', 'reimbursementReceipts') then return is_owner(); end if;

  -- 0089: expense/payroll receipts — owner/staff of THAT company only.
  if v_folder in ('expenseReceipts', 'payrollReceipts') then
    return (is_owner() or is_staff()) and split_part(p_name, '/', 2) = data_owner_id()::text;
  end if;

  -- Owner and staff: everything else (staff encode receipts from here).
  if is_owner() or is_staff() then return true; end if;

  -- Construction client / partner: files filed under THEIR project. Same
  -- test as the weekly_bills _client_read / _partner_read policies.
  if v_folder in ('weeklyBillReceipts', 'procurementReceipts', 'accomplishmentReports', 'projectTerms') then
    return v_pid is not null
       and (cproj_client_can_read(v_pid) or cproj_partner_can_read(v_pid));
  end if;

  -- Employee agreement PDF: every non-owner admin role (staff, worker,
  -- teamLeader, 0130 supervisor) signs it at first login in admin.html (js/admin.js).
  if v_folder = 'employeeTermsGlobal' then return coalesce(is_worker(), false) or sr_is_supervisor(); end if;

  -- Agreement templates shown at the client/partner signing gates.
  -- coalesce: a profile with a NULL role must not be denied (NOT NULL = NULL).
  if v_folder = 'agreementDocs' then return not coalesce(is_worker(), false); end if;

  return false;
end $$;

create or replace function public.uploads_can_write(p_name text)
returns boolean language plpgsql stable set search_path = public as $$
declare
  v_uid    uuid := auth.uid();
  v_folder text := split_part(p_name, '/', 1);
  v_seg2   text := split_part(p_name, '/', 2);
begin
  if v_uid is null then return false; end if;

  -- 0130: Site Daily Report photos — the supervisor assigned to that site.
  if v_folder = 'siteReports' then
    return sr_file_ok(p_name, true);
  end if;

  -- 0097: purchase receipts — buyers of THAT company only.
  if v_folder = 'purchases' then
    return pur_buyer() and v_seg2 = data_owner_id()::text;
  end if;

  -- 0102: petty cash return photos — buyers of THAT company (read back through the ledger).
  if v_folder = 'pettyCash' then
    return pur_buyer() and v_seg2 = data_owner_id()::text;
  end if;

  -- 0110: PM sharing personal-item receipts — the main owner only.
  if v_folder = 'pmSharing' then
    return pm_si_file_ok(p_name, true);
  end if;

  if v_folder in ('quotations', 'reimbursementReceipts') then return is_owner(); end if;

  -- 0089: expense/payroll receipts — owner/staff of THAT company only.
  if v_folder in ('expenseReceipts', 'payrollReceipts') then
    return (is_owner() or is_staff()) and split_part(p_name, '/', 2) = data_owner_id()::text;
  end if;

  if is_owner() or is_staff() then return true; end if;
  -- Signatures. Clients/partners (js/client-management-app.js):
  --   signatures/<uid>_<ts>.png  and  signatures/proj_<project>_<uid>_<ts>.png
  -- Workers/team leaders/supervisors (employee agreement gate, js/admin.js):
  --   signatures/employee_<uid>_<ts>.png  only
  if v_folder = 'signatures' then
    if coalesce(is_worker(), false) or sr_is_supervisor() then
      return p_name ~ ('^signatures/employee_' || v_uid::text || '_[0-9]+\.png$');
    end if;
    return p_name ~ ('^signatures/(proj_[0-9a-f-]{36}_)?' || v_uid::text || '_[0-9]+\.png$');
  end if;
  --   signed-terms/<uid>/<ts>_<name>.pdf   (dacsSnapshotPdf, every signing gate)
  if v_folder = 'signed-terms'  then return v_seg2 = v_uid::text; end if;

  -- Workers and team leaders upload nothing else.
  if coalesce(is_worker(), false) then return false; end if;
  -- 0130: nor does a site supervisor (their photos went through the first branch).
  if sr_is_supervisor() then return false; end if;
  --   procurementReceipts/<project>/…  (client "bought by client" receipt; clients only,
  --   partners are read-only, same as the procurement_client_update table policy)
  if v_folder = 'procurementReceipts' then
    return dacs_try_uuid(v_seg2) is not null and cproj_client_can_read(dacs_try_uuid(v_seg2));
  end if;

  return false;
end $$;

revoke all on function public.uploads_can_read(text, text) from public;
revoke all on function public.uploads_can_write(text) from public;
revoke all on function public.uploads_can_read(text, text) from anon;
revoke all on function public.uploads_can_write(text) from anon;
grant execute on function public.uploads_can_read(text, text) to authenticated;
grant execute on function public.uploads_can_write(text) to authenticated;

-- 0110's overwrite policy; a site report photo is never overwritten (each upload is a new uuid).
drop policy if exists "uploads_admin_update" on storage.objects;
create policy "uploads_admin_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'uploads' and
         case when split_part(name, '/', 1) = 'purchases'
                then pur_buyer() and split_part(name, '/', 2) = data_owner_id()::text
              when split_part(name, '/', 1) = 'pettyCash' then false
              when split_part(name, '/', 1) = 'pmSharing' then false
              when split_part(name, '/', 1) = 'siteReports' then false
              when split_part(name, '/', 1) in ('quotations', 'reimbursementReceipts') then is_owner()
              when split_part(name, '/', 1) in ('expenseReceipts', 'payrollReceipts')
                then (is_owner() or is_staff()) and split_part(name, '/', 2) = data_owner_id()::text
              else (is_owner() or is_staff()) end)
  with check (bucket_id = 'uploads' and
         case when split_part(name, '/', 1) = 'purchases'
                then pur_buyer() and split_part(name, '/', 2) = data_owner_id()::text
              when split_part(name, '/', 1) = 'pettyCash' then false
              when split_part(name, '/', 1) = 'pmSharing' then false
              when split_part(name, '/', 1) = 'siteReports' then false
              when split_part(name, '/', 1) in ('quotations', 'reimbursementReceipts') then is_owner()
              when split_part(name, '/', 1) in ('expenseReceipts', 'payrollReceipts')
                then (is_owner() or is_staff()) and split_part(name, '/', 2) = data_owner_id()::text
              else (is_owner() or is_staff()) end);

-- ── Push subscriptions (table: §1) ──────────────────────────────────

-- Save this browser's subscription. 'reminder' is for an active supervisor,
-- 'summary' for an active owner-role account (the main owner or a sub-owner).
create or replace function sr_push_save(p_endpoint text, p_p256dh text, p_auth text, p_kind text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_owner uuid;
begin
  if p_kind is null or p_kind not in ('reminder', 'summary') then perform sr_bad('kind'); end if;
  if p_kind = 'reminder' then
    v_owner := sr_supervisor_owner();
  else
    select coalesce(p.owner_id, p.id) into v_owner
      from profiles p
     where p.id = v_uid and p.role = 'owner' and coalesce(p.status, 'active') = 'active';
    if v_uid is null or v_owner is null then
      raise exception 'OWNER_ONLY' using errcode = 'P0001';
    end if;
  end if;
  if nullif(btrim(p_endpoint), '') is null then perform sr_bad('endpoint'); end if;
  if nullif(btrim(p_p256dh), '') is null then perform sr_bad('p256dh'); end if;
  if nullif(btrim(p_auth), '') is null then perform sr_bad('auth'); end if;
  insert into sr_push_subscriptions (owner_id, user_id, kind, endpoint, p256dh, auth)
  values (v_owner, v_uid, p_kind, p_endpoint, p_p256dh, p_auth)
  on conflict (user_id, kind, endpoint)
  do update set owner_id = excluded.owner_id, p256dh = excluded.p256dh, auth = excluded.auth;
  return jsonb_build_object('ok', true, 'kind', p_kind);
end;
$$;

create or replace function sr_push_remove(p_endpoint text, p_kind text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_n int;
begin
  if auth.uid() is null or p_kind is null or p_kind not in ('reminder', 'summary') then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  delete from sr_push_subscriptions s
   where s.user_id = auth.uid() and s.kind = p_kind and s.endpoint = p_endpoint;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'removed', v_n > 0);
end;
$$;

create or replace function sr_push_has(p_endpoint text, p_kind text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from sr_push_subscriptions s
                  where s.user_id = auth.uid() and s.kind = p_kind and s.endpoint = p_endpoint)
$$;

-- What the Worker should send at p_at (service role only). Nothing on a
-- Sunday. Each company's rows come from the same day board the office reads
-- (sr_day_at), so a closed site never triggers a reminder.
--   reminder: a supervisor with a site not sent / late today.
--   summary:  owner-role accounts of a company with at least one expected site.
create or replace function sr_push_targets(p_kind text, p_at timestamptz default now())
returns table (sub_id uuid, endpoint text, p256dh text, auth text, payload jsonb)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_day date := sr_manila_day(p_at); v_owner uuid; v_board jsonb;
  v_total int; v_sent int; v_nowork int; v_active int; v_needs int; v_parts text[]; v_body text;
begin
  if p_kind is null or p_kind not in ('reminder', 'summary') or not sr_expected_dow(v_day) then
    return;
  end if;
  for v_owner in
    select distinct coalesce(p.owner_id, p.id) as company
      from sr_push_subscriptions s
      join profiles p on p.id = s.user_id
     where s.kind = p_kind and coalesce(p.status, 'active') = 'active'
       and p.role = case p_kind when 'reminder' then 'supervisor' else 'owner' end
     order by 1
  loop
    v_board := sr_day_at(v_owner, p_at, v_day, false);
    if p_kind = 'reminder' then
      return query
        select s.id, s.endpoint, s.p256dh, s.auth,
               jsonb_build_object(
                 'title', 'Today''s report',
                 'body', 'Not sent yet: ' || m.names || '. Due '
                         || to_char(sr_due_time(v_owner), 'FMHH12:MI AM') || '.',
                 'url', '/admin.html', 'tag', 'sr-reminder')
          from sr_push_subscriptions s
          join profiles p on p.id = s.user_id and p.role = 'supervisor'
           and coalesce(p.status, 'active') = 'active' and coalesce(p.owner_id, p.id) = v_owner
         cross join lateral (
           select string_agg(e ->> 'name', ', ' order by e ->> 'name', e ->> 'project_id') as names
             from jsonb_array_elements(v_board -> 'sites') e
            where e ->> 'status' in ('not_sent', 'late')
              and e -> 'supervisor' ->> 'id' = s.user_id::text) m
         where s.kind = 'reminder' and m.names is not null
         order by s.id;
    else
      select count(*) filter (where e ->> 'status' in ('sent', 'late', 'not_sent')),
             count(*) filter (where e ->> 'status' = 'sent'),
             count(*) filter (where e ->> 'status' = 'no_work'),
             count(*) filter (where e ->> 'status' <> 'not_expected')
        into v_total, v_sent, v_nowork, v_active
        from jsonb_array_elements(v_board -> 'sites') e;
      continue when v_active = 0;
      v_needs := coalesce((v_board -> 'tiles' ->> 'needs_waiting')::int, 0);
      v_parts := '{}';
      if v_total > 0 then v_parts := v_parts || (v_sent || ' of ' || v_total || ' sites sent'); end if;
      if v_nowork > 0 then v_parts := v_parts || (v_nowork || ' no work'); end if;
      v_parts := v_parts || (v_needs || case when v_needs = 1 then ' need waiting' else ' needs waiting' end);
      v_body := array_to_string(v_parts, ', ');
      return query
        select s.id, s.endpoint, s.p256dh, s.auth,
               jsonb_build_object(
                 'title', 'Daily reports · ' || to_char(v_day, 'Dy FMDD Mon'),
                 'body', v_body, 'url', '/admin.html', 'tag', 'sr-summary')
          from sr_push_subscriptions s
          join profiles p on p.id = s.user_id and p.role = 'owner'
           and coalesce(p.status, 'active') = 'active' and coalesce(p.owner_id, p.id) = v_owner
         where s.kind = 'summary'
         order by s.id;
    end if;
  end loop;
end;
$$;

revoke all on function sr_push_save(text, text, text, text) from public, anon, authenticated;
revoke all on function sr_push_remove(text, text) from public, anon, authenticated;
revoke all on function sr_push_has(text, text) from public, anon, authenticated;
revoke all on function sr_push_targets(text, timestamptz) from public, anon, authenticated;
grant execute on function sr_push_save(text, text, text, text) to authenticated;
grant execute on function sr_push_remove(text, text) to authenticated;
grant execute on function sr_push_has(text, text) to authenticated;
grant execute on function sr_push_targets(text, timestamptz) to service_role;

-- A supervisor signs the owner's Employment Terms at first login, so they may read
-- that ONE settings row (settings_admin covers only owner / staff). No other key.
drop policy if exists settings_employee_terms_sr_read on settings;
create policy settings_employee_terms_sr_read on settings for select
  using (key = 'employeeTerms' and sr_is_supervisor());

notify pgrst, 'reload schema';
