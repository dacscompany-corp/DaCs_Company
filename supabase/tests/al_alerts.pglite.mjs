// ════════════════════════════════════════════════════════════════════
// WORKMATE PHONE ALERTS (0147) AND SITE NEED ALERTS (0148) — ON PGLITE
//   npm run test:sql
// SETUP: al_base.mjs (stand-in tables + live helpers), then 0147 and 0148
// VERBATIM, each twice, so every 0147 test runs on 0148's functions. Every test gives its own clock (p_now), always Manila time.
// Specs: docs/superpowers/specs/2026-12-22-workmate-phone-alerts-design.md,
//        docs/superpowers/specs/2026-12-24-quick-report-need-alerts-design.md
// ════════════════════════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { PGlite } from '@electric-sql/pglite';
import { ROOT } from './ll_base.mjs';
import { alBase, IDS } from './al_base.mjs';

const mig = (f) => fs.readFileSync(path.join(ROOT, 'supabase/migrations', f), 'utf8').replace(/\r\n/g, '\n');
const M147 = mig('0147_workmate_phone_alerts.sql'), M148 = mig('0148_site_need_alerts.sql');
const { OWNER, SUB, STAFF, A, B, L, O, X, OTHER_OWNER, OUTSIDER, SITE1, SITE2, PM1, OTHER_SITE, TEAM, SV1, SV2, OJT_STAFF } = IDS;
const NOBODY = '99999999-9999-4999-8999-999999999999';

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function assert(c, m) { if (!c) throw new Error(m); }
// jsonb key order is not part of the contract: compare with sorted keys.
const norm = (v) => (Array.isArray(v) ? v.map(norm)
  : v && typeof v === 'object' && !(v instanceof Date) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm(v[k])])) : v);
function eq(a, b, m) {
  const x = JSON.stringify(norm(a)), y = JSON.stringify(norm(b));
  if (x !== y) throw new Error((m || 'not equal') + ': got ' + x + ', expected ' + y);
}

const db = new PGlite();
await db.exec(alBase(ROOT));
await db.exec(M147);
await db.exec(M147);   // idempotent
await db.exec(M148);
await db.exec(M148);   // idempotent

async function as(uid) {
  await db.exec(`reset role; select set_config('test.uid', '${uid || ''}', false);`);
  if (uid) await db.exec('set role authenticated');
}
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const all = async (sql, params = []) => (await db.query(sql, params)).rows;
const refused = async (sql, params, code) => {
  let m = 'no error';
  try { await db.query(sql, params); } catch (e) { m = e.message; }
  assert(m.includes(code), `expected ${code}, got: ${m}`);
};
/** '2026-12-23 08:50' in Manila as an instant. */
const at = (s) => new Date(s.replace(' ', 'T') + (s.length > 16 ? '' : ':00') + '+08:00').toISOString();   // '2026-12-22 10:00', or with seconds
const inst = (n) => '30000000-0000-4000-8000-' + String(n).padStart(12, '0');

const set = async (user, on, who = OWNER) => { await as(who); const r = (await one(`select al_set($1, $2) r`, [user, on])).r; await as(null); return r; };
const me = async (user, now) => { await as(user); const r = (await one(`select al_me($1) r`, [now])).r; await as(null); return r; };
const save = async (user, install, address, allowed = true, version = 1041) => {
  await as(user); const r = (await one(`select al_device_save($1, $2, $3, $4) r`, [install, address, allowed, version])).r; await as(null); return r;
};
const settings = async (body, who = OWNER) => { await as(who); const r = (await one(`select al_settings_save($1) r`, [body])).r; await as(null); return r; };
const DEFAULTS = { in1: '08:50', in2: '09:20', out1: '17:30', out2: '20:00', days: [1, 2, 3, 4, 5], paused: false };
/** Forget every switch, phone and setting between tests. */
const clean = async () => {
  await as(null);
  await db.exec(`delete from al_devices; delete from al_accounts; delete from al_settings;
    delete from attendance_project_config; delete from attendance_project_closure;`);
};
const kindsOn = (r, day) => r.reminders.filter((x) => x.day === day).map((x) => x.kind);

console.log('\nA. Switch, reminder times and phones');
const WED = at('2026-12-23 06:00');

await test('A1 al_set: main owner only; worker and leader allowed; staff, other company refused', async () => {
  await clean();
  eq(await set(A, true), { user_id: A, on: true });
  await set(A, true);
  eq((await one(`select count(*)::int n from al_accounts where user_id = $1`, [A])).n, 1);
  eq(await set(L, true), { user_id: L, on: true });
  await as(STAFF); await refused(`select al_set($1, true)`, [A], 'NOT_MAIN_OWNER');
  await as(SUB); await refused(`select al_set($1, true)`, [A], 'NOT_MAIN_OWNER');
  await as(A); await refused(`select al_set($1, true)`, [A], 'NOT_MAIN_OWNER');
  await as(OWNER);
  await refused(`select al_set($1, true)`, [STAFF], 'ALERTS_ROLE_NOT_ALLOWED');
  await refused(`select al_set($1, true)`, [OUTSIDER], 'USER_NOT_FOUND');
  await refused(`select al_set($1, true)`, [NOBODY], 'USER_NOT_FOUND');
  eq(await set(A, false), { user_id: A, on: false });
  eq((await one(`select count(*)::int n from al_accounts where user_id = $1`, [A])).n, 0);
});

await test('A2 al_me: off -> {on:false, reminders:[]}; inactive X -> the same', async () => {
  await clean();
  eq(await me(A, WED), { on: false, reminders: [] });
  await set(X, true);
  eq(await me(X, WED), { on: false, reminders: [] });
  await as(null);
  eq((await one(`select al_me($1) r`, [WED])).r, { on: false, reminders: [] });
});

await test('A3 al_me on Wed 23 Dec 6:00: 14 days, four reminders that day, at Manila time', async () => {
  await clean(); await set(A, true);
  const r = await me(A, WED);
  eq(r.on, true);
  eq(r.reminders.filter((x) => x.day === '2026-12-23'), [
    { kind: 'in1', at: '2026-12-23T00:50:00Z', day: '2026-12-23' },
    { kind: 'in2', at: '2026-12-23T01:20:00Z', day: '2026-12-23' },
    { kind: 'out1', at: '2026-12-23T09:30:00Z', day: '2026-12-23' },
    { kind: 'out2', at: '2026-12-23T12:00:00Z', day: '2026-12-23' }]);
  eq([...new Set(r.reminders.map((x) => x.day))].length, 14);
  eq(r.reminders[r.reminders.length - 1].day, '2027-01-05');
  eq(r.reminders.map((x) => x.at), r.reminders.map((x) => x.at).slice().sort(), 'in time order');
  // 00:30 in Manila is still the day before in UTC: the plan starts on the Manila day.
  eq((await me(A, at('2026-12-24 00:30'))).reminders[0].day, '2026-12-24');
});

await test('A4 Saturday and Sunday carry only out1 and out2', async () => {
  const r = await me(A, WED);
  eq(kindsOn(r, '2026-12-26'), ['out1', 'out2']);
  eq(kindsOn(r, '2026-12-27'), ['out1', 'out2']);
  eq(kindsOn(r, '2026-12-28'), ['in1', 'in2', 'out1', 'out2']);
});

await test('A5 every open site closed on 25 Dec -> no in1/in2 that day; one site still open -> all four', async () => {
  await clean(); await set(A, true);
  const close = (sys, id) => db.query(`insert into attendance_project_closure (owner_id, project_system, ${sys === 'pc' ? 'folder_id' : 'pm_project_id'}, closed_on)
    values ($1, $2, $3, '2026-12-25')`, [OWNER, sys, id]);
  await close('pc', SITE1); await close('pc', SITE2);
  eq(kindsOn(await me(A, WED), '2026-12-25'), ['in1', 'in2', 'out1', 'out2'], 'the PM site is still open');
  await close('pm', PM1);
  const r = await me(A, WED);
  eq(kindsOn(r, '2026-12-25'), ['out1', 'out2']);
  eq(kindsOn(r, '2026-12-24'), ['in1', 'in2', 'out1', 'out2']);
});

await test('A6 a site hidden from workers does not keep the day open', async () => {
  await db.query(`delete from attendance_project_closure where project_system = 'pm'`);
  eq(kindsOn(await me(A, WED), '2026-12-25'), ['in1', 'in2', 'out1', 'out2']);
  await db.query(`insert into attendance_project_config (owner_id, project_system, pm_project_id, attendance_enabled) values ($1, 'pm', $2, false)`, [OWNER, PM1]);
  eq(kindsOn(await me(A, WED), '2026-12-25'), ['out1', 'out2']);
  // No open site at all is not "every site closed": the days still decide.
  await db.query(`insert into attendance_project_config (owner_id, project_system, folder_id, attendance_enabled) values ($1, 'pc', $2, false), ($1, 'pc', $3, false)`, [OWNER, SITE1, SITE2]);
  eq(kindsOn(await me(A, WED), '2026-12-25'), ['in1', 'in2', 'out1', 'out2']);
});

