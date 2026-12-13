// ═════════════════════════════════════════════════
// OJT SWITCH, OFFICE TABLE, SCHEMA COLUMNS, OFFICE PLACE AND TIME IN / OUT (0129, sections 1-4) — ON PGLITE
//   npm run test:sql
// SETUP builds attendance_records and attendance_project_geofence from the live
// columns and live check constraints (fixtures/live-0129/_schema.json, read
// 3 Dec 2026), lifts is_owner / is_staff / is_worker / can_access /
// attendance_data_owner from their live bodies, then runs 0129 VERBATIM.
// Spec: docs/superpowers/specs/2026-12-03-ojt-office-attendance-design.md
// ═════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { ROOT } from './ll_base.mjs';

const FIX = path.join(ROOT, 'supabase/tests/fixtures/live-0129');
const WITH_0135 = process.argv.includes('--with-0135');   // also runs 0135 (OJT hardening) after 0129
const lf = (s) => s.replace(/\r\n/g, '\n');
const M129 = lf(fs.readFileSync(path.join(ROOT, 'supabase/migrations/0129_ojt_office_attendance.sql'), 'utf8'));
const M135 = WITH_0135 ? lf(fs.readFileSync(path.join(ROOT, 'supabase/migrations/0135_ojt_hardening.sql'), 'utf8')) : '';
const live = (n) => lf(fs.readFileSync(path.join(FIX, n + '.sql'), 'utf8'));
const SCHEMA = JSON.parse(fs.readFileSync(path.join(FIX, '_schema.json'), 'utf8'));

function tableDdl(table) {
  const cols = SCHEMA.columns.filter((c) => c.table_name === table).map((c) => {
    const type = c.data_type === 'ARRAY' ? c.udt_name.replace(/^_/, '') + '[]'
      : c.data_type === 'USER-DEFINED' ? c.udt_name : c.data_type;
    return `${c.column_name} ${type}` + (c.column_default ? ` default ${c.column_default}` : '')
      + (c.is_nullable === 'NO' ? ' not null' : '');
  });
  const cks = SCHEMA.constraints.filter((c) => c.tbl === table && c.contype === 'c')
    .map((c) => `constraint ${c.conname} ${c.def}`);
  const pk = SCHEMA.constraints.find((c) => c.tbl === table && c.contype === 'p');
  const pkSql = pk ? pk.def.toLowerCase() : 'primary key (id)';
  return `create table ${table} (${[...cols, pkSql, ...cks].join(',\n  ')});`;
}

const OWNER = '10000000-0000-4000-8000-000000000001';
const SUB = '10000000-0000-4000-8000-000000000002';
const STAFF = '10000000-0000-4000-8000-000000000003';
const OJT_STAFF = '10000000-0000-4000-8000-000000000004';
const CREW = '10000000-0000-4000-8000-000000000005';
const INTERN = '10000000-0000-4000-8000-000000000006';
const OUTSIDER = '10000000-0000-4000-8000-000000000007';
const OTHER_CREW = '10000000-0000-4000-8000-000000000008';
const INACTIVE_OWNER = '10000000-0000-4000-8000-000000000009';
const FOLDER = '20000000-0000-4000-8000-000000000001';

// Live policies, written from fixtures/live-0129/_schema.json exactly as read (names, cmd, roles, qual, with_check).
const POLICY_TABLES = ['attendance_config','attendance_project_closure','attendance_project_config','attendance_project_geofence',
  'attendance_records','attendance_weekly_rewards'];
const POLICIES = POLICY_TABLES.map((t) => `alter table ${t} enable row level security;\n`
  + SCHEMA.policies.filter((p) => p.tablename === t).map((p) =>
    `create policy ${p.policyname} on ${t} as ${p.permissive.toLowerCase()} for ${p.cmd.toLowerCase()} to ${p.roles.replace(/[{}]/g, '')}`
    + (p.qual ? ` using (${p.qual})` : '') + (p.with_check ? ` with check (${p.with_check})` : '') + ';').join('\n')).join('\n');

const SETUP = `
create role anon; create role authenticated;
create schema auth;
grant usage on schema auth to anon, authenticated;
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
create table auth.users (id uuid primary key);
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;

create table profiles (id uuid primary key references auth.users(id), role text, owner_id uuid,
  status text default 'active', display_name text, position text, email text, worker_no text, allowed_modules jsonb);

-- 0002's helpers (not in the live dump): auth_role, data_owner_id.
create function auth_role() returns text language sql stable security definer set search_path = public as
  $$ select role from profiles where id = auth.uid() $$;
create function data_owner_id() returns uuid language sql stable security definer set search_path = public as $$
  select case when auth_role() = 'staff' then coalesce(owner_id, auth.uid()) else auth.uid() end
  from profiles where id = auth.uid() $$;
${live('is_owner')}
${live('is_staff')}
${live('is_worker')}
${live('can_access')}
${live('attendance_data_owner')}

${tableDdl('attendance_records')}
${tableDdl('attendance_project_geofence')}
${tableDdl('attendance_config')}
${tableDdl('attendance_project_closure')}
${tableDdl('attendance_weekly_rewards')}
${tableDdl('att_position_duties')}
create unique index attendance_weekly_rewards_worker_week_uniq on attendance_weekly_rewards (worker_id, week_start);
create unique index att_position_duties_uniq on att_position_duties (owner_id, lower(position));
${tableDdl('attendance_project_config')}

-- Minimal stand-ins for the tables the five live Task 2 bodies read.
create table folders (id uuid primary key, name text, owner_id uuid, parent_folder_id uuid, completed_at timestamptz);
create table construction_projects (id uuid primary key, project_name text, client_name text, owner_id uuid, status text);

-- The five LIVE bodies, loaded BEFORE 0129 so 0129's create or replace really replaces them.
${live('attendance_project_name')}
${live('attendance_schedule_owner')}
${live('attendance_geofence_at')}
${live('attendance_project_geofence_set')}
${live('attendance_project_geofence_current')}

-- Section 3: the live helpers and the four LIVE bodies, loaded BEFORE 0129 so its create or replace really replaces them.
-- attendance_data_owner, attendance_check_location, attendance_distance_m, attendance_sane_trusted_at,
-- attendance_location_refuses and attendance_request_app_version are all lifted live (no stubs).
${live('attendance_distance_m')}
${live('attendance_sane_trusted_at')}
${live('attendance_location_refuses')}
${live('attendance_request_app_version')}
${live('attendance_check_location')}
${live('attendance_time_in')}
${live('attendance_time_out')}
${live('attendance_projects_for_worker')}

-- Section 4: the live policies (read 3 Dec 2026, from _schema.json), RLS on, and the six LIVE bodies, loaded BEFORE 0129.
${POLICIES}
-- att_report_owner is lifted live; pr_is_office is 0094's body; att_position_trade is 0120's. attendance_week_days is
-- a STUB with the live signature (the five attendance_week_days helpers are not under test here): every worker gets
-- five required, on-time days, so only the worker selection of attendance_evaluate_week decides who earns a reward row.
create function pr_is_office() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((is_owner() or is_staff())
                  and exists (select 1 from profiles p where p.id = auth.uid() and coalesce(p.status, 'active') = 'active'), false) $$;
create function att_position_trade(p text) returns text language sql immutable as $$
  select btrim(regexp_replace(btrim(coalesce(p, '')), '\\s*\\([^)]*\\)\\s*$', '')) $$;
${live('att_report_owner')}
create table att_report_eligibility (id bigint generated always as identity primary key, owner_id uuid, worker_id uuid,
  eligible boolean, effective_on date);
create function attendance_projects_for_admin() returns table (project_system text, project_id uuid, project_name text, hidden boolean)
  language sql stable as $$ select 'pc'::text, f.id, f.name, false from folders f where f.owner_id = data_owner_id() $$;
create function attendance_week_days(p_worker uuid, p_week_start date)
 returns table(work_date date, required boolean, timein_at timestamptz, start_time time, day_status text)
 language sql stable as $$
  select (p_week_start + d)::date, true, null::timestamptz, '09:00'::time, 'on_time'::text from generate_series(0, 4) d $$;
${live('attendance_abandon')}
${live('attendance_project_closure_remove')}
${live('attendance_reward_mark_paid')}
${live('attendance_evaluate_week')}
${live('att_duty_save')}
${live('att_week_report')}

-- The LIVE ACLs of the fourteen functions (eight of sections 2-3, six of section 4) 0129 redefines (read 3 Dec 2026): anon and authenticated exactly as live.
-- (postgres / service_role are not modelled.) 0129 states no grant or revoke for them.
do $acl$
declare r record;
begin
  for r in select p.oid::regprocedure as f, p.proname as n from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname in ('attendance_time_in','attendance_time_out','attendance_project_name',
      'attendance_projects_for_worker','attendance_project_geofence_set','attendance_project_geofence_current',
      'attendance_schedule_owner','attendance_geofence_at',
      'attendance_abandon','attendance_project_closure_remove','attendance_reward_mark_paid','attendance_evaluate_week',
      'att_duty_save','att_week_report')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.f);
    if r.n in ('attendance_time_in','attendance_time_out','attendance_project_name','attendance_abandon') then execute format('grant execute on function %s to anon', r.f); end if;
    if r.n in ('attendance_time_in','attendance_time_out','attendance_project_name','attendance_projects_for_worker',
               'attendance_project_geofence_set','attendance_project_geofence_current','attendance_abandon','attendance_project_closure_remove',
               'attendance_reward_mark_paid','attendance_evaluate_week','att_duty_save','att_week_report') then execute format('grant execute on function %s to authenticated', r.f); end if;
  end loop;
end $acl$;

${WITH_0135 ? `-- 0135 mode: the live profiles policies (read 3 Dec 2026, _schema.json), RLS on, so profiles_admin_update can be replaced.
alter table profiles enable row level security;
${SCHEMA.policies.filter((p) => p.tablename === 'profiles').map((p) =>
  `create policy ${p.policyname} on profiles as ${p.permissive.toLowerCase()} for ${p.cmd.toLowerCase()} to ${p.roles.replace(/[{}]/g, '')}`
  + (p.qual ? ` using (${p.qual})` : '') + (p.with_check ? ` with check (${p.with_check})` : '') + ';').join('\n')}` : ''}
`;

