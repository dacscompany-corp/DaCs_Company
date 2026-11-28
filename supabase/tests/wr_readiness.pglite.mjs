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
  worker_id uuid, worker_name text, scope text, works jsonb not null default '[]'::jsonb, ended_at timestamptz);
alter table profiles add column if not exists position text;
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
  const req = (await one(db, `insert into pr_requests (owner_id, requester_id, folder_id, work_folder_id, team_id)
                               values ($1, $2, $3, $4, $5) returning id`, [OWNER, opts.requester || WORKER, opts.project || folderId, folderId, opts.team || null])).id;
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

// ════ Task 2: automatic pick, setup, preview, turn on / off (W10 …) ════
const J = (o) => JSON.stringify(o);
const asOwner = () => as(db, OWNER);

// (carried a) the three wr_line_state branches Task 1 left untested (Q is enabled, has a BOQ 'a'/'b', no wr_scopes rows)
const qPick = (await request(db, Q)).line, qNeeds = (await request(db, Q)).line, qNoScope = (await request(db, Q)).line;
await db.query(`insert into wr_line_scopes (line_id, owner_id, work_folder_id, sub_item_id, pick_from, source) values
  ($1, $4, $5, null, '{a,b}', 'none'), ($2, $4, $5, null, '{}', 'none'), ($3, $4, $5, 'a', '{}', 'office')
  on conflict (line_id) do update set sub_item_id = excluded.sub_item_id, pick_from = excluded.pick_from, source = excluded.source`, [qPick, qNeeds, qNoScope, OWNER, Q]);
await test('W20 (carried) direct row, no scope, with a pick list → pick_scope', async () => assert((await lineState(db, qPick)).why === 'pick_scope', 'pick_scope'));
await test('W21 (carried) direct row, no scope, empty list → needs_scope', async () => assert((await lineState(db, qNeeds)).why === 'needs_scope', 'needs_scope'));
await test('W22 (carried) tagged scope with no wr_scopes row → not_started', async () => {
  const s = await lineState(db, qNoScope);
  assert(s.state === 'hold' && s.why === 'not_started' && s.scope_name === 'A', J(s));
});

// (carried b) a BOQ repeating a sub_item_id returns one row, the first in BOQ order
const Dup = await folder(db, 'Project Dup');
await setBoq(db, Dup, [
  { id: 'c1', label: 'C1', divisionNo: 'I', subItems: [{ id: 's1', label: 'First', lineItems: [] }, { id: 's2', label: 'Two', lineItems: [] }] },
  { id: 'c2', label: 'C2', divisionNo: 'II', subItems: [{ id: 's1', label: 'Second', lineItems: [] }, { id: 's3', label: 'Three', lineItems: [] }] }]);
await test('W23 (carried) a repeated sub_item_id gives ONE row, the first in BOQ order', async () => {
  eq((await boqScopes(db, Dup)).map(x => x.sub_item_id + ':' + x.sub_label), ['s1:First', 's2:Two', 's3:Three']);
});

// Fixture project R: four scopes, a labor contract, requesters with different positions
const R = await folder(db, 'Project R');
const R2 = await folder(db, 'Project R2');
const NB = await folder(db, 'Project NoBoq');
await setBoq(db, R, [
  { id: 'c-a', label: 'A', divisionNo: 'I', subItems: [['s-ceil', 'Ceiling'], ['s-wall', 'Walls']].map(([id, label]) => ({ id, label, lineItems: [lineItem(id)] })) },
  { id: 'c-b', label: 'B', divisionNo: 'II', subItems: [['s-floor', 'Floors'], ['s-roof', 'Roof']].map(([id, label]) => ({ id, label, lineItems: [lineItem(id)] })) }]);
// Ruling D: boq_documents is snapshotted here, at the start of the new checks, and compared at the end.
const boqRows = async () => J(await all(db, `select id, owner_id, folder_id, cost_items, created_at from boq_documents order by id`));
const boqSnap = await boqRows();

await db.query(`update profiles set position = ' Carpenter ' where id = $1`, [WORKER]);
await db.query(`update profiles set position = 'Mason' where id = $1`, [LEADER]);
await db.query(`update profiles set position = 'Plumber' where id = $1`, [BUYER]);
await db.query(`update profiles set position = 'Electrician' where id = $1`, [STAFF]);
const TA = (await one(db, `insert into pr_teams (owner_id, name) values ($1, 'Team A') returning id`, [OWNER])).id;
const TB = (await one(db, `insert into pr_teams (owner_id, name) values ($1, 'Team B') returning id`, [OWNER])).id;
const lcIns = async (folderId, worker, name, ended) => (await one(db,
  `insert into labor_contracts (owner_id, folder_id, worker_id, worker_name, works, ended_at) values ($1, $2, $3, $4, '[]', $5) returning id`,
  [OWNER, folderId, worker, name, ended ? new Date().toISOString() : null])).id;
