// ═════════════════════════════════════════════════
// EASY REQUESTS SWITCH (0137) — ON PGLITE
//   npm run test:sql
// SETUP: PGlite with an auth schema, roles anon / authenticated, profiles, and
// is_owner / is_staff (live bodies, as in ojt_office.pglite.mjs) and
// ojt_is_main_owner (0129's body). Then runs 0137 VERBATIM, twice.
// Spec: docs/superpowers/specs/2026-12-15-workmate-easy-requests-design.md (§5.1)
// ═════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { ROOT } from './ll_base.mjs';

const lf = (s) => s.replace(/\r\n/g, '\n');
const M137 = lf(fs.readFileSync(path.join(ROOT, 'supabase/migrations/0137_easy_requests_switch.sql'), 'utf8'));
const live = (n) => lf(fs.readFileSync(path.join(ROOT, 'supabase/tests/fixtures/live-0129', n + '.sql'), 'utf8'));

const OWNER = '10000000-0000-4000-8000-000000000001';
const SUB = '10000000-0000-4000-8000-000000000002';
const STAFF = '10000000-0000-4000-8000-000000000003';
const WORKER = '10000000-0000-4000-8000-000000000004';
const LEADER = '10000000-0000-4000-8000-000000000005';
const OUTSIDER = '10000000-0000-4000-8000-000000000006';
const OTHER_OWNER = '10000000-0000-4000-8000-000000000007';
const ALL = [OWNER, SUB, STAFF, WORKER, LEADER, OUTSIDER, OTHER_OWNER];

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
  status text default 'active', display_name text, allowed_modules jsonb);
create function auth_role() returns text language sql stable security definer set search_path = public as
  $$ select role from profiles where id = auth.uid() $$;
${live('is_owner')}
${live('is_staff')}
-- 0129's body, verbatim.
create function ojt_is_main_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles
                  where id = auth.uid() and role = 'owner'
                    and owner_id is null and status = 'active')
$$;
`;

const SEED = `
insert into auth.users (id) values ${ALL.map((i) => `('${i}')`).join(', ')};
insert into profiles (id, role, owner_id, status) values
  ('${OWNER}', 'owner', null, 'active'),
  ('${SUB}', 'owner', '${OWNER}', 'active'),
  ('${STAFF}', 'staff', '${OWNER}', 'active'),
  ('${WORKER}', 'worker', '${OWNER}', 'active'),
  ('${LEADER}', 'teamLeader', '${OWNER}', 'active'),
  ('${OUTSIDER}', 'worker', '${OTHER_OWNER}', 'active'),
  ('${OTHER_OWNER}', 'owner', null, 'active');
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

const db = new PGlite();
await db.exec(SETUP);
await db.exec(M137);
await db.exec(M137);   // idempotent: a second run changes nothing and fails nothing
await db.exec(SEED);

await test('E1 req_easy_set: main owner turns it on and off; on twice is one row', async () => {
  await as(db, OWNER);
  eq(Object.entries((await one(db, `select req_easy_set($1, true) r`, [WORKER])).r).sort(), [["easy", true], ["user_id", WORKER]]);   // jsonb key order is not part of the contract
  await one(db, `select req_easy_set($1, true)`, [WORKER]);
  await as(db, null);
  eq((await one(db, `select count(*)::int n from req_easy_accounts where user_id = $1`, [WORKER])).n, 1);
  await as(db, OWNER);
  eq(Object.entries((await one(db, `select req_easy_set($1, false) r`, [WORKER])).r).sort(), [["easy", false], ["user_id", WORKER]]);   // jsonb key order is not part of the contract
  await as(db, null);
  eq((await one(db, `select count(*)::int n from req_easy_accounts where user_id = $1`, [WORKER])).n, 0);
});

await test('E2 req_easy_set: staff and a sub-owner are refused NOT_MAIN_OWNER', async () => {
  await as(db, STAFF);
  await refused(db, `select req_easy_set($1, true)`, [WORKER], 'NOT_MAIN_OWNER');
  await as(db, SUB);
  await refused(db, `select req_easy_set($1, true)`, [WORKER], 'NOT_MAIN_OWNER');
  await as(db, null);
  await refused(db, `select req_easy_set($1, true)`, [WORKER], 'NOT_MAIN_OWNER');
});