const SEED = `
insert into auth.users (id) values ('${OWNER}'),('${SUB}'),('${STAFF}'),('${OJT_STAFF}'),('${CREW}'),
  ('${INTERN}'),('${OUTSIDER}'),('${OTHER_CREW}'),('${INACTIVE_OWNER}');
insert into profiles (id, role, owner_id, status) values
  ('${OWNER}', 'owner', null, 'active'),
  ('${SUB}', 'owner', '${OWNER}', 'active'),
  ('${STAFF}', 'staff', '${OWNER}', 'active'),
  ('${OJT_STAFF}', 'staff', '${OWNER}', 'active'),
  ('${CREW}', 'worker', '${OWNER}', 'active'),
  ('${INTERN}', 'teamLeader', '${OWNER}', 'active'),
  ('${OUTSIDER}', 'worker', '${INACTIVE_OWNER}', 'active'),
  ('${OTHER_CREW}', 'worker', '${INACTIVE_OWNER}', 'active'),
  ('${INACTIVE_OWNER}', 'owner', null, 'disabled');
`;

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function assert(c, m) { if (!c) throw new Error(m); }
function eq(a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || 'not equal') + ': ' + JSON.stringify(a) + ' vs ' + JSON.stringify(b)); }
async function as(db, uid) {
  await db.exec(`reset role; select set_config('test.uid', '${uid || ''}', false);`);
  if (uid) await db.exec('set role authenticated');
}
const one = async (db, sql, params = []) => (await db.query(sql, params)).rows[0];
const err = async (p) => { try { await p; return 'no error'; } catch (e) { return e.message; } };
const refused = async (db, sql, params, code) => {
  const m = await err(db.query(sql, params));
  assert(m.includes(code), `expected ${code}, got: ${m}`);
};

const ACL_FNS = ['attendance_time_in','attendance_time_out','attendance_project_name','attendance_projects_for_worker',
  'attendance_project_geofence_set','attendance_project_geofence_current','attendance_schedule_owner','attendance_geofence_at',
  'attendance_abandon','attendance_project_closure_remove','attendance_reward_mark_paid','attendance_evaluate_week','att_duty_save','att_week_report'];
const aclNow = async (d) => (await d.query(`select p.proname, has_function_privilege('anon', p.oid, 'execute') anon,
  has_function_privilege('authenticated', p.oid, 'execute') authenticated from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.proname = any($1) order by 1`, [ACL_FNS])).rows;
let ACL_BEFORE;
async function fresh() {
  const db = new PGlite();
  await db.exec(SETUP);
  ACL_BEFORE = await aclNow(db);
  await db.exec(M129);
  await db.exec(M129);   // idempotent: a second run changes nothing and fails nothing
  if (WITH_0135) { await db.exec(M135); await db.exec(M135); }   // 0135 runs twice cleanly too
  await db.exec(SEED);
  return db;
}
const db = await fresh();

await test('ojt_set: main owner turns OJT on and off, one event per change', async () => {
  await as(db, OWNER);
  const r0 = (await one(db, `select ojt_set($1, true) r`, [INTERN])).r;
  eq([r0.user_id, r0.ojt, Object.keys(r0).length], [INTERN, true, 2]);
  await one(db, `select ojt_set($1, true)`, [INTERN]);           // unchanged: no second event
  await as(db, null);
  eq((await one(db, `select count(*)::int n from ojt_events where user_id = $1`, [INTERN])).n, 1);
  await as(db, OWNER);
  await one(db, `select ojt_set($1, false)`, [INTERN]);
  await as(db, null);   // 0135 revokes ojt_is from signed-in callers, so read it as the superuser
  eq((await one(db, `select ojt_is($1) v`, [INTERN])).v, false);
  await as(db, OWNER);
  await one(db, `select ojt_set($1, false)`, [INTERN]);          // off again: still no extra event
  await as(db, null);
  const ev = (await db.query(`select turned_on from ojt_events where user_id = $1 order by id`, [INTERN])).rows;
  eq(ev.map((r) => r.turned_on), [true, false]);
});

await test('ojt_set: staff, a sub-owner and an inactive main owner are refused NOT_MAIN_OWNER', async () => {
  for (const who of [STAFF, SUB, INACTIVE_OWNER, CREW]) {
    await as(db, who);
    await refused(db, `select ojt_set($1, true)`, [INTERN], 'NOT_MAIN_OWNER');
  }
  await as(db, null);
  await refused(db, `select ojt_set($1, true)`, [INTERN], 'NOT_MAIN_OWNER');
});

await test('ojt_set: an owner-role target is refused OJT_ROLE_NOT_ALLOWED', async () => {
  await as(db, OWNER);
  await refused(db, `select ojt_set($1, true)`, [SUB], 'OJT_ROLE_NOT_ALLOWED');
});

await test('ojt_set: a person of another company is refused USER_NOT_FOUND', async () => {
  await as(db, OWNER);
  await refused(db, `select ojt_set($1, true)`, [OUTSIDER], 'USER_NOT_FOUND');
  await refused(db, `select ojt_set($1, true)`, ['99999999-9999-4999-8999-999999999999'], 'USER_NOT_FOUND');
});

