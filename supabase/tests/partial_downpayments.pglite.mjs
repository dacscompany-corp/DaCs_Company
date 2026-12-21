// ═════════════════════════════════════════════════
// PARTIAL DOWNPAYMENT NAMES ON RECEIPTS (0144, 0145) — ON PGLITE
//   npm run test:sql
// Runs 0114, 0117, 0118, 0144 and 0145 VERBATIM over br_base.mjs, and checks the database names
// downpayments exactly as js/project-finance.js does.
// Spec: docs/superpowers/specs/2026-12-20-partial-downpayments-design.md
// ═════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { PGlite } from '@electric-sql/pglite';
import { PMAR_SETUP, M114, M116, IDS as I, seed, seedReceipts, seedPm, F, P } from './pmar_base.mjs';
import { ROOT } from './ll_base.mjs';
const PF = createRequire(import.meta.url)(path.join(ROOT, 'js/project-finance.js'));
const mig = (f) => fs.readFileSync(path.join(ROOT, 'supabase/migrations', f), 'utf8').replace(/\r\n/g, '\n');
// 0096's month reader, which the live database already has.
const PUR_MONTH = mig('0096_purchase_recording.sql').match(/create or replace function pur_month_no\(p text\)[\s\S]*?\n\$\$;/)[0];
const M144 = mig('0144_partial_downpayment_names.sql'), M145 = mig('0145_choose_first_downpayment.sql');

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function eq(a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || 'not equal') + ': ' + JSON.stringify(a) + ' vs ' + JSON.stringify(b)); }
async function as(db, uid) {
  await db.exec(`reset role; select set_config('test.uid', '${uid || ''}', false);`);
  if (uid) await db.exec('set role authenticated');
}
const one = async (db, sql, p = []) => (await db.query(sql, p)).rows[0];
const rows = async (db, sql, p = []) => (await db.query(sql, p)).rows;
const err = async (p) => { try { await p; return 'no error'; } catch (e) { return e.message; } };
const state = async (db, folder) => (await one(db, 'select bar_state($1) r', [folder])).r;
const issue = async (db, period, desc = null) =>
  (await one(db, 'select bar_issue_described($1, $2, $3, $4::date, $5, $6) r', [period, 'MH', 'Ana', '2026-11-18', 'REF-1', desc])).r;
const id = (n) => '00000000-0000-0000-0000-00000000' + n;

async function before0144() {
  const db = new PGlite();
  for (const part of PMAR_SETUP) await db.exec(part);
  for (const m of [M114, M116, mig('0117_pc_receipt_payment_line.sql'), mig('0118_receipt_description.sql'), PUR_MONTH]) await db.exec(m);
  for (const s of [seed, seedReceipts, seedPm]) await s((sql) => db.exec(sql));
  return db;
}
const apply = async (db) => { for (const m of [M144, M145]) await db.exec('begin;\n' + m + '\ncommit;'); };
async function add(db, n, month, year, created, folder = F.A, type = 'downpayment') {
  await db.query(`insert into projects (id, owner_id, folder_id, month, year, funding_type, created_at) values ($1, $2, $3, $4, $5, $6, $7)`,
    [id(n), I.OWNER, folder, month, year, type, created]);
  await db.query('insert into project_budgets (project_id, owner_id, monthly_budget) values ($1, $2, 1000)', [id(n), I.OWNER]);
}
async function fresh() { const db = await before0144(); await apply(db); return db; }

