// ═════════════════════════════════════════════════
// PAYMENT METHOD ON ADD PAYMENT (0141) — ON PGLITE
//   npm run test:sql
// Runs 0114, 0116, 0117, 0118, 0138 and 0141 VERBATIM over pmar_base.mjs.
// Spec: docs/superpowers/specs/2026-12-19-payment-method-on-add-payment-design.md
// ═════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PMAR_SETUP, M114, M116, IDS as I, seed, seedReceipts, seedPm, PAY } from './pmar_base.mjs';
import { ROOT } from './ll_base.mjs';

const mig = (f) => fs.readFileSync(path.join(ROOT, 'supabase/migrations', f), 'utf8').replace(/\r\n/g, '\n');
const M117 = mig('0117_pc_receipt_payment_line.sql');
const M118 = mig('0118_receipt_description.sql');
const M138 = mig('0138_receipt_paid_via.sql');
const M141 = mig('0141_payment_method.sql');

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function assert(c, m) { if (!c) throw new Error(m); }
function eq(a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || 'not equal') + ': ' + JSON.stringify(a) + ' vs ' + JSON.stringify(b)); }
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
const CHEQUE = { method: 'cheque' };
const DESC = 'Payment received';

const issue = async (db, pay, method) =>
  (await one(db, 'select pmar_issue_method($1, $2, $3, $4, $5) r', [pay, 'Julienne Camba', 'Cristher Dacome', DESC, method])).r;
const reissue = async (db, id, method, reason = 'Wrong account') =>
  (await one(db, 'select pmar_reissue_method($1, $2, $3, $4, $5, $6) r', [id, reason, 'Julienne Camba', 'Cristher Dacome', DESC, method])).r;
const methodOf = async (db, pay) => { await admin(db); const v = (await one(db, 'select payment_method m from payment_requests where id = $1', [pay])).m; await as(db, I.OWNER); return v; };
const setMethod = (db, pay, method) => db.query('update payment_requests set payment_method = $2 where id = $1', [pay, method]);
const count = async (db) => { await admin(db); const n = Number((await one(db, 'select count(*) n from pm_billing_receipts')).n); await as(db, I.OWNER); return n; };

async function fresh() {
  const db = new PGlite();
  for (const part of PMAR_SETUP) await db.exec(part);
  for (const m of [M114, M116, M117, M118, M138, M141]) await db.exec(m);
  await seed((sql) => db.exec(sql));
  await seedReceipts((sql) => db.exec(sql));
  await seedPm((sql) => db.exec(sql));
  await as(db, I.OWNER);
  return db;
}

console.log('\nPayment method on Add payment (0141)');

console.log('\nThe receipt prints the payment\'s method');
await test('a saved method prints its own account, for each method', async () => {
  for (const [tag, details] of [['bdo', BDO], ['gcash', GCASH], ['cash', CASH], ['cheque', CHEQUE]]) {
    const db = await fresh();
    await setMethod(db, PAY.V1, tag);
    const r = await issue(db, PAY.V1, null);
    same(r.payment_details, details, tag);
    eq(Number(r.amount), 389000, tag + ' amount is the server\'s');
  }
});
await test('a stale pick never overrides a saved method', async () => {
  const db = await fresh();
  await setMethod(db, PAY.V1, 'bdo');
  const r = await issue(db, PAY.V1, 'gcash');
  same(r.payment_details, BDO, 'the payment\'s method wins');
  eq(await methodOf(db, PAY.V1), 'bdo', 'the payment is unchanged');
  await setMethod(db, PAY.V2, 'cash');
  same((await issue(db, PAY.V2, 'paypal')).payment_details, CASH, 'a bad stale pick is ignored too');
});