await test('ojt_me: true for the caller only when their own switch is on', async () => {
  await as(db, OWNER);
  await one(db, `select ojt_set($1, true)`, [OJT_STAFF]);
  await as(db, OJT_STAFF);
  eq((await one(db, `select ojt_me() v`)).v, true);
  await as(db, STAFF);
  eq((await one(db, `select ojt_me() v`)).v, false);
  await as(db, CREW);
  eq((await one(db, `select ojt_me() v`)).v, false);
});

await test('ojt_company_list: office accounts see the OJT ids of their company; workers are refused', async () => {
  await as(db, OWNER);
  eq((await one(db, `select ojt_company_list() v`)).v, [OJT_STAFF]);
  await as(db, STAFF);
  eq((await one(db, `select ojt_company_list() v`)).v, [OJT_STAFF]);
  await as(db, INACTIVE_OWNER);
  eq((await one(db, `select ojt_company_list() v`)).v, []);
  await as(db, CREW);
  await refused(db, `select ojt_company_list()`, [], 'NOT_ADMIN');
});

await test('ojt tables: authenticated cannot select or insert directly', async () => {
  await as(db, OWNER);
  for (const sql of [
    `select * from ojt_accounts`, `select * from ojt_events`,
    `insert into ojt_accounts (user_id, owner_id, set_by) values ('${CREW}', '${OWNER}', '${OWNER}')`,
    `insert into ojt_events (owner_id, user_id, turned_on, by_user) values ('${OWNER}', '${CREW}', true, '${OWNER}')`,
  ]) {
    const m = await err(db.query(sql));
    assert(m.includes('permission denied'), `expected permission denied for "${sql}", got: ${m}`);
  }
});

await test('functions: executable by authenticated, not by anon', async () => {
  await as(db, null);
  const rows = (await db.query(`
    select p.proname, has_function_privilege('authenticated', p.oid, 'execute') a,
           has_function_privilege('anon', p.oid, 'execute') n
      from pg_proc p where p.proname in ('ojt_is','ojt_is_main_owner','ojt_me','ojt_set',
        'ojt_company_list','att_office_save','att_office_list')`)).rows;
  eq(rows.length, 7);
  for (const r of rows) { assert(r.a === true || (WITH_0135 && r.proname === 'ojt_is'), r.proname + ' not granted to authenticated'); assert(r.n === false, r.proname + ' open to anon'); }
});

let officeId;
await test('att_office_save: owner creates; blank → OFFICE_NAME_REQUIRED; same name any case → OFFICE_NAME_TAKEN', async () => {
  await as(db, OWNER);
  const r = await one(db, `select * from att_office_save(null, '  Main Office ')`);
  officeId = r.id;
  eq([r.name, r.active, r.owner_id, r.created_by], ['Main Office', true, OWNER, OWNER]);
  await refused(db, `select att_office_save(null, '   ')`, [], 'OFFICE_NAME_REQUIRED');
  await refused(db, `select att_office_save(null, null)`, [], 'OFFICE_NAME_REQUIRED');
  await refused(db, `select att_office_save(null, 'MAIN office')`, [], 'OFFICE_NAME_TAKEN');
  await one(db, `select att_office_save(null, 'Annex')`);
  await refused(db, `select att_office_save($1, 'main OFFICE ')`, [(await one(db, `select id from att_offices where name='Annex'`)).id], 'OFFICE_NAME_TAKEN');
  const upd = await one(db, `select * from att_office_save($1, 'Main Office HQ', false)`, [officeId]);
  eq([upd.name, upd.active], ['Main Office HQ', false]);
  await as(db, STAFF);   // staff works for the owner's company
  const s = await one(db, `select * from att_office_save(null, 'Staff Made')`);
  eq(s.owner_id, OWNER);
  const names = (await db.query(`select name from att_office_list() order by 1`)).rows.map((x) => x.name);
  eq(names, ['Annex', 'Main Office HQ', 'Staff Made']);   // ordered by lower(name)
});

await test('att_office_save: OJT staff → OJT_VIEW_ONLY; worker → NOT_ADMIN; other company id → OFFICE_NOT_FOUND', async () => {
  await as(db, OJT_STAFF);
  await refused(db, `select att_office_save(null, 'Nope')`, [], 'OJT_VIEW_ONLY');
  await as(db, CREW);
  await refused(db, `select att_office_save(null, 'Nope')`, [], 'NOT_ADMIN');
  await as(db, INACTIVE_OWNER);
  await refused(db, `select att_office_save($1, 'Hijack')`, [officeId], 'OFFICE_NOT_FOUND');
  await as(db, OWNER);
  await refused(db, `select att_office_save($1, 'Ghost')`, ['99999999-9999-4999-8999-999999999999'], 'OFFICE_NOT_FOUND');
});

await test('att_offices: readable by office accounts and the company workers, not other companies, never writable', async () => {
  await as(db, OWNER);
  eq((await one(db, `select count(*)::int n from att_offices`)).n, 3);
  await as(db, OJT_STAFF);
  eq((await one(db, `select count(*)::int n from att_offices`)).n, 3);
  await as(db, CREW);
  eq((await one(db, `select count(*)::int n from att_offices`)).n, 3);
  await as(db, OUTSIDER);
  eq((await one(db, `select count(*)::int n from att_offices`)).n, 0);
  await as(db, OWNER);
  const m = await err(db.query(`insert into att_offices (owner_id, name) values ('${OWNER}', 'Direct')`));
  assert(m.includes('permission denied') || m.includes('row-level security'), 'direct insert allowed: ' + m);
  await as(db, null);
  await refused(db, `select att_office_list()`, [], 'NOT_ADMIN');
});

await test('constraints: an office fence row needs office_id and no folder/pm id', async () => {
  await as(db, null);
  const ins = (sys, folder, pm, office) => db.query(
    `insert into attendance_project_geofence (owner_id, project_system, folder_id, pm_project_id, office_id, latitude, longitude)
     values ($1, $2, $3, $4, $5, 14.5, 121.0)`, [OWNER, sys, folder, pm, office]);
  await ins('office', null, null, officeId);
  for (const bad of [['office', null, null, null], ['office', FOLDER, null, officeId], ['office', null, FOLDER, officeId],
                     ['pc', FOLDER, null, officeId], ['pm', null, FOLDER, officeId], ['other', null, null, officeId]]) {
    const m = await err(ins(...bad));
    assert(m.includes('attendance_geofence'), `expected a fence check to refuse ${JSON.stringify(bad)}, got: ${m}`);
  }
});

await test('constraints: attendance_records Time In / Time Out accept office, refuse a mixed place', async () => {
  await as(db, null);
  const base = (cols, vals) => db.query(
    `insert into attendance_records (owner_id, worker_id, work_date, timein_project_name, timein_at, timein_photo_path,
       timein_event_id, ${cols}) values ($1, $2, current_date, 'x', now(), 'p', gen_random_uuid(), ${vals})`, [OWNER, CREW]);
  await base('timein_project_system, timein_office_id', `'office', '${officeId}'`);
  const bad = [
    ['timein_project_system', `'office'`, 'attendance_timein_project_ck'],
    ['timein_project_system, timein_office_id, timein_folder_id', `'office', '${officeId}', '${FOLDER}'`, 'attendance_timein_project_ck'],
    ['timein_project_system, timein_office_id, timein_pm_project_id', `'office', '${officeId}', '${FOLDER}'`, 'attendance_timein_project_ck'],
    ['timein_project_system, timein_folder_id, timein_office_id', `'pc', '${FOLDER}', '${officeId}'`, 'attendance_timein_project_ck'],
    ['timein_project_system, timein_pm_project_id, timein_office_id', `'pm', '${FOLDER}', '${officeId}'`, 'attendance_timein_project_ck'],
    ['timeout_project_system', `'office'`, 'attendance_timeout_project_ck'],
    ['timeout_project_system, timeout_office_id, timeout_folder_id', `'office', '${officeId}', '${FOLDER}'`, 'attendance_timeout_project_ck'],
    ['timeout_project_system, timeout_folder_id, timeout_office_id', `'pc', '${FOLDER}', '${officeId}'`, 'attendance_timeout_project_ck'],
  ];
  for (const [cols, vals, ck] of bad) {
    const m = await err(base(cols, vals));
    assert(m.includes(ck) || m.includes('foreign key'), `expected ${ck} for (${cols}), got: ${m}`);
  }
  await base('timeout_project_system, timeout_office_id', `'office', '${officeId}'`);
});

