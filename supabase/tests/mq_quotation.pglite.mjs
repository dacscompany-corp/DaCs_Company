// ════════════════════════════════════════════════════════════════════
// MATERIALS QUOTATION (0127 + 0139) — SERVER TESTS ON PGLITE
//   node supabase/tests/mq_quotation.pglite.mjs
//
// Runs migrations 0085 … 0109, then Work Readiness 0124 + 0125 + 0126, then
// 0127 and 0139 VERBATIM on PGlite (PostgreSQL in memory), over the 2C suite's tables
// and helpers. Nothing here talks to the live database.
// Spec: docs/superpowers/specs/2026-11-26-materials-quotation-design.md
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
const M127 = mig('0127_materials_quotation.sql');
const M139 = mig('0139_mq_hand_picked_items.sql');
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

const OWNER = '00000000-0000-0000-0000-00000000000a';   // the main owner
const STAFF = '00000000-0000-0000-0000-00000000000b';   // office staff, no Buyer switch
const STAFF2 = '00000000-0000-0000-0000-000000000012';
const SUB = '00000000-0000-0000-0000-000000000013';     // owner role with owner_id set (not the main owner)
const WORKER = '00000000-0000-0000-0000-00000000000c';
const TL = '00000000-0000-0000-0000-0000000000a1';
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
const num = (x) => (x === null || x === undefined ? x : Number(x));
const J = (o) => JSON.stringify(o);

async function fresh() {
  const db = new PGlite();
  await db.exec(BASE);
  await db.exec(M96);
  await db.exec(prBase(ROOT));
  await db.exec(CATALOG_0085);
  await db.exec(fnText(M90, 'pr_clean_aliases'));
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
  await db.exec(M127);
  await db.exec(M139);
  await db.exec(`insert into profiles (id, role, owner_id, status, allowed_modules, email, display_name) values
    ('${OWNER}', 'owner', null, 'active', null, 'admin@dacs.test', 'Owner'),
    ('${STAFF}', 'staff', '${OWNER}', 'active', null, 'staff@dacs.test', 'Ana'),
    ('${STAFF2}', 'staff', '${OWNER}', 'active', null, 'staff2@dacs.test', 'Ben'),
    ('${SUB}', 'owner', '${OWNER}', 'active', null, 'sub@dacs.test', 'Sub'),
    ('${WORKER}', 'worker', '${OWNER}', 'active', null, null, 'Mark'),
    ('${TL}', 'teamLeader', '${OWNER}', 'active', null, null, 'Tony'),
    ('${OTHER}', 'owner', null, 'active', null, 'other@x.test', 'Olga');`);
  return db;
}

const db = await fresh();
async function as(uid) { await db.exec(`select set_config('test.uid', '${uid}', false)`); }
async function one(sql, params = []) { return (await db.query(sql, params)).rows[0]; }
async function all(sql, params = []) { return (await db.query(sql, params)).rows; }
const callAs = async (uid, sql, params = []) => { await as(uid); return (await one(sql, params)).r; };
async function code(promise) { try { await promise; return 'no error'; } catch (e) { return e.message; } }
async function refused(promise, want, m) {
  const got = await code(promise);
  assert(got.includes(want), (m || 'refused') + ': expected ' + want + ', got ' + got);
}
const phDate = async (offset = 0) => (await one(`select to_char((now() at time zone 'Asia/Manila')::date + $1::int, 'YYYY-MM-DD') d`, [offset])).d;

