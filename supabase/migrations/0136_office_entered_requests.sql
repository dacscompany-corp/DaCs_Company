-- ════════════════════════════════════════════════════════════════════
-- 0136 · OFFICE-ENTERED REQUESTS — the office types in a worker's request
--
-- Spec: docs/superpowers/specs/2026-12-14-office-entered-requests-design.md
-- Plan: docs/superpowers/plans/2026-12-14-office-entered-requests.md
--
-- Some workers post what they need in the Messenger group chat instead of
-- sending it from DAC'S WorkMate. The owner or active staff (pr_is_office())
-- now type it in for them. It is saved as an ORDINARY request in the
-- WORKER's name (requester_id = the worker), so it reaches the Queue, the
-- Shopping list, Purchasing, Still to buy, Materials Quotation, the worker's
-- My requests and Work Readiness's scope pick exactly like a phone request.
--
-- WHO TYPED IT. pr_requests.entered_by = the office account, set here once
-- and never changed (null = sent from the phone). The 'submitted' event's
-- actor is that office account, with entered_for / entered_for_name.
--
-- THE PHONE'S SAVE STEP IS UNTOUCHED. pr_submit_request (0090) is the live
-- path for every worker request and is not redefined here. The office's
-- step runs the same line checks; it ignores the phone-only fields (Request
-- Again links, intended member).
--
-- PROJECT. Any named, not completed Project Control project of this company
-- (and its own named, not completed Additional Works). The phone's "open to
-- workers" gate (Allow requests / today's Time In list) decides what a
-- worker can pick, not what the office can enter (owner, 14 Dec 2026).
--
-- RETRY-SAFE like the phone: the first answer to (office account, op id) is
-- stored in pr_ops and returned on a retry, so a double click or a resend
-- after a timeout never makes two requests.
--
-- NO MONEY. Requests hold no price, amount or cost (0085); nothing here
-- feeds Spent / Earned / Profit.
-- ════════════════════════════════════════════════════════════════════

-- ════ 1. Who typed it ═══════════════════════════════════════════════

alter table pr_requests add column if not exists entered_by uuid references profiles(id);

-- ════ 2. The office's save step ═════════════════════════════════════

