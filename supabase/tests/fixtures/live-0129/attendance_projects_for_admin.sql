-- LIVE body read 2026-12-03T08:41:12.877Z (read-only dump for 0129)
-- args: 
CREATE OR REPLACE FUNCTION public.attendance_projects_for_admin()
 RETURNS TABLE(project_system text, project_id uuid, project_name text, hidden boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner uuid;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;
  if not (is_owner() or is_staff()) then
    raise exception 'NOT_ADMIN' using errcode = 'P0001';
  end if;

  -- data_owner_id(), not attendance_data_owner(): this is an admin
  -- function and wants the ordinary tenancy rule (0070 makes the same
  -- choice for the schedule writers).
  v_owner := data_owner_id();

  return query
    select 'pc'::text, f.id, f.name::text,
           exists (
             select 1 from attendance_project_config h
              where h.project_system = 'pc' and h.folder_id = f.id
                and h.owner_id = v_owner and not h.attendance_enabled
           )
      from folders f
     where f.owner_id = v_owner
       and f.parent_folder_id is null
       and coalesce(btrim(f.name), '') <> ''
    union all
    select 'pm'::text, c.id,
           coalesce(nullif(btrim(c.project_name), ''), c.client_name)::text,
           exists (
             select 1 from attendance_project_config h
              where h.project_system = 'pm' and h.pm_project_id = c.id
                and h.owner_id = v_owner and not h.attendance_enabled
           )
      from construction_projects c
     where (c.owner_id is null or c.owner_id = v_owner)
       and coalesce(c.status, 'active') = 'active'
       and coalesce(nullif(btrim(c.project_name), ''), c.client_name) is not null
     order by 3;
end $function$;