await test('constraints: a row with no system but an office id is refused', async () => {
  await as(db, null);
  for (const side of ['timein', 'timeout']) {
    const m = await err(db.query(
      `insert into attendance_records (owner_id, worker_id, work_date, timein_project_name, timein_at, timein_photo_path,
         timein_event_id, ${side}_office_id) values ($1, $2, current_date, 'x', now(), 'p', gen_random_uuid(), $3)`,
      [OWNER, CREW, officeId]));
    assert(m.includes(`attendance_${side}_project_ck`), `expected attendance_${side}_project_ck, got: ${m}`);
  }
});

// ── Section 2: Office as a place ─────────────────────────────────────
const SITE = '20000000-0000-4000-8000-000000000002';
const PMP = '30000000-0000-4000-8000-000000000001';
await as(db, null);
await db.query(`insert into folders (id, name, owner_id, parent_folder_id) values ($1, 'Site A', $2, null)`, [SITE, OWNER]);
await db.query(`insert into construction_projects (id, project_name, client_name, owner_id, status) values ($1, 'PM One', 'Client', $2, 'active')`, [PMP, OWNER]);

await test('office fence: owner sets it, current reads it back with office_id', async () => {
  await as(db, OWNER);
  const o = await one(db, `select (att_office_save(null, 'DAC''s Office')).id`);
  await one(db, `select attendance_project_geofence_set('office', $1, 14.6, 121.0, 120)`, [o.id]);
  const g = await one(db, `select * from attendance_project_geofence_current('office', $1)`, [o.id]);
  eq([g.office_id, g.folder_id, g.pm_project_id, Number(g.radius_m)], [o.id, null, null, 120]);
  await as(db, STAFF);   // staff of the company reads it too
  eq((await one(db, `select office_id from attendance_project_geofence_current('office', $1)`, [o.id])).office_id, o.id);
  await as(db, OUTSIDER);   // another company does not
  eq((await one(db, `select count(*)::int n from attendance_project_geofence_current('office', $1) where id is not null`, [o.id])).n, 0);
});

await test('office fence: geofence_at matches office_id and is effective-dated', async () => {
  await as(db, OWNER);
  const o = await one(db, `select id from att_offices where name = 'DAC''s Office'`);
  await one(db, `select attendance_project_geofence_set('office', $1, 14.7, 121.1, 200)`, [o.id]);
  await as(db, null);
  const g = await one(db, `select * from attendance_geofence_at('office', $1, $2, now())`, [o.id, OWNER]);
  eq([Number(g.latitude), Number(g.radius_m)], [14.7, 200]);
  eq((await one(db, `select count(*)::int n from attendance_geofence_at('office', $1, $2, now() - interval '1 day') where id is not null`, [o.id, OWNER])).n, 0);
  eq((await one(db, `select count(*)::int n from attendance_geofence_at('office', $1, $2, now()) where id is not null`, [o.id, INACTIVE_OWNER])).n, 0);
  eq((await one(db, `select count(*)::int n from attendance_geofence_at('pc', $1, $2, now()) where id is not null`, [o.id, OWNER])).n, 0);
});

await test('office name: attendance_project_name returns it while active, null once inactive or for another owner', async () => {
  await as(db, OWNER);
  const o = await one(db, `select id from att_offices where name = 'DAC''s Office'`);
  eq((await one(db, `select attendance_project_name('office', $1, $2) n`, [o.id, OWNER])).n, "DAC's Office");
  eq((await one(db, `select attendance_project_name('office', $1, $2) n`, [o.id, INACTIVE_OWNER])).n, null);
  await one(db, `select att_office_save($1, 'DAC''s Office', false)`, [o.id]);
  eq((await one(db, `select attendance_project_name('office', $1, $2) n`, [o.id, OWNER])).n, null);
  await refused(db, `select attendance_project_geofence_set('office', $1, 14.6, 121.0, 120)`, [o.id], 'PROJECT_UNAVAILABLE');
  await one(db, `select att_office_save($1, 'DAC''s Office', true)`, [o.id]);
});

await test('crew regression: pc and pm names, fences and current read exactly as before', async () => {
  await as(db, OWNER);
  eq((await one(db, `select attendance_project_name('pc', $1, $2) n`, [SITE, OWNER])).n, 'Site A');
  eq((await one(db, `select attendance_project_name('pm', $1, $2) n`, [PMP, OWNER])).n, 'PM One');
  eq((await one(db, `select attendance_project_name('pc', $1, $2) n`, [SITE, INACTIVE_OWNER])).n, null);
  eq((await one(db, `select attendance_project_name('bogus', $1, $2) n`, [SITE, OWNER])).n, null);
  const a = await one(db, `select * from attendance_project_geofence_set('pc', $1, 14.5, 121.0)`, [SITE]);
  eq([a.folder_id, a.pm_project_id, a.office_id, Number(a.radius_m), a.enabled], [SITE, null, null, 150, true]);
  const b = await one(db, `select * from attendance_project_geofence_set('pm', $1, 14.5, 121.0, 90, false)`, [PMP]);
  eq([b.folder_id, b.pm_project_id, b.office_id, Number(b.radius_m), b.enabled], [null, PMP, null, 90, false]);
  eq((await one(db, `select folder_id from attendance_project_geofence_current('pc', $1)`, [SITE])).folder_id, SITE);
  eq((await one(db, `select pm_project_id from attendance_project_geofence_current('pm', $1)`, [PMP])).pm_project_id, PMP);
  await as(db, null);
  eq((await one(db, `select folder_id from attendance_geofence_at('pc', $1, $2, now())`, [SITE, OWNER])).folder_id, SITE);
  eq((await one(db, `select pm_project_id from attendance_geofence_at('pm', $1, $2, now())`, [PMP, OWNER])).pm_project_id, PMP);
  await as(db, OWNER);
  await refused(db, `select attendance_project_geofence_set('pc', $1, 14.5, 121.0)`, ['99999999-9999-4999-8999-999999999999'], 'PROJECT_UNAVAILABLE');
  await refused(db, `select attendance_project_geofence_set('zz', $1, 14.5, 121.0)`, [SITE], 'PROJECT_SYSTEM_INVALID');
  await refused(db, `select attendance_project_geofence_set('pc', $1, null, 121.0)`, [SITE], 'COORDINATES_REQUIRED');
  await refused(db, `select attendance_project_geofence_set('pc', $1, 95, 121.0)`, [SITE], 'COORDINATES_INVALID');
  await refused(db, `select attendance_project_geofence_set('pc', $1, 14.5, 121.0, 5)`, [SITE], 'RADIUS_OUT_OF_RANGE');
  await as(db, CREW);
  await refused(db, `select attendance_project_geofence_set('pc', $1, 14.5, 121.0)`, [SITE], 'NOT_ADMIN');
  await as(db, null);
  await refused(db, `select attendance_project_geofence_set('pc', $1, 14.5, 121.0)`, [SITE], 'AUTH_REQUIRED');
});

