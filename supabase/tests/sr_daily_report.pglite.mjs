// ════════════════════════════════════════════════════════════════════
// SITE SUPERVISOR DAILY REPORT (0130 to 0134, 0148) — SERVER TESTS ON PGLITE
//   node supabase/tests/sr_daily_report.pglite.mjs
//
// Runs 0130 VERBATIM on PGlite (PostgreSQL in memory) over minimal stand-ins
// for the tables it reads, with the real 0002 / 0094 helpers lifted in.
// Nothing here talks to the live database.
// Spec: docs/superpowers/specs/2026-12-06-site-supervisor-daily-report-design.md
// ════════════════════════════════════════════════════════════════════
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fnText } from './pr_base.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.DACS_ROOT || path.join(HERE, '..', '..');
const read = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const mig = (f) => read(path.join(ROOT, 'supabase/migrations', f));
const M130 = mig('0130_site_daily_report.sql');
const M131 = mig('0131_site_report_problem_boxes_email.sql');
const M132 = mig('0132_site_report_email_recipients.sql');
const M133 = mig('0133_site_supervision_pm_projects.sql');
const M134 = mig('0134_site_target_dates.sql');
const M148 = mig('0148_site_need_alerts.sql');
const M02 = mig('0002_rls.sql');
const M94 = mig('0094_workmate_work_plan_office.sql');
const M111 = mig('0111_workmate_tools_phone.sql');
const M125 = mig('0125_work_readiness_fixes.sql');
const M81 = mig('0081_uploads_access_repair.sql');

const BASE = `
create role anon; create role authenticated; create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql stable as
  $$ select coalesce(nullif(current_setting('test.uid', true), ''),
                     nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub')::uuid $$;
create table profiles (id uuid primary key, role text, owner_id uuid, status text, allowed_modules jsonb,
  display_name text, email text, first_name text, last_name text);
create table folders (id uuid primary key default gen_random_uuid(), owner_id uuid not null, name text not null,
  parent_folder_id uuid references folders(id) on delete cascade, completed_at timestamptz);
create table construction_projects (id uuid primary key default gen_random_uuid(), project_name text, client_name text,
  owner_id uuid, status text, folder_id uuid);
create table attendance_records (id uuid primary key default gen_random_uuid(), owner_id uuid, worker_id uuid, worker_name text,
  work_date date, timein_project_system text, timein_folder_id uuid, timein_pm_project_id uuid, abandoned_at timestamptz);
create table boq_documents (id uuid primary key default gen_random_uuid(), owner_id uuid, folder_id uuid,
  cost_items jsonb, created_at timestamptz default now());
${fnText(M02, 'auth_role')}
${fnText(M02, 'is_owner')}
${fnText(M02, 'is_staff')}
${fnText(M02, 'is_worker')}
${fnText(M02, 'data_owner_id')}
${fnText(M94, 'pr_is_office')}
${fnText(M111, 'profiles_guard')}
${fnText(M125, 'wr_boq_ids')}
${fnText(M81, 'public\.dacs_try_uuid')}
create trigger profiles_guard_trg before update on profiles for each row execute function profiles_guard();
-- stand-ins so 0130's overwrite policy on storage.objects (0110's, plus siteReports) can be created; nothing here is exercised
create schema storage;
create table storage.objects (bucket_id text, name text, owner_id text);
create function pur_buyer() returns boolean language sql stable as $$ select false $$;
-- settings: the live key/value table and its owner/staff policy (0002), so 0130's one extra read policy can be tested
create table settings (key text primary key, value jsonb, updated_at timestamptz default now());
alter table settings enable row level security;
create policy settings_admin on settings for all using (is_owner() or is_staff()) with check (is_owner() or is_staff());
grant select on settings to authenticated;
`;

const U = (n) => '00000000-0000-0000-0000-0000000000' + String(n).padStart(2, '0');
const OWNER = U(10), SUB = U(11), STAFF = U(12), STAFF_OJT = U(13), SUP1 = U(21), SUP2 = U(22), SUP_OFF = U(23),
  WORKER = U(31), TL = U(32), CLIENT = U(41), OTHER_OWNER = U(51), OTHER_SUP = U(52);
let opSeq = 0;
const op = () => '40000000-0000-0000-0000-' + String(++opSeq).padStart(12, '0');

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function assert(c, m) { if (!c) throw new Error(m); }
// jsonb does not keep key order, so objects are compared with their keys sorted.
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x))
  ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : x);
function eq(a, b, m) { if (canon(a) !== canon(b)) throw new Error((m || 'not equal') + ': ' + canon(a) + ' !== ' + canon(b)); }

const db = new PGlite();
await db.exec(BASE);
await db.exec(`insert into profiles (id, role, owner_id, status, display_name, email) values
  ('${OWNER}', 'owner', null, 'active', 'Owner', 'owner@dacs.test'),
  ('${SUB}', 'owner', '${OWNER}', 'active', 'Sub', 'sub@dacs.test'),
  ('${STAFF}', 'staff', '${OWNER}', 'active', 'Ana', 'staff@dacs.test'),
  ('${STAFF_OJT}', 'staff', '${OWNER}', 'active', 'Intern', 'ojt@dacs.test'),
  ('${SUP1}', 'supervisor', '${OWNER}', 'active', 'Sup One', 'sup1@dacs.test'),
  ('${SUP2}', 'supervisor', '${OWNER}', 'active', 'Sup Two', 'sup2@dacs.test'),
  ('${SUP_OFF}', 'supervisor', '${OWNER}', 'inactive', 'Sup Off', 'supoff@dacs.test'),
  ('${WORKER}', 'worker', '${OWNER}', 'active', 'Mark', null),
  ('${TL}', 'teamLeader', '${OWNER}', 'active', 'Tony', null),
  ('${CLIENT}', 'client', '${OWNER}', 'active', 'Client', 'client@x.test'),
  ('${OTHER_OWNER}', 'owner', null, 'active', 'Olga', 'other@x.test'),
  ('${OTHER_SUP}', 'supervisor', '${OTHER_OWNER}', 'active', 'Other Sup', 'osup@x.test');`);

const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const all = async (sql, params = []) => (await db.query(sql, params)).rows;
const as = (uid) => db.exec(`select set_config('test.uid', '${uid}', false)`);
const callAs = async (uid, sql, params = []) => { await as(uid); return (await one(sql, params)).r; };
async function code(promise) { try { await promise; return 'no error'; } catch (e) { return e.message; } }
async function refused(promise, want, m) {
  const got = await code(promise);
  assert(got.includes(want), (m || 'refused') + ': expected ' + want + ', got ' + got);
}

// Sites
const F1 = (await one(`insert into folders (owner_id, name) values ($1, 'Site Alpha') returning id`, [OWNER])).id;
const F2 = (await one(`insert into folders (owner_id, name) values ($1, 'Site Beta') returning id`, [OWNER])).id;
const F3 = (await one(`insert into folders (owner_id, name, completed_at) values ($1, 'Site Done', now()) returning id`, [OWNER])).id;
const F1_SUB = (await one(`insert into folders (owner_id, name, parent_folder_id) values ($1, 'Phase 2', $2) returning id`, [OWNER, F1])).id;
const F_OTHER = (await one(`insert into folders (owner_id, name) values ($1, 'Other Co Site') returning id`, [OTHER_OWNER])).id;
const P1 = (await one(`insert into construction_projects (project_name, client_name, owner_id, status) values (null, 'Client House', $1, 'active') returning id`, [OWNER])).id;
const P2 = (await one(`insert into construction_projects (project_name, client_name, owner_id, status) values ('Named Villa', 'X', null, 'active') returning id`)).id;
await one(`insert into construction_projects (project_name, client_name, owner_id, status) values ('Finished', 'Y', $1, 'completed') returning id`, [OWNER]);

// Apply the migration VERBATIM (twice: it must be re-runnable).
await db.exec(M130);
await db.exec(M130);
// 0148 restates the report start; its alerts are tested in al_alerts.pglite.mjs.
await db.exec(fnText(M148, 'sr_report_start_at'));

const events = (user) => all(`select action, project_system, project_id, by_user from sr_role_events where user_id = $1 order by id`, [user]);

console.log('A. Closed tables');
await test('A1 every sr_ table has RLS on and no policy', async () => {
  const t = await all(`select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
                        where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'sr\\_%' order by 1`);
  eq(t.map(r => r.relname), ['sr_need_events', 'sr_needs', 'sr_push_subscriptions', 'sr_replies', 'sr_report_events',
    'sr_reports', 'sr_role_events', 'sr_settings', 'sr_supervisor_sites'], 'nine tables');
  assert(t.every(r => r.relrowsecurity), 'RLS on for every table');
  eq(Number((await one(`select count(*) n from pg_policies where tablename like 'sr\\_%'`)).n), 0, 'no policy');
});
await test('A2 authenticated cannot select sr_reports', async () => {
  await db.exec('set role authenticated');
  try { await refused(db.query('select * from sr_reports'), 'permission denied'); }
  finally { await db.exec('reset role'); }
});
await test('A3 function grants: authenticated only on the granted set, anon on none', async () => {
  const GRANTED = ['sr_is_supervisor', 'sr_supervisor_list', 'sr_assign_site', 'sr_unassign_site', 'sr_set_due_time',
    'sr_home', 'sr_report_start', 'sr_report_send', 'sr_report_get', 'sr_my_history',
    'sr_need_raise', 'sr_need_cancel', 'sr_need_take', 'sr_need_done', 'sr_need_cant', 'sr_needs_board', 'sr_reply', 'sr_day',
    'sr_file_ok', 'sr_push_save', 'sr_push_remove', 'sr_push_has'];
  const fns = await all(`select p.proname, p.oid::regprocedure::text sig,
      has_function_privilege('authenticated', p.oid, 'execute') auth_ok, has_function_privilege('anon', p.oid, 'execute') anon_ok
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname like 'sr\_%' order by 1`);
  assert(fns.length >= 18, 'found the sr_ functions: ' + fns.length);
  for (const f of fns) {
    eq(f.auth_ok, GRANTED.includes(f.proname), 'authenticated on ' + f.sig);
    eq(f.anon_ok, false, 'anon on ' + f.sig);
  }
  for (const g of GRANTED) assert(fns.some(f => f.proname === g), g + ' exists');
});

console.log('B. Who is who');
await test('B1 sr_office: owner and staff yes; worker, TL, client, supervisor OFFICE_ONLY', async () => {
  eq(await callAs(OWNER, `select sr_office() r`), OWNER, 'owner');
  eq(await callAs(STAFF, `select sr_office() r`), OWNER, 'staff -> company');
  eq(await callAs(SUB, `select sr_office() r`), OWNER, 'sub-owner -> its owner_id (R7)');
  for (const u of [WORKER, TL, CLIENT, SUP1]) await refused(callAs(u, `select sr_office() r`), 'OFFICE_ONLY', u);
});
await test('B3 sr_office works before 0129 (no ojt_accounts table)', async () => {
  eq((await one(`select to_regclass('public.ojt_accounts') t`)).t, null, 'table absent');
  eq(await callAs(STAFF_OJT, `select sr_office() r`), OWNER);
  eq(await callAs(STAFF, `select sr_is_ojt($1) r`, [STAFF_OJT]), false);
});
await test('B2 sr_office refuses OJT staff once ojt_accounts exists', async () => {
  await db.exec(`create table ojt_accounts (user_id uuid primary key, owner_id uuid);
                 insert into ojt_accounts values ('${STAFF_OJT}', '${OWNER}')`);
  await refused(callAs(STAFF_OJT, `select sr_office() r`), 'OFFICE_ONLY');
  eq(await callAs(STAFF, `select sr_office() r`), OWNER, 'other staff still office');
});
await test('B4 sr_supervisor_owner: SUP1 -> OWNER; SUP_OFF, STAFF SUPERVISOR_ONLY', async () => {
  eq(await callAs(SUP1, `select sr_supervisor_owner() r`), OWNER);
  eq(await callAs(SUP1, `select sr_is_supervisor() r`), true);
  await refused(callAs(SUP_OFF, `select sr_supervisor_owner() r`), 'SUPERVISOR_ONLY');
  await refused(callAs(STAFF, `select sr_supervisor_owner() r`), 'SUPERVISOR_ONLY');
  eq(await callAs(SUP_OFF, `select sr_is_supervisor() r`), false);
});

console.log('C. Sites');
const assign = (uid, user, sys, proj, o = op()) => callAs(uid, `select sr_assign_site($1, $2, $3, $4) r`, [o, user, sys, proj]);
await test('C1 only the main owner assigns: SUB, STAFF -> MAIN_OWNER_ONLY', async () => {
  await refused(assign(SUB, SUP1, 'pc', F1), 'MAIN_OWNER_ONLY', 'sub-owner');
  await refused(assign(STAFF, SUP1, 'pc', F1), 'MAIN_OWNER_ONLY', 'staff');
  await refused(callAs(STAFF, `select sr_supervisor_list() r`), 'MAIN_OWNER_ONLY', 'list');
  await refused(callAs(STAFF, `select sr_unassign_site($1, 'pc', $2) r`, [op(), F1]), 'MAIN_OWNER_ONLY', 'unassign');
});
await test('C2 assign F1 to SUP1, then to SUP2: one live row, SUP1 site_removed + SUP2 site_assigned logged', async () => {
  eq((await assign(OWNER, SUP1, 'pc', F1)).repeated, false);
  eq((await events(SUP1)).map(e => e.action), ['site_assigned']);
  eq((await assign(OWNER, SUP2, 'pc', F1)).ok, true);
  const live = await all(`select supervisor_id from sr_supervisor_sites where project_id = $1 and removed_at is null`, [F1]);
  eq(live.map(r => r.supervisor_id), [SUP2], 'one live row');
  eq((await events(SUP1)).map(e => e.action), ['site_assigned', 'site_removed']);
  eq((await events(SUP2)).map(e => e.action), ['site_assigned']);
  eq((await events(SUP2))[0].by_user, OWNER, 'by_user is the owner');
  const old = await one(`select removed_by, removed_at from sr_supervisor_sites where supervisor_id = $1`, [SUP1]);
  assert(old.removed_at && old.removed_by === OWNER, 'old row closed by the owner');
});
await test('C3 same op twice -> repeated:true, one event', async () => {
  const o = op();
  eq((await assign(OWNER, SUP1, 'pc', F2, o)).repeated, false);
  eq((await assign(OWNER, SUP1, 'pc', F2, o)).repeated, true);
  eq(Number((await one(`select count(*) n from sr_role_events where op_id = $1`, [o])).n), 1);
  eq(Number((await one(`select count(*) n from sr_supervisor_sites where project_id = $1`, [F2])).n), 1);
  const u = op();
  eq((await callAs(OWNER, `select sr_unassign_site($1, 'pc', $2) r`, [u, F2])).repeated, false);
  eq((await callAs(OWNER, `select sr_unassign_site($1, 'pc', $2) r`, [u, F2])).repeated, true);
  eq(Number((await one(`select count(*) n from sr_supervisor_sites where project_id = $1 and removed_at is null`, [F2])).n), 0);
});
await test('C4 NOT_A_SITE for F3 (completed), a sub-folder, OTHER_OWNER folder; NOT_A_SUPERVISOR for WORKER, OTHER_SUP', async () => {
  await refused(assign(OWNER, SUP1, 'pc', F3), 'NOT_A_SITE', 'completed');
  await refused(assign(OWNER, SUP1, 'pc', F1_SUB), 'NOT_A_SITE', 'sub-folder');
  await refused(assign(OWNER, SUP1, 'pc', F_OTHER), 'NOT_A_SITE', 'other company');
  await refused(assign(OWNER, SUP1, 'pm', F1), 'NOT_A_SITE', 'wrong system');
  await refused(assign(OWNER, WORKER, 'pc', F2), 'NOT_A_SUPERVISOR', 'worker');
  await refused(assign(OWNER, OTHER_SUP, 'pc', F2), 'NOT_A_SUPERVISOR', 'other company supervisor');
  await refused(assign(OWNER, SUP_OFF, 'pc', F2), 'NOT_A_SUPERVISOR', 'inactive supervisor');
});
await test('C5 sr_company_sites lists F1, F2, P1 (not F3), names from project_name/client_name', async () => {
  const rows = await all(`select project_system s, project_id id, name from sr_company_sites($1) order by s, name`, [OWNER]);
  eq(rows, [{ s: 'pc', id: F1, name: 'Site Alpha' }, { s: 'pc', id: F2, name: 'Site Beta' },
            { s: 'pm', id: P1, name: 'Client House' }, { s: 'pm', id: P2, name: 'Named Villa' }]);
  eq(await callAs(OWNER, `select sr_site_name($1, 'pc', $2) r`, [OWNER, F3]), null, 'completed has no name');
  const list = await callAs(OWNER, `select sr_supervisor_list() r`);
  eq(list.due_time, '17:00');
  eq(list.sites.length, 4);
  eq(list.sites.find(s => s.project_id === F1).supervisor_id, SUP2);
  eq(list.supervisors.length, 3, 'three supervisors of this company');
  assert(list.log.length > 0 && list.log[0].user_name, 'log has names');
});
await test('C6 sr_set_due_time: "16:30" ok, "11:00" and "5pm" BAD_DUE_TIME, staff MAIN_OWNER_ONLY', async () => {
  eq((await callAs(OWNER, `select sr_set_due_time('16:30') r`)).due_time, '16:30');
  eq(await callAs(OWNER, `select to_char(sr_due_time($1), 'HH24:MI') r`, [OWNER]), '16:30');
  await refused(callAs(OWNER, `select sr_set_due_time('11:00') r`), 'BAD_DUE_TIME');
  await refused(callAs(OWNER, `select sr_set_due_time('5pm') r`), 'BAD_DUE_TIME');
  await refused(callAs(OWNER, `select sr_set_due_time('23:30') r`), 'BAD_DUE_TIME');
  await refused(callAs(STAFF, `select sr_set_due_time('16:00') r`), 'MAIN_OWNER_ONLY');
  eq(await callAs(OWNER, `select to_char(sr_due_time($1), 'HH24:MI') r`, [OWNER]), '16:30', 'unchanged by refusals');
});