await test('A7 settings: an empty time drops that kind; Saturday added; paused -> on, no reminders', async () => {
  await clean(); await set(A, true);
  await settings({ ...DEFAULTS, in2: '', out2: null, days: [1, 2, 3, 4, 5, 6] });
  let r = await me(A, WED);
  eq(kindsOn(r, '2026-12-23'), ['in1', 'out1']);
  eq(kindsOn(r, '2026-12-26'), ['in1', 'out1']);
  eq(kindsOn(r, '2026-12-27'), ['out1']);
  await settings({ ...DEFAULTS, in1: '07:15' });
  eq((await me(A, WED)).reminders[0], { kind: 'in1', at: '2026-12-22T23:15:00Z', day: '2026-12-23' });
  await settings({ ...DEFAULTS, paused: true });
  eq(await me(A, WED), { on: true, reminders: [] });
});

await test('A8 al_settings_save: staff NOT_MAIN_OWNER; wrong order or not a time BAD_TIMES; days BAD_DAYS', async () => {
  await clean();
  await as(STAFF); await refused(`select al_settings_save($1)`, [DEFAULTS], 'NOT_MAIN_OWNER');
  await as(SUB); await refused(`select al_settings_save($1)`, [DEFAULTS], 'NOT_MAIN_OWNER');
  await as(OWNER);
  for (const bad of [{ in2: '08:40' }, { in2: '08:50' }, { out1: '21:00' }, { in1: '25:00' }, { in1: 'soon' }, { in2: '', out1: '08:00' }]) {
    await refused(`select al_settings_save($1)`, [{ ...DEFAULTS, ...bad }], 'BAD_TIMES');
  }
  for (const days of [[], [8], [0], ['x'], null, 3]) await refused(`select al_settings_save($1)`, [{ ...DEFAULTS, days }], 'BAD_DAYS');
  await as(null);
  eq((await one(`select count(*)::int n from al_settings`)).n, 0);
  eq((await settings({ ...DEFAULTS, days: [5, 1, 1] })).days, [1, 5]);
});

await test('A9 al_settings_get: owner and staff read the defaults with no row; worker NOT_ADMIN', async () => {
  await clean();
  await as(OWNER);
  eq((await one(`select al_settings_get() r`)).r, { ...DEFAULTS, can_edit: true });
  await as(STAFF);
  eq((await one(`select al_settings_get() r`)).r, { ...DEFAULTS, can_edit: false });
  await settings({ ...DEFAULTS, out1: '' });
  await as(STAFF);
  eq((await one(`select al_settings_get() r`)).r, { ...DEFAULTS, out1: null, can_edit: false });
  await as(OTHER_OWNER);
  eq((await one(`select al_settings_get() r`)).r, { ...DEFAULTS, can_edit: true }, 'another company keeps its own');
  await as(A); await refused(`select al_settings_get()`, [], 'NOT_ADMIN');
});

await test('A10 device: one row per phone, the last to sign in has it; a moved address leaves the old row', async () => {
  await clean(); await set(A, true); await set(B, true);
  eq(await save(A, inst(1), 'addr-1'), { saved: true });
  eq(await save(B, inst(1), 'addr-1'), { saved: true });
  eq(await all(`select install_id, user_id, address from al_devices`), [{ install_id: inst(1), user_id: B, address: 'addr-1' }]);
  await save(A, inst(2), 'addr-1');   // the same address on a new install: nobody else may keep it
  eq(await all(`select install_id, user_id, address from al_devices order by install_id`), [
    { install_id: inst(1), user_id: B, address: null }, { install_id: inst(2), user_id: A, address: 'addr-1' }]);
  // No answer from Google this time (weak signal) is not "no address": the one we have still works.
  await save(A, inst(2), '  ', false, 1042);
  eq(await one(`select address, allowed, app_version from al_devices where install_id = $1`, [inst(2)]), { address: 'addr-1', allowed: false, app_version: 1042 });
  await save(B, inst(2), null);
  eq(await one(`select user_id, address from al_devices where install_id = $1`, [inst(2)]), { user_id: B, address: null }, 'the next person never gets the last one\'s address');
  await as(A);
  await refused(`select al_device_save(null, 'x', true, 1)`, [], 'BAD_DEVICE');
  await refused(`select al_device_save($1, $2, true, 1)`, [inst(3), 'x'.repeat(501)], 'BAD_DEVICE');
});

await test('A11 device: a person whose switch is off leaves no row; remove deletes only their own', async () => {
  await clean(); await set(A, true); await set(B, true);
  await save(A, inst(1), 'addr-1');
  await as(B);
  eq((await one(`select al_device_remove($1) r`, [inst(1)])).r, { removed: false });
  await as(A);
  eq((await one(`select al_device_remove($1) r`, [inst(1)])).r, { removed: true });
  await save(A, inst(1), 'addr-1');
  eq(await save(L, inst(1), 'addr-1'), { saved: false }, 'L is off: takes the phone over, keeps nothing');
  eq(await all(`select * from al_devices`), []);
  await save(A, inst(1), 'addr-1');
  await set(A, false);
  eq(await all(`select * from al_devices`), [], 'turning the switch off forgets the phone');
});

await test('A12 company list: ready, reminders, off, none', async () => {
  await clean();
  for (const p of [A, B, L, O]) await set(p, true);
  await save(A, inst(1), null, false); await save(A, inst(2), 'addr-a');   // the best of two phones counts
  await save(B, inst(3), null, true);
  await save(L, inst(4), 'addr-l', false);
  const want = [{ user_id: A, on: true, phone: 'ready' }, { user_id: B, on: true, phone: 'reminders' },
    { user_id: L, on: true, phone: 'off' }, { user_id: O, on: true, phone: 'none' }];
  await as(OWNER); eq((await one(`select al_company_list() r`)).r, want);
  await as(STAFF); eq((await one(`select al_company_list() r`)).r, want);
  await as(OTHER_OWNER); eq((await one(`select al_company_list() r`)).r, []);
  await as(A); await refused(`select al_company_list()`, [], 'NOT_ADMIN');
});

await test('A13 anon can run nothing; authenticated cannot touch any al_ table or inner function', async () => {
  await as(null);
  const fns = await all(`select p.proname, has_function_privilege('anon', p.oid, 'execute') anon,
      has_function_privilege('authenticated', p.oid, 'execute') auth, p.prosecdef def, array_to_string(p.proconfig, ',') cfg
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'al\\_%' order by 1`);
  eq(fns.filter((f) => f.anon).map((f) => f.proname), []);
  eq(fns.filter((f) => !f.def || !/search_path=public, pg_temp/.test(f.cfg || '')).map((f) => f.proname), []);
  const open = fns.filter((f) => f.auth).map((f) => f.proname);
  for (const f of ['al_company_list', 'al_device_remove', 'al_device_save', 'al_me', 'al_set', 'al_settings_get', 'al_settings_save']) assert(open.includes(f), f + ' must be open');
  for (const f of ['al_config', 'al_live', 'al_work_day', 'al_send_at', 'al_send_until', 'al_unread', 'al_drop_reason', 'al_on_task']) assert(!open.includes(f), f + ' must be closed');
  const tabs = await all(`select c.relname, c.relrowsecurity rls, (select count(*)::int from pg_policies p where p.tablename = c.relname) pol,
      has_table_privilege('anon', c.oid, 'select,insert,update,delete') anon,
      has_table_privilege('authenticated', c.oid, 'select,insert,update,delete') auth
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname like 'al\\_%' order by 1`);
  assert(tabs.length >= 3, 'the al_ tables exist');
  eq(tabs.filter((t) => !t.rls || t.pol || t.anon || t.auth).map((t) => t.relname), []);
});

// ─── B. News for the phones ───────────────────────────────────────────
console.log('\nB. News for the phones');
const wipe = async () => {
  await clean();
  await db.exec(`truncate al_queue, wp_events, wp_acks, wp_blockers, wp_dependencies, wp_task_people, wp_tasks,
    pr_events, pr_line_portions, pr_lines, pr_requests, pr_batches, tl_problems, tl_tools cascade;`);
};
/** Switch on since 1 December, with a phone that can get news. */
let phoneNo = 100;
const on = async (user, { since = '2026-12-01 08:00', owner = OWNER, address = 'addr-' + user.slice(-2), allowed = true } = {}) => {
  await db.query(`insert into al_accounts (user_id, owner_id, set_by, set_at) values ($1, $2, $2, $3)`, [user, owner, at(since)]);
  await db.query(`insert into al_devices (install_id, user_id, owner_id, address, allowed) values ($1, $2, $3, $4, $5)`, [inst(phoneNo++), user, owner, address, allowed]);
};
const task = async (o = {}) => {
  const t = { title: 'Install ceiling frame', status: 'not_started', version: 1, versionAt: '2026-12-22 09:55', added: '2026-12-22 09:00', people: [A], team: null, sentBack: false, owner: OWNER, site: SITE1, ...o };
  const r = await one(`insert into wp_tasks (owner_id, folder_id, team_id, title, status, sent_back, version, version_at)
    values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`, [t.owner, t.site, t.team, t.title, t.status, t.sentBack, t.version, at(t.versionAt)]);
  for (const [i, p] of t.people.entries()) await person(r.id, p, t.added, i ? 'helper' : 'responsible', t.owner);
  return r.id;
};
const person = (t, p, added, role = 'helper', owner = OWNER) =>
  db.query(`insert into wp_task_people (owner_id, task_id, person_id, role, added_at) values ($1, $2, $3, $4, $5)`, [owner, t, p, role, at(added)]);
