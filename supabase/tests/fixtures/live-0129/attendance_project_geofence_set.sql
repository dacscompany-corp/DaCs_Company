-- LIVE body read 2026-12-03T08:41:12.871Z (read-only dump for 0129)
-- args: p_system text, p_project_id uuid, p_latitude double precision, p_longitude double precision, p_radius_m numeric, p_enabled boolean
CREATE OR REPLACE FUNCTION public.attendance_project_geofence_set(p_system text, p_project_id uuid, p_latitude double precision, p_longitude double precision, p_radius_m numeric DEFAULT 150, p_enabled boolean DEFAULT true)
 RETURNS attendance_project_geofence
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  -- Reuses 0070's guard: admin-only, and the project must belong to this
  -- tenant. Sharing it means the schedule and the fence cannot drift into
  -- disagreeing about who may edit a project.
  v_owner uuid := attendance_schedule_owner(p_system, p_project_id);
  v_row   attendance_project_geofence;
begin
  if p_latitude is null or p_longitude is null then
    raise exception 'COORDINATES_REQUIRED' using errcode = 'P0001';
  end if;

  -- Checked here as well as by the table constraint so the admin gets a
  -- code the screen can word, rather than a raw constraint name.
  if p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
    raise exception 'COORDINATES_INVALID' using errcode = 'P0001';
  end if;

  if coalesce(p_radius_m, 0) not between 10 and 5000 then
    raise exception 'RADIUS_OUT_OF_RANGE' using errcode = 'P0001';
  end if;

  insert into attendance_project_geofence (
    owner_id, project_system, folder_id, pm_project_id,
    effective_from, latitude, longitude, radius_m, enabled, created_by
  ) values (
    v_owner, p_system,
    case when p_system = 'pc' then p_project_id end,
    case when p_system = 'pm' then p_project_id end,
    now(), p_latitude, p_longitude, coalesce(p_radius_m, 150),
    coalesce(p_enabled, true), auth.uid()
  )
  returning * into v_row;

  return v_row;
end $function$;