const LC = await lcIns(R, WORKER, 'Mark'), LC2 = await lcIns(R2, WORKER, 'Mark'), LCEND = await lcIns(R, LEADER, 'Lito', true);

const lByContract = (await request(db, R, { requester: WORKER, team: TB })).line;   // contract, team and position all fit
const lByTeam = (await request(db, R, { requester: LEADER, team: TA })).line;       // ended contract ignored; team beats position
const lByPosition = (await request(db, R, { requester: BUYER })).line;
const lTwo = (await request(db, R, { requester: STAFF })).line;
const lNone = (await request(db, R, { requester: BUYER2 })).line;
const lTool = (await request(db, R, { requester: WORKER })).line;
await db.query(`update pr_lines set kind = 'tool' where id = $1`, [lTool]);

const SETUP = {
  assign: [{ sub_item_id: 's-wall', team_id: TA }, { sub_item_id: 's-floor', position: 'carpenter' }, { sub_item_id: 's-roof', position: ' Plumber ' },
           { sub_item_id: 's-roof', position: 'mason' }, { sub_item_id: 's-wall', position: 'electrician' }, { sub_item_id: 's-floor', position: 'Electrician' },
           { sub_item_id: 's-floor', team_id: TB }],
  contracts: [{ labor_contract_id: LC, work_name: '', sub_item_id: 's-ceil' }, { labor_contract_id: LCEND, work_name: '', sub_item_id: 's-wall' }],
  started: ['s-ceil'] };
const tagOf = (id) => one(db, `select sub_item_id, source, pick_from from wr_line_scopes where line_id = $1`, [id]);
const counts = (x) => ({ now: x.now, hold: x.hold, needs: x.needs });
const dump = async () => J([await all(db, `select * from wr_assignments order by id`), await all(db, `select * from wr_contract_scopes order by id`),
  await all(db, `select * from wr_scopes order by work_folder_id, sub_item_id`), await all(db, `select * from wr_folders order by work_folder_id`),
  await all(db, `select * from wr_line_scopes order by line_id`), await all(db, `select count(*) n from wr_ops`)]);
const turnOn = (uid, opId, f, setup) => (async () => { await as(db, uid); return (await one(db, `select wr_turn_on($1, $2, $3::jsonb) r`, [opId, f, J(setup)])).r; })();

await asOwner();
const before = await dump();
const preview = (await one(db, `select wr_setup_preview($1, $2::jsonb) r`, [R, J(SETUP)])).r;
await test('W24 preview counts as if saved and writes nothing', async () => {
  eq(counts(preview), { now: 1, hold: 2, needs: 2 });
  assert(before === await dump(), 'preview changed a row');
});
const setupBefore = (await one(db, `select wr_setup($1) r`, [R])).r;
await test('W25 wr_setup: folder, scopes in BOQ order, teams, positions, contracts, enabled', () => {
  assert(setupBefore.enabled === false && setupBefore.folder.name === 'Project R' && setupBefore.folder.is_main === true, J(setupBefore.folder));
  eq(setupBefore.scopes.map(s => s.sub_item_id), ['s-ceil', 's-wall', 's-floor', 's-roof']);
  assert(setupBefore.scopes[0].cost_label === 'A' && setupBefore.scopes[0].division_no === 'I' && setupBefore.scopes[0].started === false, J(setupBefore.scopes[0]));
  assert(setupBefore.teams.length === 2 && setupBefore.teams.some(t => t.id === TA && t.name === 'Team A'), J(setupBefore.teams));
  eq([...setupBefore.positions].sort(), ['Carpenter', 'Mason']);   // workers and team leaders only: staff positions are not offered
  assert(setupBefore.contracts.length === 2 && setupBefore.contracts.some(c => c.id === LC && c.worker_name === 'Mark'), J(setupBefore.contracts));
});

