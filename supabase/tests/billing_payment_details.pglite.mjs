// ═════════════════════════════════════════════════
// PAYMENT DETAILS ON BILLING PERIODS (0142, then 0143) — ON PGLITE
//   npm run test:sql
// Runs 0142 VERBATIM over the live rules it touches (0001/0002's project_budgets and its
// policies, 0130's upload rules), and compares every other upload folder before and after.
// Spec: docs/superpowers/specs/2026-12-20-billing-payment-details-design.md
// ═════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const mig = (f) => fs.readFileSync(path.join(ROOT, 'supabase/migrations', f), 'utf8').replace(/\r\n/g, '\n');
const M02 = mig('0002_rls.sql'), M81 = mig('0081_uploads_access_repair.sql'), M130 = mig('0130_site_daily_report.sql');
const M142 = mig('0142_billing_payment_details.sql'), M143 = mig('0143_billing_payment_bank.sql');
const cut = (src, from, to) => { const a = src.indexOf(from); const b = src.indexOf(to, a); if (a < 0 || b < 0) throw new Error('not found: ' + from); return src.slice(a, b); };
const fn = (src, name) => { const m = src.match(new RegExp('create or replace function ' + name + '\\([\\s\\S]*?\\$\\$;')); if (!m) throw new Error('no ' + name); return m[0]; };
const RULES_130 = cut(M130, 'create or replace function public.uploads_can_read(', '-- ── Push subscriptions (table: §1)');
const BUDGET_POLICIES = cut(M02, 'create policy project_budgets_owner', 'create policy expenses_rw');

