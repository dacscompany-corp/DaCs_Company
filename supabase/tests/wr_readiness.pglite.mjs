// ════════════════════════════════════════════════════════════════════
// WORK READINESS (0124 + 0125) — SERVER TESTS ON PGLITE
//   node supabase/tests/wr_readiness.pglite.mjs
//
// Runs migrations 0085 … 0109, then 0124 and its fixes 0125 VERBATIM on PGlite
// (PostgreSQL in memory), over the 2C suite's tables and helpers. Every check
// runs against 0124 + 0125, the way the live database has them. Nothing here
// talks to the live database.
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
const M125 = mig('0125_work_readiness_fixes.sql');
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
  await db.exec(M125);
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
    await db.exec(fnText(M125, 'wr_autopick'));   // 0125's version is the live one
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

// ════ Task 4: Purchasing — Shopping list state, early buys, reasons (W45 …) ════
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
async function period(d, folderId, budget = 100000) {
  const id = (await one(d, `insert into projects (owner_id, folder_id, month, year, funding_type, billing_number)
                            values ($1, $2, 'October', 2026, 'progress', 1) returning id`, [OWNER, folderId])).id;
  await d.query(`insert into project_budgets values ($1, $2, $3)`, [id, OWNER, budget]);
  return id;
}
function pbody(lines, extra = {}) {
  const total = extra.receipt_total ?? lines.reduce((s, l) => s + l.amount, 0);
  return { source: 'purchasing', purchase_date: '2026-10-14', date_time: '2026-10-14T09:30', supplier: 'Wilcon', notes: '', payment_method: 'CASH', docs: {},
           ...extra, receipt_total: Math.round(total * 100) / 100, lines: lines.map(l => ({ destination: 'project', category: 'Materials', unit: 'bag', ...l })) };
}
const callIn = async (d, uid, sql, params = []) => { await as(d, uid); return (await one(d, sql, params)).r; };
const plainRecord = (d, uid, b, opId = op()) => callIn(d, uid, `select pur_record($1, $2::jsonb) r`, [opId, J(b)]);
const wrRecord = (d, uid, b, reasons, opId = op()) => callIn(d, uid, `select wr_pur_record($1, $2::jsonb, $3::jsonb) r`, [opId, J(b), J(reasons)]);
const wrCorrect = (d, uid, pid, b, reasons) => callIn(d, uid, `select wr_pur_correct($1, $2, $3::jsonb, 'fix', $4::jsonb) r`, [op(), pid, J(b), J(reasons)]);
const wrReplace = (d, uid, pid, b, reasons) => callIn(d, uid, `select wr_pur_replace($1, $2, $3::jsonb, 'redo', $4::jsonb) r`, [op(), pid, J(b), J(reasons)]);
const earlyRows = (d, pid) => all(d, `select * from wr_early_buys where purchase_id = $1 order by request_line_id`, [pid]);
const earlyFor = (d, pid, line) => one(d, `select * from wr_early_buys where purchase_id = $1 and request_line_id = $2`, [pid, line]);
const lineBody = (f, line, q, extra = {}) => ({ folder_id: f, item_name: 'Cement', quantity: q, amount: q * 250, request_line_id: line, ...extra });
const boughtOf = async (d, line) => num((await one(d, `select pr_line_bought($1) n`, [line])).n);

// Project T: Wall Works NOT started, Floor Works started; both buyers hold the Buyer switch
const T = await folder(db, 'Project T');
await period(db, T);
await setBoq(db, T, boqItems([['t-wall', 'Wall Works'], ['t-floor', 'Floor Works']]));
await turnOn(OWNER, op(), T, { assign: [], contracts: [], started: [] });
await seedScope(db, T, 't-wall', 'Wall Works', 'not_started'); await seedScope(db, T, 't-floor', 'Floor Works', 'started');
const mkLine = async (sid, desc) => { const l = (await request(db, T, { requester: WORKER, description: desc, quantity: 10 })).line; await tag(db, l, T, sid); return l; };
const tWallA = await mkLine('t-wall', 'Cement'), tWallB = await mkLine('t-wall', 'Sand'), tWallC = await mkLine('t-wall', 'Gravel');
const tWallP = await mkLine('t-wall', 'Hollow blocks'), tWallD = await mkLine('t-wall', 'Rebar'), tFloor = await mkLine('t-floor', 'Tile adhesive');
await as(db, OWNER);
await db.query(`select pur_set_buyer($1, true)`, [BUYER]);
await db.query(`select pur_set_buyer($1, true)`, [BUYER2]);
const boqSnap4 = await boqRows();   // Project T's BOQ is in; nothing below may change a BOQ

const shop = await callIn(db, BUYER, `select pur_shopping_list(null, $1, 'open') r`, [T]);
const shopLine = (id) => shop.find(x => x.line_id === id);
await test('W45 (plan W23) Shopping list returns each line\'s state', async () => {
  const w = shopLine(tWallA).scope, f = shopLine(tFloor).scope;
  assert(w.state === 'hold' && w.why === 'not_started' && w.scope_name === 'Wall Works' && w.sub_item_id === 't-wall', J(w));
  assert(f.state === 'now' && f.why === 'started', J(f));
  eq(shopLine(tWallA).scope, await lineState(db, tWallA), 'the one rule, one place');
  await refused(callIn(db, STAFF, `select pur_shopping_list(null, $1, 'open') r`, [T]), 'BUYER_REQUIRED');
});

// W46: the same purchase flow with 0097's pur_cover_lines (no Work Readiness) and with 0124's: not one cover or expense row differs
async function scenario(original) {
  const d = await fresh();
  if (original) await d.exec(fnText(M97, 'pur_cover_lines'));   // 0124's replacement swapped back out
  const f = await folder(d, 'Project X'); await period(d, f);
  await setBoq(d, f, boqItems([['x-wall', 'Wall Works']]));
  await d.query(`insert into wr_folders (work_folder_id, owner_id, enabled) values ($1, $2, true)`, [f, OWNER]);
  await seedScope(d, f, 'x-wall', 'Wall Works', 'not_started');
  const mk = async (desc) => { const l = (await request(d, f, { description: desc, quantity: 10 })).line; await tag(d, l, f, 'x-wall'); return l; };
  const a = await mk('Cement'), b = await mk('Sand');
  await as(d, OWNER); await d.query(`select pur_set_buyer($1, true)`, [BUYER]);
  const snap = async () => J({
    covers: await all(d, `select pu.status, l.line_no, l.item_name, c.quantity::text q from purchase_line_covers c join purchase_lines l on l.id = c.line_id
                           join purchases pu on pu.id = l.purchase_id order by pu.status, l.line_no, c.quantity`),
    lines: await all(d, `select pu.status, l.line_no, l.quantity::text, l.covered_qty::text, l.extra_qty::text from purchase_lines l join purchases pu on pu.id = l.purchase_id order by pu.status, l.line_no`),
    expenses: await all(d, `select e.expense_name, e.category, e.quantity::text, e.amount::text, e.cover_expense from expenses e join projects p on p.id = e.project_id
                             where p.folder_id = $1 order by e.expense_name, e.amount, e.quantity`, [f]),
    bought: [await boughtOf(d, a), await boughtOf(d, b)] });
  const out = [];
  const r1 = await plainRecord(d, BUYER, pbody([lineBody(f, a, 4), { folder_id: f, item_name: 'Nails', quantity: 1, amount: 50, unplanned_reason: 'site ran out' }]));
  out.push(J(r1).replace(UUID_RE, '<id>'), await snap());
  const early1 = await earlyRows(d, r1.purchase_id);
  await callIn(d, BUYER, `select pur_correct($1, $2, $3::jsonb, 'qty') r`, [op(), r1.purchase_id, J(pbody([lineBody(f, a, 6), { folder_id: f, item_name: 'Nails', quantity: 1, amount: 50, unplanned_reason: 'site ran out' }]))]);
  out.push(await snap());
  const r2 = await callIn(d, BUYER, `select pur_replace($1, $2, $3::jsonb, 'redo') r`, [op(), r1.purchase_id, J(pbody([lineBody(f, a, 6), lineBody(f, b, 3)]))]);
  out.push(J(r2).replace(UUID_RE, '<id>'), await snap());
  return { out, early1, r1, r2, d, a, b, earlyEnd: await earlyRows(d, r2.purchase_id) };
}
const base = await scenario(true), onRun = await scenario(false);
await test('W46 (plan W24) Work Readiness changes no cover or expense row (record, correct, replace)', async () => {
  eq(onRun.out, base.out, 'covers / purchase lines / expense rows / results differ');
  assert(base.out.length === 5 && base.out[1].includes('"Cement"') && base.out[4].includes('"void"') && base.out[4].includes('"recorded"'), 'the scenario did not cover what it should');
});
await test('W47 (plan W25) a purchase made without reasons is recorded: Reason missing', async () => {
  assert(base.early1.length === 0, 'baseline (no Work Readiness code) wrote early rows');
  assert(onRun.early1.length === 1 && onRun.early1[0].request_line_id === onRun.a && onRun.early1[0].reason === null, J(onRun.early1));
  assert(onRun.early1[0].via === 'office' && onRun.early1[0].scope_label === 'Wall Works' && onRun.early1[0].sub_item_id === 'x-wall' && onRun.early1[0].recorded_by === BUYER, J(onRun.early1[0]));
  // the replacement took that row and added Sand's; the old (voided) purchase keeps none
  eq(onRun.earlyEnd.map(x => x.request_line_id).sort(), [onRun.a, onRun.b].sort());
  eq((await earlyRows(onRun.d, onRun.r1.purchase_id)).length, 0);
});

