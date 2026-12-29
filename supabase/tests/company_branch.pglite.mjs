// ════════════════════════════════════════════════════════════════════
// COMPANY BRANCH PROJECTS (0152) — ON PGLITE
//   npm run test:sql
// Runs the real table and access files (0001, 0002, 0005, 0018), then 0152 VERBATIM.
// Nothing here talks to the live database.
//   node supabase/tests/company_branch.pglite.mjs
// ════════════════════════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const mig = (f) => fs.readFileSync(path.join(ROOT, 'supabase/migrations', f), 'utf8').replace(/\r\n/g, '\n');
const M152 = mig('0152_company_branch.sql');

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || 'not equal') + ': ' + JSON.stringify(a) + ' vs ' + JSON.stringify(b)); };

const id = (n) => '00000000-0000-4000-8000-0000000' + n;
const OWNER = id('00001'), OWNER2 = id('00002'), STAFF = id('00003'), CLIENT = id('00004'), WORKER = id('00006'), PARTNER = id('00007'),
      NOROLE = id('00008'), LEADER = id('00009');
const MAIL = { [OWNER]: 'owner@x.test', [OWNER2]: 'pm@x.test', [STAFF]: 'staff@x.test', [CLIENT]: 'client@x.test',
               [WORKER]: 'worker@x.test', [PARTNER]: 'partner@x.test', [NOROLE]: 'norole@x.test', [LEADER]: 'leader@x.test' };
const ROLE = { [OWNER]: 'owner', [OWNER2]: 'owner', [STAFF]: 'staff', [CLIENT]: 'client', [WORKER]: 'worker', [PARTNER]: 'partner',
               [NOROLE]: null, [LEADER]: 'teamLeader' };
const JOB = id('0c001'), BRANCH = id('0c002'), DONE = id('0c003'), DONE_BRANCH = id('0c004'), STOPPED = id('0c005');

const db = new PGlite();
const as = async (uid) => {
  await db.exec(`reset role; select set_config('t.uid', '${uid || ''}', false), set_config('t.email', '${uid ? MAIL[uid] : ''}', false);`);
  if (uid) await db.exec('set role authenticated');
};
// Every try runs in its own transaction and is undone, so no test leans on another.
async function attempt(uid, sql, then) {
  await as(uid);
  await db.exec('begin');
  try {
    const r = await db.query(sql);
    const out = { rows: r.affectedRows || 0 };
    if (then) { await as(null); out.row = (await db.query(then)).rows[0]; }
    return out;
  } catch (e) { return { error: e.message }; }
  finally { await db.exec('rollback'); await as(null); }
}
const refusedWith = async (uid, sql, code) => {
  const r = await attempt(uid, sql);
  if (!r.error) throw new Error(`it was SAVED (${r.rows} row) for ${ROLE[uid]}: ` + sql.slice(0, 90));
  if (!r.error.includes(code)) throw new Error(`wanted ${code}, got: ` + r.error);
};
const notSaved = async (uid, sql) => {
  const r = await attempt(uid, sql);
  if (!r.error && r.rows > 0) throw new Error('it was SAVED for ' + ROLE[uid] + ': ' + sql.slice(0, 90));
};
const saved = async (uid, sql, then) => {
  const r = await attempt(uid, sql, then);
  if (r.error || !r.rows) throw new Error('should save for ' + ROLE[uid] + ' but: ' + (r.error || 'no row changed'));
  return r.row;
};
const row = (pid) => `select is_branch, status, client_name, budget::numeric::int budget from construction_projects where id = '${pid}'`;

await db.exec(`create role anon; create role authenticated; create role service_role;
create schema auth; create schema storage;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('email', current_setting('t.email', true)) $$;
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, owner_id text);
create table storage.buckets (id text primary key, name text, public boolean);
alter table storage.objects enable row level security;
create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1, '/') $$;`);
for (const f of ['0001_init.sql', '0002_rls.sql', '0005_fix_auth_email.sql', '0018_project_partner_email.sql', '0008_construction_project_budget.sql'])
  await db.exec(mig(f).replace(/create extension[^;]*;/gi, ''));
await db.exec(`grant usage on schema public, auth to anon, authenticated;
grant all on all tables in schema public to anon, authenticated;`);
for (const u of Object.keys(MAIL)) await db.query('insert into auth.users values ($1, $2)', [u, MAIL[u]]);
for (const u of Object.keys(MAIL)) await db.query(
  `insert into profiles (id, email, role, owner_id) values ($1, $2, $3, $4)
   on conflict (id) do update set email = excluded.email, role = excluded.role, owner_id = excluded.owner_id`,
  [u, MAIL[u], ROLE[u], [STAFF, WORKER, LEADER, OWNER2].includes(u) ? OWNER : null]);
// Jobs on file before 0152.
await db.exec(`insert into construction_projects (id, project_name, client_name, client_email, budget, status) values
  ('${JOB}', 'Sample Residence', 'Client A', 'client@x.test', 500000, 'active'),
  ('${BRANCH}', 'Branch One', 'Company', 'client@x.test', 100000, 'ready'),
  ('${DONE}', 'Finished House', 'Client B', null, 200000, 'completed'),
  ('${DONE_BRANCH}', 'Finished Branch', 'Company', null, 0, 'active'),
  ('${STOPPED}', 'Stopped House', 'Client C', null, 200000, 'terminated');`);
