-- LIVE body read 2026-12-03T08:41:12.898Z (read-only dump for 0129)
-- args: p_owner uuid
CREATE OR REPLACE FUNCTION public.can_access(p_owner uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
AS $function$
  select auth.uid() is not null and (
    p_owner = auth.uid() or (is_staff() and p_owner = data_owner_id())
  )
$function$;
