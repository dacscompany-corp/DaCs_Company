// ════════════════════════════════════════════════════════════════════
// PM SHARING GROUPS (0151) — RACES ON REAL POSTGRESQL
//   npm run test:sql
// A throwaway PostgreSQL (embedded-postgres), 0098 + 0151 VERBATIM. Two
// main-owner sessions save at once: a doubled create is one group, two new
// groups with one name let exactly one in, and two changes of the same
// version let exactly one win.
// ════════════════════════════════════════════════════════════════════
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PM_BASE, IDS, seedProfiles, M98, SUPABASE_DEFAULT_GRANTS } from './pm_sharing_items_base.mjs';

const ROOT = process.env.DACS_ROOT || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const M151 = fs.readFileSync(path.join(ROOT, 'supabase/migrations/0151_pm_sharing_groups.sql'), 'utf8').replace(/\r\n/g, '\n');
const ROUNDS = 12;
let passed = 0, failed = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { passed++; console.log('  ok  ' + name); }
  else { failed++; failures.push(name + ' — ' + detail); console.log('  FAIL ' + name + '\n       ' + detail); }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dacs-pmsg-pg-'));
const port = 55000 + Math.floor(Math.random() * 4000);
const server = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'pw', port, persistent: false,
  initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {} });
const cfg = { host: 'localhost', port, user: 'postgres', password: 'pw', database: 'postgres' };
const SAVE = `select pm_sg_save($1, $2, $3, $4::uuid[]) r`;

console.log('\nPM sharing groups — races (0151 on PostgreSQL)');
await server.initialise();
await server.start();
const admin = new pg.Client(cfg);
await admin.connect();
const open = [];
try {
  await admin.query(PM_BASE);
  await admin.query(SUPABASE_DEFAULT_GRANTS);
  await admin.query(M98);
  await admin.query(M151);
  await seedProfiles((sql) => admin.query(sql));
  await admin.query(`select set_config('test.uid', '${IDS.OWNER}', false)`);
  const project = async (n) => (await admin.query(`insert into construction_projects (project_name, status) values ($1, 'completed') returning id`, [n])).rows[0].id;
  const a = await project('Alpha'), b = await project('Beta');
  const session = async () => {
    const c = new pg.Client(cfg); await c.connect(); open.push(c);
    await c.query(`select set_config('test.uid', '${IDS.OWNER}', false)`);
    return c;
  };
  const s1 = await session(), s2 = await session();
  const resultOf = async (promise) => { try { return { ok: true, r: (await promise).rows[0].r }; } catch (e) { return { ok: false, m: e.message }; } };
  const both = (x, y) => Promise.all([resultOf(s1.query(SAVE, x)), resultOf(s2.query(SAVE, y))]);
  const live = async (where, params) => Number((await admin.query(`select count(*)::int n from pm_sharing_groups where removed_at is null and ${where}`, params)).rows[0].n);

  let bad = [];
  for (let i = 0; i < ROUNDS; i++) {
    const id = randomUUID(), args = [id, 0, 'Double ' + i, [a, b]];
    const [x, y] = await both(args, args);
    if (!x.ok || !y.ok || x.r.version !== 1 || y.r.version !== 1 || await live('name = $1', ['Double ' + i]) !== 1) bad.push([x, y]);
  }
  check('a create sent twice at once: both succeed, one group, version 1', !bad.length, JSON.stringify(bad[0]));

  bad = [];
  for (let i = 0; i < ROUNDS; i++) {
    const [x, y] = await both([randomUUID(), 0, 'Same ' + i, [a]], [randomUUID(), 0, 'SAME ' + i, [b]]);
    const lost = x.ok ? y : x;
    if (x.ok === y.ok || !/NAME_TAKEN/.test(lost.m) || await live('lower(name) = $1', ['same ' + i]) !== 1) bad.push([x, y]);
  }
  check('two new groups with one name at once: one saved, the other NAME_TAKEN', !bad.length, JSON.stringify(bad[0]));

  bad = [];
  for (let i = 0; i < ROUNDS; i++) {
    const id = randomUUID();
    await admin.query(SAVE, [id, 0, 'Edit ' + i, [a]]);
    const [x, y] = await both([id, 1, 'Edit ' + i, [b]], [id, 1, 'Edit ' + i, [a, b]]);
    const lost = x.ok ? y : x;
    if (x.ok === y.ok || !/GROUP_CHANGED/.test(lost.m) || await live('id = $1 and version = 2', [id]) !== 1) bad.push([x, y]);
  }
  check('two different changes of one version at once: one wins, the other GROUP_CHANGED', !bad.length, JSON.stringify(bad[0]));
} finally {
  for (const c of open) await c.end().catch(() => {});
  await admin.end().catch(() => {});
  await server.stop();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* Windows may still hold a file */ }
}
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { failures.forEach(f => console.log('  - ' + f)); process.exit(1); }
