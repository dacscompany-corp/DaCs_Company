// ════════════════════════════════════════════════════════════════════
// WORK READINESS RELEASE 2 (0126) — PHONE SERVER TESTS ON PGLITE
//   node supabase/tests/wr_phone.pglite.mjs
//
// Runs migrations 0085 … 0109, then 0124, its fixes 0125 and 0126 (the phone
// functions) VERBATIM on PGlite (PostgreSQL in memory), over the 2C suite's
// tables and helpers. Nothing here talks to the live database.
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
const M126 = mig('0126_work_readiness_phone.sql');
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
const WORKER = '00000000-0000-0000-0000-00000000000c';
const OTHER = '00000000-0000-0000-0000-00000000000d';    // another company's owner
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
  await db.exec(`create table pr_project_settings (folder_id uuid primary key references folders(id) on delete cascade, owner_id uuid not null, allow_requests boolean not null default false);
    create table attendance_config (owner_id uuid primary key, require_geofence boolean);
    create table attendance_project_geofence (project_system text, folder_id uuid, owner_id uuid, enabled boolean);
    create table attendance_project_config (project_system text, folder_id uuid, owner_id uuid, attendance_enabled boolean);
    ${fnText(M85, 'pr_project_open')}
    ${fnText(M85, 'pr_destinations')}`);
  await db.exec(M126);
  await db.exec(`insert into profiles (id, role, owner_id, status, allowed_modules, email, display_name) values
    ('${OWNER}', 'owner', null, 'active', null, 'admin@dacs.test', null),
    ('${STAFF}', 'staff', '${OWNER}', 'active', null, 'staff@dacs.test', 'Ana'),
    ('${BUYER}', 'staff', '${OWNER}', 'active', null, 'juan@dacs.test', 'Juan'),
    ('${WORKER}', 'worker', '${OWNER}', 'active', null, null, 'Mark'),
    ('${OTHER}', 'owner', null, 'active', null, 'other@x.test', null);`);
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
const J = (o) => JSON.stringify(o);
const callAs = async (uid, sql, params = []) => { await as(db, uid); return (await one(db, sql, params)).r; };
const boqRows = async () => J(await all(db, `select id, owner_id, folder_id, cost_items, created_at from boq_documents order by id`));
const tagOf = (id) => one(db, `select sub_item_id, source, pick_from from wr_line_scopes where line_id = $1`, [id]);

// ── People ──────────────────────────────────────────────────────────
const TL = '00000000-0000-0000-0000-0000000000a1';      // leads TEAM_TL
const TL2 = '00000000-0000-0000-0000-0000000000a2';     // leads TEAM_TL2; later loses the role
const TLG = '00000000-0000-0000-0000-0000000000a3';     // leads TEAM_G; later removed from the team
const TLOFF = '00000000-0000-0000-0000-0000000000a4';   // leads TEAM_OFF; account switched off
const W2 = '00000000-0000-0000-0000-0000000000b2';      // a team member (team beats position)
const W3 = '00000000-0000-0000-0000-0000000000b3';      // position only
const OTHERW = '00000000-0000-0000-0000-0000000000b4';  // another company's worker
await db.exec(`insert into profiles (id, role, owner_id, status, allowed_modules, email, display_name, position) values
  ('${TL}', 'teamLeader', '${OWNER}', 'active', null, null, 'Tony Lead', null),
  ('${TL2}', 'teamLeader', '${OWNER}', 'active', null, null, 'Tess Lead', null),
  ('${TLG}', 'teamLeader', '${OWNER}', 'active', null, null, 'Gil Lead', null),
  ('${TLOFF}', 'teamLeader', '${OWNER}', 'active', null, null, 'Ofelia Lead', null),
  ('${W2}', 'worker', '${OWNER}', 'active', null, null, 'Wes', null),
  ('${W3}', 'worker', '${OWNER}', 'active', null, null, 'Wen', 'Carpenter'),
  ('${OTHERW}', 'worker', '${OTHER}', 'active', null, null, 'Olga', null)`);
await db.query(`update profiles set position = 'Carpenter' where id = $1`, [WORKER]);

const team = async (name, leader, members = []) => {
  const t = (await one(db, `insert into pr_teams (owner_id, name) values ($1, $2) returning id`, [OWNER, name])).id;
  await db.query(`insert into pr_team_members (owner_id, team_id, worker_id, is_leader) values ($1, $2, $3, true)`, [OWNER, t, leader]);
  for (const m of members) await db.query(`insert into pr_team_members (owner_id, team_id, worker_id) values ($1, $2, $3)`, [OWNER, t, m]);
  return t;
};
const TEAM_TL = await team('Team Wall', TL, [W2]);
const TEAM_TL2 = await team('Team Ceiling', TL2);
const TEAM_G = await team('Team Gone', TLG);
const TEAM_OFF = await team('Team Off', TLOFF);

// ── Projects ────────────────────────────────────────────────────────
const P = await folder(db, 'Project P');
const PAW = await folder(db, 'Additional Works', { parent: P });
const NOBOQ = await folder(db, 'Project NoBoq');
const T = await folder(db, 'Project T');
await setBoq(db, T, boqItems([['t-wall', 'Wall Works'], ['t-floor', 'Floor Works']]));
await setBoq(db, P, [{ id: 'c-a', label: 'ARCHITECTURAL', divisionNo: 'II', subItems:
  [['s-ceil', 'Ceiling Works'], ['s-wall', 'Wall Works'], ['s-floor', 'Floor Works']].map(([id, label]) => ({ id, label, lineItems: [lineItem(id)] })) },
  { id: 'c-b', label: 'ROOFING', divisionNo: 'III', subItems: [['s-roof', 'Roof Works']].map(([id, label]) => ({ id, label, lineItems: [{ ...lineItem(id), percentCompletion: 40 }] })) }]);