const wpEv = (t, kind, when, { actor = STAFF, detail = {}, owner = OWNER } = {}) =>
  db.query(`insert into wp_events (owner_id, task_id, actor_id, kind, detail, created_at) values ($1, $2, $3, $4, $5, $6)`, [owner, t, actor, kind, detail, at(when)]);
const ack = (t, p, version = 1) => db.query(`insert into wp_acks (owner_id, task_id, person_id, version) values ($1, $2, $3, $4)`, [OWNER, t, p, version]);
const setTask = (t, sql) => db.query(`update wp_tasks set ${sql} where id = $1`, [t]);
const batch = async (delivery) => (await one(`insert into pr_batches (owner_id, cutoff_at, purchase_on, delivery_on) values ($1, now(), $2, $2) returning id`, [OWNER, delivery])).id;
/** A request with one line per entry of `lines`; each line = a list of batch ids, one per portion (all arranged). */
const request = async (lines, { by = A, enteredBy = null, urgent = false, owner = OWNER } = {}) => {
  const r = (await one(`insert into pr_requests (owner_id, requester_id, folder_id, entered_by) values ($1, $2, $3, $4) returning id`, [owner, by, SITE1, enteredBy])).id;
  const ids = [];
  for (const [i, portions] of lines.entries()) {
    const l = (await one(`insert into pr_lines (owner_id, request_id, position, urgent) values ($1, $2, $3, $4) returning id`, [owner, r, i, urgent && i === 0])).id;
    for (const b of portions) await db.query(`insert into pr_line_portions (owner_id, line_id, batch_id, arranged_at) values ($1, $2, $3, now())`, [owner, l, b]);
    ids.push(l);
  }
  return { id: r, lines: ids };
};
const prEv = (r, kind, when, { line = null, actor = STAFF, detail = {}, owner = OWNER } = {}) =>
  db.query(`insert into pr_events (owner_id, request_id, line_id, actor_id, kind, detail, created_at) values ($1, $2, $3, $4, $5, $6, $7)`, [owner, r, line, actor, kind, detail, at(when)]);
const collect = async (when) => (await one(`select al_collect($1) n`, [at(when)])).n;
const claim = async (when, limit = 20) => (await one(`select al_claim($1, $2) r`, [limit, at(when)])).r;
/** Collect, claim and send: what goes out at that moment, as [person, title, body, open, tag]. */
const goesOut = async (when) => {
  await collect(when);
  const got = await claim(when);
  await db.query(`select al_done($1)`, [got.flatMap((m) => m.ids)]);
  return got.map((m) => [m.user_id, m.title, m.body, m.open, m.tag]).sort();
};
const queue = () => all(`select kind, user_id, state, why from al_queue order by id`);
const states = async () => (await queue()).map((q) => [q.kind, q.state, q.why]);

await test('B1 al_send_at: inside the hours the same moment, else the next 7:00 of Monday to Saturday', async () => {
  const s = async (w) => new Date((await one(`select al_send_at($1) t`, [at(w)])).t).toISOString();
  eq(await s('2026-12-22 10:00'), at('2026-12-22 10:00'));
  eq(await s('2026-12-22 07:00'), at('2026-12-22 07:00'));
  eq(await s('2026-12-22 18:59'), at('2026-12-22 18:59'));
  eq(await s('2026-12-22 19:00'), at('2026-12-23 07:00'));
  eq(await s('2026-12-26 20:00'), at('2026-12-28 07:00'), 'Saturday night');
  eq(await s('2026-12-27 09:00'), at('2026-12-28 07:00'), 'Sunday');
  eq(await s('2026-12-28 06:59'), at('2026-12-28 07:00'));
  eq(await s('2026-12-26 09:00'), at('2026-12-26 09:00'), 'Saturday is a sending day');
});

await test('B2 publish to A and B: two "New task"; collecting twice adds nothing; done = sent, and never again', async () => {
  await wipe(); await on(A); await on(B);
  const t = await task({ people: [A, B] });
  await wpEv(t, 'published', '2026-12-22 09:55');
  eq(await collect('2026-12-22 10:00'), 2);
  eq(await collect('2026-12-22 10:00'), 0);
  const got = await claim('2026-12-22 10:00');
  eq(got.map((m) => [m.user_id, m.title, m.body, m.open, m.tag, m.devices.map((d) => d.address)]).sort(), [
    [A, 'New task', 'Install ceiling frame', 'task:' + t, 'task:' + t, ['addr-04']],
    [B, 'New task', 'Install ceiling frame', 'task:' + t, 'task:' + t, ['addr-05']]]);
  eq(await claim('2026-12-22 10:00'), [], 'already being sent');
  await db.query(`select al_done($1)`, [got.flatMap((m) => m.ids)]);
  eq(await states(), [['N1', 'sent', null], ['N1', 'sent', null]]);
  eq(await goesOut('2026-12-22 10:05'), []);
});

await test('B3 revised: A (already on it) gets "Task changed", B (added in it) gets "New task"', async () => {
  await wipe(); await on(A); await on(B);
  const t = await task({ version: 2, added: '2026-12-10 09:00' });
  await person(t, B, '2026-12-22 09:55');
  await wpEv(t, 'revised', '2026-12-22 09:55');
  eq((await goesOut('2026-12-22 10:00')).map((m) => m.slice(0, 2)), [[A, 'Task changed'], [B, 'New task']]);
});

await test('B3b a helper made responsible in the same edit was already on it -> "Task changed"', async () => {
  await wipe(); await on(A);
  const t = await task({ people: [], version: 2 });
  await person(t, A, '2026-12-10 09:00');
  await db.query(`update wp_task_people set removed_at = $1`, [at('2026-12-22 09:55')]);
  await person(t, A, '2026-12-22 09:55', 'responsible');
  await wpEv(t, 'revised', '2026-12-22 09:55');
  eq((await goesOut('2026-12-22 10:00')).map((m) => m[1]), ['Task changed']);
});

await test('B4 an "edited" event sends nothing; nobody gets their own event', async () => {
  await wipe(); await on(A); await on(B);
  const t = await task({ people: [A, B] });
  await wpEv(t, 'edited', '2026-12-22 09:50');
  eq(await collect('2026-12-22 10:00'), 0);
  await wpEv(t, 'revised', '2026-12-22 09:55', { actor: A });
  eq((await goesOut('2026-12-22 10:00')).map((m) => m[0]), [B]);
});

await test('B5 A read the task before the claim -> dropped, nothing claimed', async () => {
  await wipe(); await on(A);
  const t = await task();
  await wpEv(t, 'published', '2026-12-22 09:55');
  await collect('2026-12-22 10:00');
  await ack(t, A);
  eq(await claim('2026-12-22 10:00'), []);
  eq(await states(), [['N1', 'dropped', 'changed']]);
});

await test('B6 A was taken off the task before the claim -> dropped', async () => {
  await wipe(); await on(A);
  const t = await task();
  await wpEv(t, 'published', '2026-12-22 09:55');
  await collect('2026-12-22 10:00');
  await db.query(`update wp_task_people set removed_at = now()`);
  eq(await claim('2026-12-22 10:00'), []);
  eq(await states(), [['N1', 'dropped', 'changed']]);
});

await test('B7 published 20:00, cancelled 21:00, 7:00 next day -> nobody hears of it', async () => {
  await wipe(); await on(A);
  const t = await task({ added: '2026-12-21 19:00' });
  await wpEv(t, 'published', '2026-12-21 20:00');
  eq(await goesOut('2026-12-21 20:05'), []);
  await setTask(t, `status = 'cancelled'`);
  await wpEv(t, 'cancelled', '2026-12-21 21:00');
  eq(await goesOut('2026-12-21 21:05'), []);
  eq(await goesOut('2026-12-22 07:00'), []);
  eq((await states()).map((s) => s.slice(0, 2)), [['N1', 'dropped'], ['N5', 'dropped']]);
});

await test('B7b the "New task" is waiting for a retry when the task is cancelled -> still nothing', async () => {
  await wipe(); await on(A);
  const t = await task();
  await wpEv(t, 'published', '2026-12-22 09:55');
  await collect('2026-12-22 10:00');
  const [m] = await claim('2026-12-22 10:00');
  await db.query(`select al_failed($1, 'no signal', $2)`, [m.ids, at('2026-12-22 10:00')]);
  await setTask(t, `status = 'cancelled'`);
  await wpEv(t, 'cancelled', '2026-12-22 10:01');
  eq(await goesOut('2026-12-22 10:02'), []);
  eq(await goesOut('2026-12-22 10:10'), []);
});