console.log('D. Profile guard');
await test('D1 STAFF updating SUP1 status -> MAIN_OWNER_ONLY', async () => {
  await as(STAFF);
  await refused(db.query(`update profiles set status = 'inactive' where id = $1`, [SUP1]), 'MAIN_OWNER_ONLY');
  eq((await one(`select status from profiles where id = $1`, [SUP1])).status, 'active');
});
await test('D2 main owner deactivates SUP1: open sites closed, events site_removed + deactivated', async () => {
  await assign(OWNER, SUP1, 'pc', F2);
  await assign(OWNER, SUP1, 'pm', P1);
  const before = (await events(SUP1)).length;
  await as(OWNER);
  await db.query(`update profiles set status = 'inactive' where id = $1`, [SUP1]);
  eq(Number((await one(`select count(*) n from sr_supervisor_sites where supervisor_id = $1 and removed_at is null`, [SUP1])).n), 0);
  const ev = (await events(SUP1)).slice(before);
  eq(ev.map(e => e.action), ['site_removed', 'site_removed', 'deactivated']);
  eq(ev[2].by_user, OWNER);
  eq(await callAs(SUP1, `select sr_is_supervisor() r`), false, 'inactive supervisor');
});
await test('D3 reactivating logs reactivated and restores no site', async () => {
  const before = (await events(SUP1)).length;
  await as(OWNER);
  await db.query(`update profiles set status = 'active' where id = $1`, [SUP1]);
  eq((await events(SUP1)).slice(before).map(e => e.action), ['reactivated']);
  eq(Number((await one(`select count(*) n from sr_supervisor_sites where supervisor_id = $1 and removed_at is null`, [SUP1])).n), 0);
  // no signed-in user (service role / SQL editor): allowed, by_user null
  await db.exec(`select set_config('test.uid', '', false)`);
  await db.query(`update profiles set status = 'inactive' where id = $1`, [SUP2]);
  const last = (await events(SUP2)).at(-1);
  eq(last.action, 'deactivated'); eq(last.by_user, null, 'service-role change has no by_user');
});
await test('D4 a worker status change is untouched by the trigger', async () => {
  await as(STAFF);
  const n = Number((await one(`select count(*) n from sr_role_events`)).n);
  await db.query(`update profiles set status = 'inactive' where id = $1`, [WORKER]);
  eq(Number((await one(`select count(*) n from sr_role_events`)).n), n, 'no event');
  eq((await one(`select status from profiles where id = $1`, [WORKER])).status, 'inactive');
});

await test('D5 STAFF cannot change a supervisor role first to dodge the status guard', async () => {
  await as(STAFF);
  await refused(db.query(`update profiles set role = 'worker' where id = $1`, [SUP1]), 'client and partner');
  eq((await one(`select role from profiles where id = $1`, [SUP1])).role, 'supervisor');
  await assign(OWNER, SUP1, 'pc', F2);
  await as(STAFF);
  await refused(db.query(`update profiles set role = 'worker', status = 'inactive' where id = $1`, [SUP1]), 'client and partner');
  eq((await one(`select role, status from profiles where id = $1`, [SUP1])), { role: 'supervisor', status: 'active' });
  eq(Number((await one(`select count(*) n from sr_supervisor_sites where supervisor_id = $1 and removed_at is null`, [SUP1])).n), 1, 'site kept');
});

// ── E–G fixtures ────────────────────────────────────────────────────
// Days: Fri 12-04, Sat 12-05, Sun 12-06, Mon 12-07 ... Thu 12-10. Manila 16:00 is 08:00Z.
const SUP3 = U(24), WORKER2 = U(33), NONAME = U(34), W_OTHER = U(53);
await as(OWNER);
await db.exec(`insert into profiles (id, role, owner_id, status, display_name, email) values
  ('${SUP3}', 'supervisor', '${OWNER}', 'active', 'Sup Three', 'sup3@dacs.test'),
  ('${WORKER2}', 'worker', '${OWNER}', 'active', 'Intern Worker', null),
  ('${W_OTHER}', 'worker', '${OTHER_OWNER}', 'active', 'Other Worker', null),
  ('${NONAME}', 'staff', '${OWNER}', 'active', null, 'noname@leak.test');
  insert into ojt_accounts values ('${WORKER2}', '${OWNER}');
  update profiles set status = 'active' where id in ('${SUP1}', '${SUP2}', '${WORKER}');`);
const F4 = (await one(`insert into folders (owner_id, name) values ($1, 'Site Gamma') returning id`, [OWNER])).id;
// Put the site rows exactly where a test wants them, dated well before the test days.
async function setSites(rows) {
  await db.exec(`delete from sr_supervisor_sites`);
  for (const [sup, sys, proj] of rows)
    await db.query(`insert into sr_supervisor_sites (owner_id, supervisor_id, project_system, project_id, assigned_by, assigned_at)
                    values ($1, $2, $3, $4, $1, '2026-11-01T00:00:00+08')`, [OWNER, sup, sys, proj]);
}
const AT = {
  sat16: '2026-12-05T08:00:00Z', sat17: '2026-12-05T09:00:00Z', sunNoon: '2026-12-06T04:00:00Z',
  mon11: '2026-12-07T03:00:00Z', mon1720: '2026-12-07T09:20:00Z', tue1640: '2026-12-08T08:40:00Z',
  wed11: '2026-12-09T03:00:00Z', wed13: '2026-12-09T05:00:00Z', thu11: '2026-12-10T03:00:00Z',
};
const photo = (sys, proj, n = 1) => `siteReports/${OWNER}/${sys}/${proj}/50000000-0000-0000-0000-` + String(n).padStart(12, '0') + '.jpg';
const rep = (day, sys, proj, over = {}) => ({
  kind: 'report', day,
  work: [{ text: 'Pouring slab', boq_item_id: null, from_plan: false, state: 'done', reason: null, note: '' }],
  photos: [photo(sys, proj)],
  workers: { timed_in: [], added: [], removed: [] },
  problems: { tags: ['none'], note: '' },
  visitors: [], safety: { incident: false, note: '' },
  plan: [{ text: 'Rebar', boq_item_id: null }], crew: [WORKER], ...over });
const send = (uid, at, o, sys, proj, body) =>
  callAs(uid, `select sr_report_send_at($1::uuid, $2::timestamptz, $3::uuid, $4, $5::uuid, $6::jsonb) r`, [uid, at, o, sys, proj, JSON.stringify(body)]);
const status = (sys, proj, day, at) => callAs(OWNER, `select sr_status($1::uuid, $2, $3::uuid, $4::date, $5::timestamptz) r`, [OWNER, sys, proj, day, at]);
const start = (uid, at, sys, proj) => callAs(uid, `select sr_report_start_at($1::uuid, $2::timestamptz, $3, $4::uuid) r`, [uid, at, sys, proj]);
const home = (uid, at) => callAs(uid, `select sr_home_at($1::uuid, $2::timestamptz) r`, [uid, at]);
const hist = (uid, at, before) => callAs(uid, `select sr_my_history_at($1::uuid, $2::timestamptz, $3::date) r`, [uid, at, before]);
const reportRows = (proj) => all(`select id, kind, sent_by, edited_by, edited_at, report_day::text d from sr_reports where project_id = $1 order by report_day`, [proj]);
async function refusedDetail(promise, want, detail) {
  let err; try { await promise; } catch (e) { err = e; }
  assert(err && err.message.includes(want), 'expected ' + want + ', got ' + (err ? err.message : 'no error'));
  if (detail !== undefined) eq(err.detail, detail, want + ' detail');
}

await callAs(OWNER, `select sr_set_due_time('17:00') r`);
await setSites([[SUP1, 'pc', F1], [SUP1, 'pm', P1], [SUP2, 'pc', F2]]);

console.log('E. Status and sending');
await test('E1 Sat 16:00 no report -> not_sent; Sat 17:00 -> late; Sat next day -> not_sent', async () => {
  eq((await status('pc', F1, '2026-12-05', AT.sat16)).status, 'not_sent', '16:00');
  eq((await status('pc', F1, '2026-12-05', AT.sat17)).status, 'late', '17:00');
  eq((await status('pc', F1, '2026-12-05', AT.sunNoon)).status, 'not_sent', 'next day');
  eq((await status('pc', F1, '2026-12-04', AT.sat17)).status, 'not_sent', 'yesterday');
});
await test('E2 Sun no report -> not_expected; Sun report allowed and shows sent', async () => {
  eq((await status('pm', P1, '2026-12-06', AT.sunNoon)).status, 'not_expected');
  const r = await send(SUP1, AT.sunNoon, op(), 'pm', P1, rep('2026-12-06', 'pm', P1));
  eq(r.status, 'sent'); eq(r.day, '2026-12-06'); eq(r.repeated, false);
  const s = await status('pm', P1, '2026-12-06', AT.sunNoon);
  eq(s.status, 'sent'); eq(s.kind, 'report'); eq(s.sent_late, false); assert(s.report_id === r.report_id, 'report id');
});
await test('E3 site with no supervisor that day -> not_expected; completed folder start -> NOT_A_SITE', async () => {
  eq((await status('pm', P2, '2026-12-08', AT.wed11)).status, 'not_expected', 'unassigned site');
  eq((await status('pc', F1, '2026-10-30', AT.sat17)).status, 'not_expected', 'before the assignment');
  await refused(start(SUP1, AT.mon11, 'pc', F3), 'NOT_A_SITE', 'completed folder');
  await refused(start(SUP1, AT.mon11, 'pc', F_OTHER), 'NOT_A_SITE', 'other company');
});
await test('E4 send twice same day: one row, events sent then edited, edited_by set', async () => {
  const a = await send(SUP1, AT.mon11, op(), 'pc', F1, rep('2026-12-07', 'pc', F1));
  eq(a.status, 'sent'); eq(a.edited_at, null);
  const b = await send(SUP1, AT.mon1720, op(), 'pc', F1, rep('2026-12-07', 'pc', F1, { visitors: ['Engr. Cruz'] }));
  assert(b.report_id === a.report_id, 'same report'); eq(b.repeated, false); assert(b.edited_at, 'edited_at set');
  const rows = await reportRows(F1);
  eq(rows.length, 1, 'one row'); eq(rows[0].edited_by, SUP1);
  eq((await one(`select body -> 'visitors' v from sr_reports where id = $1`, [a.report_id])).v, ['Engr. Cruz'], 'body replaced');
  eq((await all(`select action from sr_report_events where report_id = $1 order by id`, [a.report_id])).map(r => r.action), ['sent', 'edited']);
});
await test('E5 same op repeated -> repeated:true, no new event', async () => {
  const o = op();
  const a = await send(SUP1, AT.mon11, o, 'pc', F1, rep('2026-12-07', 'pc', F1));
  const n = Number((await one(`select count(*) n from sr_report_events`)).n);
  const b = await send(SUP1, AT.mon11, o, 'pc', F1, rep('2026-12-07', 'pc', F1, { visitors: ['changed'] }));
  eq(b.repeated, true); assert(b.report_id === a.report_id, 'same report');
  eq(Number((await one(`select count(*) n from sr_report_events`)).n), n, 'no new event');
  eq((await one(`select body -> 'visitors' v from sr_reports where id = $1`, [a.report_id])).v, [], 'the repeat changed nothing');
  await refused(send(SUP2, AT.mon11, o, 'pc', F2, rep('2026-12-07', 'pc', F2)), 'BAD_OP', 'op of another supervisor');
  await refused(send(SUP1, AT.mon11, null, 'pc', F1, rep('2026-12-07', 'pc', F1)), 'BAD_OP', 'null op');
});
await test('E6 sent at 17:20 -> sent, sent_late:true; due time 16:30 setting moves late', async () => {
  const r = await send(SUP2, AT.mon1720, op(), 'pc', F2, rep('2026-12-07', 'pc', F2));
  eq(r.status, 'sent');
  eq((await status('pc', F2, '2026-12-07', AT.mon1720)).sent_late, true, 'late at 17:20 vs 17:00');
  await send(SUP1, AT.tue1640, op(), 'pc', F1, rep('2026-12-08', 'pc', F1));
  eq((await status('pc', F1, '2026-12-08', AT.tue1640)).sent_late, false, '16:40 vs 17:00');
  await callAs(OWNER, `select sr_set_due_time('16:30') r`);
  try { eq((await status('pc', F1, '2026-12-08', AT.tue1640)).sent_late, true, '16:40 vs 16:30'); }
  finally { await callAs(OWNER, `select sr_set_due_time('17:00') r`); }
});
await test('E7 body.day = yesterday -> DAY_CLOSED (Review Focus 1)', async () => {
  await refused(send(SUP1, AT.wed11, op(), 'pc', F1, rep('2026-12-08', 'pc', F1)), 'DAY_CLOSED', 'yesterday');
  await refused(send(SUP1, AT.wed11, op(), 'pc', F1, rep('2026-12-10', 'pc', F1)), 'DAY_CLOSED', 'tomorrow');
  await refused(send(SUP1, AT.wed11, op(), 'pc', F1, rep('not-a-day', 'pc', F1)), 'BAD_REPORT', 'garbage day');
  eq((await reportRows(F1)).map(r => r.d), ['2026-12-07', '2026-12-08'], 'nothing written');
});
await test('E8 SUP2 sends for SUP1 site -> NOT_YOUR_SITE; after reassignment SUP2 edits, edited_by = SUP2', async () => {
  const a = await send(SUP1, AT.wed11, op(), 'pc', F1, rep('2026-12-09', 'pc', F1));
  await refused(send(SUP2, AT.wed13, op(), 'pc', F1, rep('2026-12-09', 'pc', F1)), 'NOT_YOUR_SITE', 'SUP2 on SUP1 site');
  await refused(send(WORKER, AT.wed13, op(), 'pc', F1, rep('2026-12-09', 'pc', F1)), 'SUPERVISOR_ONLY', 'worker');
  await assign(OWNER, SUP2, 'pc', F1);
  await db.exec(`update sr_supervisor_sites set removed_at = '2026-12-09T00:00:00+08' where supervisor_id = '${SUP1}' and project_id = '${F1}';
                 update sr_supervisor_sites set assigned_at = '2026-12-09T00:00:00+08' where supervisor_id = '${SUP2}' and project_id = '${F1}' and removed_at is null`);
  await refused(send(SUP1, AT.wed13, op(), 'pc', F1, rep('2026-12-09', 'pc', F1)), 'NOT_YOUR_SITE', 'SUP1 lost it');
  const b = await send(SUP2, AT.wed13, op(), 'pc', F1, rep('2026-12-09', 'pc', F1, { visitors: ['x'] }));
  assert(b.report_id === a.report_id, 'same report');
  const row = (await reportRows(F1)).find(r => r.d === '2026-12-09');
  eq(row.sent_by, SUP1, 'sent_by stays'); eq(row.edited_by, SUP2, 'edited_by is the new supervisor');
  await setSites([[SUP1, 'pc', F1], [SUP1, 'pm', P1], [SUP2, 'pc', F2]]);
});
await test('E9 no_work: holiday ok; other without note NOTE_REQUIRED; then a full report replaces it', async () => {
  await refused(send(SUP2, AT.wed11, op(), 'pc', F2, { kind: 'no_work', day: '2026-12-09', reason: 'other', note: ' ' }), 'NOTE_REQUIRED');
  await refusedDetail(send(SUP2, AT.wed11, op(), 'pc', F2, { kind: 'no_work', day: '2026-12-09', reason: 'sick' }), 'BAD_REPORT', 'reason');
  const r = await send(SUP2, AT.wed11, op(), 'pc', F2, { kind: 'no_work', day: '2026-12-09', reason: 'holiday', note: '', junk: 1 });
  eq(r.status, 'no_work');
  eq((await one(`select body b from sr_reports where id = $1`, [r.report_id])).b, { kind: 'no_work', day: '2026-12-09', reason: 'holiday', note: '' }, 'stored shape, junk dropped');
  eq((await status('pc', F2, '2026-12-09', '2026-12-09T12:00:00Z')).status, 'no_work', 'stays no_work after the due time');
  const f = await send(SUP2, AT.wed13, op(), 'pc', F2, rep('2026-12-09', 'pc', F2));
  assert(f.report_id === r.report_id, 'replaced in place'); eq(f.status, 'sent');
  eq((await one(`select kind from sr_reports where id = $1`, [r.report_id])).kind, 'report');
  eq((await all(`select action from sr_report_events where report_id = $1 order by id`, [r.report_id])).map(x => x.action), ['sent', 'edited']);
});

await test('E10 a replayed op returns its OWN first answer, not the current state', async () => {
  const FRI = '2026-12-11T02:00:00Z', FRI2 = '2026-12-11T03:00:00Z';
  const oA = op(), oB = op();
  const a = await send(SUP2, FRI, oA, 'pc', F2, { kind: 'no_work', day: '2026-12-11', reason: 'rain', note: '' });
  eq(a.status, 'no_work'); eq(a.edited_at, null);
  const b = await send(SUP2, FRI2, oB, 'pc', F2, rep('2026-12-11', 'pc', F2));
  eq(b.status, 'sent'); assert(b.edited_at, 'B edited');
  const ra = await send(SUP2, '2026-12-11T09:00:00Z', oA, 'pc', F2, rep('2026-12-11', 'pc', F2));
  eq(ra.repeated, true); eq(ra.status, 'no_work', "A's status"); eq(ra.edited_at, null, "A's edited_at"); eq(ra.sent_late, false);
  assert(ra.report_id === a.report_id, 'same report');
  const rb = await send(SUP2, '2026-12-11T09:00:00Z', oB, 'pc', F2, rep('2026-12-11', 'pc', F2));
  eq(rb.status, 'sent'); assert(rb.edited_at, "B's edited_at");
  eq((await all(`select action from sr_report_events where report_id = $1`, [a.report_id])).length, 2, 'no new events');
});
await test('E11 sent_late counts from the first time the row became a report (R10a)', async () => {
  // no work at 16:55 Manila, the real report at 21:00 the same day: late, not "on time"
  await send(SUP2, '2026-12-08T08:55:00Z', op(), 'pc', F2, { kind: 'no_work', day: '2026-12-08', reason: 'rain', note: '' });
  eq((await status('pc', F2, '2026-12-08', '2026-12-08T09:30:00Z')).sent_late, false, 'no_work is never late');
  const r = await send(SUP2, '2026-12-08T13:00:00Z', op(), 'pc', F2, rep('2026-12-08', 'pc', F2));
  eq(r.status, 'sent'); eq(r.sent_late, true, 'send result');
  eq((await status('pc', F2, '2026-12-08', '2026-12-08T14:00:00Z')).sent_late, true, 'status');
  eq((await callAs(OWNER, `select sr_report_get($1::uuid) r`, [r.report_id])).sent_late, true, 'report_get');
  // an early report edited after the due time stays on time
  const early = await send(SUP1, '2026-12-08T04:00:00Z', op(), 'pc', F1, rep('2026-12-08', 'pc', F1));
  const edit = await send(SUP1, '2026-12-08T13:00:00Z', op(), 'pc', F1, rep('2026-12-08', 'pc', F1, { visitors: ['late edit'] }));
  eq(edit.sent_late, false); assert(early.report_id === edit.report_id, 'same report');
});

