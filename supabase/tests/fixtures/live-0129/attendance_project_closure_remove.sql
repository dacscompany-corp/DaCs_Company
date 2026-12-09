-- LIVE body read 2026-12-03T08:41:12.866Z (read-only dump for 0129)
-- args: p_closure_id uuid
CREATE OR REPLACE FUNCTION public.attendance_project_closure_remove(p_closure_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_row attendance_project_closure;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;
  if not (is_owner() or is_staff()) then
    raise exception 'NOT_ADMIN' using errcode = 'P0001';
  end if;

  select * into v_row from attendance_project_closure where id = p_closure_id;

  -- Not found and belongs-to-someone-else answer identically: telling a
  -- caller a row exists in another tenant is a fact they have no use for.
  -- 0061 makes the same choice.
  if not found or not can_access(v_row.owner_id) then
    raise exception 'CLOSURE_NOT_FOUND' using errcode = 'P0001';
  end if;

  delete from attendance_project_closure where id = p_closure_id;
  return true;
end $function$;
