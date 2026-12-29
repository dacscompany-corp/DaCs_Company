// ════════════════════════════════════════════════════════════════════
// PM SHARING GROUPS (0151) — BEHAVIOUR TESTS ON PGLITE
//   npm run test:sql
// Runs 0098 + 0110 + 0151 VERBATIM. Spec:
// docs/superpowers/specs/2026-12-28-profit-sharing-groups-design.md
// ════════════════════════════════════════════════════════════════════
import { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PM_BASE, IDS, seedProfiles, M98, M110, STORAGE_STANDIN, SUPABASE_DEFAULT_GRANTS } from './pm_sharing_items_base.mjs';

const ROOT = process.env.DACS_ROOT || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const M151 = fs.readFileSync(path.join(ROOT, 'supabase/migrations/0151_pm_sharing_groups.sql'), 'utf8').replace(/\r\n/g, '\n');

const I = IDS;
let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function assert(c, m) { if (!c) throw new Error(m); }
function eq(a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || 'not equal') + ': ' + JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

const FN_HASHES = `select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' f, md5(p.prosrc) h
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname not like 'pm\\_sg\\_%' order by 1`;
async function base() {
  const db = new PGlite();
  await db.exec(PM_BASE);
  await db.exec(SUPABASE_DEFAULT_GRANTS);
  await db.exec(STORAGE_STANDIN);
  await db.exec(M98);
  await db.exec(M110);
  return db;
}
async function as(db, uid) { await db.exec(`select set_config('test.uid', '${uid || ''}', false)`); }
async function one(db, sql, params = []) { return (await db.query(sql, params)).rows[0]; }
async function err(promise) { try { await promise; return 'no error'; } catch (e) { return e.message; } }
async function count(db, where = 'true', params = []) {
  return Number((await one(db, `select count(*)::int n from pm_sharing_groups where ${where}`, params)).n);
}
async function newProject(db, uid, name) {
  await as(db, uid);
  return (await one(db, `insert into construction_projects (project_name, status) values ($1, 'completed') returning id`, [name])).id;
}
async function setup() {
  const db = await base();
  await db.exec(M151);
  await seedProfiles((sql) => db.exec(sql));
  const ids = [];
  for (const n of ['Alpha', 'Beta', 'Gamma']) ids.push(await newProject(db, I.OWNER, n));
  const other = await newProject(db, I.OTHER, 'Other Co');
  await as(db, I.OWNER);
  return { db, a: ids[0], b: ids[1], c: ids[2], other };
}
const SAVE = `select pm_sg_save($1, $2, $3, $4::uuid[]) r`;
const save = async (db, id, ver, name, ids) => (await one(db, SAVE, [id, ver, name, ids])).r;
const list = async (db) => (await one(db, `select pm_sg_list() r`)).r;
const remove = async (db, id, ver) => (await one(db, `select pm_sg_remove($1, $2) r`, [id, ver])).r;
const sorted = (...ids) => ids.slice().sort();

console.log('\nPM sharing groups (0151) on PGlite');

