-- ════════════════════════════════════════════════════════════════════
-- 0132 · SITE DAILY REPORT EMAIL: WHO GETS IT, AND THE GMAIL STATUS
--
-- Design: docs/superpowers/specs/2026-12-08-site-report-email-recipients-design.md
-- Builds on 0130 and 0131 (apply both first). Idempotent: safe to re-run.
--
-- The main owner types up to 5 addresses on Daily Reports › Supervisors, and
-- every report PDF goes to them (Gmail, dacsapplication@gmail.com, sends it;
-- each address in Bcc). Owner, 8 Dec 2026.
--   · sr_settings.email_to: null = never saved, so the company inbox
--     (dacsapplication@gmail.com) gets it, as 0131 did; an empty list = paused.
--   · The list is read when each email goes out (sr_email_item carries it).
--   · A report taken while the list is empty is marked "not emailed: no
--     address" (skipped_at) and is never sent later.
--   · sr_email_runs: one row; the Edge Function says on every run whether
--     Gmail is set up, so the card can say "Gmail not set up yet".
--   · sr_set_email_to / sr_get_email_setup: main owner only (the office card).
-- sr_email_item and sr_email_claim are 0131's with only that changed.
--
-- OUTSIDE THE MONEY MODEL, like 0130/0131: addresses and times only. The new
-- table is closed (RLS on, no policy, no grant); sr_email_seen runs for the
-- service role only. The Gmail app password is never stored here.
-- ════════════════════════════════════════════════════════════════════

alter table sr_settings add column if not exists email_to text[];

alter table sr_report_emails add column if not exists skipped_at timestamptz;
drop index if exists sr_report_emails_open;
create index sr_report_emails_open on sr_report_emails (last_try_at nulls first, event_id)
  where sent_at is null and skipped_at is null;

-- The Edge Function's last run, and whether it had the Gmail app password then.
create table if not exists sr_email_runs (
  id int primary key default 1 check (id = 1),
  last_run_at timestamptz not null,
  ready boolean not null
);
alter table sr_email_runs enable row level security;
revoke all on table sr_email_runs from public, anon, authenticated;

-- The addresses a company's reports go to now. Never saved: the company inbox.
create or replace function sr_email_to(p_owner uuid) returns text[]
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select s.email_to from sr_settings s where s.owner_id = p_owner),
                  array['dacsapplication@gmail.com']::text[])
$$;

