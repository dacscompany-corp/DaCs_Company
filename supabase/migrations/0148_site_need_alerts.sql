-- 0148_site_need_alerts.sql
-- Quick site report and alerts for site needs. Spec:
-- docs/superpowers/specs/2026-12-24-quick-report-need-alerts-design.md
--
--   1. sr_report_start_at (0130) also returns last_crew, so a new report can
--      start with the crew of the site's last full report.
--   2. The office's "Alert this device" (0147) also tells about a new site
--      need (S4), in the same queue and the same message.
--   3. The office's answers go to the supervisor who has the site now, on the
--      phone where their alerts are on (sr_push_subscriptions, kind
--      'reminder'): V1 taken, V2 done, V3 can't, V4 a reply to a report.
--
-- The alert functions only READ the sr_ tables: a fault here can never stop a
-- need, an answer or a report from being saved. Outside the money model: no
-- amount, and no site or client name, in any alert added here.
--
-- Restated from 0130 and 0147 with only the additions: sr_report_start_at,
-- al_collect, al_office_drop_reason, al_office_claim. Do not run 0130 or 0147
-- again after this file. Safe to run twice.
-- Test: supabase/tests/al_alerts.pglite.mjs (D) and sr_daily_report.pglite.mjs (R)

-- ════ §1 The report form starts with the last crew ═════════════════════

