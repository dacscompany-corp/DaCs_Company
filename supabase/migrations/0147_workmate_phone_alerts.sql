-- ════════════════════════════════════════════════════════════════════
-- 0147 — WorkMate phone alerts (and office alerts in Dacs Web)
-- ════════════════════════════════════════════════════════════════════
--
-- Owner decision, 22 Dec 2026 (approved design): WorkMate reminds workers to
-- Time In and Time Out and tells them about their tasks and requests; Dacs
-- Web tells the office about new requests and problems. The main owner
-- switches it on per person. It is OFF for everyone when this is applied.
--
-- NO EXISTING FUNCTION, TRIGGER OR TABLE CHANGES. al_collect() only reads the
-- records other features already write, so a fault here can never stop a
-- request, a task or a Time In.
--
-- Outside the money model: no peso column, and nothing here feeds
-- Spent / Earned / Profit. No alert carries a price, a total, a payment, or
-- (on a worker's phone) a client or project name.
--
--   §1 The switch, the reminder times, the phones
--   §2 News for the phones: al_collect() queues it, al_claim() hands out what
--      is due, checked again (server only, called by the wm-alerts function)
--   §3 Alerts for the office, in the browser (sent by the dacs-notify worker)
--   §4 Who may reach what
--
-- The Time In / Time Out reminders are made BY THE PHONE from the times
-- al_me() gives it, because only the phone knows about a Time In saved with
-- no signal. The server sends only news.
--
-- "Main owner" = ojt_is_main_owner (0129). Never read allowed_modules here.
--
-- Spec: docs/superpowers/specs/2026-12-22-workmate-phone-alerts-design.md
-- Plan: docs/superpowers/plans/2026-12-23-workmate-phone-alerts.md
-- Test: supabase/tests/al_alerts.pglite.mjs
-- Run after 0136 (pr_requests.entered_by). Idempotent: safe to re-run.
-- ════════════════════════════════════════════════════════════════════

-- ════ §1 The switch, the reminder times, the phones ════════════════════

-- A row present = phone alerts are on for that person. set_at matters: a
-- person gets alerts only for things that happen after it.
create table if not exists al_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  owner_id uuid not null,
  set_by uuid not null,
  set_at timestamptz not null default now()
);

-- One row per company. No row = the defaults in al_config(). A null time =
-- that reminder is off. days are ISO weekdays (1 = Monday), for the two
-- Time In reminders and the 7:30 "work to read" alert.
create table if not exists al_settings (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  in1 time,
  in2 time,
  out1 time,
  out2 time,
  days smallint[] not null check (cardinality(days) between 1 and 7 and days <@ array[1,2,3,4,5,6,7]::smallint[]),
  paused boolean not null default false,
  updated_by uuid not null,
  updated_at timestamptz not null default now()
);

-- One row per phone. install_id is a random id WorkMate makes for itself.
-- address is Firebase's id for the phone; null = reminders only (no Google
-- services, or Firebase not set up). Unique, so the next person to sign in on
-- a shared phone takes it over.
create table if not exists al_devices (
  install_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  owner_id uuid not null,
  address text unique check (address is null or char_length(address) between 1 and 500),
  allowed boolean not null default false,
  app_version int,
  seen_at timestamptz not null default now()
);
create index if not exists al_devices_user on al_devices (user_id);

-- The company's settings, or the defaults.
create or replace function al_config(p_owner uuid) returns al_settings
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  r al_settings;
begin
  select * into r from al_settings where owner_id = p_owner;
  if not found then
    r.owner_id := p_owner;
    r.in1 := '08:50';
    r.in2 := '09:20';
    r.out1 := '17:30';
    r.out2 := '20:00';
    r.days := array[1,2,3,4,5]::smallint[];
    r.paused := false;
  end if;
  return r;
end;
$$;

-- May this person get phone alerts now: switched on, active, and still a
-- worker or team leader.
create or replace function al_live(p_user uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from al_accounts a join profiles p on p.id = a.user_id
     where a.user_id = p_user and p.role in ('worker', 'teamLeader') and coalesce(p.status, 'active') = 'active')
$$;

-- A day the crew is expected to come: one of the chosen weekdays, and not a
-- day every open site is closed. "Open" is the Time In picker's own rule
-- (attendance_projects_for_worker, 0135), without its geofence test.
create or replace function al_work_day(p_owner uuid, p_day date) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  with sites as (
    select exists (select 1 from attendance_project_closure x
                    where x.project_system = 'pc' and x.folder_id = f.id and x.owner_id = p_owner and x.closed_on = p_day) as closed
      from folders f
     where f.owner_id = p_owner and f.parent_folder_id is null and coalesce(btrim(f.name), '') <> ''
       and not exists (select 1 from attendance_project_config h
                        where h.project_system = 'pc' and h.folder_id = f.id and h.owner_id = p_owner and not h.attendance_enabled)
    union all
    select exists (select 1 from attendance_project_closure x
                    where x.project_system = 'pm' and x.pm_project_id = c.id and x.owner_id = p_owner and x.closed_on = p_day)
      from construction_projects c
     where (c.owner_id is null or c.owner_id = p_owner) and coalesce(c.status, 'active') = 'active'
       and coalesce(nullif(btrim(c.project_name), ''), c.client_name) is not null
       and not exists (select 1 from attendance_project_config h
                        where h.project_system = 'pm' and h.pm_project_id = c.id and h.owner_id = p_owner and not h.attendance_enabled)
  )
  select extract(isodow from p_day)::smallint = any ((al_config(p_owner)).days)
     and (not exists (select 1 from sites) or exists (select 1 from sites where not closed))