-- Save the list: up to 5 addresses, trimmed, lower-cased, repeats dropped
-- (the first one's place is kept). An empty list pauses the emails.
create or replace function sr_set_email_to(p_emails text[]) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_owner uuid := sr_main_owner_company(); v_out text[] := '{}'; v_e text; v_c text;
begin
  if p_emails is null then raise exception 'BAD_EMAIL' using errcode = 'P0001'; end if;
  foreach v_e in array p_emails loop
    v_c := lower(regexp_replace(coalesce(v_e, ''), '^\s+|\s+$', '', 'g'));
    if v_c = '' or length(v_c) > 254 or v_c !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' then
      raise exception 'BAD_EMAIL' using errcode = 'P0001';
    end if;
    if not (v_c = any(v_out)) then v_out := v_out || v_c; end if;
  end loop;
  if cardinality(v_out) > 5 then raise exception 'TOO_MANY_EMAILS' using errcode = 'P0001'; end if;
  insert into sr_settings (owner_id, email_to, updated_by, updated_at)
  values (v_owner, v_out, auth.uid(), now())
  on conflict (owner_id) do update set email_to = excluded.email_to,
    updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  return jsonb_build_object('ok', true, 'to', to_jsonb(v_out));
end;
$$;

-- What the card shows: the list, whether it was ever saved, the last email
-- that went out, the newest problem while something waits, how many wait,
-- and the Edge Function's last run.
create or replace function sr_get_email_setup() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_owner uuid := sr_main_owner_company(); v_saved boolean; v_run sr_email_runs%rowtype;
begin
  select s.email_to is not null into v_saved from sr_settings s where s.owner_id = v_owner;
  select * into v_run from sr_email_runs where id = 1;
  return jsonb_build_object(
    'to', to_jsonb(sr_email_to(v_owner)),
    'saved', coalesce(v_saved, false),
    'default_to', 'dacsapplication@gmail.com',
    'last_sent_at', (select max(e.sent_at) from sr_report_emails e
                       join sr_report_events ev on ev.id = e.event_id
                       join sr_reports r on r.id = ev.report_id
                      where r.owner_id = v_owner),
    'problem', (select e.last_error from sr_report_emails e
                  join sr_report_events ev on ev.id = e.event_id
                  join sr_reports r on r.id = ev.report_id
                 where r.owner_id = v_owner and e.sent_at is null and e.skipped_at is null
                   and e.queued_at > now() - interval '14 days' and e.last_error is not null
                 order by e.last_try_at desc nulls last, e.event_id desc limit 1),
    'waiting', (select count(*) from sr_report_emails e
                  join sr_report_events ev on ev.id = e.event_id
                  join sr_reports r on r.id = ev.report_id
                 where r.owner_id = v_owner and e.sent_at is null and e.skipped_at is null
                   and e.queued_at > now() - interval '14 days')::int,
    'last_run_at', v_run.last_run_at,
    'ready', v_run.ready);
end;
$$;

-- The Edge Function, on every run: is the Gmail app password set?
create or replace function sr_email_seen(p_ready boolean) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into sr_email_runs (id, last_run_at, ready) values (1, now(), coalesce(p_ready, false))
  on conflict (id) do update set last_run_at = excluded.last_run_at, ready = excluded.ready;
  return jsonb_build_object('ok', true);
end;
$$;

-- 0131's item, plus 'to': the addresses as they are now.
create or replace function sr_email_item(p_event bigint) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_ev sr_report_events%rowtype; v_r sr_reports%rowtype; v_co jsonb; v_version int;
begin
  select * into v_ev from sr_report_events where id = p_event;
  if not found then return null; end if;
  select * into v_r from sr_reports where id = v_ev.report_id;
  if not found then return null; end if;
  select count(*) into v_version from sr_report_events where report_id = v_ev.report_id and id <= v_ev.id;
  select s.value into v_co from settings s where s.key = 'invoiceDefaults';
  v_r.body := v_ev.body;
  v_r.kind := v_ev.body ->> 'kind';
  return jsonb_build_object(
    'event_id', v_ev.id,
    'action', v_ev.action,
    'revised', v_ev.action = 'edited',
    'version', v_version,
    'at', v_ev.at,
    'actor', jsonb_build_object('id', v_ev.actor, 'name', sr_person_name(v_ev.actor)),
    'sent_late', v_r.kind = 'report'
                 and sr_report_late(v_r.owner_id, v_r.project_system, v_r.project_id, v_r.report_day, v_r.id, v_ev.id),
    'company', jsonb_build_object(
      'name', coalesce(nullif(btrim(v_co ->> 'businessName'), ''), 'DAC''S BUILDING DESIGN SERVICES'),
      'address', coalesce(btrim(v_co ->> 'businessAddress'), ''),
      'phone', coalesce(btrim(v_co ->> 'businessPhone'), ''),
      'email', coalesce(btrim(v_co ->> 'businessEmail'), '')),
    'to', to_jsonb(sr_email_to(v_r.owner_id)),
    'report', sr_report_json(v_r, v_ev.at));
end;
$$;

-- 0131's claim, plus: a skipped row is never taken, and a taken row whose
-- list is empty is marked "not emailed: no address" and left out.
create or replace function sr_email_claim(p_limit int default 5) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_items jsonb; v_out jsonb;
begin
  with c as (
    select e.event_id from sr_report_emails e
     where e.sent_at is null and e.skipped_at is null
       and e.queued_at > now() - interval '14 days'
       and (e.last_try_at is null
            or e.last_try_at <= now() - least(interval '4 minutes' * power(2, least(greatest(e.attempts - 1, 0), 5)),
                                             interval '2 hours'))
     order by e.last_try_at nulls first, e.event_id
     limit greatest(1, least(coalesce(p_limit, 5), 20))
     for update skip locked
  ), u as (
    update sr_report_emails e set attempts = e.attempts + 1, last_try_at = now()
      from c where e.event_id = c.event_id
    returning e.event_id
  )
  select coalesce(jsonb_agg(x.item order by x.event_id) filter (where x.item is not null), '[]'::jsonb) into v_items
    from (select u.event_id, sr_email_item(u.event_id) as item from u) x;
  update sr_report_emails e set skipped_at = now(), last_error = 'not emailed: no address'
   where e.event_id in (select (i ->> 'event_id')::bigint from jsonb_array_elements(v_items) i
                         where jsonb_array_length(coalesce(i -> 'to', '[]'::jsonb)) = 0);
  select coalesce(jsonb_agg(i order by (i ->> 'event_id')::bigint), '[]'::jsonb) into v_out
    from jsonb_array_elements(v_items) i
   where jsonb_array_length(coalesce(i -> 'to', '[]'::jsonb)) > 0;
  return v_out;
end;
$$;

revoke all on function sr_email_to(uuid) from public, anon, authenticated;
revoke all on function sr_set_email_to(text[]) from public, anon, authenticated;
revoke all on function sr_get_email_setup() from public, anon, authenticated;
revoke all on function sr_email_seen(boolean) from public, anon, authenticated;
revoke all on function sr_email_item(bigint) from public, anon, authenticated;
revoke all on function sr_email_claim(int) from public, anon, authenticated;
grant execute on function sr_set_email_to(text[]) to authenticated;
grant execute on function sr_get_email_setup() to authenticated;
grant execute on function sr_email_seen(boolean) to service_role;
grant execute on function sr_email_item(bigint) to service_role;
grant execute on function sr_email_claim(int) to service_role;

notify pgrst, 'reload schema';