const onOp = op();
const turned = await turnOn(OWNER, onOp, R, SETUP);
await test('W15 (plan W13) preview equals Turn on counts', () => eq(counts(turned), counts(preview)));
await test('W10 (plan W8) contract link wins over team and position', async () => {
  const g = await tagOf(lByContract);
  assert(g.sub_item_id === 's-ceil' && g.source === 'contract', J(g));
  assert((await lineState(db, lByContract)).state === 'now', 'a started scope');
});
await test('W11 (plan W9) team, then position (ended contract ignored; position trimmed, case-insensitive)', async () => {
  const a = await tagOf(lByTeam), b = await tagOf(lByPosition);
  assert(a.sub_item_id === 's-wall' && a.source === 'team', J(a));
  assert(b.sub_item_id === 's-roof' && b.source === 'position', J(b));
});
await test('W12 (plan W10) several fits → Pick a scope, candidates kept', async () => {
  const g = await tagOf(lTwo);
  assert((await lineState(db, lTwo)).why === 'pick_scope' && g.sub_item_id === null && g.source === 'none', J(g));
  eq([...g.pick_from].sort(), ['s-floor', 's-wall']);
});
await test('W13 (plan W11) no fit → Needs a scope', async () => {
  const g = await tagOf(lNone);
  assert((await lineState(db, lNone)).why === 'needs_scope' && g.source === 'none' && g.pick_from.length === 0, J(g));
});
await test('W26 a tool line is never tagged or held', async () => {
  assert(!(await tagOf(lTool)), 'tool tagged');
  assert((await lineState(db, lTool)).why === 'tool', 'tool state');
});
await test('W27 setup saved: every BOQ sub-item has a scope, only the listed one started, events via setup', async () => {
  const s = await all(db, `select sub_item_id, state, label, cost_item_id from wr_scopes where work_folder_id = $1 order by sub_item_id`, [R]);
  eq(s.map(x => x.sub_item_id + ':' + x.state), ['s-ceil:started', 's-floor:not_started', 's-roof:not_started', 's-wall:not_started']);
  assert(s.every(x => x.label && x.cost_item_id), 'labels / cost items');
  const e = await all(db, `select sub_item_id, from_state, to_state, via from wr_scope_events where work_folder_id = $1`, [R]);
  eq(e.map(x => [x.sub_item_id, x.from_state, x.to_state, x.via]), [['s-ceil', 'not_started', 'started', 'setup']]);
  const f = await one(db, `select enabled, turned_on_by from wr_folders where work_folder_id = $1`, [R]);
  assert(f.enabled === true && f.turned_on_by === OWNER, J(f));
  assert(num((await one(db, `select count(*) n from wr_line_scope_events`)).n) >= 5, 'line events');
});
const newLine = (await request(db, R, { requester: WORKER })).line;
await test('W14 (plan W12) a line sent after Turn on is picked by the trigger', async () => {
  const g = await tagOf(newLine);
  assert(g && g.sub_item_id === 's-ceil' && g.source === 'contract', J(g));
});
await test('W28 the same op id returns the first answer and writes nothing', async () => {
  const x = await turnOn(OWNER, onOp, R, { assign: [], contracts: [], started: [] });
  eq(x, turned);
  assert(num((await one(db, `select count(*) n from wr_assignments where work_folder_id = $1`, [R])).n) === 7, 'replayed op rewrote the setup');
});
await test('W29 autopick never overwrites a contract/team/position/picked/office tag', async () => {
  await db.query(`update wr_line_scopes set sub_item_id = 's-floor', source = 'office' where line_id = $1`, [lByTeam]);
  await db.query(`select wr_autopick($1, null)`, [lByTeam]);
  const g = await tagOf(lByTeam);
  assert(g.sub_item_id === 's-floor' && g.source === 'office', J(g));
  await db.query(`update wr_line_scopes set sub_item_id = 's-wall', source = 'team' where line_id = $1`, [lByTeam]);
});

await db.query(`update profiles set position = 'Welder' where id = $1`, [BUYER2]);
const SETUP2 = { ...SETUP, assign: [...SETUP.assign, { sub_item_id: 's-floor', position: 'welder' }] };
const oldTags = J([await tagOf(lByContract), await tagOf(lByTeam), await tagOf(lByPosition)]);
const edited = await turnOn(OWNER, op(), R, SETUP2);
await test('W30 edited setup (Turn on while on): a none line is picked, real tags stay', async () => {
  const g = await tagOf(lNone);
  assert(g.sub_item_id === 's-floor' && g.source === 'position', J(g));
  eq(J([await tagOf(lByContract), await tagOf(lByTeam), await tagOf(lByPosition)]), oldTags);
  eq(counts(edited), { now: 2, hold: 3, needs: 1 });
});