// W48: the office reason is stored (trimmed), per covered line
const rec26 = await wrRecord(db, BUYER, pbody([lineBody(T, tWallA, 2)]), { [tWallA]: '  Supplier sale ends Saturday ' });
await test('W48 (plan W26) the office reason is stored', async () => {
  const e = await earlyFor(db, rec26.purchase_id, tWallA);
  assert(e.reason === 'Supplier sale ends Saturday' && e.via === 'office' && e.scope_label === 'Wall Works' && e.sub_item_id === 't-wall' && e.recorded_by === BUYER, J(e));
  assert(e.reason_by === null && e.reason_at === null, 'a reason given at recording is not an "added" reason');
  eq((await earlyRows(db, rec26.purchase_id)).length, 1);
  assert(!(await one(db, `select current_setting('dacs.wr_reasons', true) s`)).s, 'the setting was not cleared');
});

// W49: a correction never adds an early-buy row for a line the purchase already covered
await callAs(OWNER, `select wr_set_scope($1, $2, 't-wall', true) r`, [op(), T]);
const early0 = await wrRecord(db, BUYER, pbody([lineBody(T, tWallB, 2)]), {});   // bought while Wall Works was Started: no row
await callAs(OWNER, `select wr_set_scope($1, $2, 't-wall', false) r`, [op(), T]);
await wrCorrect(db, BUYER, early0.purchase_id, pbody([lineBody(T, tWallB, 3)]), {});   // switched back, then corrected
await test('W49 (plan W27) a correction never adds an early-buy row for a line the purchase already covered', async () => {
  eq((await earlyRows(db, early0.purchase_id)).length, 0);
  eq((await earlyRows(db, rec26.purchase_id)).length, 1);
  assert(await boughtOf(db, tWallB) === 3, 'the correction did not apply');
  // a correction that NEWLY covers a hold line does add one
  const rebar = { folder_id: T, item_name: 'Cement', quantity: 1, amount: 250, unplanned_reason: 'site ran out' };   // not linked to a request yet
  const mixed = await wrRecord(db, BUYER, pbody([lineBody(T, tFloor, 1), rebar]), {});
  eq((await earlyRows(db, mixed.purchase_id)).length, 0);   // floor works started, the other line unlinked: nothing early
  await wrCorrect(db, BUYER, mixed.purchase_id, pbody([lineBody(T, tFloor, 1), lineBody(T, tWallD, 1)]), { [tWallD]: 'Cheaper now' });   // the correction links it
  const e = await earlyFor(db, mixed.purchase_id, tWallD);
  assert(e && e.reason === 'Cheaper now' && (await earlyRows(db, mixed.purchase_id)).length === 1, J(e));
});

// W50: a replacement takes its early-buy rows along
const repl = await wrReplace(db, BUYER, rec26.purchase_id, pbody([lineBody(T, tWallA, 2), lineBody(T, tWallC, 3)]), { [tWallC]: 'New wall order' });
await test('W50 (plan W28) a replacement takes its early-buy rows along', async () => {
  const rows = await earlyRows(db, repl.purchase_id);
  eq(rows.map(x => x.request_line_id).sort(), [tWallA, tWallC].sort());
  assert(rows.find(x => x.request_line_id === tWallA).reason === 'Supplier sale ends Saturday' && rows.find(x => x.request_line_id === tWallC).reason === 'New wall order', J(rows));
  eq((await earlyRows(db, rec26.purchase_id)).length, 0);
  assert((await one(db, `select status from purchases where id = $1`, [rec26.purchase_id])).status === 'void', 'old purchase not void');
});

// W54: a phone purchase is via 'phone'; a purchase without a reason shows Reason missing
const phoneBody = { ...pbody([lineBody(T, tWallP, 2)]), source: 'workmate', docs: { po_image_url: 'https://example.test/receipt.jpg' } };
const phoneRec = await plainRecord(db, BUYER, phoneBody);   // today's app: plain pur_record, no reasons
const tWallE = await mkLine('t-wall', 'Paint');
const e2Rec = await wrRecord(db, BUYER2, pbody([lineBody(T, tWallE, 1)]), {});
const phoneEarly = await earlyFor(db, phoneRec.purchase_id, tWallP);
await test('W54 a phone purchase (no reasons, plain pur_record) is recorded as via phone, reason missing', async () => {
  assert(phoneEarly.via === 'phone' && phoneEarly.reason === null && phoneEarly.scope_label === 'Wall Works', J(phoneEarly));
  assert((await one(db, `select source from purchases where id = $1`, [phoneRec.purchase_id])).source === 'workmate', 'source');
});

// W51: a reason is added once, by the recorder or an owner account
const addReason = (uid, early, text, opId = op()) => callIn(db, uid, `select wr_add_reason($1, $2, $3) r`, [opId, early, text]);
const reasonEvents = async (early) => num((await one(db, `select count(*) n from wr_reason_events where early_id = $1`, [early])).n);
const longText = 'x'.repeat(301);
await test('W51 (plan W29) reason added once, by the recorder or an owner; logged; same op replays', async () => {
  await refused(addReason(BUYER2, phoneEarly.id, 'Not mine'), 'NOT_ALLOWED');
  await refused(addReason(STAFF, phoneEarly.id, 'Not mine'), 'NOT_ALLOWED');
  await refused(addReason(OTHER, phoneEarly.id, 'Other company'), 'NOT_FOUND');
  await refused(addReason(BUYER, phoneEarly.id, '   '), 'BAD_REASON');
  await refused(addReason(BUYER, phoneEarly.id, longText), 'BAD_REASON');
  eq(await reasonEvents(phoneEarly.id), 0);
  const first = op();
  const r = await addReason(BUYER, phoneEarly.id, '  Delivery was free today  ', first);
  assert(r.reason === 'Delivery was free today' && r.id === phoneEarly.id, J(r));
  const row = await one(db, `select * from wr_early_buys where id = $1`, [phoneEarly.id]);
  assert(row.reason === 'Delivery was free today' && row.reason_by === BUYER && row.reason_at, J(row));
  eq(await reasonEvents(phoneEarly.id), 1);
  const ev = await one(db, `select * from wr_reason_events where early_id = $1`, [phoneEarly.id]);
  assert(ev.actor_id === BUYER && ev.owner_id === OWNER && ev.created_at, J(ev));
  eq(await addReason(BUYER, phoneEarly.id, 'a different text entirely', first), r, 'op replay');
  assert((await one(db, `select reason from wr_early_buys where id = $1`, [phoneEarly.id])).reason === 'Delivery was free today', 'replay rewrote the reason');
  await refused(addReason(BUYER, phoneEarly.id, 'again'), 'REASON_SET');
  await refused(addReason(OWNER, phoneEarly.id, 'again'), 'REASON_SET');
  eq(await reasonEvents(phoneEarly.id), 1);
  // an owner account may add it to another buyer's purchase
  const e2 = await earlyFor(db, e2Rec.purchase_id, tWallE);
  const ro = await addReason(OWNER, e2.id, 'Owner agreed');
  assert(ro.reason === 'Owner agreed' && (await one(db, `select reason_by from wr_early_buys where id = $1`, [e2.id])).reason_by === OWNER, J(ro));
  await refused(addReason(OWNER, '00000000-0000-0000-0000-0000000000ff', 'x'), 'NOT_FOUND');
});