await test('E12 no_work turned into a report: sent_at is the conversion time and agrees with sent_late; a later edit keeps it', async () => {
  const D15 = '2026-12-15';
  await send(SUP1, '2026-12-15T00:05:00Z', op(), 'pc', F1, { kind: 'no_work', day: D15, reason: 'rain', note: '' });
  const r = await send(SUP1, '2026-12-15T09:30:00Z', op(), 'pc', F1, rep(D15, 'pc', F1));
  eq(r.status, 'sent');
  eq(new Date(r.sent_at).toISOString(), '2026-12-15T09:30:00.000Z', 'sent_at moved to 17:30 Manila');
  eq(r.sent_late, true, 'late from the conversion time');
  const e = await send(SUP1, '2026-12-15T10:00:00Z', op(), 'pc', F1, rep(D15, 'pc', F1, { visitors: ['edit'] }));
  eq(new Date(e.sent_at).toISOString(), '2026-12-15T09:30:00.000Z', 'a same-kind edit keeps sent_at');
  assert(e.edited_at, 'edited_at set');
});

console.log('F. Validation');
const line = (o) => ({ text: 'Wall', boq_item_id: null, from_plan: false, state: 'done', reason: null, note: '', ...o });
const sF = (over) => send(SUP1, AT.thu11, op(), 'pc', F1, rep('2026-12-10', 'pc', F1, over));
await test('F1 PHOTO_REQUIRED, REASON_REQUIRED, NOTE_REQUIRED (each case above)', async () => {
  await refused(sF({ photos: [] }), 'PHOTO_REQUIRED', 'empty photos');
  await refused(sF({ photos: undefined }), 'PHOTO_REQUIRED', 'no photos key');
  await refused(sF({ work: [line({ state: 'not_yet' })] }), 'REASON_REQUIRED', 'not_yet without reason');
  await refused(sF({ work: [line({ state: 'not_yet', reason: '' })] }), 'REASON_REQUIRED', 'blank reason');
  await refused(sF({ work: [line({ state: 'not_yet', reason: 'other', note: '  ' })] }), 'NOTE_REQUIRED', 'reason other');
  await refusedDetail(sF({ work: [line({ state: 'not_yet', reason: 'sleepy' })] }), 'BAD_REPORT', 'work.reason');
  await refused(sF({ problems: { tags: ['other'], note: '' } }), 'NOTE_REQUIRED', 'problem other');
  await refused(sF({ safety: { incident: true, note: '' } }), 'NOTE_REQUIRED', 'incident');
  await refused(send(SUP1, AT.thu11, op(), 'pc', F1, { kind: 'no_work', day: '2026-12-10', reason: 'other' }), 'NOTE_REQUIRED', 'no_work other');
  // the happy variants of the same fields
  const ok = await sF({ work: [line({ state: 'not_yet', reason: 'rain' }), line({ state: 'ongoing', reason: 'rain' })],
    problems: { tags: ['rain', 'other'], note: 'Typhoon' }, safety: { incident: true, note: 'Cut finger' } });
  eq(ok.status, 'sent');
  const stored = (await one(`select body b from sr_reports where id = $1`, [ok.report_id])).b;
  eq(stored.work[0].reason, 'rain'); eq(stored.work[1].reason, null, 'reason is stored null unless not_yet');
  await db.query(`delete from sr_report_events where report_id = $1`, [ok.report_id]);
  await db.query(`delete from sr_reports where id = $1`, [ok.report_id]);
});
await test('F2 BAD_REPORT: 41 work lines, 7 photos, none+rain, crew id of OTHER company, text 201 chars', async () => {
  await refusedDetail(sF({ work: Array.from({ length: 41 }, () => line()) }), 'BAD_REPORT', 'work');
  await refusedDetail(sF({ work: [] }), 'BAD_REPORT', 'work');
  await refusedDetail(sF({ photos: Array.from({ length: 7 }, (_, i) => photo('pc', F1, i + 1)) }), 'BAD_REPORT', 'photos');
  await refusedDetail(sF({ problems: { tags: ['none', 'rain'], note: '' } }), 'BAD_REPORT', 'problems.tags');
  await refusedDetail(sF({ problems: { tags: ['flood'], note: '' } }), 'BAD_REPORT', 'problems.tags');
  await refusedDetail(sF({ crew: [W_OTHER] }), 'BAD_REPORT', 'crew');
  await refusedDetail(sF({ crew: [WORKER2] }), 'BAD_REPORT', 'crew');   // OJT intern is not crew
  await refusedDetail(sF({ crew: [CLIENT] }), 'BAD_REPORT', 'crew');
  await refusedDetail(sF({ work: [line({ text: 'x'.repeat(201) })] }), 'BAD_REPORT', 'work.text');
  await refusedDetail(sF({ work: [line({ text: '   ' })] }), 'BAD_REPORT', 'work.text');
  await refusedDetail(sF({ work: [line({ state: 'finished' })] }), 'BAD_REPORT', 'work.state');
  await refusedDetail(sF({ work: [line({ note: 'n'.repeat(301) })] }), 'BAD_REPORT', 'work.note');
  await refusedDetail(sF({ visitors: Array.from({ length: 11 }, () => 'v') }), 'BAD_REPORT', 'visitors');
  await refusedDetail(sF({ plan: Array.from({ length: 41 }, () => ({ text: 'p', boq_item_id: null })) }), 'BAD_REPORT', 'plan');
  await refusedDetail(sF({ workers: { timed_in: ['not-a-uuid'], added: [], removed: [] } }), 'BAD_REPORT', 'workers.timed_in');
  await refusedDetail(sF({ workers: { timed_in: [], added: [{ worker_id: null, name: '' }], removed: [] } }), 'BAD_REPORT', 'workers.added');
  await refusedDetail(send(SUP1, AT.thu11, op(), 'pc', F1, { kind: 'poem', day: '2026-12-10' }), 'BAD_REPORT', 'kind');
  await refusedDetail(send(SUP1, AT.thu11, op(), 'pc', F1, []), 'BAD_REPORT', 'body');
  await refusedDetail(send(SUP1, AT.thu11, op(), 'pc', F1, { kind: 'no_work', day: '2026-12-10', reason: 'sick' }), 'BAD_REPORT', 'reason');
  eq((await reportRows(F1)).filter(r => r.d === '2026-12-10').length, 0, 'nothing written');
});
await test('F3 a photo path for another site -> BAD_REPORT', async () => {
  const s = (p) => sF({ photos: [p] });
  await refusedDetail(s(photo('pc', F2)), 'BAD_REPORT', 'photos');                                   // other site
  await refusedDetail(s(photo('pm', F1)), 'BAD_REPORT', 'photos');                                   // other system
  await refusedDetail(s(photo('pc', F1).replace(OWNER, OTHER_OWNER)), 'BAD_REPORT', 'photos');       // other company
  await refusedDetail(s(photo('pc', F1).replace('.jpg', '.png')), 'BAD_REPORT', 'photos');
  await refusedDetail(s('siteReports/' + OWNER + '/pc/' + F1 + '/../x.jpg'), 'BAD_REPORT', 'photos');
  const ok = (p, o, sys, proj) => callAs(OWNER, `select sr_photo_path_ok($1::uuid, $2, $3::uuid, $4) r`, [o, sys, proj, p]);
  eq(await ok(photo('pc', F1), OWNER, 'pc', F1), true);
  eq(await ok(photo('pc', F1), OWNER, 'pc', F2), false);
  eq(await ok(null, OWNER, 'pc', F1), false, 'null path');
});

await test('F4 workers must be profiles of this company: other-company ids -> BAD_REPORT workers; staff and inactive are fine', async () => {
  const w = (o) => ({ timed_in: [], added: [], removed: [], ...o });
  await refusedDetail(sF({ workers: w({ removed: [W_OTHER] }) }), 'BAD_REPORT', 'workers');
  await refusedDetail(sF({ workers: w({ timed_in: [W_OTHER] }) }), 'BAD_REPORT', 'workers');
  await refusedDetail(sF({ workers: w({ added: [{ worker_id: W_OTHER, name: 'Sneaky' }] }) }), 'BAD_REPORT', 'workers');
  await refusedDetail(sF({ workers: w({ removed: ['60000000-0000-0000-0000-000000000002'] }) }), 'BAD_REPORT', 'workers');
  await refusedDetail(sF({ workers: w({ timed_in: [OTHER_SUP] }) }), 'BAD_REPORT', 'workers');
  const ok = await sF({ workers: w({ timed_in: [STAFF, NONAME], added: [{ worker_id: null, name: 'Temp' }, { worker_id: WORKER2, name: 'Intern' }] }) });
  eq(ok.status, 'sent');
  await db.query(`delete from sr_report_events where report_id = $1`, [ok.report_id]);
  await db.query(`delete from sr_reports where id = $1`, [ok.report_id]);
});

console.log('G. Prefill and reading');
await test('G1 start: plan from last report day, skipping a no_work day in between', async () => {
  await setSites([[SUP1, 'pc', F1], [SUP1, 'pm', P1], [SUP2, 'pc', F2], [SUP2, 'pm', P2]]);
  eq((await start(SUP2, AT.mon11, 'pm', P2)).plan_from, null, 'nothing before');
  await send(SUP2, AT.mon11, op(), 'pm', P2, rep('2026-12-07', 'pm', P2, { plan: [{ text: 'Tile bath', boq_item_id: 's9' }] }));
  await send(SUP2, AT.tue1640, op(), 'pm', P2, { kind: 'no_work', day: '2026-12-08', reason: 'rain', note: '' });
  await send(SUP2, AT.wed11, op(), 'pm', P2, { kind: 'no_work', day: '2026-12-09', reason: 'holiday', note: '' });
  const st = await start(SUP2, AT.thu11, 'pm', P2);
  eq(st.plan_from, '2026-12-07'); eq(st.plan, [{ text: 'Tile bath', boq_item_id: 's9' }]);
  eq(st.report, null, 'no report today yet'); eq(st.status, 'not_sent'); eq(st.day, '2026-12-10');
  eq(st.site, { system: 'pm', project_id: P2, name: 'Named Villa' }); assert(st.due_at, 'due_at');
  eq(st.needs_today, [], 'needs wait for Task 3');
  const today = await send(SUP2, AT.thu11, op(), 'pm', P2, rep('2026-12-10', 'pm', P2, { plan: [{ text: 'Paint', boq_item_id: null }] }));
  const st2 = await start(SUP2, AT.thu11, 'pm', P2);
  eq(st2.plan_from, '2026-12-07', "today's own report is not 'before today'");
  eq(st2.status, 'sent'); eq(st2.report.id, today.report_id); eq(st2.report.kind, 'report'); eq(st2.report.body.plan[0].text, 'Paint');
  const edge = await start(SUP2, '2026-12-10T17:30:00Z', 'pm', P2);   // Fri 01:30 Manila: a new day
  eq(edge.plan_from, '2026-12-10'); eq(edge.report, null);
});
await test('G2 start: timed_in only this site and day, abandoned excluded, pm site matched by pm id', async () => {
  const T = '2026-12-10', ghost = '60000000-0000-0000-0000-000000000001';
  const at = (w, name, sys, fid, pid, day = T, ab = null) => db.query(
    `insert into attendance_records (owner_id, worker_id, worker_name, work_date, timein_project_system, timein_folder_id, timein_pm_project_id, abandoned_at)
     values ($1, $2, $3, $4::date, $5, $6, $7, $8)`, [OWNER, w, name, day, sys, fid, pid, ab]);
  await at(WORKER, 'Mark X', 'pc', F1, null); await at(WORKER, 'Mark X', 'pc', F1, null);         // twice: one name
  await at(TL, 'Tony X', 'pc', F1, null);
  await at(ghost, 'Visitor Joe', 'pc', F1, null);                                                   // no profile: typed name
  await at(WORKER2, 'Abandoned', 'pc', F1, null, T, '2026-12-10T05:00:00Z');                        // abandoned
  await at(SUP2, 'Other site', 'pc', F2, null);                                                      // another site
  await at(CLIENT, 'Yesterday', 'pc', F1, null, '2026-12-09');                                       // another day
  await at(WORKER, 'Mark X', 'pm', null, P1);                                                        // pm site P1
  await at(TL, 'Tony X', 'pm', null, F1);                                                            // pm row carrying the folder's id
  const f1 = await start(SUP1, AT.thu11, 'pc', F1);
  eq(f1.timed_in, [{ worker_id: ghost, name: 'Visitor Joe' }, { worker_id: WORKER, name: 'Mark' }, { worker_id: TL, name: 'Tony' }]
    .sort((a, b) => a.name.localeCompare(b.name)), 'pc site: profile name first, else typed name');
  eq((await start(SUP1, AT.thu11, 'pm', P1)).timed_in, [{ worker_id: WORKER, name: 'Mark' }], 'pm site by pm id');
  eq((await start(SUP2, AT.thu11, 'pc', F2)).timed_in.length, 1);
  const crew = f1.crew_choices;
  eq(crew.map(c => c.id).sort(), [TL, WORKER].sort(), 'active workers and team leaders, no OJT, no other company');
  eq(crew.find(c => c.id === TL).role, 'teamLeader');
  eq(crew.map(c => c.name), ['Mark', 'Tony'], 'ordered by name');
});
await test('G3 start: boq_items from wr_boq_ids; pm with folder_id uses that folder; none -> []', async () => {
  await db.query(`insert into boq_documents (owner_id, folder_id, cost_items) values ($1, $2, $3::jsonb)`, [OWNER, F1, JSON.stringify([
    { id: 'c1', label: 'Structural', divisionNo: '3', subItems: [{ id: 's1', label: 'Footing' }, { id: 's2', label: 'Column' }] },
    { id: 'c2', label: 'Finishes', divisionNo: '9', subItems: [{ id: 's3', label: 'Paint' }] }])]);
  const want = [{ id: 's1', label: 'Footing', group: 'Structural' }, { id: 's2', label: 'Column', group: 'Structural' }, { id: 's3', label: 'Paint', group: 'Finishes' }];
  eq((await start(SUP1, AT.thu11, 'pc', F1)).boq_items, want);
  eq((await start(SUP1, AT.thu11, 'pm', P1)).boq_items, [], 'pm without folder_id');
  await db.query(`update construction_projects set folder_id = $1 where id = $2`, [F1, P1]);
  eq((await start(SUP1, AT.thu11, 'pm', P1)).boq_items, want, 'pm with folder_id');
  eq((await start(SUP2, AT.thu11, 'pc', F2)).boq_items, [], 'no BOQ');
  await refused(start(SUP2, AT.thu11, 'pc', F1), 'NOT_YOUR_SITE', 'not assigned');
  await refused(start(WORKER, AT.thu11, 'pc', F1), 'SUPERVISOR_ONLY');
});
await test('G4 report_get: office ok, assigned supervisor ok, SUP2 (not assigned) NOT_YOUR_SITE, worker SUPERVISOR_ONLY', async () => {
  const WID = '60000000-0000-0000-0000-000000000002';
  const sent = await send(SUP1, AT.sunNoon, op(), 'pc', F1, rep('2026-12-06', 'pc', F1, {
    workers: { timed_in: [WORKER, NONAME], added: [{ worker_id: TL, name: 'Tony typed' }, { worker_id: null, name: 'Temp Pedro' }], removed: [] }, crew: [WORKER, TL] }));
  const get = (uid, id = sent.report_id) => callAs(uid, `select sr_report_get($1::uuid) r`, [id]);
  const g = await get(OWNER);
  eq(g.id, sent.report_id); eq(g.day, '2026-12-06'); eq(g.kind, 'report');
  eq(g.site, { system: 'pc', project_id: F1, name: 'Site Alpha' });
  eq(g.sent_by, { id: SUP1, name: 'Sup One' }); eq(g.edited_by, null); eq(g.sent_late, false);
  eq(g.names[WORKER], 'Mark'); eq(g.names[TL], 'Tony');
  eq(g.names[NONAME], '', 'a profile with no name gets an empty name, never its email');
  assert(Object.values(g.names).every(v => !String(v).includes('@')), 'no email-shaped value in names');
  // rows written before the company rule: another company's id and an unknown id never reach the map
  await db.query(`update sr_reports set body = jsonb_set(body, '{workers,removed}', $2::jsonb) where id = $1`, [sent.report_id, JSON.stringify([W_OTHER, WID])]);
  const g2 = await get(OWNER);
  assert(!(W_OTHER in g2.names) && !(WID in g2.names), 'other company / unknown id has no name');
  await db.query(`update sr_reports set body = jsonb_set(body, '{workers,removed}', '[]') where id = $1`, [sent.report_id]);
  eq(g.needs, []); eq(g.replies, []);
  eq((await get(STAFF)).id, sent.report_id, 'staff');
  eq((await get(SUP1)).id, sent.report_id, 'assigned supervisor');
  await refused(get(SUP2), 'NOT_YOUR_SITE'); await refused(get(WORKER), 'SUPERVISOR_ONLY'); await refused(get(CLIENT), 'SUPERVISOR_ONLY');
  await refused(get(STAFF_OJT), 'SUPERVISOR_ONLY', 'OJT is not office');
  await refused(get(OTHER_OWNER), 'NOT_FOUND', 'office of another company');
  await refused(get(OTHER_SUP), 'NOT_FOUND', 'supervisor of another company (R14)');
  await refused(get(OWNER, '60000000-0000-0000-0000-0000000000ff'), 'NOT_FOUND');
  const again = await send(SUP1, AT.sunNoon, op(), 'pc', F1, rep('2026-12-06', 'pc', F1));   // an edit
  eq((await get(OWNER)).edited_by, { id: SUP1, name: 'Sup One' });
  assert(again.edited_at, 'edited');
});
await test('G5 my_history: 30 days, current sites only, not_sent days included Mon-Sat', async () => {
  const h = await hist(SUP1, AT.thu11, null);
  eq(h.days.length, 30); eq(h.days[0].day, '2026-12-10', 'today is the newest'); eq(h.days[29].day, '2026-11-11');
  const day = (d) => h.days.find(x => x.day === d);
  eq(day('2026-12-10').sites.map(s => s.name), ['Client House', 'Site Alpha'], 'current sites only (no Site Beta), by name');
  const alpha = (d) => day(d).sites.find(s => s.name === 'Site Alpha');
  eq(alpha('2026-12-05').status, 'not_sent', 'Sat, no report');
  eq(alpha('2026-12-04').status, 'not_sent', 'Fri, no report');
  eq(alpha('2026-12-06').status, 'sent', 'Sunday report shows'); eq(alpha('2026-12-06').kind, 'report');
  eq(alpha('2026-12-07').work, ['Pouring slab']); eq(alpha('2026-12-07').problems, ['none']);
  eq(day('2026-12-06').sites.find(s => s.name === 'Client House').status, 'sent');
  eq(alpha('2026-11-11').status, 'not_sent', 'assigned 1 Nov');
  eq(alpha('2026-11-15').status, 'not_expected', 'Sunday with nothing');
  const p = await hist(SUP1, AT.thu11, '2026-12-05');
  eq(p.days[0].day, '2026-12-04', 'p_before itself is excluded'); eq(p.days.length, 30); eq(p.days[29].day, '2026-11-05');
  const s2 = await hist(SUP2, AT.thu11, null);
  eq(s2.days[0].sites.map(s => s.name), ['Named Villa', 'Site Beta']);
  eq(s2.days.find(d => d.day === '2026-12-08').sites.find(s => s.name === 'Named Villa').kind, 'no_work');
  await refused(hist(WORKER, AT.thu11, null), 'SUPERVISOR_ONLY');
});
await test('G6 home: Sat lists both sites with status; expected true; Sun expected false', async () => {
  const sat = await home(SUP1, AT.sat16);
  eq(sat.owner_id, OWNER); eq(sat.me, { id: SUP1, name: 'Sup One' }); eq(sat.day, '2026-12-05'); eq(sat.weekday, 6); eq(sat.expected, true);
  eq(sat.sites.map(s => [s.name, s.status]), [['Client House', 'not_sent'], ['Site Alpha', 'not_sent']]);
  eq(sat.sites[0].system, 'pm'); eq(sat.sites[1].project_id, F1); eq(sat.needs, []); eq(sat.replies, []);
  eq(new Date(sat.due_at).toISOString(), '2026-12-05T09:00:00.000Z', 'due 17:00 Manila'); assert(sat.now, 'now');
  eq((await home(SUP1, AT.sat17)).sites.map(s => s.status), ['late', 'late']);
  const sun = await home(SUP1, AT.sunNoon);
  eq(sun.weekday, 7); eq(sun.expected, false);
  eq(sun.sites.map(s => [s.name, s.status]), [['Client House', 'sent'], ['Site Alpha', 'sent']]);
  eq((await home(SUP2, AT.sunNoon)).sites.map(s => s.status), ['not_expected', 'not_expected']);
  eq((await home(SUP1, AT.mon11)).sites.find(s => s.name === 'Site Alpha').sent_late, false);
  await refused(home(SUP_OFF, AT.sat16), 'SUPERVISOR_ONLY', 'inactive'); await refused(home(STAFF, AT.sat16), 'SUPERVISOR_ONLY');
});
await test('G7 public wrappers (auth.uid + now) work end to end', async () => {
  await setSites([[SUP3, 'pc', F4]]);
  const today = (await one(`select sr_manila_day(now())::text d`)).d;
  const h = await callAs(SUP3, `select sr_home() r`);
  eq(h.day, today); eq(h.sites.length, 1); eq(h.sites[0].name, 'Site Gamma'); assert(h.sites[0].status !== 'sent', 'nothing sent yet');
  const st = await callAs(SUP3, `select sr_report_start('pc', $1) r`, [F4]);
  eq(st.day, today); eq(st.site.name, 'Site Gamma');
  const o = op();
  const body = rep(today, 'pc', F4, { crew: [] });
  const a = await callAs(SUP3, `select sr_report_send($1, 'pc', $2, $3::jsonb) r`, [o, F4, JSON.stringify(body)]);
  eq(a.repeated, false); eq(a.status, 'sent'); eq(a.day, today);
  eq((await callAs(SUP3, `select sr_report_send($1, 'pc', $2, $3::jsonb) r`, [o, F4, JSON.stringify(body)])).repeated, true);
  eq((await callAs(SUP3, `select sr_report_get($1) r`, [a.report_id])).sent_by.id, SUP3);
  eq((await callAs(OWNER, `select sr_report_get($1) r`, [a.report_id])).site.name, 'Site Gamma');
  eq((await callAs(SUP3, `select sr_my_history() r`)).days[0].day, today, 'history default: today is newest');
  eq((await callAs(SUP3, `select sr_home() r`)).sites[0].status, 'sent');
  await refused(callAs(WORKER, `select sr_home() r`), 'SUPERVISOR_ONLY');
  await db.exec(`select set_config('test.uid', '', false)`);
  await refused(db.query(`select sr_home() r`), 'SUPERVISOR_ONLY', 'no signed-in user');
});

