-- LIVE body read 2026-12-03T08:41:12.844Z (read-only dump for 0129)
-- args: p_position text, p_duties text, p_active boolean
CREATE OR REPLACE FUNCTION public.att_duty_save(p_position text, p_duties text, p_active boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner uuid := att_report_owner();
  v_pos   text := att_position_trade(p_position);
  v_txt   text := btrim(coalesce(p_duties, ''));
  v_row   att_position_duties%rowtype;
begin
  if char_length(v_pos) < 1 or char_length(v_pos) > 80 then
    raise exception 'DUTY_POSITION_INVALID' using errcode = 'P0001';
  end if;
  if char_length(v_txt) < 1 or char_length(v_txt) > 2000 then
    raise exception 'DUTY_TEXT_INVALID' using errcode = 'P0001';
  end if;
  insert into att_position_duties (owner_id, position, duties, active, updated_by, updated_at)
  values (v_owner, v_pos, v_txt, coalesce(p_active, true), auth.uid(), now())
  on conflict (owner_id, lower(position)) do update
     set duties = excluded.duties, active = excluded.active,
         updated_by = auth.uid(), updated_at = now()
  returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'position', v_row.position, 'duties', v_row.duties,
                            'active', v_row.active, 'updated_at', v_row.updated_at);
end $function$;
