// ═════════════════════════════════════════════════
// ONLY THE OFFICE WRITES OFFICE RECORDS (0150) — ON PGLITE
//   npm run test:sql
// Runs the real table and access files (0001, 0002, 0005, 0018, 0060), 0020's partner
// rule and 0141's payment method guard, then 0150 VERBATIM. Their access rules were compared with the live
// database on 24 Dec 2026 and were the same. Nothing here talks to the live database.
//   node supabase/tests/office_writes.pglite.mjs --without-0150   shows what 0150 stops
// ═════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const mig = (f) => read('supabase/migrations/' + f);
const WITHOUT = process.argv.includes('--without-0150');
const M150 = WITHOUT ? '' : mig('0150_office_only_writes.sql');
const M141 = mig('0141_payment_method.sql');
const M020 = mig('0020_schema_drift_catchup.sql');
const PARTNER_READ = M020.slice(M020.indexOf('create policy cproj_partner_read'), M020.indexOf(';', M020.indexOf('create policy cproj_partner_read')) + 1);
const METHOD_GUARD = M141.slice(M141.indexOf('create or replace function payreq_method_guard()'),
  M141.indexOf('for each row execute function payreq_method_guard();') + 'for each row execute function payreq_method_guard();'.length);

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || 'not equal') + ': ' + JSON.stringify(a) + ' vs ' + JSON.stringify(b)); };

const id = (n) => '00000000-0000-4000-8000-0000000' + n;
const OWNER = id('00001'), OWNER2 = id('00002'), STAFF = id('00003'), CLIENT = id('00004'), OTHER = id('00005'),
      WORKER = id('00006'), PARTNER = id('00007'), NOROLE = id('00008');
const MAIL = { [OWNER]: 'owner@x.test', [OWNER2]: 'pm@x.test', [STAFF]: 'staff@x.test', [CLIENT]: 'client@x.test',
               [OTHER]: 'other@x.test', [WORKER]: 'worker@x.test', [PARTNER]: 'partner@x.test', [NOROLE]: 'norole@x.test' };
const ROLE = { [OWNER]: 'owner', [OWNER2]: 'owner', [STAFF]: 'staff', [CLIENT]: 'client', [OTHER]: 'client',
               [WORKER]: 'worker', [PARTNER]: 'partner', [NOROLE]: null };
const CP = id('0c001'), CP2 = id('0c002'), FOLDER = id('0f001'), PERIOD = id('0f002'), PERIOD2 = id('0f003');
const PAY = { pending: id('0d001'), partial: id('0d002'), approved: id('0d003'), rejected: id('0d004'), verified: id('0d005') };
const BOQ = id('0b001'), INV = id('01001'), ITEM = id('01002');
const OUTSIDERS = [CLIENT, OTHER, WORKER, PARTNER, NOROLE];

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
const refused = async (uid, sql, why) => {
  const r = await attempt(uid, sql);
  if (!r.error && r.rows > 0) throw new Error((why || sql.slice(0, 90)) + ': it was SAVED for ' + ROLE[uid]);
};
const saved = async (uid, sql, then) => {
  const r = await attempt(uid, sql, then);
  if (r.error || !r.rows) throw new Error('should save for ' + ROLE[uid] + ' but: ' + (r.error || 'no row changed'));
  return r.row;
};

await db.exec(`create role anon; create role authenticated; create role service_role;
create schema auth; create schema storage;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('email', current_setting('t.email', true)) $$;
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, owner_id text);
create table storage.buckets (id text primary key, name text, public boolean);
alter table storage.objects enable row level security;
create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1, '/') $$;`);
for (const f of ['0001_init.sql', '0002_rls.sql', '0005_fix_auth_email.sql', '0018_project_partner_email.sql', '0060_pm_categories.sql'])
  await db.exec(mig(f).replace(/create extension[^;]*;/gi, ''));
await db.exec(`alter table payment_requests add column if not exists proof_url text, add column if not exists payment_method text;
${METHOD_GUARD}
${PARTNER_READ}
grant usage on schema public, auth to anon, authenticated;
grant all on all tables in schema public to anon, authenticated;`);
for (const u of Object.keys(MAIL)) await db.query('insert into auth.users values ($1, $2)', [u, MAIL[u]]);
for (const u of Object.keys(MAIL)) await db.query(
  `insert into profiles (id, email, role, owner_id) values ($1, $2, $3, $4)
   on conflict (id) do update set email = excluded.email, role = excluded.role, owner_id = excluded.owner_id`,
  [u, MAIL[u], ROLE[u], [STAFF, WORKER, OWNER2].includes(u) ? OWNER : null]);
