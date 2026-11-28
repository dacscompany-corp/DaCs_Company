// ════════════════════════════════════════════════════════════════════
// WORK READINESS (0124) — SERVER TESTS ON PGLITE
//   node supabase/tests/wr_readiness.pglite.mjs
//
// Runs migrations 0085 … 0109 and 0124 VERBATIM on PGlite (PostgreSQL in
// memory), over the 2C suite's tables and helpers. Nothing here talks to the
// live database.
// ════════════════════════════════════════════════════════════════════
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prBase, fnText, CATALOG_0085 } from './pr_base.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.DACS_ROOT || path.join(HERE, '..', '..');
const read = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const mig = (f) => read(path.join(ROOT, 'supabase/migrations', f));
const M02 = mig('0002_rls.sql');
const M94 = mig('0094_workmate_work_plan_office.sql');
const M96 = mig('0096_purchase_recording.sql');
const M97 = mig('0097_purchasing_office.sql');
const M98 = mig('0098_pm_profit_sharing.sql');
const M101 = mig('0101_purchasing_phone.sql');
const M102 = mig('0102_purchase_payments.sql');
const M103 = mig('0103_buyer_return_photo.sql');
const M90 = mig('0090_workmate_item_history.sql');
const M104 = mig('0104_stock.sql');
const M105 = mig('0105_stock_cost_moves.sql');
const M106 = mig('0106_workmate_phone_stock.sql');
const M107 = mig('0107_tools.sql');
const M108 = mig('0108_tools_crew_numbers.sql');
const M109 = mig('0109_reconciliation.sql');
const M113 = mig('0113_linked_labor.sql');
const M124 = mig('0124_work_readiness.sql');
const M85 = mig('0085_workmate_requests.sql');
const M51 = mig('0051_attendance_worker_owner.sql');
const REQUESTS_0085 = `
create table pr_teams (id uuid primary key default gen_random_uuid(), owner_id uuid not null references profiles(id),
  name text not null, active boolean not null default true, created_at timestamptz not null default now());
create table pr_team_members (id uuid primary key default gen_random_uuid(), owner_id uuid not null references profiles(id),
  team_id uuid not null references pr_teams(id), worker_id uuid not null references profiles(id), is_leader boolean not null default false,
  added_at timestamptz not null default now(), removed_at timestamptz);
create table pr_photos (id uuid primary key default gen_random_uuid(), owner_id uuid not null references profiles(id),
  request_id uuid not null references pr_requests(id), line_id uuid references pr_lines(id), storage_path text not null unique,
  uploaded_by uuid not null references profiles(id), created_at timestamptz not null default now());
${fnText(M85, 'pr_is_requester')}
${fnText(M85, 'pr_is_current_leader')}
${fnText(M51, 'attendance_data_owner')}
`;

// Minimal stand-ins for the BOQ and labor-contract tables (0001 / 0113).
const WR_TABLES = `
create table boq_documents (id uuid primary key default gen_random_uuid(), owner_id uuid not null, folder_id uuid references folders(id) on delete cascade,
  cost_items jsonb default '[]'::jsonb, created_at timestamptz default now());
create table labor_contracts (id uuid primary key default gen_random_uuid(), owner_id uuid not null, folder_id uuid references folders(id) on delete cascade,
  worker_id uuid, scope text, works jsonb not null default '[]'::jsonb, ended_at timestamptz);
`;

const BASE = `
create role anon; create role authenticated; create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql stable as
  $$ select coalesce(nullif(current_setting('test.uid', true), ''),
                     nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub')::uuid $$;
create table profiles (id uuid primary key, role text, owner_id uuid, status text, allowed_modules jsonb);
create table folders (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, name text not null,
  parent_folder_id uuid references folders(id) on delete cascade, completed_at timestamptz,
  created_at timestamptz default now(), updated_at timestamptz default now());
create table projects (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, folder_id uuid references folders(id) on delete cascade,
  month text, year int, funding_type text, billing_number int,
  created_at timestamptz default now(), updated_at timestamptz default now());
create table project_budgets (project_id uuid primary key references projects(id) on delete cascade, owner_id uuid not null,
  monthly_budget numeric not null default 0);
create table expenses (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, project_id uuid references projects(id) on delete cascade,
  expense_name text, category text, quantity numeric, amount numeric, date_time text, notes text, payment_method text,
  po_image_url text, delivery_receipt_url text, supplier_invoice_url text, payment_receipt_url text,
  in_inventory boolean default false, cover_expense boolean default false,
  split_group text, split_index int, split_total int, client_submission_id uuid,
  created_at timestamptz default now(), updated_at timestamptz default now());
create table payroll (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, project_id uuid references projects(id) on delete cascade,
  total_salary numeric, cover_expense boolean default false);
create table inventory (
  id uuid primary key default gen_random_uuid(), legacy_id text unique, owner_id uuid, item_name text, unit text,
  current_stock numeric, min_stock numeric, notes text, last_updated timestamptz, last_adjusted_by uuid,
  created_at timestamptz default now());
${fnText(M02, 'auth_role')}
${fnText(M02, 'is_owner')}
${fnText(M02, 'is_staff')}
${fnText(M02, 'data_owner_id')}
${fnText(M02, 'can_access')}
${fnText(M94, 'pr_is_office')}
`;