await setBoq(db, PAW, boqItems([['s-aw', 'Aw Works']]));
await enable(db, P); await enable(db, PAW);
for (const [sid, label] of [['s-ceil', 'Ceiling Works'], ['s-wall', 'Wall Works'], ['s-floor', 'Floor Works'], ['s-roof', 'Roof Works']]) await seedScope(db, P, sid, label);
const asg = (f, sub, teamId, position) => db.query(`insert into wr_assignments (owner_id, work_folder_id, sub_item_id, team_id, position) values ($1, $2, $3, $4, $5)`, [OWNER, f, sub, teamId || null, position || null]);
await asg(P, 's-wall', TEAM_TL); await asg(P, 's-roof', TEAM_TL);
await asg(P, 's-ceil', TEAM_TL2);
await asg(P, 's-floor', TEAM_G); await asg(P, 's-floor', null, 'carpenter');
await asg(P, 's-roof', TEAM_OFF);
await asg(PAW, 's-aw', TEAM_TL);
const LC = (await one(db, `insert into labor_contracts (owner_id, folder_id, worker_id, worker_name, works, ended_at) values ($1, $2, $3, 'Mark', '[]', null) returning id`, [OWNER, P, WORKER])).id;
await db.query(`insert into wr_contract_scopes (owner_id, labor_contract_id, work_name, sub_item_id) values ($1, $2, '', 's-ceil')`, [OWNER, LC]);
const boqSnap = await boqRows();

// Requests: WORKER has a contract (to s-ceil); W2 is on TEAM_TL (to s-wall, s-roof); W3 only a position (to s-floor)
const mkReq = async (requester, f, teamId, clientOp) => {
  const r = await request(db, f, { requester, team: teamId });
  if (clientOp) await db.query(`update pr_requests set client_op_id = $1 where id = $2`, [clientOp, r.req]);
  return r;
};
const rW = await mkReq(WORKER, P, TEAM_TL), rW2 = await mkReq(W2, P, TEAM_TL), rW3 = await mkReq(W3, P, null);
const rOther = await mkReq(W2, PAW, TEAM_TL);

const states = (uid) => callAs(uid, `select wr_my_line_states() r`);
const myScopes = (uid) => callAs(uid, `select wr_my_scopes() r`);
const serverFits = async (line) => (await all(db, `select sub_item_id from wr_fits($1)`, [line])).map(x => x.sub_item_id);
// what the phone works out from wr_my_scopes: contract, then the request's team, then position (wr_fits's own order)
const fitsFromMy = (my, folderId, teamId) => {
  const e = my.find(x => x.work_folder_id === folderId);
  if (!e) return [];
  const pickList = e.contract.length ? e.contract : (teamId && e.teams[teamId] && e.teams[teamId].length ? e.teams[teamId] : e.position);
  return e.scopes.map(s => s.sub_item_id).filter(id => pickList.includes(id));
};

// wr_my_line_states's entry without to_buy: exactly wr_line_state's answer.
const sansToBuy = (e) => { const { to_buy, ...rest } = e; return rest; };
await test('P1 a worker sees only their own lines\' states', async () => {
  const s = await states(WORKER);
  eq(Object.keys(s).sort(), [rW.line]);
  assert(s[rW.line].state && s[rW.line].why, J(s));
  assert(!(rW2.line in s) && !(rW3.line in s), 'someone else\'s line');
  eq(sansToBuy(s[rW.line]), await lineState(db, rW.line), 'the one rule');
  eq(s[rW.line].to_buy, true, 'nothing bought yet');
  // a team leader also sees the requests of a team they lead (as pr_my_requests does)
  const tl = await states(TL);
  eq(Object.keys(tl).sort(), [rW.line, rW2.line, rOther.line].sort(), 'leader: their team\'s requests');
  // the other company's worker, an office account and a non-requester are not served
  eq(Object.keys(await states(OTHERW)), []);
  await refused(states(OWNER), 'NOT_A_REQUESTER');
  await refused(states(STAFF), 'NOT_A_REQUESTER');
});

await test('P2 wr_my_scopes gives the phone the server\'s own fits', async () => {
  for (const [uid, r, f, t] of [[WORKER, rW, P, TEAM_TL], [W2, rW2, P, TEAM_TL], [W3, rW3, P, null], [W2, rOther, PAW, TEAM_TL]]) {
    const my = await myScopes(uid);
    eq(fitsFromMy(my, f, t), await serverFits(r.line), 'fits for ' + uid);
  }
  eq(await serverFits(rW.line), ['s-ceil'], 'sanity: contract wins');
  eq(await serverFits(rW2.line), ['s-wall', 's-roof'], 'sanity: team');
  eq(await serverFits(rW3.line), ['s-floor'], 'sanity: position');
  const my = await myScopes(WORKER);
  const e = my.find(x => x.work_folder_id === P);
  eq(e.scopes.map(s => s.sub_item_id), ['s-ceil', 's-wall', 's-floor', 's-roof']);
  eq(J(Object.entries(e.scopes[0]).sort()), J(Object.entries({ sub_item_id: 's-ceil', label: 'Ceiling Works', cost_label: 'ARCHITECTURAL' }).sort()));
  eq(Object.keys(e).sort(), ['contract', 'position', 'scopes', 'teams', 'work_folder_id']);
  eq(e.contract, ['s-ceil']); eq(e.position, ['s-floor']); eq(e.teams, {}, 'WORKER is in no team');
  const e2 = (await myScopes(W2)).find(x => x.work_folder_id === P);
  eq(e2.contract, []); eq(e2.position, []); eq(e2.teams, { [TEAM_TL]: ['s-wall', 's-roof'] });
  eq(my.map(x => x.work_folder_id).sort(), [P, PAW].sort(), 'only enabled projects among the destinations');
  assert(!my.some(x => x.work_folder_id === NOBOQ), 'a project that is off is not cached');
  await refused(myScopes(OWNER), 'NOT_A_REQUESTER');
  assert(!/amount|price|rate|total/i.test(J(my).replace(/cost_label/g, '')), 'a money-looking field');
});

// pick fixtures: a request with two "Pick a scope" lines (client_op_id known)
const CLIENT_OP = op();
const pickReq = await mkReq(WORKER, P, TEAM_TL, CLIENT_OP);
const line0 = pickReq.line;
const line1 = (await one(db, `insert into pr_lines (owner_id, request_id, description, unit, position) values ($1, $2, 'Sand', 'bag', 1) returning id`, [OWNER, pickReq.req])).id;
await db.query(`insert into pr_line_portions (owner_id, line_id, batch_id, quantity) values ($1, $2, $3, 5)`, [OWNER, line1, pickReq.batch]);
for (const l of [line0, line1]) {
  await db.query(`insert into wr_line_scopes (line_id, owner_id, work_folder_id, sub_item_id, pick_from, source) values ($1, $2, $3, null, '{s-wall,s-ceil}', 'none')
                  on conflict (line_id) do update set sub_item_id = null, pick_from = '{s-wall,s-ceil}', source = 'none'`, [l, OWNER, P]);
}
const pick = (uid, clientOp, picks, opId = op()) => callAs(uid, `select wr_pick_scopes($1, $2, $3::jsonb) r`, [opId, clientOp, J(picks)]);
const eventsOf = (l) => all(db, `select * from wr_line_scope_events where line_id = $1 and source = 'picked'`, [l]);