await test('W55 wr_bought_early: owner accounts and buyers only, recorded purchases only, company scoped, no amounts', async () => {
  const rows = await callIn(db, BUYER, `select wr_bought_early($1) r`, [T]);
  assert(Array.isArray(rows) && rows.length >= 4, J(rows));
  eq(Object.keys(rows[0]).sort(), ['can_add_reason', 'description', 'id', 'purchase_date', 'purchase_id', 'reason', 'reason_by_name', 'recorded_at',
                                   'recorded_by_name', 'request_line_id', 'scope_label', 'supplier', 'via']);
  const allKeys = [...new Set(rows.flatMap(x => Object.keys(x)))];
  assert(!allKeys.some(k => /amount|price|total|cost|gross|salary|peso|paid|balance/i.test(k)), 'a money-looking field: ' + allKeys);
  const pe = rows.find(x => x.id === phoneEarly.id);
  assert(pe.via === 'phone' && pe.description === 'Hollow blocks' && pe.scope_label === 'Wall Works' && pe.supplier === 'Wilcon' && pe.purchase_date === '2026-10-14', J(pe));
  assert(pe.reason === 'Delivery was free today' && pe.reason_by_name === 'Juan' && pe.recorded_by_name === 'Juan' && pe.can_add_reason === false, J(pe));
  assert(rows.find(x => x.request_line_id === tWallD).reason === 'Cheaper now', 'reason shown');
  // recorded only: the replaced (void) purchase has no rows; a voided purchase's rows drop out
  assert(!rows.some(x => x.purchase_id === rec26.purchase_id), 'a void purchase listed');
  assert(rows.some(x => x.purchase_id === e2Rec.purchase_id), 'e2 listed before the void');
  await callIn(db, BUYER2, `select pur_void($1, $2, 'duplicate') r`, [op(), e2Rec.purchase_id]);
  assert(!(await callIn(db, BUYER, `select wr_bought_early($1) r`, [T])).some(x => x.purchase_id === e2Rec.purchase_id), 'a voided purchase listed');
  // filters and the Add-reason flag
  eq((await callIn(db, OWNER, `select wr_bought_early(null, $1) r`, [phoneRec.purchase_id])).map(x => x.id), [phoneEarly.id]);
  const mine = await callIn(db, BUYER2, `select wr_bought_early($1) r`, [T]);
  assert(mine.filter(x => x.recorded_by_name === 'Pedro').every(x => x.can_add_reason === (x.reason === null)) && mine.filter(x => x.recorded_by_name !== 'Pedro').every(x => x.can_add_reason === false), 'can_add_reason is for the recorder');
  const ownerView = await callIn(db, OWNER, `select wr_bought_early() r`);
  assert(ownerView.length >= rows.length - 1 && ownerView.every(x => x.can_add_reason === (x.reason === null)), 'an owner may add every missing reason');
  for (const uid of [STAFF, WORKER, LEADER]) await refused(callIn(db, uid, `select wr_bought_early() r`), 'BUYER_OR_OWNER');
  eq(await callIn(db, OTHER, `select wr_bought_early() r`), [], 'another company');
});

await test('W56 the wrappers return the pur_* result unchanged, refuse only a malformed reason, and clear the setting', async () => {
  const f = await folder(db, 'Project U'); await period(db, f);
  const idem = op(), b = pbody([{ folder_id: f, item_name: 'Nails', quantity: 1, amount: 50, unplanned_reason: 'site ran out' }]);
  const viaWr = await wrRecord(db, BUYER, b, { [tWallA]: 'ignored: not this purchase\'s line' }, idem);
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [c]) => a < c ? -1 : 1));
  eq(sorted(await plainRecord(db, BUYER, b, idem)), sorted({ ...viaWr, replayed: true }), 'same op through pur_record returns the very same answer (a replay says so)');
  assert(viaWr.replayed === undefined && viaWr.purchase_id, 'the wrapper added or dropped a key');
  for (const bad of [{ [tWallA]: longText }, { [tWallA]: 5 }, [1, 2], 'text', { [tWallA]: null }]) {
    await refused(wrRecord(db, BUYER, b, bad), 'BAD_REASON');
  }
  eq(Object.keys(await wrRecord(db, BUYER, b, null)).sort(), Object.keys(viaWr).sort(), 'null reasons: same shape');
  // pur_* refusals pass through untouched
  await refused(wrRecord(db, BUYER, pbody([{ folder_id: f, item_name: 'Nails', quantity: 1, amount: 50, unplanned_reason: 'site ran out' }], { receipt_total: -1 }), {}), 'BAD_AMOUNT');
  await refused(wrCorrect(db, BUYER, rec26.purchase_id, b, {}), 'BAD_STATE');
  assert(!(await one(db, `select current_setting('dacs.wr_reasons', true) s`)).s, 'the reasons setting was left behind');
});

await test('W57 a failure inside wr_note_early never refuses a purchase; a malformed setting is ignored', async () => {
  const tWallF = await mkLine('t-wall', 'Wire'), tWallG = await mkLine('t-wall', 'Pipe');
  // malformed reasons setting (a caller bypassing the wrapper): the row is still written, without a reason
  await db.exec(`select set_config('dacs.wr_reasons', 'not json at all', false)`);
  const p1 = await plainRecord(db, BUYER, pbody([lineBody(T, tWallF, 1)]));
  await db.exec(`select set_config('dacs.wr_reasons', '', false)`);
  const e = await earlyFor(db, p1.purchase_id, tWallF);
  assert(e && e.reason === null, J(e));
  // a real failure inside (the insert is refused): the purchase is still recorded, covers intact
  await db.exec(`alter table wr_early_buys add constraint wr_boom check (false) not valid`);
  try {
    const p2 = await plainRecord(db, BUYER, pbody([lineBody(T, tWallG, 1)]));
    assert(p2.purchase_id && (await earlyRows(db, p2.purchase_id)).length === 0, 'no early row expected');
    assert(await boughtOf(db, tWallG) === 1, 'the cover was not written');
  } finally { await db.exec(`alter table wr_early_buys drop constraint wr_boom`); }
});

// (carried from Task 3's review) replays of wr_start_all and wr_tag_line: the same op id answers the same and writes nothing
await test('W58 (carried) wr_start_all and wr_tag_line replay: same op id, same answer, no new event', async () => {
  const evS = async () => num((await one(db, `select count(*) n from wr_scope_events where work_folder_id = $1`, [S])).n);
  const evL = async (l) => num((await one(db, `select count(*) n from wr_line_scope_events where line_id = $1`, [l])).n);
  const o1 = op();
  const a1 = await callAs(OWNER, `select wr_start_all($1, $2, 'ci-str') r`, [o1, S]);   // starts s-c1
  eq(a1, { started: 1 });
  const n1 = await evS();
  eq(await callAs(OWNER, `select wr_start_all($1, $2, 'ci-str') r`, [o1, S]), a1, 'same op, same call');
  eq(await callAs(OWNER, `select wr_start_all($1, $2, 'ci-arch') r`, [o1, S]), a1, 'same op wins over different arguments (a real second call would answer 0)');
  assert(await evS() === n1, 'a replay wrote an event');
  const o2 = op();
  const t1 = await callAs(STAFF, `select wr_tag_line($1, $2, 's-a1') r`, [o2, sNone2]);
  assert(t1.sub_item_id === 's-a1', J(t1));
  const n2 = await evL(sNone2);
  eq(await callAs(STAFF, `select wr_tag_line($1, $2, 's-a1') r`, [o2, sNone2]), t1, 'same op, same call');
  eq(await callAs(STAFF, `select wr_tag_line($1, $2, 's-c1') r`, [o2, sNone2]), t1, 'same op wins over different arguments');
  assert(await evL(sNone2) === n2 && (await tagOf(sNone2)).sub_item_id === 's-a1', 'a replay changed the tag');
});