console.log('\nPartial Downpayment names on receipts (0144)');
await test('a project with one downpayment reads exactly as before; no billing, amount or receipt changes', async () => {
  const db = await before0144();
  await as(db, I.OWNER);
  const old = await issue(db, P.DOWN), was = await state(db, F.A);
  await as(db, null);
  const tables = async () => { const o = {}; for (const t of ['projects', 'project_budgets', 'billing_receipts', 'expenses']) o[t] = await rows(db, `select to_jsonb(t) - 'downpayment_first_at' j from ${t} t order by 1`); return o; };
  const snap = await tables();
  await apply(db); await apply(db);
  eq(await tables(), snap, 'applying it, even twice, changes no row');
  await as(db, I.OWNER);
  eq(await state(db, F.A), was);
  eq(old.billing_label, 'Downpayment (October 2026) · Payment received (Nov 18, 2026) · Ref. REF-1');
});
await test('the next ones are Partial Downpayment 1, 2 in the Proof of Payments list and on a new receipt', async () => {
  const db = await fresh();
  await add(db, 'd001', 'December', 2026, '2026-12-01'); await add(db, 'd002', 'November', 2026, '2026-12-05'); await add(db, 'd003', 'January', 2025, '2026-12-06', F.A2);
  await as(db, I.OWNER);
  const labels = (await state(db, F.A)).periods.map((p) => p.label);
  for (const l of ['Downpayment (October 2026)', 'Partial Downpayment 1 (November 2026)', 'Partial Downpayment 2 (December 2026)', 'Progress Billing 3 (November 2026)'])
    eq(labels.filter((x) => x === l).length, 1, l);
  eq((await state(db, F.A2)).periods.map((p) => p.label).sort(), ['Downpayment (January 2025)', 'Mobilization (November 2026)'], 'another project counts its own');
  eq((await issue(db, id('d001'))).billing_label, 'Partial Downpayment 2 (December 2026) · Payment received (Nov 18, 2026) · Ref. REF-1');
  eq((await issue(db, id('d002'), 'My own words')).billing_label, 'My own words', 'a typed line still wins');
});
await test('an issued receipt keeps its words when an earlier downpayment is added later', async () => {
  const db = await fresh();
  await as(db, I.OWNER);
  const r = await issue(db, P.DOWN);
  await as(db, null); await add(db, 'd001', 'September', 2026, '2026-12-01'); await as(db, I.OWNER);
  const s = await state(db, F.A);
  eq(s.receipts.find((x) => x.id === r.id).billing_label, r.billing_label);
  eq(s.periods.find((p) => p.id === P.DOWN).label, 'Partial Downpayment 1 (October 2026)');
});
await test('0145: the chosen one becomes the Downpayment on receipts; the newest choice wins; nothing else moves', async () => {
  const db = await fresh();
  await add(db, 'd001', 'October', 2026, '2099-01-01');
  const label = async () => { await as(db, I.OWNER); const s = await state(db, F.A); await as(db, null); return [P.DOWN, id('d001')].map((x) => s.periods.find((p) => p.id === x).label); };
  eq(await label(), ['Downpayment (October 2026)', 'Partial Downpayment 1 (October 2026)']);
  const was = await rows(db, "select to_jsonb(p) - 'downpayment_first_at' j from projects p order by id");
  await db.query(`update projects set downpayment_first_at = '2026-12-20T01:00:00Z' where id = $1`, [id('d001')]);
  eq(await label(), ['Partial Downpayment 1 (October 2026)', 'Downpayment (October 2026)']);
  await db.query(`update projects set downpayment_first_at = '2026-12-20T02:00:00Z' where id = $1`, [P.DOWN]);
  eq(await label(), ['Downpayment (October 2026)', 'Partial Downpayment 1 (October 2026)']);
  eq(await rows(db, "select to_jsonb(p) - 'downpayment_first_at' j from projects p order by id"), was);
});
await test('the database and the screens give every downpayment the same name', async () => {
  const db = await fresh();
  const months = ['January', 'July', 'December'], made = [];
  for (let i = 0; i < 24; i++) {
    const n = 'd1' + String(i).padStart(2, '0');
    // Repeated months and times (some a fraction of a millisecond apart, one missing) so every tie-break is used.
    await add(db, n, months[i * 7 % 3], 2025 + (i * 5 % 2), i === 4 ? null : `2026-07-0${1 + i % 4}T01:02:03.456${i % 3}00Z`, i % 5 ? F.A : F.A2);
    made.push(id(n));
  }
  const compare = async (when) => {
    const list = (await rows(db, 'select id, folder_id, month, year, funding_type, created_at, downpayment_first_at from projects')).map((p) =>
      ({ id: p.id, folderId: p.folder_id, month: p.month, year: p.year, fundingType: p.funding_type, createdAt: p.created_at, downpaymentFirstAt: p.downpayment_first_at }));
    PF.pfNumberDownpayments(list);
    let partials = 0;
    for (const p of list.filter((x) => x.fundingType === 'downpayment')) {
      eq((await one(db, 'select bar_period_name($1) n', [p.id])).n, PF.pfDownpaymentName(p) + ` (${p.month} ${p.year})`, when + ' ' + p.id);
      if (p.partialNo) partials++;
    }
    eq(partials, 23, '25 downpayments in two projects: two firsts');
  };
  await compare('no choice');
  // Choices, two of them in the same millisecond, so that tie is broken the same way too.
  for (const [i, t] of [[20, '01:00:00.500100'], [9, '02:00:00.500900'], [13, '02:00:00.500100'], [5, '00:00:01']])
    await db.query(`update projects set downpayment_first_at = $2::timestamptz where id = $1`, [made[i], '2026-12-20T' + t + 'Z']);
  await compare('with choices');
});
await test('the new helper is private, and only owners still read the list', async () => {
  const db = await fresh();
  await as(db, I.OWNER);
  eq(/permission denied/.test(await err(one(db, 'select bar_period_name($1) n', [P.DOWN]))), true);
  eq(/permission denied/.test(await err(one(db, `select bar_new_described_receipt($1, $2, 'a', 'b', '2026-11-18', null, null)`, [I.OWNER, P.DOWN]))), true);
  await as(db, I.STAFF);
  eq(await err(state(db, F.A)) !== 'no error', true, 'staff');
});
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