await test('B8 published last week, cancelled today -> "Task cancelled", opens My Work', async () => {
  await wipe(); await on(A);
  const t = await task({ status: 'cancelled', versionAt: '2026-12-15 09:00' });
  await wpEv(t, 'published', '2026-12-15 09:00');
  await wpEv(t, 'cancelled', '2026-12-22 09:55');
  eq(await goesOut('2026-12-22 10:00'), [[A, 'Task cancelled', 'Install ceiling frame', 'work', 'task:' + t]]);
  await wipe(); await on(A);
  const d = await task({ status: 'cancelled', version: 0 });
  await wpEv(d, 'cancelled', '2026-12-22 09:55');
  eq(await collect('2026-12-22 10:00'), 0, 'a draft nobody was told about');
});

await test('B9 sent back and reopened -> "Task sent back"; approved again before the claim -> dropped', async () => {
  for (const kind of ['sent_back', 'reopened']) {
    await wipe(); await on(A);
    const t = await task({ status: 'in_progress', sentBack: true });
    await ack(t, A);
    await wpEv(t, kind, '2026-12-22 09:55');
    eq((await goesOut('2026-12-22 10:00')).map((m) => m[1]), ['Task sent back']);
  }
  await wipe(); await on(A);
  const t = await task({ status: 'in_progress', sentBack: true });
  await wpEv(t, 'sent_back', '2026-12-22 09:55');
  await collect('2026-12-22 10:00');
  await setTask(t, `status = 'completed', sent_back = false`);
  eq(await claim('2026-12-22 10:00'), []);
});

await test('B10 two problems, one cleared -> nothing; the second cleared -> "You can continue"', async () => {
  await wipe(); await on(A);
  const t = await task({ status: 'in_progress' });
  await ack(t, A);
  await db.query(`insert into wp_blockers (owner_id, task_id, reported_by, cleared_at) values ($1, $2, $3, now()), ($1, $2, $3, null)`, [OWNER, t, A]);
  await wpEv(t, 'blocker_cleared', '2026-12-22 09:55');
  eq(await goesOut('2026-12-22 10:00'), []);
  await db.query(`update wp_blockers set cleared_at = now()`);
  await wpEv(t, 'blocker_cleared', '2026-12-22 10:30');
  eq((await goesOut('2026-12-22 10:35')).map((m) => m[1]), ['You can continue']);
});

await test('B11 A reports done -> only leader L gets "Check this work"; checked first -> dropped', async () => {
  await wipe(); await on(A); await on(B); await on(L);
  const t = await task({ status: 'reported_done', team: TEAM });
  await wpEv(t, 'reported_done', '2026-12-22 09:55', { actor: A });
  eq(await goesOut('2026-12-22 10:00'), [[L, 'Check this work', 'Install ceiling frame', 'task:' + t, 'task:' + t]]);
  const own = await task({ status: 'reported_done', team: TEAM, people: [L] });
  await wpEv(own, 'reported_done', '2026-12-22 10:10', { actor: L });
  eq(await goesOut('2026-12-22 10:15'), [], 'a leader does not check their own work');
  const t2 = await task({ status: 'reported_done', team: TEAM });
  await wpEv(t2, 'reported_done', '2026-12-22 10:20', { actor: A });
  await collect('2026-12-22 10:25');
  await setTask(t2, `status = 'leader_checked'`);
  eq(await claim('2026-12-22 10:25'), []);
});

await test('B12 eight portions of three lines arranged -> one alert, "3 items · expected Fri 25 Dec"', async () => {
  await wipe(); await on(A);
  const past = await batch('2026-12-18'), fri = await batch('2026-12-25'), later = await batch('2027-01-02');
  const r = await request([[fri, later, fri], [past, later, later], [later, later]]);
  for (const [i, n] of [[0, 3], [1, 3], [2, 2]]) for (let k = 0; k < n; k++) await prEv(r.id, 'portion_arranged', '2026-12-22 09:55', { line: r.lines[i] });
  eq(await goesOut('2026-12-22 10:00'), [[A, 'Your request is being arranged', '3 items · expected Fri 25 Dec', 'request:' + r.id, 'request:' + r.id]]);
  const old = await request([[past]]);
  await prEv(old.id, 'portion_arranged', '2026-12-22 10:20', { line: old.lines[0] });
  eq((await goesOut('2026-12-22 10:25')).map((m) => m[2]), ['1 item'], 'a past date is not promised');
});

await test('B13 arranged, then unarranged before the claim -> dropped; the office changes a quantity -> told', async () => {
  await wipe(); await on(A);
  const b = await batch('2026-12-26');
  const r = await request([[b]]);
  await prEv(r.id, 'portion_arranged', '2026-12-22 09:55', { line: r.lines[0] });
  await collect('2026-12-22 10:00');
  await db.query(`update pr_line_portions set arranged_at = null`);
  eq(await claim('2026-12-22 10:00'), []);
  for (const [i, kind] of ['office_quantity_changed', 'office_line_cancelled', 'portion_moved', 'conflict_resolved', 'reduction_resolved'].entries()) {
    await prEv(r.id, kind, `2026-12-22 1${i}:20`, { line: r.lines[0] });
    const out = await goesOut(`2026-12-22 1${i}:25`);
    eq(out, [[A, 'The office changed your request', 'Open it to see what changed', 'request:' + r.id, 'request:' + r.id]], kind);
  }
});

await test('B14 the worker cancelled the request -> dropped; the office cancelled its last item -> told', async () => {
  for (const [by, want] of [['worker', []], ['office', ['The office changed your request']]]) {
    await wipe(); await on(A);
    const r = await request([[]]);
    await prEv(r.id, 'office_line_cancelled', '2026-12-22 09:55', { line: r.lines[0] });
    await db.query(`update pr_requests set status = 'cancelled'`);
    await prEv(r.id, 'request_cancelled', '2026-12-22 09:56', { actor: by === 'worker' ? A : STAFF, detail: by === 'worker' ? { lines: 1 } : { by } });
    eq((await goesOut('2026-12-22 10:00')).map((m) => m[1]), want, by);
  }
});

await test('B15 7:30 "work to read": three working mornings, then no more; none on Saturday or Sunday', async () => {
  const mornings = async (days) => {
    const out = [];
    for (const d of days) {
      await collect(`2026-12-${d} 07:29`);
      const [m] = await goesOut(`2026-12-${d} 07:30`);
      out.push(m ? m[1] + ' | ' + m[2] + ' | ' + m[3] : null);
      eq(await goesOut(`2026-12-${d} 07:35`), [], 'once a day');
    }
    return out;
  };
  const line = 'You have work to read | 1 task to read | work';
  await wipe(); await on(A);
  await task({ versionAt: '2026-12-21 15:00' });                    // Monday, no event: only the morning alert
  eq(await mornings([22, 23, 24, 25]), [line, line, line, null]);
  await wipe(); await on(A);
  const t = await task({ versionAt: '2026-12-18 15:00' });          // Friday
  eq(await mornings([19, 20, 21, 22]), [null, null, line, line]);
  await ack(t, A);
  eq(await mornings([23]), [null], 'read in between');
  // Published today: "New task" already says it, so the morning alert waits for tomorrow.
  await wipe(); await on(A);
  await task({ versionAt: '2026-12-22 07:10' });
  eq(await mornings([22, 23]), [null, line]);
  // Work to check, alone and with work to read; only from 7:30 to noon.
  await wipe(); await on(L);
  const c = await task({ status: 'reported_done', team: TEAM, versionAt: '2026-12-10 09:00' });
  await wpEv(c, 'reported_done', '2026-12-21 16:00', { actor: A });
  await collect('2026-12-21 16:05');
  await db.query(`update al_queue set state = 'sent'`);           // "Check this work" went out on Monday
  eq(await goesOut('2026-12-22 12:00'), []);
  eq((await goesOut('2026-12-22 07:30')).map((m) => m[2]), ['1 task to check']);
  await task({ people: [L], versionAt: '2026-12-21 15:00' });
  await task({ people: [B, L], versionAt: '2026-12-21 15:00' });
  eq((await goesOut('2026-12-23 11:59')).map((m) => m[2]), ['2 tasks to read · 1 to check']);
});

await test('B16 switched on after the event, OJT, inactive, another company -> nothing', async () => {
  await wipe();
  await on(A, { since: '2026-12-22 09:56' }); await on(O); await on(X); await on(OUTSIDER, { owner: OTHER_OWNER });
  const t = await task({ people: [A, O, X, OUTSIDER] });
  await wpEv(t, 'published', '2026-12-22 09:55');
  eq(await collect('2026-12-22 10:00'), 0);
  eq(await goesOut('2026-12-23 07:30'), [], 'nor the morning alert, for a task from before the switch');
});

