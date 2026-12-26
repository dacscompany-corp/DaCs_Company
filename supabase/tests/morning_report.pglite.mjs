// ════════════════════════════════════════════════════════════════════
// MORNING PROGRESS REPORT (0149) — SERVER TESTS ON PGLITE
//   node supabase/tests/morning_report.pglite.mjs
// Runs 0149 VERBATIM over mp_base.mjs. Nothing here talks to the live database.
// Spec: docs/superpowers/specs/2026-12-24-morning-progress-report-design.md
// ════════════════════════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './ll_base.mjs';
import { freshDb, as, asRole, M149 } from './mp_base.mjs';

const POSITIONS = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/work-type-positions.json'), 'utf8'));

let passed = 0, failed = 0;
const failures = [];
// Every test runs by default. --only=TW runs the groups T and W, so parts can run side by side; each test has its own database.
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7);
async function test(name, fn) {
  if (ONLY && !ONLY.includes(/^[A-Z]\d/.test(name) ? name[0] : '+')) return;   // + is every test without a group letter
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function assert(c, m) { if (!c) throw new Error(m); }
// jsonb does not keep key order, so objects are compared with their keys sorted.
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x))
  ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : x);
function eq(a, b, m) { if (canon(a) !== canon(b)) throw new Error((m || 'not equal') + ':\n         got  ' + canon(a) + '\n         want ' + canon(b)); }
const one = async (db, sql, params = []) => (await db.query(sql, params)).rows[0];
const all = async (db, sql, params = []) => (await db.query(sql, params)).rows;
const err = async (p) => { try { await p; return 'no error'; } catch (e) { return e.message; } };

const OWNER = '22222222-2222-4222-8222-222222222222';
const W = '11111111-1111-4111-8111-111111111111';
const OJT = '66666666-6666-4666-8666-666666666666';
const SITE = '33333333-3333-4333-8333-333333333333';
const EVENT = '55555555-5555-4555-8555-555555555555';
const NOTE = 'Laid hollow blocks, 2F wall';

console.log('\n1. Type of work on a Time Out');

async function timeOutDb(uid = W) {
  const db = await freshDb();
  await db.exec(`insert into profiles (id, role, owner_id, status) values ('${uid}', 'worker', '${OWNER}', 'active');
    insert into attendance_records (owner_id, worker_id, work_date, status, timein_at, timein_project_name)
      values ('${OWNER}', '${uid}', ((now() - interval '2 hours') at time zone 'Asia/Manila')::date, 'working', now() - interval '2 hours', 'Site A');`);
  if (uid === OJT) await db.exec(`insert into ojt_accounts values ('${OJT}')`);
  await as(db, uid);
  return db;
}
// Named arguments, as PostgREST calls it. type undefined = the argument is not sent at all (today's app).
const timeOut = (db, { uid = W, type, system = 'pc', event = EVENT } = {}) => one(db, `
  select r.id, r.status, r.timeout_work_type as type, r.timeout_description as note, array_length(r.timeout_extra_photo_paths, 1) as extras
    from attendance_time_out(
      p_project_system => '${system}', p_project_id => '${SITE}'::uuid, p_captured_at => now() - interval '1 minute',
      p_photo_path => '${uid}/2026-12-24/out-e.jpg', p_event_id => '${event}'::uuid, p_description => '${NOTE}',
      p_extra_photo_paths => array['${uid}/2026-12-24/out-e-2.jpg', '${uid}/2026-12-24/out-e-3.jpg']
      ${type === undefined ? '' : `, p_work_type => ${type === null ? 'null' : `'${type}'`}`}) r`);

await test('T1 every position in the shared list: general or not, and its heading', async () => {
  const db = await freshDb();
  for (const p of POSITIONS) {
    const r = await one(db, 'select att_position_is_general($1) g, att_work_heading($1, null) h', [p.position]);
    eq([r.g, r.h], [p.general, p.heading], JSON.stringify(p.position));
  }
});

await test('T2 a chosen type is the heading; an unknown one is ignored', async () => {
  const db = await freshDb();
  const h = async (p, t) => (await one(db, 'select att_work_heading($1, $2) h', [p, t])).h;
  eq([await h('Helper', 'ceiling'), await h('Mason', 'painting'), await h('Helper', 'nonsense'), await h(null, 'other')],
    ['Ceiling', 'Painting', 'Helper', 'Other']);
});

await test('T3 one attendance_time_out only, 15 arguments, signed-in people only', async () => {
  const db = await freshDb();
  const r = await all(db, `select p.pronargs::int n, has_function_privilege('authenticated', p.oid, 'execute') a,
    has_function_privilege('anon', p.oid, 'execute') an from pg_proc p where p.proname = 'attendance_time_out'`);
  eq(r, [{ n: 15, a: true, an: false }]);
});

await test('T4 today\'s app (no type sent) records as before, with no type', async () => {
  const r = await timeOut(await timeOutDb());
  eq([r.status, r.type, r.note, r.extras], ['complete', null, NOTE, 2]);
});