await db.exec(`
insert into construction_projects (id, project_name, client_email, partner_email) values
  ('${CP}', 'Sample Residence', 'Client@x.test', 'partner@x.test'), ('${CP2}', 'Other House', 'other@x.test', null);
insert into folders (id, owner_id, name, client_email) values ('${FOLDER}', '${OWNER}', 'Sample Residence', 'client@x.test');
insert into projects (id, owner_id, folder_id) values ('${PERIOD}', '${OWNER}', '${FOLDER}'), ('${PERIOD2}', '${OWNER}', '${FOLDER}');
insert into project_budgets (project_id, owner_id, monthly_budget) values ('${PERIOD}', '${OWNER}', 1000);
insert into boq_documents (id, owner_id, folder_id, client_email) values ('${BOQ}', '${OWNER}', '${FOLDER}', 'client@x.test');
insert into invoices (id, owner_id, client_email) values ('${INV}', '${OWNER}', 'client@x.test');
insert into invoice_items (id, invoice_id) values ('${ITEM}', '${INV}');
insert into payment_requests (id, owner_id, kind, client_uid, client_email, construction_project_id, amount, total_amount, status) values
  ('${PAY.pending}',  '${OWNER}', 'cost_plus',    '${CLIENT}', 'client@x.test', null,     1000, 1000, 'pending'),
  ('${PAY.partial}',  '${OWNER}', 'cost_plus',    '${CLIENT}', 'client@x.test', null,     1000, 1000, 'partial_pending'),
  ('${PAY.approved}', '${OWNER}', 'cost_plus',    '${CLIENT}', 'client@x.test', null,     1000, 1000, 'partial_approved'),
  ('${PAY.rejected}', null,       'construction', '${CLIENT}', 'client@x.test', '${CP}',  1000, 1000, 'rejected'),
  ('${PAY.verified}', null,       'construction', '${CLIENT}', 'client@x.test', '${CP}',  1000, 1000, 'verified');`);
if (M150) { await db.exec('begin;' + M150 + ';commit;'); await db.exec('begin;' + M150 + ';commit;'); }  // twice: safe to run again
console.log(WITHOUT ? '\nWITHOUT 0150 (failures below are what it stops)\n' : '\nWITH 0150\n');

// ── 1. A payment is marked paid by the office only ──────────────────
const pay = (o) => { const v = { client_email: "'client@x.test'", client_uid: `'${CLIENT}'`, status: "'submitted'", amount: '500', ...o };
  return `insert into payment_requests (${Object.keys(v).join(', ')}) values (${Object.values(v).join(', ')})`; };
for (const s of ['verified', 'paid', 'partial', 'partial_approved'])
  await test(`a client cannot mark a payment ${s}, with or without naming themselves its owner`, async () => {
    for (const p of [PAY.pending, PAY.rejected]) {
      await refused(CLIENT, `update payment_requests set status = '${s}' where id = '${p}'`);
      await refused(CLIENT, `update payment_requests set status = '${s}', owner_id = '${CLIENT}' where id = '${p}'`);
    }
  });
await test('a client cannot take over a payment while making an allowed change', () =>
  refused(CLIENT, `update payment_requests set status = 'submitted', owner_id = '${CLIENT}' where id = '${PAY.pending}'`));
await test('a client cannot change the amount, project, office fields or payment method while submitting', async () => {
  for (const c of ["amount = 1", "total_amount = 1", "amount_paid = 1000", "carryover = 5", `construction_project_id = '${CP2}'`, "verified_at = now()",
    "verified_by = 'x'", "approved_partial_amount = 1", "week_ending_date = '2026-01-01'", "source = 'manual_payment'", "billing_period = 'x'",
    "proof_url = 'https://x.test/a.jpg'", "payment_method = 'cash'", "invoice_snapshot = '{}'", "notes = 'x'", `owner_id = '${OTHER}'`])
    await refused(CLIENT, `update payment_requests set status = 'submitted', ${c} where id = '${PAY.pending}'`, c);
});
await test('a client cannot change a payment whose status was never set', async () => {
  await db.exec(`insert into payment_requests (id, client_email, status) values ('${id('0d009')}', 'client@x.test', null)`);
  for (const s of ['verified', 'submitted']) await refused(CLIENT, `update payment_requests set status = '${s}' where id = '${id('0d009')}'`);
});
await test('no outsider can add a payment that is already paid, owned by themselves or not', async () => {
  for (const u of OUTSIDERS) for (const own of ['null', `'${u}'`]) for (const s of ['verified', 'paid', 'partial'])
    await refused(u, pay({ client_email: `'${MAIL[u]}'`, client_uid: `'${u}'`, status: `'${s}'`, owner_id: own, amount_paid: '500', construction_project_id: `'${CP}'` }));
});
await test('a submitted payment cannot arrive with money or office fields already filled in', async () => {
  for (const o of [{ amount_paid: '500' }, { carryover: '5' }, { verified_at: 'now()' }, { verified_by: "'x'" }, { approved_partial_amount: '1' },
    { payment_method: "'cash'" }, { source: "'manual_payment'" }, { proof_url: "'https://x.test/a.jpg'" }, { invoice_snapshot: "'{}'" },
    { owner_id: `'${CLIENT}'` }, { owner_id: `'${WORKER}'` }, { construction_project_id: `'${CP2}'` }, { client_email: "'other@x.test'" }, { client_uid: `'${OTHER}'` }])
    await refused(CLIENT, pay(o), JSON.stringify(o));
});
await test('nobody outside the office can delete a payment', async () => {
  for (const u of OUTSIDERS) await refused(u, `delete from payment_requests`);
});