await test('G8 sent_late: a voluntary Sunday report is never late; sent exactly at the due time is on time (R10 b, c)', async () => {
  await setSites([[SUP3, 'pc', F4]]);
  const sun = await send(SUP3, '2026-11-29T10:00:00Z', op(), 'pc', F4, rep('2026-11-29', 'pc', F4, { crew: [] }));   // Sun 18:00 Manila
  eq(sun.status, 'sent'); eq(sun.sent_late, false, 'Sunday 18:00');
  eq((await status('pc', F4, '2026-11-29', '2026-11-29T12:00:00Z')).sent_late, false);
  const mon = await send(SUP3, '2026-11-30T09:00:00Z', op(), 'pc', F4, rep('2026-11-30', 'pc', F4, { crew: [] }));    // Mon 17:00:00 Manila = due
  eq(mon.status, 'sent'); eq(mon.sent_late, false, 'exactly at the due time');
  const late = await send(SUP3, '2026-12-01T09:00:01Z', op(), 'pc', F4, rep('2026-12-01', 'pc', F4, { crew: [] }));  // 1 second after
  eq(late.sent_late, true, 'one second after');
  eq((await send(SUP3, '2026-12-01T12:00:00Z', op(), 'pc', F4, { kind: 'no_work', day: '2026-12-01', reason: 'rain', note: '' })).status, 'no_work');
  eq((await status('pc', F4, '2026-12-01', '2026-12-01T12:00:00Z')).sent_late, false, 'no_work row');
});

// ── H–J fixtures ────────────────────────────────────────────────────
// Needs and replies use the real clock (the public RPCs); the day board takes a fixed clock.
const dp = async (n) => (await one(`select (sr_manila_day(now()) + $1::int)::text d`, [n])).d;
const raise = async (uid, o, sys, proj, v = {}) => callAs(uid, `select sr_need_raise($1, $2, $3::uuid, $4, $5, $6::date, $7, $8) r`,
  [o, sys, proj, v.type ?? 'delivery', v.title ?? 'Cement x50', 'by' in v ? v.by : await dp(3), v.note ?? '', v.photo ?? null]);
const take = (uid, id, o = op()) => callAs(uid, `select sr_need_take($1, $2::uuid) r`, [o, id]);
const done = (uid, id, reply, o = op()) => callAs(uid, `select sr_need_done($1, $2::uuid, $3) r`, [o, id, reply]);
const cant = (uid, id, why, o = op()) => callAs(uid, `select sr_need_cant($1, $2::uuid, $3) r`, [o, id, why]);
const cancel = (uid, id, o = op()) => callAs(uid, `select sr_need_cancel($1, $2::uuid) r`, [o, id]);
const board = (uid) => callAs(uid, `select sr_needs_board() r`);
const reply = (uid, rep, text, o = op()) => callAs(uid, `select sr_reply($1, $2::uuid, $3) r`, [o, rep, text]);
const needEvents = (id) => all(`select action, actor from sr_need_events where need_id = $1 order by id`, [id]);
const wipe = () => db.exec(`delete from sr_replies; delete from sr_need_events; delete from sr_needs`);
const needRows = async () => Number((await one(`select count(*) n from sr_needs`)).n);
const homeNow = (uid) => callAs(uid, `select sr_home_at($1::uuid, now()) r`, [uid]);
await setSites([[SUP1, 'pc', F1], [SUP1, 'pm', P1], [SUP2, 'pc', F2]]);
await wipe();

console.log('H. Needs');
await test('H1 raise: waiting, event raised; same op repeated returns the same id', async () => {
  const o = op();
  const a = await raise(SUP1, o, 'pc', F1, { title: '  Cement x50 ', note: 'before noon', photo: photo('pc', F1, 7) });
  eq(a.status, 'waiting'); eq(a.title, 'Cement x50', 'trimmed'); eq(a.note, 'before noon'); eq(a.need_type, 'delivery');
  eq(a.site, { system: 'pc', project_id: F1, name: 'Site Alpha' });
  eq(a.raised_by, { id: SUP1, name: 'Sup One' }); eq(a.handler, null); eq(a.handled_at, null); eq(a.reply, null); eq(a.closed_at, null);
  eq(a.photo_path, photo('pc', F1, 7)); eq(a.due_soon, false); eq(a.needed_by, await dp(3)); eq(a.repeated, false);
  eq(await needEvents(a.id), [{ action: 'raised', actor: SUP1 }]);
  const b = await raise(SUP1, o, 'pc', F1, { title: 'something else' });
  assert(b.id === a.id, 'same id'); eq(b.repeated, true); eq(b.title, 'Cement x50', 'first answer kept');
  eq(await needRows(), 1, 'one need'); eq((await needEvents(a.id)).length, 1, 'one event');
  await refused(raise(SUP2, o, 'pc', F2), 'BAD_OP', 'the op belongs to SUP1');
  await refused(raise(SUP1, null, 'pc', F1), 'BAD_OP', 'null op');
  const row = await one(`select owner_id, raised_day::text d, raised_by from sr_needs where id = $1`, [a.id]);
  eq(row.owner_id, OWNER); eq(row.d, await dp(0)); eq(row.raised_by, SUP1);
});
await test('H2 needed_by yesterday or +61 days -> BAD_NEED; staff raising -> SUPERVISOR_ONLY', async () => {
  const n = await needRows();
  await refused(raise(SUP1, op(), 'pc', F1, { by: await dp(-1) }), 'BAD_NEED', 'yesterday');
  await refused(raise(SUP1, op(), 'pc', F1, { by: await dp(61) }), 'BAD_NEED', '+61');
  await refused(raise(SUP1, op(), 'pc', F1, { by: null }), 'BAD_NEED', 'no date');
  await refused(raise(SUP1, op(), 'pc', F1, { type: 'snacks' }), 'BAD_NEED', 'type');
  await refused(raise(SUP1, op(), 'pc', F1, { title: '   ' }), 'BAD_NEED', 'blank title');
  await refused(raise(SUP1, op(), 'pc', F1, { title: 'x'.repeat(121) }), 'BAD_NEED', 'title 121');
  await refused(raise(SUP1, op(), 'pc', F1, { note: 'n'.repeat(501) }), 'BAD_NEED', 'note 501');
  await refused(raise(SUP1, op(), 'pc', F1, { photo: photo('pc', F2) }), 'BAD_NEED', 'photo of another site');
  await refused(raise(SUP1, op(), 'pc', F1, { photo: 'siteReports/x.jpg' }), 'BAD_NEED', 'photo path');
  await refused(raise(STAFF, op(), 'pc', F1), 'SUPERVISOR_ONLY', 'staff');
  await refused(raise(OWNER, op(), 'pc', F1), 'SUPERVISOR_ONLY', 'owner');
  await refused(raise(SUP1, op(), 'pc', F2), 'NOT_YOUR_SITE', 'SUP2 site');
  await refused(raise(SUP1, op(), 'pc', F3), 'NOT_A_SITE', 'completed folder');
  await refused(raise(SUP_OFF, op(), 'pc', F1), 'SUPERVISOR_ONLY', 'inactive supervisor');
  eq(await needRows(), n, 'nothing written');
  eq((await raise(SUP1, op(), 'pc', F1, { by: await dp(0), title: 'x'.repeat(120), note: 'n'.repeat(500) })).due_soon, true, 'today is allowed, due soon');
  eq((await raise(SUP1, op(), 'pc', F1, { by: await dp(60) })).status, 'waiting', '+60 is allowed');
});
await test('H3 cancel while waiting ok; after take -> NEED_NOT_WAITING', async () => {
  const a = await raise(SUP1, op(), 'pc', F1);
  await refused(cancel(SUP2, a.id), 'NOT_YOUR_SITE', 'another supervisor');
  await refused(cancel(STAFF, a.id), 'SUPERVISOR_ONLY', 'office cannot cancel');
  await refused(cancel(SUP1, '60000000-0000-0000-0000-0000000000ff'), 'NOT_FOUND');
  await refused(cancel(OTHER_SUP, a.id), 'NOT_FOUND', 'another company');
  const o = op();
  const c = await cancel(SUP1, a.id, o);
  eq(c.status, 'cancelled'); eq(c.repeated, false); assert(c.closed_at, 'closed_at');
  const row = await one(`select closed_by, closed_at is not null c from sr_needs where id = $1`, [a.id]);
  eq(row.closed_by, SUP1); eq(row.c, true);
  eq((await cancel(SUP1, a.id, o)).repeated, true, 'same op repeats');
  eq((await needEvents(a.id)).map(e => e.action), ['raised', 'cancelled']);
  await refused(cancel(SUP1, a.id), 'NEED_NOT_WAITING', 'already cancelled');
  await refused(take(STAFF, a.id), 'NEED_CLOSED', 'cannot take a cancelled need');
  const b = await raise(SUP1, op(), 'pc', F1);
  await take(STAFF, b.id);
  await refused(cancel(SUP1, b.id), 'NEED_NOT_WAITING', 'taken');
  eq((await one(`select status from sr_needs where id = $1`, [b.id])).status, 'handling');
});
await test('H4 STAFF takes, OWNER takes again -> taken_over; events keep both actors (Review Focus 4)', async () => {
  const a = await raise(SUP1, op(), 'pc', F1);
  const o = op();
  const t1 = await take(STAFF, a.id, o);
  eq(t1.status, 'handling'); eq(t1.handler, { id: STAFF, name: 'Ana' }); assert(t1.handled_at, 'handled_at'); eq(t1.repeated, false);
  eq((await take(STAFF, a.id, o)).repeated, true, 'same op');
  const again = await take(STAFF, a.id);
  eq(again.handler.id, STAFF, 'the current handler pressing again changes nothing');
  eq((await needEvents(a.id)).length, 2, 'no event for the re-take');
  const t2 = await take(OWNER, a.id);
  eq(t2.handler, { id: OWNER, name: 'Owner' }); eq(t2.status, 'handling');
  eq(await needEvents(a.id), [{ action: 'raised', actor: SUP1 }, { action: 'taken', actor: STAFF }, { action: 'taken_over', actor: OWNER }]);
  await refused(take(OWNER, a.id, o), 'BAD_OP', 'op of another actor');
  await refused(take(SUB, '60000000-0000-0000-0000-0000000000ff'), 'NOT_FOUND');
  await refused(take(OTHER_OWNER, a.id), 'NOT_FOUND', 'another company');
});
await test('H5 done without take -> NEED_NOT_HANDLING; cant without reason -> REASON_REQUIRED; done twice -> NEED_CLOSED', async () => {
  const a = await raise(SUP1, op(), 'pc', F1);
  await refused(done(STAFF, a.id, 'ok'), 'NEED_NOT_HANDLING', 'done from waiting');
  await refused(cant(STAFF, a.id, 'no stock'), 'NEED_NOT_HANDLING', 'cant from waiting');
  await take(STAFF, a.id);
  await refused(cant(STAFF, a.id, ''), 'REASON_REQUIRED', 'empty');
  await refused(cant(STAFF, a.id, ' ab '), 'REASON_REQUIRED', 'two letters');
  await refused(cant(STAFF, a.id, null), 'REASON_REQUIRED', 'null');
  await refused(cant(STAFF, a.id, 'r'.repeat(301)), 'REASON_REQUIRED', '301');
  await refused(done(STAFF, a.id, 'r'.repeat(301)), 'BAD_NEED', 'reply 301');
  eq((await one(`select status from sr_needs where id = $1`, [a.id])).status, 'handling', 'nothing changed');
  const o = op();
  const d = await done(OWNER, a.id, '  Delivered at 3pm ', o);   // not the handler: allowed (R11)
  eq(d.status, 'done'); eq(d.reply, 'Delivered at 3pm'); eq(d.handler.id, STAFF, 'handler stays'); assert(d.closed_at, 'closed_at');
  const row = await one(`select closed_by from sr_needs where id = $1`, [a.id]);
  eq(row.closed_by, OWNER, 'closed_by keeps who did it');
  eq((await done(OWNER, a.id, 'other', o)).repeated, true, 'same op');
  eq(await needEvents(a.id), [{ action: 'raised', actor: SUP1 }, { action: 'taken', actor: STAFF }, { action: 'done', actor: OWNER }]);
  eq((await one(`select note from sr_need_events where need_id = $1 and action = 'done'`, [a.id])).note, 'Delivered at 3pm');
  await refused(done(OWNER, a.id, 'again'), 'NEED_CLOSED', 'done twice');
  await refused(cant(OWNER, a.id, 'too late'), 'NEED_CLOSED', 'cant after done');
  await refused(take(STAFF, a.id), 'NEED_CLOSED', 'take after done');
  await refused(cancel(SUP1, a.id), 'NEED_NOT_WAITING', 'supervisor cancel after done');
  const b = await raise(SUP1, op(), 'pc', F1);
  await take(STAFF, b.id);
  const c = await cant(STAFF, b.id, 'Supplier is closed');
  eq(c.status, 'cant'); eq(c.reply, 'Supplier is closed');
  await refused(done(STAFF, b.id, ''), 'NEED_CLOSED', 'done after cant');
  const e = await raise(SUP1, op(), 'pc', F1);
  await take(STAFF, e.id);
  eq((await done(STAFF, e.id, '')).reply, null, 'an empty answer is stored as nothing');
});
await test('H6 board: due_soon only for waiting needed_by <= tomorrow; done_week drops needs closed 8 days ago', async () => {
  await wipe();
  const mk = async (days, uid = SUP1, sys = 'pc', proj = F1) => (await raise(uid, op(), sys, proj, { by: await dp(days) })).id;
  const w2 = await mk(2), w1 = await mk(1), w1b = await mk(1), h0 = await mk(0);
  await take(STAFF, h0);
  const dn = await mk(3), ct = await mk(3), old = await mk(3), edge = await mk(3), cx = await mk(3);
  for (const id of [dn, ct, old, edge]) await take(STAFF, id);
  await done(STAFF, dn, 'ok'); await cant(OWNER, ct, 'Not possible'); await done(STAFF, old, 'ok'); await done(STAFF, edge, 'ok');
  await cancel(SUP1, cx);
  await db.query(`update sr_needs set closed_at = now() - interval '8 days' where id = $1`, [old]);
  await db.query(`update sr_needs set closed_at = now() - interval '6 days' where id = $1`, [edge]);
  const b = await board(OWNER);
  eq(Object.keys(b).sort(), ['done_week', 'handling', 'waiting']);
  eq(b.waiting.map(n => n.id), [w1, w1b, w2], 'by needed_by, then raised_at');
  eq(b.waiting.map(n => n.due_soon), [true, true, false], 'tomorrow and tomorrow due soon, +2 not');
  eq(b.handling.map(n => [n.id, n.due_soon]), [[h0, false]], 'handling is never due_soon');
  eq(b.handling[0].handler.name, 'Ana');
  eq(b.done_week.map(n => n.id), [ct, dn, edge], 'newest closed first; 8 days old and cancelled are out');
  eq(b.done_week.map(n => n.status), ['cant', 'done', 'done']);
  eq(b.done_week[0].reply, 'Not possible');
  eq((await board(STAFF)).waiting.length, 3, 'staff reads the same board');
  const other = await board(OTHER_OWNER);
  eq([other.waiting, other.handling, other.done_week], [[], [], []], 'another company sees none of ours');
});
await test('H7 OJT staff and supervisors get OFFICE_ONLY on board/take', async () => {
  const a = await raise(SUP1, op(), 'pc', F1);
  for (const u of [STAFF_OJT, SUP1, SUP2, WORKER, TL, CLIENT]) {
    await refused(board(u), 'OFFICE_ONLY', 'board ' + u);
    await refused(take(u, a.id), 'OFFICE_ONLY', 'take ' + u);
    await refused(done(u, a.id, 'x'), 'OFFICE_ONLY', 'done ' + u);
    await refused(cant(u, a.id, 'xxx'), 'OFFICE_ONLY', 'cant ' + u);
    await refused(reply(u, a.id, 'x'), 'OFFICE_ONLY', 'reply ' + u);
    await refused(callAs(u, `select sr_day() r`), 'OFFICE_ONLY', 'day ' + u);
  }
  eq((await one(`select status from sr_needs where id = $1`, [a.id])).status, 'waiting', 'untouched');
  await db.exec(`select set_config('test.uid', '', false)`);
  await refused(db.query(`select sr_needs_board() r`), 'OFFICE_ONLY', 'no signed-in user');
});

