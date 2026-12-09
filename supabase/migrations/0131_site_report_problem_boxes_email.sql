-- ════════════════════════════════════════════════════════════════════
-- 0131 · SITE DAILY REPORT: PROBLEM BOXES AND THE EMAILED RECORD
--
-- Design: docs/superpowers/specs/2026-12-08-site-report-email-design.md
-- Builds on 0130 (apply 0130 first). Idempotent: safe to re-run.
--
-- 1. Problems today (owner, 8 Dec 2026). The phone no longer offers Rain or
--    Client change. "No materials" now needs the materials written, and
--    "Waiting for permit" the permit (300 characters each):
--    problems = {tags, note, materials, permit}. The server still accepts
--    the old tags, so a draft started before the change can still be sent
--    and old reports keep their words. New codes: MATERIALS_REQUIRED,
--    PERMIT_REQUIRED. sr_clean_body below is 0130's with only that changed.
--
-- 2. The emailed record. Every send and every edit of a report (one
--    sr_report_events row) is queued once in sr_report_emails by a trigger.
--    The sr-report-email Edge Function (service role, called every 5 minutes
--    by the dacs-notify worker) takes queued rows, turns each into a formal
--    PDF, emails it to the company inbox, then marks it done or failed.
--    Reports sent before 0131 are never queued. A failed email is tried
--    again with a growing gap (4 minutes, doubling up to 2 hours) for 14 days.
--
-- OUTSIDE THE MONEY MODEL, like 0130: no peso, expense, payroll, purchase,
-- billing period, budget or BOQ %. The outbox is closed (RLS on, no policy,
-- no grant); its functions run for the service role only.
-- ════════════════════════════════════════════════════════════════════

-- ════ 1. Problems today: the materials box and the permit box ════════

create or replace function sr_clean_body(p_owner uuid, p_system text, p_project uuid, p_body jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_kind text; v_day text; v_arr jsonb; v_it jsonb; v_e jsonb; v_i jsonb;
  v_text text; v_state text; v_reason text; v_note text; v_from boolean;
  v_work jsonb := '[]'::jsonb; v_photos jsonb := '[]'::jsonb; v_plan jsonb := '[]'::jsonb; v_vis jsonb := '[]'::jsonb;
  v_timed jsonb; v_added jsonb := '[]'::jsonb; v_removed jsonb; v_tags jsonb := '[]'::jsonb;
  v_tag text; v_incident boolean; v_crew jsonb; v_wid text; v_who text; v_pnote text;
  v_mats text := ''; v_permit text := '';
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
  -- 0131: No materials / Waiting for permit each carry a required box (300).
  -- The text is kept only while its tag is picked; otherwise it is dropped.
  if v_tags @> '"no_materials"'::jsonb then
    v_mats := sr_opt_txt(v_it -> 'materials', 'problems.materials', 300);
    if v_mats = '' then raise exception 'MATERIALS_REQUIRED' using errcode = 'P0001'; end if;
  end if;
  if v_tags @> '"waiting_permit"'::jsonb then
    v_permit := sr_opt_txt(v_it -> 'permit', 'problems.permit', 300);
    if v_permit = '' then raise exception 'PERMIT_REQUIRED' using errcode = 'P0001'; end if;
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
    'problems', jsonb_build_object('tags', v_tags, 'note', v_pnote, 'materials', v_mats, 'permit', v_permit),
    'visitors', v_vis,
    'safety', jsonb_build_object('incident', v_incident, 'note', v_note),
    'plan', v_plan, 'crew', v_crew);
end;
$$;

revoke all on function sr_clean_body(uuid, text, uuid, jsonb) from public, anon, authenticated;

-- ════ 2. The emailed record ═══════════════════════════════════════════

-- One row per report version to email. Removing a report version (a test
-- clean-up) removes its row.
create table if not exists sr_report_emails (
  event_id bigint primary key references sr_report_events(id) on delete cascade,
  queued_at timestamptz not null default now(),
  attempts int not null default 0,
  last_try_at timestamptz,
  last_error text,
  sent_at timestamptz,
  provider_id text
);
create index if not exists sr_report_emails_open on sr_report_emails (last_try_at nulls first, event_id) where sent_at is null;
alter table sr_report_emails enable row level security;
revoke all on table sr_report_emails from public, anon, authenticated;

-- Queue every new send / edit. Versions that existed before 0131 are not queued.
create or replace function sr_report_email_queue() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into sr_report_emails (event_id) values (new.id) on conflict (event_id) do nothing;
  return new;
