// ════════════════════════════════════════════════════════════════════
// WORK READINESS (0124) — JS fences:  node tests/work-readiness.test.js
//
// Zero dependencies. Loads the REAL js/work-readiness.js in a vm sandbox.
//   F1. Only js/work-readiness*.js may call a wr_ function.
//   F2. No word in a user-visible string says "Waiting" or a bare "work".
//   F3. WR.chip words and tones.
//   F4. WR.reasonLabel words.
//   L1. WR.filterLines.
//   N1-N3. The Scopes module is wired into the office navigation.
// ════════════════════════════════════════════════════════════════════
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const JS_DIR = path.join(ROOT, 'js');
const read = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');

let passed = 0, failed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
const pending = [];
function atest(name, fn) {
  pending.push(fn().then(() => { passed++; console.log('  ok  ' + name); }, (e) => { failed++; failures.push(name + ' - ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }));
}
function ok(c, m) { if (!c) throw new Error(m || 'expected truthy'); }
function eq(a, b, label) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error((label || '') + ' expected ' + y + ', got ' + x);
}

const allJs = fs.readdirSync(JS_DIR).filter(f => f.endsWith('.js'));
const wrFiles = allJs.filter(f => /^work-readiness.*\.js$/.test(f));

console.log('\nWR-F1: wr_ functions are called only from js/work-readiness*.js');
test('no other js file mentions a wr_ function', () => {
  for (const f of allJs) {
    if (wrFiles.includes(f)) continue;
    const src = read(path.join(JS_DIR, f));
    ok(!/rpc\(\s*['"`]wr_/.test(src) && !/["'`]wr_/.test(src), f + ' mentions a wr_ function');
  }
});

console.log('\nWR-F2: no "Waiting" or bare "work" in a visible string');
// Strip comments, then read string literals only.
function stringLiterals(src) {
  const noComments = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
  const out = [];
  const re = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
  let m;
  while ((m = re.exec(noComments))) out.push(m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]);
  return out;
}
test('work-readiness*.js strings never say Waiting or a bare work', () => {
  ok(wrFiles.length > 0, 'js/work-readiness.js is missing');
  for (const f of wrFiles) {
    for (const s of stringLiterals(read(path.join(JS_DIR, f)))) {
      ok(!/\bWaiting\b/.test(s), f + ': "' + s + '" says Waiting');
      ok(!/\bwork\b(?! readiness)/i.test(s), f + ': "' + s + '" says work');
    }
  }
});

// ── load the real file ───────────────────────────────────────────────
function load() {
  const sandbox = { window: {} };
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);
  vm.runInContext(read(path.join(JS_DIR, 'work-readiness.js')), sandbox, { filename: 'work-readiness.js' });
  return sandbox.window.WR;
}

console.log('\nWR-F3: WR.chip');
test('chip words and tones', () => {
  const WR = load();
  eq(WR.chip({ state: 'hold', why: 'not_started', scope_name: 'Wall Works' }), { text: 'On hold · Wall Works', tone: 'gold' }, 'hold');
  eq(WR.chip({ state: 'hold', why: 'needs_scope' }).text, 'Needs a scope', 'needs_scope');
  eq(WR.chip({ state: 'hold', why: 'pick_scope' }).text, 'Pick a scope', 'pick_scope');
  eq(WR.chip({ state: 'hold', why: 'gone' }).text, 'Scope no longer in the BOQ', 'gone');
  // Ruling: started = check, not started = gold, the three "no scope" reasons = the neutral tone.
  eq(WR.chip({ state: 'now', why: 'started', scope_name: 'Wall Works' }), { text: 'Wall Works', tone: 'check' }, 'now/started');
  eq(WR.chip({ state: 'hold', why: 'not_started', scope_name: 'Wall Works' }).tone, 'gold', 'not_started tone');
  for (const why of ['needs_scope', 'pick_scope', 'gone']) eq(WR.chip({ state: 'hold', why }).tone, 'none', why + ' tone');
  // The reason is read from state.why only; a state with no why shows nothing.
  eq(WR.chip({ state: 'needs_scope' }), null, 'no why');
  for (const why of ['off', 'no_boq', 'tool']) eq(WR.chip({ state: 'now', why }), null, why);
  eq(WR.chip(null), null, 'null state');
});

console.log('\nWR-F4: WR.reasonLabel');
test('reason label words', () => {
  const WR = load();
  eq(WR.reasonLabel('Wall Works'), 'Why buy it before Wall Works starts?');
  eq(WR.reasonLabel(null), 'Why buy it before it has a scope?');
});

test('WORDS holds the agreed copy', () => {
  const W = load().WORDS;
  const have = Object.values(W);
  for (const w of ['Scope', 'Scopes', 'Can start now', 'Started', 'Not started', 'Start it', 'Start all', 'Can buy now', 'On hold', 'Needs a scope', 'Pick a scope', 'Scope no longer in the BOQ', 'Bought early', 'Reason missing', 'Add reason', 'Work readiness']) {
    ok(have.includes(w), 'WORDS lacks "' + w + '"');
  }
});

console.log('\nWR-L1: WR.filterLines');
test('filterLines keeps now / hold / all; a line with no scope counts as now', () => {
  const WR = load();
  const lines = [{ id: 'a', scope: { state: 'now' } }, { id: 'b', scope: { state: 'hold' } }, { id: 'c' }, { id: 'd', scope: null }];
  eq(WR.filterLines(lines, 'now').map(l => l.id), ['a', 'c', 'd'], 'now');
  eq(WR.filterLines(lines, 'hold').map(l => l.id), ['b'], 'hold');
  eq(WR.filterLines(lines, 'all').map(l => l.id), ['a', 'b', 'c', 'd'], 'all');
  eq(WR.filterLines(null, 'now'), [], 'no lines');
});

console.log('\nWR-L2: Shopping list switch');
test('L2: purchasing-admin-list.js has no wr_ text', () => {
  ok(!/wr_/.test(read(path.join(JS_DIR, 'purchasing-admin-list.js'))), 'wr_ found');
});
test('L3: the switch shows only when some scope.why is a real reason', () => {
  const WR = load();
  const L = (why, state) => ({ scope: { state: state || 'now', why } });
  eq(WR.shopSwitch([L('off'), L('no_boq'), {}, { scope: null }]).show, false, 'off / no_boq / missing');
  eq(WR.shopSwitch([]).show, false, 'empty');
  // wr_line_state answers 'tool' before it reads the switch: tools alone never show it (final review I3)
  eq(WR.shopSwitch([L('tool'), L('tool')]).show, false, 'only tools');
  eq(WR.shopSwitch([L('no_boq'), L('no_boq')]).show, false, 'only no_boq');
  eq(WR.shopSwitch([L('tool'), L('off'), L('no_boq')]).show, false, 'tool / off / no_boq');
  for (const why of ['started', 'not_started', 'needs_scope', 'pick_scope', 'gone']) eq(WR.shopSwitch([L('tool'), L(why)]).show, true, why);
  const sw = WR.shopSwitch([L('off'), L('started'), L('not_started', 'hold'), {}]);
  eq([sw.show, sw.now, sw.hold, sw.all], [true, 3, 1, 4], 'counts');
});
test('L4: the filter defaults to Can buy now and is remembered (storage failures are safe)', () => {
  function loadList(storage) {
    const sb = { window: { RequestsAdmin: { esc: (x) => x, views: {} }, PurchasingAdmin: {}, localStorage: storage } };
    sb.window.window = sb.window;
    vm.createContext(sb);
    vm.runInContext(read(path.join(JS_DIR, 'purchasing-admin-list.js')), sb, { filename: 'purchasing-admin-list.js' });
    return sb.window.PurchasingAdmin;
  }
  const mem = {}; const store = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
  const PA = loadList(store);
  eq(PA.shopFilterGet(), 'now', 'default');
  PA.shopFilterSet('hold'); eq(mem['dacs.wr.shopFilter'], 'hold', 'saved key'); eq(PA.shopFilterGet(), 'hold', 'read back');
  mem['dacs.wr.shopFilter'] = 'junk'; eq(PA.shopFilterGet(), 'now', 'junk -> now');
  const bad = loadList({ getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } });
  eq(bad.shopFilterGet(), 'now', 'throwing storage'); bad.shopFilterSet('all');
});

test('L5: a line ticked under All, then hidden by On hold, is still recorded and counted', () => {
  const sb = { window: { RequestsAdmin: { esc: (x) => x, views: {} }, PurchasingAdmin: {} } };
  sb.window.window = sb.window; vm.createContext(sb);
  vm.runInContext(read(path.join(JS_DIR, 'purchasing-admin-list.js')), sb, { filename: 'purchasing-admin-list.js' });
  const PA = sb.window.PurchasingAdmin;
  const WR = load();
  const lines = [{ line_id: 'a', scope: { state: 'now', why: 'started' } }, { line_id: 'b', scope: { state: 'hold', why: 'not_started' } }, { line_id: 'c' }];
  const picked = { a: true, b: true };
  eq(WR.filterLines(lines, 'hold').map(l => l.line_id), ['b'], 'a is hidden under On hold');
  eq(WR.filterLines(lines, 'now').map(l => l.line_id), ['a', 'c'], 'b is hidden under Can buy now');
  eq(PA.pickedLines(lines, picked).map(l => l.line_id), ['a', 'b'], 'sent: every ticked line');
  eq(PA.pickedLines(lines, picked).length, 2, 'count includes hidden ticked lines');
  eq(PA.pickedLines(lines, { z: true }).length, 0, 'unknown ids ignored');
  const list = read(path.join(JS_DIR, 'purchasing-admin-list.js'));
  ok(/count: PA\.pickedLines\(lines, ui\.picked\)\.length/.test(list) && /const picked = PA\.pickedLines\(lines, ui\.picked\)/.test(list), 'bar count and click use the same set');
  ok(/cfg\.tickBar\.count != null/.test(read(path.join(JS_DIR, 'split-view.js'))), 'split-view honours tickBar.count');
});

console.log('\nWR-N1..N3: the Scopes module in the office navigation');
test('N1: PRIMARY_NAV requests modules list reqQueue, reqScopes, reqPurchasing in that order', () => {
  const src = read(path.join(JS_DIR, 'admin.js'));
  const req = src.slice(src.indexOf("{ id: 'requests'"), src.indexOf("{ view: 'reqDetail'"));
  const views = [...req.matchAll(/\{ view: '(req[A-Za-z]+)'/g)].map(m => m[1]);
  eq(views.slice(0, 4), ['reqQueue', 'reqScopes', 'reqPurchasing', 'reqStock'], 'order');
  ok(/\{ view: 'reqScopes',\s+label: 'Scopes',\s+icon: 'list-checks', count: 'scopes' \}/.test(req), 'entry');
});
test('N2: admin.html lists reqScopes, has its section, and loads both scripts after requests-admin-setup.js', () => {
  const html = read(path.join(ROOT, 'admin.html'));
  ok(/const REQ_VIEWS\s+= \[[^\]]*'reqScopes'[^\]]*\]/.test(html), 'REQ_VIEWS');
  ok(/<div id="reqScopesView"\s+class="content-view" style="display: none;"><\/div>/.test(html), 'section');
  ok(/reqScopes:\s+'Scopes',/.test(html), 'title');
  const setup = html.indexOf('js/requests-admin-setup.js');
  const wr = html.indexOf('js/work-readiness.js?v='), sc = html.indexOf('js/work-readiness-screen.js?v=');
  ok(setup > 0 && wr > setup && sc > wr, 'both script tags after requests-admin-setup.js, helper first');
  const core = read(path.join(JS_DIR, 'requests-admin-core.js'));
  ok(/view === 'reqScopes'[^\n]*initWorkReadinessScreen\(host\)/.test(core), 'initRequestsModule routes reqScopes');
});
test('N3: _visibleNav shows Scopes to staff with Requests, never to a worker or team leader', () => {
  const src = read(path.join(JS_DIR, 'admin.js'));
  const slice = src.slice(src.indexOf('const PRIMARY_NAV = ['), src.indexOf('function findPrimaryForView('));
  const run = (role) => {
    const sb = { window: { currentCanBuy: false }, currentUserRole: role, currentAllowedModules: [] };
    vm.createContext(sb);
    vm.runInContext(slice + '\nthis.__nav = _visibleNav();', sb);
    return sb.__nav.flatMap(p => p.modules.map(m => m.view));
  };
  ok(run('staff').includes('reqScopes'), 'staff');
  ok(run('owner').includes('reqScopes'), 'owner');
  ok(!run('worker').includes('reqScopes'), 'worker');
  ok(!run('teamLeader').includes('reqScopes'), 'teamLeader');
});

console.log('\nWR-S1..S3: turning it on, per project');
function loadSetup() {
  const sandbox = { window: {} };
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);
  vm.runInContext(read(path.join(JS_DIR, 'work-readiness.js')), sandbox, { filename: 'work-readiness.js' });
  vm.runInContext(read(path.join(JS_DIR, 'work-readiness-setup.js')), sandbox, { filename: 'work-readiness-setup.js' });
  return sandbox.window.WR;
}
test('S1: requests-admin-setup.js calls WR.setupSection and has no wr_ text; admin.html loads the setup script after the screen', () => {
  const src = read(path.join(JS_DIR, 'requests-admin-setup.js'));
  ok(/WR\.setupSection\(/.test(src), 'no WR.setupSection call');
  ok(!/wr_/.test(src), 'wr_ text in requests-admin-setup.js');
  const html = read(path.join(ROOT, 'admin.html'));
  ok(html.indexOf('js/work-readiness-setup.js?v=') > html.indexOf('js/work-readiness-screen.js?v='), 'setup script tag order');
});
test('S2: the setup script sends wr_turn_on with exactly {assign, contracts, started}, the object the preview counted', () => {
  const src = read(path.join(JS_DIR, 'work-readiness-setup.js'));
  ok(/'wr_turn_on', \{ p_op: sv\.op, p_folder: f\.work_folder_id, p_setup: sent \}/.test(src), 'turn on call');
  ok(/'wr_setup_preview', \{ p_folder: f\.work_folder_id, p_setup: sent \}/.test(src), 'preview call');
  const WR = loadSetup();
  eq(Object.keys(WR.buildSetup({ teams: {}, positions: {}, links: {}, started: {} })), ['assign', 'contracts', 'started'], 'keys');
});
test('S3: buildSetup shapes teams, positions, contract links (single job = empty work name) and started', () => {
  const WR = loadSetup();
  const out = WR.buildSetup({
    teams: { s1: ['t1', 't2'] }, positions: { s2: ['Mason'] },
    links: { c1: { '': 's1' }, c2: { 'Plumbing': 's2', 'Civil': '' } },
    started: { s1: true, s2: false },
  });
  eq(out.assign, [{ sub_item_id: 's1', team_id: 't1' }, { sub_item_id: 's1', team_id: 't2' }, { sub_item_id: 's2', position: 'Mason' }], 'assign');
  eq(out.contracts, [{ labor_contract_id: 'c1', work_name: '', sub_item_id: 's1' }, { labor_contract_id: 'c2', work_name: 'Plumbing', sub_item_id: 's2' }], 'contracts');
  eq(out.started, ['s1'], 'started');
});

console.log('\nWR-D: the request pop-up shows each material line\'s scope');
function loadDetail() {
  const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const sandbox = { console, Promise, setTimeout, clearTimeout };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  sandbox.RequestsAdmin = { esc, rpc: async () => ({}) };
  sandbox.SplitView = { esc, seq: () => ({ next: () => 0, isLatest: () => true }),
    lbtn: (label, attrs) => '<button class="sv-lbtn" ' + (attrs || '') + '>' + esc(label) + '</button>',
    pills: (l) => l.filter(p => p && p.text).map(p => '<span class="pill-' + p.tone + '">' + esc(p.text) + '</span>').join('') };
  vm.createContext(sandbox);
  vm.runInContext(read(path.join(JS_DIR, 'work-readiness.js')), sandbox, { filename: 'work-readiness.js' });
  vm.runInContext(read(path.join(JS_DIR, 'requests-admin-detail.js')), sandbox, { filename: 'requests-admin-detail.js' });
  loadDetail.sandbox = sandbox;
  return sandbox.RequestsAdmin;
}
// A fake panel holding one slot per line; patching replaces the slot's html.
function fakePanel(ids) {
  const slots = {};
  ids.forEach(i => { slots[i] = { html: '', set outerHTML(v) { this.html = v; } }; });
  return { slots, querySelector: (sel) => slots[(sel.match(/"([^"]+)"/) || [])[1]] || null };
}
atest('D4: no WR, or a failing lineStates, leaves the slots empty and never throws', async () => {
  const RA = loadDetail();
  const sb = loadDetail.sandbox;
  const req = { lines: [{ id: 'A', kind: 'material' }] };
  const noop = fakePanel(['A']);
  sb.WR = undefined;
  eq(RA.scopeHtml(req.lines[0], { state: 'hold', why: 'needs_scope' }), '', 'no WR: no scope html');
  const s1 = {};
  await RA.applyScopes(noop, req, s1, () => true);
  eq(s1, {}, 'no WR scopes');
  eq(noop.slots.A.html, '', 'no WR slot');
  const RA2 = loadDetail(); const sb2 = loadDetail.sandbox;
  sb2.WR.lineStates = async () => { throw new Error('down'); };
  const p2 = fakePanel(['A']); const s2 = {};
  await RA2.applyScopes(p2, req, s2, () => true);
  eq(s2, {}, 'failing scopes'); eq(p2.slots.A.html, '', 'failing slot');
});
atest('D5: an answer arriving after another request opened does not patch it; a current one does', async () => {
  const RA = loadDetail(); const sb = loadDetail.sandbox;
  sb.WR.lineStates = async () => ({ A: { state: 'hold', why: 'needs_scope' } });
  const req = { lines: [{ id: 'A', kind: 'material' }] };
  const stale = fakePanel(['A']); const sS = {};
  await RA.applyScopes(stale, req, sS, () => false);
  eq(stale.slots.A.html, '', 'stale not patched'); eq(sS, {}, 'stale scopes kept out');
  const cur = fakePanel(['A']); const sC = {};
  await RA.applyScopes(cur, req, sC, () => true);
  ok(/Needs a scope/.test(cur.slots.A.html), 'current patched'); ok(sC.A, 'scopes kept for redraw');
});
test('D1: the detail calls WR.lineStates once per request, never per line', () => {
  const src = read(path.join(JS_DIR, 'requests-admin-detail.js'));
  eq((src.match(/WR\.lineStates\(/g) || []).length, 1, 'call count');
  ok(!/\.(map|forEach)\([^)]*WR\.lineStates/.test(src), 'lineStates inside a loop');
});
test('D2: no wr_ text in requests-admin-detail.js', () => {
  ok(!/wr_/.test(read(path.join(JS_DIR, 'requests-admin-detail.js'))), 'wr_ text');
});
test('D3: scope html per reason; tools and off/no_boq show nothing; server text is escaped', () => {
  const RA = loadDetail();
  const mat = { id: 'L1', kind: 'material' };
  const started = RA.scopeHtml(mat, { state: 'now', why: 'started', scope_name: 'Ceil <b>' });
  ok(/Scope: Ceil &lt;b&gt;/.test(started) && /data-act="scope"/.test(started) && /Change/.test(started), 'started');
  ok(!/On hold/.test(started), 'started has no hold chip');
  const hold = RA.scopeHtml(mat, { state: 'hold', why: 'not_started', scope_name: 'Ceiling Works' });
  ok(/Scope: Ceiling Works/.test(hold) && /On hold · Ceiling Works/.test(hold) && /Change/.test(hold), 'not_started');
  ['needs_scope:Needs a scope', 'pick_scope:Pick a scope', 'gone:Scope no longer in the BOQ'].forEach(x => {
    const [why, text] = x.split(':');
    const h = RA.scopeHtml(mat, { state: 'hold', why });
    ok(h.indexOf(text) >= 0 && /Change/.test(h) && !/Scope: /.test(h), why);
  });
  ['off', 'no_boq', 'tool'].forEach(why => eq(RA.scopeHtml(mat, { state: 'now', why }), '', why));
  eq(RA.scopeHtml(mat, undefined), '', 'no state');
  eq(RA.scopeHtml({ id: 'T', kind: 'tool' }, { state: 'hold', why: 'needs_scope' }), '', 'tool');
});

// ── Task 10: Record purchase — the early-buy reason ──────────────────
const CORE = require(path.join(JS_DIR, 'purchasing-admin-core.js'));
function loadRecord(wr, rpcLog) {
  const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const sandbox = { console, Promise, setTimeout };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  sandbox.RequestsAdmin = { esc, rpc: async (name, args) => { rpcLog.push({ name, args }); return { ok: true }; } };
  sandbox.PurchasingAdmin = { ui: {} };
  if (wr) sandbox.WR = wr;
  vm.createContext(sandbox);
  vm.runInContext(read(path.join(JS_DIR, 'purchasing-admin-record.js')), sandbox, { filename: 'purchasing-admin-record.js' });
  return sandbox.PurchasingAdmin;
}
const HOLD = { state: 'hold', why: 'not_started', scope_name: 'Wall Works' };
const NOW = { state: 'now', why: 'started', scope_name: 'Wall Works' };
const mkLines = () => [
  { requestLineId: 'L1', itemName: 'Cement', requestName: 'Cement 40kg', earlyReason: '' },
  { requestLineId: 'L2', itemName: 'Sand', requestName: 'Sand', earlyReason: '' },
  { requestLineId: null, itemName: 'Nails', requestName: '', earlyReason: '' },
  { requestLineId: 'L3', itemName: 'Rebar', requestName: 'Rebar', earlyReason: '' },
];
const STATES = { L1: HOLD, L2: NOW, L3: { state: 'hold', why: 'needs_scope', scope_name: null } };

console.log('\nWR-R: Record purchase asks why a held item is bought early');
test('R0: only hold lines get a row; a new purchase counts every linked line', () => {
  const PA = loadRecord(null, []);
  const rows = PA.earlyRows(mkLines(), STATES, []);
  eq(rows.map(r => [r.index, r.lineId, r.scope]), [[0, 'L1', 'Wall Works'], [3, 'L3', null]], 'rows');
});
test('R0b: a correction skips lines the purchase already linked; added lines count', () => {
  const PA = loadRecord(null, []);
  eq(PA.earlyRows(mkLines(), STATES, ['L1']).map(r => r.lineId), ['L3'], 'L1 already covered');
  eq(PA.earlyRows(mkLines(), STATES, ['L1', 'L3']).length, 0, 'both already covered');
});
test('R0c: no states (Work Readiness missing or failed) means no rows', () => {
  const PA = loadRecord(null, []);
  eq(PA.earlyRows(mkLines(), {}, []).length, 0, 'empty');
  eq(PA.earlyRows(mkLines(), null, []).length, 0, 'null');
  eq(PA.earlyRows(mkLines(), { L1: null }, []).length, 0, 'null state');
});
test('R3: the exact refusal while a reason is empty; filled rows pass', () => {
  const PA = loadRecord(null, []);
  const lines = mkLines();
  const rows = PA.earlyRows(lines, STATES, []);
  eq(PA.earlyProblem(rows, lines), 'Add why you are buying it early: Cement, Rebar', 'both empty');
  lines[0].earlyReason = '   ';
  eq(PA.earlyProblem(rows, lines), 'Add why you are buying it early: Cement, Rebar', 'blanks do not count');
  lines[0].earlyReason = 'Price rises Monday';
  eq(PA.earlyProblem(rows, lines), 'Add why you are buying it early: Rebar', 'one left');
  lines[3].earlyReason = 'x'.repeat(301);
  eq(PA.earlyProblem(rows, lines), 'Add why you are buying it early: Rebar', 'over 300');
  lines[3].earlyReason = 'x'.repeat(300);
  eq(PA.earlyProblem(rows, lines), '', 'all given');
  eq(PA.earlyProblem([], lines), '', 'no rows');
});
test('R3b: reasons are keyed by request line, trimmed, only for rows asked', () => {
  const PA = loadRecord(null, []);
  const lines = mkLines(); lines[0].earlyReason = ' Price rises '; lines[1].earlyReason = 'ignored';
  const rows = PA.earlyRows(lines, STATES, []);
  eq(PA.earlyReasons(rows, lines), { L1: 'Price rises' }, 'reasons');
});
test('R3c: save() checks the reasons before it sends anything', () => {
  const src = read(path.join(JS_DIR, 'purchasing-admin-record.js'));
  const save = src.slice(src.indexOf('async function save('), src.indexOf('function refreshDocs('));
  ok(/PA\.earlyProblem\(/.test(save), 'save asks earlyProblem');
  ok(save.indexOf('PA.earlyProblem(') < save.indexOf('await uploadDocs()'), 'before any upload');
  ok(save.indexOf('PA.earlyProblem(') < save.indexOf('sendPurchase('), 'before the send');
});
atest('R1: the body WR.record gets is exactly the body pur_record got before (payments included)', async () => {
  const fs0 = { purchaseDate: '2026-11-29', dateTime: '', supplierId: 's1', supplier: '', paymentMethod: 'Cash', notes: '', docs: {}, boughtBy: 'u1',
    lines: [{ destination: 'project', folderId: 'F1', itemName: 'Cement', category: 'Materials', quantity: 3, unit: 'bag', amount: 600, inInventory: false,
              requestLineId: 'L1', portionPicks: [], extraReason: '', extraLocation: null, match: 'same', substituteReason: '' }],
    charges: [] };
  const mkBody = () => CORE.buildBody(JSON.parse(JSON.stringify(fs0)));
  const pays = [{ amount: 600, source: 'company', method: 'cash' }];
  // What the code built before this task: the very same expression.
  const before = (b, p) => ({ p_op: 'OP1', p_body: p.length ? Object.assign({}, b, { payments: p }) : b });
  const wrCalls = [];
  const WR = { record: async (op, body, reasons) => { wrCalls.push(['record', op, body, reasons]); return {}; },
               correct: async (op, id, body, reason, reasons) => { wrCalls.push(['correct', op, id, body, reason, reasons]); return {}; },
               replace: async (op, id, body, reason, reasons) => { wrCalls.push(['replace', op, id, body, reason, reasons]); return {}; } };
  const log = [];
  const PA = loadRecord(WR, log);
  for (const p of [pays, []]) {
    wrCalls.length = 0; log.length = 0;
    await PA.sendPurchase('record', { op: 'OP1', body: before(mkBody(), p).p_body, reasons: { L1: 'why' } });
    eq(wrCalls[0][2], before(mkBody(), p).p_body, 'WR body, payments ' + p.length);
    eq(wrCalls[0].slice(0, 2), ['record', 'OP1'], 'op'); eq(wrCalls[0][3], { L1: 'why' }, 'reasons');
    eq(log.length, 0, 'no plain call when WR is there');
    // The fallback sends what the plain call always sent.
    const log2 = []; const PA2 = loadRecord(null, log2);
    await PA2.sendPurchase('record', { op: 'OP1', body: before(mkBody(), p).p_body, reasons: {} });
    eq(log2, [{ name: 'pur_record', args: before(mkBody(), p) }], 'fallback ' + p.length);
  }
  wrCalls.length = 0;
  await PA.sendPurchase('correct', { op: 'OP2', purchaseId: 'P1', body: mkBody(), reason: 'typo', reasons: { L1: 'why' } });
  eq(wrCalls[0], ['correct', 'OP2', 'P1', mkBody(), 'typo', { L1: 'why' }], 'correct');
  await PA.sendPurchase('replace', { op: 'OP3', purchaseId: 'P1', body: mkBody(), reason: 'added', reasons: { L1: 'why' } });
  eq(wrCalls[1], ['replace', 'OP3', 'P1', mkBody(), 'added', { L1: 'why' }], 'replace');
  // Empty reasons: the plain call, even though WR is there.
  const log4 = []; const PA4 = loadRecord(WR, log4); wrCalls.length = 0;
  await PA4.sendPurchase('record', { op: 'OP1', body: mkBody(), reasons: {} });
  await PA4.sendPurchase('correct', { op: 'OP2', purchaseId: 'P1', body: mkBody(), reason: 'typo', reasons: {} });
  eq(wrCalls.length, 0, 'WR not used without reasons');
  eq(log4.map(c => c.name), ['pur_record', 'pur_correct'], 'plain calls');
  const log3 = []; const PA3 = loadRecord(null, log3);
  await PA3.sendPurchase('correct', { op: 'OP2', purchaseId: 'P1', body: mkBody(), reason: 'typo', reasons: {} });
  await PA3.sendPurchase('replace', { op: 'OP3', purchaseId: 'P1', body: mkBody(), reason: 'added', reasons: {} });
  eq(log3, [{ name: 'pur_correct', args: { p_op: 'OP2', p_purchase: 'P1', p_body: mkBody(), p_reason: 'typo' } },
            { name: 'pur_replace', args: { p_op: 'OP3', p_purchase: 'P1', p_body: mkBody(), p_reason: 'added' } }], 'plain correct/replace');
});
test('R1b: save() builds the payments body with the unchanged expression and sends the same op ids', () => {
  const src = read(path.join(JS_DIR, 'purchasing-admin-record.js'));
  const save = src.slice(src.indexOf('async function save('), src.indexOf('function refreshDocs('));
  ok(save.indexOf('pays.length ? Object.assign({}, body, { payments: pays }) : body') >= 0, 'payments expression kept');
  ok(/PA\.paidNowPayments\(st, body\.receipt_total, cashHolder\(me\)\)/.test(save), 'payments built as before');
  ok((save.match(/op: st\.opId/g) || []).length === 3, 'every send uses st.opId');
  ok(save.indexOf("sendPurchase('correct'") > 0, 'correct goes through sendPurchase');
  ok(!/payments/.test(save.slice(save.indexOf("sendPurchase('correct'"))), 'never with a correction or replacement');
});
atest('R4: a missing WR, or a failing lineStates, gives no rows and never throws', async () => {
  const PA = loadRecord(null, []);
  eq(await PA.loadEarlyStates(null, ['L1']), {}, 'no WR');
  eq(await PA.loadEarlyStates({}, ['L1']), {}, 'no lineStates');
  eq(await PA.loadEarlyStates({ lineStates: async () => { throw new Error('x'); } }, ['L1']), { L1: null }, 'failure');
  eq(await PA.loadEarlyStates({ lineStates: async (ids) => ({ L1: HOLD }) }, ['L1', 'L2']), { L1: HOLD, L2: null }, 'answer');
  let called = 0;
  eq(await PA.loadEarlyStates({ lineStates: async () => { called++; return {}; } }, []), {}, 'nothing asked');
  eq(called, 0, 'not called for nothing');
});
atest('R7: lineStates rejects -> no rows and the save is the plain pur_record with the old arguments', async () => {
  const log = [];
  const PA = loadRecord({ lineStates: async () => { throw new Error('wr_lines_state missing'); },
                          record: async () => { throw new Error('wr_pur_record must not be called'); } }, log);
  const states = await PA.loadEarlyStates(root_WR(PA), ['L1']);
  eq(PA.earlyRows(mkLines(), states, []).length, 0, 'no rows');
  const body = { lines: [] };
  await PA.sendPurchase('record', { op: 'OP1', body, reasons: PA.earlyReasons([], mkLines()) });
  eq(log, [{ name: 'pur_record', args: { p_op: 'OP1', p_body: body } }], 'plain call');
});
function root_WR(PA) { return { lineStates: async () => { throw new Error('x'); } }; }
atest('R8: states loaded but nothing on hold -> plain pur_record; an on-hold line with a reason -> WR.record', async () => {
  const calls = [], log = [];
  const WR = { record: async (op, body, reasons) => { calls.push([op, body, reasons]); return {}; } };
  const PA = loadRecord(WR, log);
  const lines = mkLines();
  const none = PA.earlyRows(lines, { L1: NOW, L2: NOW, L3: NOW }, []);
  await PA.sendPurchase('record', { op: 'OP1', body: { a: 1 }, reasons: PA.earlyReasons(none, lines) });
  eq(calls.length, 0, 'no WR'); eq(log.map(c => c.name), ['pur_record'], 'plain');
  lines[0].earlyReason = 'Price rises';
  const rows = PA.earlyRows(lines, { L1: HOLD, L2: NOW, L3: NOW }, []);
  await PA.sendPurchase('record', { op: 'OP2', body: { a: 1 }, reasons: PA.earlyReasons(rows, lines) });
  eq(calls, [['OP2', { a: 1 }, { L1: 'Price rises' }]], 'WR with the reason');
});
atest('R9: WR.record / correct / replace default reasons to an object, never an array', async () => {
  const sandbox = { window: {} }; sandbox.window.window = sandbox.window; vm.createContext(sandbox);
  vm.runInContext(read(path.join(JS_DIR, 'work-readiness.js')), sandbox);
  const WR = sandbox.window.WR; const seen = [];
  sandbox.window.RequestsAdmin = { rpc: async (n, a) => { seen.push([n, a.p_reasons]); return {}; } };
  await WR.record('o', {}); await WR.correct('o', 'p', {}, 'r'); await WR.replace('o', 'p', {}, 'r');
  eq(seen.map(x => x[1]), [{}, {}, {}], 'defaults');
  ok(WR.WORDS.noScopeYet === 'no scope yet', 'word in the list');
});
test('R2: the only pur_record/correct/replace names in the record file are the three in PLAIN, reached only through sendPurchase', () => {
  const src = read(path.join(JS_DIR, 'purchasing-admin-record.js'));
  const hits = src.match(/['"`]pur_(record|correct|replace)['"`]/g) || [];
  eq(hits.length, 3, 'literals');
  ok(/const PLAIN = \{ record: 'pur_record', correct: 'pur_correct', replace: 'pur_replace' \};/.test(src), 'PLAIN holds them');
  ok(!/rpc\(\s*['"`]pur_(record|correct|replace)['"`]/.test(src), 'a direct pur_record/correct/replace call');
  ok((src.match(/PLAIN\[|PLAIN\./g) || []).length === 2, 'PLAIN used only in sendPurchase');
  const save = src.slice(src.indexOf('async function save('), src.indexOf('function refreshDocs('));
  ok(!/PLAIN|RA\.rpc\('pur_(record|correct|replace)/.test(save) && (save.match(/PA\.sendPurchase\(/g) || []).length === 3, 'save() sends only through sendPurchase');
  ok(!/wr_/.test(src), 'wr_ text');
  ok(!/wr_/.test(read(path.join(JS_DIR, 'purchasing-admin-purchases.js'))), 'wr_ text in purchases');
});
test('R5: the row is in the card beside Why more than needed, and the cache-busters moved', () => {
  const src = read(path.join(JS_DIR, 'purchasing-admin-record.js'));
  ok(/data-f="earlyReason"[^>]*maxlength="300"/.test(src), 'the input');
  ok(/WR\.reasonLabel\(/.test(src), 'the label comes from WR');
  const html = read(path.join(ROOT, 'admin.html'));
  ok(!/purchasing-admin-record\.js\?v=20261116b/.test(html), 'record cache-buster');
  ok(!/purchasing-admin-purchases\.js\?v=20261125c/.test(html), 'purchases cache-buster');
});
test('R6: the purchase pop-up lists Bought early lines with Reason missing and Add reason', () => {
  const src = read(path.join(JS_DIR, 'purchasing-admin-purchases.js'));
  ok(/WR\.boughtEarly\(\{ purchase: doc\.id \}\)/.test(src), 'reads this purchase');
  ok(/const W = root\.WR\.WORDS/.test(src) && /W\.boughtEarly/.test(src) && /W\.reasonMissing/.test(src) && /W\.addReason/.test(src), 'words from WR');
  ok(/can_add_reason/.test(src) && /WR\.addReason\(/.test(src), 'add reason');
});

console.log('\nWR-X: the final review fixes (29 Nov 2026, with 0125)');
// A sandbox with stubs for the office frame (SplitView) and RequestsAdmin; rpc answers by function name.
function loadWith(answers, extra) {
  const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const seen = { render: null, modal: null, lines: [], calls: [] };
  const sb = { console, Promise, setTimeout, clearTimeout };
  sb.window = sb; sb.globalThis = sb;
  sb.SplitView = {
    esc, render: (host, cfg) => { seen.render = cfg; }, toast: () => {}, error: () => {}, fill: () => {}, closePop: () => {}, form: () => {},
    panelHtml: () => '', section: (t, h) => '<section><h3>' + esc(t) + '</h3>' + h + '</section>', facts: () => '', history: () => '',
    nextStep: () => '', lbtn: () => '', lines: (items) => { seen.lines.push(items); return ''; },
    page: (panel, opts) => { const body = { innerHTML: '', on: {}, addEventListener(k, f) { this.on[k] = f; } }; seen.body = body; return body; },
  };
  sb.RequestsAdmin = {
    esc, formatQty: (n) => String(n), formatManila: () => '', formatDay: () => '',
    rpc: async (name, args) => {
      seen.calls.push(name);
      const a = answers[name];
      if (a instanceof Error || (a && a.__reject)) throw a;
      return typeof a === 'function' ? a(args) : a;
    },
    modal: (opts) => { seen.modal = opts; }, fail: () => {}, errorMessage: (e) => 'RA: ' + ((e && e.message) || e),
  };
  Object.assign(sb, extra || {});
  vm.createContext(sb);
  vm.runInContext(read(path.join(JS_DIR, 'work-readiness.js')), sb, { filename: 'work-readiness.js' });
  vm.runInContext(read(path.join(JS_DIR, 'work-readiness-screen.js')), sb, { filename: 'work-readiness-screen.js' });
  vm.runInContext(read(path.join(JS_DIR, 'work-readiness-setup.js')), sb, { filename: 'work-readiness-setup.js' });
  return { sb, WR: sb.WR, seen };
}
const tick = () => new Promise(r => setTimeout(r, 0));

test('X1: WR.serverMissing spots a server without the wr_* functions (PGRST202 / 42883 / "Could not find the function")', () => {
  const { WR } = loadWith({});
  ok(WR.serverMissing({ code: 'PGRST202', message: 'x' }), 'PGRST202');
  ok(WR.serverMissing({ code: '42883', message: 'function wr_office_folders(uuid) does not exist' }), '42883');
  ok(WR.serverMissing({ message: 'Could not find the function public.wr_office_folders(p_project) in the schema cache' }), 'message');
  ok(!WR.serverMissing({ code: 'P0001', message: 'OFFICE_REQUIRED' }) && !WR.serverMissing(null) && !WR.serverMissing('boom'), 'other errors');
});
test('X2: WR.ERRORS holds exactly the codes the wr_* functions raise; purchasing codes are worded by RequestsAdmin', () => {
  const sql = ['0124_work_readiness.sql', '0125_work_readiness_fixes.sql'].map(f => read(path.join(ROOT, 'supabase/migrations', f))).join('\n');
  const raised = new Set();
  for (const chunk of sql.split(/create or replace function /i).slice(1)) {
    if (!/^wr_/.test(chunk)) continue;
    for (const m of chunk.split(/\n\$\$;/)[0].matchAll(/raise exception '([A-Z_]+)'/g)) raised.add(m[1]);
  }
  raised.delete('WR_PREVIEW_DONE');   // the preview's own roll-back signal, never shown
  const { WR } = loadWith({});
  eq(Object.keys(WR.ERRORS).sort(), [...raised].sort(), 'ERRORS keys');
  for (const c of ['ASSIGNED_TO_OTHER', 'EXTRA_REASON_REQUIRED', 'BAD_PORTION', 'LINE_CLOSED', 'BUYER_REQUIRED']) {
    ok(!(c in WR.ERRORS), c + ' is a purchasing code');
    eq(WR.errorMessage({ message: c }), 'RA: ' + c, c + ' falls through');
  }
  eq(WR.errorMessage({ message: 'OFFICE_REQUIRED' }), 'Only the office can do this.', 'a wr code');
});
test('X3: a scope that fits is marked "fits this request" (a contract, a team or a position)', () => {
  const { WR } = loadWith({});
  const h = WR.choiceHtml([{ sub_item_id: 'a', label: 'A', cost_label: 'C', fits: true }, { sub_item_id: 'b', label: 'B', cost_label: 'C', fits: false }]);
  ok(/fits this request/.test(h) && !/fits this team/.test(h), h);
  ok(h.indexOf('value="a"') < h.indexOf('value="b"'), 'fits first');
});
atest('X4: Scopes screen: no "BOQ" without a %, "Start 1 scope" for one, On hold items gold in the pop-up', async () => {
  const view = { folder: { id: 'F', name: 'Main', enabled: true, has_boq: true }, tiles: { now: 1, hold: 2, needs: 0 }, to_tag: [], bought_early_allowed: false,
    groups: [{ cost_item_id: 'c1', label: 'Arch', division_no: 'II', scopes: [
      { sub_item_id: 'a', label: 'A', state: 'started', pct: null, teams: [], positions: [], now: 1, hold: 0, changed_by_name: 'Ana', changed_via: 'office' },
      { sub_item_id: 'b', label: 'B', state: 'not_started', pct: 40.4, teams: [], positions: [], now: 0, hold: 1 },
      { sub_item_id: 'd', label: 'D', state: 'not_started', pct: null, teams: [], positions: [], now: 0, hold: 0 }] },
      { cost_item_id: 'c2', label: 'Str', division_no: 'III', scopes: [{ sub_item_id: 'x', label: 'X', state: 'not_started', pct: 0, teams: [], positions: [], now: 0, hold: 1 }] }] };
  const detail = { card: { sub_item_id: 'b', label: 'B', state: 'not_started', teams: [], positions: [], pct: 40 }, history: [],
    items: [{ line_id: 'l1', description: 'Cement', unit: 'bag', still_to_buy: 3, state: 'hold' }, { line_id: 'l2', description: 'Sand', unit: 'm3', still_to_buy: 1, state: 'now' }] };
  const { sb, seen } = loadWith({ pr_office_projects: [{ folder_id: 'P', name: 'Proj', completed: false }],
    wr_office_folders: [{ work_folder_id: 'F', name: 'Main', is_main: true, enabled: true, has_boq: true }],
    wr_scopes_view: view, wr_counts: { needs_scope: 0 }, wr_scope_detail: detail });
  const handlers = {};
  const host = { innerHTML: '', querySelector: () => ({}),
    querySelectorAll: (sel) => sel === '[data-wr-startall]' ? ['c1', 'c2'].map(id => ({ dataset: { wrStartall: id }, addEventListener: (k, f) => { handlers[id] = f; } })) : [] };
  await sb.WorkReadinessScreen.render(host);
  const rows = seen.render.groups[0].rows;
  eq(rows.map(r => r.meta), ['Started by Ana', 'BOQ 40% done · not started', 'Not started'], 'meta');
  ok(rows.every(r => !/^BOQ (started|not started)/.test(r.meta)), 'BOQ without a %');
  handlers.c1({ stopPropagation() {} });
  eq(seen.modal.title, 'Start all 2 scopes of Arch?', 'plural');
  handlers.c2({ stopPropagation() {} });
  eq(seen.modal.title, 'Start 1 scope of Str?', 'singular');
  const panel = { dataset: { svId: '1' }, isConnected: true, innerHTML: '', querySelector: () => null };
  seen.render.onSelect('s:b', panel, {});
  for (let i = 0; i < 5 && !seen.lines.length; i++) await tick();
  const items = seen.lines[0];
  eq(items.map(i => i.pills[0]), [{ text: 'On hold', tone: 'gold' }, { text: 'Can buy now', tone: 'done' }], 'item pills');
});
atest('X5: Setup › Projects hides the Work readiness section quietly when the server has no wr_* functions; other errors are shown', async () => {
  const run = async (err) => {
    const slot = { hidden: false, children: { length: 1 }, classList: { contains: (c) => c === 'req-pswitches' } };
    const host = { innerHTML: 'Loading…', hidden: false, parentElement: slot };
    const { sb } = loadWith({ wr_office_folders: Object.assign(err, { __reject: true }) }, { currentUserRole: 'owner' });
    sb.document = { getElementById: () => host };
    const sec = sb.WR.setupSection({ folder_id: 'P', name: 'Proj' }, { panel: {} });
    await sec.mount();
    return { host, slot };
  };
  const a = await run(Object.assign(new Error('Could not find the function public.wr_office_folders(p_project) in the schema cache'), { code: 'PGRST202' }));
  eq([a.host.innerHTML, a.slot.hidden], ['', true], 'missing server: hidden, no text');
  const b = await run(new Error('OFFICE_REQUIRED'));
  ok(/Only the office can do this\./.test(b.host.innerHTML) && b.slot.hidden === false, 'other errors are shown: ' + b.host.innerHTML);
});
atest('X6: the setup: "on hold until their scope starts"; only linked contracts, with the short empty text; a started scope stays ticked and cannot be unticked', async () => {
  const slot = { hidden: false, children: { length: 1 }, classList: { contains: () => true } };
  const host = { innerHTML: '', hidden: false, parentElement: slot };
  const setup = { enabled: true, folder: { id: 'F', name: 'Main', is_main: true }, teams: [], positions: [], contracts: [],
    scopes: [{ sub_item_id: 'a', label: 'A', cost_item_id: 'c', cost_label: 'Arch', division_no: 'II', started: true, open_items: 0, teams: [], positions: [] },
             { sub_item_id: 'b', label: 'B', cost_item_id: 'c', cost_label: 'Arch', division_no: 'II', started: false, open_items: 2, teams: [], positions: [] }] };
  const { sb, seen } = loadWith({ wr_office_folders: [{ work_folder_id: 'F', name: 'Main', is_main: true, has_boq: true, enabled: true, now: 1, hold: 2, needs: 0 }],
    wr_setup: setup, wr_setup_preview: { now: 0, hold: 0, needs: 0 } }, { currentUserRole: 'owner' });
  sb.document = { getElementById: () => host };
  const sec = sb.WR.setupSection({ folder_id: 'P', name: 'Proj' }, { panel: {} });
  await sec.mount();
  ok(/items are on hold until their scope starts/.test(host.innerHTML) && !/wait/i.test(host.innerHTML), host.innerHTML);
  ok(sec.onClick({ closest: (s) => s === '[data-wr-edit]' ? { dataset: { wrEdit: 'F' }, disabled: false } : null }), 'Edit setup opens');
  for (let i = 0; i < 5 && !seen.body; i++) await tick();
  const next = () => seen.body.on.click({ target: { closest: () => ({ dataset: {}, hasAttribute: (n) => n === 'data-wr-next' }) } });
  seen.body.contains = () => true;
  next();
  ok(/No labor contract on this project is linked to a worker yet\./.test(seen.body.innerHTML), 'step 2 empty text');
  next();
  const html = seen.body.innerHTML;
  ok(/data-wr-start="a" checked disabled>/.test(html) && /Switch it back on the Scopes screen\./.test(html), 'started scope locked: ' + html);
  ok(/data-wr-start="b">/.test(html), 'a scope not started stays free to tick');
});
console.log('\nWR-P: started from a phone (Release 2)');
test('WR-P1: the Scopes nav count adds needs_scope and phone_unseen', () => {
  const { WR } = loadWith({});
  eq(WR.navCount({ needs_scope: 3, phone_unseen: 2 }), 5, 'sum');
  eq(WR.navCount({ needs_scope: 3 }), 3, 'older server');
  eq(WR.navCount(null), null, 'no answer');
});
atest('WR-P1b: the registered scopes counter returns the sum', async () => {
  const reg = {};
  const sb = { NavCounts: { register: (k, f) => { reg[k] = f; } } };
  sb.window = sb; vm.createContext(sb);
  vm.runInContext(read(path.join(JS_DIR, 'work-readiness.js')), sb, { filename: 'work-readiness.js' });
  sb.RequestsAdmin = { rpc: async () => ({ needs_scope: 4, phone_unseen: 1 }) };
  eq(await reg.scopes(), 5, 'nav count');
});
atest('WR-P2: a server without wr_phone_starts hides the group quietly; other failures are thrown', async () => {
  const miss = Object.assign(new Error('Could not find the function public.wr_phone_starts'), { code: 'PGRST202', __reject: true });
  const { WR } = loadWith({ wr_phone_starts: miss });
  eq(await WR.phoneStarts(), null, 'missing');
  const bad = Object.assign(new Error('OFFICE_REQUIRED'), { __reject: true });
  const w2 = loadWith({ wr_phone_starts: bad }).WR;
  let thrown = false; try { await w2.phoneStarts(); } catch (e) { thrown = true; }
  ok(thrown, 'other errors surface');
  const view = { folder: { id: 'F' }, tiles: { now: 0, hold: 0, needs: 0 }, to_tag: [], bought_early_allowed: false, groups: [] };
  const { sb, seen } = loadWith({ pr_office_projects: [{ folder_id: 'P', name: 'Proj', completed: false }],
    wr_office_folders: [{ work_folder_id: 'F', name: 'Main', is_main: true, enabled: true, has_boq: true }],
    wr_scopes_view: view, wr_counts: { needs_scope: 0, phone_unseen: 0 }, wr_phone_starts: miss });
  const host = { innerHTML: '', querySelector: () => ({}), querySelectorAll: () => [] };
  await sb.WorkReadinessScreen.render(host);
  ok(!seen.render.groups.some(g => /phone/i.test(g.title)), 'no group');
});
atest('WR-P3: the group lists each start; Seen sends one fresh op and the newest rendered created_at', async () => {
  const rows = [
    { id: 'e2', label: 'Wall', to_state: 'started', actor_name: 'Leo', note: 'go', project_name: 'Proj', work_name: 'Main Contract', created_at: '2026-11-29T05:00:00Z' },
    { id: 'e1', label: 'Slab', to_state: 'not_started', actor_name: 'Leo', note: '', project_name: 'Proj', work_name: 'Main Contract', created_at: '2026-11-29T03:00:00Z' }];
  const view = { folder: { id: 'F' }, tiles: { now: 0, hold: 0, needs: 0 }, to_tag: [], bought_early_allowed: false, groups: [] };
  const sent = [];
  const { sb, seen } = loadWith({ pr_office_projects: [{ folder_id: 'P', name: 'Proj', completed: false }],
    wr_office_folders: [{ work_folder_id: 'F', name: 'Main', is_main: true, enabled: true, has_boq: true }],
    wr_scopes_view: view, wr_counts: { needs_scope: 0, phone_unseen: 0 }, wr_phone_starts: rows,
    wr_mark_seen: (a) => { sent.push(a); return {}; } });
  let seenBtn;
  const host = { innerHTML: '', querySelector: () => ({}),
    querySelectorAll: (sel) => sel === '[data-wr-seen]' ? [{ disabled: false, addEventListener: (k, f) => { seenBtn = f; } }] : [] };
  await sb.WorkReadinessScreen.render(host);
  const g = seen.render.groups[0];
  eq(g.title, 'Started from a phone (2)', 'title');
  eq(g.rows.map(r => r.title.split(' · ').slice(0, 2).join(' | ')), ['Wall | Started by Leo', 'Slab | Not started by Leo'], 'rows');
  ok(/data-wr-seen/.test(g.meta), 'Seen button');
  await seenBtn({ stopPropagation() {} });
  eq(sent.length, 1, 'one call');
  eq(sent[0].p_upto, '2026-11-29T05:00:00Z', 'newest created_at');
  ok(/^[0-9a-f-]{36}$/.test(sent[0].p_op), 'op id');
});
atest('WR-P4: the server lists the newest 100 starts only: a full list says so, and never claims to be complete (final review 10)', async () => {
  const mk = (n) => Array.from({ length: n }, (_, i) => ({ id: 'e' + i, label: 'Scope ' + i, to_state: 'started', actor_name: 'Leo', note: '',
    project_name: 'Proj', work_name: 'Main Contract', created_at: new Date(Date.UTC(2026, 10, 29, 5, 0, 0) - i * 60e3).toISOString() }));
  const view = { folder: { id: 'F' }, tiles: { now: 0, hold: 0, needs: 0 }, to_tag: [], bought_early_allowed: false, groups: [] };
  const run = async (rows) => {
    const { sb, seen } = loadWith({ pr_office_projects: [{ folder_id: 'P', name: 'Proj', completed: false }],
      wr_office_folders: [{ work_folder_id: 'F', name: 'Main', is_main: true, enabled: true, has_boq: true }],
      wr_scopes_view: view, wr_counts: { needs_scope: 0, phone_unseen: 130 }, wr_phone_starts: rows });
    await sb.WorkReadinessScreen.render({ innerHTML: '', querySelector: () => ({}), querySelectorAll: () => [] });
    return { g: seen.render.groups[0], WR: sb.WR };
  };
  const full = await run(mk(100));
  eq(full.WR.PHONE_STARTS_MAX, 100, 'the server\'s cap');
  ok(/Newest 100 shown/.test(full.g.meta) && /data-wr-seen/.test(full.g.meta), 'full list: ' + full.g.meta);
  eq(full.g.rows.length, 100, 'rows');
  const some = await run(mk(99));
  ok(!/Newest/.test(some.g.meta), 'a shorter list says nothing more: ' + some.g.meta);
  ok(!/\ball\b/i.test(full.g.title + full.g.meta), 'no "all" claim');
});
test('X7: every JS / CSS file Work Readiness changed is cache-busted on or after 29 Nov 2026', () => {
  const html = read(path.join(ROOT, 'admin.html'));
  for (const f of ['css/purchasing-admin.css', 'css/requests-admin.css', 'js/admin.js', 'js/purchasing-admin-list.js', 'js/purchasing-admin-purchases.js',
                   'js/purchasing-admin-record.js', 'js/requests-admin-core.js', 'js/requests-admin-detail.js', 'js/requests-admin-setup.js', 'js/split-view.js',
                   'js/work-readiness-screen.js', 'js/work-readiness-setup.js', 'js/work-readiness.js']) {
    const vs = [...html.matchAll(new RegExp(f.replace(/[.]/g, '\\.') + '\\?v=(\\d{8}[a-z]?)', 'g'))].map(m => m[1]);
    ok(vs.length === 1, f + ': ' + vs.length + ' tags');
    ok(vs[0] >= '20261129a', f + ' still at ' + vs[0]);
  }
});
test('X8: css: the setup chip sets its font parts one by one (no invalid "font: 600 13px inherit")', () => {
  const css = read(path.join(ROOT, 'css/requests-admin.css'));
  ok(!/font:\s*600 13px inherit/.test(css), 'invalid shorthand');
  ok(/\.wr-chip \{[^}]*font-weight: 600; font-size: 13px; font-family: inherit;/.test(css), 'chip font');
});

Promise.all(pending).then(() => {
  console.log('\n──────────────────────────────────────');
  console.log(passed + ' passed, ' + failed + ' failed');
  if (failed) {
    console.log('\nFAILED:');
    failures.forEach(f => console.log('  ✗ ' + f));
    process.exit(1);
  }
});