await test('W59 the new tables and functions: RLS, no policies, no direct grants; grants as intended; boq_documents untouched', async () => {
  for (const t of ['wr_reason_events', 'wr_early_buys']) {
    const r = await one(db, `select relrowsecurity rls, (select count(*) from pg_policies where tablename = $1) n,
      has_table_privilege('authenticated', $1, 'select') a, has_table_privilege('anon', $1, 'select') b,
      has_table_privilege('authenticated', $1, 'update') c, has_table_privilege('authenticated', $1, 'delete') d from pg_class where relname = $1`, [t]);
    eq([t, r.rls, num(r.n), r.a, r.b, r.c, r.d], [t, true, 0, false, false, false, false]);
  }
  for (const f of ['wr_pur_record(uuid,jsonb,jsonb)', 'wr_pur_correct(uuid,uuid,jsonb,text,jsonb)', 'wr_pur_replace(uuid,uuid,jsonb,text,jsonb)', 'wr_bought_early(uuid,uuid)', 'wr_add_reason(uuid,uuid,text)']) {
    const r = await one(db, `select has_function_privilege('authenticated', $1, 'execute') a, has_function_privilege('anon', $1, 'execute') b`, [f]);
    eq([f, r.a, r.b], [f, true, false]);
  }
  for (const f of ['wr_note_early(uuid,uuid,jsonb)', 'wr_follow_replace()', 'pur_cover_lines(uuid,uuid,jsonb)']) {
    const r = await one(db, `select has_function_privilege('authenticated', $1, 'execute') a, has_function_privilege('anon', $1, 'execute') b`, [f]);
    eq([f, r.a, r.b], [f, false, false]);
  }
  const sl = await one(db, `select has_function_privilege('authenticated', 'pur_shopping_list(uuid,uuid,text)', 'execute') a, has_function_privilege('anon', 'pur_shopping_list(uuid,uuid,text)', 'execute') b`);
  eq([sl.a, sl.b], [true, false]);
  eq(await boqRows(), boqSnap4, 'a BOQ changed');
});

await test('W60 (ruling 3) a blank reason is absent: the line is recorded with reason null; only over 300 characters is BAD_REASON', async () => {
  const l = await mkLine('t-wall', 'Conduit');
  const r = await wrRecord(db, BUYER, pbody([lineBody(T, l, 1)]), { [l]: '   ' });
  const e = await earlyFor(db, r.purchase_id, l);
  assert(e && e.reason === null, J(e));
  await refused(wrRecord(db, BUYER, pbody([lineBody(T, l, 1)]), { [l]: longText }), 'BAD_REASON');
});
await test('W61 (ruling 1) a replacement drops an early-bought line: its row stays on the void purchase and leaves Bought early; a kept line moves', async () => {
  const kept = await mkLine('t-wall', 'Nuts'), dropped = await mkLine('t-wall', 'Bolts');
  const r = await wrRecord(db, BUYER, pbody([lineBody(T, kept, 1), lineBody(T, dropped, 1)]), { [kept]: 'k', [dropped]: 'd' });
  eq((await earlyRows(db, r.purchase_id)).length, 2);
  const r2 = await wrReplace(db, BUYER, r.purchase_id, pbody([lineBody(T, kept, 2)]), {});
  eq((await earlyRows(db, r2.purchase_id)).map(x => x.request_line_id), [kept]);
  eq((await earlyRows(db, r.purchase_id)).map(x => x.request_line_id), [dropped]);
  const list = await callIn(db, BUYER, `select wr_bought_early($1) r`, [T]);
  assert(list.some(x => x.request_line_id === kept && x.purchase_id === r2.purchase_id) && !list.some(x => x.request_line_id === dropped), 'Bought early lists the dropped line');
});
await test('W62 (ruling 2) wr_note_early: a history entry that covered nothing counts as "not covered before" (history built directly here; the real path is W63)', async () => {
  const l = await mkLine('t-wall', 'Washers'), other = await mkLine('t-wall', 'Screws');
  const r = await plainRecord(db, BUYER, pbody([lineBody(T, l, 1)]));
  const redo = async (hist) => { await db.query(`delete from wr_early_buys where purchase_id = $1`, [r.purchase_id]);
    await db.query(`select wr_note_early($1, $2, $3::jsonb)`, [r.purchase_id, BUYER, J(hist)]); return (await earlyRows(db, r.purchase_id)).length; };
  eq(await redo([]), 1, 'no history');
  eq(await redo([{ line_no: 1, request_line_id: l, covers: [] }]), 1, 'entry with no covers');
  eq(await redo([{ line_no: 1, request_line_id: l, covers: [{ portion_id: '00000000-0000-0000-0000-000000000001', quantity: 0 }] }]), 1, 'covers total 0');
  eq(await redo([{ line_no: 1, request_line_id: l, covers: [{ portion_id: '00000000-0000-0000-0000-000000000001', quantity: 1 }] }]), 0, 'covered before');
  eq(await redo([{ line_no: 1, request_line_id: other, covers: [] }]), 1, 'another line\'s entry');
});

// (0125, ruling I1 — changed expectation) a different-unit line covers nothing until the unit check, but it is
// LINKED: the early row is written at recording, with the reason typed then, and the unit check keeps it as it is.
await test('W63 a different-unit line on hold: the early row is written at recording (with its typed reason, kept through the unit check; or Reason missing), naming the buyer (not the checker); buyer, recorder and owner may add a missing reason, the checker may not', async () => {
  // with a reason: the owner records it for BUYER (bought_by); the unit differs, so nothing is covered yet
  const lr = await mkLine('t-wall', 'Brackets');
  const rr = await wrRecord(db, OWNER, pbody([lineBody(T, lr, 1, { unit: 'box' })], { bought_by: BUYER }), { [lr]: 'Supplier has the box size now' });
  const atRecording = await earlyRows(db, rr.purchase_id);
  assert(atRecording.length === 1 && atRecording[0].reason === 'Supplier has the box size now' && atRecording[0].recorded_by === BUYER, J(atRecording));
  assert(num((await one(db, `select covered_qty n from purchase_lines where purchase_id = $1`, [rr.purchase_id])).n) === 0, 'nothing covered before the unit check');
  await callIn(db, BUYER2, `select pur_check_unit($1, $2, 1, 10, 'a box holds 10') r`, [op(), rr.purchase_id]);   // BUYER2 is the checker
  const afterCheck = await earlyRows(db, rr.purchase_id);
  eq(J(afterCheck), J(atRecording), 'the unit check changed the early row');
  assert(await boughtOf(db, lr) === 10, 'the unit check did not cover the line');

  // without a reason (plain pur_record): the row is there at recording, Reason missing
  const l = await mkLine('t-wall', 'Hinges');
  const r = await plainRecord(db, OWNER, pbody([lineBody(T, l, 1, { unit: 'box' })], { bought_by: BUYER }));
  eq((await earlyRows(db, r.purchase_id)).length, 1, 'the early row is written at recording');
  await callIn(db, BUYER2, `select pur_check_unit($1, $2, 1, 10, 'a box holds 10') r`, [op(), r.purchase_id]);   // BUYER2 is the checker
  const rows = await earlyRows(db, r.purchase_id);
  assert(rows.length === 1 && rows[0].request_line_id === l && rows[0].reason === null && rows[0].recorded_by === BUYER, J(rows));
  const list = await callIn(db, OWNER, `select wr_bought_early(null, $1) r`, [r.purchase_id]);
  assert(list.length === 1 && list[0].recorded_by_name === 'Juan' && list[0].can_add_reason === true, J(list));   // the owner may add
  assert((await callIn(db, BUYER2, `select wr_bought_early(null, $1) r`, [r.purchase_id]))[0].can_add_reason === false, 'the checker must not be offered Add reason');
  assert((await callIn(db, BUYER, `select wr_bought_early(null, $1) r`, [r.purchase_id]))[0].can_add_reason === true, 'the buyer is offered Add reason');
  await refused(addReason(BUYER2, rows[0].id, 'I only checked the unit'), 'NOT_ALLOWED');
  // the recorder (here made a different person from the buyer) may add it too
  await db.query(`update purchases set recorded_by = $2 where id = $1`, [r.purchase_id, BUYER2]);
  eq((await callIn(db, BUYER2, `select wr_bought_early(null, $1) r`, [r.purchase_id]))[0].can_add_reason, true, 'the recorder');
  const ok = await addReason(BUYER, rows[0].id, 'Cheaper this week');
  assert(ok.reason === 'Cheaper this week', J(ok));
});