// ── 2. What the client portal really does still works ───────────────
await test('portal: ask for a partial payment', async () => {
  const r = await saved(CLIENT, `update payment_requests set status = 'partial_pending', requested_partial_amount = 300, partial_reason = 'x', partial_requested_at = now() where id = '${PAY.pending}'`,
    `select status s, requested_partial_amount a from payment_requests where id = '${PAY.pending}'`);
  eq([r.s, Number(r.a)], ['partial_pending', 300]);
});
await test('portal: cancel the partial request', () =>
  saved(CLIENT, `update payment_requests set status = 'pending', requested_partial_amount = null, partial_reason = null, partial_requested_at = null where id = '${PAY.partial}'`));
await test('portal: submit a receipt (new, after a partial approval, and after a rejection)', async () => {
  for (const p of [PAY.pending, PAY.approved, PAY.rejected])
    await saved(CLIENT, `update payment_requests set status = 'submitted', proof_base64 = 'data:', reference_number = 'R1', paid_amount = 900, partial_reason = null, submitted_at = now() where id = '${p}'`);
});
await test('portal: a client starts a payment (cost plus, and construction)', async () => {
  for (const own of ['null', `'${OWNER}'`]) await saved(CLIENT, pay({ owner_id: own, kind: "'cost_plus'", paid_amount: '500', reference_number: "'R'", proof_base64: "'data:'", submitted_at: 'now()', verified_at: 'null' }));
  await saved(CLIENT, pay({ kind: "'construction'", source: "'self_payment'", construction_project_id: `'${CP}'`, week_ending_date: "'2026-12-24'",
    total_amount: '500', paid_amount: '500', amount_paid: '0', carryover: '0', reference_number: "'R'" }));
});
await test('portal: a partner starts a payment on the project they are named on', () =>
  saved(PARTNER, pay({ client_email: "'partner@x.test'", client_uid: `'${PARTNER}'`, kind: "'construction'", source: "'self_payment'", construction_project_id: `'${CP}'`, amount_paid: '0' })));
await test('the fields the portal sends are exactly inside the list 0150 allows', () => {
  const snake = (k) => k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
  const src = read('js/client-payment.js');
  const sent = new Set();
  let n = 0;
  for (const m of src.matchAll(/collection\('paymentRequests'\)\.doc\([^)]*\)\.update\(\{([\s\S]*?)\n\s*\}\)/g)) {
    n++;
    for (const line of m[1].split('\n')) { const k = line.trim().match(/^([A-Za-z0-9]+)\s*[:,]|^([A-Za-z0-9]+)$/); if (k) sent.add(snake(k[1] || k[2])); }
  }
  eq(n, 3, 'updates found in client-payment.js');
  if (WITHOUT) throw new Error('0150 not loaded');
  const allowed = [...M150.slice(M150.indexOf('v_client constant text[]'), M150.indexOf('];', M150.indexOf('v_client constant text[]'))).matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1]);
  eq([...sent].filter((k) => !allowed.includes(k)), [], 'sent but not allowed');
  eq(allowed.filter((k) => !sent.has(k) && k !== 'updated_at'), [], 'allowed but never sent');
});