// ── Setup helpers ───────────────────────────────────────────────────
async function folder(name, owner = OWNER) {
  return (await one(`insert into folders (owner_id, name) values ($1, $2) returning id`, [owner, name])).id;
}
async function period(folderId) {
  const id = (await one(`insert into projects (owner_id, folder_id, month, year, funding_type, billing_number)
                         values ($1, $2, 'October', 2026, 'progress', 1) returning id`, [OWNER, folderId])).id;
  await db.query(`insert into project_budgets values ($1, $2, 100000)`, [id, OWNER]);
}
let itemSeq = 0;
async function item(name, unit = 'bag', kind = 'material', owner = OWNER) {
  return (await one(`insert into pr_catalog_items (owner_id, kind, name, spec, unit) values ($1, $2, $3, $4, $5) returning id`,
    [owner, kind, name, 'spec ' + (++itemSeq), unit])).id;
}
// A request line with one portion in NOW's batch (more portions with addPortion).
async function line(folderId, opts = {}) {
  const batch = (await one(`select pr_batch_for($1, now()) b`, [OWNER])).b;
  const req = (await one(`insert into pr_requests (owner_id, requester_id, folder_id, work_folder_id)
                          values ($1, $2, $3, $3) returning id`, [OWNER, WORKER, folderId])).id;
  const id = (await one(`insert into pr_lines (owner_id, request_id, kind, description, unit, catalog_item_id)
                         values ($1, $2, $3, $4, $5, $6) returning id`,
    [OWNER, req, opts.kind || 'material', opts.description || 'Cement', opts.unit || 'bag', opts.item || null])).id;
  const portion = (await one(`insert into pr_line_portions (owner_id, line_id, batch_id, quantity) values ($1, $2, $3, $4) returning id`,
    [OWNER, id, batch, opts.quantity ?? 10])).id;
  return { id, req, portion, batch };
}
async function addPortion(lineId, days, quantity) {
  const batch = (await one(`select pr_batch_for($1, now() + ($2 || ' days')::interval) b`, [OWNER, String(days)])).b;
  const portion = (await one(`insert into pr_line_portions (owner_id, line_id, batch_id, quantity) values ($1, $2, $3, $4) returning id`,
    [OWNER, lineId, batch, quantity])).id;
  return { batch, portion };
}
// Record a purchase (as the owner, who may buy) covering the picked portions.
async function buy(folderId, lineId, picks, unit = 'bag') {
  const q = picks.reduce((s, p) => s + p.quantity, 0);
  const body = { source: 'purchasing', purchase_date: '2026-10-14', date_time: '2026-10-14T09:30', supplier: 'Wilcon', notes: '',
    payment_method: 'CASH', docs: {}, receipt_total: q * 250,
    lines: [{ destination: 'project', category: 'Materials', unit, folder_id: folderId, item_name: 'Cement', quantity: q, amount: q * 250,
              request_line_id: lineId, portion_picks: picks.map(p => ({ portion_id: p.portion, quantity: p.quantity })) }] };
  return callAs(OWNER, `select pur_record($1, $2::jsonb) r`, [op(), J(body)]);
}
const supplier = async (name, branch = '', uid = STAFF) => (await callAs(uid, `select mq_add_supplier($1, $2, '') r`, [name, branch])).id;
async function saveList(uid, sup, date, lines, opts = {}) {
  return callAs(uid, `select mq_save_price_list($1, $2::jsonb) r`, [opts.op || op(), J({
    supplier_id: sup, price_date: date, source: opts.source || 'typed', file_path: opts.file ?? null, note: opts.note || '',
    lines: lines.map(([it, price, brand]) => ({ catalog_item_id: it, unit_price: price, supplier_text: 'as written ' + price, brand: brand || '' })) })]);
}
const mqList = (uid = STAFF, batch = null, f = null) => callAs(uid, `select mq_list($1, $2) r`, [batch, f]);
const rowOf = async (lineId, uid = STAFF, batch = null, f = null) => (await mqList(uid, batch, f)).find(x => x.line_id === lineId);
const pricesOf = (lineRow) => lineRow.top.map(t => num(t.unit_price));
const priceId = async (listId, n = 1) => (await one(`select id from mq_prices where price_list_id = $1 and line_no = $2`, [listId, n])).id;

// Work Readiness helpers (0124's tables, as its own tests seed them)
const lineItem = (sid) => ({ id: sid, label: sid, qty: 10, materialRate: 100, laborRate: 100, percentCompletion: 0 });
async function setBoq(f, subs) {
  await db.query(`insert into boq_documents (owner_id, folder_id, cost_items) values ($1, $2, $3::jsonb)`,
    [OWNER, f, J([{ id: 'c-arch', label: 'II · ARCHITECTURAL WORKS', divisionNo: 'II', subItems: subs.map(([id, label]) => ({ id, label, lineItems: [lineItem(id)] })) }])]);
}
const enable = (f) => db.query(`insert into wr_folders (work_folder_id, owner_id, enabled) values ($1, $2, true)
                                on conflict (work_folder_id) do update set enabled = true`, [f, OWNER]);
async function scopeState(f, sid, label, state) {
  await db.query(`insert into wr_scopes (owner_id, work_folder_id, sub_item_id, label, state) values ($1, $2, $3, $4, $5)
                  on conflict (work_folder_id, sub_item_id) do update set state = excluded.state`, [OWNER, f, sid, label, state]);
}
async function tag(lineId, f, sid) {
  await db.query(`insert into wr_line_scopes (line_id, owner_id, work_folder_id, sub_item_id, source) values ($1, $2, $3, $4, 'office')
                  on conflict (line_id) do update set sub_item_id = excluded.sub_item_id`, [lineId, OWNER, f, sid]);
}

const P = await folder('Sample Residence');
await period(P);

// ════ Tests ══════════════════════════════════════════════════════════
const GRANTED = ['mq_suppliers()', 'mq_add_supplier(text,text,text)', 'mq_save_price_list(uuid,jsonb)', 'mq_void_price(uuid,text)',
  'mq_void_price_list(uuid,text)', 'mq_list(uuid,uuid)', 'mq_item_prices(uuid)', 'mq_pick(uuid,uuid)', 'mq_price_lists_page(integer)',
  'mq_price_list_lines(uuid)', 'mq_pick_history(uuid)',
  'mq_extras_list()', 'mq_extra_prices(uuid)', 'mq_extra_add(uuid,uuid,jsonb)', 'mq_extra_change(uuid,numeric,text)', 'mq_extra_remove(uuid)'];

await test('grants: office functions to authenticated only; internal helpers to nobody', async () => {
  for (const f of GRANTED) {
    const r = await one(`select has_function_privilege('authenticated', $1, 'execute') a, has_function_privilege('anon', $1, 'execute') b`, [f]);
    eq([f, r.a, r.b], [f, true, false]);
  }
  for (const f of ['mq_owner()', 'mq_is_main_owner()', 'mq_current(uuid)']) {
    eq([f, (await one(`select has_function_privilege('authenticated', $1, 'execute') x`, [f])).x], [f, false]);
  }
});

await test('office only: a worker and a team leader are refused by every function', async () => {
  const calls = [['select mq_suppliers() r', []], ["select mq_add_supplier('X', '', '') r", []], ['select mq_save_price_list($1, $2::jsonb) r', [op(), '{}']],
    ["select mq_void_price($1, 'x') r", [OWNER]], ["select mq_void_price_list($1, 'x') r", [OWNER]], ['select mq_list(null, null) r', []],
    ['select mq_item_prices($1) r', [OWNER]], ['select mq_pick($1, null) r', [OWNER]], ['select mq_price_lists_page(50) r', []],
    ['select mq_price_list_lines($1) r', [OWNER]]];
  for (const who of [WORKER, TL]) for (const [sql, p] of calls) await refused(callAs(who, sql, p), 'OFFICE_ONLY', who + ' ' + sql);
});