await test('B17 paused -> dropped; unpausing sends nothing old', async () => {
  await wipe(); await on(A);
  await settings({ ...DEFAULTS, paused: true });
  const t = await task();
  await wpEv(t, 'published', '2026-12-22 09:55');
  await collect('2026-12-22 10:00');
  eq(await states(), [['N1', 'dropped', 'paused']]);
  await settings(DEFAULTS);
  eq(await goesOut('2026-12-22 10:05'), []);
  // Collected, then paused before it went out: a pause stops news at once.
  await wipe(); await on(A);
  const u = await task();
  await wpEv(u, 'published', '2026-12-22 09:55');
  await collect('2026-12-22 10:00');
  await settings({ ...DEFAULTS, paused: true });
  eq(await claim('2026-12-22 10:00'), []);
  eq(await states(), [['N1', 'dropped', 'paused']]);
});

await test('B18 quiet hours, a day too late, and no phone', async () => {
  await wipe(); await on(A);
  const t = await task();
  await wpEv(t, 'published', '2026-12-22 18:58');
  await collect('2026-12-22 19:00');
  eq(await claim('2026-12-22 19:00'), []);
  eq(await states(), [['N1', 'waiting', null]]);
  eq(await claim('2026-12-23 18:59'), []);
  eq(await states(), [['N1', 'dropped', 'old']]);
  // Held by the quiet hours is not "a day late": Saturday evening goes out on Monday.
  await wipe(); await on(A);
  const sat = await task({ added: '2026-12-26 09:00' });
  await wpEv(sat, 'published', '2026-12-26 18:58');
  await collect('2026-12-26 19:00');
  eq((await goesOut('2026-12-28 07:00:04')).map((m) => m[1]), ['New task'], 'the run is never exactly at 7:00:00');
  // Sending was down from Saturday afternoon: the first hour of Monday still counts, later is too late.
  for (const [when, want] of [['2026-12-28 07:59', ['New task']], ['2026-12-28 08:01', []]]) {
    await wipe(); await on(A);
    await wpEv(await task({ added: '2026-12-26 09:00' }), 'published', '2026-12-26 13:05');
    await collect('2026-12-26 13:06');
    eq((await goesOut(when)).map((m) => m[1]), want, when);
  }
  await wipe(); await on(A, { address: null }); await on(B, { allowed: false });
  const u = await task({ people: [A, B] });
  await wpEv(u, 'published', '2026-12-22 09:55');
  eq(await goesOut('2026-12-22 10:00'), []);
  eq(await states(), [['N1', 'dropped', 'no_phone'], ['N1', 'dropped', 'no_phone']]);
  await wipe(); await on(A);
  await wpEv(await task(), 'published', '2026-12-21 09:00');
  eq(await collect('2026-12-22 10:00'), 0, 'an event older than a day is never collected');
});

await test('B19 a failed send waits 5, 15, 60 minutes, then stops; a send that never answered comes back', async () => {
  await wipe(); await on(A);
  await wpEv(await task(), 'published', '2026-12-22 09:55');
  await collect('2026-12-22 10:00');
  let now = '2026-12-22 10:00';
  for (const [i, next] of ['2026-12-22 10:05', '2026-12-22 10:20', '2026-12-22 11:20'].entries()) {
    const [m] = await claim(now);
    assert(m, 'claimed at ' + now);
    await db.query(`select al_failed($1, $2, $3)`, [m.ids, 'x'.repeat(400), at(now)]);
    const q = await one(`select state, tries, due_at from al_queue`);
    eq([q.state, q.tries, new Date(q.due_at).toISOString()], ['waiting', i + 1, at(next)]);
    now = next;
  }
  const [m] = await claim(now);
  await db.query(`select al_failed($1, $2, $3)`, [m.ids, 'x'.repeat(400), at(now)]);
  const q = await one(`select state, tries, char_length(why) n from al_queue`);
  eq([q.state, q.tries, q.n], ['failed', 4, 300]);
  // The sender died after claiming.
  await wipe(); await on(A);
  await wpEv(await task(), 'published', '2026-12-22 09:55');
  await collect('2026-12-22 10:00');
  eq((await claim('2026-12-22 10:00')).length, 1);
  eq((await claim('2026-12-22 10:09')).length, 0);
  eq((await claim('2026-12-22 10:11')).length, 1);
  // A retry never lands in the quiet hours.
  const [w] = await all(`select id from al_queue`);
  await db.query(`select al_failed($1, 'x', $2)`, [[w.id], at('2026-12-26 18:58')]);
  eq(new Date((await one(`select due_at from al_queue`)).due_at).toISOString(), at('2026-12-28 07:00'));
});

await test('B20 no title or body carries a peso sign, a price, a payment or a site name', async () => {
  await wipe(); await on(A); await on(L);
  const b = await batch('2026-12-26');
  const r = await request([[b]]);
  await prEv(r.id, 'portion_arranged', '2026-12-22 09:50', { line: r.lines[0] });
  const r2 = await request([[b]]);
  await prEv(r2.id, 'office_quantity_changed', '2026-12-22 09:50', { line: r2.lines[0] });
  for (const [status, kind, sb] of [['not_started', 'published'], ['not_started', 'revised'], ['in_progress', 'sent_back', true], ['cancelled', 'cancelled'], ['in_progress', 'blocker_cleared'], ['reported_done', 'reported_done']]) {
    await wpEv(await task({ status, sentBack: !!sb, team: TEAM }), kind, '2026-12-22 09:50');
  }
  const out = await goesOut('2026-12-22 10:00');
  eq(out.length, 8, 'every kind but the morning one');
  for (const m of out) assert(!/₱|peso|php|price|total|pay|receipt|agner|santos|residence/i.test(m[1] + ' ' + m[2]), m[1] + ' / ' + m[2]);
});

await test('B21 only the server may run the sending functions', async () => {
  await as(null);
  const fns = (await all(`select p.proname, has_function_privilege('authenticated', p.oid, 'execute') auth, has_function_privilege('service_role', p.oid, 'execute') srv
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('al_collect', 'al_claim', 'al_done', 'al_failed', 'al_device_gone') order by 1`));
  eq(fns.map((f) => [f.proname, f.auth, f.srv]), [['al_claim', false, true], ['al_collect', false, true], ['al_device_gone', false, true],
    ['al_done', false, true], ['al_failed', false, true]]);
  await db.exec('set role service_role');
  await db.query(`select al_collect()`);
  eq((await one(`select al_device_gone($1) r`, [inst(1)])).r, { removed: false });
  await db.exec('reset role');
});

await test('B22 a phone Google says is gone is forgotten; one alert goes to both of a person\'s phones', async () => {
  await wipe(); await on(A);
  await db.query(`insert into al_devices (install_id, user_id, owner_id, address, allowed) values ($1, $2, $3, 'second', true)`, [inst(50), A, OWNER]);
  await wpEv(await task(), 'published', '2026-12-22 09:55');
  await collect('2026-12-22 10:00');
  const [m] = await claim('2026-12-22 10:00');
  eq(m.devices.map((d) => d.address).sort(), ['addr-04', 'second']);
  eq((await one(`select al_device_gone($1) r`, [inst(50)])).r, { removed: true });
  eq((await all(`select address from al_devices`)).map((d) => d.address), ['addr-04']);
});

await test('B23 a newer alert replaces the older; a limit takes the oldest first; old rows are cleared', async () => {
  await wipe(); await on(A); await on(B);
  const t = await task({ version: 2, status: 'in_progress', sentBack: true });
  await wpEv(t, 'revised', '2026-12-22 09:50'); await wpEv(t, 'sent_back', '2026-12-22 09:55');
  await wpEv(await task({ people: [B], title: 'Second' }), 'published', '2026-12-22 09:56');
  await collect('2026-12-22 10:00');
  const first = await claim('2026-12-22 10:00', 1);
  eq(first.map((m) => [m.title, m.ids.length]), [['Task sent back', 2]]);
  eq((await claim('2026-12-22 10:00', 1)).map((m) => m.body), ['Second']);
  await collect('2027-01-25 10:00');
  eq((await queue()).length, 0, 'cleared after 30 days');
});

// ─── C. Alerts for the office ─────────────────────────────────────────
console.log('\nC. Alerts for the office');
const browser = (user, endpoint, { since = '2026-12-01 08:00', owner = OWNER } = {}) =>
  db.query(`insert into al_office_devices (user_id, owner_id, endpoint, p256dh, auth, created_at) values ($1, $2, $3, 'k', 'a', $4)`, [user, owner, endpoint, at(since)]);
const wipeOffice = async () => { await wipe(); await db.exec('delete from al_office_devices'); };
const officeClaim = async (when, limit = 20) => (await one(`select al_office_claim($1, $2) r`, [limit, at(when)])).r;
const officeOut = async (when) => { await collect(when); const got = await officeClaim(when); await db.query(`select al_done($1)`, [got.flatMap((m) => m.ids)]); return got; };
const sent = async (when, o = {}) => { const r = await request(o.lines || [[], [], [], []], o); await prEv(r.id, 'submitted', when, { actor: o.enteredBy || o.by || A, owner: o.owner }); return r.id; };
const blocker = async (when, title = 'Install ceiling frame') => {
  const t = await task({ status: 'in_progress', title });
  const b = (await one(`insert into wp_blockers (owner_id, task_id, reported_by) values ($1, $2, $3) returning id`, [OWNER, t, A])).id;
  await wpEv(t, 'blocker_reported', when, { actor: A, detail: { blocker_id: b, kind: 'materials' } });
  return b;
};
const problem = async (when, number = 12) => {
  const t = (await one(`insert into tl_tools (owner_id, number) values ($1, $2) returning id`, [OWNER, number])).id;
  return (await one(`insert into tl_problems (owner_id, tool_id, kind, reported_by, reported_at) values ($1, $2, 'broken', $3, $4) returning id`, [OWNER, t, A, at(when)])).id;
};

