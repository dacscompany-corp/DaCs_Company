-- LIVE body read 2026-12-03T08:41:12.876Z (read-only dump for 0129)
-- args: p_system text, p_project_id uuid, p_hidden boolean
CREATE OR REPLACE FUNCTION public.attendance_project_set_hidden(p_system text, p_project_id uuid, p_hidden boolean)
 RETURNS attendance_project_config
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner uuid := attendance_schedule_owner(p_system, p_project_id);
  v_row   attendance_project_config;
begin
  if p_hidden is null then
    raise exception 'HIDDEN_REQUIRED' using errcode = 'P0001';
  end if;

  insert into attendance_project_config (
    owner_id, project_system, folder_id, pm_project_id, attendance_enabled
  ) values (
    v_owner, p_system,
    case when p_system = 'pc' then p_project_id end,
    case when p_system = 'pm' then p_project_id end,
    not p_hidden
  )
  on conflict do nothing
  returning * into v_row;

  -- Already configured: flip the flag in place and leave the schedule
  -- alone. Same two-step as attendance_project_config_save, for the same
  -- reason -- the uniqueness lives in two PARTIAL indexes and there is no
  -- single conflict target that names both.
  if v_row.id is null then
    update attendance_project_config
       set attendance_enabled = not p_hidden
     where owner_id = v_owner
       and project_system = p_system
       and ((p_system = 'pc' and folder_id     = p_project_id)
         or (p_system = 'pm' and pm_project_id = p_project_id))
    returning * into v_row;
  end if;

  return v_row;
end $function$;
