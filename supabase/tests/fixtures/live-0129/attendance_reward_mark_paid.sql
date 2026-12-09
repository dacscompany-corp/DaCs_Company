-- LIVE body read 2026-12-03T08:41:12.881Z (read-only dump for 0129)
-- args: p_reward_id uuid, p_paid boolean
CREATE OR REPLACE FUNCTION public.attendance_reward_mark_paid(p_reward_id uuid, p_paid boolean DEFAULT true)
 RETURNS attendance_weekly_rewards
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_row attendance_weekly_rewards;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;

  select * into v_row from attendance_weekly_rewards where id = p_reward_id for update;

  if not found or not can_access(v_row.owner_id) then
    raise exception 'REWARD_NOT_FOUND' using errcode = 'P0001';
  end if;

  if not (is_owner() or is_staff()) then
    raise exception 'NOT_ADMIN' using errcode = 'P0001';
  end if;

  -- Nothing was owed, so nothing can be paid. Without this the flag
  -- could be set on a disqualified week and the export would ask
  -- payroll for ₱0.
  if p_paid and v_row.status <> 'qualified' then
    raise exception 'NOT_QUALIFIED' using errcode = 'P0001';
  end if;

  update attendance_weekly_rewards
     set paid    = p_paid,
         paid_at = case when p_paid then now() else null end,
         paid_by = case when p_paid then auth.uid() else null end
   where id = v_row.id
  returning * into v_row;

  return v_row;
end $function$;