await test('P3 a pick applies to a Pick a scope line', async () => {
  assert((await lineState(db, line0)).why === 'pick_scope', 'precondition');
  const opId = op();
  const r = await pick(WORKER, CLIENT_OP, [{ position: 0, sub_item_id: 's-wall' }], opId);
  eq(r, { applied: 1, skipped: 0 });
  const g = await tagOf(line0);
  assert(g.source === 'picked' && g.sub_item_id === 's-wall' && g.pick_from.length === 0, J(g));
  eq((await eventsOf(line0)).length, 1);
  const ev = (await eventsOf(line0))[0];
  assert(ev.actor_id === WORKER && ev.to_sub_item === 's-wall' && ev.owner_id === OWNER, J(ev));
  assert((await lineState(db, line0)).why === 'not_started', 'the line now follows its scope');
  eq(await pick(WORKER, CLIENT_OP, [{ position: 0, sub_item_id: 's-ceil' }], opId), { applied: 1, skipped: 0 }, 'a retry answers the first answer');
  assert((await tagOf(line0)).sub_item_id === 's-wall' && (await eventsOf(line0)).length === 1, 'the retry changed something');
});

await test('P4 an office tag is never overwritten by a late pick; other picks are skipped silently', async () => {
  await db.query(`update wr_line_scopes set sub_item_id = 's-ceil', source = 'office', pick_from = '{}' where line_id = $1`, [line1]);
  eq(await pick(WORKER, CLIENT_OP, [{ position: 1, sub_item_id: 's-wall' }]), { applied: 0, skipped: 1 });
  const g = await tagOf(line1);
  assert(g.sub_item_id === 's-ceil' && g.source === 'office', J(g));
  eq((await eventsOf(line1)).length, 0);
  // a scope outside the candidate list, a position with no line, malformed picks, an already picked line
  await db.query(`update wr_line_scopes set sub_item_id = null, source = 'none', pick_from = '{s-wall,s-ceil}' where line_id = $1`, [line1]);
  eq(await pick(WORKER, CLIENT_OP, [{ position: 1, sub_item_id: 's-floor' }, { position: 9, sub_item_id: 's-wall' }, { position: 'x' }, 5, { position: 0, sub_item_id: 's-wall' }]),
     { applied: 0, skipped: 5 });
  assert((await tagOf(line1)).source === 'none', 'a bad pick changed the line');
  // a candidate that has left the BOQ is skipped
  await db.query(`update wr_line_scopes set pick_from = '{s-gone,s-ceil}' where line_id = $1`, [line1]);
  eq(await pick(WORKER, CLIENT_OP, [{ position: 1, sub_item_id: 's-gone' }]), { applied: 0, skipped: 1 });
  eq(await pick(WORKER, CLIENT_OP, [{ position: 1, sub_item_id: 's-ceil' }]), { applied: 1, skipped: 0 });
  await refused(pick(WORKER, op(), []), 'NOT_FOUND');
  await refused(pick(W2, CLIENT_OP, [{ position: 0, sub_item_id: 's-wall' }]), 'NOT_FOUND', 'someone else\'s request');
  await refused(pick(OTHERW, CLIENT_OP, []), 'NOT_FOUND');
  await refused(pick(OWNER, CLIENT_OP, []), 'NOT_A_REQUESTER');
  await refused(callAs(WORKER, `select wr_pick_scopes(null, $1, '[]'::jsonb) r`, [CLIENT_OP]), 'BAD_OPERATION');
  await refused(callAs(WORKER, `select wr_pick_scopes($1, $2, '{}'::jsonb) r`, [op(), CLIENT_OP]), 'BAD_PICKS');
});

const teamScopes = (uid) => callAs(uid, `select wr_team_scopes() r`);
const teamSet = (uid, f, sub, started, opId = op(), note = '') => callAs(uid, `select wr_team_set_scope($1, $2, $3, $4, $5) r`, [opId, f, sub, started, note]);
const scopesOf = (ts) => ts.folders.flatMap(f => f.groups.flatMap(g => g.scopes.map(s => s.sub_item_id)));

// open lines on P for the counts: Wall Works (two), Roof Works (one), Ceiling (one)
for (const [sid, n] of [['s-wall', 2], ['s-roof', 1], ['s-ceil', 1]]) {
  for (let i = 0; i < n; i++) { const l = (await request(db, P, { requester: W2 })).line; await tag(db, l, P, sid); }
}
await test('P5 a leader sees only their teams\' scopes', async () => {
  const ts = await teamScopes(TL);
  eq(ts.folders.map(f => f.work_folder_id), [P, PAW]);
  eq(scopesOf(ts), ['s-wall', 's-roof', 's-aw']);
  const f = ts.folders[0];
  assert(f.project_name === 'Project P' && f.work_name === 'Main Contract' && J(f.team_names) === '["Team Wall"]', J(f));
  eq(ts.folders[1].work_name, 'Additional Works');
  eq(ts.folders[1].project_name, 'Project P');
  eq(f.groups.map(g => g.cost_label), ['ARCHITECTURAL', 'ROOFING']);
  const wall = f.groups[0].scopes[0], roof = f.groups[1].scopes[0];
  assert(wall.state === 'not_started' && wall.now === 0 && wall.hold >= 2 && wall.changed_by_name === null, J(wall));
  assert(roof.hold === 1 && num(roof.pct) === 40, J(roof));
  eq(f.tiles, { now: 0, hold: wall.hold + roof.hold });
  eq(Object.keys(wall).sort(), ['changed_at', 'changed_by_name', 'hold', 'label', 'now', 'pct', 'state', 'sub_item_id']);
  eq(scopesOf(await teamScopes(TL2)), ['s-ceil'], 'another leader: only their own');
  eq((await teamScopes(WORKER)).folders, [], 'a worker leads nothing');
  eq((await teamScopes(OWNER)).folders, [], 'an office account leads nothing');
  assert(!/amount|price|rate|total|salary/i.test(J(ts)), 'a money-looking field');
});