await test('C1 device save, has, remove: owner and staff only; each their own', async () => {
  await wipeOffice();
  for (const who of [OWNER, STAFF]) {
    await as(who);
    eq((await one(`select al_office_device_has('https://push/1') r`)).r, false);
    eq((await one(`select al_office_device_save('https://push/1', 'key', 'auth') r`)).r, { saved: true });
    eq((await one(`select al_office_device_save('https://push/1', 'key2', 'auth') r`)).r, { saved: true });
    eq((await one(`select al_office_device_has('https://push/1') r`)).r, true);
  }
  eq((await one(`select al_office_device_remove('https://push/1') r`)).r, { removed: true });   // staff
  await as(OWNER);
  eq((await one(`select al_office_device_has('https://push/1') r`)).r, true);
  await refused(`select al_office_device_save('ftp://push/1', 'key', 'auth')`, [], 'BAD_DEVICE');
  await refused(`select al_office_device_save('https://push/1', '', 'auth')`, [], 'BAD_DEVICE');
  await as(A);
  await refused(`select al_office_device_save('https://push/1', 'key', 'auth')`, [], 'NOT_ADMIN');
  await as(null);
  await db.query(`update profiles set status = 'inactive' where id = $1`, [STAFF]);
  await as(STAFF);
  await refused(`select al_office_device_save('https://push/1', 'key', 'auth')`, [], 'NOT_ADMIN');
  await as(null);
  await db.query(`update profiles set status = 'active' where id = $1`, [STAFF]);
  eq((await all(`select user_id, p256dh from al_office_devices`)), [{ user_id: OWNER, p256dh: 'key2' }]);
});

await test('C2 one request -> "New request", "Juan D. · 4 items"; an urgent item -> "Urgent request"', async () => {
  await wipeOffice(); await browser(OWNER, 'https://push/o');
  await sent('2026-12-22 09:55');
  const [m] = await officeOut('2026-12-22 10:00');
  eq(m.payload, { title: 'New request', body: 'Juan D. · 4 items', url: '/admin.html?alview=reqQueue', view: 'reqQueue', tag: 'wm-office' });
  eq(m.subs.map((s) => [s.endpoint, s.p256dh, s.auth]), [['https://push/o', 'k', 'a']]);
  await sent('2026-12-22 10:05', { urgent: true, lines: [[]] });
  const [u] = await officeOut('2026-12-22 10:10');
  eq([u.payload.title, u.payload.body], ['Urgent request', 'Juan D. · 1 item']);
  await blocker('2026-12-22 10:15');
  const [b] = await officeOut('2026-12-22 10:20');
  eq([b.payload.title, b.payload.body, b.payload.view], ['Problem on a task', 'Juan D. · Install ceiling frame', 'wpBoard']);
  await problem('2026-12-22 10:25');
  const [t] = await officeOut('2026-12-22 10:30');
  eq([t.payload.title, t.payload.body, t.payload.view], ['Tool problem', 'Juan D. · Tool 12', 'reqTools']);
});

await test('C3 a request the office entered -> nothing', async () => {
  await wipeOffice(); await browser(OWNER, 'https://push/o');
  await sent('2026-12-22 09:55', { enteredBy: STAFF });
  eq(await collect('2026-12-22 10:00'), 0);
});

await test('C4 three requests, a problem and a tool problem -> one alert', async () => {
  await wipeOffice(); await browser(OWNER, 'https://push/o');
  for (const m of [51, 52, 53]) await sent('2026-12-22 09:' + m);
  await blocker('2026-12-22 09:54');
  let out = await officeOut('2026-12-22 10:00');
  eq(out.map((m) => [m.payload.title, m.payload.body, m.payload.view, m.ids.length]), [['3 new requests, 1 problem', 'Open Dacs Web to see them', 'reqQueue', 4]]);
  await blocker('2026-12-22 10:01'); await blocker('2026-12-22 10:02'); await problem('2026-12-22 10:03');
  out = await officeOut('2026-12-22 10:05');
  eq(out.map((m) => [m.payload.title, m.payload.view]), [['2 problems, 1 tool problem', 'wpBoard']]);
});

await test('C5 dealt with before it went out -> dropped', async () => {
  await wipeOffice(); await browser(OWNER, 'https://push/o');
  const r = await sent('2026-12-22 09:51'), b = await blocker('2026-12-22 09:52'), p = await problem('2026-12-22 09:53');
  await collect('2026-12-22 10:00');
  await db.query(`update pr_requests set status = 'cancelled' where id = $1`, [r]);
  await db.query(`update wp_blockers set cleared_at = now() where id = $1`, [b]);
  await db.query(`update tl_problems set closed_at = now() where id = $1`, [p]);
  eq(await officeClaim('2026-12-22 10:00'), []);
  eq((await states()).map((s) => s.slice(1)), [['dropped', 'changed'], ['dropped', 'changed'], ['dropped', 'changed']]);
});

await test('C6 a browser added after the event gets nothing; two browsers of one person -> one alert, two addresses', async () => {
  await wipeOffice(); await browser(OWNER, 'https://push/o', { since: '2026-12-22 09:56' });
  await sent('2026-12-22 09:55');
  eq(await collect('2026-12-22 10:00'), 0);
  await browser(OWNER, 'https://push/o2');
  eq((await officeOut('2026-12-22 10:00')).map((m) => m.subs.length), [2]);
});

await test('C7 the limit counts browsers: the rest go next time; other companies and the second owner see nothing', async () => {
  await wipeOffice();
  await browser(OWNER, 'https://push/o'); await browser(STAFF, 'https://push/s1'); await browser(STAFF, 'https://push/s2');
  await browser(SUB, 'https://push/sub', { owner: SUB }); await browser(OTHER_OWNER, 'https://push/x', { owner: OTHER_OWNER });
  await sent('2026-12-22 09:55');
  eq(await collect('2026-12-22 10:00'), 2);
  const first = await officeClaim('2026-12-22 10:00', 1), second = await officeClaim('2026-12-22 10:00', 1), third = await officeClaim('2026-12-22 10:00', 1);
  eq([first.length, second.length, third.length], [1, 1, 0]);
  eq([...first, ...second].map((m) => m.subs.length).sort(), [1, 2], 'one person\'s browsers are never split');
  await sent('2026-12-22 10:05', { by: OUTSIDER, owner: OTHER_OWNER });
  await collect('2026-12-22 10:06');
  eq((await officeClaim('2026-12-22 10:06')).map((m) => m.subs[0].endpoint), ['https://push/x']);
});

await test('C8 staff made inactive after collecting -> dropped; paused, quiet hours and a dead browser', async () => {
  await wipeOffice(); await browser(STAFF, 'https://push/s1');
  await sent('2026-12-22 09:55');
  await collect('2026-12-22 10:00');
  await db.query(`update profiles set status = 'inactive' where id = $1`, [STAFF]);
  eq(await officeClaim('2026-12-22 10:00'), []);
  await db.query(`update profiles set status = 'active' where id = $1`, [STAFF]);
  eq((await states()), [['S1', 'dropped', 'changed']]);
  await sent('2026-12-22 20:00');
  eq(await officeOut('2026-12-22 20:05'), []);
  await settings({ ...DEFAULTS, paused: true });
  eq(await officeOut('2026-12-23 07:00'), []);
  await settings(DEFAULTS);
  await sent('2026-12-23 08:00');
  const [m] = (await collect('2026-12-23 08:05'), await officeClaim('2026-12-23 08:05'));
  eq((await officeClaim('2026-12-23 08:06')), []);
  eq((await officeClaim('2026-12-23 08:16')).length, 1, 'a run that died gives it back');
  eq((await one(`select al_office_device_gone($1) r`, [m.subs[0].id])).r, { removed: true });
  eq(await all(`select * from al_office_devices`), []);
});

await test('C8b a request sent late on Saturday reaches the office on Monday', async () => {
  await wipeOffice(); await browser(STAFF, 'https://push/s1');
  await sent('2026-12-26 18:58');
  await collect('2026-12-26 19:00');
  eq((await officeClaim('2026-12-28 07:00:04')).map((m) => m.payload.title), ['New request']);
  await wipeOffice(); await browser(STAFF, 'https://push/s1');
  await sent('2026-12-26 18:58');
  await collect('2026-12-26 19:00');
  eq(await officeClaim('2026-12-28 08:01'), []);
  eq(await states(), [['S1', 'dropped', 'old']]);
});