console.log('I. Replies and home');
await test('I1 reply shows in sr_home.replies and sr_report_get.replies; empty -> REPLY_EMPTY', async () => {
  await wipe();
  const sent = await callAs(SUP1, `select sr_report_send_at($1::uuid, now(), $2, 'pc', $3::uuid, $4::jsonb) r`,
    [SUP1, op(), F1, JSON.stringify(rep(await dp(0), 'pc', F1))]);
  const o = op();
  const r1 = await reply(STAFF, sent.report_id, '  Noted, will send cement  ', o);
  eq(r1.text, 'Noted, will send cement'); eq(r1.author, { id: STAFF, name: 'Ana' }); eq(r1.report_id, sent.report_id); eq(r1.repeated, false);
  eq((await reply(STAFF, sent.report_id, 'changed', o)).repeated, true, 'same op'); eq((await reply(STAFF, sent.report_id, 'changed', o)).id, r1.id);
  eq(Number((await one(`select count(*) n from sr_replies`)).n), 1, 'one row');
  await refused(reply(OWNER, sent.report_id, 'x', o), 'BAD_OP', 'op of another author');
  for (const t of ['', '   ', null, 'x'.repeat(501)]) await refused(reply(STAFF, sent.report_id, t), 'REPLY_EMPTY', String(t).length + ' chars');
  eq((await reply(STAFF, sent.report_id, 'x'.repeat(500))).text.length, 500, '500 is allowed');
  await refused(reply(OTHER_OWNER, sent.report_id, 'hi'), 'NOT_FOUND', 'another company');
  await refused(reply(STAFF, '60000000-0000-0000-0000-0000000000ff', 'hi'), 'NOT_FOUND', 'no report');
  await db.query(`update sr_replies set at = now() - interval '9 days' where text like 'xxxx%'`);
  await new Promise(r => setTimeout(r, 5));
  const r2 = await reply(OWNER, sent.report_id, 'Second answer');
  const h = await homeNow(SUP1);
  eq(h.replies.map(r => r.text), ['Second answer', 'Noted, will send cement'], 'newest first, the 9-day-old one is out');
  eq(h.replies[0].author, { id: OWNER, name: 'Owner' }); eq(h.replies[0].report_id, sent.report_id);
  eq(h.replies[0].site, { system: 'pc', project_id: F1, name: 'Site Alpha' }); eq(h.replies[0].day, await dp(0));
  eq((await homeNow(SUP2)).replies, [], 'another supervisor sees none');
  const g = await callAs(OWNER, `select sr_report_get($1::uuid) r`, [sent.report_id]);
  eq(g.replies.map(r => r.text), ['x'.repeat(500), 'Noted, will send cement', 'Second answer'], 'report_get: oldest first, no 7-day limit');
  eq(g.replies[2].id, r2.id);
  const gs = await callAs(SUP1, `select sr_report_get($1::uuid) r`, [sent.report_id]);
  eq(gs.replies.length, 3, 'the supervisor reads the replies too');
  eq(gs.replies[1].author, { id: STAFF, name: 'Ana' });
});
await test('I2 home.needs shows handler name after take', async () => {
  await wipe();
  const a = await raise(SUP1, op(), 'pc', F1, { title: 'Permit for pull-out', type: 'permit_pullout' });
  const mine = async () => (await homeNow(SUP1)).needs.find(n => n.id === a.id);
  eq((await mine()).handler, null); eq((await mine()).status, 'waiting');
  await take(STAFF, a.id);
  eq((await mine()).handler, { id: STAFF, name: 'Ana' }); eq((await mine()).status, 'handling');
  eq((await homeNow(SUP2)).needs, [], 'a need of another site is not in SUP2 home');
  const bOther = await raise(SUP2, op(), 'pc', F2);
  eq((await homeNow(SUP1)).needs.map(n => n.id), [a.id], 'only my sites');
  await done(STAFF, a.id, 'Permit ready');
  eq((await mine()).reply, 'Permit ready'); eq((await mine()).status, 'done');
  await db.query(`update sr_needs set closed_at = now() - interval '8 days' where id = $1`, [a.id]);
  eq((await homeNow(SUP1)).needs, [], 'closed 8 days ago is gone');
  await db.query(`update sr_needs set closed_at = now() - interval '6 days' where id = $1`, [a.id]);
  eq((await homeNow(SUP1)).needs.length, 1, 'closed 6 days ago stays');
  const c = await raise(SUP1, op(), 'pc', F1); await cancel(SUP1, c.id);
  eq((await homeNow(SUP1)).needs.find(n => n.id === c.id).status, 'cancelled', 'a cancelled need shows as cancelled');
  eq((await homeNow(SUP2)).needs.map(n => n.id), [bOther.id]);
  // the form's own list: needs of this site raised today; report_get: that site that day
  const st = await start(SUP1, new Date().toISOString(), 'pc', F1);
  eq(st.needs_today.map(n => n.id).sort(), [a.id, c.id].sort(), 'needs_today is this site only');
  eq((await start(SUP2, new Date().toISOString(), 'pc', F2)).needs_today.map(n => n.id), [bOther.id]);
  await db.query(`update sr_needs set raised_day = raised_day - 1 where id = $1`, [a.id]);
  eq((await start(SUP1, new Date().toISOString(), 'pc', F1)).needs_today.map(n => n.id), [c.id], 'yesterday is not today');
  const sent = await callAs(SUP1, `select sr_report_send_at($1::uuid, now(), $2, 'pc', $3::uuid, $4::jsonb) r`,
    [SUP1, op(), F1, JSON.stringify(rep(await dp(0), 'pc', F1))]);
  const g = await callAs(OWNER, `select sr_report_get($1::uuid) r`, [sent.report_id]);
  eq(g.needs.map(n => n.id), [c.id], 'report_get: that site, raised that day');
  eq(g.needs[0].raised_by.name, 'Sup One');
});

console.log('J. Day board');
const homeAt = (uid, at) => home(uid, at);
const dayAt = (uid, at, day, full = false) => callAs(uid, `select sr_day_at($1::uuid, $2::timestamptz, $3::date, $4::boolean) r`, [OWNER, at, day, full]);
const J = { sat1730: '2027-01-09T09:30:00Z', sunNoon: '2027-01-10T04:00:00Z', tue02: '2027-01-12T02:00:00Z' };
await test('J1 Sat 17:30: tiles sent/late_or_not_sent/no_work counted; order late first', async () => {
  await wipe();
  await setSites([[SUP1, 'pc', F1], [SUP1, 'pm', P1], [SUP2, 'pc', F2], [SUP2, 'pm', P2]]);
  await send(SUP1, '2027-01-09T08:00:00Z', op(), 'pc', F1, rep('2027-01-09', 'pc', F1, { problems: { tags: ['rain'], note: '' }, crew: [WORKER, TL] }));
  await send(SUP1, '2027-01-09T09:20:00Z', op(), 'pm', P1, rep('2027-01-09', 'pm', P1, { safety: { incident: true, note: 'Cut' }, crew: [WORKER] }));
  await send(SUP2, '2027-01-09T04:00:00Z', op(), 'pc', F2, { kind: 'no_work', day: '2027-01-09', reason: 'rain', note: '' });
  await db.query(`insert into attendance_records (owner_id, worker_id, worker_name, work_date, timein_project_system, timein_folder_id)
                  values ($1, $2, 'Mark', '2027-01-09', 'pc', $3), ($1, $2, 'Mark', '2027-01-09', 'pc', $3), ($1, $4, 'Tony', '2027-01-09', 'pc', $3)`, [OWNER, WORKER, F1, TL]);
  const n1 = await raise(SUP1, op(), 'pc', F1), n2 = await raise(SUP1, op(), 'pc', F1), n3 = await raise(SUP2, op(), 'pc', F2);
  await take(STAFF, n3.id);
  const d = await dayAt(OWNER, J.sat1730, '2027-01-09');
  eq(d.day, '2027-01-09'); eq(d.expected, true); eq(new Date(d.due_at).toISOString(), '2027-01-09T09:00:00.000Z'); assert(d.now, 'now');
  eq(d.tiles, { sent: 2, late_or_not_sent: 1, no_work: 1, needs_waiting: 2, sites_with_problems: 2, workers_tomorrow: 3 });
  eq(d.sites.map(s => [s.name, s.status]), [['Named Villa', 'late'], ['Client House', 'sent'], ['Site Alpha', 'sent'], ['Site Beta', 'no_work']],
    'late, then sent by name, then no_work');
  const [villa, house, alpha, beta] = d.sites;
  eq(villa.supervisor, { id: SUP2, name: 'Sup Two' }); eq(villa.report_id, null); eq(villa.sent_at, null);
  eq(villa.work, []); eq(villa.crew_count, 0); eq(villa.no_work, null);
  eq(villa.last_report_day, (await one(`select max(report_day)::text d from sr_reports where project_id = $1 and report_day <= '2027-01-09'`, [P2])).d, 'latest report on or before the day');
  eq(villa.system, 'pm'); eq(villa.project_id, P2);
  eq(alpha.supervisor, { id: SUP1, name: 'Sup One' }); eq(alpha.kind, 'report'); eq(alpha.sent_late, false); assert(alpha.report_id && alpha.sent_at, 'ids');
  eq(alpha.work, ['Pouring slab']); eq(alpha.problems, ['rain']); eq(alpha.safety, { incident: false, note: '' }); eq(alpha.plan, ['Rebar']);
  eq(alpha.crew_count, 2); eq(alpha.timed_in_count, 2, 'distinct workers who timed in'); eq(alpha.needs_waiting, 2); eq(alpha.last_report_day, '2027-01-09');
  eq(house.sent_late, true, '17:20 is late'); eq(house.safety, { incident: true, note: 'Cut' }); eq(house.needs_waiting, 0); eq(house.timed_in_count, 0);
  eq(beta.no_work, { reason: 'rain', note: '' }); eq(beta.kind, 'no_work'); eq(beta.needs_waiting, 0, 'a need being handled is not waiting');
  assert(!('report' in alpha), 'no report without p_full');
  assert(n1.id && n2.id, 'needs');
  const early = await dayAt(OWNER, '2027-01-09T07:00:00Z', '2027-01-09');
  eq(early.sites.find(s => s.name === 'Named Villa').status, 'not_sent', 'before the due time');
  eq(early.tiles.late_or_not_sent, 1);
});
await test('J2 Sun: expected false, no site late', async () => {
  const d = await dayAt(OWNER, J.sunNoon, '2027-01-10');
  eq(d.expected, false);
  eq(d.sites.map(s => s.status), ['not_expected', 'not_expected', 'not_expected', 'not_expected']);
  eq(d.tiles.late_or_not_sent, 0); eq(d.tiles.sent, 0);
  const late = await dayAt(OWNER, '2027-01-10T12:00:00Z', '2027-01-10');
  assert(late.sites.every(s => s.status !== 'late'), 'never late on a Sunday');
});
await test('J3 past day: site assigned that day but since moved still listed under the old supervisor', async () => {
  await setSites([[SUP1, 'pc', F1], [SUP2, 'pc', F2]]);
  await send(SUP1, '2027-01-11T06:00:00Z', op(), 'pc', F1, rep('2027-01-11', 'pc', F1));
  await db.exec(`update sr_supervisor_sites set removed_at = '2027-01-12T00:00:00+08' where project_id = '${F1}';
                 insert into sr_supervisor_sites (owner_id, supervisor_id, project_system, project_id, assigned_by, assigned_at)
                 values ('${OWNER}', '${SUP2}', 'pc', '${F1}', '${OWNER}', '2027-01-12T00:00:00+08')`);
  const mon = await dayAt(OWNER, J.tue02, '2027-01-11');
  eq(mon.sites.map(s => [s.name, s.supervisor.name, s.status]), [['Site Beta', 'Sup Two', 'not_sent'], ['Site Alpha', 'Sup One', 'sent']],
    'F1 stays under SUP1 on Monday; a past day without a report is not_sent, not late');
  const tue = await dayAt(OWNER, J.tue02, '2027-01-12');
  eq(tue.sites.find(s => s.name === 'Site Alpha').supervisor, { id: SUP2, name: 'Sup Two' }, 'from Tuesday it is SUP2');
});
await test('J4 folder completed after its report: row kept, name (site removed) (Review Focus 5)', async () => {
  const F5 = (await one(`insert into folders (owner_id, name) values ($1, 'Site Delta') returning id`, [OWNER])).id;
  await setSites([[SUP3, 'pc', F5]]);
  const s = await send(SUP3, '2027-01-13T06:00:00Z', op(), 'pc', F5, rep('2027-01-13', 'pc', F5, { crew: [] }));
  await db.query(`update folders set completed_at = now() where id = $1`, [F5]);
  const d = await dayAt(OWNER, '2027-01-13T12:00:00Z', '2027-01-13', true);
  eq(d.sites.length, 1); eq(d.sites[0].name, '(site removed)'); eq(d.sites[0].status, 'sent'); eq(d.sites[0].report_id, s.report_id);
  eq(d.sites[0].supervisor.name, 'Sup Three'); eq(d.tiles.sent, 1);
  eq(d.sites[0].report.id, s.report_id, 'the report is still readable');
  await db.query(`delete from folders where id = $1`, [F5]);
  const gone = await dayAt(OWNER, '2027-01-13T12:00:00Z', '2027-01-13', true);
  eq(gone.sites[0].name, '(site removed)', 'a deleted folder too');
  eq(gone.sites[0].report.site.name, '(site removed)', 'nothing found anywhere');
  // R12: a closed site owes nothing on a later day, and its supervisor no longer sees it
  const F6 = (await one(`insert into folders (owner_id, name) values ($1, 'Site Epsilon') returning id`, [OWNER])).id;
  await setSites([[SUP3, 'pc', F6]]);
  await send(SUP3, '2027-01-13T06:00:00Z', op(), 'pc', F6, rep('2027-01-13', 'pc', F6, { crew: [] }));
  await db.query(`update folders set completed_at = now() where id = $1`, [F6]);
  const same = await dayAt(OWNER, '2027-01-13T12:00:00Z', '2027-01-13');
  eq(same.sites.filter(s => s.project_id === F6).map(s => [s.name, s.status]), [['(site removed)', 'sent']], 'the report day still lists it');
  const later = await dayAt(OWNER, '2027-01-14T12:00:00Z', '2027-01-14');
  eq(later.sites, [], 'a later day does not list it'); eq(later.tiles.late_or_not_sent, 0);
  eq((await homeAt(SUP3, '2027-01-14T12:00:00Z')).sites, [], 'home no longer lists it');
  eq((await hist(SUP3, '2027-01-14T12:00:00Z', null)).days[0].sites, [], 'history neither');
});
await test('J5 p_full carries report with names; other company owner sees none of our sites', async () => {
  await setSites([[SUP1, 'pc', F1], [SUP2, 'pc', F2]]);
  const d = await dayAt(OWNER, J.tue02, '2027-01-11', true);
  const alpha = d.sites.find(s => s.name === 'Site Alpha'), beta = d.sites.find(s => s.name === 'Site Beta');
  eq(alpha.report.id, alpha.report_id); eq(alpha.report.sent_by, { id: SUP1, name: 'Sup One' }); eq(alpha.report.names[WORKER], 'Mark');
  eq(alpha.report.day, '2027-01-11'); eq(alpha.report.site.name, 'Site Alpha'); eq(alpha.report.needs, []); eq(alpha.report.replies, []);
  eq(beta.report, null, 'no report that day');
  const plain = await dayAt(OWNER, J.tue02, '2027-01-11', false);
  assert(plain.sites.every(s => !('report' in s)), 'no report key when not asked');
  const o = await callAs(OTHER_OWNER, `select sr_day_at($1::uuid, $2::timestamptz, '2027-01-11', true) r`, [OTHER_OWNER, J.tue02]);
  eq(o.sites, [], 'nothing of ours'); eq(o.tiles, { sent: 0, late_or_not_sent: 0, no_work: 0, needs_waiting: 0, sites_with_problems: 0, workers_tomorrow: 0 });
  // the public wrapper: the caller's own company, today by default
  const today = (await one(`select sr_manila_day(now())::text d`)).d;
  eq((await callAs(STAFF, `select sr_day() r`)).day, today, 'default day is today');
  eq((await callAs(STAFF, `select sr_day('2027-01-11', true) r`)).sites.find(s => s.name === 'Site Alpha').report.id, alpha.report_id);
  eq((await callAs(OTHER_OWNER, `select sr_day('2027-01-11', true) r`)).sites, []);
  await refused(callAs(OTHER_OWNER, `select sr_report_get($1::uuid) r`, [alpha.report_id]), 'NOT_FOUND', 'and cannot open our report');
});


