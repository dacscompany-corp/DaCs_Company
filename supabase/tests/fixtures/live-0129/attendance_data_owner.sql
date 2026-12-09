-- LIVE body read 2026-12-03T08:41:12.855Z (read-only dump for 0129)
-- args: 
CREATE OR REPLACE FUNCTION public.attendance_data_owner()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(owner_id, id) from profiles where id = auth.uid()
$function$;