await test('staff saves a typed list', async () => {
  const cement = await item('Cement');
  const l = await line(P, { item: cement });
  const sup = await supplier('Wilcon', 'Malolos');
  const today = await phDate(0);
  const res = await saveList(STAFF, sup, today, [[cement, 258], [await item('Gravel', 'cu.m'), 1200]]);
  eq([res.replayed, res.saved], [false, 2]);
  const r = await rowOf(l.id);
  eq(r.top.length, 1);
  eq([r.top[0].supplier_id, r.top[0].name, r.top[0].branch, num(r.top[0].unit_price), r.top[0].price_date, r.top[0].added_by_name],
     [sup, 'Wilcon', 'Malolos', 258, today, 'Ana']);
  eq([r.item.name, r.item.unit, r.units_differ, num(r.still_to_buy), r.more], ['Cement', 'bag', false, 10, 0]);
});

await test('replaying the same op saves once', async () => {
  const it = await item('Tie wire', 'kg');
  const sup = await supplier('CW Home', 'Bulacan');
  const same = op();
  const first = await saveList(STAFF, sup, await phDate(0), [[it, 95]], { op: same });
  const again = await saveList(STAFF, sup, await phDate(0), [[it, 95]], { op: same });
  eq([again.replayed, again.list_id], [true, first.list_id]);
  eq(num((await one(`select count(*) n from mq_price_lists where op_id = $1`, [same])).n), 1);
});

await test('checks: date, price, item, supplier, size, file', async () => {
  const it = await item('Plywood', 'sheet');
  const sup = await supplier('Golden Rod');
  const today = await phDate(0);
  await refused(saveList(STAFF, sup, await phDate(1), [[it, 100]]), 'BAD_DATE');
  await refused(saveList(STAFF, sup, 'not-a-date', [[it, 100]]), 'BAD_DATE');
  await refused(saveList(STAFF, sup, today, [[it, 0]]), 'BAD_PRICE');
  await refused(saveList(STAFF, sup, today, [[it, 10000000]]), 'BAD_PRICE');
  await refused(saveList(STAFF, sup, today, [[await item('Foreign', 'bag', 'material', OTHER), 100]]), 'BAD_ITEM');
  const off = await supplier('Closed Hardware');
  await db.query(`update suppliers set active = false where id = $1`, [off]);
  await refused(saveList(STAFF, off, today, [[it, 100]]), 'SUPPLIER_INACTIVE');
  await refused(saveList(STAFF, OWNER, today, [[it, 100]]), 'BAD_SUPPLIER');
  await refused(saveList(STAFF, sup, today, []), 'NO_LINES');
  await refused(saveList(STAFF, sup, today, Array.from({ length: 501 }, () => [it, 100])), 'TOO_MANY_LINES');
  await refused(saveList(STAFF, sup, today, [[it, 100]], { file: 'quotations/x.pdf' }), 'BAD_FILE');
  await refused(saveList(STAFF, sup, today, [[it, 100]], { source: 'pdf' }), 'BAD_SOURCE');
  const ok = await saveList(STAFF, sup, today, [[it, 100]], { file: 'supplierPrices/' + OWNER + '/2026-12/a.xlsx', source: 'excel' });
  eq(ok.saved, 1);
  eq((await saveList(STAFF, sup, today, [[it, 100]], { source: 'csv' })).saved, 1);
});

await test('top 3 cheapest, 3 different suppliers', async () => {
  const it = await item('Cement Holcim');
  const l = await line(P, { item: it });
  const today = await phDate(0);
  for (const [name, price] of [['S1', 265], ['S2', 258], ['S3', 262.5], ['S4', 270]]) await saveList(STAFF, await supplier(name), today, [[it, price]]);
  const r = await rowOf(l.id);
  eq(pricesOf(r), [258, 262.5, 265]);
  eq(r.top.map(t => t.name), ['S2', 'S3', 'S1']);
  eq(r.more, 1);
});

await test('one supplier, two brands, counts once at its cheapest', async () => {
  const it = await item('PVC pipe', 'piece');
  const l = await line(P, { item: it, unit: 'piece' });
  const sup = await supplier('Brand Depot');
  await saveList(STAFF, sup, await phDate(0), [[it, 145, 'Neltex'], [it, 132, 'Atlanta']]);
  const r = await rowOf(l.id);
  eq([r.top.length, num(r.top[0].unit_price), r.top[0].brand], [1, 132, 'Atlanta']);
  const all2 = await callAs(STAFF, `select mq_item_prices($1) r`, [it]);
  eq(all2.map(x => num(x.unit_price)), [132, 145]);
  eq(all2.map(x => x.cheapest_of_supplier), [true, false]);
  eq(all2.map(x => x.current), [true, true]);
});

await test('newer list replaces the older price', async () => {
  const it = await item('Cement Eagle');
  const l = await line(P, { item: it });
  const sup = await supplier('Newer Lists');
  await saveList(STAFF, sup, await phDate(-30), [[it, 260]]);
  await saveList(STAFF, sup, await phDate(-10), [[it, 255]]);
  eq(pricesOf(await rowOf(l.id)), [255]);
  const prices = await callAs(STAFF, `select mq_item_prices($1) r`, [it]);
  eq(prices.map(x => [num(x.unit_price), x.current]), [[255, true], [260, false]]);
});