create or replace function pr_office_submit_request(p_op uuid, p_worker uuid, p_request jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
  v_prev jsonb;
  v_owner uuid;
  v_folder uuid;
  v_work uuid;
  v_team uuid;
  v_batch uuid;
  v_req uuid;
  v_line jsonb;
  v_line_id uuid;
  v_pos int := 0;
  v_kind text;
  v_qty numeric;
  v_urgent boolean;
  v_item uuid;
  v_needed_by date;
  v_result jsonb;
begin
  if not pr_is_office() then
    raise exception 'OFFICE_ONLY' using errcode = 'P0001';
  end if;
  if p_op is null or p_request is null then
    raise exception 'BAD_OPERATION' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtext('pr_op:' || v_uid::text || ':' || p_op::text));
  select o.result into v_prev from pr_ops o where o.actor_id = v_uid and o.op_id = p_op;
  if found then
    return v_prev;
  end if;

  v_owner := data_owner_id();

  -- The worker who sent it: pr_office_people()'s own rule.
  if p_worker is null or not exists (
       select 1 from profiles p
        where p.id = p_worker
          and p.role in ('worker', 'teamLeader')
          and coalesce(p.status, 'active') = 'active'
          and coalesce(p.owner_id, p.id) = v_owner) then
    raise exception 'NOT_A_WORKER' using errcode = 'P0001';
  end if;

  begin
    v_folder := (p_request ->> 'folder_id')::uuid;
    v_work := coalesce(nullif(p_request ->> 'work_id', '')::uuid, v_folder);
  exception when invalid_text_representation then
    raise exception 'DESTINATION_CLOSED' using errcode = 'P0001';
  end;
  if v_folder is null
     or not exists (select 1 from folders f
                     where f.id = v_folder and f.owner_id = v_owner and f.parent_folder_id is null
                       and f.completed_at is null and coalesce(btrim(f.name), '') <> '')
     or not (v_work = v_folder
             or exists (select 1 from folders c
                         where c.id = v_work and c.parent_folder_id = v_folder
                           and c.completed_at is null and coalesce(btrim(c.name), '') <> '')) then
    raise exception 'DESTINATION_CLOSED' using errcode = 'P0001';
  end if;

  begin
    v_team := nullif(p_request ->> 'team_id', '')::uuid;
  exception when invalid_text_representation then
    raise exception 'NOT_IN_TEAM' using errcode = 'P0001';
  end;
  if v_team is not null and not (
       pr_is_current_member(v_team, p_worker)
       and exists (select 1 from pr_teams t where t.id = v_team and t.owner_id = v_owner)) then
    raise exception 'NOT_IN_TEAM' using errcode = 'P0001';
  end if;

  if jsonb_typeof(p_request -> 'lines') is distinct from 'array' or jsonb_array_length(p_request -> 'lines') = 0 then
    raise exception 'NO_LINES' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_request -> 'lines') > 100 then
    raise exception 'TOO_MANY_LINES' using errcode = 'P0001';
  end if;

  v_batch := pr_batch_for(v_owner, v_now);

  insert into pr_requests (owner_id, requester_id, entered_by, team_id, folder_id, work_folder_id, client_op_id, drafted_at, received_at, note)
  values (v_owner, p_worker, v_uid, v_team, v_folder, v_work, p_op, null, v_now, coalesce(p_request ->> 'note', ''))
  returning id into v_req;

  -- The phone's line checks (0090), word for word.
  for v_line in select value from jsonb_array_elements(p_request -> 'lines') loop
    v_kind := v_line ->> 'kind';
    if v_kind is null or v_kind not in ('material', 'tool')
       or coalesce(btrim(v_line ->> 'description'), '') = ''
       or coalesce(btrim(v_line ->> 'unit'), '') = '' then
      raise exception 'BAD_LINE' using errcode = 'P0001';
    end if;

    begin
      v_qty := (v_line ->> 'quantity')::numeric;
    exception when others then
      v_qty := null;
    end;
    if v_qty is null or v_qty <= 0 or v_qty > 1000000 or v_qty <> round(v_qty, 3) then
      raise exception 'BAD_QUANTITY' using errcode = 'P0001';
    end if;

    begin
      v_urgent := coalesce((v_line ->> 'urgent')::boolean, false);
      v_needed_by := nullif(v_line ->> 'needed_by', '')::date;
      v_item := nullif(v_line ->> 'catalog_item_id', '')::uuid;
    exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
      raise exception 'BAD_LINE' using errcode = 'P0001';
    end;

    if v_urgent and (coalesce(btrim(v_line ->> 'urgent_reason'), '') = '' or v_needed_by is null) then
      raise exception 'URGENT_NEEDS_REASON' using errcode = 'P0001';
    end if;
    if v_item is not null and not exists (
         select 1 from pr_catalog_items c
          where c.id = v_item and c.owner_id = v_owner and c.active and c.kind = v_kind) then
      raise exception 'BAD_CATALOG_ITEM' using errcode = 'P0001';
    end if;

    insert into pr_lines (owner_id, request_id, position, kind, catalog_item_id, description, spec, unit, category,
                          urgent, urgent_reason, needed_by, notes)
    values (v_owner, v_req, v_pos, v_kind, v_item, btrim(v_line ->> 'description'), coalesce(btrim(v_line ->> 'spec'), ''),
            btrim(v_line ->> 'unit'), coalesce(btrim(v_line ->> 'category'), ''), v_urgent,
            case when v_urgent then btrim(v_line ->> 'urgent_reason') end, v_needed_by, coalesce(v_line ->> 'notes', ''))
    returning id into v_line_id;

    insert into pr_line_portions (owner_id, line_id, batch_id, quantity) values (v_owner, v_line_id, v_batch, v_qty);
    v_pos := v_pos + 1;
  end loop;

  insert into pr_events (owner_id, request_id, actor_id, kind, detail)
  values (v_owner, v_req, v_uid, 'submitted',
          jsonb_build_object('lines', v_pos, 'batch_id', v_batch,
                             'entered_for', p_worker, 'entered_for_name', pr_person_name(p_worker)));

  select jsonb_build_object(
           'request_id', v_req, 'received_at', v_now, 'batch_id', b.id,
           'cutoff_at', b.cutoff_at, 'purchase_on', b.purchase_on, 'delivery_on', b.delivery_on,
           'line_ids', (select jsonb_agg(l.id order by l.position) from pr_lines l where l.request_id = v_req))
    into v_result
    from pr_batches b where b.id = v_batch;

  insert into pr_ops (op_id, actor_id, kind, result) values (p_op, v_uid, 'office_submit', v_result);
  return v_result;
end;
$$;