console.log('D6. Shared pm project (R13/R14)');
await test('D6 a pm project with no owner shared by two companies: B cannot touch A assignment, report or attendance', async () => {
  const PMX = (await one(`insert into construction_projects (project_name, client_name, owner_id, status) values ('Shared Villa', 'Z', null, 'active') returning id`)).id;
  await setSites([]);
  await assign(OWNER, SUP1, 'pm', PMX);
  await refused(assign(OTHER_OWNER, OTHER_SUP, 'pm', PMX), 'NOT_A_SITE', 'B assigning over A');
  const live = await all(`select supervisor_id, owner_id from sr_supervisor_sites where project_id = $1 and removed_at is null`, [PMX]);
  eq(live, [{ supervisor_id: SUP1, owner_id: OWNER }], "A's assignment is still open");
  const DAY = '2027-02-01', AT1 = '2027-02-01T06:00:00Z';
  const a = await send(SUP1, AT1, op(), 'pm', PMX, rep(DAY, 'pm', PMX));
  await db.query(`insert into attendance_records (owner_id, worker_id, worker_name, work_date, timein_project_system, timein_pm_project_id)
                  values ($1, $2, 'Mark', $5::date, 'pm', $4), ($3, $6, 'Other Worker', $5::date, 'pm', $4)`, [OWNER, WORKER, OTHER_OWNER, PMX, DAY, W_OTHER]);
  await callAs(OWNER, `select sr_unassign_site($1, 'pm', $2) r`, [op(), PMX]);
  eq((await assign(OTHER_OWNER, OTHER_SUP, 'pm', PMX)).ok, true, 'B can assign once A let go');
  eq((await start(OTHER_SUP, AT1, 'pm', PMX)).timed_in, [{ worker_id: W_OTHER, name: 'Other Worker' }], "only B's own attendance");
  const bBody = rep(DAY, 'pm', PMX, { crew: [], photos: [`siteReports/${OTHER_OWNER}/pm/${PMX}/50000000-0000-0000-0000-000000000001.jpg`], visitors: ['B was here'] });
  await refused(send(OTHER_SUP, AT1, op(), 'pm', PMX, bBody), 'NOT_A_SITE', "B editing A's report");
  const row = await one(`select owner_id, sent_by, edited_by, body -> 'visitors' v from sr_reports where id = $1`, [a.report_id]);
  eq(row, { owner_id: OWNER, sent_by: SUP1, edited_by: null, v: [] }, "A's report unchanged");
  eq(Number((await one(`select count(*) n from sr_report_events where report_id = $1`, [a.report_id])).n), 1, 'no new event');
  // R14: reads are company-scoped too. B is now assigned the same Manila day A reported.
  const dayFor = (owner, at, day) => callAs(owner, `select sr_day_at($1::uuid, $2::timestamptz, $3::date, true) r`, [owner, at, day]);
  const bBoard = (await dayFor(OTHER_OWNER, AT1, DAY)).sites.find(x => x.project_id === PMX);
  assert(bBoard.status !== 'sent', "B's board does not show A's report as sent: " + bBoard.status);
  eq(bBoard.work, []); eq(bBoard.report, null); eq(bBoard.report_id, null); eq(bBoard.supervisor, { id: OTHER_SUP, name: 'Other Sup' });
  const aBoard = (await dayFor(OWNER, AT1, DAY)).sites.find(x => x.project_id === PMX);
  eq(aBoard.status, 'sent'); eq(aBoard.report.id, a.report_id); eq(aBoard.supervisor, null, "A's board does not name B's supervisor");
  const bNext = (await dayFor(OTHER_OWNER, '2027-02-02T06:00:00Z', '2027-02-02')).sites.find(x => x.project_id === PMX);
  eq(bNext.last_report_day, null, "B's last_report_day is not A's day");
  eq((await start(OTHER_SUP, AT1, 'pm', PMX)).report, null, "B's form does not start from A's report");
  eq((await start(OTHER_SUP, AT1, 'pm', PMX)).status, 'not_sent');
  await refused(callAs(OTHER_SUP, `select sr_report_get($1::uuid) r`, [a.report_id]), 'NOT_FOUND', "B's supervisor reading A's report");
  await refused(callAs(OTHER_OWNER, `select sr_report_get($1::uuid) r`, [a.report_id]), 'NOT_FOUND', "B's office reading A's report");
});

console.log('K. Photos');
const PUUID = (n) => '50000000-0000-0000-0000-' + String(n).padStart(12, '0');
const fpath = (owner, sys, proj, n = 1, ext = 'jpg') => `siteReports/${owner}/${sys}/${proj}/${PUUID(n)}.${ext}`;
const fileOk = (uid, name, w) => callAs(uid, `select sr_file_ok($1, $2::boolean) r`, [name, w]);
const canRead = (uid, name, ownerId = null) => callAs(uid, `select uploads_can_read($1, $2) r`, [name, ownerId]);
const canWrite = (uid, name) => callAs(uid, `select uploads_can_write($1) r`, [name]);
await test('K1 sr_photo_path_ok: good path true; .png, other owner, other site, ../ false', async () => {
  const ok = (o, s, p, path) => one(`select sr_photo_path_ok($1::uuid, $2, $3::uuid, $4) r`, [o, s, p, path]).then(x => x.r);
  eq(await ok(OWNER, 'pc', F1, fpath(OWNER, 'pc', F1)), true, 'good');
  eq(await ok(OWNER, 'pc', F1, fpath(OWNER, 'pc', F1, 1, 'png')), false, '.png');
  eq(await ok(OWNER, 'pc', F1, fpath(OTHER_OWNER, 'pc', F1)), false, 'other owner');
  eq(await ok(OWNER, 'pc', F1, fpath(OWNER, 'pc', F2)), false, 'other site');
  eq(await ok(OWNER, 'pc', F1, fpath(OWNER, 'pm', F1)), false, 'other system');
  eq(await ok(OWNER, 'pc', F1, `siteReports/${OWNER}/pc/${F1}/../${PUUID(1)}.jpg`), false, '../');
  eq(await ok(OWNER, 'pc', F1, fpath(OWNER, 'pc', F1) + '/x'), false, 'trailing');
  eq(await ok(OWNER, 'xx', F1, fpath(OWNER, 'xx', F1)), false, 'bad system');
  eq(await ok(OWNER, 'pc', F1, null), false, 'null');
});
await test('K2 sr_file_ok write: SUP1 on F1 true; SUP2 false; STAFF false; read: STAFF, OWNER true; STAFF_OJT, WORKER false', async () => {
  await setSites([[SUP1, 'pc', F1], [SUP2, 'pc', F2]]);
  const f1 = fpath(OWNER, 'pc', F1);
  eq(await fileOk(SUP1, f1, true), true, 'SUP1 writes F1');
  eq(await fileOk(SUP2, f1, true), false, 'SUP2 does not write F1');
  eq(await fileOk(SUP2, fpath(OWNER, 'pc', F2), true), true, 'SUP2 writes F2');
  for (const u of [STAFF, OWNER, SUB, WORKER, TL, CLIENT, SUP_OFF, OTHER_SUP, OTHER_OWNER]) eq(await fileOk(u, f1, true), false, 'write ' + u);
  eq(await fileOk(SUP1, f1, false), true, 'SUP1 reads own site');
  eq(await fileOk(SUP2, f1, false), false, 'SUP2 does not read F1');
  for (const u of [STAFF, OWNER, SUB]) eq(await fileOk(u, f1, false), true, 'office reads ' + u);
  for (const u of [STAFF_OJT, WORKER, TL, CLIENT, SUP_OFF, OTHER_SUP, OTHER_OWNER]) eq(await fileOk(u, f1, false), false, 'read ' + u);
  eq(await fileOk(SUP1, fpath(OWNER, 'pc', F1, 1, 'png'), true), false, 'not a jpg');
  eq(await fileOk(SUP1, fpath(OWNER, 'pc', F2), true), false, 'another supervisor site');
  eq(await fileOk(SUP1, fpath(OWNER, 'pm', F1), true), false, 'wrong system for that id');
  eq(await fileOk(SUP1, f1, null), true, 'null write flag reads');
  await db.exec(`select set_config('test.uid', '', false)`);
  eq((await one(`select sr_file_ok($1, false) r`, [f1])).r, false, 'nobody signed in');
  // a closed site: the office still reads, the supervisor no longer writes
  await db.query(`update folders set completed_at = now() where id = $1`, [F2]);
  eq(await fileOk(SUP2, fpath(OWNER, 'pc', F2), true), false, 'closed site: no write');
  eq(await fileOk(STAFF, fpath(OWNER, 'pc', F2), false), true, 'closed site: office reads');
  await db.query(`update folders set completed_at = null where id = $1`, [F2]);
  // the supervisor moved off: neither writes nor reads
  await setSites([[SUP2, 'pc', F1]]);
  eq(await fileOk(SUP1, f1, true), false, 'unassigned: no write'); eq(await fileOk(SUP1, f1, false), false, 'unassigned: no read');
  eq(await fileOk(SUP2, f1, true), true, 'new supervisor writes');
  await setSites([[SUP1, 'pc', F1], [SUP2, 'pc', F2]]);
});
await test('K2b a shared pm project: the other company supervisor cannot use the path of ours (R13/R14)', async () => {
  const PMY = (await one(`insert into construction_projects (project_name, client_name, owner_id, status) values ('Shared Two', 'Z', null, 'active') returning id`)).id;
  await setSites([[SUP1, 'pm', PMY]]);
  eq(await fileOk(SUP1, fpath(OWNER, 'pm', PMY), true), true, 'A writes');
  eq(await fileOk(OTHER_SUP, fpath(OWNER, 'pm', PMY), true), false, "B writes into A's folder");
  eq(await fileOk(OTHER_SUP, fpath(OWNER, 'pm', PMY), false), false, "B reads A's folder");
  eq(await fileOk(OTHER_SUP, fpath(OTHER_OWNER, 'pm', PMY), true), false, 'B writes its own path but is not assigned');
  eq(await fileOk(OTHER_OWNER, fpath(OWNER, 'pm', PMY), false), false, "B's office reads A's folder");
  eq(await fileOk(OTHER_OWNER, fpath(OTHER_OWNER, 'pm', PMY), false), true, "B's office reads its own company path");
  await setSites([[SUP1, 'pc', F1], [SUP2, 'pc', F2]]);
});
await test('K3 uploads_can_read(siteReports/…) follows sr_file_ok; employeeTermsGlobal true for SUP1', async () => {
  const f1 = fpath(OWNER, 'pc', F1);
  eq(await canRead(SUP1, f1), true, 'SUP1');
  eq(await canRead(STAFF, f1), true, 'STAFF');
  eq(await canRead(SUP2, f1), false, 'SUP2');
  eq(await canRead(SUP2, f1, SUP2), false, 'the uploader rule does not reopen a siteReports file');
  eq(await canRead(STAFF_OJT, f1), false, 'OJT staff: sr_file_ok first, not the generic staff rule');
  eq(await canRead(WORKER, f1), false, 'worker');
  eq(await canRead(OTHER_OWNER, f1), false, 'other company');
  eq(await canRead(SUP1, 'employeeTermsGlobal/terms.pdf'), true, 'SUP1 reads the employee agreement');
  eq(await canRead(WORKER, 'employeeTermsGlobal/terms.pdf'), true, 'worker still does');
  eq(await canRead(CLIENT, 'employeeTermsGlobal/terms.pdf'), false, 'client still does not');
  eq(await canRead(SUP1, 'expenseInbox/x.jpg'), false, 'SUP1 reads nothing else');
});
await test('K4 uploads_can_write signatures/employee_<SUP1>_1.png true; expenseInbox/x for SUP1 false', async () => {
  eq(await canWrite(SUP1, `signatures/employee_${SUP1}_1.png`), true, 'employee signature');
  eq(await canWrite(SUP1, `signatures/employee_${SUP2}_1.png`), false, "someone else's signature");
  eq(await canWrite(SUP1, `signatures/${SUP1}_1.png`), false, 'the client signature form');
  eq(await canWrite(SUP1, `signed-terms/${SUP1}/1_x.pdf`), true, 'signed terms');
  eq(await canWrite(SUP1, 'expenseInbox/x'), false, 'no other folder');
  eq(await canWrite(SUP1, 'procurementReceipts/' + F1 + '/x.jpg'), false, 'no procurement receipt');
  eq(await canWrite(SUP1, fpath(OWNER, 'pc', F1)), true, 'siteReports photo');
  eq(await canWrite(SUP2, fpath(OWNER, 'pc', F1)), false, 'siteReports of another site');
  eq(await canWrite(STAFF, fpath(OWNER, 'pc', F1)), false, 'staff does not write the photos, though staff writes everything else');
  eq(await canWrite(STAFF, 'expenseInbox/x'), true, 'staff still writes the generic folders');
  eq(await canWrite(WORKER, `signatures/employee_${WORKER}_1.png`), true, 'worker unchanged');
  eq(await canWrite(WORKER, 'expenseInbox/x'), false, 'worker unchanged');
});

console.log('L. Push');
const save = (uid, kind, endpoint = 'https://push.test/e1', k = 'p256-key', a = 'auth-key') =>
  callAs(uid, `select sr_push_save($1, $2, $3, $4) r`, [endpoint, k, a, kind]);
const targets = (kind, at) => all(`select sub_id, endpoint, p256dh, auth, payload from sr_push_targets($1, $2::timestamptz) order by endpoint`, [kind, at]);
const clearDay = (d) => db.exec(`delete from sr_report_events where report_id in (select id from sr_reports where report_day = '${d}');
  delete from sr_reports where report_day = '${d}'`);