await test('an item missing from the newer list keeps the older price', async () => {
  const cement = await item('Cement Republic'), sand = await item('Sand washed', 'cu.m');
  const lc = await line(P, { item: cement }), ls = await line(P, { item: sand, unit: 'cu.m' });
  const sup = await supplier('Partial Lists');
  await saveList(STAFF, sup, await phDate(-20), [[cement, 270], [sand, 900]]);
  await saveList(STAFF, sup, await phDate(-2), [[cement, 266]]);
  eq(pricesOf(await rowOf(lc.id)), [266]);
  eq(pricesOf(await rowOf(ls.id)), [900]);
});

await test('void a price / a list: who may, reasons, twice', async () => {
  const it = await item('Gypsum board', 'sheet');
  const l = await line(P, { item: it, unit: 'sheet' });
  const sup = await supplier('Void Test');
  const older = await saveList(STAFF, sup, await phDate(-30), [[it, 440]]);
  const newer = await saveList(STAFF, sup, await phDate(-5), [[it, 435]]);
  eq(pricesOf(await rowOf(l.id)), [435]);
  const voided = await callAs(STAFF, `select mq_void_price($1, 'typo') r`, [await priceId(newer.list_id)]);
  assert(voided && voided.status === 'void', J(voided));
  eq(pricesOf(await rowOf(l.id)), [440], 'the next-newest current price shows');
  await refused(callAs(STAFF2, `select mq_void_price_list($1, 'not mine') r`, [older.list_id]), 'NOT_ALLOWED');
  // An owner-role account with owner_id set is its own data owner (0002 data_owner_id = auth.uid() for
  // every owner role), so it never even sees this company's list.
  await refused(callAs(SUB, `select mq_void_price_list($1, 'sub owner') r`, [older.list_id]), 'NOT_FOUND');
  await refused(callAs(STAFF, `select mq_void_price_list($1, '   ') r`, [older.list_id]), 'REASON_REQUIRED');
  await callAs(OWNER, `select mq_void_price_list($1, 'wrong supplier') r`, [older.list_id]);
  await refused(callAs(OWNER, `select mq_void_price_list($1, 'again') r`, [older.list_id]), 'ALREADY_VOID');
  await refused(callAs(STAFF, `select mq_void_price($1, 'again') r`, [await priceId(newer.list_id)]), 'ALREADY_VOID');
  eq((await rowOf(l.id)).top, []);
  const row = await one(`select status, void_reason, voided_by from mq_price_lists where id = $1`, [older.list_id]);
  eq([row.status, row.void_reason, row.voided_by], ['void', 'wrong supplier', OWNER]);
  eq(num((await one(`select count(*) n from mq_prices where price_list_id in ($1, $2)`, [older.list_id, newer.list_id])).n), 2, 'never deleted');
});

await test('still to buy follows purchases and the batch filter', async () => {
  const it = await item('Cement Batches');
  const l = await line(P, { item: it, quantity: 20 });
  const second = await addPortion(l.id, 8, 10);
  assert(second.batch !== l.batch, 'two batches');
  eq(num((await rowOf(l.id)).still_to_buy), 30);
  await buy(P, l.id, [{ portion: l.portion, quantity: 5 }]);
  eq(num((await rowOf(l.id)).still_to_buy), 25, 'no filter');
  eq(num((await rowOf(l.id, STAFF, l.batch)).still_to_buy), 15, 'batch 1');
  eq(num((await rowOf(l.id, STAFF, second.batch)).still_to_buy), 10, 'batch 2');
  eq(await rowOf(l.id, STAFF, null, OWNER), undefined, 'another project filter');
  await buy(P, l.id, [{ portion: l.portion, quantity: 15 }, { portion: second.portion, quantity: 10 }]);
  eq(await rowOf(l.id), undefined, 'fully bought: gone');
});

await test('unmatched line has no prices', async () => {
  const l = await line(P, { description: 'semento 40kg' });
  const r = await rowOf(l.id);
  eq([r.item, r.top, r.units_differ, r.pick, r.description], [null, [], false, null, 'semento 40kg']);
});

await test('units differ ignores case and spaces', async () => {
  const it = await item('Cement Units', 'bag');
  eq((await rowOf((await line(P, { item: it, unit: ' Bag ' })).id)).units_differ, false);
  eq((await rowOf((await line(P, { item: it, unit: 'pcs' })).id)).units_differ, true);
});