await test('schedule owner: OJT staff -> OJT_VIEW_ONLY on geofence_set for a site and an office', async () => {
  await as(db, OWNER);
  await one(db, `select ojt_set($1, true)`, [OJT_STAFF]);
  const o = await one(db, `select id from att_offices where name = 'DAC''s Office'`);
  await as(db, OJT_STAFF);
  await refused(db, `select attendance_project_geofence_set('pc', $1, 14.5, 121.0)`, [SITE], 'OJT_VIEW_ONLY');
  await refused(db, `select attendance_project_geofence_set('pm', $1, 14.5, 121.0)`, [PMP], 'OJT_VIEW_ONLY');
  await refused(db, `select attendance_project_geofence_set('office', $1, 14.5, 121.0)`, [o.id], 'OJT_VIEW_ONLY');
  await as(db, OWNER);
  await one(db, `select ojt_set($1, true)`, [INTERN]);
  await as(db, INTERN);   // an OJT account that is not office staff is refused by the same first check
  await refused(db, `select attendance_project_geofence_set('pc', $1, 14.5, 121.0)`, [SITE], 'OJT_VIEW_ONLY');
});

await test('schedule owner: non-OJT staff still sets a site fence; an office resolves to its owner', async () => {
  await as(db, STAFF);
  const g = await one(db, `select * from attendance_project_geofence_set('pc', $1, 14.55, 121.05, 100)`, [SITE]);
  eq([g.owner_id, g.folder_id, Number(g.radius_m), g.created_by], [OWNER, SITE, 100, STAFF]);
  const o = await one(db, `select id from att_offices where name = 'DAC''s Office'`);
  await one(db, `select attendance_project_geofence_set('office', $1, 14.8, 121.2, 90)`, [o.id]);
  eq((await one(db, `select owner_id from attendance_project_geofence_current('office', $1)`, [o.id])).owner_id, OWNER);
  await as(db, INACTIVE_OWNER);   // another company's owner cannot fence this office
  await refused(db, `select attendance_project_geofence_set('office', $1, 14.8, 121.2, 90)`, [o.id], 'PROJECT_UNAVAILABLE');
  await as(db, OWNER);
  await one(db, `select ojt_set($1, false)`, [OJT_STAFF]);   // switching OJT off restores the rights
  await as(db, OJT_STAFF);
  await one(db, `select attendance_project_geofence_set('pc', $1, 14.56, 121.06)`, [SITE]);
});


// ── Section 3: Time In / Time Out at the Office ──────────────────────
const SITE2 = '20000000-0000-4000-8000-000000000003';
let OFFICE, OFFICE_OFF, OFFICE_NOFENCE;
await as(db, null);
await db.query(`insert into folders (id, name, owner_id, parent_folder_id) values ($1, 'Site B', $2, null)`, [SITE2, OWNER]);
await as(db, OWNER);
OFFICE = (await one(db, `select (att_office_save(null, 'Fence Office')).id`)).id;
await one(db, `select attendance_project_geofence_set('office', $1, 14.6, 121.0, 120)`, [OFFICE]);
await one(db, `select attendance_project_geofence_set('pc', $1, 14.5, 121.0, 150)`, [SITE2]);
OFFICE_NOFENCE = (await one(db, `select (att_office_save(null, 'Unfenced Office')).id`)).id;
OFFICE_OFF = (await one(db, `select (att_office_save(null, 'Closed Office', false)).id`)).id;
await one(db, `select ojt_set($1, true)`, [INTERN]);
await as(db, null);   // fences are effective-dated: back-date them so a capture a few minutes ago still finds its fence
await db.query(`update attendance_project_geofence set effective_from = now() - interval '2 days'`);

const AGO = (min) => new Date(Date.now() - min * 60000).toISOString();
const IN = { lat: 14.6001, lng: 121.0, acc: 10 };      // a few metres from the Office centre
const FAR = { lat: 14.61, lng: 121.0, acc: 10 };       // about 1.1 km away
const clear = async () => { await as(db, null); await db.query('delete from attendance_records'); };
const tin = (sys, id, fix, o = {}) => db.query(
  `select * from attendance_time_in(p_project_system => $1, p_project_id => $2, p_captured_at => $3::timestamptz,
     p_photo_path => 'p.jpg', p_event_id => gen_random_uuid(), p_lat => $4, p_lng => $5, p_accuracy_m => $6,
     p_was_offline => $7)`,
  [sys, id, o.at || new Date().toISOString(), fix ? fix.lat : null, fix ? fix.lng : null, fix ? fix.acc : null, !!o.offline]);
const tout = (sys, id, fix, o = {}) => db.query(
  `select * from attendance_time_out(p_project_system => $1, p_project_id => $2, p_captured_at => $3::timestamptz,
     p_photo_path => 'p.jpg', p_event_id => gen_random_uuid(), p_lat => $4, p_lng => $5, p_accuracy_m => $6,
     p_was_offline => $7)`,
  [sys, id, o.at || new Date().toISOString(), fix ? fix.lat : null, fix ? fix.lng : null, fix ? fix.acc : null, !!o.offline]);
const refusedP = async (p, code) => { const m = await err(p); assert(m.includes(code), `expected ${code}, got: ${m}`); };

await test('projects_for_worker: crew sees sites, never an office', async () => {
  await as(db, CREW);
  const r = (await db.query(`select * from attendance_projects_for_worker()`)).rows;
  assert(r.length >= 2 && r.every((x) => x.project_system === 'pc' || x.project_system === 'pm'), JSON.stringify(r));
  eq(Object.keys(r[0]), ['project_system', 'project_id', 'project_name']);
  for (const who of [STAFF, OWNER]) {   // not an OJT worker, not a worker: never an office either
    await as(db, who);
    const q = (await db.query(`select * from attendance_projects_for_worker()`)).rows;
    assert(q.every((x) => x.project_system !== 'office'), 'office leaked to ' + who);
  }
});

await test('projects_for_worker: OJT worker sees active offices only (inactive left out), never sites', async () => {
  await as(db, INTERN);
  const r = (await db.query(`select * from attendance_projects_for_worker()`)).rows;
  // every active office of the company (earlier tests made some), none inactive, no site
  // 0135: an office with no fence is not offered, so only the fenced ones are listed (DAC's Office got a fence earlier)
  eq(r.map((x) => [x.project_system, x.project_name]), WITH_0135 ? [['office', "DAC's Office"], ['office', 'Fence Office']]
     : [['office', 'Annex'], ['office', "DAC's Office"], ['office', 'Fence Office'], ['office', 'Staff Made'], ['office', 'Unfenced Office']]);
  assert(!r.some((x) => x.project_id === OFFICE_OFF), 'inactive office listed');
  eq(Object.keys(r[0]), ['project_system', 'project_id', 'project_name']);
});

await test('time_in: OJT inside the office fence -> working, timein_office_id set, folder/pm null', async () => {
  await clear(); await as(db, INTERN);
  const r = (await tin('office', OFFICE, IN)).rows[0];
  eq([r.status, r.timein_project_system, r.timein_office_id, r.timein_folder_id, r.timein_pm_project_id, r.timein_project_name, r.timein_location_status],
     ['working', 'office', OFFICE, null, null, 'Fence Office', 'verified']);
});