// ── 3. The office works as before ───────────────────────────────────
await test('owner accounts and staff verify, reject, add and delete payments', async () => {
  for (const u of [OWNER, OWNER2, STAFF]) {
    await saved(u, `update payment_requests set status = 'verified', amount_paid = 1000, verified_at = now(), verified_by = 'x' where id = '${PAY.pending}'`);
    await saved(u, `update payment_requests set status = 'rejected', rejected_reason = 'x' where id = '${PAY.verified}'`);
    await saved(u, pay({ status: "'verified'", source: "'manual_payment'", amount_paid: '500', client_uid: 'null', payment_method: "'cash'" }));
    await saved(u, `delete from payment_requests where id = '${PAY.pending}'`);
  }
});
const OFFICE = {
  boq_documents: (o) => `insert into boq_documents (owner_id, folder_id, client_email) values ('${o}', '${FOLDER}', 'client@x.test')`,
  boq_templates: (o) => `insert into boq_templates (owner_id) values ('${o}')`,
  categories: (o) => `insert into categories (owner_id, name) values ('${o}', 'x')`,
  expenses: (o) => `insert into expenses (owner_id, project_id) values ('${o}', '${PERIOD}')`,
  folders: (o) => `insert into folders (owner_id, name, client_email) values ('${o}', 'x', 'client@x.test')`,
  invoices: (o) => `insert into invoices (owner_id, client_email) values ('${o}', 'client@x.test')`,
  labor_invoices: (o) => `insert into labor_invoices (owner_id) values ('${o}')`,
  overhead_expenses: (o) => `insert into overhead_expenses (owner_id) values ('${o}')`,
  payroll: (o) => `insert into payroll (owner_id, project_id) values ('${o}', '${PERIOD}')`,
  pm_categories: (o) => `insert into pm_categories (owner_id, name) values ('${o}', 'x')`,
  projects: (o) => `insert into projects (owner_id, folder_id) values ('${o}', '${FOLDER}')`,
};
for (const t of Object.keys(OFFICE)) await test(`${t}: the owner and staff save; nobody outside the office can`, async () => {
  await saved(OWNER, OFFICE[t](OWNER)); await saved(STAFF, OFFICE[t](OWNER)); await saved(OWNER2, OFFICE[t](OWNER2));
  for (const u of OUTSIDERS) { await refused(u, OFFICE[t](u)); await refused(u, OFFICE[t](OWNER)); }
});
await test('the BOQ, project and invoice the client is shown can be read by them, not changed', async () => {
  for (const [t, i] of [['boq_documents', BOQ], ['folders', FOLDER], ['invoices', INV], ['projects', PERIOD]]) {
    await as(CLIENT); eq((await db.query(`select count(*)::int n from ${t} where id = '${i}'`)).rows[0].n, 1, t + ' readable'); await as(null);
    await refused(CLIENT, `update ${t} set owner_id = '${CLIENT}' where id = '${i}'`);
    await refused(CLIENT, `delete from ${t} where id = '${i}'`);
  }
});
await test('invoice lines: the client reads their own and cannot add, change or delete one; the office can', async () => {
  await as(CLIENT); eq((await db.query('select count(*)::int n from invoice_items')).rows[0].n, 1);
  await as(OTHER); eq((await db.query('select count(*)::int n from invoice_items')).rows[0].n, 0); await as(null);
  for (const u of OUTSIDERS) {
    await refused(u, `delete from invoice_items where id = '${ITEM}'`);
    await refused(u, `update invoice_items set position = 9 where id = '${ITEM}'`);
    await refused(u, `insert into invoice_items (invoice_id) values ('${INV}')`);
  }
  for (const u of [OWNER, STAFF]) { await saved(u, `insert into invoice_items (invoice_id) values ('${INV}')`); await saved(u, `delete from invoice_items where id = '${ITEM}'`); }
});
await test('budgets (Fund Allocated): owner accounts only', async () => {
  await saved(OWNER, `insert into project_budgets (project_id, owner_id, monthly_budget) values ('${PERIOD2}', '${OWNER}', 5)`);
  await saved(OWNER, `insert into folder_budgets (folder_id, owner_id) values ('${FOLDER}', '${OWNER}')`);
  for (const u of [STAFF, ...OUTSIDERS]) {
    await refused(u, `insert into project_budgets (project_id, owner_id, monthly_budget) values ('${PERIOD2}', '${u}', 5)`);
    await refused(u, `insert into folder_budgets (folder_id, owner_id) values ('${FOLDER}', '${u}')`);
  }
  await as(CLIENT); eq((await db.query('select count(*)::int n from project_budgets')).rows[0].n, 1, 'the client still sees their billing'); await as(null);
});
await test('what each account can read has not changed', async () => {
  const seen = async (u, t) => { await as(u); const n = (await db.query(`select count(*)::int n from ${t}`)).rows[0].n; await as(null); return n; };
  eq([await seen(OWNER, 'payment_requests'), await seen(STAFF, 'payment_requests'), await seen(OTHER, 'payment_requests'), await seen(WORKER, 'payment_requests')], [6, 6, 0, 0]);
  eq([await seen(CLIENT, 'payment_requests'), await seen(CLIENT, 'boq_documents'), await seen(STAFF, 'boq_documents'), await seen(OTHER, 'boq_documents')], [6, 1, 1, 0]);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('\n' + failures.map((f) => ' - ' + f).join('\n')); process.exit(1); }
