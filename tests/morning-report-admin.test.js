// ════════════════════════════════════════════════════════════════════
// The Morning Progress Report on the office side (0149):
//   node tests/morning-report-admin.test.js
// Zero dependencies. The card (js/morning-report-admin.js) runs here for real,
// on a small stand-in for its page element and for the server.
//   K1      the type of work beside a position
//   K2      the status line
//   K3..K5  the card: its words, who sees it, adding, removing and saving
//   K6..K7  where the type of work shows, how the card is placed, fences
// ════════════════════════════════════════════════════════════════════
'use strict';
const fs = require('fs');
const path = require('path');
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8').replace(/\r\n/g, '\n');
globalThis.SiteReportCore = require('../js/site-report-core.js');
const W = require('../js/weekly-report-data.js');
const P = require('../js/weekly-report-print.js');
const M = require('../js/morning-report-admin.js');

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
console.error = () => {};   // the refusals below are made on purpose; the card writes each to the console
function ok(c, m) { if (!c) throw new Error(m || 'assertion failed'); }
function eq(a, b, label) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error((label ? label + ': ' : '') + 'expected ' + y + ', got ' + x);
}
const words = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');

const SETUP = { on: true, to: ['boss@x.test'], saved: true, last_sent_at: '2026-12-23T23:06:00Z', problem: null, late_day: null, gmail_ready: true };
/** The card on a stand-in page. server: { mp_setup, mp_save } → an answer, an Error to throw, or a function of the arguments. */
async function card(server) {
  const calls = [], on = {};
  globalThis.sbClient = { rpc: async (name, args) => {
    calls.push(args === undefined ? [name] : [name, args]);
    let a = server[name];
    if (typeof a === 'function') a = a(args);
    return a instanceof Error ? { data: null, error: a } : { data: a, error: null };
  } };
  const el = { innerHTML: '', querySelector: () => null, addEventListener: (type, fn) => { on[type] = fn; } };
  const shown = await M.mount(el);
  const target = (mr, i) => { const t = { dataset: { mr, i: String(i) }, disabled: false }; t.closest = () => t; return t; };
  return { el, shown, calls, words: () => words(el.innerHTML),
    press: (mr, i) => on.click({ target: target(mr, i) }),
    type: (value) => { const t = target('text'); t.value = value; on.input({ target: t }); },
    enter: () => on.keydown({ key: 'Enter', target: target('text'), preventDefault() {} }) };
}
const refuse = (message, code) => Object.assign(new Error(message), { code });