await test('P7 a named leader without the role (or with a switched-off account) is refused', async () => {
  const opId = op();
  const first = await teamSet(TL2, P, 's-ceil', true, opId, 'ready');
  assert(first.state === 'started' && first.changed_via === 'phone' && first.changed_by_name === 'Tess Lead', J(first));
  eq(await teamSet(TL2, P, 's-ceil', true, opId), first, 'same op replays');
  await callAs(OWNER, `select wr_set_scope($1, $2, 's-ceil', false) r`, [op(), P]);
  await db.query(`update profiles set role = 'worker' where id = $1`, [TL2]);
  await refused(teamSet(TL2, P, 's-ceil', true), 'NOT_TEAM_SCOPE');
  eq((await teamScopes(TL2)).folders, [], 'no scopes either');
  await refused(teamSet(TL2, P, 's-ceil', true, opId), 'NOT_TEAM_SCOPE', 'a replay is refused too once the leadership is gone');
  await db.query(`update profiles set role = 'teamLeader' where id = $1`, [TL2]);
  await db.query(`update profiles set status = 'inactive' where id = $1`, [TLOFF]);
  await refused(teamSet(TLOFF, P, 's-roof', true), 'NOT_TEAM_SCOPE');
  eq((await teamScopes(TLOFF)).folders, []);
  assert((await one(db, `select state from wr_scopes where work_folder_id = $1 and sub_item_id = 's-roof'`, [P])).state === 'not_started', 'a refused call started a scope');
});

await test('P6 a former leader is refused', async () => {
  await refused(teamSet(TLG, P, 's-wall', true), 'NOT_TEAM_SCOPE', 'not assigned to their team yet');
  await asg(P, 's-wall', TEAM_G);
  assert((await teamSet(TLG, P, 's-wall', true)).state === 'started', 'sanity: a leader of an assigned scope may switch it');
  await teamSet(TLG, P, 's-wall', false);
  await db.query(`update pr_team_members set removed_at = now() where team_id = $1 and worker_id = $2`, [TEAM_G, TLG]);
  await refused(teamSet(TLG, P, 's-wall', true), 'NOT_TEAM_SCOPE');
  eq((await teamScopes(TLG)).folders, []);
  assert((await one(db, `select state from wr_scopes where work_folder_id = $1 and sub_item_id = 's-wall'`, [P])).state === 'not_started', 'a former leader started a scope');
});

await test('P11 a leader acts only on their own team\'s scopes, on projects of their company that are on', async () => {
  await refused(teamSet(TL, P, 's-ceil', true), 'NOT_TEAM_SCOPE', 'another team\'s scope');
  await refused(teamSet(TL, P, 's-floor', true), 'NOT_TEAM_SCOPE', 'a position scope');
  await refused(teamSet(TL, P, 's-nope', true), 'NOT_TEAM_SCOPE', 'not assigned');
  await refused(teamSet(TL, NOBOQ, 's-wall', true), 'NOT_TEAM_SCOPE', 'another project');
  await refused(teamSet(WORKER, P, 's-wall', true), 'NOT_TEAM_SCOPE');
  await refused(teamSet(OWNER, P, 's-wall', true), 'NOT_TEAM_SCOPE', 'the office uses wr_set_scope');
  await refused(teamSet(OTHERW, P, 's-wall', true), 'NOT_TEAM_SCOPE');
  await refused(callAs(TL, `select wr_team_set_scope(null, $1, 's-wall', true, '') r`, [P]), 'BAD_OPERATION');
  await refused(teamSet(TL, P, 's-wall', true, op(), 'x'.repeat(301)), 'BAD_NOTE');
  await db.query(`delete from wr_folders where work_folder_id = $1`, [PAW]);
  await refused(teamSet(TL, PAW, 's-aw', true), 'WR_OFF', 'Work Readiness is off there');
  eq(scopesOf(await teamScopes(TL)), ['s-wall', 's-roof']);
  await enable(db, PAW);
});

// ── Project T: purchases (P8, P9) ───────────────────────────────────
async function period(d, folderId, budget = 100000) {
  const id = (await one(d, `insert into projects (owner_id, folder_id, month, year, funding_type, billing_number)
                            values ($1, $2, 'October', 2026, 'progress', 1) returning id`, [OWNER, folderId])).id;
  await d.query(`insert into project_budgets values ($1, $2, $3)`, [id, OWNER, budget]);
  return id;
}
function pbody(lines, extra = {}) {
  const total = lines.reduce((s, l) => s + l.amount, 0);
  return { source: 'purchasing', purchase_date: '2026-10-14', date_time: '2026-10-14T09:30', supplier: 'Wilcon', notes: '', payment_method: 'CASH', docs: {},
           ...extra, receipt_total: Math.round(total * 100) / 100, lines: lines.map(l => ({ destination: 'project', category: 'Materials', unit: 'bag', ...l })) };
}
const plainRecord = (uid, b, opId = op()) => callAs(uid, `select pur_record($1, $2::jsonb) r`, [opId, J(b)]);
const wrRecord = (uid, b, reasons, opId = op()) => callAs(uid, `select wr_pur_record($1, $2::jsonb, $3::jsonb) r`, [opId, J(b), J(reasons)]);
const earlyRows = (pid) => all(db, `select * from wr_early_buys where purchase_id = $1 order by request_line_id`, [pid]);
const earlyFor = (pid, line) => one(db, `select * from wr_early_buys where purchase_id = $1 and request_line_id = $2`, [pid, line]);
const lineBody = (f, line, q) => ({ folder_id: f, item_name: 'Cement', quantity: q, amount: q * 250, request_line_id: line });

await period(db, T);
await enable(db, T);
await seedScope(db, T, 't-wall', 'Wall Works'); await seedScope(db, T, 't-floor', 'Floor Works');
await asg(T, 't-wall', TEAM_TL);
await as(db, OWNER);
await db.query(`select pur_set_buyer($1, true)`, [BUYER]);
const mkT = async (desc) => { const l = (await request(db, T, { requester: WORKER, description: desc, quantity: 10 })).line; await tag(db, l, T, 't-wall'); return l; };
const tA = await mkT('Cement'), tB = await mkT('Sand');