await test('time_in: OJT at a site -> PLACE_NOT_ALLOWED', async () => {
  await clear(); await as(db, INTERN);
  await refusedP(tin('pc', SITE2, { lat: 14.5, lng: 121.0, acc: 10 }), 'PLACE_NOT_ALLOWED');
  await refusedP(tin('pm', PMP, { lat: 14.5, lng: 121.0, acc: 10 }), 'PLACE_NOT_ALLOWED');
});

await test('time_in: crew at the office -> PLACE_NOT_ALLOWED', async () => {
  await clear(); await as(db, CREW);
  await refusedP(tin('office', OFFICE, IN), 'PLACE_NOT_ALLOWED');
});

await test('time_in: office, outside the fence, truly offline -> OUTSIDE_RADIUS', async () => {
  await clear(); await as(db, INTERN);
  await refusedP(tin('office', OFFICE, FAR, { offline: true, at: AGO(10) }), 'OUTSIDE_RADIUS');
  await refusedP(tin('office', OFFICE, FAR), 'OUTSIDE_RADIUS');   // and live
});

await test('time_in: crew site, outside the fence, truly offline -> accepted, status outside_radius (unchanged)', async () => {
  await clear(); await as(db, CREW);
  const r = (await tin('pc', SITE2, FAR, { offline: true, at: AGO(10) })).rows[0];
  eq([r.status, r.timein_location_status, r.timein_was_offline], ['working', 'outside_radius', true]);
});

await test('time_in: office, low accuracy (accuracy 200) -> OFFICE_LOCATION_UNSURE', async () => {
  await clear(); await as(db, INTERN);
  await refusedP(tin('office', OFFICE, { lat: 14.6001, lng: 121.0, acc: 200 }), 'OFFICE_LOCATION_UNSURE');
  await refusedP(tin('office', OFFICE, { lat: 14.6001, lng: 121.0, acc: 200 }, { offline: true, at: AGO(10) }), 'OFFICE_LOCATION_UNSURE');
});

await test('time_in: office, no fix -> OFFICE_LOCATION_UNSURE', async () => {
  await clear(); await as(db, INTERN);
  await refusedP(tin('office', OFFICE, null), 'OFFICE_LOCATION_UNSURE');
  await refusedP(tin('office', OFFICE, null, { offline: true, at: AGO(10) }), 'OFFICE_LOCATION_UNSURE');
});

await test('time_in: crew site, low accuracy -> accepted, status low_accuracy (unchanged)', async () => {
  await clear(); await as(db, CREW);
  const r = (await tin('pc', SITE2, { lat: 14.5, lng: 121.0, acc: 200 })).rows[0];
  eq([r.status, r.timein_location_status], ['working', 'low_accuracy']);
});

await test('time_in: office with no fence, require_geofence off -> PROJECT_GEOFENCE_UNAVAILABLE', async () => {
  await clear(); await as(db, INTERN);
  await refusedP(tin('office', OFFICE_NOFENCE, IN), 'PROJECT_GEOFENCE_UNAVAILABLE');
  await refusedP(tin('office', OFFICE_NOFENCE, IN, { offline: true, at: AGO(10) }), 'PROJECT_GEOFENCE_UNAVAILABLE');
});

await test('time_in: an inactive office -> PROJECT_UNAVAILABLE', async () => {
  await clear(); await as(db, INTERN);
  await refusedP(tin('office', OFFICE_OFF, IN), 'PROJECT_UNAVAILABLE');
});

await test('time_out: OJT inside the fence -> complete, timeout_office_id set', async () => {
  await clear(); await as(db, INTERN);
  await tin('office', OFFICE, IN, { at: AGO(5) });
  const r = (await tout('office', OFFICE, IN)).rows[0];
  eq([r.status, r.timeout_project_system, r.timeout_office_id, r.timeout_folder_id, r.timeout_pm_project_id, r.timeout_location_status],
     ['complete', 'office', OFFICE, null, null, 'verified']);
});

await test('time_out: switch flipped mid-day is refused PLACE_NOT_ALLOWED', async () => {
  await clear(); await as(db, INTERN);
  await tin('office', OFFICE, IN, { at: AGO(5) });
  await as(db, OWNER); await one(db, `select ojt_set($1, false)`, [INTERN]);
  await as(db, INTERN);
  await refusedP(tout('office', OFFICE, IN), 'PLACE_NOT_ALLOWED');
  await as(db, OWNER); await one(db, `select ojt_set($1, true)`, [INTERN]);
});

await test('time_out: inactive office -> PROJECT_UNAVAILABLE', async () => {
  await clear(); await as(db, INTERN);
  await tin('office', OFFICE, IN, { at: AGO(5) });
  await as(db, OWNER); await one(db, `select att_office_save($1, 'Fence Office', false)`, [OFFICE]);
  await as(db, INTERN);
  await refusedP(tout('office', OFFICE, IN), 'PROJECT_UNAVAILABLE');
  await as(db, OWNER); await one(db, `select att_office_save($1, 'Fence Office', true)`, [OFFICE]);
});

await test('time_out: office strict rule matches time_in (outside offline -> OUTSIDE_RADIUS; unsure -> OFFICE_LOCATION_UNSURE)', async () => {
  await clear(); await as(db, INTERN);
  await tin('office', OFFICE, IN, { at: AGO(30) });
  await refusedP(tout('office', OFFICE, FAR, { offline: true, at: AGO(10) }), 'OUTSIDE_RADIUS');
  await refusedP(tout('office', OFFICE, { lat: 14.6001, lng: 121.0, acc: 200 }), 'OFFICE_LOCATION_UNSURE');
  await refusedP(tout('office', OFFICE, null), 'OFFICE_LOCATION_UNSURE');
});

await test('time_out: crew site, outside the fence, truly offline -> accepted (unchanged)', async () => {
  await clear(); await as(db, CREW);
  await tin('pc', SITE2, { lat: 14.5, lng: 121.0, acc: 10 }, { at: AGO(30) });
  const r = (await tout('pc', SITE2, FAR, { offline: true, at: AGO(10) })).rows[0];
  eq([r.status, r.timeout_location_status, r.timeout_office_id], ['complete', 'outside_radius', null]);
});

// ── Section 4: view-only OJT staff, bonus, duties ────────────────────
await as(db, OWNER);
await one(db, `select ojt_set($1, true)`, [OJT_STAFF]);   // an earlier test switched it off again
await as(db, null);
const REC = '40000000-0000-4000-8000-000000000001';
await db.query('delete from attendance_records');
await db.query(`insert into attendance_records (id, owner_id, worker_id, work_date, timein_project_name, timein_at, timein_photo_path, timein_event_id)
  values ($1, $2, $3, '2020-01-02', 'x', now(), 'p', gen_random_uuid())`, [REC, OWNER, CREW]);
const ABSENT = '99999999-9999-4999-8999-999999999999';
const GEO_SQL = `insert into attendance_project_geofence (owner_id, project_system, folder_id, latitude, longitude)
  values ('${OWNER}', 'pc', '${SITE2}', 14.5, 121.0)`;
const upd = async (who) => {
  await as(db, who);
  return (await db.query(`update attendance_records set timein_description = 'edit' where id = $1`, [REC])).affectedRows;
};

await test('OJT staff: update attendance_records changes 0 rows; plain staff changes 1', async () => {
  eq(await upd(OJT_STAFF), 0);
  eq(await upd(STAFF), 1);
  eq(await upd(OWNER), 1);
});

await test('OJT staff: insert into attendance_project_geofence → row-level security error', async () => {
  await as(db, OJT_STAFF);
  const m = await err(db.query(GEO_SQL));
  assert(m.includes('row-level security'), 'expected an RLS error, got: ' + m);
  await as(db, STAFF);   // plain staff of the same company still may
  await db.query(GEO_SQL);
});