(async () => {
  console.log('\nK. The office card and the type of work');
  await test('K1 the type of work beside a position', () => {
    eq(W.wrWorkLabel('Helper (Team A)', 'ceiling'), 'Helper · Ceiling');
    eq(W.wrWorkLabel('Mason', null), 'Mason');
    eq(W.wrWorkLabel('', 'other'), 'Other');
    eq(W.wrWorkLabel('', null), '—');
    eq(W.wrWorkLabel(null, undefined), '—');
    eq(W.wrWorkLabel('Helper (Team A)', null), 'Helper (Team A)', 'no answer: the position as it was');
    eq(W.wrWorkLabel('Helper', 'gardening'), 'Helper', 'a type we do not know is not shown');
    // The eight types are the database's.
    const sql = /timeout_work_type in\s*\(([^)]*)\)/.exec(read('supabase/migrations/0149_morning_progress_report.sql'))[1];
    for (const t of sql.match(/[a-z]+/g)) eq(W.wrWorkLabel('Helper', t), 'Helper · ' + t[0].toUpperCase() + t.slice(1));
  });

  await test('K1b nobody gets a stray dash: no position and no type of work means nothing beside the name', () => {
    const e = (position, type) => W.wrEntry({ id: 'r', worker_id: 'w', worker_name: 'Ana', worker_position: position, work_date: '2026-12-23', status: 'complete', timeout_at: '2026-12-23T09:00:00Z',
      timeout_project_system: 'pc', timeout_folder_id: 'f', timeout_project_name: 'Site A', timeout_photo_path: 'p', timeout_work_type: type }).work;
    eq([e('', null), e(null, undefined), e('Mason', null), e('', 'tiling')], ['', '', 'Mason', 'Tiling']);
    ok(/\(en\.work \? ' · ' \+ esc\(en\.work\) : ''\)/.test(read('js/weekly-report-admin.js')), 'the project pop-up');
    ok(/\(e\.work \? ' · ' \+ esc\(e\.work\) : ''\)/.test(read('js/weekly-report-print.js')), 'the print');
  });

  await test('K2 the status line', () => {
    eq(M.statusLine(SETUP), 'Last sent: Thu 24 Dec, 7:06 AM');
    eq(M.statusLine({ ...SETUP, last_sent_at: null }), 'Not sent yet');
    eq(M.statusLine({ ...SETUP, gmail_ready: false, problem: 'x' }), 'Gmail not set up yet');
    eq(M.statusLine({ ...SETUP, gmail_ready: null }), 'Gmail not set up yet');
    eq(M.statusLine({ ...SETUP, problem: 'Gmail is busy' }), 'Problem: Gmail is busy · will try again');
    eq(M.statusLine({ ...SETUP, late_day: '2026-12-24' }), 'Problem: the report of Thu 24 Dec is not sent yet · will try again', 'a late morning is never silent');
    eq(M.statusLine({ ...SETUP, late_day: '2026-12-24', problem: 'Gmail is busy' }), 'Problem: Gmail is busy · will try again', 'the reason, when there is one');
    eq(M.statusLine({ ...SETUP, on: false, problem: 'Gmail is busy' }), 'Last sent: Thu 24 Dec, 7:06 AM', 'off: nothing will be tried again');
  });

  await test('K3 the card says what the design says', async () => {
    const c = await card({ mp_setup: SETUP });
    eq([c.shown, c.calls], [true, [['mp_setup']]]);
    for (const w of ['Morning progress report', 'Every morning at 7:00, Monday-Saturday', 'boss@x.test', '1 of 5', 'Each address gets worker names and site photos.', 'Last sent: Thu 24 Dec, 7:06 AM', 'Save'])
      ok(c.words().includes(w), 'missing: ' + w);
    ok(/role="switch" aria-checked="true"/.test(c.el.innerHTML));
    const off = await card({ mp_setup: { ...SETUP, on: false, to: ['<b>@x.test'], last_sent_at: null } });
    ok(/role="switch" aria-checked="false"/.test(off.el.innerHTML) && off.words().includes('Not sent yet'));
    ok(!off.el.innerHTML.includes('<b>@'), 'escaped');
    const full = await card({ mp_setup: { ...SETUP, to: ['a@x.test', 'b@x.test', 'c@x.test', 'd@x.test', 'e@x.test'] } });
    ok(full.words().includes('5 of 5') && !/data-mr="text"/.test(full.el.innerHTML), 'five addresses: no box for a sixth');
  });

  await test('K4 only the main owner sees it; before 0149 nobody does; any other error stays inside the card', async () => {
    for (const e of [refuse('MAIN_OWNER_ONLY', 'P0001'), refuse('OFFICE_ONLY', 'P0001'), refuse('Could not find the function public.mp_setup without parameters in the schema cache', 'PGRST202')]) {
      const c = await card({ mp_setup: e });
      eq([c.shown, c.el.innerHTML], [false, ''], e.message);
    }
    let first = true;
    const c = await card({ mp_setup: () => { if (first) { first = false; return refuse('Failed to fetch'); } return SETUP; } });
    ok(c.shown && c.words().includes('Morning progress report') && /role="alert"/.test(c.el.innerHTML) && !/data-mr="save"/.test(c.el.innerHTML), 'the error, and nothing to save');
    await c.press('retry');
    ok(c.words().includes('boss@x.test') && !/role="alert"/.test(c.el.innerHTML), 'Try again loads it');
    delete globalThis.sbClient;
    eq(await M.mount({ innerHTML: '', querySelector: () => null, addEventListener() {} }), true, 'no connection is an error in the card, not a crash');
  });

  await test('K5 switching, adding, removing and saving', async () => {
    const save = (a) => ({ ok: true, on: a.p_on, to: a.p_emails });
    let c = await card({ mp_setup: { ...SETUP, on: false }, mp_save: save });
    await c.press('switch');
    ok(c.words().includes('Not saved yet. Press Save.') && c.calls.length === 1, 'the switch waits for Save, and says so');
    c.type(' Client@X.test ');
    await c.press('save');
    eq(c.calls.at(-1), ['mp_save', { p_on: true, p_emails: ['boss@x.test', 'client@x.test'] }], 'an address still typed in the box goes in first');
    ok(c.words().includes('Saved.') && !c.words().includes('Not saved yet') && c.words().includes('2 of 5'));

    c.type('third@x.test'); c.enter();
    ok(c.words().includes('3 of 5') && c.words().includes('Not saved yet'), 'Enter adds');
    await c.press('remove', 0);
    ok(!c.words().includes('boss@x.test') && c.words().includes('2 of 5'));
    c.type('not an email'); await c.press('add');
    ok(c.words().includes('Check this email address: not'), c.words());
    ok(/value="not an email"/.test(c.el.innerHTML), 'what was typed is kept');
    const before = c.calls.length;
    await c.press('save');
    eq(c.calls.length, before, 'a wrong address is never sent');

    c = await card({ mp_setup: { ...SETUP, on: false, to: [] }, mp_save: save });
    await c.press('switch'); await c.press('save');
    ok(c.words().includes('Add an email address first.') && c.calls.length === 1);

    c = await card({ mp_setup: SETUP, mp_save: refuse('Failed to fetch') });
    await c.press('switch'); await c.press('save');
    ok(/role="alert"/.test(c.el.innerHTML) && /aria-checked="false"/.test(c.el.innerHTML) && c.words().includes('Not saved yet'), 'not saved: the change stays on the card');
  });

  await test('K5b a second press while saving sends nothing more', async () => {
    let go; const wait = new Promise((r) => { go = r; });
    const c = await card({ mp_setup: SETUP });
    globalThis.sbClient.rpc = async (n, a) => { c.calls.push([n, a]); await wait; return { data: { ok: true, on: a.p_on, to: a.p_emails }, error: null }; };
    await c.press('switch');
    const one = c.press('save'), two = c.press('save'), sw = c.press('switch');
    go(); await Promise.all([one, two, sw]);
    eq(c.calls.length, 2);
    ok(/aria-checked="false"/.test(c.el.innerHTML) && c.words().includes('Saved.'), 'and the card shows what was saved');
  });

  await test('K6 the type of work in the weekly report and its prints', () => {
    const rec = (o) => ({ id: 'r1', worker_id: 'w1', worker_name: 'Ana', worker_position: 'Helper', work_date: '2026-11-16', status: 'complete',
      timein_at: '2026-11-16T00:00:00Z', timein_project_system: 'pc', timein_folder_id: 'f1', timein_project_name: 'Site A', timeout_at: '2026-11-16T09:00:00Z',
      timeout_project_system: 'pc', timeout_folder_id: 'f1', timeout_project_name: 'Site A', timeout_photo_path: 'out.jpg', timeout_description: 'Did work', total_minutes: 540, ...o });
    const week = (r) => ({ week_start: '2026-11-16', roster: [{ worker_id: 'w1', worker_no: 7, name: 'Ana', position: 'Helper' }], records: [r], duties: [] });
    const ctx = { weekStart: '2026-11-16', generatedAt: '2026-11-22T00:00:00Z' };
    const chosen = week(rec({ timeout_work_type: 'ceiling' })), plain = week(rec());      // plain: also every record before 0149
    eq(W.wrEntry(chosen.records[0], {}).work, 'Helper · Ceiling');
    eq([W.wrEntry(plain.records[0], {}).work, W.wrEntry(plain.records[0], {}).workChosen], ['Helper', false]);
    const project = (p) => P.wrPrintProjectHtml(W.wrBuildProjects(p)[0], ctx);
    ok(project(chosen).includes('Ana (W-0007) · Helper · Ceiling</div>'), 'project print');
    ok(project(plain).includes('Ana (W-0007) · Helper</div>'), 'the position when nothing was chosen');
    const person = (p) => P.wrPrintEmployeeHtml(W.wrBuildEmployees(p, '2026-11-23')[0], ctx);
    ok(person(chosen).includes('Site A · Helper · Ceiling</div>'), 'a worker\'s own print, on the day it was chosen');
    ok(person(plain).includes('Site A</div>'), 'no repeat of the position on every day');
    const screen = read('js/weekly-report-admin.js');
    ok(/wr-pcard-who[^\n]*en\.work/.test(screen) && /en\.workChosen/.test(screen), 'both pop-ups');
    ok(/Job on site<\/span>\s*<span class="att-fact-val">\$\{attEsc\(window\.WeeklyReportData\.wrWorkLabel\(r\.worker_position, r\.timeout_work_type\)\)\}/.test(read('js/attendance-admin.js')), 'attendance detail');
  });

  await test('K7 the card is placed once per visit, above the list; only this file calls mp_*; no money', () => {
    const html = read('admin.html'), screen = read('js/weekly-report-admin.js'), src = read('js/morning-report-admin.js');
    ok(html.indexOf('js/morning-report-admin.js?v=') > 0 && html.indexOf('js/morning-report-admin.js') < html.indexOf('js/weekly-report-admin.js'), 'script tag');
    eq((screen.match(/MorningReport\.mount\(/g) || []).length, 1);
    ok(/cfg\.aside = S\.card/.test(screen), 'in the frame\'s place above the list');
    for (const f of fs.readdirSync(path.join(__dirname, '..', 'js')).filter((x) => x.endsWith('.js') && x !== 'morning-report-admin.js'))
      ok(!/['"]mp_(setup|save)['"]/.test(read('js/' + f)), f + ' calls mp_*');
    eq([...new Set(src.match(/'mp_[a-z_]+'/g))].sort(), ["'mp_save'", "'mp_setup'"]);
    ok(!/₱|attPeso|reward_amount|payroll/.test(src), 'no money');
  });

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) { console.log(failures.join('\n')); process.exit(1); }
})();