await test('P8 a queued phone purchase sent after the scope started makes no early-buy row', async () => {
  const started = await teamSet(TL, T, 't-wall', true);
  assert(started.state === 'started', J(started));
  const body = { ...pbody([lineBody(T, tA, 2)]), source: 'workmate', docs: { po_image_url: 'https://example.test/receipt.jpg' } };
  const r = await wrRecord(BUYER, body, { [tA]: 'sale ends Saturday' });
  eq(await earlyRows(r.purchase_id), []);
  assert((await one(db, `select source from purchases where id = $1`, [r.purchase_id])).source === 'workmate', 'source');
  assert((await lineState(db, tA)).state === 'now', 'the line reads Can buy now');
});

await test('P9 an old app\'s purchase lands as Reason missing', async () => {
  await teamSet(TL, T, 't-wall', false);   // switched back: Sand is on hold again
  const body = { ...pbody([lineBody(T, tB, 1)]), source: 'workmate', docs: { po_image_url: 'https://example.test/receipt.jpg' } };
  const r = await plainRecord(BUYER, body);
  const e = await earlyFor(r.purchase_id, tB);
  assert(e && e.reason === null && e.via === 'phone' && e.scope_label === 'Wall Works', J(e));
});

// ── The office: started from a phone ────────────────────────────────
const officeCounts = (uid = OWNER) => callAs(uid, `select wr_counts() r`);
const markSeen = (uid = OWNER, opId = op()) => callAs(uid, `select wr_mark_seen($1) r`, [opId]);
const starts = (uid = OWNER) => callAs(uid, `select wr_phone_starts() r`);

await test('P10 phone starts show to the office until Seen', async () => {
  await markSeen(OWNER); await markSeen(STAFF);
  eq(await starts(OWNER), []);
  const c0 = await officeCounts(OWNER);
  eq(Object.keys(c0).sort(), ['needs_scope', 'phone_unseen']);
  assert(c0.phone_unseen === 0, J(c0));
  await teamSet(TL, P, 's-wall', true, op(), 'crew is on site');
  assert((await officeCounts(OWNER)).phone_unseen === 1, 'owner sees it');
  assert((await officeCounts(STAFF)).phone_unseen === 1, 'every office account has its own mark');
  const list = await starts(STAFF);
  assert(list.length === 1, J(list));
  const s = list[0];
  assert(s.sub_item_id === 's-wall' && s.label === 'Wall Works' && s.to_state === 'started' && s.from_state === 'not_started' && s.note === 'crew is on site'
         && s.project_name === 'Project P' && s.work_name === 'Main Contract' && s.actor_name === 'Tony Lead' && s.work_folder_id === P && s.created_at, J(s));
  // an office switch is not a phone start
  await callAs(OWNER, `select wr_set_scope($1, $2, 's-roof', true) r`, [op(), P]);
  assert((await officeCounts(OWNER)).phone_unseen === 1, 'an office change is not a phone start');
  // the same state again writes no event
  await teamSet(TL, P, 's-wall', true);
  assert((await officeCounts(OWNER)).phone_unseen === 1, 'no change, no event');
  const seenOp = op();
  const m = await markSeen(OWNER, seenOp);
  assert(m.seen_at, J(m));
  assert((await officeCounts(OWNER)).phone_unseen === 0 && (await starts(OWNER)).length === 0, 'Seen clears it for this account');
  assert((await officeCounts(STAFF)).phone_unseen === 1, 'and only for this account');
  eq(await markSeen(OWNER, seenOp), m, 'same op replays');
  await teamSet(TL, P, 's-wall', false);   // switched back counts as a phone start too
  assert((await officeCounts(OWNER)).phone_unseen === 1, 'a new start after Seen shows again');
  await markSeen(STAFF);
  assert((await officeCounts(STAFF)).phone_unseen === 0);
  // the needs-scope count of 0124 is unchanged in meaning
  const want = num((await one(db, `select count(*) n from (select o.line_id from wr_folders f cross join lateral wr_open_lines(f.work_folder_id) o
      where f.owner_id = $1 and f.enabled and o.still > 0 and wr_line_state(o.line_id) ->> 'why' in ('needs_scope', 'pick_scope', 'gone')) x`, [OWNER])).n);
  assert((await officeCounts(OWNER)).needs_scope === want, 'needs_scope');
});

await test('P12 the office functions refuse workers, leaders and another company', async () => {
  for (const uid of [WORKER, TL, OTHERW]) {
    await refused(starts(uid), 'OFFICE_REQUIRED');
    await refused(markSeen(uid), 'OFFICE_REQUIRED');
    await refused(officeCounts(uid), 'OFFICE_REQUIRED');
  }
  // another company's office sees nothing of this company's phone starts
  assert((await officeCounts(OTHER)).phone_unseen === 0 && (await starts(OTHER)).length === 0, 'cross-company');
  await refused(callAs(OWNER, `select wr_mark_seen(null) r`), 'BAD_OPERATION');
});

await test('P13 grants: authenticated only, never anon / public; wr_seen is closed; wr_leader_teams is internal', async () => {
  for (const f of ['wr_my_line_states()', 'wr_my_scopes()', 'wr_pick_scopes(uuid,uuid,jsonb)', 'wr_team_scopes()', 'wr_team_set_scope(uuid,uuid,text,boolean,text)',
                   'wr_phone_starts()', 'wr_mark_seen(uuid,timestamptz)', 'wr_counts()']) {
    const r = await one(db, `select has_function_privilege('authenticated', $1, 'execute') a, has_function_privilege('anon', $1, 'execute') b`, [f]);
    eq([f, r.a, r.b], [f, true, false]);
  }
  const r = await one(db, `select has_function_privilege('authenticated', 'wr_leader_teams()', 'execute') a, has_function_privilege('anon', 'wr_leader_teams()', 'execute') b`);
  eq([r.a, r.b], [false, false]);
  const t = await one(db, `select relrowsecurity rls, (select count(*) from pg_policies where tablename = 'wr_seen') n,
    has_table_privilege('authenticated', 'wr_seen', 'select') a, has_table_privilege('anon', 'wr_seen', 'select') b from pg_class where relname = 'wr_seen'`);
  eq([t.rls, num(t.n), t.a, t.b], [true, 0, false, false]);
});

