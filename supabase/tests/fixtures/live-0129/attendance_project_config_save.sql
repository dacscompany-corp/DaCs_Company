-- LIVE body read 2026-12-03T08:41:12.867Z (read-only dump for 0129)
-- args: p_system text, p_project_id uuid, p_working_days smallint[], p_start_time time without time zone
CREATE OR REPLACE FUNCTION public.attendance_project_config_save(p_system text, p_project_id uuid, p_working_days smallint[], p_start_time time without time zone DEFAULT NULL::time without time zone)
 RETURNS attendance_project_config
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner uuid := attendance_schedule_owner(p_system, p_project_id);
  v_row   attendance_project_config;
begin
  if p_working_days is null or array_length(p_working_days, 1) is null then
    raise exception 'WORKING_DAYS_REQUIRED' using errcode = 'P0001';
  end if;

  insert into attendance_project_config (
    owner_id, project_system, folder_id, pm_project_id,
    working_days, start_time_override
  ) values (
    v_owner, p_system,
    case when p_system = 'pc' then p_project_id end,
    case when p_system = 'pm' then p_project_id end,
    p_working_days, p_start_time
  )
  on conflict do nothing
  returning * into v_row;

  -- Already configured: update in place. `on conflict do nothing` plus a
  -- follow-up update rather than `on conflict do update`, because the
  -- uniqueness lives in two PARTIAL indexes (one per project system) and
  -- there is no single conflict target that names both.
  if v_row.id is null then
    update attendance_project_config
       set working_days        = p_working_days,
           start_time_override = p_start_time
     where owner_id = v_owner
       and project_system = p_system
       and ((p_system = 'pc' and folder_id     = p_project_id)
         or (p_system = 'pm' and pm_project_id = p_project_id))
    returning * into v_row;
  end if;

  return v_row;
end $function$;
