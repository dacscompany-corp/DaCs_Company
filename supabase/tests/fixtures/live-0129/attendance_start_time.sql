-- LIVE body read 2026-12-03T08:41:12.886Z (read-only dump for 0129)
-- args: p_system text, p_id uuid, p_owner uuid
CREATE OR REPLACE FUNCTION public.attendance_start_time(p_system text, p_id uuid, p_owner uuid)
 RETURNS time without time zone
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(
    (
      select c.start_time_override
        from attendance_project_config c
       where c.owner_id = p_owner
         and c.project_system = p_system
         and ((p_system = 'pc' and c.folder_id     = p_id)
           or (p_system = 'pm' and c.pm_project_id = p_id))
    ),
    (select a.default_start_time from attendance_config a where a.owner_id = p_owner),
    '09:00'::time
  );
$function$;
