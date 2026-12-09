-- LIVE body read 2026-12-03T08:41:12.879Z (read-only dump for 0129)
-- args: 
CREATE OR REPLACE FUNCTION public.attendance_request_app_version()
 RETURNS integer
 LANGUAGE plpgsql
 STABLE
AS $function$
declare
  v_headers json;
  v_raw     text;
begin
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    return 0;
  end;
  v_raw := v_headers ->> 'x-dacs-app-version';
  if v_raw is null or v_raw !~ '^[0-9]{1,9}$' then
    return 0;
  end if;
  return v_raw::integer;
end;
$function$;