-- ════ 3. One request as the office sees it ══════════════════════════
-- 0090's pr_request_doc copied unchanged, plus one key: entered_by_name
-- (tests/office-entry.test.js S9 checks that nothing else differs).

create or replace function pr_request_doc(p_request uuid, p_full boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', r.id, 'status', r.status, 'received_at', r.received_at, 'drafted_at', r.drafted_at,
    'note', r.note, 'cancelled_at', r.cancelled_at,
    'requester_id', r.requester_id, 'requester_name', pr_person_name(r.requester_id),
    'entered_by_name', case when r.entered_by is null then null else pr_person_name(r.entered_by) end,
    'project_id', r.folder_id, 'project_name', f.name,
    'work_id', r.work_folder_id,
    'work_name', case when r.work_folder_id = r.folder_id then 'Main Contract' else w.name end,
    'team_id', r.team_id, 'team_name', t.name,
    'lines', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', l.id, 'position', l.position, 'kind', l.kind, 'description', l.description,
               'spec', l.spec, 'unit', l.unit, 'category', l.category,
               'catalog_item_id', l.catalog_item_id, 'catalog_name', c.name, 'catalog_spec', c.spec, 'catalog_unit', c.unit,
               'ref_kind', l.ref_kind, 'ref_id', l.ref_id,
               'ref_label', case when l.ref_kind is null then null else pr_ref_label(l.ref_kind, l.ref_id) end,
               'intended_member_id', l.intended_member_id,
               'intended_member_name', case when l.intended_member_id is null then null else pr_person_name(l.intended_member_id) end,
               'urgent', l.urgent, 'urgent_reason', l.urgent_reason, 'needed_by', l.needed_by, 'notes', l.notes,
               'status', l.status, 'version', l.version, 'has_conflict', l.has_conflict,
               'needed', (select coalesce(sum(p.quantity - p.pending_reduction), 0) from pr_line_portions p where p.line_id = l.id),
               'portions', (
                 select coalesce(jsonb_agg(jsonb_build_object(
                          'id', p.id, 'batch_id', p.batch_id, 'quantity', p.quantity,
                          'pending_reduction', p.pending_reduction,
                          'arranged', p.arranged_at is not null, 'arranged_at', p.arranged_at,
                          'arranged_by_name', case when p.arranged_by is null then null else pr_person_name(p.arranged_by) end,
                          'cutoff_at', b.cutoff_at, 'purchase_on', b.purchase_on, 'delivery_on', b.delivery_on)
                        order by b.cutoff_at, p.created_at), '[]'::jsonb)
                   from pr_line_portions p join pr_batches b on b.id = p.batch_id
                  where p.line_id = l.id),
               'open_conflicts', (
                 select coalesce(jsonb_agg(jsonb_build_object(
                          'id', k.id, 'proposed_quantity', k.proposed_quantity, 'current_quantity', k.current_quantity,
                          'base_version', k.base_version, 'current_version', k.current_version,
                          'created_at', k.created_at, 'proposed_by_name', pr_person_name(k.proposed_by))
                        order by k.created_at), '[]'::jsonb)
                   from pr_line_conflicts k
                  where k.line_id = l.id and k.resolved_at is null))
             order by l.position), '[]'::jsonb)
        from pr_lines l
        left join pr_catalog_items c on c.id = l.catalog_item_id
       where l.request_id = r.id),
    'photos', (
      select coalesce(jsonb_agg(jsonb_build_object('id', ph.id, 'line_id', ph.line_id, 'path', ph.storage_path)
                       order by ph.created_at), '[]'::jsonb)
        from pr_photos ph where ph.request_id = r.id),
    'events', case when p_full then (
      select coalesce(jsonb_agg(jsonb_build_object(
               'kind', e.kind, 'detail', e.detail, 'line_id', e.line_id,
               'actor_name', pr_person_name(e.actor_id), 'created_at', e.created_at)
             order by e.created_at, e.id), '[]'::jsonb)
        from pr_events e where e.request_id = r.id) end)
  from pr_requests r
  join folders f on f.id = r.folder_id
  join folders w on w.id = r.work_folder_id
  left join pr_teams t on t.id = r.team_id
  where r.id = p_request
$$;

-- ════ 4. Permissions ════════════════════════════════════════════════

revoke all on function pr_office_submit_request(uuid, uuid, jsonb) from public, anon;
grant execute on function pr_office_submit_request(uuid, uuid, jsonb) to authenticated;
revoke all on function pr_request_doc(uuid, boolean) from public, anon, authenticated;