const OWNER = '00000000-0000-0000-0000-00000000000a';
const STAFF = '00000000-0000-0000-0000-00000000000b';   // Expenses, no Buyer switch
const BUYER = '00000000-0000-0000-0000-000000000011';
const BUYER2 = '00000000-0000-0000-0000-000000000012';
const WORKER = '00000000-0000-0000-0000-00000000000c';
const LEADER = '00000000-0000-0000-0000-000000000015';
const OTHER = '00000000-0000-0000-0000-00000000000d';    // another company's owner
const PMOWNER = '00000000-0000-0000-0000-000000000013';  // owner-role account focused on PM
const EXPOWNER = '00000000-0000-0000-0000-000000000014'; // owner-role account with PM + Expenses (own scope)
const PMSTAFF = '00000000-0000-0000-0000-000000000018';  // staff focused on PM only
let opSeq = 0;
const op = () => '40000000-0000-0000-0000-' + String(++opSeq).padStart(12, '0');

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function assert(c, m) { if (!c) throw new Error(m); }
function eq(a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || 'not equal') + ': ' + JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }
const num = (x) => Number(x);
function phDate(days = 0) {
  return new Date(Date.now() + 8 * 3600e3 + days * 86400e3).toISOString().slice(0, 10);
}
const TODAY = phDate();

async function fresh(opts = {}) {
  const db = new PGlite();
  await db.exec(BASE);
  await db.exec(M96);
  await db.exec(prBase(ROOT));
  await db.exec(CATALOG_0085);
  await db.exec(fnText(M90, 'pr_clean_aliases'));   // 0092's catalogue save calls it
  await db.exec(M97);
  await db.exec(M101);
  await db.exec(fnText(M98, 'pm_main_owner_id'));
  await db.exec(M102);
  await db.exec(M103);
  await db.exec(M104);
  await db.exec(M105);
  await db.exec(REQUESTS_0085);
  await db.exec(M106);
  await db.exec(M107);
  await db.exec(M108);
  await db.exec(M109);
  await db.exec(WR_TABLES);
  await db.exec(fnText(M113, 'll_num'));
  await db.exec(fnText(M113, 'll_truthy'));
  await db.exec(M124);
  await db.exec(`insert into profiles (id, role, owner_id, status, allowed_modules, email, display_name) values
    ('${OWNER}', 'owner', null, 'active', null, 'admin@dacs.test', null),
    ('${STAFF}', 'staff', '${OWNER}', 'active', null, 'staff@dacs.test', 'Ana'),
    ('${BUYER}', 'staff', '${OWNER}', 'active', null, 'juan@dacs.test', 'Juan'),
    ('${BUYER2}', 'staff', '${OWNER}', 'active', null, 'pedro@dacs.test', 'Pedro'),
    ('${WORKER}', 'worker', '${OWNER}', 'active', null, null, 'Mark'),
    ('${LEADER}', 'teamLeader', '${OWNER}', 'active', null, null, 'Lito'),
    ('${OTHER}', 'owner', null, 'active', null, 'other@x.test', null),
    ('${PMOWNER}', 'owner', '${OWNER}', 'active', '["pm"]'::jsonb, 'admin-pm@dacs.test', null),
    ('${EXPOWNER}', 'owner', '${OWNER}', 'active', '["pm", "expenses"]'::jsonb, 'admin-exp@dacs.test', null),
    ('${PMSTAFF}', 'staff', '${OWNER}', 'active', '["pm"]'::jsonb, 'pmstaff@dacs.test', 'Pia');`);
  return db;
}
async function as(db, uid) { await db.exec(`select set_config('test.uid', '${uid}', false)`); }
async function one(db, sql, params = []) { return (await db.query(sql, params)).rows[0]; }
async function all(db, sql, params = []) { return (await db.query(sql, params)).rows; }
async function code(promise) {
  try { await promise; return 'no error'; } catch (e) { return e.message; }
}
async function refused(promise, want, m) {
  const got = await code(promise);
  assert(got.includes(want), (m || 'refused') + ': expected ' + want + ', got ' + got);
}