await test('T5 the type is saved; spaces and capitals do not matter; a bad one never refuses the Time Out', async () => {
  for (const [sent, saved] of [['ceiling', 'ceiling'], [' Ceiling ', 'ceiling'], ['nonsense', null], ['', null], [null, null]]) {
    const r = await timeOut(await timeOutDb(), { type: sent });
    eq([r.status, r.type], ['complete', saved], 'sent ' + JSON.stringify(sent));
  }
});

await test('T6 the same Time Out sent again keeps the first type', async () => {
  const db = await timeOutDb();
  const a = await timeOut(db, { type: 'tiling' });
  const b = await timeOut(db, { type: 'masonry' });
  eq([b.id, b.type], [a.id, 'tiling']);
});

await test('T7 a Time Out at an Office has no type of work', async () => {
  const r = await timeOut(await timeOutDb(OJT), { uid: OJT, type: 'ceiling', system: 'office' });
  eq([r.status, r.type], ['complete', null]);
});

// ════════════════════════════════════════════════════════════════════
console.log('\n2. The report run');
// Fixed days, Manila: Thursday is 24 Dec 2026, Sunday the 27th.
const at = (d, t) => `2026-12-${String(d).padStart(2, '0')} ${t}+08`;
const U = (n) => '00000000-0000-4000-8000-0000000000' + String(n).padStart(2, '0');
const SUB = U(11), STAFF = U(12), OWNER_B = U(51);
const F1 = U(61), F2 = U(62), P1 = U(71);
const ME = 'dacsapplication@gmail.com';

