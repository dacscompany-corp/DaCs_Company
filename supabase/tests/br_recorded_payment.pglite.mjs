// ═════════════════════════════════════════════════
// RECEIPTS PRINT HOW THEIR OWN BILLING WAS PAID (0146) — ON PGLITE
//   npm run test:sql
// Runs 0146 VERBATIM over 0114-0118, 0142's columns and 0143-0145.
// Spec: docs/superpowers/specs/2026-12-20-receipt-recorded-payment-design.md
// ═════════════════════════════════════════════════
import { PGlite } from '@electric-sql/pglite';
import { PMAR_SETUP, IDS as I, seed, seedReceipts, seedPm, P } from './pmar_base.mjs';
import { BEFORE_0146, M146 } from './br_recorded_base.mjs';

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function assert(c, m) { if (!c) throw new Error(m); }
const canon = (v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((o, k) => { o[k] = canon(v[k]); return o; }, {}) : v;
function eq(a, b, m) { const x = JSON.stringify(canon(a)), y = JSON.stringify(canon(b)); if (x !== y) throw new Error((m || 'not equal') + ': ' + x + ' vs ' + y); }
async function as(db, uid) {
  await db.exec(`reset role; select set_config('test.uid', '${uid || ''}', false);`);
  if (uid) await db.exec('set role authenticated');
}
const one = async (db, sql, p = []) => (await db.query(sql, p)).rows[0];
const rows = async (db, sql, p = []) => (await db.query(sql, p)).rows;
const err = async (p) => { try { await p; return 'no error'; } catch (e) { return e.message; } };

const issue = async (db, period, o = {}) => (await one(db, 'select bar_issue_recorded($1, $2, $3, $4::date, $5, $6) r',
  [period, o.from ?? 'MH Interior', o.by ?? 'Ana', 'on' in o ? o.on : '2026-11-18', o.ref ?? '437904', o.desc ?? 'Typed line'])).r;
const reissue = async (db, id, o = {}) => (await one(db, 'select bar_reissue_recorded($1, $2, $3, $4, $5::date, $6, $7) r',
  [id, o.reason ?? 'Wrong account', 'MH Interior', 'Ana', 'on' in o ? o.on : '2026-11-18', o.ref ?? '437904', o.desc ?? 'Typed line'])).r;
const described = async (db, period) => (await one(db, `select bar_issue_described($1, 'MH Interior', 'Ana', '2026-11-18', 'R', 'Typed line') r`, [period])).r;
const pay = (db, period, method, bank = null) =>
  db.query('update project_budgets set payment_method = $2, payment_bank = $3, payment_reference = $4 where project_id = $1', [period, method, bank, 'SAVED-REF']);

async function before() {
  const db = new PGlite();
  for (const part of PMAR_SETUP) await db.exec(part);
  for (const m of BEFORE_0146) await db.exec('begin;\n' + m + '\ncommit;');
  for (const s of [seed, seedReceipts, seedPm]) await s((sql) => db.exec(sql));
  await as(db, I.OWNER);
  return db;
}
async function apply(db) { await as(db, null); await db.exec('begin;\n' + M146 + '\ncommit;'); await as(db, I.OWNER); }
async function fresh() { const db = await before(); await apply(db); return db; }

console.log('\nReceipts print how their own billing was paid (0146)');

await test('each way of paying is copied from the billing; Settings\' account never is', async () => {
  for (const [method, bank, saved] of [
    ['bank_transfer', 'BPI', { from: 'billing', method: 'bank_transfer', bank: 'BPI' }],
    ['bank_transfer', null, { from: 'billing', method: 'bank_transfer' }],
    ['gcash', null, { from: 'billing', method: 'gcash' }],
    ['cash', null, { from: 'billing', method: 'cash' }],
    ['cheque', null, { from: 'billing', method: 'cheque' }],
  ]) {
    const db = await fresh();
    await pay(db, P.BILL3, method, bank);
    const r = await issue(db, P.BILL3);
    eq(r.payment_details, saved, method);
    eq(Number(r.amount), 159000, 'the amount is still Fund Allocated');
    assert(!JSON.stringify(r.payment_details).includes('Sample'), 'no Settings account');
    eq(r.business.name, "DAC'S Building Design Services", 'company details still come from Settings');
  }
});
await test('a billing with nothing recorded saves no payment, never Settings\' account', async () => {
  const db = await fresh();
  eq((await issue(db, P.BILL3)).payment_details, {});
});
await test('the receipt\'s own date, reference and line are what the owner typed', async () => {
  const db = await fresh();
  await pay(db, P.BILL3, 'bank_transfer', 'BPI');
  const r = await issue(db, P.BILL3, { ref: 'TYPED-1', desc: 'My line' });
  eq([r.paid_on, r.payment_reference, r.billing_label, r.received_from, r.received_by], ['2026-11-18', 'TYPED-1', 'My line', 'MH Interior', 'Ana']);
  const auto = await issue(db, P.DOWN, { desc: '' });
  eq(auto.billing_label, 'Downpayment (October 2026) · Payment received (Nov 18, 2026) · Ref. 437904', 'blank line: the automatic one');
});
await test('re-issuing reads the billing as it is now; the old receipt keeps its own words', async () => {
  const db = await fresh();
  await pay(db, P.BILL3, 'gcash');
  const old = await issue(db, P.BILL3);
  await pay(db, P.BILL3, 'bank_transfer', 'BPI');
  const now = await reissue(db, old.id);
  eq(now.payment_details, { from: 'billing', method: 'bank_transfer', bank: 'BPI' });
  assert(now.receipt_no !== old.receipt_no, 'a new number');
  const kept = await one(db, 'select payment_details, void_reason, voided_at from billing_receipts where id = $1', [old.id]);
  eq(kept.payment_details, { from: 'billing', method: 'gcash' });
  assert(kept.voided_at && kept.void_reason === 'Wrong account', 'void, with the reason');
  eq(await err(reissue(db, old.id)), 'ALREADY_VOID');
});
await test('a receipt issued before 0146 is untouched, and can be re-issued with its billing\'s payment', async () => {
  const db = await before();
  const old = await described(db, P.BILL3);
  eq(old.payment_details.bank, 'Sample Bank');
  const was = await rows(db, 'select * from billing_receipts');
  await apply(db);
  eq(await rows(db, 'select * from billing_receipts'), was, 'same rows after 0146');
  await pay(db, P.BILL3, 'bank_transfer', 'BPI');
  eq((await issue(db, P.BILL3)).id, old.id, 'issuing again gives the live receipt back, unchanged');
  eq((await reissue(db, old.id)).payment_details, { from: 'billing', method: 'bank_transfer', bank: 'BPI' });
});
await test('the refusals are 0118\'s, and a refused re-issue leaves the old receipt live', async () => {
  const db = await fresh();
  eq(await err(issue(db, P.COVER)), 'COVER_PERIOD');
  eq(await err(issue(db, P.ZERO)), 'NO_FUND_ALLOCATED');
  eq(await err(issue(db, P.B)), 'NOT_FOUND', 'another company');
  eq(await err(issue(db, P.BILL3, { on: null })), 'PAID_ON_REQUIRED');
  eq(await err(issue(db, P.BILL3, { on: '2999-01-01' })), 'PAID_ON_FUTURE');
  eq(await err(issue(db, P.BILL3, { ref: 'r'.repeat(101) })), 'REFERENCE_TOO_LONG');
  eq(await err(issue(db, P.BILL3, { desc: 'd'.repeat(201) })), 'DESCRIPTION_TOO_LONG');
  eq(await err(issue(db, P.BILL3, { from: ' ' })), 'NAME_REQUIRED');
  eq(Number((await one(db, 'select count(*) n from billing_receipts')).n), 0, 'nothing saved');
  const live = await issue(db, P.BILL3);
  eq(await err(reissue(db, live.id, { reason: ' ' })), 'REASON_REQUIRED');
  await db.query('update project_budgets set monthly_budget = 0 where project_id = $1', [P.BILL3]);
  eq(await err(reissue(db, live.id)), 'NO_FUND_ALLOCATED');
  eq((await one(db, 'select voided_at v from billing_receipts where id = $1', [live.id])).v, null, 'still live');
});
await test('owner accounts only; the helper is private; no way to pass an amount or a method', async () => {
  const db = await fresh();
  await as(db, I.STAFF);
  eq(await err(issue(db, P.BILL3)), 'OWNER_ONLY');
  await as(db, null);
  const can = async (role, fn) => (await one(db, `select has_function_privilege('${role}', '${fn}', 'execute') v`)).v;
  for (const fn of ['bar_issue_recorded(uuid,text,text,date,text,text)', 'bar_reissue_recorded(uuid,text,text,text,date,text,text)']) {
    eq(await can('authenticated', fn), true, fn); eq(await can('anon', fn), false, 'anon ' + fn);
  }
  for (const role of ['authenticated', 'anon']) eq(await can(role, 'bar_new_recorded_receipt(uuid,uuid,text,text,date,text,text)'), false, 'helper ' + role);
  const args = async (fn) => (await one(db, `select pg_get_function_identity_arguments('${fn}'::regproc) a`)).a;
  eq(await args('bar_issue_recorded'), 'p_period uuid, p_received_from text, p_received_by text, p_paid_on date, p_reference text, p_description text');
  eq(await args('bar_reissue_recorded'), 'p_receipt uuid, p_reason text, p_received_from text, p_received_by text, p_paid_on date, p_reference text, p_description text');
});
await test('nothing else changes: the website\'s current functions, the billings, the costs', async () => {
  const bodies = (db) => rows(db, `select oid::regprocedure::text f, md5(prosrc) b from pg_proc
    where pronamespace = 'public'::regnamespace and proname not like '%\\_recorded%' order by 1`);
  const tables = async (db) => { const o = {}; for (const t of ['projects', 'project_budgets', 'expenses', 'settings']) o[t] = await rows(db, `select to_jsonb(t) j from ${t} t order by 1`); return o; };
  const db = await before();
  await pay(db, P.BILL3, 'bank_transfer', 'BPI');
  await as(db, null);
  const fns = await bodies(db), was = await tables(db);
  await apply(db);
  await issue(db, P.BILL3);
  eq((await described(db, P.DOWN)).payment_details.bank, 'Sample Bank', 'the published website works as before');
  await as(db, null);
  eq(await bodies(db), fns, 'every existing function');
  eq(await tables(db), was, 'billings, costs and settings');
  await apply(db);
  eq(await bodies(db), fns, 'applying twice is safe');
});
await test('one AR series with the receipts of 0118', async () => {
  const db = await fresh();
  const m = (await one(db, `select to_char((now() at time zone 'Asia/Manila')::date, 'YYYYMM') v`)).v;
  eq((await described(db, P.DOWN)).receipt_no, `AR-${m}-001`);
  eq((await issue(db, P.BILL3)).receipt_no, `AR-${m}-002`);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { failures.forEach(f => console.log('  - ' + f)); process.exit(1); }
