-- LIVE body read 2026-12-03T08:41:12.858Z (read-only dump for 0129)
-- args: p_owner uuid, p_week_start date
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