await asOwner();
await db.query(`select wr_turn_off($1, $2)`, [op(), R]);
await test('W16 (plan W14) off → everything Can buy now, rows kept', async () => {
  const ids = (await all(db, `select pl.id from pr_lines pl join pr_requests r on r.id = pl.request_id where r.work_folder_id = $1`, [R])).map(x => x.id);
  for (const id of ids) assert((await lineState(db, id)).state === 'now', 'line ' + id + ' on hold');
  const f = await one(db, `select enabled, turned_off_by from wr_folders where work_folder_id = $1`, [R]);
  assert(f.enabled === false && f.turned_off_by === OWNER, J(f));
  assert(num((await one(db, `select count(*) n from wr_assignments where work_folder_id = $1`, [R])).n) === 8, 'assignments kept');
  assert(num((await one(db, `select count(*) n from wr_line_scopes where work_folder_id = $1`, [R])).n) === 6, 'tags kept');
});
const again = await turnOn(OWNER, op(), R, { assign: SETUP2.assign, contracts: SETUP2.contracts, started: [] });
await test('W17 (plan W15) on again keeps switches and tags', async () => {
  assert((await one(db, `select state from wr_scopes where work_folder_id = $1 and sub_item_id = 's-ceil'`, [R])).state === 'started', 'ceil un-started');
  const g = await tagOf(lByContract);
  assert(g.sub_item_id === 's-ceil' && g.source === 'contract', J(g));
  eq(counts(again), counts(edited));
});

await test('W18 (plan W16) staff cannot turn it on or off; another company cannot see the folder', async () => {
  await refused(turnOn(STAFF, op(), R, SETUP), 'OWNER_REQUIRED');
  await as(db, STAFF);
  await refused(db.query(`select wr_turn_off($1, $2)`, [op(), R]), 'OWNER_REQUIRED');
  await refused(turnOn(OTHER, op(), R, SETUP), 'FOLDER_NOT_FOUND');
  await as(db, WORKER);
  await refused(db.query(`select wr_setup($1)`, [R]), 'NOT_OFFICE');
});
await test('W31 bad setups are refused whole: BAD_SCOPE, BAD_SETUP, NO_BOQ', async () => {
  const snap = await dump();
  await refused(turnOn(OWNER, op(), R, { ...SETUP, started: ['s-nope'] }), 'BAD_SCOPE');
  await refused(turnOn(OWNER, op(), R, { ...SETUP, assign: [{ sub_item_id: 's-nope', position: 'x' }] }), 'BAD_SCOPE');
  await refused(turnOn(OWNER, op(), R, { ...SETUP, contracts: [{ labor_contract_id: LC, work_name: '', sub_item_id: 's-nope' }] }), 'BAD_SCOPE');
  await refused(turnOn(OWNER, op(), R, { ...SETUP, contracts: [{ labor_contract_id: LC2, work_name: '', sub_item_id: 's-ceil' }] }), 'BAD_SETUP');
  await refused(turnOn(OWNER, op(), R, { ...SETUP, assign: [{ sub_item_id: 's-ceil', team_id: OTHER }] }), 'BAD_SETUP');
  await refused(turnOn(OWNER, op(), NB, SETUP), 'NO_BOQ');
  await asOwner();
  await refused(db.query(`select wr_setup_preview($1, $2::jsonb)`, [NB, J(SETUP)]), 'NO_BOQ');
  assert(snap === await dump(), 'a refused call changed a row');
});
await test('W19 (plan W17) boq_documents byte-identical after setup, switches and tags', async () => eq(await boqRows(), boqSnap));

// ════ Task 3: office switches, tagging and reads (W32 …) ════
// Project S: two cost items. Setup starts only s-a1; lines arrive AFTER Turn on, so the trigger tags them.
const S = await folder(db, 'Project S');
const SAW = await folder(db, 'Aw of S', { parent: S });
await setBoq(db, S, [
  { id: 'ci-arch', label: 'ARCHITECTURAL', divisionNo: 'II', subItems: [['s-a1', 'Ceiling'], ['s-a2', 'Walls'], ['s-a3', 'Floors']].map(([id, label]) => ({ id, label, lineItems: [lineItem(id)] })) },
  { id: 'ci-str', label: 'STRUCTURAL', divisionNo: 'III', subItems: [['s-c1', 'Columns']].map(([id, label]) => ({ id, label, lineItems: [lineItem(id)] })) }]);
await setBoq(db, SAW, boqItems([['s-w1', 'Extra Works']]));
const TS = (await one(db, `insert into pr_teams (owner_id, name) values ($1, 'Team S') returning id`, [OWNER])).id;
await db.query(`insert into pr_team_members (owner_id, team_id, worker_id) values ($1, $2, $3)`, [OWNER, TS, WORKER]);
await db.query(`update profiles set position = 'Tiler' where id = $1`, [WORKER]);
const SETUP_S = { assign: [{ sub_item_id: 's-a3', team_id: TS }], contracts: [], started: ['s-a1'] };
await turnOn(OWNER, op(), S, SETUP_S);
const sTeamLine = (await request(db, S, { requester: WORKER, team: TS })).line;          // team fits s-a3 only
const sNone = (await request(db, S, { requester: BUYER2 })).line;                         // no fit: Needs a scope
const sNone2 = (await request(db, S, { requester: BUYER2, description: 'Sand' })).line;   // no fit
const sTool = (await request(db, S, { requester: BUYER2 })).line;
await db.query(`update pr_lines set kind = 'tool' where id = $1`, [sTool]);
// PGlite's clock counts whole milliseconds: give each history row a strictly later time (PGlite only), so "newest first" is testable.
await db.exec(`create sequence test_wr_tick;
  alter table wr_scope_events alter column created_at set default now() + nextval('test_wr_tick') * interval '1 microsecond';
  alter table wr_line_scope_events alter column created_at set default now() + nextval('test_wr_tick') * interval '1 microsecond';`);
