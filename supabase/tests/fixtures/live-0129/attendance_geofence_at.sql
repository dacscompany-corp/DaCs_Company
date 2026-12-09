-- LIVE body read 2026-12-03T08:41:12.859Z (read-only dump for 0129)
-- args: p_system text, p_id uuid, p_owner uuid, p_at timestamp with time zone
CREATE OR REPLACE FUNCTION public.attendance_geofence_at(p_system text, p_id uuid, p_owner uuid, p_at timestamp with time zone)
 RETURNS attendance_project_geofence
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select g.*
    from attendance_project_geofence g
   where g.owner_id = p_owner
     and g.project_system = p_system
     and ((p_system = 'pc' and g.folder_id     = p_id)
       or (p_system = 'pm' and g.pm_project_id = p_id))
     and g.effective_from <= p_at
   order by g.effective_from desc
   limit 1;
$function$;
