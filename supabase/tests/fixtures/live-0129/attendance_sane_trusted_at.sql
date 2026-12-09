-- LIVE body read 2026-12-03T08:41:12.881Z (read-only dump for 0129)
-- args: p_trusted_at timestamp with time zone
CREATE OR REPLACE FUNCTION public.attendance_sane_trusted_at(p_trusted_at timestamp with time zone)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE
AS $function$
  select case
    when p_trusted_at is null then null
    when p_trusted_at > now() + interval '2 minutes' then null
    when p_trusted_at < now() - interval '30 days' then null
    else p_trusted_at
  end;
$function$;