const before = (await db.query('select id, project_name, client_name, client_email, budget, status, updated_at from construction_projects order by id')).rows;
await db.exec('begin;' + M152 + ';commit;');
await db.exec('begin;' + M152 + ';commit;');   // twice: safe to run again
const after = (await db.query('select id, project_name, client_name, client_email, budget, status, updated_at from construction_projects order by id')).rows;
const flags = (await db.query('select count(*)::int n, count(*) filter (where is_branch = false)::int off from construction_projects')).rows[0];
// Two branches, turned on the way the owner will.
await as(OWNER);
await db.exec(`update construction_projects set is_branch = true where id in ('${BRANCH}', '${DONE_BRANCH}');
update construction_projects set status = 'completed' where id = '${DONE_BRANCH}';`);
await as(null);

await test('the migration changes no job: every one starts as a client job, nothing else moves', () => {
  eq(after, before); eq(flags, { n: 5, off: 5 });
});
await test('the column cannot be empty', () => refusedWith(OWNER, `update construction_projects set is_branch = null where id = '${JOB}'`, 'null'));
await test('an owner account turns it on and off on an open job', async () => {
  for (const u of [OWNER, OWNER2]) {
    eq((await saved(u, `update construction_projects set is_branch = true where id = '${JOB}'`, row(JOB))).is_branch, true);
    eq((await saved(u, `update construction_projects set is_branch = false where id = '${BRANCH}'`, row(BRANCH))),
      { is_branch: false, status: 'ready', client_name: 'Company', budget: 100000 });
  }
});
await test('an owner account adds a new branch', async () => {
  eq((await saved(OWNER, `insert into construction_projects (id, client_name, status, is_branch) values ('${id('0c009')}', 'Company', 'active', true)`,
    row(id('0c009')))).is_branch, true);
});
await test('staff cannot turn it on or off, or add a branch', async () => {
  await refusedWith(STAFF, `update construction_projects set is_branch = true where id = '${JOB}'`, 'BRANCH_OWNER_ONLY');
  await refusedWith(STAFF, `update construction_projects set is_branch = false where id = '${BRANCH}'`, 'BRANCH_OWNER_ONLY');
  await refusedWith(STAFF, `insert into construction_projects (client_name, is_branch) values ('Company', true)`, 'BRANCH_OWNER_ONLY');
});
await test('staff can still add a client job and edit the details of any job', async () => {
  eq((await saved(STAFF, `insert into construction_projects (id, client_name) values ('${id('0c008')}', 'Client D')`, row(id('0c008')))).is_branch, false);
  eq((await saved(STAFF, `update construction_projects set client_name = 'New name' where id = '${BRANCH}'`, row(BRANCH))).client_name, 'New name');
  eq((await saved(STAFF, `update construction_projects set client_name = 'New name', is_branch = true where id = '${BRANCH}'`, row(BRANCH))).is_branch, true);
});
await test('clients, partners, workers and an account with no role cannot change it', async () => {
  for (const u of [CLIENT, PARTNER, WORKER, LEADER, NOROLE]) {
    await notSaved(u, `update construction_projects set is_branch = true where id = '${JOB}'`);
    await notSaved(u, `insert into construction_projects (client_name, is_branch) values ('Company', true)`);
  }
});
await test('the guard itself refuses them, even where the row rules would let them write', async () => {
  // is_owner() is null, not false, for an account with no role: "not null" must not let it through.
  await db.exec('create policy t_open on construction_projects for all using (true) with check (true)');
  try {
    for (const u of [CLIENT, PARTNER, WORKER, LEADER, NOROLE]) {
      await refusedWith(u, `update construction_projects set is_branch = true where id = '${JOB}'`, 'BRANCH_OWNER_ONLY');
      await refusedWith(u, `insert into construction_projects (client_name, is_branch) values ('Company', true)`, 'BRANCH_OWNER_ONLY');
    }
  } finally { await db.exec('drop policy t_open on construction_projects'); }
});
await test('a finished or stopped job keeps the kind it was closed as', async () => {
  for (const p of [DONE, STOPPED]) await refusedWith(OWNER, `update construction_projects set is_branch = true where id = '${p}'`, 'BRANCH_CLOSED');
  await refusedWith(OWNER, `update construction_projects set is_branch = false where id = '${DONE_BRANCH}'`, 'BRANCH_CLOSED');
  await refusedWith(OWNER, `update construction_projects set is_branch = true, status = 'active' where id = '${DONE}'`, 'BRANCH_CLOSED');
});
await test('closing and reopening a branch, and editing a closed one, still save', async () => {
  eq((await saved(OWNER, `update construction_projects set status = 'terminated' where id = '${BRANCH}'`, row(BRANCH))).status, 'terminated');
  eq((await saved(OWNER, `update construction_projects set status = 'active', is_branch = true where id = '${DONE_BRANCH}'`, row(DONE_BRANCH))).status, 'active');
  eq((await saved(STAFF, `update construction_projects set client_name = 'Fixed' where id = '${DONE_BRANCH}'`, row(DONE_BRANCH))).client_name, 'Fixed');
});
await test('who can read a job has not changed', async () => {
  const seen = async (u) => { await as(u); const n = (await db.query('select count(*)::int n from construction_projects')).rows[0].n; await as(null); return n; };
  eq([await seen(OWNER), await seen(STAFF), await seen(CLIENT), await seen(WORKER), await seen(NOROLE)], [5, 5, 2, 0, 0]);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('\n' + failures.map((f) => ' - ' + f).join('\n')); process.exit(1); }
