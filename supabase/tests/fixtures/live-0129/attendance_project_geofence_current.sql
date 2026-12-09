-- LIVE body read 2026-12-03T08:41:12.869Z (read-only dump for 0129)
-- args: p_system text, p_project_id uuid
CREATE OR REPLACE FUNCTION public.attendance_project_geofence_current(p_system text, p_project_id uuid)
 RETURNS attendance_project_geofence
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select g.*
    from attendance_project_geofence g
   where g.project_system = p_system
     and ((p_system = 'pc' and g.folder_id     = p_project_id)
       or (p_system = 'pm' and g.pm_project_id = p_project_id))
     and can_access(g.owner_id)
   order by g.effective_from desc
   limit 1;
$function$;