await test('P14 no money, no BOQ write: boq_documents byte-identical; 0126 names no money table, no BOQ write, no pur_ function', async () => {
  eq(await boqRows(), boqSnap);
  const src = M126.replace(/--.*$/gm, '');
  assert(!/\b(expenses|payroll|purchases|purchase_lines|project_budgets)\b/i.test(src), 'a money table is named in 0126');
  assert(!/(insert into|update|delete from)\s+boq_documents/i.test(src), 'a BOQ write');
  assert(!/pur_/i.test(src), '0126 touches no pur_* function');
});

await test('P15 Seen covers only what the office showed: a start after p_upto stays unseen; a mark never moves back or past now', async () => {
  const pause = () => new Promise(r => setTimeout(r, 25));
  await markSeen(OWNER);
  await pause();
  await teamSet(TL, P, 's-wall', true, op(), 'first');
  await pause();
  const shown = await starts(OWNER);
  assert(shown.length === 1 && shown[0].note === 'first', J(shown));
  const upto = shown[0].created_at;
  await pause();
  await teamSet(TL, P, 's-roof', false, op(), 'second');   // arrives after the screen loaded
  assert((await officeCounts(OWNER)).phone_unseen === 2);
  const m = await callAs(OWNER, `select wr_mark_seen($1, $2::timestamptz) r`, [op(), upto]);
  assert(new Date(m.seen_at).getTime() === new Date(upto).getTime(), 'seen_at is the cut-off: ' + J(m) + ' vs ' + upto);
  const left = await starts(OWNER);
  assert(left.length === 1 && left[0].note === 'second' && (await officeCounts(OWNER)).phone_unseen === 1, J(left));
  // an older cut-off later does not move the mark back
  const back = await callAs(OWNER, `select wr_mark_seen($1, $2::timestamptz) r`, [op(), new Date(new Date(upto).getTime() - 86400e3).toISOString()]);
  assert(new Date(back.seen_at).getTime() === new Date(upto).getTime(), 'moved backwards: ' + J(back));
  assert((await officeCounts(OWNER)).phone_unseen === 1, 'an old cut-off un-saw something');
  // a cut-off in the future is held at now
  const fut = await callAs(OWNER, `select wr_mark_seen($1, now() + interval '1 day') r`, [op()]);
  assert(new Date(fut.seen_at).getTime() <= Date.now() + 1000, 'past now: ' + J(fut));
  assert((await officeCounts(OWNER)).phone_unseen === 0);
});

await test('P16 same op id with different arguments answers the first result and writes nothing more', async () => {
  const opId = op();
  const first = await teamSet(TL, P, 's-wall', false, opId, 'back');
  assert(first.state === 'not_started', J(first));
  const n = async () => num((await one(db, `select count(*) n from wr_scope_events where work_folder_id = $1 and sub_item_id = 's-wall' and via = 'phone'`, [P])).n);
  const before = await n();
  eq(await teamSet(TL, P, 's-wall', true, opId, 'different'), first);
  eq(await n(), before);
  assert((await one(db, `select state from wr_scopes where work_folder_id = $1 and sub_item_id = 's-wall'`, [P])).state === 'not_started', 'the replay switched the scope');
});

await test('P17 an account with no Seen mark sees and counts only the last 14 days of phone starts', async () => {
  const c0 = (await officeCounts(BUYER)).phone_unseen, l0 = (await starts(BUYER)).length;
  assert(c0 === l0 && c0 > 0, 'sanity: ' + c0 + ' vs ' + l0);
  await db.query(`insert into wr_scope_events (owner_id, work_folder_id, sub_item_id, label, from_state, to_state, via, note, actor_id, created_at)
    values ($1, $2, 's-wall', 'Wall Works', 'not_started', 'started', 'phone', 'old-marker', $3, now() - interval '20 days')`, [OWNER, P, TL]);
  eq((await officeCounts(BUYER)).phone_unseen, c0, 'a 20-day-old start was counted');
  const list = await starts(BUYER);
  assert(list.length === l0 && !list.some(x => x.note === 'old-marker'), 'a 20-day-old start was listed');
  await db.query(`insert into wr_scope_events (owner_id, work_folder_id, sub_item_id, label, from_state, to_state, via, note, actor_id, created_at)
    values ($1, $2, 's-wall', 'Wall Works', 'not_started', 'started', 'phone', 'recent-marker', $3, now() - interval '10 days')`, [OWNER, P, TL]);
  eq((await officeCounts(BUYER)).phone_unseen, c0 + 1);
  assert((await starts(BUYER)).some(x => x.note === 'recent-marker'), 'a 10-day-old start was not listed');
});

// ── Final review fixes (30 Nov 2026) ────────────────────────────────
const W5 = '00000000-0000-0000-0000-0000000000b5';      // a worker in no team, no position, no contract
const TLNULL = '00000000-0000-0000-0000-0000000000a5';  // leads TEAM_NULL; profile status left null
await db.exec(`insert into profiles (id, role, owner_id, status, allowed_modules, email, display_name, position) values
  ('${W5}', 'worker', '${OWNER}', 'active', null, null, 'Vic', null),
  ('${TLNULL}', 'teamLeader', '${OWNER}', null, null, null, 'Nora Lead', null)`);
const openStill = async (f) => Object.fromEntries((await all(db, `select line_id, still from wr_open_lines($1)`, [f])).map(x => [x.line_id, num(x.still) > 0]));

