-- ════════════════════════════════════════════════════════════════════
-- 0149 · MORNING PROGRESS REPORT, AND THE TYPE OF WORK ON A TIME OUT
--
-- Design: docs/superpowers/specs/2026-12-24-morning-progress-report-design.md
-- Builds on 0113, 0120, 0129, 0130 and 0132 (apply them first). Idempotent: safe to re-run.
--
-- At 7:00 AM Manila, Monday to Saturday, the owner gets one Gmail with each
-- site's work, taken from the workers' Time Outs and grouped by trade, with
-- one photo PDF per site.
--   · Part 1: a helper's Time Out says which type of work it was
--     (timeout_work_type). It is never required here: a missing or unknown
--     type is saved as nothing and never refuses a Time Out.
--   · Part 2: one run per company per sending day (mp_runs), with the site
--     data saved when the run opens, and one row per site's PDF
--     (mp_run_sites). The Edge Function progress-report-email takes one step
--     per call through mp_claim.
--
-- OUTSIDE THE MONEY MODEL: names, notes, photos and times only. The mp_
-- tables are closed (RLS on, no policy, no grant). The Gmail app password is
-- never stored here.
-- ════════════════════════════════════════════════════════════════════

-- ── Part 1. Type of work on a Time Out ──────────────────────────────

alter table attendance_records add column if not exists timeout_work_type text;
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'attendance_timeout_work_type_ck' and conrelid = 'attendance_records'::regclass) then
    alter table attendance_records add constraint attendance_timeout_work_type_ck
      check (timeout_work_type is null or timeout_work_type in
             ('carpentry', 'electrical', 'ceiling', 'painting', 'tiling', 'masonry', 'plumbing', 'other'));
  end if;
end $$;