await test('W64 Bought early lists a row only while its purchase is recorded AND still links the line; a correction that shrinks keeps it, one that unlinks drops it; a replacement follows the link', async () => {
  const keep = await mkLine('t-wall', 'Tape'), unlink = await mkLine('t-wall', 'Glue'), shrink = await mkLine('t-wall', 'Putty');
  const r = await wrRecord(db, BUYER, pbody([lineBody(T, unlink, 1), lineBody(T, shrink, 4), lineBody(T, keep, 1)]), {});
  const listed = async () => (await callIn(db, BUYER, `select wr_bought_early($1) r`, [T])).map(x => x.request_line_id);
  for (const l of [keep, unlink, shrink]) assert((await listed()).includes(l), 'listed after recording');
  await wrCorrect(db, BUYER, r.purchase_id, pbody([{ folder_id: T, item_name: 'Cement', quantity: 1, amount: 250, request_line_id: null, unplanned_reason: 'not for the wall' },
                                                  lineBody(T, shrink, 2), lineBody(T, keep, 1)]), {});
  let now = await listed();
  assert(!now.includes(unlink), 'a line the correction unlinked is still listed');
  assert(now.includes(shrink) && now.includes(keep), 'a request that shrank after buying must stay listed');
  // a replacement that drops a line: gone; the one it keeps: moved and listed
  const r2 = await wrReplace(db, BUYER, r.purchase_id, pbody([lineBody(T, shrink, 2)]), {});
  now = await listed();
  assert(now.includes(shrink) && !now.includes(keep) && !now.includes(unlink), J(now));
  eq((await earlyRows(db, r2.purchase_id)).map(x => x.request_line_id), [shrink]);
});

await test('W65 reason keys are matched as uuids: an upper-case or padded key still finds its line (wrapper and wr_note_early)', async () => {
  const a = await mkLine('t-wall', 'Primer'), b = await mkLine('t-wall', 'Thinner');
  const r = await wrRecord(db, BUYER, pbody([lineBody(T, a, 1), lineBody(T, b, 1)]), { [a.toUpperCase()]: 'upper key', [' ' + b + ' ']: 'padded key' });
  eq((await earlyFor(db, r.purchase_id, a)).reason, 'upper key');
  eq((await earlyFor(db, r.purchase_id, b)).reason, 'padded key');
  // the same through the setting alone (a caller bypassing the wrapper's cleaning)
  const c = await mkLine('t-wall', 'Sealant');
  await db.exec(`select set_config('dacs.wr_reasons', '${J({ [c.toUpperCase()]: 'raw setting' })}', false)`);
  const p = await plainRecord(db, BUYER, pbody([lineBody(T, c, 1)]));
  await db.exec(`select set_config('dacs.wr_reasons', '', false)`);
  eq((await earlyFor(db, p.purchase_id, c)).reason, 'raw setting');
});

// ════ 0125: the fixes after the Release 1 review (W66 …) ════
// Two more projects with a BOQ, made here so the BOQ snapshot below covers every check of this section.
const Odd = await folder(db, 'Project Odd');
// two documents: the one with more cost items is read; odd shapes are skipped the same way
await db.query(`insert into boq_documents (owner_id, folder_id, cost_items) values ($1, $2, $3::jsonb)`, [OWNER, Odd, J([{ id: 'small', subItems: [{ id: 'never' }] }])]);
await db.query(`insert into boq_documents (owner_id, folder_id, cost_items) values ($1, $2, $3::jsonb)`, [OWNER, Odd, J([
  { id: 'c1', label: 'One', subItems: [{ id: '' }, { label: 'no id' }, { id: 'x', label: null }, { id: 'y', label: 'Why' }] },
  { id: 'c2', subItems: 'not an array' }, { label: 'no id', divisionNo: 'IV', subItems: [{ id: 'z', label: 'Zed' }, { id: 'x', label: 'Repeat' }] }])]);
const V = await folder(db, 'Project V');
await setBoq(db, V, boqItems([['v-1', 'Vee']]));
const boqSnap5 = await boqRows();

await test('W66 (0125 I1) a substitute line on hold: covers nothing yet, but its typed reason is stored at recording and kept through the unit check', async () => {
  const l = await mkLine('t-wall', 'Anchor bolts');
  const r = await wrRecord(db, BUYER, pbody([lineBody(T, l, 2, { substitute: true, substitute_reason: 'Brand B instead of brand A' })]), { [l]: 'Only brand B in stock this week' });
  assert(num((await one(db, `select covered_qty n from purchase_lines where purchase_id = $1`, [r.purchase_id])).n) === 0, 'a substitute covers nothing before the check');
  const e = await earlyFor(db, r.purchase_id, l);
  assert(e && e.reason === 'Only brand B in stock this week' && e.recorded_by === BUYER && e.scope_label === 'Wall Works', J(e));
  await callIn(db, BUYER2, `select pur_check_unit($1, $2, 1, 2, 'same use, other brand') r`, [op(), r.purchase_id]);
  eq((await earlyRows(db, r.purchase_id)).map(x => x.reason), ['Only brand B in stock this week'], 'the check changed the row');
  // a correction of that purchase never adds a second row nor clears the reason
  await wrCorrect(db, BUYER, r.purchase_id, pbody([lineBody(T, l, 2, { substitute: true, substitute_reason: 'Brand B instead of brand A' })], { notes: 'corrected' }), {});
  eq((await earlyRows(db, r.purchase_id)).map(x => x.reason), ['Only brand B in stock this week'], 'the correction changed the row');
});

await test('W67 (0125 I2) wr_boq_ids returns wr_boq_scopes\'s rows without the %: same document, same ids, names and order', async () => {
  const ids = (await all(db, `select distinct folder_id from boq_documents`)).map(x => x.folder_id).concat([NB]);
  assert(ids.length >= 11, 'folders with a BOQ: ' + ids.length);
  for (const f of ids) {
    const a = await all(db, `select cost_item_id, cost_label, division_no, cost_pos, sub_item_id, sub_label, sub_pos from wr_boq_scopes($1)`, [f]);
    const b = await all(db, `select * from wr_boq_ids($1)`, [f]);
    eq(J(b), J(a), 'folder ' + f);
  }
  eq((await all(db, `select sub_item_id, sub_label, cost_item_id from wr_boq_ids($1)`, [Odd])).map(x => [x.sub_item_id, x.sub_label, x.cost_item_id]),
     [['x', '', 'c1'], ['y', 'Why', 'c1'], ['z', 'Zed', null]]);
  assert(!(await one(db, `select wr_has_boq($1) b`, [NB])).b && (await one(db, `select wr_has_boq($1) b`, [Odd])).b, 'wr_has_boq');
});

