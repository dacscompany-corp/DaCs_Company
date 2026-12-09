-- LIVE body read 2026-12-03T08:41:12.853Z (read-only dump for 0129)
-- args: p_system text, p_id uuid, p_owner uuid, p_at timestamp with time zone, p_lat double precision, p_lng double precision, p_accuracy_m double precision, p_is_mock boolean, p_permission_denied boolean
CREATE OR REPLACE FUNCTION public.attendance_check_location(p_system text, p_id uuid, p_owner uuid, p_at timestamp with time zone, p_lat double precision, p_lng double precision, p_accuracy_m double precision, p_is_mock boolean, p_permission_denied boolean)
 RETURNS TABLE(status text, distance_m double precision, fence_lat double precision, fence_lng double precision, fence_radius_m numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_min   numeric;
  v_fence attendance_project_geofence;
  v_dist  double precision;
  v_stat  text;
begin
  v_min := coalesce(
    (select a.min_accuracy_m from attendance_config a where a.owner_id = p_owner),
    50
  );

  v_fence := attendance_geofence_at(p_system, p_id, p_owner, p_at);

  -- `v_fence IS NULL` would be wrong here: for a composite it is true
  -- only when EVERY field is null. id is NOT NULL in the table, so it is
  -- the unambiguous test for "no row".
  if v_fence.id is not null and p_lat is not null and p_lng is not null then
    v_dist := attendance_distance_m(v_fence.latitude, v_fence.longitude, p_lat, p_lng);
  end if;

  v_stat := case
    when coalesce(p_permission_denied, false) then 'permission_denied'
    when coalesce(p_is_mock, false)           then 'mock_location'
    when p_lat is null or p_lng is null       then 'location_unavailable'
    when p_accuracy_m is null or p_accuracy_m > v_min then 'low_accuracy'
    when v_fence.id is null or not v_fence.enabled    then 'project_geofence_unavailable'
    when v_dist > v_fence.radius_m            then 'outside_radius'
    else 'verified'
  end;

  return query select
    v_stat,
    v_dist,
    v_fence.latitude,
    v_fence.longitude,
    v_fence.radius_m;
end $function$;
