-- LIVE body read 2026-12-03T08:41:12.892Z (read-only dump for 0129)
-- args: p_trusted_at timestamp with time zone, p_captured_at timestamp with time zone, p_received_at timestamp with time zone, p_app_version integer
CREATE OR REPLACE FUNCTION public.attendance_vouched_time(p_trusted_at timestamp with time zone, p_captured_at timestamp with time zone, p_received_at timestamp with time zone, p_app_version integer)
 RETURNS timestamp with time zone
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$
  select case
    when p_trusted_at is not null then p_trusted_at
    -- A build that cannot take the reading is judged as before 0078.
    -- 3 is the first versionCode that sends p_trusted_at.
    when coalesce(p_app_version, 0) < 3 then p_captured_at
    when p_received_at is not null and p_captured_at is not null
         and p_received_at - p_captured_at <= interval '3 minutes' then p_captured_at
    else null
  end;
$function$;