await test('P18 (final I1) only the open lines of the caller\'s requests, each with to_buy = Still to buy > 0 by wr_open_lines\' own rule', async () => {
  const mk = async (f, desc, sid) => { const r = await request(db, f, { requester: W5, description: desc, quantity: 10 }); if (sid) await tag(db, r.line, f, sid); return r; };
  const a = await mk(T, 'Cement', 't-floor');      // bought in full, scope not started
  const b = await mk(T, 'Sand', 't-floor');        // arranged by the office, nothing bought
  const c = await mk(T, 'Cement', null);           // bought in full, no scope (needs_scope)
  const f = await mk(T, 'Cement', 't-floor');      // 4 of 10 bought
  const d = await mk(T, 'Gravel', 't-floor');      // the line is cancelled
  const e = await mk(T, 'Hollow blocks', 't-floor');   // the whole request is cancelled
  const off = await mk(NOBOQ, 'Cement', null);     // a project that is off
  const NB2 = await folder(db, 'Project On No Boq'); await enable(db, NB2);
  const noBoq = await mk(NB2, 'Cement', null);     // switched on, but no BOQ
  const tool = (await one(db, `insert into pr_lines (owner_id, request_id, position, kind, description, unit) values ($1, $2, 1, 'tool', 'Grinder', 'pc') returning id`, [OWNER, f.req])).id;
  await db.query(`insert into pr_line_portions (owner_id, line_id, batch_id, quantity) values ($1, $2, $3, 1)`, [OWNER, tool, f.batch]);
  await db.query(`update pr_lines set status = 'cancelled' where id = $1`, [d.line]);
  await db.query(`update pr_requests set status = 'cancelled' where id = $1`, [e.req]);
  await db.query(`update pr_line_portions set arranged_at = now(), arranged_by = $1 where line_id = $2`, [OWNER, b.line]);
  await plainRecord(BUYER, pbody([lineBody(T, a.line, 10), lineBody(T, c.line, 10), lineBody(T, f.line, 4)]));

  const s = await states(W5);
  eq(Object.keys(s).sort(), [a.line, b.line, c.line, f.line].sort(), 'open material lines of submitted requests on projects that are on, only');
  const still = await openStill(T);
  for (const l of [a.line, b.line, c.line, f.line]) {
    eq(Object.keys(s[l]).sort(), ['scope_name', 'state', 'sub_item_id', 'to_buy', 'why'], 'keys of ' + l);
    eq(sansToBuy(s[l]), await lineState(db, l), 'wr_line_state unchanged for ' + l);
    eq(s[l].to_buy, still[l], 'to_buy is wr_open_lines\' still > 0 for ' + l);
  }
  eq([s[a.line].to_buy, s[b.line].to_buy, s[c.line].to_buy, s[f.line].to_buy], [false, true, false, true], 'bought / arranged only / bought, no scope / part bought');
  eq([s[a.line].why, s[b.line].why, s[c.line].why], ['not_started', 'not_started', 'needs_scope']);
  for (const gone of [d.line, e.line, off.line, noBoq.line, tool]) assert(!(gone in s), 'listed: ' + gone);
});

await test('P19 (final 7) the leader rule is the office\'s own: a null status counts as active; a switched-off account is refused', async () => {
  const TEAM_NULL = await team('Team Null', TLNULL);
  await asg(T, 't-floor', TEAM_NULL);
  // the office's reading (pr_office_teams' leader_problem) has nothing against this leader
  eq((await one(db, `select pr_is_current_leader($1, $2) b`, [TEAM_NULL, TLNULL])).b, true, 'pr_is_current_leader');
  eq(scopesOf(await teamScopes(TLNULL)), ['t-floor'], 'a null-status leader sees their team\'s scopes');
  const on = await teamSet(TLNULL, T, 't-floor', true);
  assert(on.state === 'started' && on.changed_by_name === 'Nora Lead', J(on));
  eq((await teamSet(TLNULL, T, 't-floor', false)).state, 'not_started');
  await db.query(`update profiles set status = 'inactive' where id = $1`, [TLNULL]);
  await refused(teamSet(TLNULL, T, 't-floor', true), 'NOT_TEAM_SCOPE', 'switched off');
  eq((await teamScopes(TLNULL)).folders, [], 'switched off: nothing listed');
  const src = (await one(db, `select prosrc s from pg_proc where proname = 'wr_leader_teams'`)).s;
  assert(src.includes('pr_is_current_leader(') && !/status|role/.test(src.replace(/--[^\n]*/g, '')), 'wr_leader_teams has its own role / status test: ' + src);
});