$$;

-- The caller's own switch, and their reminders for 14 days from today. The
-- phone keeps them, so they work with no signal. Time In reminders only on
-- work days; Time Out ones every day, because a Saturday Time In needs one too.
create or replace function al_me(p_now timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_today date := (p_now at time zone 'Asia/Manila')::date;
  c al_settings;
begin
  if v_uid is null or not al_live(v_uid) then
    return jsonb_build_object('on', false, 'reminders', '[]'::jsonb);
  end if;
  select owner_id into v_owner from al_accounts where user_id = v_uid;
  c := al_config(v_owner);
  if c.paused then
    return jsonb_build_object('on', true, 'reminders', '[]'::jsonb);
  end if;
  return jsonb_build_object('on', true, 'reminders', (
    select coalesce(jsonb_agg(jsonb_build_object(
             'kind', k.kind,
             'at', to_char((d.day + k.t) at time zone 'Asia/Manila' at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
             'day', to_char(d.day, 'YYYY-MM-DD')) order by d.day, k.t), '[]'::jsonb)
      from (select g.day, al_work_day(v_owner, g.day) as work
              from (select v_today + i as day from generate_series(0, 13) i) g) d
      cross join (values ('in1', c.in1, true), ('in2', c.in2, true), ('out1', c.out1, false), ('out2', c.out2, false)) k(kind, t, work_only)
     where k.t is not null and (d.work or not k.work_only)));
end;
$$;

-- The phone reports itself at launch and sign-in. Whoever signed in last has
-- the phone. A person whose switch is off leaves no row, and the phone's last
-- owner loses it either way. No address this time (weak signal, no answer from
-- Google) keeps the same person's last one: Firebase says when it is dead.
create or replace function al_device_save(p_install uuid, p_address text, p_allowed boolean, p_version int) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_address text := nullif(btrim(coalesce(p_address, '')), '');
begin
  if v_uid is null or p_install is null or char_length(coalesce(v_address, '')) > 500 then
    raise exception 'BAD_DEVICE' using errcode = 'P0001';
  end if;
  if not al_live(v_uid) then
    delete from al_devices where install_id = p_install or address = v_address;
    return jsonb_build_object('saved', false);
  end if;
  update al_devices set address = null where address = v_address and install_id <> p_install;
  insert into al_devices (install_id, user_id, owner_id, address, allowed, app_version, seen_at)
  select p_install, v_uid, a.owner_id, v_address, coalesce(p_allowed, false), p_version, now()
    from al_accounts a where a.user_id = v_uid
  on conflict (install_id) do update
     set user_id = excluded.user_id, owner_id = excluded.owner_id,
         address = coalesce(excluded.address, case when al_devices.user_id = excluded.user_id then al_devices.address end),
         allowed = excluded.allowed, app_version = excluded.app_version, seen_at = excluded.seen_at;
  return jsonb_build_object('saved', true);
end;
$$;

-- Sign-out: the caller's own phone only.
create or replace function al_device_remove(p_install uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from al_devices where install_id = p_install and user_id = auth.uid();
  return jsonb_build_object('removed', found);
end;
$$;

-- Main owner turns phone alerts on or off for one person of their own company.
create or replace function al_set(p_user uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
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
    raise exception 'ALERTS_ROLE_NOT_ALLOWED' using errcode = 'P0001';
  end if;
  if coalesce(p_on, false) then
    insert into al_accounts (user_id, owner_id, set_by) values (p_user, auth.uid(), auth.uid())
    on conflict (user_id) do nothing;
  else
    delete from al_accounts where user_id = p_user;
    delete from al_devices where user_id = p_user;
  end if;
  return jsonb_build_object('user_id', p_user, 'on', coalesce(p_on, false));
end;
$$;

-- The caller's company, office accounts only (data_owner_id, 0002: staff see
-- their owner's, an owner their own).
create or replace function al_office_company() returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not pr_is_office() then
    raise exception 'NOT_ADMIN' using errcode = 'P0001';
  end if;
  return data_owner_id();
end;
$$;

create or replace function al_settings_get() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  c al_settings := al_config(al_office_company());
begin
  return jsonb_build_object(
    'in1', to_char(c.in1, 'HH24:MI'), 'in2', to_char(c.in2, 'HH24:MI'),
    'out1', to_char(c.out1, 'HH24:MI'), 'out2', to_char(c.out2, 'HH24:MI'),
    'days', to_jsonb(c.days), 'paused', c.paused, 'can_edit', ojt_is_main_owner());
end;
$$;

-- p = {in1, in2, out1, out2: 'HH:MM' or empty, days: [1..7], paused}. The
-- times that are set must go from earliest to latest.
create or replace function al_settings_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_t time[] := '{}';
  v_prev time;
  v_days smallint[];
  k text;
  s text;
begin
  if not ojt_is_main_owner() then
    raise exception 'NOT_MAIN_OWNER' using errcode = 'P0001';
  end if;
  foreach k in array array['in1', 'in2', 'out1', 'out2'] loop
    s := nullif(btrim(coalesce(p ->> k, '')), '');
    if s is null then
      v_t := v_t || null::time;
      continue;
    end if;
    if s !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or s::time <= v_prev then
      raise exception 'BAD_TIMES' using errcode = 'P0001';
    end if;
    v_prev := s::time;
    v_t := v_t || v_prev;
  end loop;
  if jsonb_typeof(p -> 'days') is distinct from 'array'
     or exists (select 1 from jsonb_array_elements_text(p -> 'days') d where d !~ '^[1-7]$') then
    raise exception 'BAD_DAYS' using errcode = 'P0001';
  end if;
  select array_agg(distinct d::smallint order by d::smallint) into v_days from jsonb_array_elements_text(p -> 'days') d;
  if v_days is null then
    raise exception 'BAD_DAYS' using errcode = 'P0001';
  end if;
  insert into al_settings (owner_id, in1, in2, out1, out2, days, paused, updated_by, updated_at)
  values (auth.uid(), v_t[1], v_t[2], v_t[3], v_t[4], v_days, coalesce((p ->> 'paused')::boolean, false), auth.uid(), now())
  on conflict (owner_id) do update
     set in1 = excluded.in1, in2 = excluded.in2, out1 = excluded.out1, out2 = excluded.out2,
         days = excluded.days, paused = excluded.paused, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  return al_settings_get();
end;
$$;

-- The switched-on people of the caller's company, with the state of their
-- best phone: ready / reminders (allowed, but no Firebase address) / off (not
-- allowed on the phone) / none (WorkMate has not opened since).
create or replace function al_company_list() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_company uuid := al_office_company();
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object('user_id', a.user_id, 'on', true, 'phone', coalesce((
             select case min(case when d.allowed and d.address is not null then 1 when d.allowed then 2 else 3 end)
                      when 1 then 'ready' when 2 then 'reminders' when 3 then 'off' end
               from al_devices d where d.user_id = a.user_id), 'none')) order by a.user_id), '[]'::jsonb)
      from al_accounts a where a.owner_id = v_company);
end;
$$;

-- ════ §2 News for the phones ═══════════════════════════════════════════

-- One row per event and person. target = what the alert is about, and what a
-- newer alert replaces: task:<id>, request:<id>, work, blocker:<id>, problem:<id>.
create table if not exists al_queue (
  id bigserial primary key,
  owner_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  audience text not null check (audience in ('worker', 'office')),
  source text not null check (source in ('wp', 'pr', 'tl', 'unread')),
  source_id text not null,
  kind text not null check (kind in ('N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'N8', 'N9', 'S1', 'S2', 'S3')),
  target text not null,
  line_id uuid,
  due_at timestamptz not null,
  state text not null default 'waiting' check (state in ('waiting', 'sending', 'sent', 'dropped', 'failed')),
  why text,
  tries int not null default 0,
  claimed_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (source, source_id, user_id)
);
create index if not exists al_queue_open on al_queue (audience, due_at) where state in ('waiting', 'sending');
create index if not exists al_queue_target on al_queue (user_id, target);

-- News goes out 7:00 to 19:00, Monday to Saturday, Manila. Inside those hours
-- the moment itself, else the next 7:00.
create or replace function al_send_at(p timestamptz) returns timestamptz
language sql stable security definer set search_path = public, pg_temp as $$
  with l as (select p at time zone 'Asia/Manila' as t)
  select case
    when extract(isodow from l.t) <= 6 and l.t::time >= time '07:00' and l.t::time < time '19:00' then p
    else (select min(d.day + time '07:00') at time zone 'Asia/Manila'
            from (select l.t::date + i as day from generate_series(0, 2) i) d
           where extract(isodow from d.day) <= 6 and d.day + time '07:00' > l.t) end
    from l
$$;

-- The last moment an alert that was due at p_due may still go out: a day later.
-- Where that falls in the quiet hours, the first hour after them (the 5-minute
-- run is never exactly at 7:00, and Saturday's alerts have only Monday left).
create or replace function al_send_until(p_due timestamptz) returns timestamptz
language sql stable security definer set search_path = public, pg_temp as $$
  select case when n.t = l.t then l.t else n.t + interval '1 hour' end
    from (select p_due + interval '24 hours' as t) l
    cross join lateral (select al_send_at(l.t) as t) n
$$;

-- On the task at this moment.
create or replace function al_on_task(p_task uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from wp_task_people p where p.task_id = p_task and p.person_id = p_user and p.removed_at is null)
$$;

-- "7:30, you have work to read": tasks this person has not read, and tasks
-- they should check as the team's leader, that have waited one to three work
-- days. After three mornings the office's own "Not acknowledged after 24
-- hours" list takes over. Nothing from before the switch was turned on.
create or replace function al_unread(p_user uuid, p_day date) returns table (to_read int, to_check int)
language sql stable security definer set search_path = public, pg_temp as $$
  with me as (
    select a.owner_id, a.set_at,
           -- the fourth work day back, counting today
           coalesce((select g.day from (select p_day - i as day from generate_series(0, 30) i) g
                      where al_work_day(a.owner_id, g.day) order by g.day desc offset 3 limit 1), p_day - 30) as since
      from al_accounts a where a.user_id = p_user
  )
  select (select count(*)::int from me join wp_tasks t on t.owner_id = me.owner_id
           where t.status not in ('draft', 'completed', 'cancelled')
             and t.version_at >= me.set_at
             and (t.version_at at time zone 'Asia/Manila')::date >= me.since
             and (t.version_at at time zone 'Asia/Manila')::date < p_day
             and al_on_task(t.id, p_user)
             and not exists (select 1 from wp_acks k where k.task_id = t.id and k.person_id = p_user and k.version = t.version)),
         (select count(*)::int from me join wp_tasks t on t.owner_id = me.owner_id
            cross join lateral (select max(e.created_at) as at from wp_events e where e.task_id = t.id and e.kind = 'reported_done') r
           where t.status = 'reported_done'
             and r.at >= me.set_at
             and (r.at at time zone 'Asia/Manila')::date >= me.since
             and (r.at at time zone 'Asia/Manila')::date < p_day
             and wp_can_check(t.id, p_user))
$$;

-- Read the last 24 hours of what other features recorded and queue one alert
-- per event and person. Safe to run any number of times. Who gets it is
-- decided here; whether it still makes sense is decided again when it is sent.
create or replace function al_collect(p_now timestamptz default now()) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_from timestamptz := p_now - interval '24 hours';
  v_local timestamp := p_now at time zone 'Asia/Manila';
  v_n int;
  v_total int := 0;
begin
  perform pg_advisory_xact_lock(hashtext('al_collect'));
  delete from al_queue where created_at < p_now - interval '30 days';

  -- My Work (0093). A person new to a revised task gets "New task"; one whose
  -- role only changed (their old row ended in the same edit) was already on it.
  insert into al_queue (owner_id, user_id, audience, source, source_id, kind, target, due_at, state, why, created_at)
  select x.owner_id, x.user_id, 'worker', 'wp', x.id::text, x.kind, 'task:' || x.task_id, al_send_at(x.created_at),
         case when x.paused then 'dropped' else 'waiting' end, case when x.paused then 'paused' end, p_now
    from (
      select e.id, e.owner_id, e.task_id, e.created_at, a.user_id, (al_config(e.owner_id)).paused as paused,
             case e.kind
               when 'published' then 'N1'
               when 'revised' then case when exists (
                      select 1 from wp_task_people p where p.task_id = t.id and p.person_id = a.user_id
                         and p.added_at < e.created_at and (p.removed_at is null or p.removed_at >= e.created_at)) then 'N2' else 'N1' end
               when 'blocker_cleared' then 'N4'
               when 'cancelled' then 'N5'
               when 'reported_done' then 'N6'
               else 'N3' end as kind
        from wp_events e
        join wp_tasks t on t.id = e.task_id
        join al_accounts a on a.owner_id = e.owner_id and a.user_id <> e.actor_id and a.set_at <= e.created_at
       where e.created_at > v_from
         and e.kind in ('published', 'revised', 'sent_back', 'reopened', 'blocker_cleared', 'cancelled', 'reported_done')
         and (e.kind <> 'blocker_cleared' or not wp_task_blocked(t.id))
         and (e.kind <> 'cancelled' or t.version > 0)
         and al_live(a.user_id) and not ojt_is(a.user_id)
         and case when e.kind = 'reported_done' then wp_can_check(t.id, a.user_id)
                  else al_on_task(t.id, a.user_id) and exists (
                    select 1 from wp_task_people p where p.task_id = t.id and p.person_id = a.user_id
                       and p.added_at <= e.created_at and (p.removed_at is null or p.removed_at >= e.created_at)) end
    ) x
   order by x.id, x.user_id
  on conflict (source, source_id, user_id) do nothing;
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;

  -- Requests (0085, 0086): to the person who asked.
  insert into al_queue (owner_id, user_id, audience, source, source_id, kind, target, line_id, due_at, state, why, created_at)
  select e.owner_id, a.user_id, 'worker', 'pr', e.id::text, case when e.kind = 'portion_arranged' then 'N7' else 'N8' end,
         'request:' || r.id, e.line_id, al_send_at(e.created_at),
         case when (al_config(e.owner_id)).paused then 'dropped' else 'waiting' end,
         case when (al_config(e.owner_id)).paused then 'paused' end, p_now
    from pr_events e
    join pr_requests r on r.id = e.request_id
    join al_accounts a on a.user_id = r.requester_id and a.owner_id = e.owner_id and a.user_id <> e.actor_id and a.set_at <= e.created_at
   where e.created_at > v_from
     and e.kind in ('portion_arranged', 'office_quantity_changed', 'office_line_cancelled', 'portion_moved',
                    'conflict_resolved', 'reduction_resolved')
     and al_live(a.user_id) and not ojt_is(a.user_id)
   order by e.id
  on conflict (source, source_id, user_id) do nothing;
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;

  -- The morning alert, once per work day.
  if v_local::time >= time '07:30' and v_local::time < time '12:00' then
    insert into al_queue (owner_id, user_id, audience, source, source_id, kind, target, due_at, state, why, created_at)
    select a.owner_id, a.user_id, 'worker', 'unread', to_char(v_local, 'YYYY-MM-DD'), 'N9', 'work', al_send_at(p_now),
           case when (al_config(a.owner_id)).paused then 'dropped' else 'waiting' end,
           case when (al_config(a.owner_id)).paused then 'paused' end, p_now
      from al_accounts a
     where al_live(a.user_id) and not ojt_is(a.user_id) and al_work_day(a.owner_id, v_local::date)
       and exists (select 1 from al_unread(a.user_id, v_local::date) u where u.to_read + u.to_check > 0)
     order by a.user_id
    on conflict (source, source_id, user_id) do nothing;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end if;

  -- The office: every active owner and staff member with a browser that was
  -- already switched on. Not their own action, and not a request the office
  -- entered for a worker (0136).
  insert into al_queue (owner_id, user_id, audience, source, source_id, kind, target, due_at, state, why, created_at)
  select x.owner_id, d.user_id, 'office', x.source, x.source_id, x.kind, x.target, al_send_at(x.at),
         case when (al_config(x.owner_id)).paused then 'dropped' else 'waiting' end,
         case when (al_config(x.owner_id)).paused then 'paused' end, p_now
    from (
      select e.owner_id, 'pr' as source, e.id::text as source_id, 'S1' as kind, 'request:' || r.id as target, e.created_at as at, e.actor_id
        from pr_events e join pr_requests r on r.id = e.request_id
       where e.kind = 'submitted' and r.entered_by is null and e.created_at > v_from
      union all
      select e.owner_id, 'wp', e.id::text, 'S2', 'blocker:' || (e.detail ->> 'blocker_id'), e.created_at, e.actor_id
        from wp_events e
       where e.kind = 'blocker_reported' and e.detail ? 'blocker_id' and e.created_at > v_from
      union all
      select t.owner_id, 'tl', t.id::text, 'S3', 'problem:' || t.id, t.reported_at, t.reported_by
        from tl_problems t where t.reported_at > v_from
    ) x
    join lateral (select o.user_id from al_office_devices o
                   where o.owner_id = x.owner_id and o.created_at <= x.at group by o.user_id) d on true
   where d.user_id <> x.actor_id and al_office_live(d.user_id, x.owner_id)
   order by x.at, x.source_id, d.user_id
  on conflict (source, source_id, user_id) do nothing;
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;

  return v_total;
end;
$$;

-- Why a waiting alert for a phone should not go out any more; null = send it.
create or replace function al_drop_reason(q al_queue, p_now timestamptz) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  t wp_tasks;
  r pr_requests;
  v_ok boolean;
begin
  if (al_config(q.owner_id)).paused then
    return 'paused';
  end if;
  -- A day late.
  if al_send_until(q.due_at) < p_now then
    return 'old';
  end if;
  if not al_live(q.user_id) or ojt_is(q.user_id) then
    return 'changed';
  end if;
  if q.target like 'task:%' then
    select * into t from wp_tasks where id = substr(q.target, 6)::uuid;
  elsif q.target like 'request:%' then
    select * into r from pr_requests where id = substr(q.target, 9)::uuid;
  end if;
  v_ok := case
    when q.kind in ('N1', 'N2') then
      t.status not in ('draft', 'completed', 'cancelled') and al_on_task(t.id, q.user_id)
      and not exists (select 1 from wp_acks k where k.task_id = t.id and k.person_id = q.user_id and k.version = t.version)
    when q.kind = 'N3' then
      t.status = 'in_progress' and t.sent_back and al_on_task(t.id, q.user_id)
    when q.kind = 'N4' then
      t.status not in ('draft', 'completed', 'cancelled') and al_on_task(t.id, q.user_id) and not wp_task_blocked(t.id)
    -- Not for a task they never heard of: its "New task" never went out and
    -- they did not open it.
    when q.kind = 'N5' then
      t.status = 'cancelled' and al_on_task(t.id, q.user_id)
      and not (exists (select 1 from al_queue n where n.user_id = q.user_id and n.target = q.target and n.kind = 'N1' and n.state <> 'sent')
               and not exists (select 1 from al_queue n where n.user_id = q.user_id and n.target = q.target and n.state = 'sent')
               and not exists (select 1 from wp_acks k where k.task_id = t.id and k.person_id = q.user_id))
    when q.kind = 'N6' then
      wp_can_check(t.id, q.user_id)
    when q.kind = 'N7' then
      r.status = 'submitted' and exists (select 1 from pr_line_portions p where p.line_id = q.line_id and p.arranged_at is not null)
    -- A request the worker cancelled needs no news. One the office closed by
    -- cancelling its last item does (0088 records who).
    when q.kind = 'N8' then
      r.status = 'submitted' or exists (select 1 from pr_events e where e.request_id = r.id and e.kind = 'request_cancelled' and e.detail ->> 'by' = 'office')
    when q.kind = 'N9' then
      exists (select 1 from al_unread(q.user_id, (p_now at time zone 'Asia/Manila')::date) u where u.to_read + u.to_check > 0)
    else false end;
  if not coalesce(v_ok, false) then
    return 'changed';
  end if;
  if not exists (select 1 from al_devices d where d.user_id = q.user_id and d.allowed and d.address is not null) then
    return 'no_phone';
  end if;
  return null;
end;
$$;

-- Take what is due: one message per person and thing, at most p_limit. The
-- caller sends each to every device in it, then answers al_done or al_failed.
create or replace function al_claim(p_limit int default 20, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_out jsonb := '[]'::jsonb;
  v_today date := (p_now at time zone 'Asia/Manila')::date;
  v_ids bigint[];
  v_kind text;
  v_title text;
  v_body text;
  v_n int;
  v_date date;
  u record;
  g record;
begin
  if al_send_at(p_now) <> p_now then
    return v_out;
  end if;
  -- One claim at a time, so two runs never take the same alert.
  perform pg_advisory_xact_lock(hashtext('al_claim'));

  -- A run that died after claiming: its alerts come back.
  update al_queue set state = 'waiting', claimed_at = null
   where audience = 'worker' and state = 'sending' and claimed_at < p_now - interval '10 minutes';

  update al_queue q set state = 'dropped', why = x.why
    from (select w.id, al_drop_reason(w, p_now) as why
            from al_queue w
           where w.audience = 'worker' and w.state = 'waiting'
             and exists (select 1 from al_queue d where d.audience = 'worker' and d.state = 'waiting' and d.due_at <= p_now
                            and d.user_id = w.user_id and d.target = w.target)) x
   where x.id = q.id and x.why is not null;

  for g in
    select q.user_id, q.target from al_queue q
     where q.audience = 'worker' and q.state = 'waiting'
     group by q.user_id, q.target having min(q.due_at) <= p_now
     order by min(q.due_at), min(q.id) limit greatest(p_limit, 0)
  loop
    -- An unsent "New task" speaks for everything after it; else the newest.
    select array_agg(q.id order by q.id), (array_agg(q.kind order by (q.kind = 'N1') desc, q.id desc))[1]
      into v_ids, v_kind
      from al_queue q where q.audience = 'worker' and q.state = 'waiting' and q.user_id = g.user_id and q.target = g.target;
    update al_queue set state = 'sending', claimed_at = p_now where id = any (v_ids);

    v_title := case v_kind
      when 'N1' then 'New task'
      when 'N2' then 'Task changed'
      when 'N3' then 'Task sent back'
      when 'N4' then 'You can continue'
      when 'N5' then 'Task cancelled'
      when 'N6' then 'Check this work'
      when 'N7' then 'Your request is being arranged'
      when 'N8' then 'The office changed your request'
      else 'You have work to read' end;
    if v_kind = 'N7' then
      select count(distinct q.line_id) into v_n from al_queue q where q.id = any (v_ids) and q.kind = 'N7';
      select min(b.delivery_on) into v_date
        from al_queue q
        join pr_line_portions p on p.line_id = q.line_id and p.arranged_at is not null
        join pr_batches b on b.id = p.batch_id
       where q.id = any (v_ids) and q.kind = 'N7' and b.delivery_on >= v_today;
      v_body := v_n || case when v_n = 1 then ' item' else ' items' end || coalesce(' · expected ' || to_char(v_date, 'Dy FMDD Mon'), '');
    elsif v_kind = 'N8' then
      v_body := 'Open it to see what changed';
    elsif v_kind = 'N9' then
      select * into u from al_unread(g.user_id, v_today);
      v_body := concat_ws(' · ',
        case when u.to_read > 0 then u.to_read || case when u.to_read = 1 then ' task to read' else ' tasks to read' end end,
        case when u.to_check > 0 then case when u.to_read > 0 then u.to_check || ' to check'
                                           else u.to_check || case when u.to_check = 1 then ' task to check' else ' tasks to check' end end end);
    else
      select left(btrim(t.title), 120) into v_body from wp_tasks t where t.id = substr(g.target, 6)::uuid;
    end if;

    v_out := v_out || jsonb_build_object(
      'ids', to_jsonb(v_ids), 'user_id', g.user_id,
      'devices', (select jsonb_agg(jsonb_build_object('install_id', d.install_id, 'address', d.address) order by d.seen_at desc)
                    from al_devices d where d.user_id = g.user_id and d.allowed and d.address is not null),
      'title', v_title, 'body', v_body,
      'open', case when v_kind = 'N5' then 'work' else g.target end, 'tag', g.target);
  end loop;
  return v_out;
end;
$$;

-- The sender's answers. Only alerts being sent can be answered for.
create or replace function al_done(p_ids bigint[], p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_n int;
begin
  update al_queue set state = 'sent', sent_at = p_now, why = null where id = any (p_ids) and state = 'sending';
  get diagnostics v_n = row_count;
  return jsonb_build_object('sent', v_n);
end;
$$;

-- Tried again after 5, 15 and 60 minutes, never inside the quiet hours; the
-- fourth failure is the last.
create or replace function al_failed(p_ids bigint[], p_error text, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_n int;
begin
  update al_queue
     set tries = tries + 1, claimed_at = null, why = left(coalesce(p_error, 'unknown'), 300),
         state = case when tries >= 3 then 'failed' else 'waiting' end,
         due_at = case when tries >= 3 then due_at
                       else al_send_at(p_now + (array[interval '5 minutes', interval '15 minutes', interval '60 minutes'])[tries + 1]) end
   where id = any (p_ids) and state = 'sending';
  get diagnostics v_n = row_count;
  return jsonb_build_object('failed', v_n);
end;
$$;

-- Firebase says this phone is gone (WorkMate removed, or its data cleared).
create or replace function al_device_gone(p_install uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from al_devices where install_id = p_install;
  return jsonb_build_object('removed', found);
end;
$$;

-- ════ §3 Alerts for the office ═════════════════════════════════════════

-- One row per browser where "Alert this device" is on. Its own table, not
-- push_subscriptions (0011): that one is per project, and the site-report
-- alerts read it.
create table if not exists al_office_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  owner_id uuid not null,
  endpoint text not null check (char_length(endpoint) between 1 and 2000),
  p256dh text not null check (char_length(p256dh) between 1 and 500),
  auth text not null check (char_length(auth) between 1 and 500),
  created_at timestamptz not null default now(),
  unique (user_id, endpoint)
);

create or replace function al_office_device_save(p_endpoint text, p_p256dh text, p_auth text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_company uuid := al_office_company();
begin
  if coalesce(p_endpoint, '') !~ '^https://' or char_length(p_endpoint) > 2000
     or char_length(coalesce(p_p256dh, '')) not between 1 and 500 or char_length(coalesce(p_auth, '')) not between 1 and 500 then
    raise exception 'BAD_DEVICE' using errcode = 'P0001';
  end if;
  insert into al_office_devices (user_id, owner_id, endpoint, p256dh, auth)
  values (auth.uid(), v_company, p_endpoint, p_p256dh, p_auth)
  on conflict (user_id, endpoint) do update set owner_id = excluded.owner_id, p256dh = excluded.p256dh, auth = excluded.auth;
  return jsonb_build_object('saved', true);
end;
$$;

create or replace function al_office_device_remove(p_endpoint text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform al_office_company();
  delete from al_office_devices where user_id = auth.uid() and endpoint = p_endpoint;
  return jsonb_build_object('removed', found);
end;
$$;

create or replace function al_office_device_has(p_endpoint text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform al_office_company();
  return exists (select 1 from al_office_devices where user_id = auth.uid() and endpoint = p_endpoint);
end;
$$;

-- An active owner of this company, or its active staff: the same people who
-- can open these pages (pr_is_office + can_access).
create or replace function al_office_live(p_user uuid, p_owner uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from profiles p
     where p.id = p_user and coalesce(p.status, 'active') = 'active'
       and ((p.role = 'owner' and p.id = p_owner) or (p.role = 'staff' and p.owner_id = p_owner)))
$$;

create or replace function al_office_drop_reason(q al_queue, p_now timestamptz) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_id uuid := split_part(q.target, ':', 2)::uuid;
begin
  if (al_config(q.owner_id)).paused then
    return 'paused';
  end if;
  if al_send_until(q.due_at) < p_now then
    return 'old';
  end if;
  if not al_office_live(q.user_id, q.owner_id)
     or not (case q.kind
       when 'S1' then exists (select 1 from pr_requests r where r.id = v_id and r.status = 'submitted')
       when 'S2' then exists (select 1 from wp_blockers b where b.id = v_id and b.cleared_at is null)
       when 'S3' then exists (select 1 from tl_problems x where x.id = v_id and x.closed_at is null)
       else false end) then
    return 'changed';
  end if;
  if not exists (select 1 from al_office_devices d where d.user_id = q.user_id) then
    return 'no_phone';
  end if;
  return null;
end;
$$;

-- What is due for the office: ONE message per person, covering everything.
-- p_limit counts browsers, because each is one request for the free Cloudflare
-- worker; one person's browsers are never split over two runs.
create or replace function al_office_claim(p_limit int default 20, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_out jsonb := '[]'::jsonb;
  v_used int := 0;
  v_ids bigint[];
  v_kind text;
  v_id uuid;
  v_n int;
  v_title text;
  v_body text;
  v_view text;
  c record;
  g record;
begin
  if al_send_at(p_now) <> p_now then
    return v_out;
  end if;
  perform pg_advisory_xact_lock(hashtext('al_office_claim'));

  update al_queue set state = 'waiting', claimed_at = null
   where audience = 'office' and state = 'sending' and claimed_at < p_now - interval '10 minutes';

  update al_queue q set state = 'dropped', why = x.why
    from (select w.id, al_office_drop_reason(w, p_now) as why from al_queue w
           where w.audience = 'office' and w.state = 'waiting' and w.due_at <= p_now) x
   where x.id = q.id and x.why is not null;

  for g in
    select q.user_id, (select count(*)::int from al_office_devices d where d.user_id = q.user_id) as devices
      from al_queue q
     where q.audience = 'office' and q.state = 'waiting' and q.due_at <= p_now
     group by q.user_id order by min(q.due_at), min(q.id)
  loop
    exit when v_used >= p_limit or (v_used > 0 and v_used + g.devices > p_limit);
    v_used := v_used + g.devices;

    select array_agg(q.id order by q.id), count(*) filter (where q.kind = 'S1') as requests,
           count(*) filter (where q.kind = 'S2') as blockers, count(*) filter (where q.kind = 'S3') as tools,
           min(q.kind) as first_kind, min(split_part(q.target, ':', 2)) as only_id
      into c
      from al_queue q where q.audience = 'office' and q.state = 'waiting' and q.due_at <= p_now and q.user_id = g.user_id;
    v_ids := c.array_agg;
    v_kind := c.first_kind;
    update al_queue set state = 'sending', claimed_at = p_now where id = any (v_ids);

    v_view := case v_kind when 'S1' then 'reqQueue' when 'S2' then 'wpBoard' else 'reqTools' end;
    if cardinality(v_ids) > 1 then
      v_title := concat_ws(', ',
        case when c.requests > 0 then c.requests || case when c.requests = 1 then ' new request' else ' new requests' end end,
        case when c.blockers > 0 then c.blockers || case when c.blockers = 1 then ' problem' else ' problems' end end,
        case when c.tools > 0 then c.tools || case when c.tools = 1 then ' tool problem' else ' tool problems' end end);
      v_body := 'Open Dacs Web to see them';
    elsif v_kind = 'S1' then
      v_id := c.only_id::uuid;
      select count(*) into v_n from pr_lines l where l.request_id = v_id and l.status = 'open';
      v_title := case when exists (select 1 from pr_lines l where l.request_id = v_id and l.status = 'open' and l.urgent)
                      then 'Urgent request' else 'New request' end;
      select pr_person_name(r.requester_id) || ' · ' || v_n || case when v_n = 1 then ' item' else ' items' end
        into v_body from pr_requests r where r.id = v_id;
    elsif v_kind = 'S2' then
      v_title := 'Problem on a task';
      select pr_person_name(b.reported_by) || ' · ' || left(btrim(t.title), 120)
        into v_body from wp_blockers b join wp_tasks t on t.id = b.task_id where b.id = c.only_id::uuid;
    else
      v_title := 'Tool problem';
      select pr_person_name(x.reported_by) || ' · Tool ' || t.number
        into v_body from tl_problems x join tl_tools t on t.id = x.tool_id where x.id = c.only_id::uuid;
    end if;

    v_out := v_out || jsonb_build_object(
      'ids', to_jsonb(v_ids),
      'subs', (select jsonb_agg(jsonb_build_object('id', d.id, 'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth) order by d.created_at)
                 from al_office_devices d where d.user_id = g.user_id),
      'payload', jsonb_build_object('title', v_title, 'body', v_body, 'url', '/admin.html?alview=' || v_view, 'view', v_view, 'tag', 'wm-office'));
  end loop;
  return v_out;
end;
$$;

-- The push service says this browser is gone.
create or replace function al_office_device_gone(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from al_office_devices where id = p_id;
  return jsonb_build_object('removed', found);
end;
$$;

-- ════ §4 Who may reach what ════════════════════════════════════════════

-- Tables: no policies and no privileges. Only the functions above touch them.
-- Functions: closed first (Supabase grants new ones to anon and
-- authenticated directly), then opened one by one.
do $$
declare
  t text;
  f regprocedure;
begin
  foreach t in array array['al_accounts', 'al_settings', 'al_devices', 'al_queue', 'al_office_devices'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from public, anon, authenticated', t);
  end loop;
  revoke all on sequence al_queue_id_seq from public, anon, authenticated;
  for f in select p.oid::regprocedure from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname like 'al\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

grant execute on function al_me(timestamptz) to authenticated;
grant execute on function al_device_save(uuid, text, boolean, int) to authenticated;
grant execute on function al_device_remove(uuid) to authenticated;
grant execute on function al_set(uuid, boolean) to authenticated;
grant execute on function al_settings_get() to authenticated;
grant execute on function al_settings_save(jsonb) to authenticated;
grant execute on function al_company_list() to authenticated;
grant execute on function al_collect(timestamptz) to service_role;
grant execute on function al_claim(int, timestamptz) to service_role;
grant execute on function al_done(bigint[], timestamptz) to service_role;
grant execute on function al_failed(bigint[], text, timestamptz) to service_role;
grant execute on function al_device_gone(uuid) to service_role;

grant execute on function al_office_device_save(text, text, text) to authenticated;
grant execute on function al_office_device_remove(text) to authenticated;
grant execute on function al_office_device_has(text) to authenticated;
grant execute on function al_office_claim(int, timestamptz) to service_role;
grant execute on function al_office_device_gone(uuid) to service_role;