await test('pick, change, clear', async () => {
  const it = await item('Rebar 10mm', 'piece');
  const l = await line(P, { item: it, unit: 'piece' });
  const x = await supplier('Pick X'), y = await supplier('Pick Y'), z = await supplier('Pick Z');
  await saveList(STAFF, x, await phDate(0), [[it, 190]]);
  await saveList(STAFF, y, await phDate(0), [[it, 185]]);
  await callAs(STAFF, `select mq_pick($1, $2) r`, [l.id, x]);
  let r = await rowOf(l.id);
  eq([r.pick.supplier_id, r.pick.name, r.pick.picked_by_name, num(r.pick.pick_price)], [x, 'Pick X', 'Ana', 190]);
  await callAs(STAFF2, `select mq_pick($1, $2) r`, [l.id, y]);
  r = await rowOf(l.id);
  eq([r.pick.supplier_id, r.pick.picked_by_name], [y, 'Ben']);
  await callAs(STAFF, `select mq_pick($1, null) r`, [l.id]);
  eq((await rowOf(l.id)).pick, null);
  eq(num((await one(`select count(*) n from mq_picks where line_id = $1`, [l.id])).n), 0);
  eq((await all(`select supplier_id, actor_id from mq_pick_events where line_id = $1 order by id`, [l.id])).map(e => [e.supplier_id, e.actor_id]),
     [[x, STAFF], [y, STAFF2], [null, STAFF]]);
  await refused(callAs(STAFF, `select mq_pick($1, $2) r`, [l.id, z]), 'NO_PRICE');
  await refused(callAs(STAFF, `select mq_pick($1, $2) r`, [OWNER, x]), 'NOT_FOUND');
  const hist = await callAs(STAFF2, `select mq_pick_history($1) r`, [l.id]);
  eq(hist.map(h => [h.supplier_name, h.actor_name]), [[null, 'Ana'], ['Pick Y', 'Ben'], ['Pick X', 'Ana']], 'pick history, newest first');
  assert(hist.every(h => h.at), 'each has a time');
  await refused(callAs(OTHER, `select mq_pick_history($1) r`, [l.id]), 'NOT_FOUND');
  await refused(callAs(WORKER, `select mq_pick_history($1) r`, [l.id]), 'OFFICE_ONLY');
});

await test('a pick survives the line dropping off', async () => {
  const it = await item('Cement Drop');
  const l = await line(P, { item: it, quantity: 4 });
  const x = await supplier('Drop X');
  await saveList(STAFF, x, await phDate(0), [[it, 250]]);
  await callAs(STAFF, `select mq_pick($1, $2) r`, [l.id, x]);
  const bought = await buy(P, l.id, [{ portion: l.portion, quantity: 4 }]);
  eq(await rowOf(l.id), undefined, 'bought: off the list');
  await callAs(OWNER, `select pur_void($1, $2, 'duplicate') r`, [op(), bought.purchase_id]);
  const back = await rowOf(l.id);
  eq([num(back.still_to_buy), back.pick && back.pick.supplier_id], [4, x]);
});

await test('a pick whose price is voided returns pick_price null', async () => {
  const it = await item('Cement Voided Pick');
  const l = await line(P, { item: it });
  const x = await supplier('VP X'), y = await supplier('VP Y');
  const lx = await saveList(STAFF, x, await phDate(0), [[it, 240]]);
  await saveList(STAFF, y, await phDate(0), [[it, 250]]);
  await callAs(STAFF, `select mq_pick($1, $2) r`, [l.id, x]);
  await callAs(STAFF, `select mq_void_price($1, 'wrong') r`, [await priceId(lx.list_id)]);
  const r = await rowOf(l.id);
  eq([r.pick.supplier_id, r.pick.pick_price], [x, null]);
  eq(r.top.map(t => t.name), ['VP Y']);
});

// Work Readiness on: two scopes, one started.
const W = await folder('WR Project');
await setBoq(W, [['s-ceil', 'Ceiling Works'], ['s-wall', 'Wall Works']]);
await enable(W);
await scopeState(W, 's-ceil', 'Ceiling Works', 'started');
await scopeState(W, 's-wall', 'Wall Works', 'not_started');

await test('scope matches the Shopping list', async () => {
  const it = await item('Metal furring', 'length');
  const started = await line(W, { item: it, unit: 'length' }); await tag(started.id, W, 's-ceil');
  const held = await line(W, { item: it, unit: 'length' }); await tag(held.id, W, 's-wall');
  const untagged = await line(W, { item: it, unit: 'length' });
  const tool = await line(W, { kind: 'tool', description: 'Claw hammer', unit: 'piece' });
  const mq = await mqList(STAFF, null, W);
  const shop = await callAs(OWNER, `select pur_shopping_list(null, $1, 'open') r`, [W]);
  for (const l of [started, held, untagged, tool]) {
    eq(mq.find(x => x.line_id === l.id).scope, shop.find(x => x.line_id === l.id).scope, 'same state as the Shopping list');
  }
  eq([started, held, untagged, tool].map(l => { const s = mq.find(x => x.line_id === l.id).scope; return [s.state, s.why]; }),
     [['now', 'started'], ['hold', 'not_started'], ['hold', 'needs_scope'], ['now', 'tool']]);
  const r = mq.find(x => x.line_id === started.id);
  eq([r.project_id, r.work_id, r.work_name, r.project_name], [W, W, 'Main Contract', 'WR Project']);
});

await test('a pick survives a scope switch; an on-hold line can be picked', async () => {
  const it = await item('Ceiling board', 'sheet');
  const l = await line(W, { item: it, unit: 'sheet' }); await tag(l.id, W, 's-ceil');
  const held = await line(W, { item: it, unit: 'sheet' }); await tag(held.id, W, 's-wall');
  const x = await supplier('Scope X');
  await saveList(STAFF, x, await phDate(0), [[it, 420]]);
  await callAs(STAFF, `select mq_pick($1, $2) r`, [l.id, x]);
  await scopeState(W, 's-ceil', 'Ceiling Works', 'not_started');
  let r = await rowOf(l.id);
  eq([r.scope.state, r.pick.supplier_id], ['hold', x]);
  await callAs(STAFF, `select mq_pick($1, $2) r`, [held.id, x]);
  eq((await rowOf(held.id)).pick.supplier_id, x, 'on hold, still picked');
  await scopeState(W, 's-ceil', 'Ceiling Works', 'started');
  r = await rowOf(l.id);
  eq([r.scope.state, r.pick.supplier_id], ['now', x]);
});