const SAT = { d: '2027-03-06', s16: '2027-03-06T08:00:00Z', s1630: '2027-03-06T08:30:00Z', s1730: '2027-03-06T09:30:00Z', sun: '2027-03-07T04:00:00Z' };
await test('L1 push_save reminder by STAFF -> SUPERVISOR_ONLY; summary by SUB ok (owner role); upsert keeps one row', async () => {
  await db.exec(`delete from sr_push_subscriptions`);
  await refused(save(STAFF, 'reminder'), 'SUPERVISOR_ONLY', 'staff reminder');
  await refused(save(OWNER, 'reminder'), 'SUPERVISOR_ONLY', 'owner reminder');
  await refused(save(SUP_OFF, 'reminder'), 'SUPERVISOR_ONLY', 'inactive supervisor');
  await refused(save(STAFF, 'summary'), 'OWNER_ONLY', 'staff summary');
  await refused(save(SUP1, 'summary'), 'OWNER_ONLY', 'supervisor summary');
  await refused(save(SUP1, 'other'), 'BAD_REPORT', 'unknown kind');
  await refusedDetail(save(SUP1, 'reminder', ''), 'BAD_REPORT', 'endpoint');
  await refusedDetail(save(SUP1, 'reminder', 'https://x', ' '), 'BAD_REPORT', 'p256dh');
  eq(Number((await one(`select count(*) n from sr_push_subscriptions`)).n), 0, 'nothing saved by refusals');
  eq((await save(SUB, 'summary', 'https://push.test/sub')).ok, true, 'sub-owner summary');
  await save(SUP1, 'reminder', 'https://push.test/sup1');
  await save(SUP1, 'reminder', 'https://push.test/sup1', 'new-key', 'new-auth');
  const rows = await all(`select user_id, owner_id, kind, p256dh, auth from sr_push_subscriptions where user_id = $1`, [SUP1]);
  eq(rows, [{ user_id: SUP1, owner_id: OWNER, kind: 'reminder', p256dh: 'new-key', auth: 'new-auth' }], 'one row, keys updated');
  eq((await one(`select owner_id from sr_push_subscriptions where user_id = $1`, [SUB])).owner_id, OWNER, "the sub-owner's company is the main owner");
  await save(SUP1, 'reminder', 'https://push.test/sup1-phone2');
  eq(Number((await one(`select count(*) n from sr_push_subscriptions where user_id = $1`, [SUP1])).n), 2, 'another endpoint is another row');
  eq(await callAs(SUP1, `select sr_push_has('https://push.test/sup1', 'reminder') r`), true, 'has');
  eq(await callAs(SUP1, `select sr_push_has('https://push.test/sup1', 'summary') r`), false, 'has: other kind');
  eq(await callAs(SUP2, `select sr_push_has('https://push.test/sup1', 'reminder') r`), false, "has: someone else's");
  eq(await callAs(SUP1, `select sr_push_has('https://push.test/sup1', 'nope') r`), false, 'has: bad kind');
  eq((await callAs(SUP2, `select sr_push_remove('https://push.test/sup1', 'reminder') r`)).removed, false, "cannot remove someone else's");
  eq((await callAs(SUP1, `select sr_push_remove('https://push.test/sup1-phone2', 'reminder') r`)).removed, true, 'remove');
  eq(await callAs(SUP1, `select sr_push_has('https://push.test/sup1-phone2', 'reminder') r`), false, 'gone');
  await refused(callAs(SUP1, `select sr_push_remove('x', 'nope') r`), 'NOT_FOUND', 'bad kind');
});
await test('L2 targets reminder Sat 16:30: SUP1 with F1 not sent -> body "Not sent yet: Sample Residence. Due 5:00 PM."', async () => {
  await wipe();
  await db.exec(`delete from sr_push_subscriptions where kind = 'summary'`);
  await save(SUP2, 'reminder', 'https://push.test/sup2');
  await setSites([[SUP1, 'pc', F1], [SUP2, 'pc', F2]]);
  const t = await targets('reminder', SAT.s1630);
  eq(t.map(r => r.endpoint), ['https://push.test/sup1', 'https://push.test/sup2']);
  eq(t[0].payload, { title: "Today's report", body: 'Not sent yet: Site Alpha. Due 5:00 PM.', url: '/admin.html', tag: 'sr-reminder' });
  eq(t[1].payload.body, 'Not sent yet: Site Beta. Due 5:00 PM.');
  eq([t[0].p256dh, t[0].auth], ['new-key', 'new-auth'], 'the subscription keys come with it');
  eq(t[0].sub_id, (await one(`select id from sr_push_subscriptions where endpoint = 'https://push.test/sup1'`)).id);
  // two sites: names ordered, joined with ", "; late reads the same
  await setSites([[SUP1, 'pc', F1], [SUP1, 'pm', P1], [SUP2, 'pc', F2]]);
  eq((await targets('reminder', SAT.s1730)).map(r => r.payload.body),
    ['Not sent yet: Client House, Site Alpha. Due 5:00 PM.', 'Not sent yet: Site Beta. Due 5:00 PM.'], 'late, two sites');
  await callAs(OWNER, `select sr_set_due_time('16:45') r`);
  eq((await targets('reminder', SAT.s1630))[0].payload.body, 'Not sent yet: Client House, Site Alpha. Due 4:45 PM.', 'company due time');
  await callAs(OWNER, `select sr_set_due_time('17:00') r`);
  // only a supervisor's own current sites; an inactive supervisor and a stale row get nothing
  await as(OWNER);
  await db.query(`update profiles set status = 'inactive' where id = $1`, [SUP2]);
  eq((await targets('reminder', SAT.s1630)).map(r => r.endpoint), ['https://push.test/sup1'], 'inactive supervisor');
  await db.query(`update profiles set status = 'active' where id = $1`, [SUP2]);
  await setSites([[SUP1, 'pc', F1], [SUP1, 'pm', P1], [SUP2, 'pc', F2]]);   // deactivating closed SUP2's site
  eq(await targets('nope', SAT.s1630), [], 'unknown kind');
});
await test('L3 targets reminder: no row when every site sent or no_work; none on Sunday; none for a closed site', async () => {
  const DAY = SAT.d;
  await send(SUP1, SAT.s16, op(), 'pc', F1, rep(DAY, 'pc', F1));
  eq((await targets('reminder', SAT.s1630)).map(r => r.endpoint), ['https://push.test/sup1', 'https://push.test/sup2'], 'SUP1 still owes P1');
  await send(SUP1, SAT.s16, op(), 'pm', P1, { kind: 'no_work', day: DAY, reason: 'rain', note: '' });
  eq((await targets('reminder', SAT.s1630)).map(r => r.endpoint), ['https://push.test/sup2'], 'SUP1 done (report + no work)');
  await db.query(`update folders set completed_at = now() where id = $1`, [F2]);
  eq(await targets('reminder', SAT.s1630), [], 'a closed site never triggers a reminder (R12/R14)');
  await db.query(`update folders set completed_at = null where id = $1`, [F2]);
  await send(SUP2, SAT.s16, op(), 'pc', F2, rep(DAY, 'pc', F2));
  eq(await targets('reminder', SAT.s1630), [], 'everyone sent');
  eq(await targets('reminder', SAT.s1730), [], 'late does not matter once sent');
  await clearDay(DAY);
  eq((await targets('reminder', SAT.sun)).length, 0, 'none on Sunday');
  eq((await targets('reminder', '2027-03-08T09:30:00Z')).length, 2, 'Monday evening: both owe');
});
await test('L4 targets summary: "3 of 4 sites sent, 1 no work, 2 needs waiting"; "1 need waiting" singular; none on Sunday', async () => {
  await wipe();
  await clearDay(SAT.d);
  const F5 = (await one(`insert into folders (owner_id, name) values ($1, 'Site Zeta') returning id`, [OWNER])).id;
  await setSites([[SUP1, 'pc', F1], [SUP1, 'pm', P1], [SUP2, 'pc', F2], [SUP2, 'pm', P2], [SUP3, 'pc', F5]]);
  const DAY = SAT.d;
  await send(SUP1, SAT.s16, op(), 'pc', F1, rep(DAY, 'pc', F1));
  await send(SUP1, SAT.s16, op(), 'pm', P1, rep(DAY, 'pm', P1));
  await send(SUP2, SAT.s16, op(), 'pc', F2, rep(DAY, 'pc', F2));
  await send(SUP2, SAT.s16, op(), 'pm', P2, { kind: 'no_work', day: DAY, reason: 'rain', note: '' });
  const n1 = await raise(SUP1, op(), 'pc', F1), n2 = await raise(SUP2, op(), 'pc', F2);
  await save(OWNER, 'summary', 'https://push.test/owner');
  await save(SUB, 'summary', 'https://push.test/sub');
  await save(OTHER_OWNER, 'summary', 'https://push.test/other');
  const t = await targets('summary', SAT.s1630);
  eq(t.map(r => r.endpoint), ['https://push.test/owner', 'https://push.test/sub'], "the company's owner-role accounts; the other company has no site, so no row");
  eq(t[0].payload, { title: 'Daily reports · Sat 6 Mar', body: '3 of 4 sites sent, 1 no work, 2 needs waiting', url: '/admin.html', tag: 'sr-summary' });
  eq(t[1].payload.body, t[0].payload.body, 'the same text for each owner account');
  await take(STAFF, n1.id);
  eq((await targets('summary', SAT.s1630))[0].payload.body, '3 of 4 sites sent, 1 no work, 1 need waiting', 'singular');
  await take(STAFF, n2.id);
  eq((await targets('summary', SAT.s1630))[0].payload.body, '3 of 4 sites sent, 1 no work, 0 needs waiting', 'none waiting');
  eq((await targets('summary', SAT.sun)).length, 0, 'none on Sunday');
  // nothing left owing: total 0 leaves the first piece out
  await clearDay(DAY);
  await send(SUP2, SAT.s16, op(), 'pm', P2, { kind: 'no_work', day: DAY, reason: 'rain', note: '' });
  await setSites([[SUP2, 'pm', P2]]);
  eq((await targets('summary', SAT.s1630))[0].payload.body, '1 no work, 0 needs waiting', 'no site owes a report');
  // no expected site at all that day: no summary
  eq((await targets('summary', '2027-03-08T10:00:00Z')).length, 2, 'Monday: P2 is expected, not sent');
  await setSites([]);
  eq(await targets('summary', '2027-03-08T10:00:00Z'), [], 'no site, no summary');
  await clearDay(DAY);
  await setSites([[SUP1, 'pc', F1]]);
  await db.query(`update folders set completed_at = now() where id = $1`, [F1]);
  eq(await targets('summary', SAT.s1630), [], 'a closed site is not an expected site');
  await db.query(`update folders set completed_at = null where id = $1`, [F1]);
  // a deactivated owner-role account gets none
  await as(OWNER);
  await db.query(`update profiles set status = 'inactive' where id = $1`, [SUB]);
  eq((await targets('summary', SAT.s1630)).map(r => r.endpoint), ['https://push.test/owner'], 'inactive sub-owner');
  await db.query(`update profiles set status = 'active' where id = $1`, [SUB]);
});
await test('L5 authenticated cannot execute sr_push_targets', async () => {
  eq((await one(`select has_function_privilege('authenticated', 'sr_push_targets(text, timestamptz)', 'execute') r`)).r, false, 'authenticated');
  eq((await one(`select has_function_privilege('anon', 'sr_push_targets(text, timestamptz)', 'execute') r`)).r, false, 'anon');
  eq((await one(`select has_function_privilege('service_role', 'sr_push_targets(text, timestamptz)', 'execute') r`)).r, true, 'service_role');
  await db.exec('set role authenticated');
  try { await refused(db.query(`select * from sr_push_targets('summary')`), 'permission denied'); }
  finally { await db.exec('reset role'); }
  await db.exec('set role service_role');
  try { await db.query(`select * from sr_push_targets('summary')`); }
  finally { await db.exec('reset role'); }
});

console.log('M. Employment Terms read (settings)');
await test('M1 a supervisor reads the employeeTerms row and no other settings row; a worker reads none', async () => {
  await db.query(`insert into settings (key, value) values ('employeeTerms', '{"text":"terms"}'), ('paymentQR', '{"u":1}'), ('invoiceDefaults', '{}')`);
  const rowsAs = async (uid) => {
    await as(uid);
    await db.exec('set role authenticated');
    try { return (await all(`select key from settings order by key`)).map((r) => r.key); }
    finally { await db.exec('reset role'); }
  };
  eq(await rowsAs(SUP1), ['employeeTerms'], 'supervisor');
  eq(await rowsAs(OTHER_SUP), ['employeeTerms'], 'other company supervisor reads the same single key');
  eq(await rowsAs(WORKER), [], 'worker');
  eq(await rowsAs(CLIENT), [], 'client');
  eq((await rowsAs(OWNER)).length, 3, 'owner still reads all');
});

console.log('N. 0131: problem boxes and the emailed record');
const eventsBefore = Number((await one(`select count(*) n from sr_report_events`)).n);
await db.exec(M131);
await db.exec(M131);
const F5 = (await one(`insert into folders (owner_id, name) values ($1, 'Site Delta') returning id`, [OWNER])).id;
await setSites([[SUP1, 'pc', F5]]);
await db.query(`update settings set value = $1 where key = 'invoiceDefaults'`,
  [JSON.stringify({ businessName: "DAC'S BUILDING DESIGN SERVICES", businessAddress: '29 MRC ST., Quezon City' })]);
const sN = (day, at, over, o = op()) => send(SUP1, at, o, 'pc', F5, rep(day, 'pc', F5, over));
const svc = async (sql, params = []) => {
  await db.exec('set role service_role');
  try { return (await one(sql, params)).r; } finally { await db.exec('reset role'); }
};
const outbox = () => all(`select event_id::int id, attempts, sent_at is not null sent, last_error, provider_id from sr_report_emails order by event_id`);
await test('N1 reports sent before 0131 are not queued', async () => {
  assert(eventsBefore > 0, 'there were versions before 0131 (' + eventsBefore + ')');
  eq((await outbox()).length, 0, 'nothing queued');
});
await test('N2 No materials needs the materials, Waiting for permit the permit (300 each)', async () => {
  await refused(sN('2026-12-10', AT.thu11, { problems: { tags: ['no_materials'], note: '' } }), 'MATERIALS_REQUIRED', 'no materials, empty');
  await refused(sN('2026-12-10', AT.thu11, { problems: { tags: ['no_materials'], note: '', materials: '   ' } }), 'MATERIALS_REQUIRED', 'blank');
  await refused(sN('2026-12-10', AT.thu11, { problems: { tags: ['waiting_permit'], note: '' } }), 'PERMIT_REQUIRED', 'permit, empty');
  await refusedDetail(sN('2026-12-10', AT.thu11, { problems: { tags: ['no_materials'], note: '', materials: 'm'.repeat(301) } }), 'BAD_REPORT', 'problems.materials');
  await refusedDetail(sN('2026-12-10', AT.thu11, { problems: { tags: ['waiting_permit'], note: '', permit: 7 } }), 'BAD_REPORT', 'problems.permit');
  eq((await outbox()).length, 0, 'a refused send queues nothing');
});
let N_EV1, N_EV2;
await test('N3 a send stores both boxes and queues one email; text of a tag not picked is dropped', async () => {
  const r = await sN('2026-12-10', AT.thu11, { problems: { tags: ['no_materials', 'waiting_permit'], note: ' Truck late ',
    materials: ' 20 bags cement ', permit: 'Barangay permit' } });
  eq(r.status, 'sent');
  const b = (await one(`select body b from sr_reports where id = $1`, [r.report_id])).b;
  eq(b.problems, { tags: ['no_materials', 'waiting_permit'], note: 'Truck late', materials: '20 bags cement', permit: 'Barangay permit' });
  const q = await outbox();
  eq(q.length, 1, 'one queued');
  N_EV1 = q[0].id;
  // an edit: permit only; the stale materials text is not kept
  const r2 = await sN('2026-12-10', AT.thu11, { problems: { tags: ['waiting_permit'], note: '', materials: 'stale', permit: 'Delivery pass' } });
  eq(r2.report_id, r.report_id, 'same report');
  const b2 = (await one(`select body b from sr_reports where id = $1`, [r.report_id])).b;
  eq(b2.problems, { tags: ['waiting_permit'], note: '', materials: '', permit: 'Delivery pass' });
  const q2 = await outbox();
  eq(q2.length, 2, 'the edit queues a second email');
  N_EV2 = q2[1].id;
  // a retried op (same op id) does not queue again
  const o = op();
  await sN('2026-12-10', AT.thu11, { problems: { tags: ['rain'], note: '' } }, o);
  await sN('2026-12-10', AT.thu11, { problems: { tags: ['rain'], note: '' } }, o);
  eq((await outbox()).length, 3, 'one more for that op, not two');
  const b3 = (await one(`select body b from sr_reports where id = $1`, [r.report_id])).b;
  eq(b3.problems, { tags: ['rain'], note: '', materials: '', permit: '' }, 'an old tag is still accepted');
});
await test('N4 sr_email_claim gives each version as sent then, with its number, Revised mark and letterhead', async () => {
  const items = await svc(`select sr_email_claim(10) r`);
  eq(items.map((x) => Number(x.event_id)), (await outbox()).map((x) => x.id), 'every queued version, oldest first');
  const [first, second] = items;
  eq([first.version, first.revised, first.action], [1, false, 'sent']);
  eq([second.version, second.revised, second.action], [2, true, 'edited']);
  eq(first.report.body.problems.materials, '20 bags cement', 'the first version, not the latest');
  eq(second.report.body.problems.permit, 'Delivery pass');
  eq(first.report.site.name, 'Site Delta');
  eq(first.actor.name, 'Sup One');
  eq(first.company, { name: "DAC'S BUILDING DESIGN SERVICES", address: '29 MRC ST., Quezon City', phone: '', email: '' });
  eq(first.report.day, '2026-12-10');
  eq(typeof first.sent_late, 'boolean');
  eq((await outbox()).map((x) => x.attempts), [1, 1, 1], 'each take counts a try');
  eq(await svc(`select sr_email_claim(10) r`), [], 'not taken again within 4 minutes');
});
await test('N5 done keeps the provider id and is never taken again; failed keeps why and waits', async () => {
  eq(await svc(`select sr_email_done($1, 'resend-123') r`, [N_EV1]), { ok: true });
  eq(await svc(`select sr_email_done($1, 'resend-999') r`, [N_EV1]), { ok: true }, 'saying it twice is harmless');
  eq(await svc(`select sr_email_failed($1, 'boom') r`, [N_EV2]), { ok: true });
  eq(await svc(`select sr_email_failed($1, 'late news') r`, [N_EV1]), { ok: false }, 'a sent one is not marked failed');
  const q = await outbox();
  eq([q[0].sent, q[0].provider_id, q[0].last_error], [true, 'resend-123', null]);
  eq([q[1].sent, q[1].last_error], [false, 'boom']);
  // five minutes later the failed and the untouched one come back; the sent one never does
  await db.query(`update sr_report_emails set last_try_at = last_try_at - interval '5 minutes'`);
  eq((await svc(`select sr_email_claim(10) r`)).map((x) => Number(x.event_id)), [N_EV2, q[2].id]);
  // the second try waits 8 minutes, not 4
  await db.query(`update sr_report_emails set last_try_at = last_try_at - interval '5 minutes'`);
  eq(await svc(`select sr_email_claim(10) r`), [], 'second gap is longer');
  await db.query(`update sr_report_emails set last_try_at = last_try_at - interval '4 minutes'`);
  eq((await svc(`select sr_email_claim(10) r`)).length, 2, 'after 8 minutes');
  // after 14 days a row is left for a person
  await db.query(`update sr_report_emails set queued_at = now() - interval '15 days', last_try_at = now() - interval '1 day'`);
  eq(await svc(`select sr_email_claim(10) r`), [], 'given up after 14 days');
});
await test('N6 closed: RLS on, no policy; only the service role runs the email functions', async () => {
  const t = await one(`select relrowsecurity r from pg_class where relname = 'sr_report_emails'`);
  eq(t.r, true, 'RLS on');
  eq(Number((await one(`select count(*) n from pg_policies where tablename = 'sr_report_emails'`)).n), 0, 'no policy');
  for (const f of ['sr_email_item(bigint)', 'sr_email_claim(int)', 'sr_email_done(bigint, text)', 'sr_email_failed(bigint, text)']) {
    eq((await one(`select has_function_privilege('authenticated', '${f}', 'execute') r`)).r, false, 'authenticated ' + f);
    eq((await one(`select has_function_privilege('anon', '${f}', 'execute') r`)).r, false, 'anon ' + f);
    eq((await one(`select has_function_privilege('service_role', '${f}', 'execute') r`)).r, true, 'service_role ' + f);
  }
  for (const f of ['sr_clean_body(uuid, text, uuid, jsonb)', 'sr_report_email_queue()'])
    eq((await one(`select has_function_privilege('authenticated', '${f}', 'execute') r`)).r, false, 'authenticated ' + f);
  await as(OWNER);
  await db.exec('set role authenticated');
  try {
    await refused(db.query('select * from sr_report_emails'), 'permission denied', 'select');
    await refused(db.query(`select sr_email_claim(5)`), 'permission denied', 'claim');
  } finally { await db.exec('reset role'); }
});
await test('N7 a deleted report version takes its email row with it (test clean-ups still work)', async () => {
  const id = (await outbox())[0].id;
  const rid = (await one(`select report_id r from sr_report_events where id = $1`, [id])).r;
  await db.query(`delete from sr_report_events where report_id = $1`, [rid]);
  await db.query(`delete from sr_reports where id = $1`, [rid]);
  eq((await outbox()).length, 0, 'rows gone with their versions');
});