await test('OJT staff: closures, project config and config cannot be written either; plain staff can', async () => {
  const sqls = [
    `insert into attendance_project_closure (owner_id, project_system, folder_id, closed_on) values ('${OWNER}', 'pc', '${SITE2}', '2020-01-03')`,
    `insert into attendance_project_config (owner_id, project_system, folder_id, attendance_enabled) values ('${OWNER}', 'pc', '${SITE2}', false)`,
    `insert into attendance_config (owner_id) values ('${OWNER}')`,
  ];
  await as(db, OJT_STAFF);
  for (const sql of sqls) {
    const m = await err(db.query(sql));
    assert(m.includes('row-level security'), `expected an RLS error for "${sql}", got: ${m}`);
  }
  await as(db, STAFF);
  for (const sql of sqls) await db.query(sql);
  await as(db, OJT_STAFF);   // update and delete change nothing for OJT staff
  eq((await db.query(`update attendance_config set evaluation_grace_hours = 61 where owner_id = $1`, [OWNER])).affectedRows, 0);
  eq((await db.query(`delete from attendance_project_closure where owner_id = $1`, [OWNER])).affectedRows, 0);
  await as(db, null);
  await db.exec(`delete from attendance_project_closure; delete from attendance_project_config; delete from attendance_config;`);
});

await test('OJT staff: can still select attendance_records and attendance_project_geofence (and the other attendance tables)', async () => {
  await as(db, OJT_STAFF);
  eq((await one(db, `select count(*)::int n from attendance_records`)).n, 1);
  assert((await one(db, `select count(*)::int n from attendance_project_geofence`)).n >= 1, 'no geofence rows visible');
  for (const t of ['attendance_config', 'attendance_project_config', 'attendance_project_closure', 'attendance_weekly_rewards']) {
    await db.query(`select count(*) from ${t}`);
  }
  await as(db, OUTSIDER);   // another company still sees nothing
  eq((await one(db, `select count(*)::int n from attendance_records`)).n, 0);
});

const WEEK = '2020-01-06';    // Mondays long past, so the evaluation is due
const WEEK2 = '2020-01-13';
await test('OJT staff: abandon / closure_remove / mark_paid / evaluate_week / att_duty_save → OJT_VIEW_ONLY', async () => {
  await as(db, OJT_STAFF);
  await refused(db, `select attendance_abandon($1, 'x')`, [REC], 'OJT_VIEW_ONLY');
  await refused(db, `select attendance_project_closure_remove($1)`, [ABSENT], 'OJT_VIEW_ONLY');
  await refused(db, `select attendance_reward_mark_paid($1, true)`, [ABSENT], 'OJT_VIEW_ONLY');
  await refused(db, `select attendance_evaluate_week($1, $2::date)`, [OWNER, WEEK], 'OJT_VIEW_ONLY');
  await refused(db, `select att_duty_save('Helper', 'Carry things')`, [], 'OJT_VIEW_ONLY');
  await as(db, INTERN);   // an OJT account that is not office staff meets the same first check
  await refused(db, `select attendance_abandon($1, 'x')`, [REC], 'OJT_VIEW_ONLY');
  await as(db, null);     // and nothing changed
  eq((await one(db, `select status from attendance_records where id = $1`, [REC])).status, 'working');
  eq((await one(db, `select count(*)::int n from att_position_duties`)).n, 0);
  eq((await one(db, `select count(*)::int n from attendance_weekly_rewards`)).n, 0);
});

await test('anon: selecting an admin attendance table returns no rows, not a permission error', async () => {
  await as(db, null);
  await db.exec('set role anon');
  for (const t of ['attendance_project_geofence', 'attendance_config', 'attendance_project_closure', 'attendance_project_config', 'attendance_weekly_rewards']) {
    eq((await one(db, `select count(*)::int n from ${t}`)).n, 0, t);
  }
  const m = await err(db.query(GEO_SQL));
  assert(m.includes('row-level security') || m.includes('permission denied'), 'anon insert not refused: ' + m);
  assert(!m.includes('ojt_is'), 'anon hit ojt_is: ' + m);
  await as(db, null);
});

await test('plain staff keep those office actions: the crew path and its refusal codes are unchanged', async () => {
  await as(db, STAFF);
  await refused(db, `select attendance_project_closure_remove($1)`, [ABSENT], 'CLOSURE_NOT_FOUND');
  await refused(db, `select attendance_reward_mark_paid($1, true)`, [ABSENT], 'REWARD_NOT_FOUND');
  eq((await one(db, `select att_duty_save('Helper (Marc)', 'Carry things')->>'position' p`)).p, 'Helper');
  await as(db, CREW);
  await refused(db, `select attendance_abandon($1, 'x')`, [REC], 'NOT_ADMIN');
  await refused(db, `select att_duty_save('Helper', 'x')`, [], 'NOT_OFFICE');
  await as(db, STAFF);
  const r = await one(db, `select (attendance_abandon($1, 'forgot')).status s`, [REC]);
  eq(r.s, 'abandoned');
});

await test('evaluate_week: an OJT worker gets no reward row; a crew worker with the same week does', async () => {
  // attendance_week_days is a stub: any worker has five on-time days, so only the worker selection decides.
  await as(db, OWNER);
  eq((await one(db, `select attendance_evaluate_week($1, $2::date) n`, [OWNER, WEEK])).n, 1);
  await as(db, null);
  const rows = (await db.query(`select worker_id, status, amount::float a from attendance_weekly_rewards where week_start = $1 order by 1`, [WEEK])).rows;
  eq(rows.map((r) => [r.worker_id, r.status, r.a]), [[CREW, 'qualified', 500]]);
  assert(!rows.some((r) => r.worker_id === INTERN), 'an intern got a reward row');
  // switch the intern's OJT off: the same function now evaluates them, so it is the switch that decides
  await as(db, OWNER); await one(db, `select ojt_set($1, false)`, [INTERN]);
  eq((await one(db, `select attendance_evaluate_week($1, $2::date) n`, [OWNER, WEEK2])).n, 2);
  await one(db, `select ojt_set($1, true)`, [INTERN]);
  await as(db, null);
  eq((await db.query(`select worker_id from attendance_weekly_rewards where week_start = $1 order by 1`, [WEEK2])).rows.map((r) => r.worker_id).sort(), [CREW, INTERN].sort());
});

await test('OJT staff: see a seeded row in each of the five tables; a direct update of attendance_weekly_rewards changes 0 rows', async () => {
  await as(db, null);
  await db.exec(`insert into attendance_config (owner_id) values ('${OWNER}');
    insert into attendance_project_config (owner_id, project_system, folder_id, attendance_enabled) values ('${OWNER}', 'pc', '${SITE2}', true);
    insert into attendance_project_closure (owner_id, project_system, folder_id, closed_on) values ('${OWNER}', 'pc', '${SITE2}', '2020-01-03');`);
  await as(db, OJT_STAFF);
  for (const t of ['attendance_config', 'attendance_project_config', 'attendance_project_closure', 'attendance_project_geofence', 'attendance_weekly_rewards']) {
    assert((await one(db, `select count(*)::int n from ${t}`)).n >= 1, 'OJT staff cannot see a row in ' + t);
  }
  eq((await db.query(`update attendance_weekly_rewards set updated_at = now()`)).affectedRows, 0);
  await as(db, STAFF);
  assert((await db.query(`update attendance_weekly_rewards set updated_at = now()`)).affectedRows >= 1, 'plain staff update changed nothing');
  await as(db, null);
  await db.exec('delete from attendance_project_closure; delete from attendance_project_config; delete from attendance_config;');
});