/** The report database: turned on early Thursday (so Thursday's report starts Wed 7:00 AM), one address, three sites. */
const MON = '2026-12-21 06:00+08';
async function runDb({ on = '2026-12-24 06:00+08', to = [ME], times = 1 } = {}) {
  const db = await freshDb({ times });
  await db.exec(`insert into profiles (id, role, owner_id, status) values ('${OWNER}', 'owner', null, 'active'), ('${SUB}', 'owner', '${OWNER}', 'active'),
      ('${STAFF}', 'staff', '${OWNER}', 'active'), ('${W}', 'worker', '${OWNER}', 'active'), ('${OWNER_B}', 'owner', null, 'active');
    insert into folders (id, owner_id, name) values ('${F1}', '${OWNER}', 'Site Alpha'), ('${F2}', '${OWNER}', 'Site Beta');
    insert into construction_projects (id, owner_id, project_name, status) values ('${P1}', '${OWNER}', 'Client House', 'active');`);
  if (on) await db.query(`insert into mp_settings (owner_id, is_on, email_to, turned_on_at) values ($1, true, $2, $3)`, [OWNER, '{' + to.join(',') + '}', on]);
  return db;
}
let seq = 0;
/** A finished Time Out. site: 'f1' | 'f2' | 'p1' | 'office' | { name } (a deleted project: only its name is left). */
async function out(db, { name = 'Worker ' + (++seq), pos = 'Mason', type = null, site = 'f1', day = 23, got = at(23, '17:00'), extras = 2,
  note = 'Laid hollow blocks, 2F wall', status = 'complete', owner = OWNER, worker = null } = {}) {
  const id = worker || `10000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
  const place = site === 'f1' ? ['pc', F1, null, 'Site Alpha'] : site === 'f2' ? ['pc', F2, null, 'Site Beta'] : site === 'p1' ? ['pm', null, P1, 'Client House']
    : site === 'office' ? ['office', null, null, 'Main Office'] : [null, null, null, site.name];
  const done = status === 'complete';
  await db.query(`insert into attendance_records (owner_id, worker_id, worker_name, worker_position, work_date, status, timein_at,
      timein_project_system, timein_folder_id, timein_pm_project_id, timein_project_name,
      timeout_at, timeout_received_at, timeout_project_system, timeout_folder_id, timeout_pm_project_id, timeout_project_name,
      timeout_photo_path, timeout_extra_photo_paths, timeout_description, timeout_work_type)
    values ($1, $2, $3, $4, $5::date, $6, $7::timestamptz, $8, $9, $10, $11, $12::timestamptz, $13::timestamptz, $14, $15, $16, $17, $18, $19, $20, $21)`,
    [owner, id, name, pos, `2026-12-${String(day).padStart(2, '0')}`, status, at(day, '07:00'), ...place,
      done ? at(day, '17:00') : null, done ? got : null, ...(done ? place : [null, null, null, null]),
      done ? `${name}/1.jpg` : null, done && extras ? '{' + Array.from({ length: extras }, (_, i) => `"${name}/${i + 2}.jpg"`).join(',') + '}' : null,
      done ? note : null, done ? type : null]);
  return id;
}
const open = async (db, when) => (await one(db, 'select mp_open($1::timestamptz) n', [when])).n;
const claim = async (db, when) => (await one(db, 'select mp_claim($1::timestamptz) j', [when])).j;
const runs = (db) => all(db, `select id::int, to_char(report_day, 'YYYY-MM-DD') as day, status, attempts from mp_runs order by report_day`);
const snap = async (db, day) => (await one(db, 'select snapshot j from mp_runs where report_day = $1::date', [`2026-12-${day}`])).j;
const names = (run) => run.sites.flatMap((s) => s.trades.flatMap((t) => t.people.map((p) => p.name))).sort();
const done = (db, run, seqNo, bytes = 1000) => db.query('select mp_site_done($1::bigint, $2::int, $3, $4, $5::bigint)', [run, seqNo, `${run}/${seqNo}.pdf`, `Site-${seqNo}.pdf`, bytes]);

await test('W1 opens at 7:00 AM on a sending day, once; never on Sunday', async () => {
  const db = await runDb();
  eq(await open(db, at(24, '06:59:59')), 0, '6:59');
  eq(await open(db, at(24, '07:00:00')), 1, '7:00');
  eq(await open(db, at(24, '07:05:00')), 0, 'again');
  eq((await runs(db)).map((r) => [r.day, r.status]), [['2026-12-24', 'building']]);
  eq(await open(db, at(27, '09:00:00')), 0, 'Sunday');
  eq((await runs(db)).length, 1, 'still one');
});

await test('W2 a Time Out counts by when it reached the office: after 7:00:00 the sending day before, up to 7:00:00 today', async () => {
  const db = await runDb({ on: MON });
  await open(db, at(23, '07:00')); await db.exec(`update mp_runs set status = 'sent'`);
  await out(db, { name: 'too early', day: 22, got: at(23, '07:00:00') });
  await out(db, { name: 'first', day: 22, got: at(23, '07:00:01') });
  await out(db, { name: 'last', day: 23, got: at(24, '07:00:00') });
  await out(db, { name: 'tomorrow', day: 23, got: at(24, '07:00:01') });
  await open(db, at(24, '07:00:02'));
  eq(names(await snap(db, 24)), ['first', 'last']);
  await db.exec(`update mp_runs set status = 'sent'`);
  await open(db, at(25, '07:00'));
  eq(names(await snap(db, 25)), ['tomorrow']);
});

await test('W3 Monday covers Saturday and Sunday', async () => {
  const db = await runDb({ on: MON });
  await open(db, at(26, '07:00')); await db.exec(`update mp_runs set status = 'sent'`);
  await out(db, { name: 'sat', day: 26, got: at(26, '17:00') });
  await out(db, { name: 'sun', day: 27, got: at(27, '17:00') });
  await open(db, at(28, '07:00'));
  const r = await snap(db, 28);
  eq([r.day, r.from_day, r.to_day, names(r)], ['2026-12-28', '2026-12-26', '2026-12-27', ['sat', 'sun']]);
});

await test('W4 turned on at 10:00 AM: nothing that day; the next one starts at 7:00 AM that day', async () => {
  const db = await runDb({ on: at(24, '10:00') });
  await out(db, { name: 'before', day: 23, got: at(24, '06:00') });
  await out(db, { name: 'after', day: 24, got: at(24, '17:00') });
  eq(await open(db, at(24, '10:05')), 0);
  eq(await open(db, at(25, '07:00')), 1);
  const r = await snap(db, 25);
  eq([r.from_day, r.to_day, names(r)], ['2026-12-24', '2026-12-24', ['after']]);
});

await test('W5 after a day that failed, the next report has both days, each Time Out once', async () => {
  const db = await runDb({ on: MON });
  await open(db, at(23, '07:00')); await db.exec(`update mp_runs set status = 'sent'`);
  await out(db, { name: 'wed', day: 23, got: at(23, '17:00') });
  await open(db, at(24, '07:00'));
  await out(db, { name: 'thu', day: 24, got: at(24, '17:00') });
  await open(db, at(25, '07:00'));
  eq((await runs(db)).map((r) => r.status), ['sent', 'failed', 'building']);
  const r = await snap(db, 25);
  eq([r.from_day, r.to_day, names(r)], ['2026-12-23', '2026-12-24', ['thu', 'wed']]);
});

await test('W6 after a pause, the first report covers one sending day, not the whole pause', async () => {
  const db = await runDb({ on: '2026-12-01 06:00+08' });
  await db.query(`insert into mp_runs (owner_id, report_day, from_at, to_at, status, snapshot) values ($1, '2026-12-02', '2026-12-01 07:00+08', '2026-12-02 07:00+08', 'sent', '{}')`, [OWNER]);
  await db.query(`update mp_settings set turned_on_at = $1`, [at(21, '05:00')]);
  await out(db, { name: 'in the pause', day: 10, got: at(10, '17:00') });
  await out(db, { name: 'sat', day: 19, got: at(19, '17:00') });
  await open(db, at(21, '07:00'));
  const r = await snap(db, 21);
  eq([r.from_day, r.to_day, names(r)], ['2026-12-19', '2026-12-20', ['sat']]);
});

await test('W7 a new address does not start it over, nor does off and on within a day; a pause of a day or more does', async () => {
  const db = await runDb({ on: null });
  await as(db, OWNER);
  await db.query(`select mp_save(true, array['a@x.test'])`);
  const t = async () => { await as(db, null); const r = (await one(db, 'select turned_on_at::text t from mp_settings')).t; await as(db, OWNER); return r; };
  const first = await t();
  await db.query(`select mp_save(true, array['a@x.test', 'b@x.test'])`);
  eq(await t(), first);
  await db.query(`select mp_save(false, array['a@x.test'])`);
  await db.query('select pg_sleep(0.01)');
  await db.query(`select mp_save(true, array['a@x.test'])`);
  eq(await t(), first, 'off and on again at once');
  const pause = async (ago) => { await db.query(`select mp_save(false, array['a@x.test'])`); await as(db, null);
    await db.query(`update mp_settings set turned_off_at = clock_timestamp() - $1::interval`, [ago]); await as(db, OWNER); await db.query(`select mp_save(true, array['a@x.test'])`); };
  await pause('23 hours 59 minutes');
  eq(await t(), first, 'under a day');
  await pause('24 hours 1 minute');
  assert((await t()) !== first, 'a pause: it starts again');
  // Saved while off first: turning it on is the first time.
  await as(db, null); await db.exec('delete from mp_settings'); await as(db, OWNER);
  await db.query(`select mp_save(false, array['a@x.test'])`);
  eq(await t(), null);
  await db.query(`select mp_save(true, array['a@x.test'])`);
  assert(await t(), 'on for the first time');
});

await test('W8 off and on again after days that failed loses none of them', async () => {
  const db = await runDb({ on: MON });
  await open(db, at(22, '07:00')); await db.exec(`update mp_runs set status = 'sent'`);
  await out(db, { name: 'tue', day: 22, got: at(22, '17:00') });
  await open(db, at(23, '07:00'));
  await out(db, { name: 'wed', day: 23, got: at(23, '17:00') });
  await open(db, at(24, '07:00'));
  await as(db, OWNER);
  await db.query(`select mp_save(false, array['a@x.test'])`);
  await db.query(`select mp_save(true, array['a@x.test'])`);
  await as(db, null);
  await out(db, { name: 'thu', day: 24, got: at(24, '17:00') });
  await open(db, at(25, '07:00'));
  eq((await runs(db)).map((r) => r.status), ['sent', 'failed', 'failed', 'building']);
  eq(names(await snap(db, 25)), ['thu', 'tue', 'wed']);
});

await test('W9 switched off, or no address: no report is opened at all', async () => {
  for (const s of ['is_on = false', `email_to = '{}'`]) {
    const db = await runDb();
    await db.exec('update mp_settings set ' + s);
    eq([await open(db, at(24, '07:00')), await runs(db)], [0, []], s);
  }
});

await test('S1 the whole saved report, exactly', async () => {
  const db = await runDb();
  await db.query(`insert into settings (key, value) values ('invoiceDefaults', $1)`, [{ businessName: 'Test Builders', businessAddress: '1 Test St', businessPhone: '123', businessEmail: 'x@x.test' }]);
  await out(db, { name: 'Ana', pos: 'Electrical Works (Team A)', type: null, note: 'Pulled wires in the kitchen' });
  await out(db, { name: 'Ben', pos: 'Helper', type: 'ceiling', extras: 3 });
  await out(db, { name: 'Caloy', pos: 'helper (Team A)', type: null });
  await out(db, { name: 'Dan', pos: 'Welder', type: null });
  await out(db, { name: 'Efren', pos: 'Helper', type: 'ceiling', day: 21, got: at(23, '18:00') });
  await out(db, { name: 'Gio', pos: 'Mason', status: 'working' });
  await out(db, { name: 'Hans', pos: 'Mason', status: 'abandoned', site: 'f2' });
  await open(db, at(24, '07:00'));
  const [{ id }] = await runs(db);
  const person = (name, position, extras, more = {}) => ({ name, position, note: 'Laid hollow blocks, 2F wall', late: false, work_date: '2026-12-23',
    photos: Array.from({ length: extras + 1 }, (_, i) => `${name}/${i + 1}.jpg`), ...more });
  eq(await snap(db, 24), {
    run_id: id, day: '2026-12-24', from_day: '2026-12-23', to_day: '2026-12-23', workers: 5,
    company: { name: 'Test Builders', address: '1 Test St', phone: '123', email: 'x@x.test' },
    sites: [
      { seq: 1, system: 'pc', project_id: F1, name: 'Site Alpha', same_name_no: 1, finished: null, workers: 5, photos: 16,
        trades: [
          { heading: 'Electrical', people: [person('Ana', null, 2, { note: 'Pulled wires in the kitchen' })] },
          { heading: 'Ceiling', people: [person('Ben', 'Helper', 3), person('Efren', 'Helper', 2, { late: true, work_date: '2026-12-21' })] },
          { heading: 'Welder', people: [person('Dan', null, 2)] },
          { heading: 'Helper', people: [person('Caloy', null, 2)] }],
        no_time_out: [{ name: 'Gio', work_date: '2026-12-23' }] },
      { seq: 2, system: 'pc', project_id: F2, name: 'Site Beta', same_name_no: 1, finished: null, workers: 0, photos: 0,
        trades: [], no_time_out: [{ name: 'Hans', work_date: '2026-12-23' }] }],
    no_work: ['Client House'] });
  // The example the email and PDF tests use has exactly this shape.
  const shape = (r) => [r, r.company, r.sites[0], r.sites[0].finished || { pct: 0, saved: '' }, r.sites[0].trades[0], r.sites[0].trades[0].people[0], r.sites[0].no_time_out[0]].map((o) => Object.keys(o).sort());
  eq(shape(JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/morning-report-run.json'), 'utf8'))), shape(await snap(db, 24)), 'tests/fixtures/morning-report-run.json');
  eq(await all(db, 'select seq, needs_pdf from mp_run_sites order by seq'), [{ seq: 1, needs_pdf: true }, { seq: 2, needs_pdf: false }], 'only a site with a Time Out needs a PDF');
});

await test('S2 an old one-photo Time Out shows its note and no photo; an Office record is in no list', async () => {
  const db = await runDb();
  await out(db, { name: 'Old', extras: 0 });
  await out(db, { name: 'Intern', site: 'office' });
  await out(db, { name: 'Intern 2', site: 'office', status: 'working' });
  await open(db, at(24, '07:00'));
  const r = await snap(db, 24);
  eq(r.sites.map((s) => s.name), ['Site Alpha']);
  eq([r.sites[0].photos, r.sites[0].trades[0].people[0].photos, r.sites[0].trades[0].people[0].note], [0, [], 'Laid hollow blocks, 2F wall']);
  eq(r.no_work, ['Client House', 'Site Beta']);
});

await test('S3 a hidden or completed site is never "no work", but its work is still shown', async () => {
  const setup = async () => {
    const db = await runDb();
    await db.exec(`update folders set completed_at = now() where id = '${F1}';
      insert into attendance_project_config (owner_id, project_system, folder_id, attendance_enabled) values ('${OWNER}', 'pc', '${F2}', false);
      insert into folders (owner_id, name, parent_folder_id) values ('${OWNER}', 'Phase 2', '${F2}');
      insert into folders (owner_id, name) values ('${OWNER}', '  '), ('${OWNER_B}', 'Other company site');
      insert into construction_projects (owner_id, project_name, client_name, status) values ('${OWNER}', 'Finished', 'X', 'completed'), (null, ' ', 'Shared Client', 'active'),
        ('${OWNER_B}', 'Other company house', 'Y', 'active');`);
    return db;
  };
  let db = await setup();
  await open(db, at(24, '07:00'));
  eq((await snap(db, 24)).no_work, ['Client House', 'Shared Client']);
  db = await setup();
  await out(db, { site: 'f1' }); await out(db, { site: 'f2' });
  await open(db, at(24, '07:00'));
  const r = await snap(db, 24);
  eq([r.sites.map((s) => s.name), r.no_work], [['Site Alpha', 'Site Beta'], ['Client House', 'Shared Client']]);
});

await test('S4 finished: the BOQ percent and the day it was saved; nothing without a BOQ, nor for Project Management', async () => {
  const db = await runDb();
  const items = (pc) => JSON.stringify([{ subItems: [{ lineItems: [{ qty: 2, materialRate: 100, laborRate: 50, percentCompletion: pc }, { qty: 1, materialRate: 100, laborRate: 0, percentCompletion: 0 }] }] }]);
  await db.query(`insert into boq_documents (owner_id, folder_id, cost_items, created_at, updated_at) values ($1, $2, $3, '2026-11-01', '2026-12-19 20:00+00')`, [OWNER, F1, items(60.5)]);
  await out(db, { site: 'f1' }); await out(db, { site: 'f2' }); await out(db, { site: 'p1' });
  await open(db, at(24, '07:00'));
  eq((await snap(db, 24)).sites.map((s) => [s.name, s.finished]),
    [['Client House', null], ['Site Alpha', { pct: 45.3, saved: '2026-12-20' }], ['Site Beta', null]]);
});

await test('S6 when a site must have a location to be offered, one without it is not "no work"', async () => {
  const db = await runDb();
  await db.exec(`insert into attendance_config values ('${OWNER}', true);
    insert into attendance_project_geofence (owner_id, project_system, folder_id, enabled) values ('${OWNER}', 'pc', '${F1}', true), ('${OWNER}', 'pc', '${F2}', false);`);
  await open(db, at(24, '07:00'));
  eq((await snap(db, 24)).no_work, ['Site Alpha']);
});

await test('S7 a Time Out that came in after 7:00 but before the report opened: "No Time Out" today, work tomorrow', async () => {
  const db = await runDb();
  await out(db, { name: 'Ana', got: at(24, '07:03') });
  await open(db, at(24, '07:05'));
  let r = await snap(db, 24);
  eq([r.workers, r.sites.map((s) => [s.name, s.workers, s.no_time_out])], [0, [['Site Alpha', 0, [{ name: 'Ana', work_date: '2026-12-23' }]]]]);
  await db.exec(`update mp_runs set status = 'sent'`);
  await open(db, at(25, '07:00'));
  r = await snap(db, 25);
  eq([names(r), r.sites[0].trades[0].people[0].late], [['Ana'], true]);
});

await test('S5 two sites with one name are told apart; the same worker on two sites is on both', async () => {
  const db = await runDb();
  await db.exec(`update construction_projects set project_name = 'site alpha' where id = '${P1}'`);
  await out(db, { name: 'Ana', site: 'f1', worker: W }); await out(db, { name: 'Ana', site: 'p1', worker: W, day: 22 });
  await out(db, { name: 'Ana', site: 'f1' });
  await open(db, at(24, '07:00'));
  const r = await snap(db, 24);
  eq(r.sites.map((s) => [s.seq, s.name.toLowerCase(), s.same_name_no, s.workers]), [[1, 'site alpha', 1, 2], [2, 'site alpha', 2, 1]]);
  eq(r.workers, 2, 'different people, not names');
});

await test('C1 one step at a time: each site, then the email with every file', async () => {
  const db = await runDb();
  await out(db, { site: 'f1' }); await out(db, { site: 'f2' });
  await open(db, at(24, '07:00'));
  const [{ id }] = await runs(db);
  const a = await claim(db, at(24, '07:00')), b = await claim(db, at(24, '07:00'));
  eq([a.kind, a.site.name, a.attempt, b.kind, b.site.name, b.attempt], ['site', 'Site Alpha', 1, 'site', 'Site Beta', 1]);
  eq([a.run.run_id, 'sites' in a.run, 'no_work' in a.run, a.run.company.name], [id, false, false, "DAC'S BUILDING DESIGN SERVICES"]);
  eq(await claim(db, at(24, '07:00')), null, 'both are being made');
  await done(db, id, 1);
  eq(await claim(db, at(24, '07:01')), null, 'one is still being made');
  await done(db, id, 2, 2000);
  const e = await claim(db, at(24, '07:01'));
  eq([e.kind, e.to, e.part, e.parts, e.failed], ['email', [ME], 1, 1, []]);
  eq(e.files, [{ seq: 1, name: 'Site-1.pdf', path: `${id}/1.pdf`, bytes: 1000 }, { seq: 2, name: 'Site-2.pdf', path: `${id}/2.pdf`, bytes: 2000 }]);
  eq(e.run.sites.length, 2);
  eq(await claim(db, at(24, '07:02')), null, 'the email is going out');
  await db.query('select mp_sent($1::bigint, 1, 1)', [id]);
  eq(await claim(db, at(24, '09:00')), null, 'sent');
  eq((await runs(db))[0].status, 'sent');
});

await test('C2 a site whose PDF fails 4 times no longer holds the email', async () => {
  const db = await runDb();
  await out(db, { site: 'f1' }); await out(db, { site: 'f2' });
  await open(db, at(24, '07:00'));
  const [{ id }] = await runs(db);
  await claim(db, at(24, '07:00')); await claim(db, at(24, '07:00'));
  await done(db, id, 2);
  // tries at 7:00, then after 4, 8 and 16 minutes
  for (const [soon, when] of [['07:03', '07:04'], ['07:11', '07:12'], ['07:27', '07:28']]) {
    await db.query('select mp_site_failed($1::bigint, 1, $2)', [id, 'photo server busy']);
    eq(await claim(db, at(24, soon)), null, soon);
    const s = await claim(db, at(24, when));
    eq([s && s.kind, s && s.site.seq], ['site', 1], when);
  }
  await db.query('select mp_site_failed($1::bigint, 1, $2)', [id, 'photo server busy']);
  eq(await claim(db, at(24, '07:37')), null, 'not yet 10 minutes');
  const e = await claim(db, at(24, '07:39'));
  eq([e.kind, e.failed, e.files.map((f) => f.seq)], ['email', [1], [2]]);
});

await test('C3 files over the limit go in two emails; a part already sent is never sent again', async () => {
  const db = await runDb();
  await out(db, { site: 'f1' }); await out(db, { site: 'f2' });
  await open(db, at(24, '07:00'));
  const [{ id }] = await runs(db);
  await claim(db, at(24, '07:00')); await claim(db, at(24, '07:00'));
  await done(db, id, 1, 10_000_000); await done(db, id, 2, 10_000_000);
  let e = await claim(db, at(24, '07:00'));
  eq([e.part, e.parts, e.files.map((f) => f.seq)], [1, 2, [1]]);
  await db.query('select mp_sent($1::bigint, 1, 2)', [id]);
  eq((await runs(db))[0].status, 'building');
  e = await claim(db, at(24, '07:00'));
  eq([e.part, e.parts, e.files.map((f) => f.seq)], [2, 2, [2]], 'part 2 does not wait');
  await db.query('select mp_failed($1::bigint, $2)', [id, 'Gmail is busy']);
  e = await claim(db, at(24, '07:05'));
  eq([e.part, e.files.map((f) => f.seq)], [2, [2]], 'part 2 again');
  await db.query('select mp_sent($1::bigint, 2, 2)', [id]);
  eq((await runs(db))[0].status, 'sent');
});

await test('C4 a day with no work: the first step is the email', async () => {
  const db = await runDb();
  await out(db, { status: 'working' });
  await open(db, at(24, '07:00'));
  const e = await claim(db, at(24, '07:00'));
  eq([e.kind, e.files, e.failed, e.part, e.parts], ['email', [], [], 1, 1]);
});

await test('C5 a run not sent by 6:45 AM the next sending day is given up; an email already on its way still counts', async () => {
  const db = await runDb();
  await open(db, at(24, '07:00'));
  const [{ id }] = await runs(db);
  await claim(db, at(24, '07:00'));
  await db.query('select mp_failed($1::bigint, $2)', [id, 'Gmail is busy']);
  await open(db, at(25, '06:44'));
  eq((await runs(db)).map((r) => r.status), ['building'], '6:44');
  await open(db, at(25, '06:45'));
  eq((await runs(db)).map((r) => r.status), ['failed'], '6:45');
  eq(await claim(db, at(25, '06:46')), null);
  await db.query('select mp_sent($1::bigint, 1, 1)', [id]);
  eq((await runs(db)).map((r) => r.status), ['sent']);
});

await test('C6 a failed email waits 4 minutes, then twice as long each time, at most 2 hours', async () => {
  const db = await runDb();
  await open(db, at(24, '07:00'));
  const [{ id }] = await runs(db);
  await claim(db, at(24, '07:00'));
  for (const [no, yes] of [['07:03', '07:04'], ['07:11', '07:12'], ['07:27', '07:28'], ['07:59', '08:00'], ['09:03', '09:04'], ['11:03', '11:04']]) {
    await db.query('select mp_failed($1::bigint, $2)', [id, 'Gmail is busy']);
    eq(await claim(db, at(24, no)), null, no);
    eq((await claim(db, at(24, yes)))?.kind, 'email', yes);
  }
});

await test('O1 files of a finished run are listed after 14 days, once', async () => {
  const db = await runDb();
  await out(db, { site: 'f1' });
  await open(db, at(24, '07:00'));
  const [{ id }] = await runs(db);
  await claim(db, at(24, '07:00')); await done(db, id, 1);
  await db.query('select mp_sent($1::bigint, 1, 1)', [id]);
  const old = async (t) => (await one(db, 'select mp_old_files($1::timestamptz) j', [t])).j;
  eq(await old('2027-01-07 06:59+08'), []);
  eq(await old('2027-01-07 07:01+08'), [{ run_id: id, paths: [`${id}/1.pdf`] }]);
  await db.query('select mp_files_removed($1::bigint)', [id]);
  eq(await old('2027-01-07 07:01+08'), []);
});

await test('A1 the card: main owner only, the address rules, and what it says before it was ever saved', async () => {
  const db = await runDb({ on: null });
  const setup = async () => (await one(db, 'select mp_setup() j')).j;
  const save = async (on, to) => (await one(db, 'select mp_save($1, $2::text[]) j', [on, to === null ? null : '{' + to.map((x) => `"${x}"`).join(',') + '}'])).j;
  for (const uid of [SUB, STAFF, W]) {
    await as(db, uid);
    eq([await err(setup()), await err(save(true, ['a@x.test']))], ['MAIN_OWNER_ONLY', 'MAIN_OWNER_ONLY'], uid);
  }
  await as(db, OWNER);
  eq(await setup(), { on: false, to: [ME], saved: false, last_sent_at: null, problem: null, late_day: null, gmail_ready: null });
  eq(await err(save(true, null)), 'BAD_EMAIL');
  eq(await err(save(true, ['not an email'])), 'BAD_EMAIL');
  eq(await err(save(true, ['a@x.test', 'b@x.test', 'c@x.test', 'd@x.test', 'e@x.test', 'f@x.test'])), 'TOO_MANY_EMAILS');
  eq(await err(save(true, [])), 'EMAIL_NEEDED');
  eq(await save(true, [' A@x.test ', 'a@X.test', 'b@x.test']), { ok: true, on: true, to: ['a@x.test', 'b@x.test'] });
  eq(await save(false, []), { ok: true, on: false, to: [] });
  eq(await setup(), { on: false, to: [], saved: true, last_sent_at: null, problem: null, late_day: null, gmail_ready: null });
  await as(db, null);
  await db.exec(`insert into sr_email_runs values (1, now(), true)`);
  await db.query(`update mp_settings set is_on = true, email_to = array['a@x.test'], turned_on_at = $1`, [at(21, '06:00')]);
  await open(db, at(24, '07:00'));
  const [{ id }] = await runs(db);
  await claim(db, at(24, '07:00')); await db.query('select mp_failed($1::bigint, $2)', [id, 'Gmail is busy']);
  await as(db, OWNER);
  let s = await setup();
  eq([s.on, s.saved, s.problem, s.gmail_ready, s.last_sent_at], [true, true, 'Gmail is busy', true, null]);
  await as(db, null);
  await db.query('select mp_sent($1::bigint, 1, 1)', [id]);
  await as(db, OWNER);
  s = await setup();
  assert(s.problem === null && s.last_sent_at, 'sent: ' + JSON.stringify(s));
});

await test('A3 a morning with no email is never silent: the card gets the late day, with or without a reason', async () => {
  const db = await runDb({ on: at(24, '06:00') });
  const { owner_id } = await one(db, 'select owner_id from mp_settings');
  const late = async (t) => (await one(db, 'select mp_late_day($1, $2::timestamptz)::text d', [owner_id, t])).d;
  eq([await late(at(24, '07:29')), await late(at(24, '07:30'))], [null, '2026-12-24'], 'half an hour after 7:00, even when no run was ever opened');
  await open(db, at(24, '07:00'));
  eq(await late(at(24, '23:00')), '2026-12-24', 'opened, stopped, no reason written down');
  const [{ id }] = await runs(db);
  await claim(db, at(24, '07:00')); await db.query('select mp_sent($1::bigint, 1, 1)', [id]);
  eq([await late(at(24, '23:00')), await late(at(25, '07:29')), await late(at(25, '07:30'))], [null, null, '2026-12-25'], 'sent; then the next morning');
  eq([await late(at(27, '12:00')), await late(at(28, '07:29')), await late(at(28, '07:30'))], ['2026-12-26', '2026-12-26', '2026-12-28'], 'Sunday looks at Saturday');
  await db.query('update mp_settings set turned_on_at = $1', [at(26, '08:00')]);
  eq([await late(at(27, '12:00')), await late(at(28, '07:30'))], [null, '2026-12-28'], 'turned on after that morning');
  await db.exec('update mp_settings set is_on = false');
  eq(await late(at(28, '12:00')), null, 'off');
  assert(/'late_day', mp_late_day\(v_owner, now\(\)\)/.test(M149()), 'the card asks for now');
});

await test('A2 the tables are closed and the server steps are for the server only', async () => {
  const db = await runDb();
  await open(db, at(24, '07:00'));
  const t = await all(db, `select c.relname n, c.relrowsecurity r, (select count(*)::int from pg_policies p where p.tablename = c.relname) p
    from pg_class c where c.relkind = 'r' and c.relname like 'mp\\_%' order by 1`);
  eq(t, [{ n: 'mp_run_sites', r: true, p: 0 }, { n: 'mp_runs', r: true, p: 0 }, { n: 'mp_settings', r: true, p: 0 }]);
  for (const role of ['anon', 'authenticated']) {
    await asRole(db, role, OWNER);
    for (const x of ['mp_runs', 'mp_run_sites', 'mp_settings']) assert((await err(db.query(`select * from ${x}`))).includes('permission denied'), role + ' ' + x);
  }
  await as(db, null);
  const can = await all(db, `select p.proname n, has_function_privilege('anon', p.oid, 'execute') a, has_function_privilege('authenticated', p.oid, 'execute') u,
    has_function_privilege('service_role', p.oid, 'execute') s from pg_proc p where p.proname like 'mp\\_%' order by 1`);
  const office = ['mp_save', 'mp_setup'], server = ['mp_claim', 'mp_failed', 'mp_files_removed', 'mp_old_files', 'mp_open', 'mp_sent', 'mp_site_done', 'mp_site_failed'];
  for (const n of [...office, ...server]) assert(can.some((c) => c.n === n), n + ' is missing');
  for (const c of can) {
    eq([c.a, c.u], [false, office.includes(c.n)], c.n + ' (anon, signed in)');
    if (server.includes(c.n)) eq(c.s, true, c.n + ' (server)');
  }
  await asRole(db, 'service_role');
  eq(await err(db.query('select mp_open($1::timestamptz), mp_claim($1::timestamptz)', [at(24, '07:05')])), 'no error', 'the server can take a step');
  await as(db, null);
  eq(await one(db, `select public p, file_size_limit::int l, allowed_mime_types m from storage.buckets where id = 'mp-reports'`), { p: false, l: 26214400, m: ['application/pdf'] });
});

await test('R1 a project deleted after the Time Out: the work stays, under its saved name', async () => {
  const db = await runDb();
  await out(db, { name: 'Ana', site: { name: 'Old Site' } }); await out(db, { name: 'Ben', site: { name: 'old site ' } });
  await open(db, at(24, '07:00'));
  const r = await snap(db, 24);
  eq(r.sites.map((s) => [s.system, s.project_id, s.name.toLowerCase().trim(), s.workers]), [[null, null, 'old site', 2]]);
});

await test('R2 turned off, or the list emptied, after it opened: nothing is sent', async () => {
  const db = await runDb();
  await out(db, { site: 'f1' });
  await open(db, at(24, '07:00'));
  await db.exec('update mp_settings set is_on = false');
  eq(await claim(db, at(24, '07:00')), null, 'off');
  await db.exec(`update mp_settings set is_on = true, email_to = '{}'`);
  eq(await claim(db, at(24, '07:00')), null, 'no address');
  await db.exec(`update mp_settings set email_to = array['new@x.test']`);
  eq((await claim(db, at(24, '07:00'))).kind, 'site', 'on again');
  await done(db, (await runs(db))[0].id, 1);
  eq((await claim(db, at(24, '07:00'))).to, ['new@x.test'], 'the list as it is now');
});

await test('R3 the position saved with the Time Out is used, not the profile\'s new one', async () => {
  const db = await runDb();
  await db.exec(`update profiles set position = 'Electrician' where id = '${W}'`);
  await out(db, { name: 'Ana', pos: 'Mason', worker: W });
  await open(db, at(24, '07:00'));
  eq((await snap(db, 24)).sites[0].trades.map((t) => t.heading), ['Masonry']);
});

await test('R4 another company\'s work is never in the report', async () => {
  const db = await runDb();
  await out(db, { name: 'Ana', site: 'f1' });
  await out(db, { name: 'Stranger', site: { name: 'Their Site' }, owner: OWNER_B });
  await open(db, at(24, '07:00'));
  eq(names(await snap(db, 24)), ['Ana']);
});

await test('0149 can be applied twice', async () => {
  const db = await runDb({ times: 2 });
  await out(db);
  eq(await open(db, at(24, '07:00')), 1);
  await db.exec((await import('./mp_base.mjs')).M149());
  eq((await runs(db)).length, 1, 'the run is still there');
  eq(names(await snap(db, 24)).length, 1);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log(failures.map((f) => ' - ' + f).join('\n')); process.exit(1); }