await test('C9 workers\' news and office alerts never mix; only the server may send', async () => {
  await wipeOffice(); await browser(OWNER, 'https://push/o'); await on(A);
  await sent('2026-12-22 09:55');
  await wpEv(await task(), 'published', '2026-12-22 09:55');
  await collect('2026-12-22 10:00');
  eq((await claim('2026-12-22 10:00')).map((m) => m.title), ['New task']);
  eq((await officeClaim('2026-12-22 10:00')).map((m) => m.payload.title), ['New request']);
  const fns = await all(`select p.proname, has_function_privilege('authenticated', p.oid, 'execute') auth, has_function_privilege('service_role', p.oid, 'execute') srv
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'al\\_office\\_%' order by 1`);
  eq(fns.map((f) => [f.proname, f.auth]), [['al_office_claim', false], ['al_office_company', false], ['al_office_device_gone', false], ['al_office_device_has', true],
    ['al_office_device_remove', true], ['al_office_device_save', true], ['al_office_drop_reason', false], ['al_office_live', false]]);
});

// ─── D. Site needs and the office's answers (0148) ────────────────────
console.log('\nD. Site needs and the office\'s answers (0148)');
const wipeSite = async () => { await wipeOffice(); await db.exec('truncate sr_need_events, sr_needs, sr_replies, sr_reports, sr_supervisor_sites, sr_push_subscriptions cascade'); };
const siteTo = async (sup, sys = 'pc', proj = SITE1) => {
  await db.query(`update sr_supervisor_sites set removed_at = now(), removed_by = $1 where project_system = $2 and project_id = $3 and removed_at is null`, [OWNER, sys, proj]);
  if (sup) await db.query(`insert into sr_supervisor_sites (owner_id, supervisor_id, project_system, project_id, assigned_by) values ($1, $2, $3, $4, $1)`, [OWNER, sup, sys, proj]);
};
const phone = (user, endpoint, { since = '2026-12-01 08:00', kind = 'reminder' } = {}) =>
  db.query(`insert into sr_push_subscriptions (owner_id, user_id, kind, endpoint, p256dh, auth, created_at) values ($1, $2, $3, $4, 'k', 'a', $5)`, [OWNER, user, kind, endpoint, at(since)]);
const needEv = (id, action, actor, when) =>
  db.query(`insert into sr_need_events (need_id, op_id, actor, at, action) values ($1, gen_random_uuid(), $2, $3, $4)`, [id, actor, at(when), action]);
const need = async (when, { title = '20 bags of cement', type = 'delivery', by = '2026-12-30', who = SV1, sys = 'pc', proj = SITE1 } = {}) => {
  const id = (await one(`insert into sr_needs (owner_id, project_system, project_id, op_id, need_type, title, needed_by, raised_by, raised_at, raised_day)
    values ($1, $2, $3, gen_random_uuid(), $4, $5, $6, $7, $8, $9) returning id`, [OWNER, sys, proj, type, title, by, who, at(when), when.slice(0, 10)])).id;
  await needEv(id, 'raised', who, when);
  return id;
};
const answer = async (id, action, when, { reply = null, actor = STAFF } = {}) => {
  const status = { taken: 'handling', taken_over: 'handling', done: 'done', cant: 'cant', cancelled: 'cancelled' }[action];
  await db.query(`update sr_needs set status = $2, handler_id = case when $2 = 'handling' then $3::uuid else handler_id end, reply = coalesce($4, reply) where id = $1`, [id, status, actor, reply]);
  await needEv(id, action, actor, when);
};
const officeReply = async (text, when, { sys = 'pc', proj = SITE1 } = {}) => {
  const day = when.slice(0, 10);
  await db.query(`insert into sr_reports (owner_id, project_system, project_id, report_day, kind, body, sent_by, sent_at)
    values ($1, $2, $3, $4, 'report', '{}', $5, $6) on conflict do nothing`, [OWNER, sys, proj, day, SV1, at(when)]);
  return (await one(`insert into sr_replies (owner_id, report_id, op_id, author_id, text, at)
    select $1, r.id, gen_random_uuid(), $2, $3, $4 from sr_reports r where r.project_system = $5 and r.project_id = $6 and r.report_day = $7 returning id`, [OWNER, STAFF, text, at(when), sys, proj, day])).id;
};
const supClaim = async (when, limit = 5) => (await one(`select al_supervisor_claim($1, $2) r`, [limit, at(when)])).r;
const supOut = async (when) => { await collect(when); const got = await supClaim(when); await db.query(`select al_done($1)`, [got.flatMap((m) => m.ids)]); return got; };
/** [phone, title, body, view, tag] of each message. */
const says = (list) => list.map((m) => [m.subs[0].endpoint, m.payload.title, m.payload.body, m.payload.view, m.payload.tag]);
const setUp = async () => { await wipeSite(); await siteTo(SV1); await phone(SV1, 'https://push/sv1'); await browser(STAFF, 'https://push/s'); };

await test('D1 a site need reaches the office: who, what kind, what; wanted today, tomorrow or later', async () => {
  await setUp();
  await need('2026-12-22 09:55');
  const [m] = await officeOut('2026-12-22 10:00');
  eq(m.payload, { title: 'Site need', body: 'Ana R. · Delivery: 20 bags of cement', url: '/admin.html?alview=dailyReports', view: 'dailyReports', tag: 'wm-office' });
  await need('2026-12-22 10:05', { by: '2026-12-23', type: 'permit_pullout', title: 'Pullout permit' });
  eq((await officeOut('2026-12-22 10:10')).map((x) => [x.payload.title, x.payload.body]), [['Site need for tomorrow', 'Ana R. · Permit / pullout: Pullout permit']]);
  await need('2026-12-22 10:15', { by: '2026-12-22' });
  eq((await officeOut('2026-12-22 10:20')).map((x) => x.payload.title), ['Site need for today']);
  await need('2026-12-22 20:00', { by: '2026-12-23' });
  eq((await officeOut('2026-12-23 07:00')).map((x) => x.payload.title), ['Site need for today'], 'asked last night for "tomorrow": that is today by now');
});

await test('D2 several needs -> one alert; mixed with a request -> both counted', async () => {
  await setUp();
  for (const m of [50, 51, 52]) await need('2026-12-22 09:' + m);
  eq((await officeOut('2026-12-22 10:00')).map((m) => [m.payload.title, m.payload.body, m.payload.view]), [['3 site needs', 'Open Dacs Web to see them', 'dailyReports']]);
  await sent('2026-12-22 10:05'); await need('2026-12-22 10:06'); await need('2026-12-22 10:07');
  eq((await officeOut('2026-12-22 10:10')).map((m) => [m.payload.title, m.payload.view]), [['1 new request, 2 site needs', 'reqQueue']]);
});

await test('D3 a need already taken or cancelled sends the office nothing', async () => {
  await setUp();
  const a = await need('2026-12-22 09:50'), b = await need('2026-12-22 09:51');
  await answer(a, 'taken', '2026-12-22 09:55'); await answer(b, 'cancelled', '2026-12-22 09:56', { actor: SV1 });
  eq(await officeOut('2026-12-22 10:00'), []);
  eq((await states()).filter((x) => x[0] === 'S4'), [['S4', 'dropped', 'changed'], ['S4', 'dropped', 'changed']]);
});

await test('D4 never an OJT office account, not even one who became an intern after it was queued', async () => {
  await setUp(); await browser(OJT_STAFF, 'https://push/ojt');
  await need('2026-12-22 09:55'); await sent('2026-12-22 09:56');
  const got = await officeOut('2026-12-22 10:00');
  eq(Object.fromEntries(got.map((m) => [m.subs[0].endpoint, m.payload.title])), { 'https://push/s': '1 new request, 1 site need', 'https://push/ojt': 'New request' });
  await need('2026-12-22 10:05');
  await collect('2026-12-22 10:06');
  await db.query(`insert into ojt_accounts (user_id, owner_id, set_by) values ($1, $2, $2)`, [STAFF, OWNER]);
  try { eq(await officeClaim('2026-12-22 10:10'), []); }
  finally { await db.query(`delete from ojt_accounts where user_id = $1`, [STAFF]); }
});

await test('D5 V1 to V4: what the supervisor reads and where it opens', async () => {
  await setUp();
  const a = await need('2026-12-22 09:00');
  await answer(a, 'taken', '2026-12-22 09:55');
  let got = await supOut('2026-12-22 10:00');
  eq(says(got), [['https://push/sv1', 'Office is on it', '20 bags of cement', 'siteNeeds', 'need:' + a]]);
  eq(got[0].payload.url, '/admin.html?alview=siteNeeds');
  eq(Object.keys(got[0].subs[0]).sort(), ['auth', 'endpoint', 'id', 'p256dh']);
  await answer(a, 'done', '2026-12-22 10:05', { reply: 'Arrives 2 PM' });
  eq(says(await supOut('2026-12-22 10:10')), [['https://push/sv1', 'Done: 20 bags of cement', 'Arrives 2 PM', 'siteNeeds', 'need:' + a]]);
  const b = await need('2026-12-22 10:11', { title: 'Backhoe' });
  await answer(b, 'taken', '2026-12-22 10:12');
  await supOut('2026-12-22 10:15');
  await answer(b, 'cant', '2026-12-22 10:16', { reply: 'All rented out' });
  eq(says(await supOut('2026-12-22 10:20')), [['https://push/sv1', "Can't: Backhoe", 'All rented out', 'siteNeeds', 'need:' + b]]);
  const y = await officeReply('Good work today', '2026-12-22 10:25');
  eq(says(await supOut('2026-12-22 10:30')), [['https://push/sv1', 'Reply from the office', 'Good work today', 'siteToday', 'reply:' + y]]);
  eq(await supOut('2026-12-22 10:35'), [], 'each once');
});