await test('in_warehouse matches the Shopping list', async () => {
  const it = await item('Cement Stock');
  const l = await line(P, { item: it });
  eq(num((await rowOf(l.id)).in_warehouse), 0, 'stock off');
  await callAs(OWNER, `select stk_set_enabled(true) r`);
  await db.query(`select stk_warehouse($1)`, [OWNER]);
  await db.exec(`create or replace function stk_item_balance(p_owner uuid, p_item uuid, p_loc uuid) returns numeric
                 language sql stable security definer set search_path = public as $$ select 12::numeric $$`);
  try {
    const r = await rowOf(l.id);
    const shop = (await callAs(OWNER, `select pur_shopping_list(null, $1, 'open') r`, [P])).find(x => x.line_id === l.id);
    eq([num(r.in_warehouse), r.in_warehouse_unit], [12, 'bag']);
    eq([num(r.in_warehouse), r.in_warehouse_unit], [num(shop.in_warehouse), shop.in_warehouse_unit]);
  } finally {
    await db.exec(fnText(M104, 'stk_item_balance'));
    await callAs(OWNER, `select stk_set_enabled(false) r`);
  }
});

await test('add supplier is add-only', async () => {
  const first = await callAs(STAFF, `select mq_add_supplier('Bayanihan Hardware', 'Malolos', '0917') r`);
  const again = await callAs(STAFF2, `select mq_add_supplier('  bayanihan hardware ', 'MALOLOS', 'other') r`);
  eq([first.existing, again.existing, again.id], [false, true, first.id]);
  eq((await one(`select contact from suppliers where id = $1`, [first.id])).contact, '0917', 'never edited');
  await db.query(`update suppliers set active = false where id = $1`, [first.id]);
  await refused(callAs(STAFF, `select mq_add_supplier('Bayanihan Hardware', 'Malolos', '') r`), 'SUPPLIER_INACTIVE');
  const list = await callAs(STAFF, `select mq_suppliers() r`);
  assert(!list.some(s => s.id === first.id), 'an inactive supplier is not listed');
  eq(Object.keys(list[0]).sort(), ['branch', 'contact', 'id', 'name']);
});

await test('another company sees nothing', async () => {
  const it = await item('Cement Other Co');
  const l = await line(P, { item: it });
  const res = await saveList(STAFF, await supplier('Mine Only'), await phDate(0), [[it, 250]]);
  eq(await callAs(OTHER, `select mq_list(null, null) r`), []);
  eq(await callAs(OTHER, `select mq_suppliers() r`), []);
  eq(await callAs(OTHER, `select mq_price_lists_page(50) r`), []);
  await refused(callAs(OTHER, `select mq_void_price($1, 'x') r`, [await priceId(res.list_id)]), 'NOT_FOUND');
  await refused(callAs(OTHER, `select mq_void_price_list($1, 'x') r`, [res.list_id]), 'NOT_FOUND');
  await refused(callAs(OTHER, `select mq_pick($1, null) r`, [l.id]), 'NOT_FOUND');
  await refused(callAs(OTHER, `select mq_price_list_lines($1) r`, [res.list_id]), 'NOT_FOUND');
});

await test('price lists page and lines: newest first, who may void', async () => {
  const it = await item('Hollow block', 'piece');
  const sup = await supplier('Page Supplier', 'Bulacan');
  const mine = await saveList(STAFF, sup, await phDate(0), [[it, 13.5], [it, 14, 'Big']], { note: 'valid until 15 Dec' });
  const page = await callAs(STAFF, `select mq_price_lists_page(50) r`);
  const row = page.find(x => x.id === mine.list_id);
  eq([row.supplier_name, row.branch, row.source, row.note, row.lines, row.created_by_name, row.status, row.mine, row.can_void],
     ['Page Supplier', 'Bulacan', 'typed', 'valid until 15 Dec', 2, 'Ana', 'active', true, true]);
  eq((await callAs(STAFF2, `select mq_price_lists_page(50) r`)).find(x => x.id === mine.list_id).can_void, false);
  eq((await callAs(OWNER, `select mq_price_lists_page(50) r`)).find(x => x.id === mine.list_id).can_void, true);
  const lines = await callAs(STAFF2, `select mq_price_list_lines($1) r`, [mine.list_id]);
  eq(lines.map(x => [num(x.unit_price), x.brand, x.status, x.can_void]), [[13.5, '', 'active', false], [14, 'Big', 'active', false]]);
  assert(lines[0].item_label && lines[0].supplier_text, J(lines[0]));
  const dates = page.map(x => x.price_date);
  assert(dates.every((d, i) => i === 0 || dates[i - 1] >= d), 'newest first');
});

// ════ 0139 · items picked by hand ═══════════════════════════════════
const extraAdd = (uid, sup, lines, o = null) => callAs(uid, `select mq_extra_add($1, $2, $3::jsonb) r`, [o || op(), sup, J(lines)]);
const extras = (uid = STAFF) => callAs(uid, `select mq_extras_list() r`);
const extrasOf = async (sup, uid = STAFF) => (await extras(uid)).filter(x => x.supplier_id === sup);
const ln = (it, quantity, note) => ({ catalog_item_id: it, quantity, note });

