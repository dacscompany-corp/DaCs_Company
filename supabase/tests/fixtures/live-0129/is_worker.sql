-- LIVE body read 2026-12-03T08:41:12.907Z (read-only dump for 0129)
-- args: 
CREATE OR REPLACE FUNCTION public.is_worker()
 RETURNS boolean
 LANGUAGE sql
 STABLE
AS $function$ select auth_role() in ('worker','teamLeader') $function$;