await test('G1 the main owner creates a group: version 1, name tidied, ids sorted and distinct', async () => {
  const { db, a, b } = await setup();
  const id = randomUUID();
  const g = await save(db, id, 0, '  Bakery   branches ', [b, a, b, null]);
  eq([g.id, g.name, g.project_ids, g.version], [id, 'Bakery branches', sorted(a, b), 1]);
  const row = await one(db, `select company_owner_id, created_by, updated_by, removed_at from pm_sharing_groups where id = $1`, [id]);
  eq([row.company_owner_id, row.created_by, row.updated_by, row.removed_at], [I.OWNER, I.OWNER, I.OWNER, null]);
});
await test('G2 change the name and the projects: version goes up, created_by stays', async () => {
  const { db, a, b, c } = await setup();
  const id = randomUUID();
  await save(db, id, 0, 'North', [a]);
  const g = await save(db, id, 1, 'South', [b, c]);
  eq([g.name, g.project_ids, g.version], ['South', sorted(b, c), 2]);
  eq(await count(db), 1);
});
await test('G3 list: this company only, by name, no removed ones', async () => {
  const { db, a, b, other } = await setup();
  const gone = randomUUID();
  await save(db, randomUUID(), 0, 'zebra', [a]);
  await save(db, randomUUID(), 0, 'Apple', [a, b]);
  await save(db, gone, 0, 'Middle', [b]);
  await remove(db, gone, 1);
  await as(db, I.OTHER);
  await save(db, randomUUID(), 0, 'Theirs', [other]);
  eq((await list(db)).map(g => g.name), ['Theirs']);
  await as(db, I.OWNER);
  eq((await list(db)).map(g => [g.name, g.project_ids.length, g.version]), [['Apple', 2, 1], ['zebra', 1, 1]]);
});
await test('G4 an empty list is [], never null', async () => {
  const { db } = await setup();
  eq(await list(db), []);
});
await test('G5 the name: required, at most 60 characters, 60 is fine', async () => {
  const { db, a } = await setup();
  for (const n of [null, '', '   ', '\t\n']) assert(/NAME_REQUIRED/.test(await err(save(db, randomUUID(), 0, n, [a]))), JSON.stringify(n));
  assert(/NAME_TOO_LONG/.test(await err(save(db, randomUUID(), 0, 'x'.repeat(61), [a]))), '61');
  eq((await save(db, randomUUID(), 0, 'é'.repeat(60), [a])).name.length, 60);
});
await test('G6 no two live groups share a name, capital letters aside; its own name is fine', async () => {
  const { db, a, b } = await setup();
  const id = randomUUID(), id2 = randomUUID();
  await save(db, id, 0, 'Bakery', [a]);
  assert(/NAME_TAKEN/.test(await err(save(db, randomUUID(), 0, ' bAKERY ', [b]))), 'create');
  await save(db, id2, 0, 'Cafe', [b]);
  assert(/NAME_TAKEN/.test(await err(save(db, id2, 1, 'BAKERY', [b]))), 'rename');
  eq((await save(db, id, 1, 'BAKERY', [a, b])).version, 2, 'its own name');
  await remove(db, id, 2);
  eq((await save(db, randomUUID(), 0, 'bakery', [a])).version, 1, 'a removed name can be used again');
});
await test('G7 another company may use the same name', async () => {
  const { db, a, other } = await setup();
  await save(db, randomUUID(), 0, 'Bakery', [a]);
  await as(db, I.OTHER);
  eq((await save(db, randomUUID(), 0, 'Bakery', [other])).version, 1);
});
await test('G8 projects: none, more than 200, 200 allowed', async () => {
  const { db, a } = await setup();
  for (const ids of [null, [], [null]]) assert(/NO_PROJECTS/.test(await err(save(db, randomUUID(), 0, 'X', ids))), JSON.stringify(ids));
  assert(/TOO_MANY_PROJECTS/.test(await err(save(db, randomUUID(), 0, 'X', Array.from({ length: 201 }, () => randomUUID())))), '201');
  const many = (await db.query(`insert into construction_projects (project_name) select 'P' || g from generate_series(1, 200) g returning id`)).rows.map(r => r.id);
  eq((await save(db, randomUUID(), 0, 'Two hundred', many)).project_ids.length, 200);
  assert(/TOO_MANY_PROJECTS/.test(await err(save(db, randomUUID(), 0, 'Y', many.concat(a)))), '200 + 1');
});
await test('G9 a project of another company, or one not linked, refuses the whole save', async () => {
  const { db, a, b, other } = await setup();
  assert(/WRONG_COMPANY/.test(await err(save(db, randomUUID(), 0, 'X', [a, other]))), 'other company');
  assert(/PROJECT_UNMAPPED/.test(await err(save(db, randomUUID(), 0, 'X', [a, randomUUID()]))), 'unknown id');
  await db.exec(`delete from pm_project_companies where project_id = '${b}'`);
  assert(/PROJECT_UNMAPPED/.test(await err(save(db, randomUUID(), 0, 'X', [a, b]))), 'not linked');
  eq(await count(db), 0, 'nothing written');
});
await test('G10 the same create sent twice is one group with the first result', async () => {
  const { db, a, b } = await setup();
  const id = randomUUID();
  const g1 = await save(db, id, 0, 'North', [a, b]), g2 = await save(db, id, 0, 'North', [b, a]);
  eq(g2, g1);
  eq(await count(db), 1);
});
await test('G11 the same change sent twice returns the first result', async () => {
  const { db, a, b } = await setup();
  const id = randomUUID();
  await save(db, id, 0, 'North', [a]);
  const g1 = await save(db, id, 1, 'South', [b]), g2 = await save(db, id, 1, 'South', [b]);
  eq(g2, g1);
  eq(g1.version, 2);
});
await test('G12 saving with nothing changed keeps the version', async () => {
  const { db, a } = await setup();
  const id = randomUUID();
  await save(db, id, 0, 'North', [a]);
  eq((await save(db, id, 1, 'North', [a])).version, 1);
});
await test('G13 someone else saved it first → GROUP_CHANGED, and nothing is overwritten', async () => {
  const { db, a, b } = await setup();
  const id = randomUUID();
  await save(db, id, 0, 'North', [a]);
  await save(db, id, 1, 'South', [a]);
  assert(/GROUP_CHANGED/.test(await err(save(db, id, 1, 'East', [b]))), 'stale change');
  assert(/GROUP_CHANGED/.test(await err(save(db, id, 0, 'East', [b]))), 'a new group with a used id');
  assert(/GROUP_CHANGED/.test(await err(remove(db, id, 1))), 'stale remove');
  eq((await list(db)).map(g => [g.name, g.version]), [['South', 2]]);
});
await test('G14 remove keeps the row, marked; twice is fine; saving it again → NOT_FOUND', async () => {
  const { db, a } = await setup();
  const id = randomUUID();
  await save(db, id, 0, 'North', [a]);
  eq(await remove(db, id, 1), { id, removed: true });
  eq(await remove(db, id, 1), { id, removed: true });
  const row = await one(db, `select removed_by, removed_at is not null gone, name from pm_sharing_groups where id = $1`, [id]);
  eq([row.removed_by, row.gone, row.name], [I.OWNER, true, 'North']);
  assert(/NOT_FOUND/.test(await err(save(db, id, 1, 'North', [a]))), 'change a removed group');
  assert(/NOT_FOUND/.test(await err(save(db, id, 0, 'North', [a]))), 'create with a removed id');
  assert(/NOT_FOUND/.test(await err(save(db, randomUUID(), 3, 'X', [a]))), 'change an unknown group');
  assert(/NOT_FOUND/.test(await err(remove(db, randomUUID(), 1))), 'remove an unknown group');
});
await test('G15 another company cannot change or remove this company\'s group', async () => {
  const { db, a, other } = await setup();
  const id = randomUUID();
  await save(db, id, 0, 'North', [a]);
  await as(db, I.OTHER);
  assert(/NOT_FOUND/.test(await err(save(db, id, 1, 'Mine', [other]))), 'change');
  assert(/NOT_FOUND/.test(await err(save(db, id, 0, 'Mine', [other]))), 'create on the same id');
  assert(/NOT_FOUND/.test(await err(remove(db, id, 1))), 'remove');
});
await test('G16 a focused owner account (admin-pm@) lists the company\'s groups, and cannot save or remove', async () => {
  const { db, a } = await setup();
  const id = randomUUID();
  await save(db, id, 0, 'North', [a]);
  await as(db, I.PMOWNER);
  eq((await list(db)).map(g => g.name), ['North']);
  assert(/OWNER_ONLY/.test(await err(save(db, id, 1, 'X', [a]))), 'save');
  assert(/OWNER_ONLY/.test(await err(remove(db, id, 1))), 'remove');
});
await test('G17 staff, client, partner, inactive, no profile and signed out: nothing', async () => {
  const { db, a } = await setup();
  const id = randomUUID();
  await save(db, id, 0, 'North', [a]);
  for (const [uid, code] of [[I.STAFF, 'OWNER_ONLY'], [I.CLIENT, 'OWNER_ONLY'], [I.PARTNER, 'OWNER_ONLY'], [I.INACT, 'INACTIVE'],
                             [I.NOPROFILE, 'PROFILE_MISSING'], ['', 'NOT_SIGNED_IN']]) {
    await as(db, uid);
    for (const call of [() => list(db), () => save(db, id, 1, 'X', [a]), () => remove(db, id, 1)]) {
      const m = await err(call());
      assert(m.includes(code), (uid || 'signed out') + ': ' + m);
    }
  }
});
await test('G18 the table is closed: row level security, no policy, no privilege; anon cannot call the functions', async () => {
  const { db, a } = await setup();
  await save(db, randomUUID(), 0, 'North', [a]);
  const t = await one(db, `select relrowsecurity rls, (select count(*)::int from pg_policies where tablename = 'pm_sharing_groups') n from pg_class where relname = 'pm_sharing_groups'`);
  eq([t.rls, t.n], [true, 0]);
  for (const role of ['anon', 'authenticated']) {
    await db.exec(`set role ${role}`);
    assert(/permission denied/.test(await err(db.query('select * from pm_sharing_groups'))), role + ' select');
    assert(/permission denied/.test(await err(db.query('delete from pm_sharing_groups'))), role + ' delete');
    await db.exec('reset role');
  }
  await db.exec('set role anon');
  assert(/permission denied/.test(await err(list(db))), 'anon list');
  await db.exec('reset role; set role authenticated');
  eq((await list(db)).length, 1, 'authenticated goes through the function');
  await db.exec('reset role');
});
await test('G19 a group holds no amount: no numeric or money column', async () => {
  const { db } = await setup();
  const cols = (await db.query(`select column_name, data_type from information_schema.columns where table_name = 'pm_sharing_groups' order by ordinal_position`)).rows;
  eq(cols.map(c => c.column_name), ['id', 'company_owner_id', 'name', 'project_ids', 'version', 'created_by', 'created_at', 'updated_by', 'updated_at', 'removed_by', 'removed_at']);
  assert(!cols.some(c => /numeric|money|double|real/.test(c.data_type)), 'amount column');
});
await test('G20 no 0098 or 0110 function changes, and the file runs twice', async () => {
  const db = await base();
  const before = (await db.query(FN_HASHES)).rows;
  await db.exec(M151);
  await db.exec(M151);
  eq((await db.query(FN_HASHES)).rows, before);
  assert(before.some(r => r.f.startsWith('pm_sharing_read')), 'the check sees pm_sharing_read');
});
await test('G21 deleting a project leaves the group alone; the next save without it works', async () => {
  const { db, a, b } = await setup();
  const id = randomUUID();
  await save(db, id, 0, 'North', [a, b]);
  await db.exec(`delete from construction_projects where id = '${b}'`);
  eq((await list(db))[0].project_ids, sorted(a, b));
  assert(/PROJECT_UNMAPPED/.test(await err(save(db, id, 1, 'North 2', [a, b]))), 'still naming the deleted one');
  eq((await save(db, id, 1, 'North 2', [a])).project_ids, [a]);
});
await test('G22 a missing id or version is refused', async () => {
  const { db, a } = await setup();
  for (const [id, v] of [[null, 0], [randomUUID(), null], [randomUUID(), -1]]) {
    assert(/NOT_FOUND/.test(await err(save(db, id, v, 'X', [a]))), JSON.stringify([id, v]));
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { failures.forEach(f => console.log('  - ' + f)); process.exit(1); }