await test('0139 S1 add and list: the unit comes from the catalogue, a price shows only when the supplier has one', async () => {
  const a = await item('Gypsum Board S1', 'sheet'), b = await item('Furring S1', 'length');
  const sup = await supplier('S1 Supplier', 'Valenzuela');
  await saveList(STAFF, sup, await phDate(-3), [[a, 250]]);
  eq(await extraAdd(STAFF, sup, [ln(a, 50, ' matte finish '), ln(b, '12.5')]), { saved: 2, replayed: false });
  const rows = await extrasOf(sup);
  eq(rows.map(r => [r.item.name, num(r.quantity), r.unit, num(r.unit_price), r.price_date, r.note, r.added_by_name, r.changed_by_name, r.supplier_active]),
     [['Furring S1', 12.5, 'length', null, null, '', 'Ana', null, true],
      ['Gypsum Board S1', 50, 'sheet', 250, await phDate(-3), 'matte finish', 'Ana', null, true]]);
  eq([rows[0].name, rows[0].branch, rows[0].catalog_item_id], ['S1 Supplier', 'Valenzuela', b]);
  eq((await callAs(STAFF2, `select mq_extra_prices($1) r`, [sup])).map(p => [p.catalog_item_id, num(p.unit_price), p.price_date]),
     [[a, 250, await phDate(-3)]]);
  eq((await extrasOf(sup, OWNER)).length, 2, 'the owner sees the same list');
});

await test('0139 S2 a retried save records once; the same item picked twice makes two rows', async () => {
  const a = await item('Retry S2', 'pc');
  const sup = await supplier('S2 Supplier');
  const o = op();
  eq((await extraAdd(STAFF, sup, [ln(a, 5)], o)).replayed, false);
  eq(await extraAdd(STAFF, sup, [ln(a, 5)], o), { saved: 1, replayed: true });
  eq((await extrasOf(sup)).length, 1);
  await refused(extraAdd(OTHER, sup, [ln(a, 5)], o), 'BAD_OPERATION');
  await extraAdd(STAFF2, sup, [ln(a, 7)]);
  eq((await extrasOf(sup)).map(r => [num(r.quantity), r.added_by_name]), [[5, 'Ana'], [7, 'Ben']], 'nobody overwrites the other');
});

await test('0139 S3 refusals, and a refused save leaves nothing behind', async () => {
  const a = await item('Refuse S3', 'bag'), foreign = await item('Foreign S3', 'bag', 'material', OTHER), off = await item('Off S3', 'bag');
  await db.query(`update pr_catalog_items set active = false where id = $1`, [off]);
  const sup = await supplier('S3 Supplier'), theirs = await supplier('S3 Theirs', '', OTHER), closed = await supplier('S3 Closed');
  await db.query(`update suppliers set active = false where id = $1`, [closed]);
  const some = await extraAdd(STAFF, sup, [ln(a, 1)]);
  const id = (await extrasOf(sup))[0].id;
  for (const who of [WORKER, TL]) {
    await refused(extras(who), 'OFFICE_ONLY');
    await refused(callAs(who, `select mq_extra_prices($1) r`, [sup]), 'OFFICE_ONLY');
    await refused(extraAdd(who, sup, [ln(a, 1)]), 'OFFICE_ONLY');
    await refused(callAs(who, `select mq_extra_change($1, 2, '') r`, [id]), 'OFFICE_ONLY');
    await refused(callAs(who, `select mq_extra_remove($1) r`, [id]), 'OFFICE_ONLY');
  }
  for (const q of [0, -1, 1000000.5, '1.2345', 'abc', 'NaN', 'Infinity', '', null]) {
    await refused(extraAdd(STAFF, sup, [ln(a, 3), ln(a, q)]), 'BAD_QTY', 'quantity ' + q);
  }
  for (const q of [0, -1, 1000000.5, 1.2345, 'NaN', null]) {
    await refused(callAs(STAFF, `select mq_extra_change($1, $2::numeric, '') r`, [id, q]), 'BAD_QTY', 'change to ' + q);
  }
  await refused(extraAdd(STAFF, sup, []), 'NO_ITEMS');
  await refused(callAs(STAFF, `select mq_extra_add($1, $2, null) r`, [op(), sup]), 'NO_ITEMS');
  await refused(callAs(STAFF, `select mq_extra_add($1, $2, '{"a":1}'::jsonb) r`, [op(), sup]), 'NO_ITEMS');
  await refused(extraAdd(STAFF, sup, Array.from({ length: 101 }, () => ln(a, 1))), 'TOO_MANY_ITEMS');
  for (const bad of [foreign, off, 'x', null]) await refused(extraAdd(STAFF, sup, [ln(a, 1), ln(bad, 1)]), 'BAD_ITEM');
  await refused(extraAdd(STAFF, theirs, [ln(a, 1)]), 'BAD_SUPPLIER');
  await refused(extraAdd(STAFF, null, [ln(a, 1)]), 'BAD_SUPPLIER');
  await refused(extraAdd(STAFF, closed, [ln(a, 1)]), 'SUPPLIER_INACTIVE');
  await refused(callAs(STAFF, `select mq_extra_add(null, $1, $2::jsonb) r`, [sup, J([ln(a, 1)])]), 'BAD_OPERATION');
  eq([some.saved, (await extrasOf(sup)).map(r => num(r.quantity))], [1, [1]], 'only the first save is there');
  await refused(callAs(STAFF, `select mq_extra_prices($1) r`, [theirs]), 'BAD_SUPPLIER');
});

