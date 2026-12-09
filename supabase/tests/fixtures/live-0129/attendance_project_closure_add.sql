-- LIVE body read 2026-12-03T08:41:12.865Z (read-only dump for 0129)
-- args: p_system text, p_project_id uuid, p_closed_on date, p_reason text
CREATE OR REPLACE FUNCTION public.attendance_project_closure_add(p_system text, p_project_id uuid, p_closed_on date, p_reason text DEFAULT NULL::text)
 RETURNS attendance_project_closure
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner uuid := attendance_schedule_owner(p_system, p_project_id);
  v_row   attendance_project_closure;
begin
  if p_closed_on is null then
    raise exception 'DATE_REQUIRED' using errcode = 'P0001';
  end if;

  insert into attendance_project_closure (
    owner_id, project_system, folder_id, pm_project_id,
    closed_on, reason, created_by
  ) values (
    v_owner, p_system,
    case when p_system = 'pc' then p_project_id end,
    case when p_system = 'pm' then p_project_id end,
    p_closed_on, nullif(btrim(coalesce(p_reason, '')), ''), auth.uid()
  )
  on conflict do nothing
  returning * into v_row;

  -- Pressing Add twice on the same date is not an error worth showing an
  -- admin. Return what is already there.
  if v_row.id is null then
    select * into v_row
      from attendance_project_closure
     where owner_id = v_owner
       and project_system = p_system
       and closed_on = p_closed_on
       and ((p_system = 'pc' and folder_id     = p_project_id)
         or (p_system = 'pm' and pm_project_id = p_project_id));
  end if;

  return v_row;
end $function$;
