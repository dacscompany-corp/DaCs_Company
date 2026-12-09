-- LIVE body read 2026-12-03T08:41:12.862Z (read-only dump for 0129)
-- args: p_system text, p_id uuid, p_owner uuid, p_date date
CREATE OR REPLACE FUNCTION public.attendance_is_required_day(p_system text, p_id uuid, p_owner uuid, p_date date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    -- Mon–Fri only.
    extract(isodow from p_date) between 1 and 5
    -- Within the site's standing working pattern. No config row means
    -- the default Mon–Fri, so an unconfigured project behaves sensibly
    -- rather than making every day non-required.
    and coalesce(
      (
        select extract(isodow from p_date)::smallint = any (c.working_days)
          from attendance_project_config c
         where c.owner_id = p_owner
           and c.project_system = p_system
           and ((p_system = 'pc' and c.folder_id     = p_id)
             or (p_system = 'pm' and c.pm_project_id = p_id))
      ),
      true
    )
    -- And not explicitly closed.
    and not exists (
      select 1
        from attendance_project_closure x
       where x.owner_id = p_owner
         and x.project_system = p_system
         and ((p_system = 'pc' and x.folder_id     = p_id)
           or (p_system = 'pm' and x.pm_project_id = p_id))
         and x.closed_on = p_date
    );
$function$;
