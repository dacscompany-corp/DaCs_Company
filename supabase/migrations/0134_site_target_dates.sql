-- ════════════════════════════════════════════════════════════════════
-- 0134 — Site supervision: start and target completion dates
--
-- Owner decision 9 Dec 2026: the supervisor's Today cards show a target
-- completion bar (a construction worker building toward a flag). It counts
-- calendar days from a project's start date to its target date. It never reads
-- the BOQ % (0130: site reports never read the BOQ %, a peso or Spent).
--
-- 1. Project Control projects get two optional dates, typed by the office on
--    the New / Edit project form: folders.start_date, folders.target_end_date
--    (date; null = not set; the target may not be before the start).
-- 2. Project Management projects already have them as text
--    (construction_projects.start_date, planned_end_date, 'YYYY-MM-DD' or blank).
--    sr_text_day reads such a text as a date, blank or invalid = null.
-- 3. sr_site_dates gives one site's {start_date, target_date}; sr_home_at is
--    0130's text with those two keys added to every site. Nothing else changes.
--
-- Writes nothing but the two new columns. Outside the money model.
-- Run after 0133.
-- ════════════════════════════════════════════════════════════════════

alter table folders add column if not exists start_date date;
alter table folders add column if not exists target_end_date date;
alter table folders drop constraint if exists folders_target_after_start_ck;
alter table folders add constraint folders_target_after_start_ck
  check (start_date is null or target_end_date is null or target_end_date >= start_date);

-- A Project Management date (text) as a date: 'YYYY-MM-DD' that is a real day, else null.
create or replace function sr_text_day(p text) returns date
language plpgsql immutable set search_path = public, pg_temp as $$
begin
  if p is null or btrim(p) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return null; end if;
  return btrim(p)::date;
exception when others then
  return null;
end;
$$;

-- One site's start and target days, scoped like sr_company_sites (0133).
create or replace function sr_site_dates(p_owner uuid, p_system text, p_project uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    case p_system
      when 'pc' then (select jsonb_build_object('start_date', f.start_date, 'target_date', f.target_end_date)
                        from folders f
                       where f.id = p_project and f.owner_id = p_owner)
      when 'pm' then (select jsonb_build_object('start_date', sr_text_day(c.start_date),
                                                'target_date', sr_text_day(c.planned_end_date))
                        from construction_projects c
                       where c.id = p_project and (c.owner_id = p_owner or c.owner_id is null))
    end,
    jsonb_build_object('start_date', null, 'target_date', null))
$$;

-- The supervisor's home: 0130's text; each site also carries start_date / target_date.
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
                       || sr_site_dates(v_owner, s.project_system, s.project_id)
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

revoke all on function sr_text_day(text) from public, anon, authenticated;
revoke all on function sr_site_dates(uuid, text, uuid) from public, anon, authenticated;
revoke all on function sr_home_at(uuid, timestamptz) from public, anon, authenticated;

notify pgrst, 'reload schema';
