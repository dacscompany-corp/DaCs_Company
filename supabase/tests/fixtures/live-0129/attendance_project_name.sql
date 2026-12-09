-- LIVE body read 2026-12-03T08:41:12.874Z (read-only dump for 0129)
-- args: p_system text, p_id uuid, p_owner uuid
CREATE OR REPLACE FUNCTION public.attendance_project_name(p_system text, p_id uuid, p_owner uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case p_system
    when 'pc' then (
      select f.name from folders f
       where f.id = p_id and f.owner_id = p_owner and f.parent_folder_id is null
    )
    when 'pm' then (
      select coalesce(nullif(btrim(c.project_name), ''), c.client_name)
        from construction_projects c
       where c.id = p_id
         and (c.owner_id is null or c.owner_id = p_owner)
         and coalesce(c.status, 'active') = 'active'
    )
  end;
$function$;