const fnSrc = async (name) => {
  const r = await one(db, `select string_agg(prosrc, E'\\n') s, count(*) n from pg_proc where proname = $1`, [name]);
  assert(num(r.n) === 1, name + ': ' + r.n + ' definitions');
  return r.s.replace(/--[^\n]*/g, '');
};
const countOf = (s, needle) => s.split(needle).length - 1;
await test('W68 (0125 I2) the BOQ is read once: wr_line_state through wr_boq_ids only; id lookups never sum the %; wr_scopes_view reads the BOQ, the open lines and wr_on once', async () => {
  const ls = await fnSrc('wr_line_state');
  assert(!ls.includes('wr_boq_scopes') && !ls.includes('wr_has_boq(') && countOf(ls, 'wr_boq_ids(') === 1, 'wr_line_state reads the BOQ more than once, or with the %');
  for (const f of ['wr_has_boq', 'wr_fits', 'wr_autopick', 'wr_apply', 'wr_set_scope', 'wr_start_all', 'wr_tag_line', 'wr_line_options']) {
    assert(!(await fnSrc(f)).includes('wr_boq_scopes'), f + ' still sums the BOQ %');
  }
  assert(countOf(await fnSrc('wr_apply'), 'wr_boq_ids(') === 2, 'wr_apply: once for the checks, once for the scope rows');
  const v = await fnSrc('wr_scopes_view');
  eq([countOf(v, 'wr_boq_scopes('), countOf(v, 'wr_open_lines('), countOf(v, 'wr_on('), countOf(v, 'wr_line_state(')], [1, 1, 1, 1], 'wr_scopes_view reads');
  assert(!v.includes('wr_folder_counts(') && !v.includes('wr_scope_card(') && !v.includes('wr_has_boq(') && v.includes('wr_scope_card_json('), 'wr_scopes_view re-reads per card');
  const card = await fnSrc('wr_scope_card_json');
  assert(!/wr_boq|wr_open_lines|wr_on\(|wr_line_state/.test(card), 'the card builder reads the BOQ or the open lines');
  eq(countOf(await fnSrc('wr_scope_card'), 'wr_on('), 1, 'wr_scope_card calls wr_on once');
  assert(!(await fnSrc('wr_line_options')).match(/exists \(select 1 from wr_fits/), 'wr_line_options works out fits per scope');
});

await test('W69 (0125 I2) the Scopes view answers as 0124 did: tiles = wr_folder_counts, every card = wr_scope_card', async () => {
  let cards = 0;
  for (const f of [S, T, R, Pj, SAW]) {
    const v = await callAs(OWNER, `select wr_scopes_view($1) r`, [f]);
    const on = (await one(db, `select wr_on($1) b`, [f])).b;
    eq(v.tiles, on ? (await one(db, `select wr_folder_counts($1) r`, [f])).r : { now: 0, hold: 0, needs: 0 }, 'tiles of ' + f);
    for (const c of v.groups.flatMap(g => g.scopes)) {
      eq(c, (await one(db, `select wr_scope_card($1, $2) r`, [f, c.sub_item_id])).r, 'card ' + c.sub_item_id);
      cards++;
    }
    const want = on ? num((await one(db, `select count(*) n from wr_open_lines($1) o where o.still > 0
                                            and wr_line_state(o.line_id) ->> 'why' in ('needs_scope', 'pick_scope', 'gone')`, [f])).n) : 0;
    eq(v.to_tag.length, want, 'lines to tag of ' + f);
    assert(v.folder.has_boq === (await one(db, `select wr_has_boq($1) b`, [f])).b, 'has_boq of ' + f);
  }
  assert(cards >= 10, 'cards compared: ' + cards);
});

await test('W70 (0125 I3) wr_setup lists only labor contracts linked to a worker\'s account', async () => {
  const unlinked = (await one(db, `insert into labor_contracts (owner_id, folder_id, worker_id, worker_name, works) values ($1, $2, null, 'Not linked', '[]') returning id`, [OWNER, R])).id;
  try {
    const su = await callAs(OWNER, `select wr_setup($1) r`, [R]);
    const listed = su.contracts.map(c => c.id);
    assert(!listed.includes(unlinked), 'an unlinked contract is listed');
    assert(listed.includes(LC) && listed.includes(LCEND) && listed.length === 2, J(listed));   // the ended one is linked: still listed, marked ended
  } finally { await db.query(`delete from labor_contracts where id = $1`, [unlinked]); }
});

await test('W71 (0125 I2/5) Turn on / off: the op-id lock is taken before the replay lookup; a missing op id is BAD_OPERATION; a replay answers the first answer', async () => {
  for (const f of ['wr_turn_on', 'wr_turn_off']) {
    const s = await fnSrc(f);
    const lock = s.indexOf("pg_advisory_xact_lock(hashtext('wr_op:' || p_op::text))"), look = s.indexOf('from wr_ops o where o.op_id = p_op');
    assert(lock > 0 && look > lock, f + ': no op-id lock before the lookup');
  }
  await refused(turnOn(OWNER, null, V, { assign: [], contracts: [], started: [] }), 'BAD_OPERATION');
  await as(db, OWNER);
  await refused(db.query(`select wr_turn_off(null, $1)`, [V]), 'BAD_OPERATION');
  eq(num((await one(db, `select count(*) n from wr_folders where work_folder_id = $1`, [V])).n), 0, 'a refused Turn on wrote a row');
  const on1 = op(), off1 = op();
  const a = await turnOn(OWNER, on1, V, { assign: [], contracts: [], started: [] });
  eq(await turnOn(OWNER, on1, V, { assign: [], contracts: [], started: ['v-1'] }), a, 'Turn on replay');
  await as(db, OWNER);
  const b = (await one(db, `select wr_turn_off($1, $2) r`, [off1, V])).r;
  const at = (await one(db, `select turned_off_at from wr_folders where work_folder_id = $1`, [V])).turned_off_at;
  eq((await one(db, `select wr_turn_off($1, $2) r`, [off1, V])).r, b, 'Turn off replay');
  eq(J((await one(db, `select turned_off_at from wr_folders where work_folder_id = $1`, [V])).turned_off_at), J(at), 'a replay wrote');
  eq(num((await one(db, `select count(*) n from wr_ops where op_id in ($1, $2)`, [on1, off1])).n), 2, 'one ledger row per op');
  assert((await one(db, `select state from wr_scopes where work_folder_id = $1 and sub_item_id = 'v-1'`, [V])).state === 'not_started', 'the replay applied its own setup');
});

await test('W72 (0125 minor) a scope card names only active teams', async () => {
  const old = (await one(db, `insert into pr_teams (owner_id, name, active) values ($1, 'Team Old', false) returning id`, [OWNER])).id;
  const asg = (await one(db, `insert into wr_assignments (owner_id, work_folder_id, sub_item_id, team_id) values ($1, $2, 's-a3', $3) returning id`, [OWNER, S, old])).id;
  try {
    eq(sc(await callAs(STAFF, `select wr_scopes_view($1) r`, [S]), 's-a3').teams, ['Team S'], 'view');
    eq((await callAs(STAFF, `select wr_scope_detail($1, 's-a3') r`, [S])).card.teams, ['Team S'], 'detail');
    await db.query(`update pr_teams set active = true where id = $1`, [old]);
    eq(sc(await callAs(STAFF, `select wr_scopes_view($1) r`, [S]), 's-a3').teams, ['Team Old', 'Team S'], 'an active team is named');
  } finally {
    await db.query(`delete from wr_assignments where id = $1`, [asg]);
    await db.query(`delete from pr_teams where id = $1`, [old]);
  }
});

await test('W73 (0125 minor) wr_open_lines follows the Shopping list\'s open rule: a cancelled line or request is not open', async () => {
  const keep = await mkLine('t-wall', 'Lime'), gone = await mkLine('t-wall', 'Chalk'), gone2 = await mkLine('t-wall', 'Talc');
  const openIds = async () => (await all(db, `select line_id from wr_open_lines($1)`, [T])).map(x => x.line_id);
  for (const l of [keep, gone, gone2]) assert((await openIds()).includes(l), 'open before');
  const before = (await callAs(OWNER, `select wr_scopes_view($1) r`, [T])).tiles;
  await db.query(`update pr_lines set status = 'cancelled' where id = $1`, [gone]);
  await db.query(`update pr_requests set status = 'cancelled', cancelled_at = now() where id = (select request_id from pr_lines where id = $1)`, [gone2]);
  const now = await openIds();
  assert(now.includes(keep) && !now.includes(gone) && !now.includes(gone2), J(now));
  const after = (await callAs(OWNER, `select wr_scopes_view($1) r`, [T])).tiles;
  eq(after.hold, before.hold - 2, 'the cancelled lines still counted as on hold');
  // the Shopping list agrees
  const shopIds = (await callIn(db, BUYER, `select pur_shopping_list(null, $1, 'open') r`, [T])).map(x => x.line_id);
  assert(shopIds.includes(keep) && !shopIds.includes(gone) && !shopIds.includes(gone2), 'Shopping list');
});

await test('W74 0125 replaces only wr_* functions, writes no BOQ, and keeps 0124\'s grants; the two new internal functions are closed', async () => {
  const code125 = M125.replace(/--[^\n]*/g, '');
  const names = [...code125.matchAll(/create or replace function\s+([a-z_]+)\s*\(/gi)].map(m => m[1]);
  assert(names.length === 18 && names.every(n => n.startsWith('wr_')), 'a non-wr_ function, or a function count change: ' + names);
  assert(!names.includes('wr_boq_scopes') && !names.includes('wr_pur_record'), 'a function that needed no change was replaced');
  assert(!/\b(create|alter|drop)\s+table\b/i.test(code125), '0125 changes a table');
  assert(!/(insert\s+into|update|delete\s+from)\s+boq_documents/i.test(code125), '0125 writes the BOQ');
  const priv = async (f) => { const r = await one(db, `select has_function_privilege('authenticated', $1, 'execute') a, has_function_privilege('anon', $1, 'execute') b`, [f]); return [r.a, r.b]; };
  for (const f of ['wr_boq_ids(uuid)', 'wr_scope_card_json(uuid,text,text,numeric,integer,boolean)', 'wr_has_boq(uuid)', 'wr_line_state(uuid)', 'wr_fits(uuid)',
                   'wr_autopick(uuid,uuid)', 'wr_open_lines(uuid)', 'wr_apply(uuid,uuid,uuid,jsonb)', 'wr_scope_card(uuid,text)', 'wr_note_early(uuid,uuid,jsonb)']) {
    eq([f, ...(await priv(f))], [f, false, false]);
  }
  for (const f of ['wr_setup(uuid)', 'wr_turn_on(uuid,uuid,jsonb)', 'wr_turn_off(uuid,uuid)', 'wr_set_scope(uuid,uuid,text,boolean,text)', 'wr_start_all(uuid,uuid,text)',
                   'wr_tag_line(uuid,uuid,text)', 'wr_scopes_view(uuid)', 'wr_line_options(uuid)']) {
    eq([f, ...(await priv(f))], [f, true, false]);
  }
  eq(await boqRows(), boqSnap5, 'a BOQ changed during the 0125 checks');
});

// W52 / W53: the two replaced purchasing functions are 0097's / 0104's text plus exactly one line
const fnBody = (name, src) => {
  const m = src.match(new RegExp('create or replace function ' + name + '\\s*\\([\\s\\S]*?\\n\\$\\$;', 'i'));
  if (!m) throw new Error(name + ' not found');
  return m[0];
};
const dropLine = (text, re) => {
  const ls = text.split('\n'); const at = ls.findIndex(l => re.test(l));
  if (at < 0) throw new Error('line not found');
  return { text: ls.filter((_, k) => k !== at).join('\n'), n: ls.filter(l => re.test(l)).length, at, ls };
};
await test('W52 (plan W30) pur_cover_lines in 0124 is 0097\'s text plus exactly one line, just before the final return', () => {
  const mine = fnBody('pur_cover_lines', M124), orig = fnBody('pur_cover_lines', M97);
  const d = dropLine(mine, /^\s*perform wr_note_early\(p_purchase, p_actor, v_hist\);\s*$/);
  assert(d.n === 1, 'the line must appear once');
  assert(d.text === orig, '0124\'s function differs from 0097\'s by more than that one line');
  assert(/^\s*return v_out;\s*$/.test(d.ls[d.at + 1]) && /^\s*end;\s*$/.test(d.ls[d.at + 2]), 'the line is not just before the final return');
});
await test('W53 pur_shopping_list in 0124 is 0104\'s text plus exactly one key', () => {
  const mine = fnBody('pur_shopping_list', M124), orig = fnBody('pur_shopping_list', M104);
  const d = dropLine(mine, /^\s*'scope', wr_line_state\(l\.id\),\s*$/);
  assert(d.n === 1, 'the key must appear once');
  assert(d.text === orig, '0124\'s function differs from 0104\'s by more than that one key');
});

// ════ 0136: office-entered requests (OE …) ════
// The office types in a request a worker sent another way (Messenger); pr_office_submit_request saves it in the
// WORKER's name. This suite is where requests run end to end with the Work Readiness trigger (W41), so the scope pick
// from the worker is checked here too. Spec: docs/superpowers/specs/2026-12-14-office-entered-requests-design.md
const M136 = mig('0136_office_entered_requests.sql');
await db.exec(M136.match(/alter table pr_requests add column if not exists entered_by[^;]*;/)[0] + '\n' +
  fnText(M136, 'pr_office_submit_request') + '\n' +
  M136.split('\n').filter(l => /^(revoke|grant) .*pr_office_submit_request\(uuid, uuid, jsonb\)/.test(l)).join('\n'));
const INACT = '00000000-0000-0000-0000-000000000021';    // a switched-off worker
const OTHERW = '00000000-0000-0000-0000-000000000022';   // another company's worker
await db.exec(`insert into profiles (id, role, owner_id, status, allowed_modules, email, display_name) values
  ('${INACT}', 'worker', '${OWNER}', 'inactive', null, null, 'Old'),
  ('${OTHERW}', 'worker', '${OTHER}', 'active', null, null, 'Elsewhere');`);
const DONE = await folder(db, 'Done Project', { completed: true });
const SAWDONE = await folder(db, 'Finished Aw of S', { parent: S, completed: true });
const TX = (await one(db, `insert into pr_teams (owner_id, name) values ($1, 'Team X') returning id`, [OWNER])).id;   // WORKER is not in it
const CEM = (await one(db, `insert into pr_catalog_items (owner_id, name, kind, unit) values ($1, 'Cement', 'material', 'bag') returning id`, [OWNER])).id;
const OFFITEM = (await one(db, `insert into pr_catalog_items (owner_id, name, kind, unit, active) values ($1, 'Old lime', 'material', 'bag', false) returning id`, [OWNER])).id;
const officeSubmit = (uid, opId, worker, request) => callAs(uid, `select pr_office_submit_request($1, $2, $3::jsonb) r`, [opId, worker, J(request)]);
const sand = (o = {}) => Object.assign({ kind: 'material', description: 'Sand', unit: 'bag', quantity: 2 }, o);
const reqCount = async () => num((await one(db, `select count(*) n from pr_requests`)).n);

await test('OE1 the office saves a request in the worker\'s name; Work Readiness picks the scope from the worker', async () => {
  const r = await officeSubmit(STAFF, op(), WORKER, { folder_id: S, team_id: TS, note: 'From Messenger',
    lines: [{ kind: 'material', catalog_item_id: CEM, description: 'Cement', unit: 'bag', quantity: 30 },
            { kind: 'tool', description: 'Trowel', unit: 'pc', quantity: 1 }] });
  assert(r.request_id && r.line_ids.length === 2, J(r));
  const q = await one(db, `select requester_id, entered_by, team_id, folder_id, work_folder_id, note, drafted_at from pr_requests where id = $1`, [r.request_id]);
  eq([q.requester_id, q.entered_by, q.team_id, q.folder_id, q.work_folder_id, q.note, q.drafted_at], [WORKER, STAFF, TS, S, S, 'From Messenger', null]);
  const batch = (await one(db, `select pr_batch_for($1, now()) b`, [OWNER])).b;
  eq(r.batch_id, batch, 'this week\'s batch');
  const ps = await all(db, `select p.batch_id, p.quantity, l.catalog_item_id from pr_line_portions p join pr_lines l on l.id = p.line_id
                            where l.request_id = $1 order by l.position`, [r.request_id]);
  eq(ps.map(p => [p.batch_id, num(p.quantity), p.catalog_item_id]), [[batch, 30, CEM], [batch, 1, null]]);
  const ev = await all(db, `select actor_id, kind, detail from pr_events where request_id = $1`, [r.request_id]);
  eq(ev.map(e => [e.actor_id, e.kind, e.detail.entered_for, e.detail.entered_for_name, e.detail.lines]), [[STAFF, 'submitted', WORKER, 'Mark', 2]]);
  const g = await tagOf(r.line_ids[0]);
  assert(g && g.sub_item_id === 's-a3' && g.source === 'team', 'scope from the worker\'s team: ' + J(g));
  const o = await one(db, `select kind from pr_ops o join pr_requests r on r.client_op_id = o.op_id where r.id = $1 and o.actor_id = $2`, [r.request_id, STAFF]);
  eq(o && o.kind, 'office_submit');
});
await test('OE2 workers and team leaders cannot use the office\'s save step', async () => {
  const before = await reqCount();
  for (const uid of [WORKER, LEADER]) await refused(officeSubmit(uid, op(), WORKER, { folder_id: S, lines: [sand()] }), 'OFFICE_ONLY', uid);
  eq(await reqCount(), before, 'nothing written');
});
await test('OE3 only an active worker or team leader of this company can be the requester', async () => {
  const before = await reqCount();
  for (const w of [INACT, OTHERW, STAFF, OWNER, null]) await refused(officeSubmit(OWNER, op(), w, { folder_id: S, lines: [sand()] }), 'NOT_A_WORKER', String(w));
  eq(await reqCount(), before, 'nothing written');
  const r = await officeSubmit(OWNER, op(), LEADER, { folder_id: S, lines: [sand()] });
  eq((await one(db, `select requester_id, entered_by from pr_requests where id = $1`, [r.request_id])), { requester_id: LEADER, entered_by: OWNER });
});
await test('OE4 the office is not held to the phone\'s open gate; completed, foreign or malformed work is refused', async () => {
  await db.query(`update pr_project_settings set allow_requests = false where folder_id = $1`, [S]);
  await db.query(`insert into attendance_project_config (project_system, folder_id, owner_id, attendance_enabled) values ('pc', $1, $2, false)`, [S, OWNER]);
  try {
    assert(!(await callAs(WORKER, `select pr_project_open($1) r`, [S])), 'S should now be closed to the phone');
    const r = await officeSubmit(OWNER, op(), WORKER, { folder_id: S, work_id: SAW, lines: [sand()] });
    eq((await one(db, `select folder_id, work_folder_id from pr_requests where id = $1`, [r.request_id])), { folder_id: S, work_folder_id: SAW });
    const before = await reqCount();
    for (const [f, w] of [[DONE, null], [S, SAWDONE], [R, SAW], ['not-a-uuid', null], [S, 'nope'], [null, null]]) {
      await refused(officeSubmit(OWNER, op(), WORKER, { folder_id: f, work_id: w, lines: [sand()] }), 'DESTINATION_CLOSED', J([f, w]));
    }
    eq(await reqCount(), before, 'nothing written');
  } finally {
    await db.query(`update pr_project_settings set allow_requests = true where folder_id = $1`, [S]);
    await db.query(`delete from attendance_project_config where folder_id = $1`, [S]);
  }
});
await test('OE5 retry-safe: the same operation id returns the first answer and makes one request', async () => {
  const id = op(), body = { folder_id: S, lines: [sand()] };
  const a = await officeSubmit(STAFF, id, WORKER, body);
  const before = await reqCount();
  const b = await officeSubmit(STAFF, id, WORKER, body);
  eq(b, a, 'the retry');
  eq(await reqCount(), before, 'no second request');
  const c = await officeSubmit(STAFF, op(), WORKER, body);
  assert(c.request_id !== a.request_id, 'a new operation id is a new request');
  eq(await reqCount(), before + 1);
});
await test('OE11 a refused save keeps nothing, so the form may send the same operation id with corrected values', async () => {
  const id = op(), before = await reqCount();
  await refused(officeSubmit(STAFF, id, WORKER, { folder_id: S, team_id: TX, lines: [sand()] }), 'NOT_IN_TEAM');
  eq(num((await one(db, `select count(*) n from pr_ops where op_id = $1`, [id])).n), 0, 'no stored answer');
  const r = await officeSubmit(STAFF, id, WORKER, { folder_id: S, lines: [sand()] });
  assert(r.request_id, 'the corrected save goes through');
  eq(await reqCount(), before + 1, 'one request');
});
await test('OE6 another company\'s project is refused', async () => {
  await refused(officeSubmit(OWNER, op(), WORKER, { folder_id: OTHERFOLDER, lines: [sand()] }), 'DESTINATION_CLOSED');
});
await test('OE7 a team must hold the worker; no team is allowed', async () => {
  await refused(officeSubmit(OWNER, op(), WORKER, { folder_id: S, team_id: TX, lines: [sand()] }), 'NOT_IN_TEAM', 'a team the worker is not in');
  await refused(officeSubmit(OWNER, op(), WORKER, { folder_id: S, team_id: 'bad', lines: [sand()] }), 'NOT_IN_TEAM', 'a malformed team id');
  const r = await officeSubmit(OWNER, op(), WORKER, { folder_id: S, team_id: '', lines: [sand()] });
  eq((await one(db, `select team_id from pr_requests where id = $1`, [r.request_id])).team_id, null);
});
await test('OE8 the line checks match the phone\'s; a refusal writes nothing', async () => {
  const before = await reqCount();
  const cases = [
    [{ folder_id: S, lines: [] }, 'NO_LINES'], [{ folder_id: S }, 'NO_LINES'],
    [{ folder_id: S, lines: Array.from({ length: 101 }, () => sand()) }, 'TOO_MANY_LINES'],
    [{ folder_id: S, lines: [sand({ quantity: 0 })] }, 'BAD_QUANTITY'], [{ folder_id: S, lines: [sand({ quantity: 1.2345 })] }, 'BAD_QUANTITY'],
    [{ folder_id: S, lines: [sand({ quantity: 'abc' })] }, 'BAD_QUANTITY'], [{ folder_id: S, lines: [sand({ quantity: 1000001 })] }, 'BAD_QUANTITY'],
    [{ folder_id: S, lines: [sand({ urgent: true })] }, 'URGENT_NEEDS_REASON'],
    [{ folder_id: S, lines: [sand({ urgent: true, urgent_reason: 'Pour on Monday' })] }, 'URGENT_NEEDS_REASON'],
    [{ folder_id: S, lines: [sand({ catalog_item_id: OFFITEM })] }, 'BAD_CATALOG_ITEM'],
    [{ folder_id: S, lines: [sand({ kind: 'tool', catalog_item_id: CEM })] }, 'BAD_CATALOG_ITEM'],
    [{ folder_id: S, lines: [sand({ unit: ' ' })] }, 'BAD_LINE'], [{ folder_id: S, lines: [sand({ kind: 'x' })] }, 'BAD_LINE'],
    [{ folder_id: S, lines: [sand(), sand({ needed_by: 'not-a-date' })] }, 'BAD_LINE'],
  ];
  for (const [body, want] of cases) await refused(officeSubmit(STAFF, op(), WORKER, body), want, J(body).slice(0, 80));
  eq(await reqCount(), before, 'a refused request leaves no rows, even when only a later line was wrong');
  const r = await officeSubmit(STAFF, op(), WORKER, { folder_id: S,
    lines: [sand({ urgent: true, urgent_reason: '  Pour on Monday ', needed_by: '2026-12-21', quantity: '2.5' })] });
  const l = await one(db, `select urgent, urgent_reason, needed_by::text d from pr_lines where id = $1`, [r.line_ids[0]]);
  eq([l.urgent, l.urgent_reason, l.d], [true, 'Pour on Monday', '2026-12-21']);
});
await test('OE9 phone-only fields are ignored', async () => {
  const r = await officeSubmit(STAFF, op(), WORKER, { folder_id: S, team_id: TS,
    lines: [sand({ intended_member_id: LEADER, ref_kind: 'request_line', ref_id: WORKER })] });
  eq((await one(db, `select intended_member_id from pr_lines where id = $1`, [r.line_ids[0]])).intended_member_id, null);
});
await test('OE10 grants: authenticated may call pr_office_submit_request, anon may not', async () => {
  const f = 'pr_office_submit_request(uuid,uuid,jsonb)';
  const r = await one(db, `select has_function_privilege('authenticated', $1, 'execute') a, has_function_privilege('anon', $1, 'execute') b`, [f]);
  eq([r.a, r.b], [true, false]);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) { console.log('\nFAILURES:\n  ' + failures.join('\n  ')); process.exit(1); }
