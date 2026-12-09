-- LIVE body read 2026-12-03T08:41:12.884Z (read-only dump for 0129)
-- args: p_system text, p_project_id uuid
CREATE OR REPLACE FUNCTION public.attendance_schedule_owner(p_system text, p_project_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner uuid;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;

  if not (is_owner() or is_staff()) then
    raise exception 'NOT_ADMIN' using errcode = 'P0001';
  end if;

  if coalesce(p_system, '') not in ('pc', 'pm') then
    raise exception 'PROJECT_SYSTEM_INVALID' using errcode = 'P0001';
  end if;

  v_owner := data_owner_id();

  -- The project must actually belong to this tenant. Without this an
  -- admin could attach a schedule to another company's project id.
  if attendance_project_name(p_system, p_project_id, v_owner) is null then
    raise exception 'PROJECT_UNAVAILABLE' using errcode = 'P0001';
  end if;

  return v_owner;
end $function$;