-- The code of a type of work, or null when it is not one we know.
create or replace function att_work_type(p text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select x.t from (select lower(btrim(p, E' \t\r\n')) as t) x
   where x.t in ('carpentry', 'electrical', 'ceiling', 'painting', 'tiling', 'masonry', 'plumbing', 'other')
$$;

-- A position that is not a trade: the app asks these people what work it was.
-- The same list is in WorkMate (lib/attendance/domain/work_type.dart); both are
-- tested against tests/fixtures/work-type-positions.json.
create or replace function att_position_is_general(p text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select lower(att_position_trade(p)) in ('', 'helper', 'laborer', 'worker', 'team leader')
$$;

-- The report heading: the chosen type first, else the trade in the position.
create or replace function att_work_heading(p_position text, p_work_type text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case att_work_type(p_work_type)
           when 'carpentry' then 'Carpentry' when 'electrical' then 'Electrical' when 'ceiling' then 'Ceiling'
           when 'painting' then 'Painting' when 'tiling' then 'Tiling' when 'masonry' then 'Masonry'
           when 'plumbing' then 'Plumbing' when 'other' then 'Other'
           else case
             when x.t = '' then 'Other'
             when x.t ~ 'carpent' then 'Carpentry'
             when x.t ~ 'electric' then 'Electrical'
             when x.t ~ 'ceiling' then 'Ceiling'
             when x.t ~ 'paint' then 'Painting'
             when x.t ~ '\mtil(e|ing)' then 'Tiling'
             when x.t ~ 'mason' then 'Masonry'
             when x.t ~ 'plumb' then 'Plumbing'
             when x.t in ('helper', 'laborer', 'worker', 'team leader') then initcap(x.t)
             else att_position_trade(p_position) end
         end
    from (select lower(att_position_trade(p_position)) as t) x
$$;

-- The live Time Out (0129's body) with one new argument, last, and one new
-- line in the update (-- 0149). A new argument is a new function to Postgres,
-- so the 14-argument one is dropped in the same transaction: calls that do not
-- send the type (every app before 0.25.0) find this one.
drop function if exists attendance_time_out(text, uuid, timestamptz, text, uuid, text,
  double precision, double precision, double precision, boolean, boolean, boolean, timestamptz, text[]);
CREATE OR REPLACE FUNCTION public.attendance_time_out(p_project_system text, p_project_id uuid, p_captured_at timestamp with time zone, p_photo_path text, p_event_id uuid, p_description text DEFAULT NULL::text, p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision, p_accuracy_m double precision DEFAULT NULL::double precision, p_was_offline boolean DEFAULT false, p_is_mock boolean DEFAULT false, p_permission_denied boolean DEFAULT false, p_trusted_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_extra_photo_paths text[] DEFAULT NULL::text[], p_work_type text DEFAULT NULL::text)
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
         timeout_work_type     = case when p_project_system <> 'office' then att_work_type(p_work_type) end,   -- 0149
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

revoke all on function attendance_time_out(text, uuid, timestamptz, text, uuid, text,
  double precision, double precision, double precision, boolean, boolean, boolean, timestamptz, text[], text) from public, anon;
grant execute on function attendance_time_out(text, uuid, timestamptz, text, uuid, text,
  double precision, double precision, double precision, boolean, boolean, boolean, timestamptz, text[], text) to authenticated;
revoke all on function att_work_type(text) from public, anon, authenticated;
revoke all on function att_position_is_general(text) from public, anon, authenticated;
revoke all on function att_work_heading(text, text) from public, anon, authenticated;

-- The live week report (0129's body) with one new key per record (-- 0149).
-- Same signature and return type, so its live grants stay.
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
           'timeout_work_type', r.timeout_work_type,   -- 0149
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

-- ── Part 2. The report run ──────────────────────────────────────────

-- One row per company: the switch, the list, and when it was last turned on and off.
create table if not exists mp_settings (
  owner_id     uuid primary key,
  is_on        boolean not null default false,
  email_to     text[]  not null default '{}',
  turned_on_at timestamptz,
  turned_off_at timestamptz,
  updated_by   uuid,
  updated_at   timestamptz not null default now()
);

-- One row per company per sending day. The window is
-- from_at < timeout_received_at <= to_at, and the site data is saved when the
-- run opens, so every PDF and the email agree. attempts / last_try_at belong
-- to the email part that is going out now.
create table if not exists mp_runs (
  id               bigint generated always as identity primary key,
  owner_id         uuid not null,
  report_day       date not null,
  from_at          timestamptz not null,
  to_at            timestamptz not null,
  status           text not null default 'building' check (status in ('building', 'sent', 'failed')),
  snapshot         jsonb not null,
  parts_sent       int not null default 0,
  attempts         int not null default 0,
  last_try_at      timestamptz,
  last_error       text,
  created_at       timestamptz not null default now(),
  sent_at          timestamptz,
  files_removed_at timestamptz,
  constraint mp_runs_day_uniq unique (owner_id, report_day)
);

-- One row per site in a run. needs_pdf is false when nobody timed out there.
create table if not exists mp_run_sites (
  run_id      bigint not null references mp_runs(id) on delete cascade,
  seq         int not null,
  needs_pdf   boolean not null,
  pdf_path    text,
  pdf_name    text,
  pdf_bytes   bigint,
  built_at    timestamptz,
  attempts    int not null default 0,
  last_try_at timestamptz,
  last_error  text,
  primary key (run_id, seq)
);

alter table mp_settings  enable row level security;
alter table mp_runs      enable row level security;
alter table mp_run_sites enable row level security;
revoke all on table mp_settings, mp_runs, mp_run_sites from public, anon, authenticated;

-- The PDFs wait here between being made and being sent. Private, PDF only,
-- no policy: only the server reads or writes it.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mp-reports', 'mp-reports', false, 26214400, array['application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- ── Sending days: Monday to Saturday, 7:00 AM Manila ────────────────

create or replace function mp_send_at(p_day date) returns timestamptz
language sql immutable set search_path = public, pg_temp as $$
  select (p_day + time '07:00') at time zone 'Asia/Manila'
$$;
create or replace function mp_next_day(p_day date) returns date
language sql immutable set search_path = public, pg_temp as $$
  select p_day + case when extract(isodow from p_day) = 6 then 2 else 1 end
$$;
create or replace function mp_prev_day(p_day date) returns date
language sql immutable set search_path = public, pg_temp as $$
  select p_day - case when extract(isodow from p_day) = 1 then 2 else 1 end
$$;

-- Where the first report after turning it on starts: 7:00 AM on the sending
-- day before the first sending time at or after p_on.
create or replace function mp_first_from(p_on timestamptz) returns timestamptz
language plpgsql immutable set search_path = public, pg_temp as $$
declare v_day date := (p_on at time zone 'Asia/Manila')::date;
begin
  while extract(isodow from v_day) = 7 or mp_send_at(v_day) < p_on loop
    v_day := v_day + 1;
  end loop;
  return mp_send_at(mp_prev_day(v_day));
end;
$$;

-- How long to wait before trying again: 4 minutes, doubled each time, at most 2 hours (0132's timing).
create or replace function mp_wait(p_attempts int) returns interval
language sql immutable set search_path = public, pg_temp as $$
  select least(interval '4 minutes' * power(2, least(greatest(p_attempts - 1, 0), 5)), interval '2 hours')
$$;

-- ── What one report says ────────────────────────────────────────────
-- Names, trades, notes, photo paths and days. No money and no location.
create or replace function mp_snapshot(p_owner uuid, p_run bigint, p_day date, p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_d1 date := (p_from at time zone 'Asia/Manila')::date;
  v_d2 date := p_day - 1;
  v_co jsonb; v_sites jsonb; v_no_work jsonb; v_workers int;
begin
  select s.value into v_co from settings s where s.key = 'invoiceDefaults';

  with recs as (
    -- Time Outs that reached the office in the window
    select r.id, r.worker_id, true as is_work, r.work_date, coalesce(nullif(btrim(r.worker_name), ''), 'No name') as worker,
           r.worker_position as pos, r.timeout_work_type as wtype, coalesce(btrim(r.timeout_description), '') as note,
           -- An old one-photo Time Out may show a face: its photo is left out.
           case when cardinality(r.timeout_extra_photo_paths) > 0
                then to_jsonb(array_remove(array_prepend(r.timeout_photo_path, r.timeout_extra_photo_paths), null))
                else '[]'::jsonb end as photos,
           r.timeout_project_system as psys, coalesce(r.timeout_folder_id, r.timeout_pm_project_id) as pid,
           r.timeout_project_name as pname
      from attendance_records r
     where r.owner_id = p_owner and r.status = 'complete'
       and r.timeout_received_at > p_from and r.timeout_received_at <= p_to
       and r.timeout_project_system is distinct from 'office'
    union all
    -- timed in on a day covered, and no Time Out had reached the office by 7:00 AM
    select r.id, r.worker_id, false, r.work_date, coalesce(nullif(btrim(r.worker_name), ''), 'No name'),
           null, null, null, null,
           r.timein_project_system, coalesce(r.timein_folder_id, r.timein_pm_project_id), r.timein_project_name
      from attendance_records r
     where r.owner_id = p_owner and r.work_date between v_d1 and v_d2
       and (r.status in ('working', 'abandoned') or (r.status = 'complete' and r.timeout_received_at > p_to))
       and r.timein_project_system is distinct from 'office'
  ),
  named as (
    -- the project's name now, else the name saved with the record (a deleted project)
    select r.*, coalesce(nullif(btrim(f.name), ''), nullif(btrim(c.project_name), ''), nullif(btrim(c.client_name), ''),
                         nullif(btrim(r.pname), ''), 'No project name') as site
      from recs r
      left join folders f on r.psys = 'pc' and f.id = r.pid
      left join construction_projects c on r.psys = 'pm' and c.id = r.pid
  ),
  keyed as (
    select n.*, coalesce(n.psys, '') || ':' || coalesce(n.pid::text, lower(n.site)) as k from named n
  ),
  sites as (
    select k, min(psys) as psys, (min(pid::text))::uuid as pid, min(site) as site,
           count(distinct worker_id) filter (where is_work) as workers,
           coalesce(sum(jsonb_array_length(photos)) filter (where is_work), 0) as photos
      from keyed group by k
  ),
  numbered as (
    select s.*, row_number() over (order by lower(site), psys nulls last, k) as seq,
           row_number() over (partition by lower(site) order by psys nulls last, k) as same_no
      from sites s
  ),
  people as (
    select k.k, h.heading, lower(h.heading) as hkey,
           jsonb_build_object(
             'name', k.worker,
             'position', case when att_work_type(k.wtype) is not null and att_position_is_general(k.pos)
                               and att_position_trade(k.pos) <> '' then att_work_heading(k.pos, null) end,
             'note', k.note, 'photos', k.photos, 'late', k.work_date < v_d1, 'work_date', k.work_date) as person,
           lower(k.worker) as nkey, k.work_date, k.id
      from keyed k cross join lateral (select att_work_heading(k.pos, k.wtype) as heading) h
     where k.is_work
  ),
  trades as (
    select p.k, p.hkey, min(p.heading) as heading,
           jsonb_agg(p.person order by p.nkey, p.work_date, p.id) as people,
           case when p.hkey = 'other' then 9
                when att_position_is_general(p.hkey) then 10
                else coalesce(array_position(array['carpentry', 'electrical', 'ceiling', 'painting', 'tiling', 'masonry', 'plumbing'], p.hkey), 8)
           end as rank
      from people p group by p.k, p.hkey
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'seq', n.seq, 'system', n.psys, 'project_id', n.pid, 'name', n.site, 'same_name_no', n.same_no,
           'finished', case when n.psys = 'pc' and n.pid is not null then mp_finished(n.pid) end,
           'workers', n.workers, 'photos', n.photos,
           'trades', coalesce((select jsonb_agg(jsonb_build_object('heading', t.heading, 'people', t.people) order by t.rank, t.hkey)
                                 from trades t where t.k = n.k), '[]'::jsonb),
           'no_time_out', coalesce((select jsonb_agg(jsonb_build_object('name', o.worker, 'work_date', o.work_date)
                                                     order by lower(o.worker), o.work_date, o.id)
                                      from keyed o where o.k = n.k and not o.is_work), '[]'::jsonb))
         order by n.seq), '[]'::jsonb),
         (select count(distinct worker_id) from recs where is_work)
    into v_sites, v_workers
    from numbered n;

  -- The sites the Time In list offers (attendance_projects_for_worker) that are not in the report, without completed ones.
  with offered as (
    select 'pc'::text as psys, f.id as pid, btrim(f.name) as name
      from folders f
     where f.owner_id = p_owner and f.parent_folder_id is null and f.completed_at is null
       and coalesce(btrim(f.name), '') <> ''
    union all
    select 'pm', c.id, coalesce(nullif(btrim(c.project_name), ''), btrim(c.client_name))
      from construction_projects c
     where (c.owner_id is null or c.owner_id = p_owner)
       and coalesce(c.status, 'active') = 'active'
       and coalesce(nullif(btrim(c.project_name), ''), nullif(btrim(c.client_name), '')) is not null
  )
  select coalesce(jsonb_agg(o.name order by lower(o.name), o.psys, o.pid), '[]'::jsonb) into v_no_work
    from offered o
   where not exists (select 1 from jsonb_array_elements(v_sites) s
                      where s ->> 'system' = o.psys and s ->> 'project_id' = o.pid::text)
     and not exists (select 1 from attendance_project_config h
                      where h.owner_id = p_owner and h.project_system = o.psys and not h.attendance_enabled
                        and coalesce(h.folder_id, h.pm_project_id) = o.pid)
     and (not coalesce((select a.require_geofence from attendance_config a where a.owner_id = p_owner), false)
          or exists (select 1 from attendance_project_geofence g
                      where g.owner_id = p_owner and g.project_system = o.psys and g.enabled
                        and coalesce(g.folder_id, g.pm_project_id) = o.pid));

  return jsonb_build_object(
    'run_id', p_run, 'day', p_day, 'from_day', v_d1, 'to_day', v_d2, 'workers', v_workers,
    'company', jsonb_build_object(
      'name', coalesce(nullif(btrim(v_co ->> 'businessName'), ''), 'DAC''S BUILDING DESIGN SERVICES'),
      'address', coalesce(btrim(v_co ->> 'businessAddress'), ''),
      'phone', coalesce(btrim(v_co ->> 'businessPhone'), ''),
      'email', coalesce(btrim(v_co ->> 'businessEmail'), '')),
    'sites', v_sites, 'no_work', v_no_work);
end;
$$;

-- How much of the BOQ is finished, and the Manila day that BOQ was last saved. Null when
-- ll_folder_progress (0113) has no answer. The BOQ is picked exactly as there.
create or replace function mp_finished(p_folder uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('pct', trunc((x.p * 100)::numeric, 1), 'saved', (x.saved at time zone 'Asia/Manila')::date)
    from (select ll_folder_progress(p_folder) as p,
                 (select b.updated_at from boq_documents b
                   where b.folder_id = p_folder
                   order by case when jsonb_typeof(b.cost_items) = 'array' then jsonb_array_length(b.cost_items) else 0 end desc,
                            b.created_at, b.id
                   limit 1) as saved) x
   where x.p is not null
$$;

-- The sending day whose report should have gone out by now and did not, else
-- null. Late is half an hour after 7:00 AM. A step that is stopped halfway (or a
-- timer that no longer runs) writes no reason down, so the card asks this too.
create or replace function mp_late_day(p_owner uuid, p_at timestamptz) returns date
language sql stable set search_path = public, pg_temp as $$
  select d.due
    from (select case when extract(isodow from t.day) = 7 or p_at < mp_send_at(t.day) + interval '30 minutes'
                      then mp_prev_day(t.day) else t.day end as due
            from (select (p_at at time zone 'Asia/Manila')::date as day) t) d
    join mp_settings s on s.owner_id = p_owner and s.is_on and s.turned_on_at <= mp_send_at(d.due)
   where not exists (select 1 from mp_runs r where r.owner_id = p_owner and r.report_day = d.due and r.status = 'sent')
$$;

-- ── The office card (main owner only) ───────────────────────────────

create or replace function mp_setup() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_owner uuid := sr_main_owner_company(); v_s mp_settings%rowtype; v_saved boolean; v_run mp_runs%rowtype;
begin
  select * into v_s from mp_settings where owner_id = v_owner;
  v_saved := found;
  select * into v_run from mp_runs where owner_id = v_owner order by report_day desc limit 1;
  return jsonb_build_object(
    'on', coalesce(v_s.is_on, false),
    'to', to_jsonb(case when v_saved then v_s.email_to else array['dacsapplication@gmail.com'] end),
    'saved', v_saved,
    'last_sent_at', (select max(r.sent_at) from mp_runs r where r.owner_id = v_owner),
    -- the newest report's own problem, while it is not sent
    'problem', case when v_run.status <> 'sent' then
                 coalesce(v_run.last_error, (select x.last_error from mp_run_sites x
                                              where x.run_id = v_run.id and x.built_at is null and x.last_error is not null
                                              order by x.last_try_at desc nulls last, x.seq limit 1)) end,
    'late_day', mp_late_day(v_owner, now()),
    'gmail_ready', (select e.ready from sr_email_runs e where e.id = 1));
end;
$$;

-- Addresses are checked exactly as sr_set_email_to (0132) does. turned_on_at
-- changes only when the switch goes from off to on after a pause of a day or
-- more. A quick off and on is not a pause: the days that were not sent yet
-- (Gmail refused, for example) must still come in the next report.
create or replace function mp_save(p_on boolean, p_emails text[]) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_owner uuid := sr_main_owner_company(); v_on boolean := coalesce(p_on, false); v_out text[] := '{}'; v_e text; v_c text;
begin
  if p_emails is null then raise exception 'BAD_EMAIL' using errcode = 'P0001'; end if;
  foreach v_e in array p_emails loop
    v_c := lower(regexp_replace(coalesce(v_e, ''), '^\s+|\s+$', '', 'g'));
    if v_c = '' or length(v_c) > 254 or v_c !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' then
      raise exception 'BAD_EMAIL' using errcode = 'P0001';
    end if;
    if not (v_c = any(v_out)) then v_out := v_out || v_c; end if;
  end loop;
  if cardinality(v_out) > 5 then raise exception 'TOO_MANY_EMAILS' using errcode = 'P0001'; end if;
  if v_on and cardinality(v_out) = 0 then raise exception 'EMAIL_NEEDED' using errcode = 'P0001'; end if;
  insert into mp_settings as s (owner_id, is_on, email_to, turned_on_at, updated_by, updated_at)
  values (v_owner, v_on, v_out, case when v_on then clock_timestamp() end, auth.uid(), now())
  on conflict (owner_id) do update set is_on = excluded.is_on, email_to = excluded.email_to,
    turned_on_at = case when excluded.is_on and not s.is_on
                             and (s.turned_on_at is null or s.turned_off_at is null or s.turned_off_at <= clock_timestamp() - interval '1 day')
                        then excluded.turned_on_at else s.turned_on_at end,
    turned_off_at = case when s.is_on and not excluded.is_on then clock_timestamp() else s.turned_off_at end,
    updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  return jsonb_build_object('ok', true, 'on', v_on, 'to', to_jsonb(v_out));
end;
$$;

-- ── The server's steps (the Edge Function progress-report-email) ─────

-- Give up on old runs, then open today's. Returns how many were opened.
create or replace function mp_open(p_at timestamptz default now()) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_day date := (p_at at time zone 'Asia/Manila')::date;
  v_to timestamptz := mp_send_at(v_day);
  v_from timestamptz; v_s record; v_id bigint; v_n int := 0;
begin
  -- 6:45 AM on the next sending day: too late to send. Its Time Outs go in the next report,
  -- because the next window starts at the last run that was SENT.
  update mp_runs r set status = 'failed'
   where r.status = 'building' and p_at >= mp_send_at(mp_next_day(r.report_day)) - interval '15 minutes';

  if extract(isodow from v_day) = 7 or p_at < v_to then return 0; end if;

  for v_s in select s.owner_id, s.turned_on_at from mp_settings s
              where s.is_on and cardinality(s.email_to) > 0 and s.turned_on_at <= v_to loop
    select greatest(mp_first_from(v_s.turned_on_at), max(r.to_at) filter (where r.status = 'sent')) into v_from
      from mp_runs r where r.owner_id = v_s.owner_id;
    v_id := null;
    insert into mp_runs (owner_id, report_day, from_at, to_at, snapshot)
    values (v_s.owner_id, v_day, v_from, v_to, '{}'::jsonb)
    on conflict on constraint mp_runs_day_uniq do nothing
    returning id into v_id;
    continue when v_id is null;   -- today's is already there
    update mp_runs r set snapshot = mp_snapshot(v_s.owner_id, v_id, v_day, v_from, v_to) where r.id = v_id;
    insert into mp_run_sites (run_id, seq, needs_pdf)
    select v_id, (x ->> 'seq')::int, (x ->> 'workers')::int > 0
      from mp_runs r cross join lateral jsonb_array_elements(r.snapshot -> 'sites') x where r.id = v_id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- The next step to take, or null: a site's PDF first; the email when every
-- site is made, or has failed 4 times and its last try is over 10 minutes old.
create or replace function mp_claim(p_at timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_r record; v_seq int; v_try int; v_files jsonb; v_failed jsonb; v_parts int;
begin
  for v_r in select r.id, r.snapshot, r.parts_sent, r.attempts, r.last_try_at, s.email_to
               from mp_runs r join mp_settings s on s.owner_id = r.owner_id
              where r.status = 'building' and s.is_on and cardinality(s.email_to) > 0
              order by r.report_day, r.id
                for update of r skip locked loop

    select x.seq into v_seq from mp_run_sites x
     where x.run_id = v_r.id and x.needs_pdf and x.built_at is null and x.attempts < 4
       and (x.last_try_at is null or x.last_try_at <= p_at - mp_wait(x.attempts))
     order by x.last_try_at nulls first, x.seq limit 1;
    if v_seq is not null then
      update mp_run_sites x set attempts = x.attempts + 1, last_try_at = p_at where x.run_id = v_r.id and x.seq = v_seq
        returning x.attempts into v_try;
      return jsonb_build_object('kind', 'site', 'attempt', v_try, 'run', v_r.snapshot - 'sites' - 'no_work',
        'site', (select e from jsonb_array_elements(v_r.snapshot -> 'sites') e where (e ->> 'seq')::int = v_seq));
    end if;

    continue when exists (select 1 from mp_run_sites x
                           where x.run_id = v_r.id and x.needs_pdf and x.built_at is null
                             and (x.attempts < 4 or x.last_try_at > p_at - interval '10 minutes'));
    continue when v_r.last_try_at > p_at - mp_wait(v_r.attempts);

    -- Files in site order; a new email when the total would pass 18 MB.
    with recursive f as (
      select row_number() over (order by x.seq) as n, x.seq, x.pdf_name, x.pdf_path, x.pdf_bytes
        from mp_run_sites x where x.run_id = v_r.id and x.built_at is not null),
    p as (
      select f.*, 1 as part, f.pdf_bytes as total from f where f.n = 1
      union all
      select f.*, case when p.total + f.pdf_bytes > 18000000 then p.part + 1 else p.part end,
             case when p.total + f.pdf_bytes > 18000000 then f.pdf_bytes else p.total + f.pdf_bytes end
        from p join f on f.n = p.n + 1)
    select coalesce(jsonb_agg(jsonb_build_object('seq', p.seq, 'name', p.pdf_name, 'path', p.pdf_path, 'bytes', p.pdf_bytes)
                              order by p.seq) filter (where p.part = v_r.parts_sent + 1), '[]'::jsonb),
           coalesce(max(p.part), 1)
      into v_files, v_parts from p;
    select coalesce(jsonb_agg(x.seq order by x.seq), '[]'::jsonb) into v_failed
      from mp_run_sites x where x.run_id = v_r.id and x.needs_pdf and x.built_at is null;
    update mp_runs r set attempts = r.attempts + 1, last_try_at = p_at where r.id = v_r.id;
    return jsonb_build_object('kind', 'email', 'run', v_r.snapshot, 'to', to_jsonb(v_r.email_to),
      'part', v_r.parts_sent + 1, 'parts', v_parts, 'files', v_files, 'failed', v_failed);
  end loop;
  return null;
end;
$$;

create or replace function mp_site_done(p_run bigint, p_seq int, p_path text, p_name text, p_bytes bigint) returns void
language sql security definer set search_path = public, pg_temp as $$
  update mp_run_sites set pdf_path = p_path, pdf_name = p_name, pdf_bytes = p_bytes, built_at = now(), last_error = null
   where run_id = p_run and seq = p_seq
$$;

create or replace function mp_site_failed(p_run bigint, p_seq int, p_error text) returns void
language sql security definer set search_path = public, pg_temp as $$
  update mp_run_sites set last_error = left(coalesce(p_error, 'unknown'), 300)
   where run_id = p_run and seq = p_seq and built_at is null
$$;

-- One email went out. The next part, if there is one, does not wait.
-- A run given up while its last email was on its way still counts as sent.
create or replace function mp_sent(p_run bigint, p_part int, p_parts int) returns void
language sql security definer set search_path = public, pg_temp as $$
  update mp_runs set parts_sent = greatest(parts_sent, p_part), attempts = 0, last_try_at = null, last_error = null,
         status = case when p_part >= p_parts then 'sent' else status end,
         sent_at = case when p_part >= p_parts then coalesce(sent_at, now()) else sent_at end
   where id = p_run
$$;

create or replace function mp_failed(p_run bigint, p_error text) returns void
language sql security definer set search_path = public, pg_temp as $$
  update mp_runs set last_error = left(coalesce(p_error, 'unknown'), 300) where id = p_run and status <> 'sent'
$$;

-- Runs over 14 days old whose PDFs are still kept. Paths are listed for every
-- site that needed one, also when saving "done" failed after the upload.
create or replace function mp_old_files(p_at timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('run_id', o.id, 'paths', o.paths) order by o.id), '[]'::jsonb)
    from (select r.id, (select jsonb_agg(coalesce(x.pdf_path, r.id || '/' || x.seq || '.pdf') order by x.seq)
                          from mp_run_sites x where x.run_id = r.id and x.needs_pdf) as paths
            from mp_runs r
           where r.status <> 'building' and r.files_removed_at is null and r.to_at < p_at - interval '14 days'
             and exists (select 1 from mp_run_sites x where x.run_id = r.id and x.needs_pdf)
           order by r.id limit 5) o
$$;

create or replace function mp_files_removed(p_run bigint) returns void
language sql security definer set search_path = public, pg_temp as $$
  update mp_runs set files_removed_at = now() where id = p_run
$$;

revoke all on function mp_send_at(date), mp_next_day(date), mp_prev_day(date), mp_first_from(timestamptz), mp_wait(int), mp_late_day(uuid, timestamptz),
  mp_snapshot(uuid, bigint, date, timestamptz, timestamptz), mp_finished(uuid), mp_setup(), mp_save(boolean, text[]),
  mp_open(timestamptz), mp_claim(timestamptz), mp_site_done(bigint, int, text, text, bigint), mp_site_failed(bigint, int, text),
  mp_sent(bigint, int, int), mp_failed(bigint, text), mp_old_files(timestamptz), mp_files_removed(bigint)
  from public, anon, authenticated;
grant execute on function mp_setup(), mp_save(boolean, text[]) to authenticated;
grant execute on function mp_open(timestamptz), mp_claim(timestamptz), mp_site_done(bigint, int, text, text, bigint),
  mp_site_failed(bigint, int, text), mp_sent(bigint, int, int), mp_failed(bigint, text), mp_old_files(timestamptz),
  mp_files_removed(bigint) to service_role;

notify pgrst, 'reload schema';
