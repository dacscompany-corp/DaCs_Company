// ════════════════════════════════════════════════════════════════════
// Phone alerts (0147) on PGlite: minimal copies of the live tables it reads
// (columns from 0065, 0085, 0093, 0107, 0111, 0129, 0136) and the live
// helpers it calls, lifted VERBATIM from their migrations. No existing
// function is changed by 0147, so nothing else is needed. For 0148 also the
// site report tables and helpers it reads, VERBATIM from 0130. Nothing here
// talks to the live database.
// ════════════════════════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import { fnText } from './pr_base.mjs';

const read = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

const id = (n) => '10000000-0000-4000-8000-' + String(n).padStart(12, '0');
export const IDS = {
  OWNER: id(1), SUB: id(2), STAFF: id(3), A: id(4), B: id(5), L: id(6), O: id(7), X: id(8),
  OTHER_OWNER: id(9), OUTSIDER: id(10),
  SV1: id(11), SV2: id(12), OJT_STAFF: id(13),
  SITE1: id(21), SITE2: id(22), PM1: id(23), OTHER_SITE: id(24), TEAM: id(31),
};

export function alBase(ROOT) {
  const mig = (f) => read(path.join(ROOT, 'supabase/migrations', f));
  const live = (n) => read(path.join(ROOT, 'supabase/tests/fixtures/live-0129', n + '.sql'));
  const M02 = mig('0002_rls.sql');
  const M85 = mig('0085_workmate_requests.sql');
  const M87 = mig('0087_pr_person_name_office.sql');
  const M93 = mig('0093_workmate_my_work.sql');
  const M94 = mig('0094_workmate_work_plan_office.sql');
  const M129 = mig('0129_ojt_office_attendance.sql');
  const M130 = mig('0130_site_daily_report.sql');
  const table130 = (n) => {
    const i = M130.indexOf('create table if not exists ' + n + ' (');
    if (i < 0) throw new Error('0130 has no table ' + n);
    return M130.slice(i, M130.indexOf('\n);', i) + 3);
  };
  const I = IDS;
  return `
create role anon; create role authenticated; create role service_role;
create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated, service_role;
create table auth.users (id uuid primary key);
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

create table profiles (id uuid primary key references auth.users(id) on delete cascade, role text, owner_id uuid,
  status text default 'active', display_name text, first_name text, last_name text, worker_no int, allowed_modules jsonb);
create table folders (id uuid primary key, owner_id uuid not null, parent_folder_id uuid, name text, completed_at timestamptz);
create table construction_projects (id uuid primary key, owner_id uuid, project_name text, client_name text, status text);
create table attendance_project_config (id uuid primary key default gen_random_uuid(), owner_id uuid not null,
  project_system text not null, folder_id uuid, pm_project_id uuid, attendance_enabled boolean not null default true);
create table attendance_project_closure (id uuid primary key default gen_random_uuid(), owner_id uuid not null,
  project_system text not null, folder_id uuid, pm_project_id uuid, closed_on date not null);

create table pr_teams (id uuid primary key default gen_random_uuid(), owner_id uuid not null, name text not null,
  active boolean not null default true);
create table pr_team_members (id uuid primary key default gen_random_uuid(), owner_id uuid not null, team_id uuid not null,
  worker_id uuid not null, is_leader boolean not null default false, added_at timestamptz not null default now(), removed_at timestamptz);
create table pr_batches (id uuid primary key default gen_random_uuid(), owner_id uuid not null, cutoff_at timestamptz not null,
  purchase_on date not null, delivery_on date not null);
create table pr_requests (id uuid primary key default gen_random_uuid(), owner_id uuid not null, requester_id uuid not null,
  folder_id uuid not null, note text not null default '', status text not null default 'submitted'
    check (status in ('submitted', 'cancelled')), entered_by uuid);
create table pr_lines (id uuid primary key default gen_random_uuid(), owner_id uuid not null,
  request_id uuid not null references pr_requests(id), position int not null, description text not null default 'Cement',
  urgent boolean not null default false, status text not null default 'open' check (status in ('open', 'cancelled')));
create table pr_line_portions (id uuid primary key default gen_random_uuid(), owner_id uuid not null,
  line_id uuid not null references pr_lines(id), batch_id uuid not null references pr_batches(id),
  quantity numeric(12,3) not null default 1, arranged_at timestamptz);
create table pr_events (id bigserial primary key, owner_id uuid not null, request_id uuid not null references pr_requests(id),
  line_id uuid references pr_lines(id), actor_id uuid not null, kind text not null, detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now());

create table wp_tasks (id uuid primary key default gen_random_uuid(), owner_id uuid not null, folder_id uuid not null,
  team_id uuid references pr_teams(id), title text not null, status text not null default 'draft'
    check (status in ('draft', 'not_started', 'in_progress', 'reported_done', 'leader_checked', 'completed', 'cancelled')),
  sent_back boolean not null default false, version int not null default 0, version_at timestamptz);
create table wp_task_people (id uuid primary key default gen_random_uuid(), owner_id uuid not null,
  task_id uuid not null references wp_tasks(id), person_id uuid not null, role text not null check (role in ('responsible', 'helper')),
  added_at timestamptz not null default now(), removed_at timestamptz);
create table wp_acks (owner_id uuid not null, task_id uuid not null, person_id uuid not null, version int not null,
  acked_at timestamptz not null default now(), primary key (task_id, person_id, version));
create table wp_blockers (id uuid primary key default gen_random_uuid(), owner_id uuid not null, task_id uuid not null,
  description text not null default 'No cement', reported_by uuid not null, cleared_at timestamptz);
create table wp_dependencies (owner_id uuid not null, task_id uuid not null, depends_on uuid not null, primary key (task_id, depends_on));
create table wp_events (id bigserial primary key, owner_id uuid not null, task_id uuid, meeting_id uuid, actor_id uuid not null,
  kind text not null, note text not null default '', detail jsonb not null default '{}'::jsonb, created_at timestamptz not null default now());

create table tl_tools (id uuid primary key default gen_random_uuid(), owner_id uuid not null, number int not null);
create table tl_problems (id uuid primary key default gen_random_uuid(), owner_id uuid not null, tool_id uuid not null references tl_tools(id),
  kind text not null check (kind in ('dont_have', 'broken')), reported_by uuid not null,
  reported_at timestamptz not null default clock_timestamp(), closed_at timestamptz);
create table ojt_accounts (user_id uuid primary key references auth.users(id) on delete cascade, owner_id uuid not null,
  set_by uuid not null, set_at timestamptz not null default now());

create function auth_role() returns text language sql stable security definer set search_path = public as
  $$ select role from profiles where id = auth.uid() $$;
${live('is_owner')}
${live('is_staff')}
${fnText(M02, 'data_owner_id')}
${fnText(M94, 'pr_is_office')}
${fnText(M87, 'pr_person_name')}
${fnText(M85, 'pr_is_current_leader')}
${fnText(M93, 'wp_can_check')}
${fnText(M93, 'wp_task_blocked')}
${fnText(M129, 'ojt_is')}
${fnText(M129, 'ojt_is_main_owner')}
${['sr_supervisor_sites', 'sr_reports', 'sr_needs', 'sr_need_events', 'sr_replies', 'sr_push_subscriptions'].map(table130).join('\n')}
${['sr_is_ojt', 'sr_site_supervisor', 'sr_person_name'].map((n) => fnText(M130, n)).join('\n')}

insert into auth.users (id) values ${[I.OWNER, I.SUB, I.STAFF, I.A, I.B, I.L, I.O, I.X, I.OTHER_OWNER, I.OUTSIDER, I.SV1, I.SV2, I.OJT_STAFF].map((i) => `('${i}')`).join(', ')};
insert into profiles (id, role, owner_id, status, display_name, worker_no) values
  ('${I.OWNER}', 'owner', null, 'active', 'Main Owner', null),
  ('${I.SUB}', 'owner', '${I.OWNER}', 'active', 'Second Owner', null),
  ('${I.STAFF}', 'staff', '${I.OWNER}', 'active', 'Office Staff', null),
  ('${I.A}', 'worker', '${I.OWNER}', 'active', 'Juan D.', 4),
  ('${I.B}', 'worker', '${I.OWNER}', 'active', 'Ben R.', 5),
  ('${I.L}', 'teamLeader', '${I.OWNER}', 'active', 'Leo T.', 6),
  ('${I.O}', 'worker', '${I.OWNER}', 'active', 'Ojie T.', 7),
  ('${I.X}', 'worker', '${I.OWNER}', 'inactive', 'Xan M.', 8),
  ('${I.OTHER_OWNER}', 'owner', null, 'active', 'Other Owner', null),
  ('${I.OUTSIDER}', 'worker', '${I.OTHER_OWNER}', 'active', 'Out Sider', 9),
  ('${I.SV1}', 'supervisor', '${I.OWNER}', 'active', 'Ana R.', null),
  ('${I.SV2}', 'supervisor', '${I.OWNER}', 'active', 'Rey S.', null),
  ('${I.OJT_STAFF}', 'staff', '${I.OWNER}', 'active', 'Office Intern', null);
insert into ojt_accounts (user_id, owner_id, set_by) values ('${I.O}', '${I.OWNER}', '${I.OWNER}'), ('${I.OJT_STAFF}', '${I.OWNER}', '${I.OWNER}');
insert into folders (id, owner_id, name) values
  ('${I.SITE1}', '${I.OWNER}', 'Agner Residence'), ('${I.SITE2}', '${I.OWNER}', 'Santos Residence'),
  ('${I.OTHER_SITE}', '${I.OTHER_OWNER}', 'Other Site');
insert into construction_projects (id, owner_id, project_name, client_name, status) values
  ('${I.PM1}', '${I.OWNER}', 'PM Tower', 'Client Z', 'active');
insert into pr_teams (id, owner_id, name) values ('${I.TEAM}', '${I.OWNER}', 'Team Leo');
insert into pr_team_members (owner_id, team_id, worker_id, is_leader) values
  ('${I.OWNER}', '${I.TEAM}', '${I.L}', true), ('${I.OWNER}', '${I.TEAM}', '${I.A}', false);
`;
}
