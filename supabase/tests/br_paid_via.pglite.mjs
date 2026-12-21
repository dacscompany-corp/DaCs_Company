// ═════════════════════════════════════════════════
// RECEIPT "PAID VIA" CHOSEN PER RECEIPT (0138) — ON PGLITE
//   npm run test:sql
// Runs 0114, 0116, 0117, 0118 and 0138 VERBATIM over pmar_base.mjs (which
// carries the 0114 base and the Project Management tables).
// Spec: docs/superpowers/specs/2026-12-19-receipt-paid-via-design.md
// ═════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PMAR_SETUP, M114, M116, IDS as I, seed, seedReceipts, seedPm, P, PAY } from './pmar_base.mjs';
import { ROOT } from './ll_base.mjs';

const mig = (f) => fs.readFileSync(path.join(ROOT, 'supabase/migrations', f), 'utf8').replace(/\r\n/g, '\n');
const M117 = mig('0117_pc_receipt_payment_line.sql');
const M118 = mig('0118_receipt_description.sql');
const M138 = mig('0138_receipt_paid_via.sql');

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function assert(c, m) { if (!c) throw new Error(m); }
function eq(a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || 'not equal') + ': ' + JSON.stringify(a) + ' vs ' + JSON.stringify(b)); }
// jsonb stores keys in its own order: compare content, not key order.
const canon = (v) => Array.isArray(v) ? v.map(canon)
  : v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => { o[k] = canon(v[k]); return o; }, {}) : v;
const same = (a, b, m) => eq(canon(a), canon(b), m);
async function as(db, uid) {
  await db.exec(`reset role; select set_config('test.uid', '${uid || ''}', false);`);
  if (uid) await db.exec('set role authenticated');
}
const admin = (db) => as(db, null);
const one = async (db, sql, params = []) => (await db.query(sql, params)).rows[0];
const err = async (p) => { try { await p; return 'no error'; } catch (e) { return e.message; } };

const BDO = { method: 'bank', bank: 'BDO', accountNo: '013570037929', accountName: 'CRISTHER DACOME' };
const GCASH = { method: 'gcash', gcashNumber: '09460074015', gcashName: 'Cristher Dacome' };
const CASH = { method: 'cash' };
const DESC = 'Payment received';

const pcIssue = async (db, period, via, desc = DESC) =>
  (await one(db, 'select bar_issue_paid_via($1, $2, $3, $4::date, $5, $6, $7) r', [period, 'MH Interior', 'Cristher Dacome', '2026-11-18', 'PC-REF-1', desc, via])).r;
const pcReissue = async (db, id, via, reason = 'Wrong account') =>
  (await one(db, 'select bar_reissue_paid_via($1, $2, $3, $4, $5::date, $6, $7, $8) r', [id, reason, 'MH Interior', 'Cristher Dacome', '2026-11-18', 'PC-REF-1', DESC, via])).r;
const pmIssue = async (db, pay, via, desc = DESC) =>
  (await one(db, 'select pmar_issue_paid_via($1, $2, $3, $4, $5) r', [pay, 'Julienne Camba', 'Cristher Dacome', desc, via])).r;
const pmReissue = async (db, id, via, reason = 'Wrong account') =>
  (await one(db, 'select pmar_reissue_paid_via($1, $2, $3, $4, $5, $6) r', [id, reason, 'Julienne Camba', 'Cristher Dacome', DESC, via])).r;

async function fresh() {
  const db = new PGlite();
  for (const part of PMAR_SETUP) await db.exec(part);
  for (const m of [M114, M116, M117, M118, M138]) await db.exec(m);
  await seed((sql) => db.exec(sql));
  await seedReceipts((sql) => db.exec(sql));
  await seedPm((sql) => db.exec(sql));
  await as(db, I.OWNER);
  return db;
}
const ym = async (db) => (await one(db, `select to_char((now() at time zone 'Asia/Manila')::date, 'YYYYMM') v`)).v;

console.log('\nReceipt "Paid via" chosen per receipt (0138)');

console.log('\nWhat each pick saves');
await test('each tag saves its own account (Project Control)', async () => {
  for (const [tag, details] of [['bdo', BDO], ['gcash', GCASH], ['cash', CASH]]) {
    const db = await fresh();
    const r = await pcIssue(db, P.BILL3, tag);
    same(r.payment_details, details, tag);
    eq(Number(r.amount), 159000, tag + ' amount');
  }
});
await test('each tag saves its own account (Project Management)', async () => {
  const db = await fresh();
  const r = await pmIssue(db, PAY.V1, 'bdo');
  same(r.payment_details, BDO);
  eq(Number(r.amount), 389000);
});
await test('Settings no longer reach the new receipts', async () => {
  const db = await fresh();
  const r = await pcIssue(db, P.BILL3, 'gcash');
  same(r.payment_details, GCASH);
  assert(!JSON.stringify(r.payment_details).includes('Sample Bank'), 'never the settings account');
  eq(r.business.name, "DAC'S Building Design Services", 'business details still come from Settings');
});

