-- LIVE body read 2026-12-03T08:41:12.878Z (read-only dump for 0129)
-- args: 
CREATE OR REPLACE FUNCTION public.attendance_projects_for_worker()
 RETURNS TABLE(project_system text, project_id uuid, project_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with cfg as (
    select coalesce(
      (select a.require_geofence from attendance_config a
        where a.owner_id = attendance_data_owner()),
      false
    ) as require_geofence
  )
  select 'pc'::text, f.id, f.name
    from folders f, cfg
   where f.owner_id = attendance_data_owner()
     and f.parent_folder_id is null
     and coalesce(btrim(f.name), '') <> ''
     and (not cfg.require_geofence or exists (
       select 1 from attendance_project_geofence g
        where g.project_system = 'pc' and g.folder_id = f.id
          and g.owner_id = f.owner_id and g.enabled
     ))
     and not exists (
       select 1 from attendance_project_config h
        where h.project_system = 'pc' and h.folder_id = f.id
          and h.owner_id = f.owner_id and not h.attendance_enabled
     )
  union all
  select 'pm'::text, c.id, coalesce(nullif(btrim(c.project_name), ''), c.client_name)
    from construction_projects c, cfg
   where (c.owner_id is null or c.owner_id = attendance_data_owner())
     and coalesce(c.status, 'active') = 'active'
     and coalesce(nullif(btrim(c.project_name), ''), c.client_name) is not null
     and (not cfg.require_geofence or exists (
       select 1 from attendance_project_geofence g
        where g.project_system = 'pm' and g.pm_project_id = c.id
          and g.owner_id = attendance_data_owner() and g.enabled
     ))
     and not exists (
       select 1 from attendance_project_config h
        where h.project_system = 'pm' and h.pm_project_id = c.id
          and h.owner_id = attendance_data_owner() and not h.attendance_enabled
     )
  order by 3;
$function$;