console.log('\nNo method yet: asked once, saved on the payment');
await test('the pick is saved on the payment and printed', async () => {
  const db = await fresh();
  eq(await methodOf(db, PAY.V2), null, 'website payment starts without one');
  const r = await issue(db, PAY.V2, 'cheque');
  same(r.payment_details, CHEQUE);
  eq(await methodOf(db, PAY.V2), 'cheque', 'saved on the payment');
});
await test('a blank or unknown pick is refused and nothing is written', async () => {
  const db = await fresh();
  for (const tag of ['', '  ', null]) assert((await err(issue(db, PAY.V1, tag))).includes('PAID_VIA_REQUIRED'), JSON.stringify(tag));
  for (const tag of ['paypal', 'BDO', 'Cheque']) assert((await err(issue(db, PAY.V1, tag))).includes('PAID_VIA_UNKNOWN'), tag);
  eq(await methodOf(db, PAY.V1), null, 'no method saved');
  eq(await count(db), 0, 'no receipt');
});
await test('a refusal after the pick rolls the saved method back', async () => {
  const db = await fresh();
  assert((await err(one(db, 'select pmar_issue_method($1, $2, $3, $4, $5) r', [PAY.V1, '', 'Ana', DESC, 'bdo']))).includes('NAME_REQUIRED'), 'name refused');
  assert((await err(issue(db, PAY.S1, 'bdo'))).includes('NOT_PAID'), 'not paid refused');
  eq(await methodOf(db, PAY.V1), null, 'V1 still without a method');
  eq(await methodOf(db, PAY.S1), null, 'S1 still without a method');
});
await test('pressing again with another pick returns the receipt already issued', async () => {
  const db = await fresh();
  const a = await issue(db, PAY.V1, 'bdo');
  const b = await issue(db, PAY.V1, 'gcash');
  eq(b.id, a.id, 'same receipt');
  same(b.payment_details, BDO, 'keeps the first pick');
  eq(await methodOf(db, PAY.V1), 'bdo', 'the saved method is the first pick');
});

console.log('\nVoid and Re-issue');
await test('re-issuing a receipt whose payment has no method saves the pick', async () => {
  const db = await fresh();
  // A receipt from before 0141 (0138's per-receipt pick), the payment still without a method.
  const old = (await one(db, 'select pmar_issue_paid_via($1, $2, $3, $4, $5) r', [PAY.V1, 'Julienne Camba', 'Cristher Dacome', DESC, 'gcash'])).r;
  eq(await methodOf(db, PAY.V1), null, 'nothing saved on the payment by 0138');
  const r = await reissue(db, old.id, 'bdo');
  same(r.payment_details, BDO, 'new receipt');
  assert(r.receipt_no !== old.receipt_no, 'new number');
  eq(await methodOf(db, PAY.V1), 'bdo', 'saved on the payment');
  await admin(db);
  const o = await one(db, 'select payment_details, voided_at, void_reason from pm_billing_receipts where id = $1', [old.id]);
  same(o.payment_details, GCASH, 'old receipt unchanged');
  assert(o.voided_at !== null && o.void_reason === 'Wrong account', 'old receipt void with reason');
});
await test('re-issuing with a saved method uses it', async () => {
  const db = await fresh();
  await setMethod(db, PAY.V1, 'cash');
  const a = await issue(db, PAY.V1, null);
  same((await reissue(db, a.id, 'gcash')).payment_details, CASH, 'the payment\'s method, not the stale pick');
});
await test('a refused re-issue leaves the old receipt live and the method empty', async () => {
  const db = await fresh();
  const old = (await one(db, 'select pmar_issue_paid_via($1, $2, $3, $4, $5) r', [PAY.V1, 'Julienne Camba', 'Cristher Dacome', DESC, 'gcash'])).r;
  assert((await err(reissue(db, old.id, 'x'))).includes('PAID_VIA_UNKNOWN'), 'bad pick');
  assert((await err(reissue(db, old.id, ''))).includes('PAID_VIA_REQUIRED'), 'blank pick');
  assert((await err(reissue(db, old.id, 'bdo', ' '))).includes('REASON_REQUIRED'), 'no reason');
  eq(await methodOf(db, PAY.V1), null, 'no method saved');
  await admin(db);
  eq((await one(db, 'select voided_at from pm_billing_receipts where id = $1', [old.id])).voided_at, null, 'still live');
  eq(Number((await one(db, 'select count(*) n from pm_billing_receipts')).n), 1, 'no new receipt');
});