await test('P20 (final I2) wr_my_line_states on a 300-scope BOQ: wr_on once per project, projects that are off skipped, open lines only (timing)', async () => {
  const BIG = await folder(db, 'Project Big');
  const W6 = '00000000-0000-0000-0000-0000000000b6';
  await db.exec(`insert into profiles (id, role, owner_id, status, allowed_modules, email, display_name, position) values ('${W6}', 'worker', '${OWNER}', 'active', null, null, 'Big Worker', null)`);
  const costs = Array.from({ length: 10 }, (_, c) => ({ id: 'bc-' + c, label: 'COST ' + c, divisionNo: String(c),
    subItems: Array.from({ length: 30 }, (_, i) => { const id = 'b-' + (c * 30 + i); return { id, label: 'Scope ' + id, lineItems: [lineItem(id), lineItem(id + 'x')] }; }) }));
  await setBoq(db, BIG, costs);
  // the live tables carry 0085's indexes; the suite's stand-ins do not
  await db.exec(`create index if not exists pr_lines_request on pr_lines (request_id);
                 create index if not exists pr_line_portions_line on pr_line_portions (line_id);`);
  const batch = (await one(db, `select pr_batch_for($1, now()) b`, [OWNER])).b;
  // Lines first, the switch last (as Turn on finds them): no per-line autopick in the set-up.
  // W6: 70 requests on BIG (3 lines each; some cancelled, some tools), then 30 newer on a project that is off.
  await db.query(`insert into pr_requests (owner_id, requester_id, folder_id, work_folder_id, received_at)
                  select $1, $2, $3, $3, now() - interval '1 day' - (g || ' minutes')::interval from generate_series(1, 70) g`, [OWNER, W6, BIG]);
  await db.query(`insert into pr_requests (owner_id, requester_id, folder_id, work_folder_id, received_at)
                  select $1, $2, $3, $3, now() - (g || ' minutes')::interval from generate_series(1, 30) g`, [OWNER, W6, NOBOQ]);
  // 40 older ones on BIG, past the last 100
  await db.query(`insert into pr_requests (owner_id, requester_id, folder_id, work_folder_id, received_at)
                  select $1, $2, $3, $3, now() - interval '30 days' - (g || ' minutes')::interval from generate_series(1, 40) g`, [OWNER, W6, BIG]);
  await db.query(`insert into pr_lines (owner_id, request_id, position, kind, description, unit, status)
                  select $1, r.id, p, case when p = 2 and row_number() over (order by r.id) % 5 = 0 then 'tool' else 'material' end,
                         'Item ' || p, 'bag', case when p = 1 and row_number() over (order by r.id) % 4 = 0 then 'cancelled' else 'open' end
                    from pr_requests r cross join generate_series(0, 2) p where r.requester_id = $2`, [OWNER, W6]);
  // someone else's 300 open lines on BIG (wr_open_lines reads the whole project)
  await db.query(`insert into pr_requests (owner_id, requester_id, folder_id, work_folder_id) select $1, $2, $3, $3 from generate_series(1, 100)`, [OWNER, W2, BIG]);
  await db.query(`insert into pr_lines (owner_id, request_id, position, description, unit)
                  select $1, r.id, p, 'Other ' || p, 'bag' from pr_requests r cross join generate_series(0, 2) p where r.requester_id = $2 and r.work_folder_id = $3`, [OWNER, W2, BIG]);
  await db.query(`insert into pr_line_portions (owner_id, line_id, batch_id, quantity)
                  select $1, l.id, $2, 5 from pr_lines l join pr_requests r on r.id = l.request_id where r.work_folder_id in ($3, $4)`, [OWNER, batch, BIG, NOBOQ]);
  await db.query(`insert into wr_line_scopes (line_id, owner_id, work_folder_id, sub_item_id, source)
                  select l.id, $1, $2, 'b-' || (row_number() over (order by l.id) % 300), 'office'
                    from pr_lines l join pr_requests r on r.id = l.request_id where r.work_folder_id = $2 and l.kind = 'material'`, [OWNER, BIG]);
  await db.query(`insert into wr_scopes (owner_id, work_folder_id, sub_item_id, label, state)
                  select $1, $2, 'b-' || g, 'Scope b-' || g, case when g % 2 = 0 then 'started' else 'not_started' end from generate_series(0, 299) g`, [OWNER, BIG]);
  await enable(db, BIG);

  const want = (await all(db, `select l.id from pr_lines l join pr_requests r on r.id = l.request_id
                                where r.requester_id = $1 and r.work_folder_id = $2 and r.received_at > now() - interval '2 days'
                                  and r.status = 'submitted' and l.status = 'open' and l.kind = 'material'`, [W6, BIG])).map(x => x.id).sort();
  const times = [];
  let s;
  for (let i = 0; i < 3; i++) {
    await as(db, W6);
    const t0 = performance.now();
    s = (await one(db, `select wr_my_line_states() r`)).r;
    times.push(performance.now() - t0);
  }
  times.sort((x, y) => x - y);
  console.log('       wr_my_line_states: ' + Object.keys(s).length + ' open lines of 210 on a 300-scope BOQ (+ 90 lines on a project that is off, 120 past the last 100, 300 of another worker) — median ' + times[1].toFixed(0) + ' ms (runs: ' + times.map(t => t.toFixed(0)).join(', ') + ' ms)');
  eq(Object.keys(s).sort(), want, 'open material lines of the last 100 requests, on projects that are on');
  const still = await openStill(BIG);
  const lineStates = Object.fromEntries((await all(db, `select x::text id, wr_line_state(x) s from unnest($1::uuid[]) x`, [want])).map(r => [r.id, r.s]));
  for (const l of want) {
    eq(sansToBuy(s[l]), lineStates[l], 'state of ' + l);
    eq(s[l].to_buy, still[l], 'to_buy of ' + l);
  }
  // The open rule and Still to buy are wr_open_lines' own, word for word: a change to either breaks this.
  const srcOf = async (fn) => (await one(db, `select prosrc s from pg_proc where proname = $1`, [fn])).s.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ');
  const mine = await srcOf('wr_my_line_states'), openSrc = await srcOf('wr_open_lines');
  const stillExpr = openSrc.match(/\(select coalesce\(sum\(greatest\(0, p\.quantity - p\.pending_reduction - pr_portion_bought\(p\.id\)\)\), 0\) from pr_line_portions p where p\.line_id = pl\.id\)/);
  const openRule = openSrc.match(/from pr_lines pl join pr_requests r on r\.id = pl\.request_id where r\.work_folder_id = p_folder and (.*)$/);
  assert(stillExpr && openRule, 'wr_open_lines changed: ' + openSrc);
  assert(mine.includes(stillExpr[0]), 'Still to buy differs from wr_open_lines\'');
  assert(mine.includes('from pr_lines pl join pr_requests r on r.id = pl.request_id where r.work_folder_id = f.work_folder_id and ' + openRule[1].trim()),
         'the open rule differs from wr_open_lines\': ' + openRule[1]);
  eq([(mine.match(/wr_on\(/g) || []).length, (mine.match(/wr_line_state\(/g) || []).length], [1, 1], 'one wr_on (per project), one wr_line_state call site');
  assert(!/wr_boq_ids|wr_boq_scopes|wr_has_boq/.test(mine), 'wr_line_state\'s rule copied');
  assert(times[1] < 20000, 'too slow: ' + times[1] + ' ms');
});

await test('P21 (final 10) wr_phone_starts lists the newest 100 only, newest first; the count still counts them all', async () => {
  await db.query(`insert into wr_seen (office_id, owner_id, seen_at) values ($1, $2, now() - interval '30 days')
                  on conflict (office_id) do update set seen_at = excluded.seen_at`, [BUYER, OWNER]);
  const before = (await officeCounts(BUYER)).phone_unseen;
  await db.query(`insert into wr_scope_events (owner_id, work_folder_id, sub_item_id, label, from_state, to_state, via, note, actor_id, created_at)
                  select $1, $2, 's-wall', 'Wall Works', 'not_started', 'started', 'phone', 'bulk-' || g, $3, now() - interval '20 days' + (g || ' minutes')::interval
                    from generate_series(1, 130) g`, [OWNER, P, TL]);
  const list = await starts(BUYER);
  eq(list.length, 100, 'capped at 100');
  const at = list.map(x => new Date(x.created_at).getTime());
  assert(at.every((t, i) => i === 0 || at[i - 1] >= t), 'newest first');
  const all130 = (await all(db, `select created_at from wr_scope_events where owner_id = $1 and via = 'phone' and created_at > now() - interval '30 days' order by created_at desc limit 100`, [OWNER])).map(x => new Date(x.created_at).getTime());
  eq(at, all130, 'the newest 100');
  eq((await officeCounts(BUYER)).phone_unseen, before + 130, 'the count is not capped');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) { console.log('\nFAILURES:\n  ' + failures.join('\n  ')); process.exit(1); }