const boqSnap3 = await boqRows();   // S and its Additional Works BOQ are in; nothing below may change a BOQ
const callAs = async (uid, sql, params = []) => { await as(db, uid); return (await one(db, sql, params)).r; };
const sc = (r, id) => r.groups.flatMap(g => g.scopes).find(x => x.sub_item_id === id);
const evCount = async (sid) => num((await one(db, `select count(*) n from wr_scope_events where work_folder_id = $1 and sub_item_id = $2`, [S, sid])).n);
const lastEv = (sid) => one(db, `select * from wr_scope_events where work_folder_id = $1 and sub_item_id = $2 order by created_at desc, id desc limit 1`, [S, sid]);
const srcOf = async (l) => (await one(db, `select source from wr_line_scopes where line_id = $1`, [l])).source;
const lA2 = (await request(db, S, { requester: BUYER2, description: 'Tiles' })).line;
await tag(db, lA2, S, 's-a2');

const setOp = op();
const s32 = await callAs(STAFF, `select wr_set_scope($1, $2, 's-a2', true, '  site ready ') r`, [setOp, S]);
await test('W32 (plan W18) office starts a scope; history logged (office, note); a no-change call writes no event', async () => {
  assert(s32.sub_item_id === 's-a2' && s32.state === 'started' && s32.changed_via === 'office' && s32.changed_by_name === 'Ana', J(s32));
  assert((await lineState(db, lA2)).why === 'started', 'line not Can buy now');
  const e = await lastEv('s-a2');
  assert(e.via === 'office' && e.from_state === 'not_started' && e.to_state === 'started' && e.note === 'site ready' && e.actor_id === STAFF, J(e));
  const n = await evCount('s-a2');
  await callAs(STAFF, `select wr_set_scope($1, $2, 's-a2', true) r`, [op(), S]);
  assert(await evCount('s-a2') === n, 'a no-change call wrote an event');
  eq((await callAs(STAFF, `select wr_set_scope($1, $2, 's-a2', true, '  site ready ') r`, [setOp, S])), s32, 'op replay');
  assert(await evCount('s-a2') === n, 'replay wrote an event');
  const back = await callAs(OWNER, `select wr_set_scope($1, $2, 's-a2', false, 'rain') r`, [op(), S]);
  assert(back.state === 'not_started' && (await lastEv('s-a2')).to_state === 'not_started' && (await lineState(db, lA2)).why === 'not_started', 'switching back');
  await callAs(OWNER, `select wr_set_scope($1, $2, 's-a2', true) r`, [op(), S]);
  await refused(callAs(OWNER, `select wr_set_scope($1, $2, 's-nope', true) r`, [op(), S]), 'BAD_SCOPE');
});
const evBefore = num((await one(db, `select count(*) n from wr_scope_events where work_folder_id = $1`, [S])).n);
const s33 = await callAs(OWNER, `select wr_start_all($1, $2, 'ci-arch') r`, [op(), S]);
await test('W33 (plan W19) Start all starts only the not-started scopes of that cost item, one event each', async () => {
  eq(s33, { started: 1 });   // s-a1 (setup) and s-a2 (above) were already started; s-a3 is the one
  assert((await one(db, `select state from wr_scopes where work_folder_id = $1 and sub_item_id = 's-a3'`, [S])).state === 'started', 's-a3');
  assert((await one(db, `select state from wr_scopes where work_folder_id = $1 and sub_item_id = 's-c1'`, [S])).state === 'not_started', 'other cost item touched');
  assert(num((await one(db, `select count(*) n from wr_scope_events where work_folder_id = $1`, [S])).n) === evBefore + 1, 'one event');
  eq(await callAs(OWNER, `select wr_start_all($1, $2, 'ci-arch') r`, [op(), S]), { started: 0 });
  await refused(callAs(OWNER, `select wr_start_all($1, $2, 'ci-nope') r`, [op(), S]), 'BAD_SCOPE');
});
const s34 = await callAs(STAFF, `select wr_tag_line($1, $2, 's-c1') r`, [op(), sNone]);
await test('W34 (plan W20) office tags a line (source office, event); tools and strangers are refused', async () => {
  assert(s34.why === 'not_started' && s34.sub_item_id === 's-c1' && await srcOf(sNone) === 'office', J(s34));
  const e = await one(db, `select * from wr_line_scope_events where line_id = $1 order by created_at desc, id desc limit 1`, [sNone]);
  assert(e.to_sub_item === 's-c1' && e.source === 'office' && e.actor_id === STAFF, J(e));
  const n = num((await one(db, `select count(*) n from wr_line_scope_events where line_id = $1`, [sNone])).n);
  await callAs(STAFF, `select wr_tag_line($1, $2, 's-c1') r`, [op(), sNone]);
  assert(num((await one(db, `select count(*) n from wr_line_scope_events where line_id = $1`, [sNone])).n) === n, 'a no-change tag wrote an event');
  await refused(callAs(STAFF, `select wr_tag_line($1, $2, 's-w1') r`, [op(), sNone2]), 'BAD_SCOPE');   // another folder's scope
  await refused(callAs(STAFF, `select wr_tag_line($1, $2, 's-a1') r`, [op(), sTool]), 'BAD_LINE');
  await refused(callAs(STAFF, `select wr_tag_line($1, $2, 's-a1') r`, [op(), OWNER]), 'BAD_LINE');
});
await test('W35 (plan W21) workers and other companies cannot use the office functions: OFFICE_REQUIRED', async () => {
  for (const uid of [WORKER, LEADER, OTHER]) {   // OTHER is office, but of another company: this project is not theirs
    await refused(callAs(uid, `select wr_set_scope($1, $2, 's-a2', true) r`, [op(), S]), 'OFFICE_REQUIRED');
    await refused(callAs(uid, `select wr_start_all($1, $2, 'ci-arch') r`, [op(), S]), 'OFFICE_REQUIRED');
    await refused(callAs(uid, `select wr_tag_line($1, $2, 's-a1') r`, [op(), sNone2]), 'OFFICE_REQUIRED');
    await refused(callAs(uid, `select wr_scopes_view($1) r`, [S]), 'OFFICE_REQUIRED');
    await refused(callAs(uid, `select wr_scope_detail($1, 's-a1') r`, [S]), 'OFFICE_REQUIRED');
    await refused(callAs(uid, `select wr_office_folders($1) r`, [S]), 'OFFICE_REQUIRED');
    await refused(callAs(uid, `select wr_line_options($1) r`, [sNone2]), 'OFFICE_REQUIRED');
  }
  for (const uid of [WORKER, LEADER]) {
    await refused(callAs(uid, `select wr_lines_state($1::uuid[]) r`, [[sNone2]]), 'OFFICE_REQUIRED');
    await refused(callAs(uid, `select wr_counts() r`), 'OFFICE_REQUIRED');
  }
  assert(await srcOf(sNone2) !== 'office', 'a refused call tagged');
});
const view = await callAs(STAFF, `select wr_scopes_view($1) r`, [S]);
const openCount = num((await one(db, `select count(*) n from wr_open_lines($1) where still > 0`, [S])).n);
await test('W36 (plan W22) Scopes view counts every open line, orders by BOQ, carries no peso field', async () => {
  assert(view.tiles.now + view.tiles.hold + view.tiles.needs === openCount && openCount >= 4, J(view.tiles) + ' vs ' + openCount);
  // now: lA2 (s-a2 started) + sTeamLine (s-a3 started by Start all); hold: sNone (s-c1); needs: sNone2
  assert(view.tiles.now === 2 && view.tiles.hold === 1 && view.tiles.needs === 1, 'tiles ' + J(view.tiles));
  assert(!/rate|amount|price/i.test(J(view)), 'a peso-looking field: ' + J(view).match(/.{20}(rate|amount|price).{20}/i));
  assert(view.folder.id === S && view.folder.enabled === true && view.folder.has_boq === true, J(view.folder));
  eq(view.groups.map(g => g.cost_item_id), ['ci-arch', 'ci-str']);
  eq(view.groups[0].scopes.map(c => c.sub_item_id), ['s-a1', 's-a2', 's-a3']);
  assert(view.groups[0].label === 'ARCHITECTURAL' && view.groups[0].division_no === 'II', J(view.groups[0]));
  const a3 = sc(view, 's-a3'), c1 = sc(view, 's-c1');
  assert(a3.state === 'started' && a3.teams[0] === 'Team S' && a3.now === 1 && a3.hold === 0 && a3.changed_via === 'office', J(a3));
  assert(c1.state === 'not_started' && c1.hold === 1 && c1.now === 0 && num(c1.pct) === 0, J(c1));
  assert(view.to_tag.length === 1 && view.to_tag[0].line_id === sNone2 && view.to_tag[0].why === 'needs_scope' && view.to_tag[0].requester_name === 'Pedro'
         && num(view.to_tag[0].still_to_buy) === 10 && Array.isArray(view.to_tag[0].pick_from), J(view.to_tag));
  assert(view.bought_early_allowed === false, 'non-buyer staff');
  assert((await callAs(OWNER, `select wr_scopes_view($1) r`, [S])).bought_early_allowed === true, 'owner');
});
await test('W37 scope detail: items, history (newest first), BAD_SCOPE for a scope not in the BOQ', async () => {
  const d = await callAs(STAFF, `select wr_scope_detail($1, 's-a2') r`, [S]);
  assert(d.card.sub_item_id === 's-a2' && d.items.length === 1 && d.items[0].line_id === lA2 && d.items[0].state === 'now' && d.items[0].description === 'Tiles', J(d.items));
  assert(d.history.length === 3 &&d.history[0].to_state === 'started' && d.history[0].via === 'office' && d.history[1].note === 'rain' && d.history[1].actor_name === 'Office', J(d.history));
  assert(!/rate|amount|price/i.test(J(d)), 'peso field');
  await refused(callAs(STAFF, `select wr_scope_detail($1, 's-nope') r`, [S]), 'BAD_SCOPE');
});
// a request of another company is invisible to this company's office
const OTHERFOLDER = await folder(db, 'Other Co Project', { owner: OTHER });
await db.query(`insert into pr_requests (owner_id, requester_id, folder_id, work_folder_id) values ($1, $2, $3, $3)`, [OTHER, OTHER, OTHERFOLDER]);
const lOtherCompany = (await one(db, `insert into pr_lines (owner_id, request_id, description, unit) select $1, id, 'Theirs', 'pc' from pr_requests where owner_id = $1 limit 1 returning id`, [OTHER])).id;
await test('W38 lines state and line options (BOQ order, fits flagged), company scoped', async () => {
  const st = await callAs(STAFF, `select wr_lines_state($1::uuid[]) r`, [[lA2, sNone2, sTool, lOtherCompany]]);
  assert(st[lA2].why === 'started' && st[sNone2].why === 'needs_scope' && st[sTool].why === 'tool', J(st));
  assert(Object.keys(st).length === 3 && !(lOtherCompany in st), 'only this company\'s lines');
  await refused(callAs(STAFF, `select wr_line_options($1) r`, [lOtherCompany]), 'OFFICE_REQUIRED');
  const o = await callAs(STAFF, `select wr_line_options($1) r`, [sTeamLine]);
  eq(o.map(x => x.sub_item_id), ['s-a1', 's-a2', 's-a3', 's-c1']);
  eq(o.map(x => x.fits), [false, false, true, false]);
  assert(o[0].label === 'Ceiling' && o[0].cost_label === 'ARCHITECTURAL', J(o[0]));
  await refused(callAs(STAFF, `select wr_line_options($1) r`, [sTool]), 'BAD_LINE');
});
await test('W39 (office reads) wr_counts() counts the lines that need a scope; wr_office_folders lists the project and its Additional Works', async () => {
  const c = await callAs(STAFF, `select wr_counts() r`);
  const want = num((await one(db, `select count(*) n from (select o.line_id from wr_folders f cross join lateral wr_open_lines(f.work_folder_id) o
      where f.owner_id = $1 and f.enabled and o.still > 0 and wr_line_state(o.line_id) ->> 'why' in ('needs_scope', 'pick_scope', 'gone')) x`, [OWNER])).n);
  assert(c.needs_scope === want && want >= 1, J(c) + ' vs ' + want);
  assert(Object.keys(c).join() === 'needs_scope', 'only needs_scope');
  const f = await callAs(STAFF, `select wr_office_folders($1) r`, [S]);
  eq(f.map(x => x.work_folder_id), [S, SAW]);
  assert(f[0].name === 'Project S' && f[0].is_main === true && f[0].has_boq === true && f[0].enabled === true && f[0].needs === 1 && f[0].now >= 1, J(f[0]));
  assert(f[1].is_main === false && f[1].has_boq === true && f[1].enabled === false && f[1].now === 0 && f[1].hold === 0 && f[1].needs === 0, J(f[1]));
  assert((await callAs(OWNER, `select wr_office_folders($1) r`, [SAW])).length === 1, 'an Additional Works id alone lists only itself');
});
await test('W40 (carried) malformed team_id / labor_contract_id are BAD_SETUP, not a cast error; wr_setup carries contracts.ended', async () => {
  await refused(turnOn(OWNER, op(), S, { ...SETUP_S, assign: [{ sub_item_id: 's-a1', team_id: 'not-a-uuid' }] }), 'BAD_SETUP');
  await refused(turnOn(OWNER, op(), S, { ...SETUP_S, contracts: [{ labor_contract_id: 'nope', work_name: '', sub_item_id: 's-a1' }] }), 'BAD_SETUP');
  const su = await callAs(OWNER, `select wr_setup($1) r`, [R]);
  const byId = Object.fromEntries(su.contracts.map(c => [c.id, c.ended]));
  assert(byId[LC] === false && byId[LCEND] === true, J(byId));
});