create or replace function sr_report_start_at(p_user uuid, p_at timestamptz, p_system text, p_project uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid := sr_assert_my_site(p_user, p_system, p_project);
  v_day date := sr_manila_day(p_at);
  v_rep sr_reports%rowtype; v_has boolean; v_plan_from date; v_plan jsonb; v_crew jsonb; v_folder uuid;
begin
  select * into v_rep from sr_reports
   where owner_id = v_owner and project_system = p_system and project_id = p_project and report_day = v_day;
  v_has := found;
  -- The last full report before today (a no_work day carries no plan).
  select r.report_day, r.body -> 'plan', r.body -> 'crew' into v_plan_from, v_plan, v_crew from sr_reports r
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
    -- That report's crew, without anyone crew_choices below would not offer:
    -- sr_clean_body refuses a whole report over one such name.
    'last_crew', coalesce((
      select jsonb_agg(p.id order by e.n)
        from jsonb_array_elements_text(case when jsonb_typeof(v_crew) = 'array' then v_crew else '[]'::jsonb end) with ordinality e(id, n)
        join profiles p on p.id::text = e.id
       where coalesce(p.owner_id, p.id) = v_owner and p.role in ('worker', 'teamLeader')
         and coalesce(p.status, 'active') = 'active' and not sr_is_ojt(p.id)), '[]'::jsonb),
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

-- ════ §2 The queue takes the new alerts ════════════════════════════════

alter table al_queue drop constraint if exists al_queue_audience_check;
alter table al_queue add constraint al_queue_audience_check check (audience in ('worker', 'office', 'supervisor'));
alter table al_queue drop constraint if exists al_queue_source_check;
alter table al_queue add constraint al_queue_source_check check (source in ('wp', 'pr', 'tl', 'unread', 'need', 'reply'));
alter table al_queue drop constraint if exists al_queue_kind_check;
alter table al_queue add constraint al_queue_kind_check check (kind in
  ('N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'N8', 'N9', 'S1', 'S2', 'S3', 'S4', 'V1', 'V2', 'V3', 'V4'));

-- An active site supervisor of this company.
create or replace function al_supervisor_live(p_user uuid, p_owner uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from profiles p
                  where p.id = p_user and p.role = 'supervisor' and coalesce(p.status, 'active') = 'active'
                    and coalesce(p.owner_id, p.id) = p_owner)
$$;

-- The words of NEED_TYPES in js/site-report-core.js (a test keeps them equal).
create or replace function al_need_type(p_type text) returns text
language sql immutable security definer set search_path = public, pg_temp as $$
  select case p_type
    when 'permit_pullout' then 'Permit / pullout'
    when 'delivery' then 'Delivery'
    when 'materials' then 'Materials'
    when 'tools' then 'Tools / equipment'
    when 'manpower' then 'Manpower'
    when 'client_decision' then 'Client decision'
    else 'Other' end
$$;

-- What to tell whom, as in 0147, plus site needs and the answers to them.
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
      union all
      select n.owner_id, 'need', e.id::text, 'S4', 'need:' || n.id, e.at, e.actor
        from sr_need_events e join sr_needs n on n.id = e.need_id
       where e.action = 'raised' and e.at > v_from
    ) x
    join lateral (select o.user_id from al_office_devices o
                   where o.owner_id = x.owner_id and o.created_at <= x.at group by o.user_id) d on true
   where d.user_id <> x.actor_id and al_office_live(d.user_id, x.owner_id)
     -- An OJT office account cannot open Daily Reports (0130).
     and (x.kind <> 'S4' or not sr_is_ojt(d.user_id))
   order by x.at, x.source_id, d.user_id
  on conflict (source, source_id, user_id) do nothing;
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;

  -- The office's answers (0130), to whoever has the site now, on a phone that
  -- was already switched on. A site that changed hands does not repeat an
  -- answer its last supervisor already got.
  insert into al_queue (owner_id, user_id, audience, source, source_id, kind, target, due_at, state, why, created_at)
  select x.owner_id, x.user_id, 'supervisor', x.source, x.source_id, x.kind, x.target, al_send_at(x.at),
         case when (al_config(x.owner_id)).paused then 'dropped' else 'waiting' end,
         case when (al_config(x.owner_id)).paused then 'paused' end, p_now
    from (
      select n.owner_id, sr_site_supervisor(n.project_system, n.project_id) as user_id, 'need' as source, e.id::text as source_id,
             case e.action when 'taken' then 'V1' when 'done' then 'V2' else 'V3' end as kind, 'need:' || n.id as target, e.at, e.actor as actor_id
        from sr_need_events e join sr_needs n on n.id = e.need_id
       where e.action in ('taken', 'done', 'cant') and e.at > v_from
      union all
      select y.owner_id, sr_site_supervisor(r.project_system, r.project_id), 'reply', y.id::text, 'V4', 'reply:' || y.id, y.at, y.author_id
        from sr_replies y join sr_reports r on r.id = y.report_id
       where y.at > v_from
    ) x
   where x.user_id <> x.actor_id and al_supervisor_live(x.user_id, x.owner_id)
     and exists (select 1 from sr_push_subscriptions s
                  where s.user_id = x.user_id and s.kind = 'reminder' and s.created_at <= x.at)
     and not exists (select 1 from al_queue o
                      where o.source = x.source and o.source_id = x.source_id and o.user_id <> x.user_id and o.state in ('sending', 'sent'))
   order by x.at, x.source_id
  on conflict (source, source_id, user_id) do nothing;
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;

  return v_total;
end;
$$;

-- ════ §3 Site needs for the office ═════════════════════════════════════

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
       when 'S4' then not sr_is_ojt(q.user_id) and exists (select 1 from sr_needs n where n.id = v_id and n.status = 'waiting')
       else false end) then
    return 'changed';
  end if;
  if not exists (select 1 from al_office_devices d where d.user_id = q.user_id) then
    return 'no_phone';
  end if;
  return null;
end;
$$;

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
           count(*) filter (where q.kind = 'S4') as needs,
           min(q.kind) as first_kind, min(split_part(q.target, ':', 2)) as only_id
      into c
      from al_queue q where q.audience = 'office' and q.state = 'waiting' and q.due_at <= p_now and q.user_id = g.user_id;
    v_ids := c.array_agg;
    v_kind := c.first_kind;
    update al_queue set state = 'sending', claimed_at = p_now where id = any (v_ids);

    v_view := case v_kind when 'S1' then 'reqQueue' when 'S2' then 'wpBoard' when 'S3' then 'reqTools' else 'dailyReports' end;
    if cardinality(v_ids) > 1 then
      v_title := concat_ws(', ',
        case when c.requests > 0 then c.requests || case when c.requests = 1 then ' new request' else ' new requests' end end,
        case when c.blockers > 0 then c.blockers || case when c.blockers = 1 then ' problem' else ' problems' end end,
        case when c.tools > 0 then c.tools || case when c.tools = 1 then ' tool problem' else ' tool problems' end end,
        case when c.needs > 0 then c.needs || case when c.needs = 1 then ' site need' else ' site needs' end end);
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
    elsif v_kind = 'S4' then
      -- No site name: it is often the client's, and alerts show on a locked screen.
      select case when n.needed_by <= (p_now at time zone 'Asia/Manila')::date then 'Site need for today'
                  when n.needed_by = (p_now at time zone 'Asia/Manila')::date + 1 then 'Site need for tomorrow'
                  else 'Site need' end,
             coalesce(nullif(sr_person_name(n.raised_by), ''), 'Supervisor') || ' · ' || al_need_type(n.need_type) || ': ' || n.title
        into v_title, v_body from sr_needs n where n.id = c.only_id::uuid;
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

-- ════ §4 The office's answers, for the supervisor ══════════════════════

-- Why a waiting answer should not go out any more; null = send it. A need that
-- was taken and finished before its "is on it" went out sends only the end.
create or replace function al_supervisor_drop_reason(q al_queue, p_now timestamptz) returns text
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
  if not al_supervisor_live(q.user_id, q.owner_id)
     or not (case when q.kind = 'V4' then
         exists (select 1 from sr_replies y join sr_reports r on r.id = y.report_id
                  where y.id = v_id and sr_site_supervisor(r.project_system, r.project_id) = q.user_id)
       else
         exists (select 1 from sr_needs n
                  where n.id = v_id and sr_site_supervisor(n.project_system, n.project_id) = q.user_id
                    and n.status = case q.kind when 'V1' then 'handling' when 'V2' then 'done' when 'V3' then 'cant' end)
       end) then
    return 'changed';
  end if;
  if not exists (select 1 from sr_push_subscriptions s where s.user_id = q.user_id and s.kind = 'reminder') then
    return 'no_phone';
  end if;
  return null;
end;
$$;

-- What is due for the supervisors: ONE message per person, as for the office.
-- p_limit counts phones; the rest go in the next 5-minute run.
create or replace function al_supervisor_claim(p_limit int default 5, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_out jsonb := '[]'::jsonb;
  v_used int := 0;
  v_title text;
  v_body text;
  v_view text;
  c record;
  g record;
begin
  if al_send_at(p_now) <> p_now then
    return v_out;
  end if;
  perform pg_advisory_xact_lock(hashtext('al_supervisor_claim'));

  -- A run that died after claiming: its alerts come back.
  update al_queue set state = 'waiting', claimed_at = null
   where audience = 'supervisor' and state = 'sending' and claimed_at < p_now - interval '10 minutes';

  update al_queue q set state = 'dropped', why = x.why
    from (select w.id, al_supervisor_drop_reason(w, p_now) as why from al_queue w
           where w.audience = 'supervisor' and w.state = 'waiting' and w.due_at <= p_now) x
   where x.id = q.id and x.why is not null;

  for g in
    select q.user_id, (select count(*)::int from sr_push_subscriptions s where s.user_id = q.user_id and s.kind = 'reminder') as devices
      from al_queue q
     where q.audience = 'supervisor' and q.state = 'waiting' and q.due_at <= p_now
     group by q.user_id order by min(q.due_at), min(q.id)
  loop
    exit when v_used >= p_limit or (v_used > 0 and v_used + g.devices > p_limit);
    v_used := v_used + g.devices;

    select array_agg(q.id order by q.id) as ids, bool_or(q.kind <> 'V4') as any_need,
           min(q.kind) as only_kind, min(q.target) as only_target
      into c
      from al_queue q where q.audience = 'supervisor' and q.state = 'waiting' and q.due_at <= p_now and q.user_id = g.user_id;
    update al_queue set state = 'sending', claimed_at = p_now where id = any (c.ids);

    v_view := case when c.any_need then 'siteNeeds' else 'siteToday' end;
    if cardinality(c.ids) > 1 then
      v_title := cardinality(c.ids) || ' answers from the office';
      v_body := 'Tap to see them';
    elsif c.only_kind = 'V4' then
      v_title := 'Reply from the office';
      select y.text into v_body from sr_replies y where y.id = split_part(c.only_target, ':', 2)::uuid;
    else
      -- "Mark is on it" names whoever has it now, by first name, as the phone does.
      select case c.only_kind
               when 'V1' then coalesce(nullif(split_part(sr_person_name(n.handler_id), ' ', 1), ''), 'The office') || ' is on it'
               when 'V2' then 'Done: ' || n.title
               else 'Can''t: ' || n.title end,
             case c.only_kind when 'V1' then n.title else coalesce(n.reply, '') end
        into v_title, v_body from sr_needs n where n.id = split_part(c.only_target, ':', 2)::uuid;
    end if;
    if char_length(v_body) > 160 then
      v_body := rtrim(left(v_body, 159)) || '…';
    end if;

    v_out := v_out || jsonb_build_object(
      'ids', to_jsonb(c.ids),
      'subs', (select jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth) order by s.created_at)
                 from sr_push_subscriptions s where s.user_id = g.user_id and s.kind = 'reminder'),
      -- One need's news replaces its older news on the phone, never another need's.
      'payload', jsonb_build_object('title', v_title, 'body', v_body, 'url', '/admin.html?alview=' || v_view, 'view', v_view,
                                    'tag', case when cardinality(c.ids) > 1 then 'site-answers' else c.only_target end));
  end loop;
  return v_out;
end;
$$;

-- ════ §5 Who may reach what ════════════════════════════════════════════

-- Restating a function keeps its grants; the new ones start closed, and only
-- the server's own claim is opened. sr_report_start_at is reached through
-- sr_report_start (0130) alone.
do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname in ('al_supervisor_live', 'al_need_type', 'al_supervisor_drop_reason', 'al_supervisor_claim',
                                'al_collect', 'al_office_drop_reason', 'al_office_claim', 'sr_report_start_at') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

grant execute on function al_collect(timestamptz) to service_role;
grant execute on function al_office_claim(int, timestamptz) to service_role;
grant execute on function al_supervisor_claim(int, timestamptz) to service_role;
