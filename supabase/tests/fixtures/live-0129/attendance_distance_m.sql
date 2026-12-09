-- LIVE body read 2026-12-03T08:41:12.856Z (read-only dump for 0129)
-- args: p_lat1 double precision, p_lng1 double precision, p_lat2 double precision, p_lng2 double precision
CREATE OR REPLACE FUNCTION public.attendance_distance_m(p_lat1 double precision, p_lng1 double precision, p_lat2 double precision, p_lng2 double precision)
 RETURNS double precision
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$
  select 2 * 6371000 * asin(
    sqrt(
      power(sin(radians(p_lat2 - p_lat1) / 2), 2) +
      cos(radians(p_lat1)) * cos(radians(p_lat2)) *
      power(sin(radians(p_lng2 - p_lng1) / 2), 2)
    )
  );
$function$;