console.log('\nRefusals');
await test('blank and unknown tags are refused', async () => {
  const db = await fresh();
  for (const tag of ['', '   ', null]) {
    assert((await err(pcIssue(db, P.BILL3, tag))).includes('PAID_VIA_REQUIRED'), 'pc ' + JSON.stringify(tag));
    assert((await err(pmIssue(db, PAY.V1, tag))).includes('PAID_VIA_REQUIRED'), 'pm ' + JSON.stringify(tag));
  }
  for (const tag of ['paypal', 'BDO', 'Cash']) {
    assert((await err(pcIssue(db, P.BILL3, tag))).includes('PAID_VIA_UNKNOWN'), 'pc ' + tag);
    assert((await err(pmIssue(db, PAY.V1, tag))).includes('PAID_VIA_UNKNOWN'), 'pm ' + tag);
  }
  await admin(db);
  eq(Number((await one(db, 'select (select count(*) from billing_receipts) + (select count(*) from pm_billing_receipts) n')).n), 0, 'nothing written');
});
await test('the 0117 / 0118 / 0116 checks still apply', async () => {
  const db = await fresh();
  assert((await err(pcIssue(db, P.COVER, 'bdo'))).includes('COVER_PERIOD'), 'cover');
  assert((await err(pcIssue(db, P.BILL3, 'bdo', 'd'.repeat(201)))).includes('DESCRIPTION_TOO_LONG'), 'description');
  assert((await err(pmIssue(db, PAY.S1, 'bdo'))).includes('NOT_PAID'), 'not paid');
  assert((await err(pmIssue(db, PAY.B1, 'bdo'))).includes('NOT_FOUND'), 'other company');
  await as(db, I.STAFF);
  assert((await err(pcIssue(db, P.BILL3, 'bdo'))).includes('OWNER_ONLY'), 'staff pc');
  assert((await err(pmIssue(db, PAY.V1, 'bdo'))).includes('OWNER_ONLY'), 'staff pm');
});

console.log('\nPressing again and re-issuing');
await test('pressing again with another pick returns the receipt already issued', async () => {
  const db = await fresh();
  const a = await pcIssue(db, P.BILL3, 'bdo');
  const b = await pcIssue(db, P.BILL3, 'gcash');
  eq(b.id, a.id, 'same receipt (PC)');
  same(b.payment_details, BDO, 'keeps the first pick (PC)');
  const c = await pmIssue(db, PAY.V1, 'cash');
  const d = await pmIssue(db, PAY.V1, 'bdo');
  eq(d.id, c.id, 'same receipt (PM)');
  same(d.payment_details, CASH, 'keeps the first pick (PM)');
});
await test('a bad tag on re-issue leaves the old receipt live', async () => {
  const db = await fresh();
  const a = await pcIssue(db, P.BILL3, 'gcash');
  assert((await err(pcReissue(db, a.id, 'x'))).includes('PAID_VIA_UNKNOWN'), 'pc refused');
  assert((await err(pcReissue(db, a.id, ''))).includes('PAID_VIA_REQUIRED'), 'pc blank refused');
  const m = await pmIssue(db, PAY.V1, 'gcash');
  assert((await err(pmReissue(db, m.id, 'x'))).includes('PAID_VIA_UNKNOWN'), 'pm refused');
  await admin(db);
  eq((await one(db, 'select voided_at from billing_receipts where id = $1', [a.id])).voided_at, null, 'pc still live');
  eq((await one(db, 'select voided_at from pm_billing_receipts where id = $1', [m.id])).voided_at, null, 'pm still live');
  eq(Number((await one(db, 'select (select count(*) from billing_receipts) + (select count(*) from pm_billing_receipts) n')).n), 2, 'no new receipts');
});
await test('re-issue takes the new pick; the old receipt keeps its own', async () => {
  const db = await fresh();
  const a = await pmIssue(db, PAY.V1, 'gcash');
  const r = await pmReissue(db, a.id, 'bdo');
  same(r.payment_details, BDO, 'new receipt (PM)');
  assert(r.receipt_no !== a.receipt_no, 'new number (PM)');
  const p = await pcIssue(db, P.BILL3, 'gcash');
  const q = await pcReissue(db, p.id, 'cash');
  same(q.payment_details, CASH, 'new receipt (PC)');
  await admin(db);
  const oldPm = await one(db, 'select payment_details, voided_at, void_reason from pm_billing_receipts where id = $1', [a.id]);
  same(oldPm.payment_details, GCASH, 'old PM receipt unchanged');
  assert(oldPm.voided_at !== null && oldPm.void_reason === 'Wrong account', 'old PM receipt void with reason');
  const oldPc = await one(db, 'select payment_details, voided_at from billing_receipts where id = $1', [p.id]);
  same(oldPc.payment_details, GCASH, 'old PC receipt unchanged');
  assert(oldPc.voided_at !== null, 'old PC receipt void');
});