await test('mark_paid: plain staff still pays a qualified reward', async () => {
  await as(db, null);
  const rid = (await one(db, `select id from attendance_weekly_rewards where worker_id = $1 and week_start = $2`, [CREW, WEEK])).id;
  await as(db, OJT_STAFF);
  await refused(db, `select attendance_reward_mark_paid($1, true)`, [rid], 'OJT_VIEW_ONLY');
  await as(db, STAFF);
  eq((await one(db, `select (attendance_reward_mark_paid($1, true)).paid p`, [rid])).p, true);
});

await test("0129 leaves every redefined function's grants exactly as live", async () => {
  await as(db, null);
  eq(ACL_BEFORE.length, 14);
  eq(await aclNow(db), ACL_BEFORE);
  const by = Object.fromEntries(ACL_BEFORE.map((r) => [r.proname, [r.anon, r.authenticated]]));
  eq([by.attendance_time_in, by.attendance_time_out, by.attendance_project_name], [[true, true], [true, true], [true, true]]);
  eq([by.attendance_projects_for_worker, by.attendance_project_geofence_set, by.attendance_project_geofence_current], [[false, true], [false, true], [false, true]]);
  eq([by.attendance_schedule_owner, by.attendance_geofence_at], [[false, false], [false, false]]);
  // section 4: attendance_abandon is open to anon AND authenticated as live; the other five are authenticated only
  eq(by.attendance_abandon, [true, true]);
  eq([by.attendance_project_closure_remove, by.attendance_reward_mark_paid, by.attendance_evaluate_week, by.att_duty_save, by.att_week_report],
     [[false, true], [false, true], [false, true], [false, true], [false, true]]);
  eq((await one(db, `select count(*)::int n from pg_proc where proname in ('attendance_time_in','attendance_time_out','attendance_projects_for_worker')`)).n, 3);
});

// ── 0135: OJT hardening (only with --with-0135) ──────────────────────
if (WITH_0135) {
  const BUS = '30000000-0000-4000-8000-0000000000';
  const TARGET = '10000000-0000-4000-8000-000000000005';   // CREW's profile, the "other" person
  const upd = async (uid, id) => { await as(db, uid); return (await db.query(`update profiles set position = 'x' where id = $1`, [id])).affectedRows; };

  await test('0135 profiles: OJT staff updating ANOTHER profile changes 0 rows; plain staff and owner change 1', async () => {
    await as(db, OWNER); await one(db, `select ojt_set($1, true)`, [OJT_STAFF]);
    eq(await upd(OJT_STAFF, TARGET), 0);
    eq(await upd(STAFF, TARGET), 1);
    eq(await upd(OWNER, TARGET), 1);
    eq(await upd(OJT_STAFF, INTERN), 0);   // not even the intern's
  });

  await test('0135 profiles: an OJT intern and OJT staff can still update their OWN profile', async () => {
    eq(await upd(INTERN, INTERN), 1);
    eq(await upd(OJT_STAFF, OJT_STAFF), 1);
    await as(db, INTERN);
    eq((await db.query(`update profiles set display_name = 'Accepted' where id = $1`, [INTERN])).affectedRows, 1);
    await as(db, null);
    eq((await one(db, `select display_name from profiles where id = $1`, [INTERN])).display_name, 'Accepted');
  });

  await test('0135 profiles: anon update gives no permission error and 0 rows', async () => {
    await as(db, null); await db.exec('set role anon');
    const r = await db.query(`update profiles set position = 'anon' where id = $1`, [TARGET]);
    eq(r.affectedRows, 0);
    await as(db, null);
    assert((await one(db, `select position from profiles where id = $1`, [TARGET])).position !== 'anon', 'anon changed a row');
  });

  await test('0135 profiles: the policy is for update to authenticated only', async () => {
    await as(db, null);
    const p = await one(db, `select cmd, roles::text r, permissive from pg_policies where tablename = 'profiles' and policyname = 'profiles_admin_update'`);
    eq([p.cmd, p.r, p.permissive], ['UPDATE', '{authenticated}', 'PERMISSIVE']);
    eq((await one(db, `select count(*)::int n from pg_policies where tablename = 'profiles'`)).n, 4);   // none added or lost
  });

  await test('0135 attendance_projects_for_worker: an Office is offered only with a current enabled fence', async () => {
    await as(db, OWNER);
    const nf = (await one(db, `select (att_office_save(null, 'H Nofence')).id`)).id;
    const fe = (await one(db, `select (att_office_save(null, 'H Fenced')).id`)).id;
    const di = (await one(db, `select (att_office_save(null, 'H Disabled')).id`)).id;
    await one(db, `select attendance_project_geofence_set('office', $1, 14.6, 121.0, 120)`, [fe]);
    await one(db, `select attendance_project_geofence_set('office', $1, 14.6, 121.0, 120, false)`, [di]);
    await as(db, null);
    await db.query(`update attendance_project_geofence set effective_from = now() - interval '1 day' where office_id = any($1)`, [[fe, di]]);
    const names = async () => { await as(db, INTERN); return (await db.query(`select project_name from attendance_projects_for_worker()`)).rows.map((x) => x.project_name); };
    let n = await names();
    assert(n.includes('H Fenced'), 'fenced office not listed');
    assert(!n.includes('H Nofence'), 'office without a fence listed');
    assert(!n.includes('H Disabled'), 'office with a disabled fence listed');
    // a later fence for the no-fence office makes it appear; disabling the newest fence hides it again
    await as(db, OWNER); await one(db, `select attendance_project_geofence_set('office', $1, 14.6, 121.0, 120)`, [nf]);
    await as(db, null); await db.query(`update attendance_project_geofence set effective_from = now() - interval '1 hour' where office_id = $1`, [nf]);
    assert((await names()).includes('H Nofence'), 'office with a fence not listed');
    await as(db, OWNER); await one(db, `select attendance_project_geofence_set('office', $1, 14.6, 121.0, 120, false)`, [fe]);
    await as(db, null); await db.query(`update attendance_project_geofence set effective_from = now() - interval '1 minute' where office_id = $1 and not enabled`, [fe]);
    assert(!(await names()).includes('H Fenced'), 'newest fence is disabled yet the office is listed');
    // crew and office accounts: unchanged (sites, never an office)
    await as(db, CREW);
    const c = (await db.query(`select * from attendance_projects_for_worker()`)).rows;
    assert(c.length >= 2 && c.every((x) => x.project_system !== 'office'), 'crew list changed');
  });

  await test('0135 ojt_is is not executable by authenticated; ojt_caller still is', async () => {
    await as(db, null);
    const r = await one(db, `select has_function_privilege('authenticated', 'ojt_is(uuid)', 'execute') a,
      has_function_privilege('anon', 'ojt_is(uuid)', 'execute') n,
      has_function_privilege('authenticated', 'ojt_caller()', 'execute') c,
      has_function_privilege('anon', 'ojt_caller()', 'execute') cn`);
    eq([r.a, r.n, r.c, r.cn], [false, false, true, false]);
    await as(db, STAFF);
    const m = await err(db.query(`select ojt_is($1)`, [INTERN]));
    assert(m.includes('permission denied'), 'signed-in probe of ojt_is allowed: ' + m);
    eq((await one(db, `select ojt_caller() v`)).v, false);
    await as(db, OJT_STAFF);
    eq((await one(db, `select ojt_caller() v`)).v, true);
    eq((await one(db, `select ojt_me() v`)).v, true);   // the security-definer paths still work
  });

  await test('0135 leaves the redefined function ACL as live', async () => {
    await as(db, null);
    eq(await aclNow(db), ACL_BEFORE);
  });
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { for (const f of failures) console.log('  - ' + f); process.exit(1); }