await test('0139 S4 change and remove: who did it stays on record; a removed row is never changed', async () => {
  const a = await item('Change S4', 'pc');
  const sup = await supplier('S4 Supplier');
  await extraAdd(STAFF, sup, [ln(a, 10, 'first')]);
  const id = (await extrasOf(sup))[0].id;
  await callAs(STAFF2, `select mq_extra_change($1, 24.125, ' second ') r`, [id]);
  const r = (await extrasOf(sup))[0];
  eq([num(r.quantity), r.note, r.added_by_name, r.changed_by_name, !!r.changed_at], [24.125, 'second', 'Ana', 'Ben', true]);
  eq(await callAs(STAFF, `select mq_extra_remove($1) r`, [id]), { id });
  eq((await extrasOf(sup)).length, 0, 'off the list');
  eq(await callAs(STAFF2, `select mq_extra_remove($1) r`, [id]), { id }, 'removing again is fine');
  const kept = await one(`select removed_by, removed_at is not null as gone, quantity from mq_extras where id = $1`, [id]);
  eq([kept.removed_by, kept.gone, num(kept.quantity)], [STAFF, true, 24.125], 'the row stays, with the first remover');
  await refused(callAs(STAFF, `select mq_extra_change($1, 5, '') r`, [id]), 'EXTRA_GONE');
  eq(num((await one(`select quantity from mq_extras where id = $1`, [id])).quantity), 24.125);
});

await test('0139 S5 another company sees and touches nothing', async () => {
  const a = await item('Theirs S5', 'pc');
  const sup = await supplier('S5 Supplier');
  await extraAdd(STAFF, sup, [ln(a, 3)]);
  const id = (await extrasOf(sup))[0].id;
  eq(await extras(OTHER), []);
  await refused(callAs(OTHER, `select mq_extra_change($1, 9, '') r`, [id]), 'EXTRA_GONE');
  await refused(callAs(OTHER, `select mq_extra_remove($1) r`, [id]), 'EXTRA_GONE');
  await refused(callAs(OTHER, `select mq_extra_prices($1) r`, [sup]), 'BAD_SUPPLIER');
  eq(num((await extrasOf(sup))[0].quantity), 3);
});

await test('0139 S6 a switched-off supplier keeps its items listed; the unit stays as picked', async () => {
  const a = await item('Unit S6', 'sheet');
  const sup = await supplier('S6 Supplier');
  await extraAdd(STAFF, sup, [ln(a, 50)]);
  await db.query(`update pr_catalog_items set unit = 'box' where id = $1`, [a]);
  await db.query(`update suppliers set active = false where id = $1`, [sup]);
  const r = (await extrasOf(sup))[0];
  eq([num(r.quantity), r.unit, r.item.unit, r.supplier_active], [50, 'sheet', 'box', false]);
  eq(await callAs(STAFF, `select mq_extra_remove($1) r`, [r.id]), { id: r.id });
});

await test('0139 S7 picking by hand changes no request line, Still to buy, pick or price', async () => {
  const a = await item('Both S7', 'bag');
  const sup = await supplier('S7 Supplier');
  await saveList(STAFF, sup, await phDate(0), [[a, 100]]);
  await line(P, { item: a, quantity: 30 });
  const before = J(await mqList());
  await extraAdd(STAFF, sup, [ln(a, 20)]);
  eq(J(await mqList()), before, 'mq_list is unchanged');
});

await test('0139 moves no money and calls no wr_ or pur_ function', async () => {
  const sql = M139.replace(/--[^\n]*/g, '');
  const writes = [...sql.matchAll(/\b(?:insert\s+into|update|delete\s+from)\s+(?:public\.)?([a-z_]+)/gi)].map(m => m[1]).filter(t => t !== 'of');
  eq([...new Set(writes)], ['mq_extras'], 'the only table it writes');
  assert(!/\bdelete\s+from\b/i.test(sql), 'never deletes');
  assert(!/\b(wr|pur|stk|pm)_[a-z_]+\s*\(/i.test(sql), 'calls another module');
});

await test('readers show no other pesos', async () => {
  const keys = new Set();
  const walk = (v) => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') for (const k of Object.keys(v)) { keys.add(k); walk(v[k]); } };
  walk(await mqList(STAFF));
  walk(await callAs(STAFF, `select mq_suppliers() r`));
  walk(await extras());
  walk(await callAs(STAFF, `select mq_item_prices(id) r from pr_catalog_items where name = 'PVC pipe'`));
  const bad = [...keys].filter(k => /amount|total|paid|cost|budget|purchase_id|spent|profit/i.test(k));
  eq(bad, []);
});

await test('nobody reads the tables directly', async () => {
  for (const t of ['mq_price_lists', 'mq_prices', 'mq_picks', 'mq_pick_events', 'mq_extras']) {
    await as(STAFF);
    await db.exec('set role authenticated');
    try { await refused(db.query(`select * from ${t}`), 'permission denied', t); }
    finally { await db.exec('reset role'); }
  }
});

await test('0127 moves no money and calls wr_line_state', async () => {
  const sql = M127.replace(/--[^\n]*/g, '');
  assert(!/\b(insert\s+into|update|delete\s+from)\s+(public\.)?(expenses|purchases|purchase_lines|payments|projects|project_budgets|payroll|quotations)\b/i.test(sql), 'writes a money table');
  assert(!/\bquotations\b/i.test(sql), 'names the client quotations');
  assert(!/create\s+(or\s+replace\s+)?function\s+(public\.)?wr_/i.test(sql), 'defines a wr_ function');
  const body = fnText(M127, 'mq_list');
  assert(/wr_line_state\(/.test(body), 'mq_list reads wr_line_state');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) { console.log('\nFAILURES:\n  ' + failures.join('\n  ')); process.exit(1); }
