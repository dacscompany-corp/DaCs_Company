-- LIVE body read 2026-12-03T08:41:12.847Z (read-only dump for 0129)
-- args: 
CREATE OR REPLACE FUNCTION public.att_report_owner()
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null or not pr_is_office() then
    raise exception 'NOT_OFFICE' using errcode = 'P0001';
  end if;
  -- CASE, not OR: Postgres does not promise OR short-circuit order, and
  -- jsonb_array_length() raises on a value that is not an array.
  if not coalesce((select case when jsonb_typeof(p.allowed_modules) = 'array'
                               then (jsonb_array_length(p.allowed_modules) = 0
                                     or p.allowed_modules ? 'attendance')
                               else true end
                     from profiles p where p.id = auth.uid()), false) then
    raise exception 'NO_ATTENDANCE_ACCESS' using errcode = 'P0001';
  end if;
  return data_owner_id();
end $function$;