await test('E3 req_easy_set: staff or owner target -> EASY_ROLE_NOT_ALLOWED; leader target is allowed', async () => {
  await as(db, OWNER);
  await refused(db, `select req_easy_set($1, true)`, [STAFF], 'EASY_ROLE_NOT_ALLOWED');
  await refused(db, `select req_easy_set($1, true)`, [SUB], 'EASY_ROLE_NOT_ALLOWED');
  eq(Object.entries((await one(db, `select req_easy_set($1, true) r`, [LEADER])).r).sort(), [["easy", true], ["user_id", LEADER]]);   // jsonb key order is not part of the contract
  await as(db, null);
  eq((await one(db, `select count(*)::int n from req_easy_accounts where user_id in ($1, $2)`, [STAFF, SUB])).n, 0);
});

await test('E4 req_easy_set: a person of another company, or nobody -> USER_NOT_FOUND', async () => {
  await as(db, OWNER);
  await refused(db, `select req_easy_set($1, true)`, [OUTSIDER], 'USER_NOT_FOUND');
  await refused(db, `select req_easy_set($1, true)`, ['99999999-9999-4999-8999-999999999999'], 'USER_NOT_FOUND');
  await refused(db, `select req_easy_set($1, true)`, [OWNER], 'USER_NOT_FOUND');
});

await test('E5 req_easy_me: true for the caller only when their own switch is on; false with no session', async () => {
  await as(db, OWNER);
  await one(db, `select req_easy_set($1, true)`, [WORKER]);   // LEADER is on from E3
  await as(db, WORKER);
  eq((await one(db, `select req_easy_me() v`)).v, true);
  await as(db, LEADER);
  eq((await one(db, `select req_easy_me() v`)).v, true);
  await as(db, STAFF);
  eq((await one(db, `select req_easy_me() v`)).v, false);
  await as(db, OUTSIDER);
  eq((await one(db, `select req_easy_me() v`)).v, false);
  await as(db, null);
  eq((await one(db, `select req_easy_me() v`)).v, false);
  await as(db, OWNER);
  await one(db, `select req_easy_set($1, false)`, [WORKER]);
  await as(db, WORKER);
  eq((await one(db, `select req_easy_me() v`)).v, false);
});

await test('E6 req_easy_company_list: owner and staff get the ids; a worker -> NOT_ADMIN', async () => {
  await as(db, OWNER);
  eq((await one(db, `select req_easy_company_list() v`)).v, [LEADER]);
  await one(db, `select req_easy_set($1, true)`, [WORKER]);
  eq((await one(db, `select req_easy_company_list() v`)).v, [WORKER, LEADER]);   // sorted by id
  await as(db, STAFF);
  eq((await one(db, `select req_easy_company_list() v`)).v, [WORKER, LEADER]);
  await as(db, OTHER_OWNER);
  eq((await one(db, `select req_easy_company_list() v`)).v, []);   // another company sees none of ours
  await as(db, WORKER);
  await refused(db, `select req_easy_company_list()`, [], 'NOT_ADMIN');
  await as(db, null);
  await refused(db, `select req_easy_company_list()`, [], 'NOT_ADMIN');
});

await test('E7 req_easy_accounts: authenticated cannot select or insert directly', async () => {
  await as(db, OWNER);
  await refused(db, `select * from req_easy_accounts`, [], 'permission denied');
  await refused(db, `insert into req_easy_accounts (user_id, owner_id, set_by) values ($1, $2, $2)`, [OUTSIDER, OWNER], 'permission denied');
  await refused(db, `delete from req_easy_accounts`, [], 'permission denied');
  await as(db, null);
  const r = await one(db, `select (select relrowsecurity from pg_class where relname = 'req_easy_accounts') rls,
    (select count(*)::int from pg_policies where tablename = 'req_easy_accounts') pol`);
  eq([r.rls, r.pol], [true, 0]);
});

await test('E8 anon cannot execute any of the three functions; authenticated can', async () => {
  await as(db, null);
  const r = await db.query(`select p.proname, has_function_privilege('anon', p.oid, 'execute') anon,
    has_function_privilege('authenticated', p.oid, 'execute') auth from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname like 'req\\_easy\\_%' order by 1`);
  eq(r.rows.map((x) => [x.proname, x.anon, x.auth]), [
    ['req_easy_company_list', false, true], ['req_easy_me', false, true], ['req_easy_set', false, true]]);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { for (const f of failures) console.log('  - ' + f); process.exit(1); }