console.log('O. 0132: who gets the email, and the Gmail status');
await db.exec(M132);
await db.exec(M132);
const setup = (uid = OWNER) => callAs(uid, `select sr_get_email_setup() r`);
const setTo = (sqlArray, uid = OWNER) => callAs(uid, `select sr_set_email_to(${sqlArray}) r`);
const boxO = () => all(`select event_id::int id, sent_at is not null sent, skipped_at is not null skipped, last_error from sr_report_emails order by event_id`);
const sendO = () => sN('2026-12-09', AT.wed11, {});
const claimO = () => svc(`select sr_email_claim(10) r`);
const dueNow = async () => (await callAs(OWNER, `select sr_supervisor_list() r`)).due_time;
await test('O1 until a list is saved, the company inbox gets it (and the setup says so)', async () => {
  const s = await setup();
  eq([s.to, s.saved, s.default_to, s.waiting, s.last_sent_at, s.problem, s.last_run_at, s.ready],
    [['dacsapplication@gmail.com'], false, 'dacsapplication@gmail.com', 0, null, null, null, null]);
  await sendO();
  const items = await claimO();
  eq(items.length, 1, 'one claimed');
  eq(items[0].to, ['dacsapplication@gmail.com'], 'default list on the item');
  await svc(`select sr_email_done($1, 'm1') r`, [Number(items[0].event_id)]);
});
await test('O2 sr_set_email_to: trims, lower-cases, drops repeats; refuses bad, too many, null; main owner only', async () => {
  const due = await dueNow();
  eq((await setTo(`array['  Boss@X.com ','boss@x.com','b@y.ph']`)).to, ['boss@x.com', 'b@y.ph']);
  eq((await setup()).to, ['boss@x.com', 'b@y.ph']);
  eq((await setup()).saved, true);
  await refused(setTo(`array['nope']`), 'BAD_EMAIL', 'not an address');
  await refused(setTo(`array[E'a@b.co\\nBcc: c@d.co']`), 'BAD_EMAIL', 'a line break');
  await refused(setTo(`array['ok@x.ph', '']`), 'BAD_EMAIL', 'an empty element');
  await refused(setTo(`array['${'x'.repeat(250)}@a.com']`), 'BAD_EMAIL', 'longer than 254');
  await refused(setTo(`null::text[]`), 'BAD_EMAIL', 'null');
  await refused(setTo(`array['a@x.ph','b@x.ph','c@x.ph','d@x.ph','e@x.ph','f@x.ph']`), 'TOO_MANY_EMAILS', 'six');
  eq((await setTo(`array['a@x.ph','A@x.ph','b@x.ph','c@x.ph','d@x.ph','e@x.ph']`)).to.length, 5, 'six with a repeat is five');
  await refused(setTo(`array['s@x.ph']`, STAFF), 'MAIN_OWNER_ONLY', 'staff');
  await refused(setTo(`array['s@x.ph']`, SUB), 'MAIN_OWNER_ONLY', 'sub-owner');
  await refused(setup(STAFF), 'MAIN_OWNER_ONLY', 'staff reads');
  await refused(setup(SUP1), 'MAIN_OWNER_ONLY', 'supervisor reads');
  eq((await setTo(`array[]::text[]`)).to, [], 'empty is allowed (paused)');
  eq((await setup()).to, [], 'paused list reads back empty, not the default');
  eq(await dueNow(), due, 'the due time is untouched');
});
await test('O3 the list is read when the email goes out, not when the report was sent', async () => {
  await setTo(`array['first@x.com']`);
  await sendO();
  await setTo(`array['second@x.com', 'third@x.com']`);
  const items = await claimO();
  eq(items.length, 1);
  eq(items[0].to, ['second@x.com', 'third@x.com']);
  await svc(`select sr_email_done($1, 'm3') r`, [Number(items[0].event_id)]);
});
await test('O4 an empty list: the report is marked not emailed and is never sent later', async () => {
  await setTo(`array[]::text[]`);
  await sendO();
  eq(await claimO(), [], 'nothing to send');
  const last = (await boxO()).pop();
  eq([last.sent, last.skipped, last.last_error], [false, true, 'not emailed: no address']);
  eq((await setup()).waiting, 0, 'a skipped one is not waiting');
  await setTo(`array['back@x.com']`);
  await db.query(`update sr_report_emails set last_try_at = now() - interval '3 hours'`);
  eq(await claimO(), [], 'filling the list again sends no old report');
});
await test('O5 the setup shows last sent, the newest problem while something waits, and the run marker', async () => {
  const s0 = await setup();
  assert(s0.last_sent_at, 'last sent shown');
  await sendO();
  const [it] = await claimO();
  await svc(`select sr_email_failed($1, 'Gmail refused the app password') r`, [Number(it.event_id)]);
  const s1 = await setup();
  eq([s1.problem, s1.waiting], ['Gmail refused the app password', 1]);
  eq(await svc(`select sr_email_seen(false) r`), { ok: true });
  const s2 = await setup();
  eq(s2.ready, false);
  assert(s2.last_run_at, 'run time shown');
  await svc(`select sr_email_seen(true) r`);
  eq((await setup()).ready, true);
  eq(Number((await one(`select count(*) n from sr_email_runs`)).n), 1, 'one row only');
  await svc(`select sr_email_done($1, 'm5') r`, [Number(it.event_id)]);
  const s3 = await setup();
  eq([s3.problem, s3.waiting], [null, 0], 'no problem once nothing waits');
});
await test('O6 closed: the run table has RLS and no policy; grants as planned', async () => {
  eq((await one(`select relrowsecurity r from pg_class where relname = 'sr_email_runs'`)).r, true, 'RLS on');
  eq(Number((await one(`select count(*) n from pg_policies where tablename = 'sr_email_runs'`)).n), 0, 'no policy');
  eq((await one(`select has_table_privilege('authenticated', 'sr_email_runs', 'select') r`)).r, false, 'no table grant');
  const can = async (role, f) => (await one(`select has_function_privilege('${role}', '${f}', 'execute') r`)).r;
  for (const f of ['sr_email_seen(boolean)', 'sr_email_to(uuid)']) {
    eq(await can('authenticated', f), false, 'authenticated ' + f);
    eq(await can('anon', f), false, 'anon ' + f);
  }
  eq(await can('service_role', 'sr_email_seen(boolean)'), true, 'service_role seen');
  for (const f of ['sr_set_email_to(text[])', 'sr_get_email_setup()']) {
    eq(await can('authenticated', f), true, 'authenticated ' + f);
    eq(await can('anon', f), false, 'anon ' + f);
  }
  for (const f of ['sr_email_item(bigint)', 'sr_email_claim(int)'])
    eq(await can('service_role', f), true, 'service_role ' + f + ' still');
});

console.log('P. 0133: Project Management projects that are not finished');
const pcBefore133 = await all(`select project_id id, name from sr_company_sites($1) where project_system = 'pc' order by name, project_id`, [OWNER]);
const pmBefore133 = (await all(`select name from sr_company_sites($1) where project_system = 'pm' order by name`, [OWNER])).map(r => r.name);
await db.exec(M133);
await db.exec(M133);
const pmProject = async (name, status, owner) => (await one(
  `insert into construction_projects (project_name, client_name, owner_id, status) values ($1, 'C', $2, $3) returning id`,
  [name, owner || null, status])).id;
const PM_PEND = await pmProject('PM Pending', 'pending_agreement');
await pmProject('PM Ready', 'ready');
await pmProject('PM Hold', 'on-hold');
await pmProject('PM Blank', null);
const PM_DONE = await pmProject('PM Done', 'completed');
const PM_TERM = await pmProject('PM Term', 'terminated');
await pmProject('PM Done Caps', 'Completed ');
const PM_OTHER = await pmProject('PM Other Co', 'ready', OTHER_OWNER);
const pmNames = async () => (await all(`select name from sr_company_sites($1) where project_system = 'pm' order by name`, [OWNER])).map(r => r.name);
await test('P1 not-finished Project Management projects are listed; completed, terminated (any casing) and Project Control are as before', async () => {
  eq(pmBefore133.slice(0, 2), ['Client House', 'Named Villa'], 'the active ones were listed before 0133');
  assert(!pmBefore133.includes('Finished'), 'a completed one was not');
  eq(await pmNames(), pmBefore133.concat(['PM Blank', 'PM Hold', 'PM Pending', 'PM Ready']).sort(), 'the four unfinished ones join');
  for (const gone of ['Finished', 'PM Done', 'PM Term', 'PM Done Caps', 'PM Other Co'])
    assert(!(await pmNames()).includes(gone), gone + ' stays out');
  eq(await all(`select project_id id, name from sr_company_sites($1) where project_system = 'pc' order by name, project_id`, [OWNER]), pcBefore133,
    'Project Control unchanged');
});
await test("P2 assign a pending project; completed, terminated and another company's project are NOT_A_SITE", async () => {
  eq((await assign(OWNER, SUP1, 'pm', PM_PEND)).ok, true);
  const list = await callAs(OWNER, `select sr_supervisor_list() r`);
  eq(list.sites.find(s => s.system === 'pm' && s.project_id === PM_PEND).supervisor_id, SUP1, 'listed with its supervisor');
  await refused(assign(OWNER, SUP1, 'pm', PM_DONE), 'NOT_A_SITE', 'completed');
  await refused(assign(OWNER, SUP1, 'pm', PM_TERM), 'NOT_A_SITE', 'terminated');
  await refused(assign(OWNER, SUP1, 'pm', PM_OTHER), 'NOT_A_SITE', 'other company');
});
await test('P3 an assigned project that becomes completed leaves the list and reads as removed; back to ready, it returns', async () => {
  await one(`update construction_projects set status = 'completed' where id = $1 returning id`, [PM_PEND]);
  eq(await callAs(OWNER, `select sr_site_name($1, 'pm', $2) r`, [OWNER, PM_PEND]), null, 'no name once completed');
  let list = await callAs(OWNER, `select sr_supervisor_list() r`);
  assert(!list.sites.some(s => s.project_id === PM_PEND), 'left the site list');
  const mine = list.supervisors.find(p => p.id === SUP1).sites.find(s => s.project_id === PM_PEND);
  eq(mine && mine.name, null, "the supervisor's card reads it as removed");
  await one(`update construction_projects set status = 'ready' where id = $1 returning id`, [PM_PEND]);
  eq(await callAs(OWNER, `select sr_site_name($1, 'pm', $2) r`, [OWNER, PM_PEND]), 'PM Pending', 'back again');
});
await test('P4 sr_company_sites stays internal', async () => {
  for (const role of ['authenticated', 'anon'])
    eq((await one(`select has_function_privilege('${role}', 'sr_company_sites(uuid)', 'execute') r`)).r, false, role);
});

console.log('Q. 0134: start and target dates on the Today cards');
// The live construction_projects keeps both dates as text (0001 start_date, 0008 planned_end_date).
await db.exec(`alter table construction_projects add column if not exists start_date text;
               alter table construction_projects add column if not exists planned_end_date text;`);
const dropDates = (sites) => sites.map(s => { const c = Object.assign({}, s); delete c.start_date; delete c.target_date; return c; });
const sitesBefore134 = (await homeNow(SUP1)).sites;
await db.exec(M134);
await db.exec(M134);
const Q_PC = (await one(`insert into folders (owner_id, name, start_date, target_end_date) values ($1, 'Site Dated', '2026-11-01', '2027-01-29') returning id`, [OWNER])).id;
const Q_PC0 = (await one(`insert into folders (owner_id, name) values ($1, 'Site Undated') returning id`, [OWNER])).id;
const qPm = async (name, s, e) => (await one(
  `insert into construction_projects (project_name, client_name, owner_id, status, start_date, planned_end_date) values ($1, 'C', $2, 'ready', $3, $4) returning id`,
  [name, OWNER, s, e])).id;
const Q_PM = await qPm('PM Dated', '2026-11-04', ' 2026-12-04 ');
const Q_PM_BLANK = await qPm('PM Blank Dates', '', null);
const Q_PM_BAD = await qPm('PM Bad Dates', '2026-02-30', '12/04/2026');
const qSite = (h, id) => h.sites.find(s => s.project_id === id);
await test('Q1 the sites already on the Today screen read exactly as before, plus the two date keys', async () => {
  const after = (await homeNow(SUP1)).sites;
  for (const s of after) assert('start_date' in s && 'target_date' in s, s.name + ' has both keys');
  eq(dropDates(after), sitesBefore134, 'every other key unchanged');
});
await test('Q2 Project Control dates come from the folder; Project Management text dates are read as days, blank or invalid = null', async () => {
  for (const [s, p] of [['pc', Q_PC], ['pc', Q_PC0], ['pm', Q_PM], ['pm', Q_PM_BLANK], ['pm', Q_PM_BAD]])
    eq((await assign(OWNER, SUP1, s, p)).ok, true, 'assigned ' + s);
  const h = await homeNow(SUP1);
  const d = (id) => [qSite(h, id).start_date, qSite(h, id).target_date];
  eq(d(Q_PC), ['2026-11-01', '2027-01-29'], 'Project Control dates');
  eq(d(Q_PC0), [null, null], 'Project Control not set');
  eq(d(Q_PM), ['2026-11-04', '2026-12-04'], 'Project Management dates, trimmed');
  eq(d(Q_PM_BLANK), [null, null], 'blank');
  eq(d(Q_PM_BAD), [null, null], '30 Feb and 12/04/2026 are not days');
  assert(typeof qSite(h, Q_PC).status === 'string', 'the status keys are still there');
});
await test("Q3 a site's dates are scoped to its company; an unknown system reads as not set", async () => {
  eq(await one(`select sr_site_dates($1, 'pc', $2) r`, [OTHER_OWNER, Q_PC]).then(r => r.r), { start_date: null, target_date: null }, 'another company');
  eq(await one(`select sr_site_dates($1, 'xx', $2) r`, [OWNER, Q_PC]).then(r => r.r), { start_date: null, target_date: null }, 'unknown system');
  eq((await one(`select sr_text_day(' 2026-12-04 ')::text r`)).r, '2026-12-04', 'trimmed day');
  for (const bad of ['', '  ', '2026-13-01', '2026-02-30', '04/12/2026', 'soon'])
    eq((await one(`select sr_text_day($1) r`, [bad])).r, null, JSON.stringify(bad));
});
await test('Q4 a target before the start is refused; either date alone is fine', async () => {
  await refused(one(`update folders set start_date = '2027-02-01', target_end_date = '2027-01-31' where id = $1 returning id`, [Q_PC]),
    'folders_target_after_start_ck', 'target before start');
  await one(`update folders set start_date = null, target_end_date = '2027-01-31' where id = $1 returning id`, [Q_PC0]);
  await one(`update folders set start_date = '2027-01-31', target_end_date = '2027-01-31' where id = $1 returning id`, [Q_PC0]);
});
await test('Q5 the new functions stay internal; sr_home() is still callable', async () => {
  const can = async (role, f) => (await one(`select has_function_privilege('${role}', '${f}', 'execute') r`)).r;
  for (const f of ['sr_text_day(text)', 'sr_site_dates(uuid, text, uuid)', 'sr_home_at(uuid, timestamptz)'])
    for (const role of ['authenticated', 'anon']) eq(await can(role, f), false, role + ' ' + f);
  eq(await can('authenticated', 'sr_home()'), true, 'sr_home()');
});

console.log('R. 0148: a new report starts with the last crew');
await test('R1 the crew of the last full report, in its order; a No-work day is skipped; nobody switched off, an intern or removed', async () => {
  const W2 = U(71), W3 = U(72), W4 = U(73);
  await db.query(`insert into profiles (id, role, owner_id, status, display_name) values
    ($1, 'worker', $4, 'active', 'Zed'), ($2, 'worker', $4, 'active', 'Abe'), ($3, 'worker', $4, 'active', 'Lou')`, [W2, W3, W4, OWNER]);
  const site = (await one(`insert into folders (owner_id, name) values ($1, 'Site Crew') returning id`, [OWNER])).id;
  await db.query(`insert into sr_supervisor_sites (owner_id, supervisor_id, project_system, project_id, assigned_by, assigned_at) values ($1, $2, 'pc', $3, $1, '2026-12-01T00:00:00Z')`, [OWNER, SUP1, site]);
  const AT14 = '2026-12-14T08:00:00Z';
  eq((await start(SUP1, AT14, 'pc', site)).last_crew, [], 'no report yet');
  await send(SUP1, '2026-12-10T08:00:00Z', op(), 'pc', site, rep('2026-12-10', 'pc', site, { crew: [WORKER] }));
  await send(SUP1, '2026-12-11T08:00:00Z', op(), 'pc', site, rep('2026-12-11', 'pc', site, { crew: [W2, TL, W3, W4] }));
  await send(SUP1, '2026-12-12T08:00:00Z', op(), 'pc', site, { kind: 'no_work', day: '2026-12-12', reason: 'rain', note: '' });
  let r = await start(SUP1, AT14, 'pc', site);
  eq([r.plan_from, r.last_crew], ['2026-12-11', [W2, TL, W3, W4]]);
  await db.query(`update profiles set status = 'inactive' where id = $1`, [W3]);
  await db.exec(`create table if not exists ojt_accounts (user_id uuid primary key)`);
  await db.query(`insert into ojt_accounts (user_id) values ($1)`, [W4]);
  try {
    r = await start(SUP1, AT14, 'pc', site);
    eq(r.last_crew, [W2, TL]);
    assert(r.last_crew.every((x) => r.crew_choices.some((c) => c.id === x)), 'only people who can be picked');
    const sentR = await send(SUP1, AT14, op(), 'pc', site, rep('2026-12-14', 'pc', site, { crew: r.last_crew }));
    eq(sentR.status, 'sent', 'the server takes that crew');
  } finally {
    await db.query(`delete from ojt_accounts where user_id = $1`, [W4]);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log(failures.join('\n')); process.exit(1); }