console.log('\nThe list for the screen');
await test('the options list: owner only, fixed order', async () => {
  const db = await fresh();
  const list = (await one(db, 'select ar_paid_via_options() r')).r;
  eq(list.map((o) => o.key), ['bdo', 'gcash', 'cash']);
  eq(list.map((o) => o.label), ['BDO', 'GCash', 'Cash']);
  same(list.map((o) => o.details), [BDO, GCASH, CASH]);
  await as(db, I.STAFF);
  assert((await err(one(db, 'select ar_paid_via_options() r'))).includes('OWNER_ONLY'), 'staff refused');
});

console.log('\nBoth');
await test('there is no way to pass an amount', async () => {
  const db = await fresh();
  const args = async (fn) => (await one(db, `select pg_get_function_identity_arguments('${fn}'::regproc) a`)).a;
  eq(await args('bar_issue_paid_via'), 'p_period uuid, p_received_from text, p_received_by text, p_paid_on date, p_reference text, p_description text, p_paid_via text');
  eq(await args('bar_reissue_paid_via'), 'p_receipt uuid, p_reason text, p_received_from text, p_received_by text, p_paid_on date, p_reference text, p_description text, p_paid_via text');
  eq(await args('pmar_issue_paid_via'), 'p_payment uuid, p_received_from text, p_received_by text, p_description text, p_paid_via text');
  eq(await args('pmar_reissue_paid_via'), 'p_receipt uuid, p_reason text, p_received_from text, p_received_by text, p_description text, p_paid_via text');
});
await test('who may call what', async () => {
  const db = await fresh();
  await admin(db);
  const can = async (role, fn) => (await one(db, `select has_function_privilege('${role}', '${fn}', 'execute') v`)).v;
  for (const fn of ['bar_issue_paid_via(uuid,text,text,date,text,text,text)', 'bar_reissue_paid_via(uuid,text,text,text,date,text,text,text)',
                    'pmar_issue_paid_via(uuid,text,text,text,text)', 'pmar_reissue_paid_via(uuid,text,text,text,text,text)', 'ar_paid_via_options()']) {
    eq(await can('authenticated', fn), true, 'authenticated ' + fn);
    eq(await can('anon', fn), false, 'anon ' + fn);
  }
  for (const fn of ['ar_paid_via(text)', 'bar_new_paid_via_receipt(uuid,uuid,text,text,date,text,text,text)',
                    'pmar_new_paid_via_receipt(uuid,uuid,text,text,text,text)']) {
    eq(await can('authenticated', fn), false, 'internal ' + fn);
  }
});
await test('0114–0118 are left as they were', async () => {
  for (const name of ['bar_issue(', 'bar_reissue(', 'bar_issue_with_payment', 'bar_reissue_with_payment', 'bar_issue_described',
                      'bar_reissue_described', 'pmar_issue(', 'pmar_reissue(', 'pmar_issue_described', 'pmar_reissue_described',
                      'bar_new_receipt', 'bar_new_paid_receipt', 'bar_new_described_receipt', 'pmar_new_receipt',
                      'pmar_new_described_receipt', 'bar_state', 'pmar_state']) {
    assert(!new RegExp('function\\s+(public\\.)?' + name.replace('(', '\\(')).test(M138), '0138 redefines ' + name);
  }
  const db = await fresh();
  const r = (await one(db, 'select bar_issue_described($1, $2, $3, $4::date, $5, $6) r', [P.BILL3, 'MH', 'Ana', '2026-11-18', '', DESC])).r;
  eq(r.payment_details.bank, 'Sample Bank', '0118 still copies the settings account');
});
await test('one AR series across both kinds', async () => {
  const db = await fresh();
  const m = await ym(db);
  eq((await pcIssue(db, P.BILL3, 'bdo')).receipt_no, `AR-${m}-001`);
  eq((await pmIssue(db, PAY.V1, 'cash')).receipt_no, `AR-${m}-002`);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { failures.forEach(f => console.log('  - ' + f)); process.exit(1); }
