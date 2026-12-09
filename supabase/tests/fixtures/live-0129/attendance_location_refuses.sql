-- LIVE body read 2026-12-03T08:41:12.863Z (read-only dump for 0129)
-- args: p_status text, p_was_offline boolean, p_require_geofence boolean
CREATE OR REPLACE FUNCTION public.attendance_location_refuses(p_status text, p_was_offline boolean, p_require_geofence boolean)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$
  select case p_status
    -- Never accidental, and the app blocks both locally. One arriving
    -- here means a client that did not.
    when 'mock_location'     then true
    when 'permission_denied' then true

    -- Known to be elsewhere. Refused live; kept and flagged when the
    -- device already told the worker it saved.
    when 'outside_radius'    then not coalesce(p_was_offline, false)

    -- An admin has not configured the site. Only refusable once
    -- geofences are required at all -- and still not on a queued record,
    -- for the same reason as above: the fence may have been removed
    -- after the worker captured against it.
    when 'project_geofence_unavailable'
      then coalesce(p_require_geofence, false) and not coalesce(p_was_offline, false)

    -- 'verified', 'low_accuracy', 'location_unavailable': either fine,
    -- or we cannot tell. Never a refusal.
    else false
  end;
$function$;
