-- LIVE body read 2026-12-03T08:41:12.888Z (read-only dump for 0129)
-- args: p_project_system text, p_project_id uuid, p_captured_at timestamp with time zone, p_photo_path text, p_event_id uuid, p_description text, p_lat double precision, p_lng double precision, p_accuracy_m double precision, p_was_offline boolean, p_is_mock boolean, p_permission_denied boolean, p_trusted_at timestamp with time zone
CREATE OR REPLACE FUNCTION public.attendance_time_in(p_project_system text, p_project_id uuid, p_captured_at timestamp with time zone, p_photo_path text, p_event_id uuid, p_description text DEFAULT NULL::text, p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision, p_accuracy_m double precision DEFAULT NULL::double precision, p_was_offline boolean DEFAULT false, p_is_mock boolean DEFAULT false, p_permission_denied boolean DEFAULT false, p_trusted_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS attendance_records
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid     uuid := auth.uid();
  v_prof    record;
  v_owner   uuid;
  v_date    date;
  v_name    text;
  v_row     attendance_records;
  v_loc     record;
  v_req     boolean;
  v_trusted timestamptz;   -- 0078
  v_offline boolean;       -- 0078
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;
  if p_event_id is null then
    raise exception 'EVENT_ID_REQUIRED' using errcode = 'P0001';
  end if;
  if coalesce(p_project_system, '') not in ('pc', 'pm') then
    raise exception 'PROJECT_SYSTEM_INVALID' using errcode = 'P0001';
  end if;

  select * into v_row from attendance_records where timein_event_id = p_event_id;
  if found then
    if v_row.worker_id <> v_uid then
      raise exception 'EVENT_ID_CONFLICT' using errcode = 'P0001';
    end if;
    return v_row;
  end if;

  select p.id,
         p.role,
         p.owner_id,
         p.display_name,
         p.position                    as job_position,
         coalesce(p.status,'active')   as status
    into v_prof
    from profiles p where p.id = v_uid;

  if not found or coalesce(v_prof.role,'') not in ('worker','teamLeader') then
    raise exception 'NOT_A_WORKER' using errcode = 'P0001';
  end if;
  if v_prof.status <> 'active' then
    raise exception 'ACCOUNT_INACTIVE' using errcode = 'P0001';
  end if;
  if v_prof.owner_id is null then
    raise exception 'NO_OWNER_ASSIGNED' using errcode = 'P0001';
  end if;
  v_owner := v_prof.owner_id;

  if p_captured_at > now() + interval '2 minutes' then
    raise exception 'CAPTURED_IN_FUTURE' using errcode = 'P0001';
  end if;

  v_name := attendance_project_name(p_project_system, p_project_id, v_owner);
  if v_name is null then
    raise exception 'PROJECT_UNAVAILABLE' using errcode = 'P0001';
  end if;

  v_date := (p_captured_at at time zone 'Asia/Manila')::date;

  if exists (
    select 1 from attendance_records
     where worker_id = v_uid and work_date = v_date and session_seq = 1
  ) then
    raise exception 'ALREADY_TIMED_IN' using errcode = 'P0001';
  end if;

  v_req := coalesce(
    (select a.require_geofence from attendance_config a where a.owner_id = v_owner),
    false
  );

  select * into v_loc from attendance_check_location(
    p_project_system, p_project_id, v_owner, p_captured_at,
    p_lat, p_lng, p_accuracy_m, p_is_mock, p_permission_denied
  );

  -- 0078: offline softens the fence only when it is TRUE -- the capture is
  -- more than 3 minutes old by the best clock we have.
  v_trusted := attendance_sane_trusted_at(p_trusted_at);
  v_offline := coalesce(p_was_offline, false)
               and coalesce(v_trusted, p_captured_at) < now() - interval '3 minutes';

  if attendance_location_refuses(v_loc.status, v_offline, v_req) then
    raise exception '%', upper(v_loc.status) using errcode = 'P0001';
  end if;

  insert into attendance_records (
    owner_id, worker_id, worker_name, worker_position,
    work_date, session_seq, status,
    timein_project_system, timein_folder_id, timein_pm_project_id,
    timein_project_name, timein_at, timein_photo_path,
    timein_description, timein_lat, timein_lng, timein_accuracy_m,
    timein_event_id, timein_was_offline, timein_received_at,
    timein_location_status, timein_distance_m, timein_is_mock,
    timein_geofence_lat, timein_geofence_lng, timein_geofence_radius_m,
    timein_trusted_at, timein_app_version                   -- 0078
  ) values (
    v_owner, v_uid, v_prof.display_name, v_prof.job_position,
    v_date, 1, 'working',
    p_project_system,
    case when p_project_system = 'pc' then p_project_id end,
    case when p_project_system = 'pm' then p_project_id end,
    v_name, p_captured_at, p_photo_path,
    nullif(btrim(coalesce(p_description,'')), ''), p_lat, p_lng, p_accuracy_m,
    p_event_id, coalesce(p_was_offline,false), now(),
    v_loc.status, v_loc.distance_m, coalesce(p_is_mock,false),
    v_loc.fence_lat, v_loc.fence_lng, v_loc.fence_radius_m,
    v_trusted, nullif(attendance_request_app_version(), 0)  -- 0078
  )
  returning * into v_row;

  return v_row;
end $function$;