async function folder(db, name, opts = {}) {
  return (await one(db, `insert into folders (owner_id, name, parent_folder_id, completed_at) values ($1, $2, $3, $4) returning id`,
    [opts.owner || OWNER, name, opts.parent || null, opts.completed ? new Date().toISOString() : null])).id;
}
// A request line for a project (Main Contract or work), one portion of NOW's batch.
async function request(db, folderId, opts = {}) {
  const batch = (await one(db, `select pr_batch_for($1, now()) b`, [OWNER])).b;
  const req = (await one(db, `insert into pr_requests (owner_id, requester_id, folder_id, work_folder_id)
                               values ($1, $2, $3, $4) returning id`, [OWNER, WORKER, opts.project || folderId, folderId])).id;
  const line = (await one(db, `insert into pr_lines (owner_id, request_id, description, unit, catalog_item_id)
                                values ($1, $2, $3, $4, $5) returning id`,
    [OWNER, req, opts.description || 'Cement', opts.unit || 'bag', opts.item || null])).id;
  const portion = (await one(db, `insert into pr_line_portions (owner_id, line_id, batch_id, quantity) values ($1, $2, $3, $4) returning id`,
    [OWNER, line, batch, opts.quantity ?? 10])).id;
  return { req, line, portion, batch };
}

// ── Work Readiness helpers ───────────────────────────────────────────
const lineItem = (sid) => ({ id: sid, label: sid, qty: 10, materialRate: 100, laborRate: 100, percentCompletion: 0 });
const boqItems = (subs) => [{ id: 'c-arch', label: 'II · ARCHITECTURAL WORKS', divisionNo: 'II',
  subItems: subs.map(([id, label]) => ({ id, label, lineItems: [lineItem(id)] })) }];
async function setBoq(db, f, items) {
  await db.query(`delete from boq_documents where folder_id = $1`, [f]);
  await db.query(`insert into boq_documents (owner_id, folder_id, cost_items) values ($1, $2, $3::jsonb)`, [OWNER, f, JSON.stringify(items)]);
}
const lineState = async (db, id) => (await one(db, `select wr_line_state($1) s`, [id])).s;
const boqScopes = (db, f) => all(db, `select * from wr_boq_scopes($1)`, [f]);
const enable = (db, f) => db.query(`insert into wr_folders (work_folder_id, owner_id, enabled) values ($1, $2, true)
                                    on conflict (work_folder_id) do update set enabled = true`, [f, OWNER]);
async function seedScope(db, f, sid, label, state = 'not_started') {
  await db.query(`insert into wr_scopes (owner_id, work_folder_id, sub_item_id, label, state) values ($1, $2, $3, $4, $5)
                  on conflict (work_folder_id, sub_item_id) do update set state = excluded.state`, [OWNER, f, sid, label, state]);
}
async function tag(db, lineId, f, sid) {
  await db.query(`insert into wr_line_scopes (line_id, owner_id, work_folder_id, sub_item_id, source) values ($1, $2, $3, $4, 'office')
                  on conflict (line_id) do update set sub_item_id = excluded.sub_item_id`, [lineId, OWNER, f, sid]);
}

const db = await fresh();
const Pj = await folder(db, 'Project P');
const AW = await folder(db, 'Additional Works', { parent: Pj });
const Q = await folder(db, 'Project Q');   // enabled, no BOQ
await setBoq(db, Pj, boqItems([['s-ceil', 'Ceiling Works'], ['s-wall', 'Wall Works']]));
await setBoq(db, AW, boqItems([['s-aw', 'Aw Works']]));
const lineOff = (await request(db, Pj)).line;
const toolLine = (await request(db, Pj)).line;
await db.query(`update pr_lines set kind = 'tool' where id = $1`, [toolLine]);
const lineNoBoq = (await request(db, Q)).line;
const untagged = (await request(db, Pj)).line;
const ceilLine = (await request(db, Pj)).line;
const wallLine = (await request(db, Pj)).line;

