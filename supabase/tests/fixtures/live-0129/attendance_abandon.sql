-- LIVE body read 2026-12-03T08:41:12.852Z (read-only dump for 0129)
-- args: p_record_id uuid, p_note text
CREATE OR REPLACE FUNCTION public.attendance_abandon(p_record_id uuid, p_note text DEFAULT NULL::text)
 RETURNS attendance_records
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid   uuid := auth.uid();
  v_today date;
  v_row   attendance_records;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;

  -- Owner or staff only. Workers hold a select policy on their own
  -- records and must not be able to close their own open day.
  if not (is_owner() or is_staff()) then
    raise exception 'NOT_ADMIN' using errcode = 'P0001';
  end if;

  select * into v_row
    from attendance_records
   where id = p_record_id
     for update;

  -- can_access is checked AFTER the row is found, and the same error
  -- is raised either way: telling a caller "that record exists but
  -- belongs to another tenant" is a fact they have no use for.
  if not found or not can_access(v_row.owner_id) then
    raise exception 'RECORD_NOT_FOUND' using errcode = 'P0001';
  end if;

  -- 'complete' has a real Time Out; 'abandoned' is already closed.
  -- Neither is a forgotten Time Out, and overwriting one would destroy
  -- either a captured event or an existing trail.
  if v_row.status <> 'working' then
    raise exception 'NOT_OPEN' using errcode = 'P0001';
  end if;

  -- A record still open on TODAY's date is far more likely a worker
  -- who is on site right now than one who forgot. Closing it would
  -- delete a live day's Time Out before it happens — and the worker's
  -- app would then get NOT_TIMED_IN when they try, because
  -- attendance_time_out only closes rows on status 'working'.
  --
  -- Manila, not UTC: work_date is a Manila date key (0050 §8), and
  -- comparing it against a UTC "today" would free up today's records
  -- for closing from 08:00 local (see CLAUDE.md).
  v_today := (now() at time zone 'Asia/Manila')::date;
  if v_row.work_date >= v_today then
    raise exception 'STILL_TODAY' using errcode = 'P0001';
  end if;

  update attendance_records
     set status         = 'abandoned',
         abandoned_by   = v_uid,
         abandoned_at   = now(),
         abandoned_note = nullif(btrim(coalesce(p_note, '')), '')
         -- total_minutes and timeout_at are NOT set, and that is the
         -- whole point: nobody knows when this worker left, so the
         -- record never says.
   where id = v_row.id
  returning * into v_row;

  return v_row;
end $function$;