end;
$$;
revoke all on function sr_report_email_queue() from public, anon, authenticated;
drop trigger if exists sr_report_email_queue_trg on sr_report_events;
create trigger sr_report_email_queue_trg after insert on sr_report_events
  for each row execute function sr_report_email_queue();

-- One report version as the email shows it: that version's body (not the
-- report's latest), who sent it and when, which version it is, and the
-- company's letterhead details. Needs and replies are as they stand now.
create or replace function sr_email_item(p_event bigint) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_ev sr_report_events%rowtype; v_r sr_reports%rowtype; v_co jsonb; v_version int;
begin
  select * into v_ev from sr_report_events where id = p_event;
  if not found then return null; end if;
  select * into v_r from sr_reports where id = v_ev.report_id;
  if not found then return null; end if;
  select count(*) into v_version from sr_report_events where report_id = v_ev.report_id and id <= v_ev.id;
  select s.value into v_co from settings s where s.key = 'invoiceDefaults';
  v_r.body := v_ev.body;
  v_r.kind := v_ev.body ->> 'kind';
  return jsonb_build_object(
    'event_id', v_ev.id,
    'action', v_ev.action,
    'revised', v_ev.action = 'edited',
    'version', v_version,
    'at', v_ev.at,
    'actor', jsonb_build_object('id', v_ev.actor, 'name', sr_person_name(v_ev.actor)),
    'sent_late', v_r.kind = 'report'
                 and sr_report_late(v_r.owner_id, v_r.project_system, v_r.project_id, v_r.report_day, v_r.id, v_ev.id),
    'company', jsonb_build_object(
      'name', coalesce(nullif(btrim(v_co ->> 'businessName'), ''), 'DAC''S BUILDING DESIGN SERVICES'),
      'address', coalesce(btrim(v_co ->> 'businessAddress'), ''),
      'phone', coalesce(btrim(v_co ->> 'businessPhone'), ''),
      'email', coalesce(btrim(v_co ->> 'businessEmail'), '')),
    'report', sr_report_json(v_r, v_ev.at));
end;
$$;

-- Take up to p_limit (1..20) rows to email now, never-tried first, then the
-- oldest try. A row tried before waits 4 minutes, doubling up to 2 hours;
-- after 14 days it is left for a person to look at. Taking a row counts a try.
create or replace function sr_email_claim(p_limit int default 5) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_out jsonb;
begin
  with c as (
    select e.event_id from sr_report_emails e
     where e.sent_at is null
       and e.queued_at > now() - interval '14 days'
       and (e.last_try_at is null
            or e.last_try_at <= now() - least(interval '4 minutes' * power(2, least(greatest(e.attempts - 1, 0), 5)),
                                             interval '2 hours'))
     order by e.last_try_at nulls first, e.event_id
     limit greatest(1, least(coalesce(p_limit, 5), 20))
     for update skip locked
  ), u as (
    update sr_report_emails e set attempts = e.attempts + 1, last_try_at = now()
      from c where e.event_id = c.event_id
    returning e.event_id
  )
  select coalesce(jsonb_agg(x.item order by x.event_id) filter (where x.item is not null), '[]'::jsonb) into v_out
    from (select u.event_id, sr_email_item(u.event_id) as item from u) x;
  return v_out;
end;
$$;

-- The email went out: keep the provider's id. Saying it twice changes nothing.
create or replace function sr_email_done(p_event bigint, p_provider_id text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update sr_report_emails set sent_at = coalesce(sent_at, now()), last_error = null,
         provider_id = coalesce(provider_id, left(nullif(btrim(p_provider_id), ''), 200))
   where event_id = p_event;
  return jsonb_build_object('ok', found);
end;
$$;

-- The email did not go out: keep why (the row is tried again later).
create or replace function sr_email_failed(p_event bigint, p_error text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update sr_report_emails set last_error = left(coalesce(nullif(btrim(p_error), ''), 'unknown error'), 500)
   where event_id = p_event and sent_at is null;
  return jsonb_build_object('ok', found);
end;
$$;

revoke all on function sr_email_item(bigint) from public, anon, authenticated;
revoke all on function sr_email_claim(int) from public, anon, authenticated;
revoke all on function sr_email_done(bigint, text) from public, anon, authenticated;
revoke all on function sr_email_failed(bigint, text) from public, anon, authenticated;
grant execute on function sr_email_item(bigint) to service_role;
grant execute on function sr_email_claim(int) to service_role;
grant execute on function sr_email_done(bigint, text) to service_role;
grant execute on function sr_email_failed(bigint, text) to service_role;

notify pgrst, 'reload schema';