const W = {};
W[1] = await lineState(db, lineOff);           // the folder is off: no wr_folders row
await enable(db, Pj); await enable(db, Q);
W[2] = await lineState(db, toolLine);
W[3] = await lineState(db, lineNoBoq);
W[4] = await lineState(db, untagged);
await seedScope(db, Pj, 's-ceil', 'Ceiling Works'); await seedScope(db, Pj, 's-wall', 'Wall Works');
await tag(db, ceilLine, Pj, 's-ceil'); await tag(db, wallLine, Pj, 's-wall');
W[5] = await lineState(db, ceilLine);
await seedScope(db, Pj, 's-ceil', 'Ceiling Works', 'started');
const W5after = await lineState(db, ceilLine);
await setBoq(db, Pj, boqItems([['s-ceil', 'Ceiling Works']]));   // s-wall leaves the BOQ
W[6] = await lineState(db, wallLine);

await test('W1 folder off → Can buy now', () => assert(W[1].state === 'now' && W[1].why === 'off', JSON.stringify(W[1])));
await test('W2 a tool is never on hold', () => assert(W[2].why === 'tool' && W[2].state === 'now', JSON.stringify(W[2])));
await test('W3 enabled folder without a BOQ → Can buy now', () => assert(W[3].why === 'no_boq' && W[3].state === 'now', JSON.stringify(W[3])));
await test('W4 untagged line → Needs a scope', () => assert(W[4].state === 'hold' && W[4].why === 'needs_scope', JSON.stringify(W[4])));
await test('W5 started scope → Can buy now', () => assert(W[5].why === 'not_started' && W[5].state === 'hold' && W5after.why === 'started' && W5after.state === 'now', JSON.stringify([W[5], W5after])));
await test('W6 sub-item removed from BOQ → Scope no longer in the BOQ', () => assert(W[6].why === 'gone' && W[6].scope_name === 'Wall Works', JSON.stringify(W[6])));
await test('W7 Additional Works reads only its own BOQ', async () => {
  const a = await boqScopes(db, AW), p = await boqScopes(db, Pj);
  assert(a.length === 1 && a.every(s => s.sub_item_id === 's-aw') && !p.some(s => s.sub_item_id === 's-aw'), 'AW/P scopes crossed');
});

await test('W8 pct is per sub-item (0-100, null when nothing is rated)', async () => {
  await setBoq(db, Q, [{ id: 'c1', label: 'C', divisionNo: 'I', subItems: [
    { id: 'a', label: 'A', lineItems: [{ qty: 1, materialRate: 100, laborRate: 100, percentCompletion: 50 }, { qty: 1, materialRate: 300, laborRate: 100, percentCompletion: 100 }] },
    { id: 'b', label: 'B', lineItems: [] }] }]);
  const r = await boqScopes(db, Q);
  assert(num(r[0].pct) === 83.3333 && r[1].pct === null, JSON.stringify(r.map(x => x.pct)));
});
await test('W9 every wr_ table: RLS on, no policies, nothing for anon/authenticated', async () => {
  for (const t of ['wr_folders', 'wr_scopes', 'wr_scope_events', 'wr_assignments', 'wr_contract_scopes', 'wr_line_scopes', 'wr_line_scope_events', 'wr_early_buys', 'wr_ops']) {
    const r = await one(db, `select relrowsecurity rls, (select count(*) from pg_policies where tablename = $1) n,
      has_table_privilege('authenticated', $1, 'select') a, has_table_privilege('anon', $1, 'select') b from pg_class where relname = $1`, [t]);
    eq([t, r.rls, num(r.n), r.a, r.b], [t, true, 0, false, false]);
  }
  for (const f of ['wr_boq_scopes(uuid)', 'wr_has_boq(uuid)', 'wr_on(uuid)', 'wr_line_state(uuid)']) {
    eq([f, (await one(db, `select has_function_privilege('authenticated', $1, 'execute') x`, [f])).x], [f, false]);
  }
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) { console.log('\nFAILURES:\n  ' + failures.join('\n  ')); process.exit(1); }
