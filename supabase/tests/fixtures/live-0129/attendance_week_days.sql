-- LIVE body read 2026-12-03T08:41:12.895Z (read-only dump for 0129)
-- args: p_worker uuid, p_week_start date
CREATE OR REPLACE FUNCTION public.attendance_week_days(p_worker uuid, p_week_start date)
 RETURNS TABLE(work_date date, required boolean, timein_at timestamp with time zone, start_time time without time zone, day_status text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with owner as (
    select coalesce(p.owner_id, p.id) as owner_id from profiles p where p.id = p_worker
  ),
  sites as (
    select distinct r.timein_project_system as system,
           coalesce(r.timein_folder_id, r.timein_pm_project_id) as id
      from attendance_records r
     where r.worker_id = p_worker
       and r.work_date between p_week_start and p_week_start + 4
       and r.timein_project_system is not null
  ),
  days as (
    select (p_week_start + d)::date as work_date from generate_series(0, 4) as d
  ),
  rec as (
    select r.work_date,
           r.timein_at,
           r.timein_project_system as system,
           coalesce(r.timein_folder_id, r.timein_pm_project_id) as project_id,
           -- 0078
           attendance_vouched_time(r.timein_trusted_at, r.timein_at, r.timein_received_at,
                                   r.timein_app_version) as vouched_at,
           r.timein_location_status in ('outside_radius','mock_location','permission_denied')
             as location_known_bad
      from attendance_records r
     where r.worker_id = p_worker
       and r.work_date between p_week_start and p_week_start + 4
  )
  select
    d.work_date,
    req.required,
    rec.timein_at,
    st.start_time,
    case
      when not req.required then 'not_required'
      when rec.timein_at is null then 'missing'
      -- 0078: a day worked that cannot earn the bonus.
      when coalesce(rec.location_known_bad, false) then 'unverified'
      when rec.vouched_at is null then 'unverified'
      when (rec.vouched_at at time zone 'Asia/Manila')::time > st.start_time then 'late'
      else 'on_time'
    end as day_status
  from days d
  left join rec on rec.work_date = d.work_date
  cross join owner o
  cross join lateral (
    select case
      when not exists (select 1 from sites) then true
      else exists (
        select 1 from sites s
         where attendance_is_required_day(s.system, s.id, o.owner_id, d.work_date)
      )
      and not exists (
        select 1 from sites s
         where not attendance_is_required_day(s.system, s.id, o.owner_id, d.work_date)
      )
    end as required
  ) req
  cross join lateral (
    select coalesce(
      attendance_start_time(rec.system, rec.project_id, o.owner_id),
      (select a.default_start_time from attendance_config a where a.owner_id = o.owner_id),
      '09:00'::time
    ) as start_time
  ) st
  order by d.work_date;
$function$;