await test('D6 done with no reply, a long reply, and an office account with no name', async () => {
  await setUp();
  const a = await need('2026-12-22 09:00');
  await answer(a, 'taken', '2026-12-22 09:01', { actor: OWNER });
  await db.query(`update profiles set display_name = null where id = $1`, [OWNER]);
  try { eq(says(await supOut('2026-12-22 09:05')).map((m) => m[1]), ['The office is on it']); }
  finally { await db.query(`update profiles set display_name = 'Main Owner' where id = $1`, [OWNER]); }
  await answer(a, 'done', '2026-12-22 09:10');
  eq(says(await supOut('2026-12-22 09:15')).map((m) => m.slice(1, 3)), [['Done: 20 bags of cement', '']]);
  await officeReply('x'.repeat(500), '2026-12-22 09:20');
  const body = (await supOut('2026-12-22 09:25'))[0].payload.body;
  eq([body.length, body.slice(-2)], [160, 'x…']);
});

await test('D7 taken and finished before it went out -> only the end; taken over -> nothing more, the new name if still waiting', async () => {
  await setUp();
  const a = await need('2026-12-22 09:00');
  await answer(a, 'taken', '2026-12-22 09:55'); await answer(a, 'done', '2026-12-22 09:58');
  eq(says(await supOut('2026-12-22 10:00')).map((m) => m[1]), ['Done: 20 bags of cement']);
  const b = await need('2026-12-22 10:01', { title: 'Backhoe' });
  await answer(b, 'taken', '2026-12-22 10:02'); await answer(b, 'taken_over', '2026-12-22 10:03', { actor: OWNER });
  eq(says(await supOut('2026-12-22 10:05')).map((m) => m[1]), ['Main is on it']);
  await answer(b, 'taken_over', '2026-12-22 10:06');
  eq(await supOut('2026-12-22 10:10'), []);
});

await test('D8 several answers waiting -> one alert', async () => {
  await setUp();
  const a = await need('2026-12-22 09:00');
  await answer(a, 'taken', '2026-12-22 09:55'); await officeReply('Send more photos', '2026-12-22 09:56');
  const got = await supOut('2026-12-22 10:00');
  eq(says(got), [['https://push/sv1', '2 answers from the office', 'Tap to see them', 'siteNeeds', 'site-answers']]);
  eq(got[0].ids.length, 2);
  await officeReply('One', '2026-12-22 10:01'); await officeReply('Two', '2026-12-22 10:02');
  eq(says(await supOut('2026-12-22 10:05')).map((m) => [m[1], m[3]]), [['2 answers from the office', 'siteToday']]);
});

await test('D9 before the switch, a summary-only browser, switched off, paused, quiet hours, a day late', async () => {
  await wipeSite(); await siteTo(SV1); await phone(SV1, 'https://push/late', { since: '2026-12-22 09:56' }); await phone(SV1, 'https://push/sum', { kind: 'summary' });
  const a = await need('2026-12-22 09:00');
  await answer(a, 'taken', '2026-12-22 09:55');
  eq(await supOut('2026-12-22 10:00'), [], 'from before the switch');
  await answer(a, 'done', '2026-12-22 10:05');
  eq((await supOut('2026-12-22 10:10')).map((m) => m.subs.map((s) => s.endpoint)), [['https://push/late']], 'never the summary browser');
  await officeReply('Late night', '2026-12-22 20:00');
  eq(await supOut('2026-12-22 20:05'), [], 'quiet');
  eq((await supOut('2026-12-23 07:00')).length, 1, 'in the morning');
  await officeReply('A', '2026-12-23 08:00');
  await settings({ ...DEFAULTS, paused: true });
  eq(await supOut('2026-12-23 08:05'), []);
  await settings(DEFAULTS);
  eq(await supOut('2026-12-23 08:10'), [], 'a pause is not made up for later');
  await officeReply('B', '2026-12-23 09:00');
  await collect('2026-12-23 09:05');
  eq(await supClaim('2026-12-24 09:01'), []);
  await officeReply('C', '2026-12-24 09:10');
  await collect('2026-12-24 09:11');
  await db.query(`delete from sr_push_subscriptions`);
  eq(await supClaim('2026-12-24 09:15'), []);
  eq((await states()).slice(-2), [['V4', 'dropped', 'old'], ['V4', 'dropped', 'no_phone']]);
});

await test('D10 a site that changed hands overnight: only the new supervisor is told, and nothing twice (Review Focus 4)', async () => {
  await setUp(); await phone(SV2, 'https://push/sv2');
  const a = await need('2026-12-22 09:00');
  await answer(a, 'taken', '2026-12-22 20:00');
  await collect('2026-12-22 20:05');
  await siteTo(SV2);
  eq(says(await supOut('2026-12-23 07:00')).map((m) => m.slice(0, 2)), [['https://push/sv2', 'Office is on it']]);
  await siteTo(SV1);
  eq(await supOut('2026-12-23 07:05'), [], 'already told');
  await officeReply('Good work', '2026-12-23 07:10');
  eq(says(await supOut('2026-12-23 07:15')).map((m) => m[0]), ['https://push/sv1']);
  await siteTo(SV2);
  eq(await supOut('2026-12-23 07:20'), [], 'an answer that went out is not sent again to whoever has the site next');
  await siteTo(SV1);
  await answer(a, 'done', '2026-12-23 08:00');
  await siteTo(null);
  eq(await supOut('2026-12-23 08:05'), [], 'nobody has the site');
  await siteTo(SV1);
  await db.query(`update profiles set status = 'inactive' where id = $1`, [SV1]);
  try { eq(await supOut('2026-12-23 08:10'), [], 'switched off'); }
  finally { await db.query(`update profiles set status = 'active' where id = $1`, [SV1]); }
});

await test('D11 a run that died comes back after 10 minutes, a failed push is tried again, the limit counts phones', async () => {
  await setUp(); await siteTo(SV2, 'pm', PM1); await phone(SV2, 'https://push/sv2a'); await phone(SV2, 'https://push/sv2b');
  await officeReply('One', '2026-12-22 09:55'); await officeReply('Two', '2026-12-22 09:56', { sys: 'pm', proj: PM1 });
  await collect('2026-12-22 10:00');
  const first = await supClaim('2026-12-22 10:00', 1), second = await supClaim('2026-12-22 10:00', 1);
  eq([first.length, second.length, second[0].subs.length], [1, 1, 2]);
  eq(await supClaim('2026-12-22 10:05'), []);
  eq((await supClaim('2026-12-22 10:11')).length, 2, 'both back');
  await db.query(`select al_failed($1, 'push 500', $2)`, [[...first, ...second].flatMap((m) => m.ids), at('2026-12-22 10:12')]);
  eq(await supClaim('2026-12-22 10:14'), []);
  eq((await supClaim('2026-12-22 10:18')).length, 2);
});

await test('D12 the three kinds of alerts never mix, and only the server may send', async () => {
  await setUp(); await on(A);
  await wpEv(await task(), 'published', '2026-12-22 09:55');
  const a = await need('2026-12-22 09:50');
  await officeReply('Hello', '2026-12-22 09:56');
  await collect('2026-12-22 10:00');
  eq((await claim('2026-12-22 10:00')).map((m) => m.title), ['New task']);
  eq((await officeClaim('2026-12-22 10:00')).map((m) => m.payload.title), ['Site need']);
  eq((await supClaim('2026-12-22 10:00')).map((m) => m.payload.title), ['Reply from the office']);
  const NEW = ['al_need_type', 'al_supervisor_claim', 'al_supervisor_drop_reason', 'al_supervisor_live', 'al_collect', 'al_office_claim', 'al_office_drop_reason', 'sr_report_start_at'];
  const fns = await all(`select p.proname n, has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute') open,
      p.prosecdef def, array_to_string(p.proconfig, ';') cfg from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any ($1)`, [NEW]);
  eq(fns.length, NEW.length);
  assert(fns.every((f) => !f.open && f.def && f.cfg === 'search_path=public, pg_temp'), JSON.stringify(fns));
  eq((await one(`select has_function_privilege('service_role', 'al_supervisor_claim(int, timestamptz)', 'execute') r`)).r, true);
});

await test('D13 the kind words are the screens\' own', async () => {
  const { NEED_TYPES } = createRequire(import.meta.url)(path.join(ROOT, 'js/site-report-core.js'));
  for (const [k, label] of Object.entries(NEED_TYPES)) eq((await one(`select al_need_type($1) t`, [k])).t, label, k);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { for (const f of failures) console.log('  - ' + f); process.exit(1); }