let passed = 0, failed = 0;
const failures = [];
async function test(name, run) {
  try { await run(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function assert(c, m) { if (!c) throw new Error(m); }
function eq(a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || 'not equal') + ': ' + JSON.stringify(a) + ' vs ' + JSON.stringify(b)); }

const U = (n) => '00000000-0000-0000-0000-0000000000' + n;
const OWNER = U(10), SUB = U(11), STAFF = U(12), BUYER = U(13), WORKER = U(31), SUP = U(21), CLIENT = U(41), OTHER = U(51);
const FOLDER = U(61), PERIOD = U(71), P_OTHER = U(72), PM = U(81), FILE = '0f0e0d0c-0b0a-4908-8706-050403020100';
const photo = (owner) => 'billingReceipts/' + owner + '/2026-12/' + FILE + '.jpg';

// The folder helpers outside 0130's own text are stand-ins that still tell the accounts apart.
const BASE = `
create role anon; create role authenticated;
create schema auth; create schema storage;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create function auth_email() returns text language sql stable as $$ select nullif(current_setting('test.email', true), '') $$;
create table profiles (id uuid primary key, role text, owner_id uuid, status text);
create table folders (id uuid primary key, owner_id uuid, client_email text);
create table projects (id uuid primary key, owner_id uuid, folder_id uuid references folders(id));
create table project_budgets (project_id uuid primary key references projects(id) on delete cascade, owner_id uuid not null,
  monthly_budget numeric not null default 0, updated_at timestamptz default now());
create table storage.objects (bucket_id text, name text, owner_id text);
${['auth_role', 'is_owner', 'is_staff', 'is_worker', 'data_owner_id'].map((n) => fn(M02, n)).join('\n')}
${fn(M81, 'public.dacs_try_uuid')}
create function pur_buyer() returns boolean language sql stable as $$ select auth.uid() in ('${OWNER}', '${BUYER}') $$;
create function pur_petty_reader(p text) returns boolean language sql stable as $$ select auth.uid() = '${OWNER}' $$;
create function pm_si_file_ok(p text, w boolean) returns boolean language sql stable as $$ select auth.uid() = '${OWNER}' or (not w and auth.uid() = '${SUB}') $$;
create function sr_file_ok(p text, w boolean) returns boolean language sql stable as $$ select auth.uid() = '${SUP}' or (not w and auth.uid() in ('${OWNER}', '${STAFF}')) $$;
create function sr_is_supervisor() returns boolean language sql stable as $$ select auth.uid() = '${SUP}' $$;
create function cproj_client_can_read(p uuid) returns boolean language sql stable as $$ select auth.uid() = '${CLIENT}' and p = '${PM}' $$;
create function cproj_partner_can_read(p uuid) returns boolean language sql stable as $$ select false $$;
alter table folders enable row level security; alter table projects enable row level security;
create policy f_read on folders for select using (owner_id = auth.uid() or lower(client_email) = auth_email());
create policy p_read on projects for select using (true);
alter table project_budgets enable row level security;
${BUDGET_POLICIES}
grant usage on schema auth, storage to authenticated;
grant select on folders, projects to authenticated;
grant select, insert, update, delete on project_budgets to authenticated;
alter table storage.objects enable row level security;
grant select, insert, update on storage.objects to authenticated;
insert into profiles values ('${OWNER}', 'owner', null, 'active'), ('${SUB}', 'owner', '${OWNER}', 'active'), ('${STAFF}', 'staff', '${OWNER}', 'active'),
  ('${BUYER}', 'staff', '${OWNER}', 'active'), ('${WORKER}', 'worker', '${OWNER}', 'active'), ('${SUP}', 'supervisor', '${OWNER}', 'active'),
  ('${CLIENT}', 'client', null, 'active'), ('${OTHER}', 'owner', null, 'active');
insert into folders values ('${FOLDER}', '${OWNER}', 'client@example.test');
insert into projects values ('${PERIOD}', '${OWNER}', '${FOLDER}'), ('${P_OTHER}', '${OTHER}', null);
insert into project_budgets (project_id, owner_id, monthly_budget) values ('${PERIOD}', '${OWNER}', 50000);
grant select on profiles to authenticated;
`;
const as = async (db, uid, email) => {
  await db.exec(`reset role; select set_config('test.uid', '${uid || ''}', false); select set_config('test.email', '${email || ''}', false);`);
  if (uid) await db.exec('set role authenticated');
};
const one = async (db, sql, params = []) => (await db.query(sql, params)).rows[0];
const err = async (p) => { try { await p; return 'no error'; } catch (e) { return e.message; } };
const can = async (db, uid, name, uploader) => {
  await as(db, uid);
  const r = await one(db, 'select uploads_can_read($1, $2) r, uploads_can_write($1) w', [name, uploader || null]);
  return [r.r, r.w];
};

// What every account may do in every other folder, as [read, write].
const OTHER_FOLDERS = ['expenseReceipts', 'payrollReceipts', 'purchases', 'pettyCash', 'pmSharing', 'siteReports', 'quotations', 'reimbursementReceipts',
  'paymentReceipts', 'overheadReceipts', 'weeklyBillReceipts', 'procurementReceipts', 'employeeTermsGlobal', 'agreementDocs', 'signatures', 'signed-terms'];
async function matrix(db) {
  const out = {};
  for (const uid of [OWNER, SUB, STAFF, BUYER, WORKER, SUP, CLIENT, OTHER]) for (const f of OTHER_FOLDERS)
    for (const seg of [OWNER, OTHER, PM, uid]) for (const up of [null, uid])
      out[[uid, f, seg, up].join('|')] = await can(db, uid, f + '/' + seg + '/2026-12/' + FILE + '.jpg', up);
  await as(db, null);
  return out;
}

const db = new PGlite();
await db.exec(BASE);
await db.exec(RULES_130);
const before = await matrix(db);
await db.exec(M142);

console.log('\nPayment details on billing periods (0142) on PGlite');

await test('D1 the owner saves and changes a method, reference and receipt; the amount is untouched', async () => {
  await as(db, OWNER);
  await db.query(`insert into project_budgets (project_id, owner_id, payment_method, payment_reference, payment_receipt_path) values ($1, $2, 'bdo', 'REF-1', $3)
    on conflict (project_id) do update set payment_method = excluded.payment_method, payment_reference = excluded.payment_reference, payment_receipt_path = excluded.payment_receipt_path`,
    [PERIOD, OWNER, photo(OWNER)]);
  await db.query(`update project_budgets set payment_method = 'cheque' where project_id = $1`, [PERIOD]);
  const r = await one(db, 'select monthly_budget b, payment_method m, payment_reference r, payment_receipt_path p from project_budgets where project_id = $1', [PERIOD]);
  eq([Number(r.b), r.m, r.r, r.p], [50000, 'cheque', 'REF-1', photo(OWNER)]);
});
await test('D2 only the four methods, a 1-100 character reference, and only this account\'s own photo', async () => {
  await as(db, OWNER);
  const set = (col, v) => err(db.query(`update project_budgets set ${col} = $2 where project_id = $1`, [PERIOD, v]));
  for (const m of ['bdo', 'gcash', 'cash', 'cheque', null]) eq(await set('payment_method', m), 'no error', String(m));
  for (const m of ['', 'BDO', 'paypal']) assert(/payment_method_check/.test(await set('payment_method', m)), 'method ' + m);
  for (const v of ['', 'x'.repeat(101)]) assert(/payment_reference_check/.test(await set('payment_reference', v)), 'reference length ' + v.length);
  eq(await set('payment_reference', 'x'.repeat(100)), 'no error');
  for (const v of ['', 'javascript:alert(1)', 'https://example.test/a.jpg', photo(OTHER), photo(OWNER) + '?x', 'paymentReceipts/' + OWNER + '/2026-12/' + FILE + '.jpg'])
    assert(/payment_receipt_path_check/.test(await set('payment_receipt_path', v)), 'path ' + v);
  eq(await set('payment_receipt_path', null), 'no error');
  eq(await set('payment_receipt_path', photo(OWNER)), 'no error');
});
await test('D3 staff, workers, supervisors, other owners and other companies see and change nothing; the client reads only', async () => {
  for (const uid of [SUB, STAFF, BUYER, WORKER, SUP, OTHER]) {
    await as(db, uid);
    eq((await db.query('select * from project_budgets where project_id = $1', [PERIOD])).rows.length, 0, 'reads ' + uid);
    eq((await db.query(`update project_budgets set payment_method = 'cash' where project_id = $1 returning 1`, [PERIOD])).rows.length, 0, 'writes ' + uid);
  }
  await as(db, CLIENT, 'client@example.test');
  eq((await db.query('select * from project_budgets where project_id = $1', [PERIOD])).rows.length, 1, 'the client already reads their billing row');
  eq((await db.query(`update project_budgets set payment_method = 'cash' where project_id = $1 returning 1`, [PERIOD])).rows.length, 0, 'client writes');
});
await test('F1 a receipt photo: that owner account reads and uploads; nobody else, not even its uploader', async () => {
  eq(await can(db, OWNER, photo(OWNER)), [true, true]);
  for (const uid of [SUB, STAFF, BUYER, WORKER, SUP, CLIENT, OTHER]) eq(await can(db, uid, photo(OWNER), uid), [false, false], uid);
  eq(await can(db, STAFF, photo(STAFF), STAFF), [false, false], 'staff under their own id');
  await as(db, null);
  eq((await one(db, 'select uploads_can_read($1, null) r, uploads_can_write($1) w', [photo(OWNER)])), { r: false, w: false }, 'signed out');
});
await test('F2 only the app\'s file name shape may be uploaded', async () => {
  for (const n of ['billingReceipts/' + OWNER + '/x.jpg', 'billingReceipts/' + OWNER + '/2026-12/' + FILE + '.html', 'billingReceipts/' + OWNER + '/2026-12/a/' + FILE + '.jpg', photo(OTHER)])
    eq((await can(db, OWNER, n))[1], false, n);
});
await test('F3 a receipt photo is never overwritten, through the real policy', async () => {
  await as(db, null);
  await db.exec(`create policy t_read on storage.objects for select to authenticated using (true);
    insert into storage.objects values ('uploads', '${photo(OWNER)}', '${OWNER}'), ('uploads', 'overheadReceipts/a.jpg', '${OWNER}')`);
  await as(db, OWNER);
  const upd = async (n) => (await db.query(`update storage.objects set owner_id = owner_id where name = $1 returning 1`, [n])).rows.length;
  eq([await upd(photo(OWNER)), await upd('overheadReceipts/a.jpg')], [0, 1]);
});
await test('F4 every other folder answers exactly as before, for every account', async () => {
  const after = await matrix(db);
  const changed = Object.keys(before).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
  eq(changed, []);
  assert(Object.values(before).some((v) => v[0]) && Object.values(before).some((v) => !v[0]), 'the comparison must hold both answers');
  console.log('       (' + Object.keys(before).length + ' combinations compared)');
});
await test('F5 the rule functions stay closed to signed-out visitors', async () => {
  await as(db, null);
  const r = await one(db, `select has_function_privilege('anon', 'uploads_can_read(text, text)', 'execute') r, has_function_privilege('anon', 'uploads_can_write(text)', 'execute') w,
    has_function_privilege('authenticated', 'uploads_can_read(text, text)', 'execute') ar`);
  eq(r, { r: false, w: false, ar: true });
});
await test('R1 running it twice is safe and keeps what was saved', async () => {
  await as(db, null);
  await db.exec(M142);
  eq((await one(db, 'select payment_receipt_path p from project_budgets where project_id = $1', [PERIOD])).p, photo(OWNER));
});

// ── 0143: Bank Transfer and its bank ──
await as(db, null);
await db.exec(`update project_budgets set payment_method = 'bdo' where project_id = '${PERIOD}'`);
const row = () => one(db, 'select monthly_budget::int b, payment_method m, payment_bank k, payment_reference r, payment_receipt_path p from project_budgets where project_id = $1', [PERIOD]);
const kept = await row().catch(() => one(db, 'select monthly_budget::int b, payment_reference r, payment_receipt_path p from project_budgets where project_id = $1', [PERIOD]));
await db.exec(M143);
// What the web's save sends: the row's keys and the given fields, inserted or updated.
const upsert = (fields) => {
  const all = { project_id: PERIOD, owner_id: OWNER, monthly_budget: 50000, ...fields }, cols = Object.keys(all);
  return err(db.query(`insert into project_budgets (${cols}) values (${cols.map((c, i) => '$' + (i + 1))})
    on conflict (project_id) do update set ${cols.map((c) => c + ' = excluded.' + c)}`, Object.values(all)));
};
await test('K1 a saved BDO becomes Bank Transfer with the bank BDO; nothing else on the row moves', async () => {
  await as(db, OWNER);
  eq(await row(), { b: kept.b, m: 'bank_transfer', k: 'BDO', r: kept.r, p: kept.p });
});
await test('K2 the web saves each method, changes the bank, and leaves Bank Transfer', async () => {
  await as(db, OWNER);
  eq(await upsert({ payment_method: 'bank_transfer', payment_bank: 'Security Bank' }), 'no error');
  eq((await row()).k, 'Security Bank');
  eq(await upsert({ payment_reference: 'R-2' }), 'no error', 'an untouched bank is not sent');
  eq((await row()).k, 'Security Bank');
  for (const m of ['gcash', 'cash', 'cheque', null]) { eq(await upsert({ payment_method: m, payment_bank: null }), 'no error', String(m)); eq([(await row()).m, (await row()).k], [m, null]); }
  eq(await upsert({ payment_method: 'bank_transfer' }), 'no error', 'a bank is asked by the window, not by the table');
});
await test('K3 no bank beside another method or none, no empty or long name, and no old BDO method', async () => {
  await as(db, OWNER);
  for (const m of ['gcash', 'cash', 'cheque', null]) assert(/payment_bank_check/.test(await upsert({ payment_method: m, payment_bank: 'BDO' })), String(m));
  for (const b of ['', 'x'.repeat(61)]) assert(/payment_bank_check/.test(await upsert({ payment_method: 'bank_transfer', payment_bank: b })), 'length ' + b.length);
  assert(/payment_bank_check/.test(await upsert({ payment_bank: 'BPI' })), 'a bank sent without its method is refused, so the web sends both');
  assert(/payment_method_check/.test(await upsert({ payment_method: 'bdo' })), 'bdo');
});
await test('K4 staff and other companies still see and change nothing; running 0143 twice is safe', async () => {
  await as(db, OWNER);
  eq(await upsert({ payment_method: 'bank_transfer', payment_bank: 'BPI' }), 'no error');
  for (const uid of [SUB, STAFF, WORKER, OTHER]) {
    await as(db, uid);
    eq((await db.query('select payment_bank from project_budgets where project_id = $1', [PERIOD])).rows.length, 0, uid);
    eq((await db.query(`update project_budgets set payment_bank = null where project_id = $1 returning 1`, [PERIOD])).rows.length, 0, uid);
  }
  await as(db, null);
  await db.exec(M143);
  eq([(await row()).m, (await row()).k], ['bank_transfer', 'BPI']);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) { console.log('\nFailures:\n  ' + failures.join('\n  ')); process.exit(1); }