console.log('\nThe saved method itself');
await test('pmar_payment_method answers the saved tag, for owner accounts only', async () => {
  const db = await fresh();
  eq((await one(db, 'select pmar_payment_method($1) m', [PAY.V1])).m, null, 'none yet');
  await setMethod(db, PAY.V1, 'bdo');
  eq((await one(db, 'select pmar_payment_method($1) m', [PAY.V1])).m, 'bdo');
  assert((await err(one(db, 'select pmar_payment_method($1) m', [PAY.B1]))).includes('NOT_FOUND'), 'other company');
  await as(db, I.STAFF);
  assert((await err(one(db, 'select pmar_payment_method($1) m', [PAY.V1]))).includes('OWNER_ONLY'), 'staff');
});
await test('a saved method never changes, and only office accounts set one', async () => {
  const db = await fresh();
  await setMethod(db, PAY.V1, 'bdo');
  assert((await err(setMethod(db, PAY.V1, 'gcash'))).includes('PAYMENT_METHOD_LOCKED'), 'owner cannot change it');
  assert((await err(setMethod(db, PAY.V1, null))).includes('PAYMENT_METHOD_LOCKED'), 'nor clear it');
  await db.query('update payment_requests set reference_number = $2 where id = $1', [PAY.V1, 'NEW-REF']);
  eq(await methodOf(db, PAY.V1), 'bdo', 'other edits leave it alone');
  await admin(db);
  assert((await err(setMethod(db, PAY.V2, 'cash'))).includes('PAYMENT_METHOD_OFFICE_ONLY'), 'no signed-in office account');
  assert((await err(db.query(`insert into payment_requests (construction_project_id, kind, source, status, amount, payment_method)
                               values ($1, 'construction', 'self_payment', 'submitted', 1, 'cash')`, [PAY.V1]))).includes('PAYMENT_METHOD_OFFICE_ONLY'), 'nor on insert');
  await as(db, I.STAFF);
  const row = (await db.query(`insert into payment_requests (construction_project_id, kind, source, status, amount, payment_method)
                               values ('00000000-0000-0000-0000-0000000c0001', 'construction', 'manual_payment', 'verified', 1, 'cheque') returning payment_method`)).rows[0];
  eq(row.payment_method, 'cheque', 'staff may record it on Add payment');
});
await test('the column takes only the four tags', async () => {
  const db = await fresh();
  for (const bad of ['', 'BDO', 'paypal']) assert((await err(setMethod(db, PAY.V1, bad))).includes('payment_requests_payment_method_check'), JSON.stringify(bad));
});

console.log('\nThe list and the rules');
await test('the options list has Cheque, in order, owner only', async () => {
  const db = await fresh();
  const list = (await one(db, 'select ar_paid_via_options() r')).r;
  eq(list.map((o) => o.key), ['bdo', 'gcash', 'cash', 'cheque']);
  eq(list.map((o) => o.label), ['BDO', 'GCash', 'Cash', 'Cheque']);
  same(list.map((o) => o.details), [BDO, GCASH, CASH, CHEQUE]);
  await as(db, I.STAFF);
  assert((await err(one(db, 'select ar_paid_via_options() r'))).includes('OWNER_ONLY'), 'staff refused');
});
await test('there is no way to pass an amount', async () => {
  const db = await fresh();
  const args = async (fn) => (await one(db, `select pg_get_function_identity_arguments('${fn}'::regproc) a`)).a;
  eq(await args('pmar_issue_method'), 'p_payment uuid, p_received_from text, p_received_by text, p_description text, p_method text');
  eq(await args('pmar_reissue_method'), 'p_receipt uuid, p_reason text, p_received_from text, p_received_by text, p_description text, p_method text');
  eq(await args('pmar_payment_method'), 'p_payment uuid');
});
await test('who may call what', async () => {
  const db = await fresh();
  await admin(db);
  const can = async (role, fn) => (await one(db, `select has_function_privilege('${role}', '${fn}', 'execute') v`)).v;
  for (const fn of ['pmar_issue_method(uuid,text,text,text,text)', 'pmar_reissue_method(uuid,text,text,text,text,text)',
                    'pmar_payment_method(uuid)', 'ar_paid_via_options()']) {
    eq(await can('authenticated', fn), true, 'authenticated ' + fn);
    eq(await can('anon', fn), false, 'anon ' + fn);
  }
  for (const fn of ['ar_paid_via(text)', 'pmar_resolve_method(uuid,text)']) {
    eq(await can('authenticated', fn), false, 'internal ' + fn);
    eq(await can('anon', fn), false, 'internal anon ' + fn);
  }
});
await test('0141 redefines no receipt function but the list', async () => {
  for (const name of ['bar_issue', 'bar_reissue', 'pmar_issue', 'pmar_reissue', 'bar_new_', 'pmar_new_', 'bar_state', 'pmar_state',
                      'pmar_issue_paid_via', 'pmar_reissue_paid_via', 'bar_company', 'pmar_project']) {
    const re = new RegExp('function\\s+(public\\.)?' + name + '(\\(|[a-z_]*\\()', 'g');
    const hits = (M141.match(re) || []).filter((h) => !/_method\(/.test(h));
    eq(hits, [], '0141 redefines ' + name);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { failures.forEach(f => console.log('  - ' + f)); process.exit(1); }