// (carried 5) a request sent end to end through pr_submit_request (0090) is tagged by the trigger
await db.exec(`create table pr_ops (op_id uuid not null, actor_id uuid not null references profiles(id), kind text not null,
  result jsonb not null, created_at timestamptz not null default now(), primary key (actor_id, op_id));
  create table pr_project_settings (folder_id uuid primary key references folders(id) on delete cascade, owner_id uuid not null, allow_requests boolean not null default false);
  create table attendance_config (owner_id uuid primary key, require_geofence boolean);
  create table attendance_project_geofence (project_system text, folder_id uuid, owner_id uuid, enabled boolean);
  create table attendance_project_config (project_system text, folder_id uuid, owner_id uuid, attendance_enabled boolean);
  insert into pr_project_settings (folder_id, owner_id, allow_requests) values ('${S}', '${OWNER}', true);
  ${fnText(M85, 'pr_project_open')}
  ${fnText(M85, 'pr_work_open')}
  ${fnText(M85, 'pr_is_current_member')}
  ${fnText(M90, 'pr_submit_request')}`);
await test('W41 (carried) a request sent through pr_submit_request is accepted and its material line tagged', async () => {
  await as(db, WORKER);
  const r = (await one(db, `select pr_submit_request($1, $2::jsonb) r`, [op(), J({ folder_id: S, team_id: TS,
    lines: [{ kind: 'material', description: 'Grout', unit: 'kg', quantity: 3 }, { kind: 'tool', description: 'Trowel', unit: 'pc', quantity: 1 }] })])).r;
  assert(r.request_id && r.line_ids.length === 2, J(r));
  const [mat, tool] = r.line_ids;
  const g = await tagOf(mat);
  assert(g && g.sub_item_id === 's-a3' && g.source === 'team', J(g));
  assert(!(await tagOf(tool)) && (await lineState(db, tool)).why === 'tool', 'tool line');
});
await test('W42 (carried) a failure inside the trigger never refuses a request', async () => {
  await db.exec(`create or replace function wr_autopick(p_line uuid, p_actor uuid) returns void language plpgsql as $$ begin raise exception 'boom'; end; $$;`);
  try {
    await as(db, WORKER);
    const r = (await one(db, `select pr_submit_request($1, $2::jsonb) r`, [op(), J({ folder_id: S, lines: [{ kind: 'material', description: 'Grit', unit: 'kg', quantity: 1 }] })])).r;
    assert(r.request_id && !(await tagOf(r.line_ids[0])), 'the request was refused or the line tagged');
    assert((await lineState(db, r.line_ids[0])).why === 'needs_scope', 'line should read Needs a scope');
  } finally {
    await db.exec(fnText(M124, 'wr_autopick'));
  }
});
await test('W43 the new functions: office grants only (authenticated), never anon / public', async () => {
  for (const f of ['wr_set_scope(uuid,uuid,text,boolean,text)', 'wr_start_all(uuid,uuid,text)', 'wr_tag_line(uuid,uuid,text)', 'wr_office_folders(uuid)',
                   'wr_scopes_view(uuid)', 'wr_scope_detail(uuid,text)', 'wr_lines_state(uuid[])', 'wr_line_options(uuid)', 'wr_counts()']) {
    const r = await one(db, `select has_function_privilege('authenticated', $1, 'execute') a, has_function_privilege('anon', $1, 'execute') b`, [f]);
    eq([f, r.a, r.b], [f, true, false]);
  }
  for (const f of ['wr_folder_counts(uuid)', 'wr_scope_card(uuid,text)', 'wr_try_uuid(text)']) {
    eq([f, (await one(db, `select has_function_privilege('authenticated', $1, 'execute') x`, [f])).x], [f, false]);
  }
});
await test('W44 (plan W17 again) boq_documents byte-identical after the office switches and tags', async () => eq(await boqRows(), boqSnap3));

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) { console.log('\nFAILURES:\n  ' + failures.join('\n  ')); process.exit(1); }
