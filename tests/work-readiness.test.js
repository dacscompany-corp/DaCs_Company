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
test('N1: PRIMARY_NAV requests modules list reqQueue, reqScopes, reqQuotation, reqPurchasing in that order', () => {
  const src = read(path.join(JS_DIR, 'admin.js'));
  const req = src.slice(src.indexOf("{ id: 'requests'"), src.indexOf("{ view: 'reqDetail'"));
  const views = [...req.matchAll(/\{ view: '(req[A-Za-z]+)'/g)].map(m => m[1]);
  // Materials Quotation (0127) sits between Scopes and Purchasing: the order the work flows (link page §8).
  eq(views.slice(0, 5), ['reqQueue', 'reqScopes', 'reqQuotation', 'reqPurchasing', 'reqStock'], 'order');
  ok(/\{ view: 'reqScopes',\s+label: 'Scopes',\s+icon: 'list-checks', count: 'scopes' \}/.test(req), 'entry');
});
test('N2: admin.html lists reqScopes, has its section, and loads both scripts after requests-admin-setup.js', () => {
  const html = read(path.join(ROOT, 'admin.html'));
  ok(/const REQ_VIEWS\s+= \[[^\]]*'reqScopes'[^\]]*\]/.test(html), 'REQ_VIEWS');
  ok(/<div id="reqScopesView"\s+class="content-view" style="display: none;"><\/div>/.test(html), 'section');
  ok(/reqScopes:\s+'Scopes',/.test(html), 'title');
  const setup = html.indexOf('js/requests-admin-setup.js');
  const wr = html.indexOf('js/work-readiness.js?v='), pg = html.indexOf('js/work-readiness-page.js?v='), sc = html.indexOf('js/work-readiness-screen.js?v=');
  ok(setup > 0 && wr > setup && sc > wr, 'both script tags after requests-admin-setup.js, helper first');
  ok(pg > wr && sc > pg, 'the page parts load after the helper and before the screen');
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
function loadRecord(wr, rpcLog, extra) {
  const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const sandbox = { console, Promise, setTimeout };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  sandbox.RequestsAdmin = { esc, rpc: async (name, args) => { rpcLog.push({ name, args }); return { ok: true }; } };
  sandbox.PurchasingAdmin = { ui: {} };
  if (wr) sandbox.WR = wr;
  Object.assign(sandbox, extra || {});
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
  const seen = { render: null, renders: 0, modal: null, form: null, lines: [], calls: [], args: {}, toasts: [], opened: [], errors: [] };
  const sb = { console, Promise, setTimeout, clearTimeout };
  sb.window = sb; sb.globalThis = sb;
  sb.SplitView = {
    esc, render: (host, cfg) => { seen.render = cfg; seen.renders++; }, toast: (t) => { seen.toasts.push(t); }, error: (where, msg) => { seen.errors.push(msg); }, fill: () => {}, closePop: () => {}, form: (panel, opts) => { seen.form = opts; },
    open: (key, id) => { seen.opened.push([key, id]); },
    panelHtml: () => '', section: (t, h) => '<section><h3>' + esc(t) + '</h3>' + h + '</section>', facts: () => '', history: () => '',
    nextStep: () => '', lbtn: () => '', lines: (items) => { seen.lines.push(items); return ''; },
    page: (panel, opts) => { seen.pageOpts = opts; const body = { innerHTML: '', on: {}, addEventListener(k, f) { this.on[k] = f; } }; seen.body = body; return body; },
  };
  sb.RequestsAdmin = {
    esc, formatQty: (n) => String(n), formatManila: () => '', formatDay: () => '',
    rpc: async (name, args) => {
      seen.calls.push(name);
      (seen.args[name] = seen.args[name] || []).push(args);
      const a = answers[name];
      if (a instanceof Error || (a && a.__reject)) throw a;
      return typeof a === 'function' ? a(args) : a;
    },
    modal: (opts) => { seen.modal = opts; }, fail: () => {}, errorMessage: (e) => 'RA: ' + ((e && e.message) || e),
  };
  Object.assign(sb, extra || {});
  vm.createContext(sb);
  vm.runInContext(read(path.join(JS_DIR, 'work-readiness.js')), sb, { filename: 'work-readiness.js' });
  const pageFile = path.join(JS_DIR, 'work-readiness-page.js');
  if (fs.existsSync(pageFile)) vm.runInContext(read(pageFile), sb, { filename: 'work-readiness-page.js' });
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
// The Scopes tab draws its own body (video layout, 1 Dec 2026): a fake element
// the screen fills through onCustom, and a click helper for its buttons.
function customEl() {
  const el = { innerHTML: '', handlers: {}, addEventListener(k, f) { this.handlers[k] = f; }, querySelectorAll: () => [], querySelector: () => null };
  return el;
}
function clickIn(el, sel, dataset, attrs) {
  const btn = { dataset: dataset || {}, disabled: false, getAttribute: (n) => (attrs || {})[n] === undefined ? null : (attrs || {})[n] };
  return el.handlers.click({ target: { closest: (s) => s === sel ? btn : null }, stopPropagation() {}, preventDefault() {} });
}
const X4_VIEW = () => ({ folder: { id: 'F', name: 'Main', enabled: true, has_boq: true }, tiles: { now: 1, hold: 2, needs: 0 }, to_tag: [], bought_early_allowed: false,
  groups: [{ cost_item_id: 'c1', label: 'Arch', division_no: 'II', scopes: [
    { sub_item_id: 'a', label: 'A', state: 'started', pct: null, teams: [], positions: [], now: 1, hold: 0, changed_by_name: 'Ana', changed_via: 'office' },
    { sub_item_id: 'b', label: 'B', state: 'not_started', pct: 40.4, teams: [], positions: [], now: 0, hold: 1 },
    { sub_item_id: 'd', label: 'D', state: 'not_started', pct: null, teams: [], positions: [], now: 0, hold: 0 }] },
    { cost_item_id: 'c2', label: 'Str', division_no: 'III', scopes: [{ sub_item_id: 'x', label: 'X', state: 'not_started', pct: 0, teams: [], positions: [], now: 0, hold: 1 }] }] });
const ONE_FOLDER = { pr_office_projects: [{ folder_id: 'P', name: 'Proj', completed: false }],
  wr_office_folders: [{ work_folder_id: 'F', name: 'Main', is_main: true, enabled: true, has_boq: true }] };
const fakeHost = () => ({ innerHTML: '', querySelector: () => ({}), querySelectorAll: () => [] });

atest('X4: Scopes tab: a table per cost item; no "BOQ" without a %; Start all titles; pop-up item pills', async () => {
  const detail = { card: { sub_item_id: 'b', label: 'B', state: 'not_started', teams: [], positions: [], pct: 40 }, history: [],
    items: [{ line_id: 'l1', description: 'Cement', unit: 'bag', still_to_buy: 3, state: 'hold' }, { line_id: 'l2', description: 'Sand', unit: 'm3', still_to_buy: 1, state: 'now' }] };
  const { sb, seen } = loadWith(Object.assign({}, ONE_FOLDER, { wr_scopes_view: X4_VIEW(), wr_counts: { needs_scope: 0 }, wr_scope_detail: detail }));
  await sb.WorkReadinessScreen.render(fakeHost());
  ok(seen.render.custom === true && typeof seen.render.onCustom === 'function', 'the Scopes tab draws its own body');
  const el = customEl();
  seen.render.onCustom(el);
  const h = el.innerHTML;
  ok(/II · Arch/.test(h) && /1 of 3 started/.test(h) && /data-wr-startall="c1"/.test(h) && /III · Str/.test(h), 'tables: ' + h.slice(0, 300));
  ok(/BOQ 40% done/.test(h) && !/BOQ (started|not started)/.test(h) && !/BOQ\s*<\/div>/.test(h), 'BOQ only with a %');
  eq(seen.render.groups.reduce((a, g) => a.concat(g.rows.map(r => r.id)), []), ['s:a', 's:b', 's:d', 's:x'], 'row ids in table order');
  clickIn(el, '[data-wr-startall]', { wrStartall: 'c1' });
  eq(seen.modal.title, 'Start all 2 scopes of Arch?', 'plural');
  clickIn(el, '[data-wr-startall]', { wrStartall: 'c2' });
  eq(seen.modal.title, 'Start 1 scope of Str?', 'singular');
  clickIn(el, '[data-wr-open]', { wrOpen: 'b' });
  eq(seen.opened[seen.opened.length - 1], ['reqScopes', 's:b'], 'the name opens the scope pop-up');
  const panel = { dataset: { svId: '1' }, isConnected: true, innerHTML: '', querySelector: () => null };
  seen.render.onSelect('s:b', panel, {});
  for (let i = 0; i < 5 && !seen.lines.length; i++) await tick();
  eq(seen.lines[0].map(i => i.pills[0]), [{ text: 'On hold', tone: 'gold' }, { text: 'Can buy now', tone: 'done' }], 'item pills');
});
atest('SC1: header: kicker = project · Main Contract, live chip, Recently started with the unseen count, tile hints', async () => {
  const rows = [{ id: 'e1', label: 'Wall', to_state: 'started', actor_name: 'Leo', created_at: '2026-11-29T05:00:00Z' }];
  const { sb, seen } = loadWith(Object.assign({}, ONE_FOLDER, { wr_scopes_view: X4_VIEW(), wr_counts: { needs_scope: 0, phone_unseen: 2 }, wr_phone_starts: rows }));
  await sb.WorkReadinessScreen.render(fakeHost());
  eq(seen.render.kicker, 'Proj · Main Contract', 'kicker');
  eq(seen.render.live, 'Work readiness: On', 'live chip');
  ok(/data-wr-recent/.test(seen.render.headHtml) && /Recently started/.test(seen.render.headHtml) && />2</.test(seen.render.headHtml), seen.render.headHtml);
  eq(seen.render.tiles.map(t => t.hint), [sb.WR.page.TILE_HINTS.now, sb.WR.page.TILE_HINTS.hold, sb.WR.page.TILE_HINTS.needs], 'hints');
  ok(!seen.render.groups.some(g => /phone/i.test(g.title || '')), 'no "Started from a phone" group in the list any more');
});
atest('SC2: switch on sends one wr_set_scope (p_started true, fresh uuid op) even when pressed twice', async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  const { sb, seen } = loadWith(Object.assign({}, ONE_FOLDER, { wr_scopes_view: X4_VIEW(), wr_counts: {},
    wr_set_scope: () => gate.then(() => ({ now: 1 })) }));
  await sb.WorkReadinessScreen.render(fakeHost());
  const el = customEl();
  seen.render.onCustom(el);
  clickIn(el, '[data-wr-toggle]', { wrToggle: 'b' }, { 'aria-checked': 'false' });
  clickIn(el, '[data-wr-toggle]', { wrToggle: 'b' }, { 'aria-checked': 'false' });
  release();
  for (let i = 0; i < 10; i++) await tick();
  const sent = seen.args.wr_set_scope || [];
  eq(sent.length, 1, 'one call');
  ok(sent[0].p_started === true && sent[0].p_sub_item === 'b' && sent[0].p_folder === 'F' && /^[0-9a-f-]{36}$/.test(sent[0].p_op), JSON.stringify(sent[0]));
  ok(seen.toasts.some(t => t === 'B started · 1 item can be bought now'), 'toast: ' + seen.toasts);
});
atest('SC3: a failed switch-on shows the error and draws the switch off again', async () => {
  const err = Object.assign(new Error('BAD_SCOPE'), { __reject: true });
  const { sb, seen } = loadWith(Object.assign({}, ONE_FOLDER, { wr_scopes_view: X4_VIEW(), wr_counts: {}, wr_set_scope: err }));
  await sb.WorkReadinessScreen.render(fakeHost());
  const el = customEl();
  seen.render.onCustom(el);
  const before = seen.renders;
  clickIn(el, '[data-wr-toggle]', { wrToggle: 'b' }, { 'aria-checked': 'false' });
  for (let i = 0; i < 10; i++) await tick();
  ok(seen.toasts.includes(sb.WR.errorMessage(err)), 'error toast: ' + seen.toasts);
  ok(seen.renders > before, 'redrawn');
  const el2 = customEl();
  seen.render.onCustom(el2);
  const sw = (el2.innerHTML.match(/<button[^>]*data-wr-toggle="b"[^>]*>/) || [''])[0];
  ok(/aria-checked="false"/.test(sw) && !/disabled/.test(sw), 'switch off and usable again: ' + sw);
});
atest('SC4: switch off asks first: "Switch A back to Not started?", the note sent trimmed, p_started false', async () => {
  const { sb, seen } = loadWith(Object.assign({}, ONE_FOLDER, { wr_scopes_view: X4_VIEW(), wr_counts: {}, wr_set_scope: () => ({}) }));
  await sb.WorkReadinessScreen.render(fakeHost());
  const el = customEl();
  seen.render.onCustom(el);
  clickIn(el, '[data-wr-toggle]', { wrToggle: 'a' }, { 'aria-checked': 'true' });
  eq(seen.modal.title, 'Switch A back to Not started?', 'title');
  eq(seen.modal.sub, '1 unbought item goes on hold again. Bought items stay bought.', 'sub');
  ok(/name="note"/.test(seen.modal.body) && /maxlength="300"/.test(seen.modal.body), 'note box');
  eq(seen.args.wr_set_scope, undefined, 'nothing sent before the confirm');
  await seen.modal.onSubmit({ note: { value: '  crew left  ' } });
  const a = seen.args.wr_set_scope[0];
  ok(a.p_started === false && a.p_note === 'crew left' && a.p_sub_item === 'a', JSON.stringify(a));
});
atest('SC5: a redraw while a scope pop-up is open keeps it: the ids still carry the open row', async () => {
  const detail = { card: { sub_item_id: 'b', label: 'B', state: 'not_started', teams: [], positions: [] }, history: [], items: [] };
  const { sb, seen } = loadWith(Object.assign({}, ONE_FOLDER, { wr_scopes_view: X4_VIEW(), wr_counts: {}, wr_scope_detail: detail }));
  const host = fakeHost();
  await sb.WorkReadinessScreen.render(host);
  seen.render.onSelect('s:b', { dataset: { svId: '1' }, isConnected: true, innerHTML: '', querySelector: () => null }, {});
  seen.render.search.onInput('B');
  for (let i = 0; i < 5; i++) await tick();
  eq(seen.render.selectedId, 's:b', 'still selected');
  ok(seen.render.groups.some(g => g.rows.some(r => r.id === 's:b')), 'its id is still listed');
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
atest('WR-P2: a server without wr_phone_starts hides Recently started quietly; other failures are thrown', async () => {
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
  ok(!/data-wr-recent/.test(seen.render.headHtml || ''), 'no Recently started button');
  ok(seen.render.custom === true, 'the rest of the page still draws');
});
const PHONE_VIEW = () => ({ folder: { id: 'F' }, tiles: { now: 0, hold: 0, needs: 0 }, to_tag: [], bought_early_allowed: false, groups: [] });
const PHONE_BASE = { pr_office_projects: [{ folder_id: 'P', name: 'Proj', completed: false }],
  wr_office_folders: [{ work_folder_id: 'F', name: 'Main', is_main: true, enabled: true, has_boq: true }] };
atest('WR-P3: Recently started lists each start; Seen sends one fresh op and the newest created_at', async () => {
  const rows = [
    { id: 'e2', label: 'Wall', to_state: 'started', actor_name: 'Leo', note: 'go', project_name: 'Proj', work_name: 'Main Contract', created_at: '2026-11-29T05:00:00Z' },
    { id: 'e1', label: 'Slab', to_state: 'not_started', actor_name: 'Leo', note: '', project_name: 'Proj', work_name: 'Main Contract', created_at: '2026-11-29T03:00:00Z' }];
  const sent = [];
  const { sb, seen } = loadWith(Object.assign({}, PHONE_BASE, { wr_scopes_view: PHONE_VIEW(), wr_counts: { needs_scope: 0, phone_unseen: 2 }, wr_phone_starts: rows,
    wr_mark_seen: (a) => { sent.push(a); return {}; } }));
  let recentClick;
  const host = { innerHTML: '', querySelector: () => ({}),
    querySelectorAll: (sel) => sel === '[data-wr-recent]' ? [{ addEventListener: (k, f) => { recentClick = f; } }] : [] };
  await sb.WorkReadinessScreen.render(host);
  recentClick({ stopPropagation() {} });
  eq(seen.opened[seen.opened.length - 1], ['reqScopes', 'recent'], 'opens the Recently started pop-up');
  seen.render.onSelect('recent', { dataset: { svId: 'recent' }, isConnected: true, innerHTML: '', querySelector: () => null }, {});
  const items = seen.lines[seen.lines.length - 1];
  eq(items.map(i => i.t.split(' · ').slice(0, 2).join(' | ')), ['Wall | Started by Leo', 'Slab | Not started by Leo'], 'rows');
  ok(/data-wr-seen/.test(seen.body.innerHTML) && /Seen/.test(seen.body.innerHTML), 'Seen button');
  await seen.body.on.click({ target: { closest: (s) => s === '[data-wr-seen]' ? { disabled: false } : null }, stopPropagation() {} });
  eq(sent.length, 1, 'one call');
  eq(sent[0].p_upto, '2026-11-29T05:00:00Z', 'newest created_at');
  ok(/^[0-9a-f-]{36}$/.test(sent[0].p_op), 'op id');
});
atest('WR-P4: 100 starts say "Newest 100 shown"; 99 do not; never "all"', async () => {
  const mk = (n) => Array.from({ length: n }, (_, i) => ({ id: 'e' + i, label: 'Scope ' + i, to_state: 'started', actor_name: 'Leo', note: '',
    project_name: 'Proj', work_name: 'Main Contract', created_at: new Date(Date.UTC(2026, 10, 29, 5, 0, 0) - i * 60e3).toISOString() }));
  const run = async (rows) => {
    const { sb, seen } = loadWith(Object.assign({}, PHONE_BASE, { wr_scopes_view: PHONE_VIEW(), wr_counts: { needs_scope: 0, phone_unseen: 130 }, wr_phone_starts: rows }));
    await sb.WorkReadinessScreen.render({ innerHTML: '', querySelector: () => ({}), querySelectorAll: () => [] });
    seen.render.onSelect('recent', { dataset: { svId: 'recent' }, isConnected: true, innerHTML: '', querySelector: () => null }, {});
    return { html: seen.body.innerHTML, n: seen.lines[seen.lines.length - 1].length, WR: sb.WR };
  };
  const full = await run(mk(100));
  eq(full.WR.PHONE_STARTS_MAX, 100, 'the server\'s cap');
  ok(/Newest 100 shown/.test(full.html) && full.n === 100, 'full list: ' + full.html);
  const some = await run(mk(99));
  ok(!/Newest/.test(some.html), 'a shorter list says nothing more');
  ok(!/\ball\b/i.test(full.html), 'no "all" claim');
});
console.log('\nSP: the Scopes page parts (WR.page, 1 Dec 2026)');
test('SP1: a started scope row: BOQ %, count, by-line, switch on, History', () => {
  const { WR } = loadWith({});
  const h = WR.page.scopeRowHtml({ sub_item_id: 'a', label: 'Ceiling', state: 'started', pct: 35.2, teams: ['Team Mario'], positions: ['Carpenter'],
    now: 8, hold: 0, changed_by_name: 'Mario Santos', changed_via: 'phone', changed_at: '2026-11-27T02:00:00Z' }, { earlyCount: 0 });
  ok(/Team Mario · Carpenter/.test(h) && /BOQ 35% done/.test(h) && /8 can buy now/.test(h), h);
  ok(/by Mario Santos · phone/.test(h) && /data-wr-history="a"/.test(h), 'by-line + History: ' + h);
  ok(/<button[^>]*class="att-switch[^"]*"[^>]*>/.test(h), 'att-switch markup');
  const sw = (h.match(/<button[^>]*data-wr-toggle="a"[^>]*>/) || [''])[0];
  ok(/role="switch"/.test(sw) && /aria-checked="true"/.test(sw), 'switch on: ' + sw);
  ok(/Can start now/.test(h), 'switch label');
});
test('SP2: a not-started row with no %, no team, nothing requested', () => {
  const { WR } = loadWith({});
  const h = WR.page.scopeRowHtml({ sub_item_id: 'b', label: 'Painting', state: 'not_started', pct: null, teams: [], positions: [], now: 0, hold: 0 }, { earlyCount: 0 });
  ok(!/BOQ/.test(h) && /No team or position yet/.test(h) && /Nothing requested yet/.test(h) && /not started yet/.test(h), h);
  ok(/aria-checked="false"/.test(h) && !/data-wr-history/.test(h), 'off, no History');
  ok(/5 on hold/.test(WR.page.scopeRowHtml({ sub_item_id: 'c', label: 'Wall', state: 'not_started', pct: 0, teams: [], positions: [], now: 0, hold: 5 }, {})), 'on hold count');
  ok(/by Ana, /.test(WR.page.scopeRowHtml({ sub_item_id: 'd', label: 'Roof', state: 'started', pct: 0, teams: [], positions: [], now: 1, hold: 0,
    changed_by_name: 'Ana', changed_via: 'office', changed_at: '2026-11-25T02:00:00Z' }, {})), 'office by-line has a date');
  ok(/disabled/.test(WR.page.scopeRowHtml({ sub_item_id: 'e', label: 'X', state: 'started', teams: [], positions: [], now: 0, hold: 0 }, { busy: true }).match(/<button[^>]*data-wr-toggle[^>]*>/)[0]), 'busy disables');
  ok(/&lt;b&gt;/.test(WR.page.scopeRowHtml({ sub_item_id: 'f', label: '<b>', state: 'started', teams: [], positions: [], now: 0, hold: 0 }, {})), 'escaped');
});
test('SP3: early count line, singular and plural; never for 0', () => {
  const { WR } = loadWith({});
  const base = { sub_item_id: 'c', label: 'Floor', state: 'not_started', pct: 0, teams: [], positions: [], now: 0, hold: 3 };
  ok(/1 item bought early/.test(WR.page.scopeRowHtml(base, { earlyCount: 1 })), 'one');
  ok(/2 items bought early/.test(WR.page.scopeRowHtml(base, { earlyCount: 2 })), 'two');
  ok(!/bought early/.test(WR.page.scopeRowHtml(base, { earlyCount: 0 })), 'none');
  eq(WR.page.earlyCounts([{ scope_label: 'Floor' }, { scope_label: 'Floor' }, { scope_label: null }]), { Floor: 2 }, 'grouped by scope');
});
test('SP4: cost item head: "1 of 2 started" + Start all; all started has no button; empty text', () => {
  const { WR } = loadWith({});
  const g = { cost_item_id: 'c1', label: 'Arch', division_no: 'II', scopes: [{ state: 'started' }, { state: 'not_started' }] };
  const h = WR.page.costItemHtml(g, '');
  ok(/II · Arch/.test(h) && /1 of 2 started/.test(h) && /data-wr-startall="c1"/.test(h) && /Start all/.test(h), h);
  const all = WR.page.costItemHtml(Object.assign({}, g, { scopes: [{ state: 'started' }] }), '');
  ok(/All started/.test(all) && !/data-wr-startall/.test(all), all);
  ok(/Nothing to buy\. This cost item has no materials\./.test(WR.page.costItemHtml(Object.assign({}, g, { scopes: [] }), '')), 'empty');
  ok(WR.page.costItemHtml(g, '<div class="ROWS"></div>').indexOf('ROWS') > 0, 'rows inside');
});
test('SP5: shopping counts: needs-scope counts as on hold, tools and no-scope lines as can buy now', () => {
  const { WR } = loadWith({});
  const L = (why, state, kind) => ({ line_id: String(why) + kind, kind: kind || 'material', scope: why ? { state, why } : undefined });
  eq(WR.page.shopCounts([L('started', 'now'), L('not_started', 'hold'), L('needs_scope', 'hold'), L('tool', 'now', 'tool'), L(null)]),
     { now: 3, hold: 2, all: 5 }, 'counts');
});
test('SP6: tag card: one button per candidate + Other scope…; none -> Choose a scope; why-lines', () => {
  const { WR } = loadWith({});
  const two = WR.page.tagCardHtml({ line_id: 'l1', description: 'Plywood', unit: 'pcs', still_to_buy: 6, requester_name: 'Rey', team_name: 'Team Mario',
    why: 'pick_scope', pick_from: [{ sub_item_id: 'a', label: 'Ceiling' }, { sub_item_id: 'b', label: 'Wall' }] });
  ok(/data-wr-pick="l1" data-sub="a"[^>]*>Ceiling/.test(two) && /data-wr-other="l1"[^>]*>Other scope…/.test(two), two);
  ok(/2 scopes fit Team Mario\. Pick the one this is for\./.test(two) && /Pick a scope/.test(two), 'why pick + chip');
  const none = WR.page.tagCardHtml({ line_id: 'l2', description: 'Cement', why: 'needs_scope', pick_from: [] });
  ok(/>Choose a scope</.test(none) && !/data-wr-pick/.test(none) && /Needs a scope/.test(none), none);
  eq(WR.page.whyLine({ why: 'needs_scope' }), 'No contract, team or position gives it a scope.', 'needs');
  eq(WR.page.whyLine({ why: 'gone' }), 'Its scope is no longer in the BOQ.', 'gone');
  eq(WR.page.whyLine({ why: 'pick_scope', pick_from: [{}, {}, {}] }), '3 scopes fit. Pick the one this is for.', 'pick, no team');
});
test('SP7: shop row: tool says Tool and has no Change; a held line has the On hold chip; no peso sign', () => {
  const { WR } = loadWith({});
  const tool = WR.page.shopRowHtml({ line_id: 't', kind: 'tool', description: 'Drill', unit: 'unit', still_to_buy: 1, requester_name: 'Mario', scope: { state: 'now', why: 'tool' } });
  ok(/>Tool</.test(tool) && !/data-wr-change/.test(tool) && /data-wr-record="t"/.test(tool) && /Can buy now/.test(tool), tool);
  const held = WR.page.shopRowHtml({ line_id: 'h', kind: 'material', description: 'Tile', unit: 'box', still_to_buy: 38, requester_name: 'Lito',
    scope: { state: 'hold', why: 'not_started', scope_name: 'Floor Works' } });
  ok(/On hold · Floor Works/.test(held) && /data-wr-change="h"/.test(held) && /Record purchase/.test(held) && !/₱/.test(held), held);
  ok(/38 box · Lito/.test(held), 'qty unit · requester');
});
test('SP8: the tile hints are the agreed words', () => {
  const { WR } = loadWith({});
  eq(WR.page.TILE_HINTS, { now: 'items of started scopes, plus tools', hold: 'can still be bought, with a reason', needs: 'tag them once, then they follow their scope' }, 'hints');
});
console.log('\nSU: every open project, a project that is off, Setup from Scopes (1 Dec 2026)');
const SU_PROJ = [{ folder_id: 'P', name: 'Proj', completed: false }];
const SU_VIEW = () => ({ folder: { id: 'F2' }, tiles: { now: 0, hold: 0, needs: 0 }, to_tag: [], bought_early_allowed: false, groups: [] });
const SU_SETUP = { enabled: false, folder: { id: 'F1', name: 'Main', is_main: true }, teams: [], positions: [], contracts: [], scopes: [] };
const suHost = () => ({ innerHTML: '', querySelector: () => ({}), querySelectorAll: () => [] });
atest('SU1: an off project: the off sentence and Off chip; an owner gets Turn it on, which opens the setup on Scopes', async () => {
  const { sb, seen } = loadWith({ pr_office_projects: SU_PROJ, wr_office_folders: [{ work_folder_id: 'F1', name: 'Main', is_main: true, enabled: false, has_boq: true }],
    wr_counts: {}, wr_setup: SU_SETUP }, { currentUserRole: 'owner' });
  await sb.WorkReadinessScreen.render(suHost());
  eq(seen.render.off.title, 'Work readiness is off for this project.', 'off title');
  ok(!seen.render.live, 'no green live chip for a project that is off');
  ok(/class="wrs-off-chip"[^>]*>Work readiness: Off</.test(seen.render.headHtml), 'a grey Off chip: ' + seen.render.headHtml);
  eq(seen.render.kicker, 'Proj · Main Contract', 'kicker');
  ok(seen.render.off.button && seen.render.off.button.label === 'Turn it on', 'Turn it on');
  ok(!seen.calls.includes('wr_scopes_view'), 'an off project is not read');
  ok(!/data-wr-setup/.test(seen.render.headHtml || ''), 'no Setup button on an off project (Turn it on is the door)');
  seen.render.off.button.onClick();
  eq(seen.opened[seen.opened.length - 1], ['reqScopes', 'setup'], 'opens the setup pop-up');
  seen.render.onSelect('setup', { dataset: { svId: 'setup' }, isConnected: true, innerHTML: '', querySelector: () => null }, {});
  for (let i = 0; i < 5 && !seen.calls.includes('wr_setup'); i++) await tick();
  eq(seen.args.wr_setup[0], { p_folder: 'F1' }, 'reads that project\'s setup');
  for (let i = 0; i < 5 && !(seen.body && seen.body.innerHTML); i++) await tick();
  ok(/Scopes from the BOQ/.test(seen.body.innerHTML), 'the setup steps are drawn in the pop-up');
});
atest('SU2: staff on an off project see the owner sentence and no button', async () => {
  const { sb, seen } = loadWith({ pr_office_projects: SU_PROJ, wr_office_folders: [{ work_folder_id: 'F1', name: 'Main', is_main: true, enabled: false, has_boq: true }],
    wr_counts: {} }, { currentUserRole: 'staff' });
  await sb.WorkReadinessScreen.render(suHost());
  eq(seen.render.off.title, 'Work readiness is off for this project.', 'title');
  eq(seen.render.off.text, 'An owner can turn it on in Setup › Projects.', 'text');
  ok(!seen.render.off.button, 'no button');
});
atest('SU3: a project with no BOQ says it cannot be set up, with no button', async () => {
  const { sb, seen } = loadWith({ pr_office_projects: SU_PROJ, wr_office_folders: [{ work_folder_id: 'F1', name: 'Main', is_main: true, enabled: false, has_boq: false }],
    wr_counts: {} }, { currentUserRole: 'owner' });
  await sb.WorkReadinessScreen.render(suHost());
  eq(seen.render.off.title, 'This project has no BOQ yet, so Work readiness can\'t be set up.', 'no BOQ');
  ok(!seen.render.off.button, 'no button');
});
atest('SU4: no open projects -> "No open projects."', async () => {
  const { sb, seen } = loadWith({ pr_office_projects: [{ folder_id: 'P', name: 'Old', completed: true }], wr_counts: {} });
  await sb.WorkReadinessScreen.render(suHost());
  eq(seen.render.off.title, 'No open projects.', 'none');
});
atest('SU5: the picker lists off projects too, opens on the first one that is on, and an owner gets Setup there', async () => {
  const { sb, seen } = loadWith({ pr_office_projects: SU_PROJ,
    wr_office_folders: [{ work_folder_id: 'F1', name: 'Main', is_main: true, enabled: false, has_boq: true },
                        { work_folder_id: 'F2', name: 'Kitchen', is_main: false, enabled: true, has_boq: true }],
    wr_scopes_view: SU_VIEW(), wr_counts: {} }, { currentUserRole: 'owner' });
  await sb.WorkReadinessScreen.render(suHost());
  eq(seen.render.seg.options.map(o => o.label), ['Proj · Main Contract', 'Proj · Kitchen'], 'both listed');
  eq(seen.render.seg.value, 'F2', 'opens on the one that is on');
  eq(seen.args.wr_scopes_view[0], { p_folder: 'F2' }, 'reads the one that is on');
  ok(/data-wr-setup/.test(seen.render.headHtml) && />Setup</.test(seen.render.headHtml), 'Setup button: ' + seen.render.headHtml);
});
console.log('\nTG: Lines to tag as cards with one-click picks (1 Dec 2026)');
const TG_VIEW = (toTag) => ({ folder: { id: 'F' }, tiles: { now: 0, hold: 0, needs: toTag.length }, to_tag: toTag, bought_early_allowed: false, groups: [] });
async function tagTab(toTag, answers) {
  const { sb, seen } = loadWith(Object.assign({}, ONE_FOLDER, { wr_scopes_view: TG_VIEW(toTag), wr_counts: {} }, answers || {}));
  await sb.WorkReadinessScreen.render(fakeHost());
  seen.render.onTab('tag');
  for (let i = 0; i < 5 && seen.render.tab !== 'tag'; i++) await tick();
  const el = customEl();
  seen.render.onCustom(el);
  return { sb, seen, el };
}
const PLY = { line_id: 'l1', description: 'Plywood', unit: 'pcs', still_to_buy: 6, requester_name: 'Rey', team_name: 'Team Mario', why: 'pick_scope',
  pick_from: [{ sub_item_id: 'a', label: 'Ceiling' }, { sub_item_id: 'b', label: 'Wall' }] };
atest('TG1: one click on a candidate sends wr_tag_line once with a fresh uuid op, then "Scope saved"', async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  const { seen, el } = await tagTab([PLY], { wr_tag_line: () => gate.then(() => ({})) });
  ok(seen.render.custom === true && /data-wr-pick="l1" data-sub="a"/.test(el.innerHTML), 'cards drawn: ' + el.innerHTML.slice(0, 200));
  eq(seen.render.groups[0].rows.map(r => r.id), ['l:l1'], 'ids for the pop-up');
  clickIn(el, '[data-wr-pick]', { wrPick: 'l1', sub: 'a' });
  clickIn(el, '[data-wr-pick]', { wrPick: 'l1', sub: 'a' });
  release();
  for (let i = 0; i < 10; i++) await tick();
  const sent = seen.args.wr_tag_line || [];
  eq(sent.length, 1, 'one call');
  ok(sent[0].p_line === 'l1' && sent[0].p_sub_item === 'a' && /^[0-9a-f-]{36}$/.test(sent[0].p_op), JSON.stringify(sent[0]));
  ok(seen.toasts.includes('Scope saved'), 'toast: ' + seen.toasts);
});
atest('TG2: a line with no candidates shows only Choose a scope, which opens its pop-up', async () => {
  const { seen, el } = await tagTab([{ line_id: 'l2', description: 'Cement', why: 'needs_scope', pick_from: [] }]);
  ok(/>Choose a scope</.test(el.innerHTML) && !/data-wr-pick/.test(el.innerHTML), el.innerHTML);
  clickIn(el, '[data-wr-other]', { wrOther: 'l2' });
  eq(seen.opened[seen.opened.length - 1], ['reqScopes', 'l:l2'], 'opens today\'s picker');
});
atest('TG3: no lines -> "Every open item has a scope."', async () => {
  const { el } = await tagTab([]);
  ok(/Every open item has a scope\./.test(el.innerHTML), el.innerHTML);
});
atest('TG4: a failed pick shows the error and lets the buttons be pressed again', async () => {
  const err = Object.assign(new Error('BAD_SCOPE'), { __reject: true });
  const { sb, seen, el } = await tagTab([PLY], { wr_tag_line: err });
  clickIn(el, '[data-wr-pick]', { wrPick: 'l1', sub: 'a' });
  for (let i = 0; i < 10; i++) await tick();
  ok(seen.toasts.includes(sb.WR.errorMessage(err)), 'error: ' + seen.toasts);
  clickIn(el, '[data-wr-pick]', { wrPick: 'l1', sub: 'b' });
  for (let i = 0; i < 10; i++) await tick();
  eq((seen.args.wr_tag_line || []).length, 2, 'a second try is sent');
});
console.log('\nSH: the Shopping list tab, and Record purchase over Scopes (1 Dec 2026)');
const SH_LINES = () => [
  { line_id: 'n1', work_id: 'F', kind: 'material', description: 'Gypsum board', unit: 'pcs', still_to_buy: 24, requester_name: 'Mario', scope: { state: 'now', why: 'started', scope_name: 'Ceiling Works' } },
  { line_id: 'h1', work_id: 'F', kind: 'material', description: 'Floor tile', unit: 'box', still_to_buy: 38, requester_name: 'Lito', scope: { state: 'hold', why: 'not_started', scope_name: 'Floor Works' } },
  { line_id: 'h2', work_id: 'F', kind: 'material', description: 'Cement', unit: 'bag', still_to_buy: 20, requester_name: 'Joel', scope: { state: 'hold', why: 'needs_scope' } },
  { line_id: 't1', work_id: 'F', kind: 'tool', description: 'Drill', unit: 'unit', still_to_buy: 1, requester_name: 'Mario', scope: { state: 'now', why: 'tool' } },
  { line_id: 'x1', work_id: 'F', kind: 'material', description: 'Nails', unit: 'kg', still_to_buy: 2, requester_name: 'Ben' }];
const SH_VIEW = () => ({ folder: { id: 'F' }, tiles: { now: 3, hold: 1, needs: 1 }, to_tag: [], bought_early_allowed: true, groups: [] });
async function shopPage(canBuy, extra) {
  const recorded = [];
  const PA = { me: async () => ({ canBuy, isOwner: true, userId: 'U' }), recordIn: (host, me, c) => { recorded.push({ host, me, c }); } };
  const { sb, seen } = loadWith(Object.assign({}, ONE_FOLDER, { wr_scopes_view: SH_VIEW(), wr_counts: {}, wr_bought_early: [], pur_shopping_list: SH_LINES() }),
    Object.assign({ PurchasingAdmin: PA }, extra || {}));
  await sb.WorkReadinessScreen.render(fakeHost());
  return { sb, seen, recorded };
}
async function openShop(seen) {
  seen.render.onTab('shop');
  for (let i = 0; i < 5 && seen.render.tab !== 'shop'; i++) await tick();
  const el = customEl();
  seen.render.onCustom(el);
  return el;
}
atest('SH1: no Shopping list tab, and no pur_shopping_list call, for an account that cannot buy', async () => {
  const { seen } = await shopPage(false);
  ok(!seen.render.tabs.some(t => t.id === 'shop'), 'no tab: ' + JSON.stringify(seen.render.tabs.map(t => t.id)));
  ok(!seen.calls.includes('pur_shopping_list'), 'never read');
});
atest('SH2: the segment counts Can buy now / On hold / All, one list; it opens on Can buy now with its rows only', async () => {
  const { seen } = await shopPage(true);
  const tab = seen.render.tabs.find(t => t.id === 'shop');
  ok(tab && tab.label === 'Shopping list', 'tab');
  const el = await openShop(seen);
  const h = el.innerHTML;
  ok(/Can buy now \(3\)/.test(h) && /On hold \(2\)/.test(h) && /All, one list \(5\)/.test(h), 'counts: ' + h.slice(0, 400));
  ok(/Items of started scopes, plus tools\. Tools never wait\./.test(h), 'note');
  ok(/data-wr-record="n1"/.test(h) && /data-wr-record="t1"/.test(h) && /data-wr-record="x1"/.test(h) && !/data-wr-record="h1"/.test(h), 'Can buy now rows only');
  eq(seen.args.pur_shopping_list[0], { p_batch: null, p_folder: 'P', p_scope: 'open' }, 'asked by project (the server filters by the request\'s project)');
  eq(seen.render.search.placeholder, 'Search items…', 'the search box searches items');
});
atest('SH3: On hold shows the held lines; leaving and coming back opens on Can buy now again', async () => {
  const { seen } = await shopPage(true);
  let el = await openShop(seen);
  clickIn(el, '[data-wr-shopseg]', { wrShopseg: 'hold' });
  for (let i = 0; i < 5; i++) await tick();
  el = customEl(); seen.render.onCustom(el);
  ok(/data-wr-record="h1"/.test(el.innerHTML) && /data-wr-record="h2"/.test(el.innerHTML) && !/data-wr-record="n1"/.test(el.innerHTML), 'held rows');
  seen.render.onTab('scopes');
  for (let i = 0; i < 5; i++) await tick();
  el = await openShop(seen);
  ok(/data-wr-record="n1"/.test(el.innerHTML) && !/data-wr-record="h1"/.test(el.innerHTML), 'back on Can buy now');
});
atest('SH4: Record purchase opens over Scopes: PA.recordIn gets [the row] and a back that stays on Scopes', async () => {
  const { seen, recorded } = await shopPage(true);
  const el = await openShop(seen);
  clickIn(el, '[data-wr-record]', { wrRecord: 'n1' });
  eq(seen.opened[seen.opened.length - 1], ['reqScopes', 'rec:n1'], 'opens in the Scopes pop-up');
  seen.render.onSelect('rec:n1', { dataset: { svId: 'rec:n1' }, isConnected: true, innerHTML: '', querySelector: () => null }, {});
  for (let i = 0; i < 5 && !recorded.length; i++) await tick();
  eq(recorded.length, 1, 'recordIn called once');
  eq(recorded[0].c.requestLines.map(l => l.line_id), ['n1'], 'that one line');
  ok(typeof recorded[0].c.back === 'function', 'a way back to Scopes');
  const before = seen.renders;
  recorded[0].c.back();
  for (let i = 0; i < 5; i++) await tick();
  ok(seen.renders > before, 'back redraws Scopes');
});
test('SH5: Record purchase leaves through one helper: back when given, otherwise Purchasing as today', () => {
  const calls = [];
  const PA = loadRecord(null, [], { switchView: (v) => calls.push(['switch', v]) });
  ok(typeof PA.recordIn === 'function' && typeof PA.afterRecord === 'function', 'recordIn + afterRecord');
  PA.openPurchase = (id) => calls.push(['purchase', id]);
  PA.afterRecord({ back: () => calls.push(['back']) }, null);
  PA.afterRecord({}, null);
  PA.afterRecord(null, 'P1');
  eq(calls, [['back'], ['switch', 'reqPurchasing'], ['purchase', 'P1']], 'back / Purchasing list / the purchase');
  const src = read(path.join(JS_DIR, 'purchasing-admin-record.js'));
  ok((src.match(/afterRecord\(was, /g) || []).length === 2, 'Save done and Cancel both leave through afterRecord');
  ok(/PA\.openRecord = function \(c\) \{\s*ctx = c; st = null;\s*PA\.ui\.tab = 'record';\s*root\.switchView\('reqPurchasing'\);/.test(src), 'openRecord unchanged');
});
test('SH6: an on-hold line in Record purchase gets the warning above its reason box', () => {
  const { WR } = loadWith({});
  eq(WR.earlyWarning('Floor Works'), 'Floor Works hasn\'t started yet. You can still buy it. The owner will see who bought early and why.', 'with a scope');
  eq(WR.earlyWarning(null), 'It has no scope yet. You can still buy it. The owner will see who bought early and why.', 'no scope');
  const src = read(path.join(JS_DIR, 'purchasing-admin-record.js'));
  const e = src.slice(src.indexOf('function earlyHtml('), src.indexOf('function lineHtml('));
  ok(/root\.WR\.earlyWarning\(r\.scope\)/.test(e) && e.indexOf('earlyWarning') < e.indexOf('data-f="earlyReason"'), 'warning above the reason box');
});
console.log('\nFX: final review fixes (1 Dec 2026)');
atest('FX1: the Shopping list asks for the whole project and keeps only this folder\'s lines (Main Contract and Additional Works)', async () => {
  const lines = [
    { line_id: 'm1', work_id: 'P', kind: 'material', description: 'Main item', unit: 'pcs', still_to_buy: 1, scope: { state: 'now', why: 'started', scope_name: 'A' } },
    { line_id: 'a1', work_id: 'AW', kind: 'material', description: 'Kitchen item', unit: 'pcs', still_to_buy: 2, scope: { state: 'now', why: 'started', scope_name: 'K' } }];
  const PA = { me: async () => ({ canBuy: true, isOwner: true }), recordIn: () => {} };
  const { sb, seen } = loadWith({ pr_office_projects: [{ folder_id: 'P', name: 'Proj', completed: false }],
    wr_office_folders: [{ work_folder_id: 'P', name: 'Proj', is_main: true, enabled: true, has_boq: true },
                        { work_folder_id: 'AW', name: 'Kitchen', is_main: false, enabled: true, has_boq: true }],
    wr_scopes_view: { folder: { id: 'P' }, tiles: { now: 0, hold: 0, needs: 0 }, to_tag: [], bought_early_allowed: false, groups: [] },
    wr_counts: {}, pur_shopping_list: lines }, { PurchasingAdmin: PA });
  await sb.WorkReadinessScreen.render(fakeHost());
  let el = await openShop(seen);
  ok(/data-wr-record="m1"/.test(el.innerHTML) && !/data-wr-record="a1"/.test(el.innerHTML), 'Main Contract: its own lines only');
  seen.render.seg.onChange('AW');
  for (let i = 0; i < 10; i++) await tick();
  el = await openShop(seen);
  ok(/data-wr-record="a1"/.test(el.innerHTML) && !/data-wr-record="m1"/.test(el.innerHTML), 'Additional Works: its own lines');
  ok(seen.args.pur_shopping_list.every(a => a.p_folder === 'P'), 'always asked by project: ' + JSON.stringify(seen.args.pur_shopping_list));
});
atest('FX2: the per-scope "bought early" line survives a trip to another tab and back', async () => {
  const view = X4_VIEW(); view.bought_early_allowed = true;
  const { sb, seen } = loadWith(Object.assign({}, ONE_FOLDER, { wr_scopes_view: view, wr_counts: {}, wr_bought_early: [{ id: 'e1', scope_label: 'B' }] }));
  await sb.WorkReadinessScreen.render(fakeHost());
  let el = customEl(); seen.render.onCustom(el);
  ok(/1 item bought early/.test(el.innerHTML), 'first draw');
  seen.render.onTab('early');
  for (let i = 0; i < 10; i++) await tick();
  seen.render.onTab('scopes');
  for (let i = 0; i < 10; i++) await tick();
  el = customEl(); seen.render.onCustom(el);
  ok(/1 item bought early/.test(el.innerHTML), 'still there after Bought early → Scopes');
});
atest('FX3: an older reload that lands last never draws over a newer one', async () => {
  const stale = X4_VIEW();
  const fresh = X4_VIEW(); fresh.groups[0].scopes[1].state = 'started'; fresh.groups[0].scopes[1].now = 1; fresh.groups[0].scopes[1].hold = 0;
  let n = 0, releaseOld;
  const oldGate = new Promise(r => { releaseOld = r; });
  const { sb, seen } = loadWith(Object.assign({}, ONE_FOLDER, { wr_counts: {},
    wr_scopes_view: () => { n++; return n === 1 ? X4_VIEW() : n === 2 ? oldGate.then(() => stale) : fresh; } }));
  const host = fakeHost();
  await sb.WorkReadinessScreen.render(host);               // n=1: first draw
  const older = sb.WorkReadinessScreen.render(host);        // n=2: waits on the gate (stale answer)
  for (let i = 0; i < 3; i++) await tick();
  await sb.WorkReadinessScreen.render(host);                // n=3: fresh answer, drawn
  releaseOld(); await older;                                // the older one lands last
  const el = customEl(); seen.render.onCustom(el);
  const sw = (el.innerHTML.match(/<button[^>]*data-wr-toggle="b"[^>]*>/) || [''])[0];
  ok(/aria-checked="true"/.test(sw), 'the newer answer stays on screen: ' + sw);
});
atest('FX4: after a switch-on, the switch stays disabled until the reload has drawn the new state', async () => {
  let releaseReload;
  const reloadGate = new Promise(r => { releaseReload = r; });
  let n = 0;
  const { sb, seen } = loadWith(Object.assign({}, ONE_FOLDER, { wr_counts: {}, wr_set_scope: () => ({ now: 1 }),
    wr_scopes_view: () => { n++; return n === 1 ? X4_VIEW() : reloadGate.then(() => X4_VIEW()); } }));
  await sb.WorkReadinessScreen.render(fakeHost());
  let el = customEl(); seen.render.onCustom(el);
  clickIn(el, '[data-wr-toggle]', { wrToggle: 'b' }, { 'aria-checked': 'false' });
  for (let i = 0; i < 10; i++) await tick();
  seen.render.search.onInput('');                            // a redraw from the cache while the reload waits
  for (let i = 0; i < 5; i++) await tick();
  el = customEl(); seen.render.onCustom(el);
  const sw = (el.innerHTML.match(/<button[^>]*data-wr-toggle="b"[^>]*>/) || [''])[0];
  ok(/disabled/.test(sw), 'still disabled while the reload is on its way: ' + sw);
  releaseReload();
  for (let i = 0; i < 10; i++) await tick();
  el = customEl(); seen.render.onCustom(el);
  ok(!/disabled/.test((el.innerHTML.match(/<button[^>]*data-wr-toggle="b"[^>]*>/) || [''])[0]), 'usable again once the reload drew');
});
atest('FX5: an open Record purchase is not drawn again (and wiped) by a background reload', async () => {
  const { seen, recorded } = await shopPage(true);
  await openShop(seen);
  const panel = { dataset: { svId: 'rec:n1' }, isConnected: true, innerHTML: '', querySelector: () => null };
  seen.render.onSelect('rec:n1', panel, {});
  for (let i = 0; i < 5 && !recorded.length; i++) await tick();
  seen.render.onSelect('rec:n1', panel, {});                 // what the frame does on a refreshPanel reload
  for (let i = 0; i < 5; i++) await tick();
  eq(recorded.length, 1, 'drawn once');
  seen.render.onClose();
  seen.render.onSelect('rec:n1', panel, {});                 // opened again after closing: drawn fresh
  for (let i = 0; i < 5 && recorded.length < 2; i++) await tick();
  eq(recorded.length, 2, 'drawn again after a close');
});
console.log('\nLO: the final review\'s leftovers (1 Dec 2026)');
atest('LO1: a setup that fails to load from Scopes shows the error in the pop-up, not an alert over a blank box', async () => {
  const err = Object.assign(new Error('OWNER_REQUIRED'), { __reject: true });
  let alerts = 0;
  const { sb, seen } = loadWith({ pr_office_projects: SU_PROJ, wr_office_folders: [{ work_folder_id: 'F1', name: 'Main', is_main: true, enabled: false, has_boq: true }],
    wr_counts: {}, wr_setup: err }, { currentUserRole: 'owner', alert: () => { alerts++; } });
  await sb.WorkReadinessScreen.render(suHost());
  const panel = { dataset: { svId: 'setup' }, isConnected: true, innerHTML: '', querySelector: () => null };
  seen.render.onSelect('setup', panel, {});
  ok(/Loading/.test(panel.innerHTML), 'a Loading line while it reads: ' + panel.innerHTML);
  for (let i = 0; i < 10 && !seen.errors.length; i++) await tick();
  eq(seen.errors, [sb.WR.errorMessage(err)], 'the error, in the pop-up');
  eq(alerts, 0, 'no alert');
});
atest('LO1b: Setup › Projects still alerts as before when the setup fails to load', async () => {
  const err = Object.assign(new Error('OWNER_REQUIRED'), { __reject: true });
  let alerts = 0;
  const { WR } = loadWith({ wr_setup: err }, { alert: () => { alerts++; } });
  await WR.openSetupPage({ work_folder_id: 'F1', name: 'Main' }, { panel: {} });
  eq(alerts, 1, 'alert');
});
atest('LO2: the scope pop-up\'s "Not started yet…" form says "1 unbought item goes"', async () => {
  const view = X4_VIEW();
  const detail = { card: { sub_item_id: 'a', label: 'A', state: 'started', teams: [], positions: [] }, history: [],
    items: [{ line_id: 'l1', description: 'Cement', unit: 'bag', still_to_buy: 3, state: 'now' }] };
  const { sb, seen } = loadWith(Object.assign({}, ONE_FOLDER, { wr_scopes_view: view, wr_counts: {}, wr_scope_detail: detail }));
  await sb.WorkReadinessScreen.render(fakeHost());
  let back;
  const panel = { dataset: { svId: '1' }, isConnected: true, innerHTML: '',
    querySelector: (s) => s === '[data-wr-back]' ? { addEventListener: (k, f) => { back = f; } } : null };
  seen.render.onSelect('s:a', panel, {});
  for (let i = 0; i < 10 && !back; i++) await tick();
  back();
  eq(seen.form.sub, '1 unbought item goes on hold again. Bought items stay bought.', 'singular');
});
atest('LO3: the Bought early tab shows how many', async () => {
  const view = X4_VIEW(); view.bought_early_allowed = true;
  const { sb, seen } = loadWith(Object.assign({}, ONE_FOLDER, { wr_scopes_view: view, wr_counts: {},
    wr_bought_early: [{ id: 'e1', scope_label: 'B' }, { id: 'e2', scope_label: 'X' }] }));
  await sb.WorkReadinessScreen.render(fakeHost());
  eq(seen.render.tabs.find(t => t.id === 'early').count, 2, 'count on the Scopes tab');
  seen.render.onTab('early');
  for (let i = 0; i < 10; i++) await tick();
  eq(seen.render.tabs.find(t => t.id === 'early').count, 2, 'count on the Bought early tab itself');
});
test('LO4: the Shopping list is ordered like Purchasing\'s: earliest open weekly cutoff first, no batch last', () => {
  const { WR } = loadWith({});
  const P = (cut, still) => ({ cutoff_at: cut, still_to_buy: still });
  const lines = [
    { line_id: 'a', portions: [P('2026-12-05T10:00:00Z', 2)] },
    { line_id: 'b', portions: [] },
    { line_id: 'c', portions: [P('2026-12-02T10:00:00Z', 1)] },
    { line_id: 'd', portions: [P('2026-12-01T10:00:00Z', 0), P('2026-12-08T10:00:00Z', 4)] },
    { line_id: 'e', portions: [P('2026-12-02T10:00:00Z', 3)] }];
  eq(WR.page.shopOrder(lines).map(l => l.line_id), ['c', 'e', 'a', 'd', 'b'], 'order (ties keep the server\'s order)');
});
atest('LO4b: the Shopping list tab draws its rows in that order', async () => {
  const lines = [
    { line_id: 'late', work_id: 'F', kind: 'material', description: 'Late', unit: 'pcs', still_to_buy: 1, portions: [{ cutoff_at: '2026-12-09T10:00:00Z', still_to_buy: 1 }], scope: { state: 'now', why: 'started' } },
    { line_id: 'soon', work_id: 'F', kind: 'material', description: 'Soon', unit: 'pcs', still_to_buy: 1, portions: [{ cutoff_at: '2026-12-02T10:00:00Z', still_to_buy: 1 }], scope: { state: 'now', why: 'started' } }];
  const PA = { me: async () => ({ canBuy: true }), recordIn: () => {} };
  const { sb, seen } = loadWith(Object.assign({}, ONE_FOLDER, { wr_scopes_view: SH_VIEW(), wr_counts: {}, wr_bought_early: [], pur_shopping_list: lines }), { PurchasingAdmin: PA });
  await sb.WorkReadinessScreen.render(fakeHost());
  const el = await openShop(seen);
  ok(el.innerHTML.indexOf('data-wr-record="soon"') < el.innerHTML.indexOf('data-wr-record="late"'), 'soonest first');
});
test('LO5: one title rule for cost items (WR.page.costItemTitle), used by the table and the pop-up', () => {
  const { WR } = loadWith({});
  eq(WR.page.costItemTitle({ division_no: 'II', label: 'Arch' }), 'II · Arch', 'with a division');
  eq(WR.page.costItemTitle({ label: '' }), 'Cost item', 'no label');
  const src = read(path.join(JS_DIR, 'work-readiness-screen.js'));
  ok(/WR\.page\.costItemTitle\(/.test(src) && !/function groupTitle\(/.test(src), 'the screen uses it');
});
console.log('\nST: the setup steps in the video\'s layout (1 Dec 2026)');
const ST_SETUP = () => ({ enabled: false, folder: { id: 'F', name: 'Main', is_main: true }, teams: [{ id: 't1', name: 'Team Mario' }], positions: ['Carpenter'], contracts: [],
  scopes: [{ sub_item_id: 'a', label: 'A', cost_item_id: 'c1', cost_label: 'Arch', division_no: 'II', started: true, open_items: 0, teams: [], positions: [] },
           { sub_item_id: 'b', label: 'B', cost_item_id: 'c1', cost_label: 'Arch', division_no: 'II', started: false, open_items: 2, teams: [], positions: [] },
           { sub_item_id: 'x', label: 'X', cost_item_id: 'c2', cost_label: 'Elec', division_no: 'III', started: false, open_items: 1, teams: [], positions: [] }] });
async function setupAt(step, answers) {
  const { sb, seen } = loadWith(Object.assign({ wr_setup: ST_SETUP(), wr_setup_preview: { now: 3, hold: 2, needs: 1 } }, answers || {}), { currentUserRole: 'owner' });
  await sb.WR.openSetupPage({ work_folder_id: 'F', name: 'Main', is_main: true }, { panel: {}, label: 'Proj · Main Contract' });
  seen.body.contains = () => true;
  const press = (attr) => seen.body.on.click({ target: { closest: () => ({ dataset: {}, hasAttribute: (n) => n === attr }) } });
  for (let i = 1; i < step; i++) press('data-wr-next');
  for (let i = 0; i < 10; i++) await tick();
  return { sb, seen, html: seen.body.innerHTML };
}
atest('ST1: the head, the step bar and step 1\'s cards, one per cost item', async () => {
  const { seen, html } = await setupAt(1);
  eq(seen.pageOpts.kicker, 'Setup · Owner accounts', 'kicker');
  eq(seen.pageOpts.title, 'Proj · Main Contract', 'the project label');
  ok(/<ol class="wrs-steps">/.test(html), 'step bar');
  const cur = (html.match(/<li[^>]*aria-current="step"[^>]*>[\s\S]*?<\/li>/) || [''])[0];
  ok(/>1</.test(cur) && /Scopes from the BOQ/.test(cur), 'step 1 is current: ' + cur);
  ok(/The scopes, from the BOQ/.test(html) && /In BOQ order\. Read only: nothing here changes the BOQ\./.test(html), 'title + sub');
  eq((html.match(/class="wrs-setup-card"/g) || []).length, 2, 'one card per cost item');
  ok(/>Arch</.test(html) && />Elec</.test(html), 'card titles');
});
atest('ST2: step 3 has the same cards with a tick box per scope; finished steps show ✓; a started scope stays locked', async () => {
  const { html } = await setupAt(3);
  eq((html.match(/class="wrs-setup-card"/g) || []).length, 2, 'cards');
  const done = (html.match(/<li[^>]*>[\s\S]*?<\/li>/g) || []).slice(0, 2);
  ok(done.length === 2 && done.every(li => /✓/.test(li)), 'steps 1 and 2 ticked: ' + done.join(' | '));
  ok(/Which scopes already started\?/.test(html), 'title');
  ok(/data-wr-start="a" checked disabled>/.test(html) && /Switch it back on the Scopes screen\./.test(html), 'locked started scope');
  ok(/data-wr-start="b">/.test(html), 'a scope not started stays free');
});
atest('ST3: the footer: Cancel on the left, Back and Next on the right', async () => {
  const { html } = await setupAt(2);
  ok(/<div class="wrs-setup-foot"><button[^>]*data-wr-cancel[^>]*>Cancel<\/button><div class="wrs-setup-foot-right">/.test(html), 'Cancel alone on the left');
  const right = html.slice(html.indexOf('wrs-setup-foot-right'));
  ok(/data-wr-back/.test(right) && /data-wr-next/.test(right), 'Back and Next on the right');
});
atest('ST4: step 4 shows the preview as three tiles', async () => {
  const { html } = await setupAt(4);
  ok(/class="wrs-setup-tiles"/.test(html), 'tiles');
  ok(/>3<[\s\S]*can be bought now/.test(html) && />2<[\s\S]*will be on hold/.test(html) && />1<[\s\S]*need a scope/.test(html), html.slice(html.indexOf('wrs-setup-tiles'), html.indexOf('wrs-setup-tiles') + 600));
  ok(/data-wr-apply/.test(html) && />Turn on</.test(html), 'Turn on');
});
atest('ST5: Setup › Projects shows the project label in the head (Main Contract and Additional Works)', async () => {
  const slot = { hidden: false, children: { length: 1 }, classList: { contains: () => true } };
  const host = { innerHTML: '', hidden: false, parentElement: slot };
  const { sb, seen } = loadWith({ wr_office_folders: [{ work_folder_id: 'F', name: 'Main', is_main: true, has_boq: true, enabled: true, now: 0, hold: 0, needs: 0 },
                                                      { work_folder_id: 'K', name: 'Kitchen', is_main: false, has_boq: true, enabled: true, now: 0, hold: 0, needs: 0 }],
    wr_setup: ST_SETUP() }, { currentUserRole: 'owner' });
  sb.document = { getElementById: () => host };
  const sec = sb.WR.setupSection({ folder_id: 'P', name: 'Proj' }, { panel: {} });
  await sec.mount();
  sec.onClick({ closest: (s) => s === '[data-wr-edit]' ? { dataset: { wrEdit: 'F' }, disabled: false } : null });
  for (let i = 0; i < 10 && !seen.pageOpts; i++) await tick();
  eq(seen.pageOpts.title, 'Proj · Main Contract', 'main');
  seen.pageOpts = null;
  sec.onClick({ closest: (s) => s === '[data-wr-edit]' ? { dataset: { wrEdit: 'K' }, disabled: false } : null });
  for (let i = 0; i < 10 && !seen.pageOpts; i++) await tick();
  eq(seen.pageOpts.title, 'Proj · Kitchen', 'Additional Works');
});
atest('NB1: step 1 numbers each cost item (1, 2…) and each scope (1.1, 1.2…) in BOQ order; counts are quiet', async () => {
  const { html } = await setupAt(1);
  ok(/<span class="wrs-setup-num">1<\/span>Arch/.test(html) && /<span class="wrs-setup-num">2<\/span>Elec/.test(html), 'cost items numbered');
  ok(html.indexOf('>1.1<') < html.indexOf('>1.2<') && html.indexOf('>1.2<') < html.indexOf('>2.1<'), 'scopes numbered in order');
  ok(/<span class="wrs-setup-idx">1\.1<\/span>A</.test(html) && /<span class="wrs-setup-idx">2\.1<\/span>X</.test(html), 'number before the name');
  ok(/<strong class="wrs-setup-n is-some">2 items<\/strong>/.test(html) && /<strong class="wrs-setup-n is-some">1 item<\/strong>/.test(html), 'requested items stand out');
  ok(/<span class="wrs-setup-n is-none"[^>]*>–<\/span>/.test(html) && !/open item/.test(html), 'none is a light dash');
});
atest('NB2: a scope with no name says so', async () => {
  const s = ST_SETUP(); s.scopes[1].label = '  ';
  const { html } = await setupAt(1, { wr_setup: s });
  ok(/<span class="wrs-setup-idx">1\.2<\/span><span class="wrs-setup-noname">\(no name in the BOQ\)<\/span>/.test(html), html.slice(html.indexOf('1.2') - 40, html.indexOf('1.2') + 120));
});
atest('NB3: one summary line: cost items, scopes and items requested (singular, plural, none)', async () => {
  let { html } = await setupAt(1);
  ok(/<p class="wrs-setup-sum">2 cost items · 3 scopes · 3 items requested<\/p>/.test(html), 'plural');
  const one = ST_SETUP(); one.scopes = [Object.assign({}, one.scopes[2])];
  ({ html } = await setupAt(1, { wr_setup: one }));
  ok(/1 cost item · 1 scope · 1 item requested/.test(html), 'singular');
  const none = ST_SETUP(); none.scopes.forEach(x => { x.open_items = 0; });
  ({ html } = await setupAt(1, { wr_setup: none }));
  ok(/2 cost items · 3 scopes · nothing requested yet/.test(html), 'none');
});
atest('NB4: step 3 uses the same numbers and quiet counts beside the tick boxes; step 2 numbers its rows', async () => {
  const three = (await setupAt(3)).html;
  ok(/data-wr-start="b"> <span class="wrs-setup-idx">1\.2<\/span>B/.test(three), 'tick box, number, name');
  ok(/<span class="wrs-setup-num">2<\/span>Elec/.test(three) && /wrs-setup-sum/.test(three), 'numbered cards + summary');
  const two = (await setupAt(2)).html;
  ok(/<span class="wrs-setup-idx">1\.1<\/span>A/.test(two) && /<span class="wrs-setup-idx">2\.1<\/span>X/.test(two), 'step 2 rows numbered');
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
test('X7b: every file the video-layout Scopes page changed is cache-busted on or after 1 Dec 2026', () => {
  const html = read(path.join(ROOT, 'admin.html'));
  for (const f of ['css/purchasing-admin.css', 'css/requests-admin.css', 'css/split-view.css', 'js/split-view.js', 'js/purchasing-admin-record.js',
                   'js/work-readiness.js', 'js/work-readiness-page.js', 'js/work-readiness-screen.js', 'js/work-readiness-setup.js']) {
    const vs = [...html.matchAll(new RegExp(f.replace(/[.]/g, '\\.') + '\\?v=(\\d{8}[a-z]?)', 'g'))].map(m => m[1]);
    ok(vs.length === 1, f + ': ' + vs.length + ' tags');
    ok(vs[0] >= '20261201a', f + ' still at ' + vs[0]);
  }
});
// Materials Quotation (0127): a scope's pop-up opens Materials Quotation on that scope.
async function scopePopUp(items, withMq) {
  const detail = { card: { sub_item_id: 'b', label: 'Ceiling Works', state: 'not_started', teams: [], positions: [], pct: 40 }, history: [], items };
  const { sb, seen } = loadWith(Object.assign({}, ONE_FOLDER, { wr_scopes_view: X4_VIEW(), wr_counts: { needs_scope: 0 }, wr_scope_detail: detail }));
  const SVo = sb.SplitView, RAo = sb.RequestsAdmin;
  SVo.lbtn = (label, attrs) => '<button ' + (attrs || '') + '>' + label + '</button>';
  SVo.panelHtml = (p) => { seen.panel = p; return ''; };
  RAo.state = {}; RAo.views = withMq ? { reqQuotation: () => {} } : {};
  sb.switchView = (v) => { seen.switched = v; };
  let closed = 0; SVo.closePop = () => { closed++; };
  const cmp = { handlers: {}, addEventListener(k, f) { this.handlers[k] = f; } };
  await sb.WorkReadinessScreen.render(fakeHost());
  seen.render.onSelect('s:b', { dataset: { svId: '1' }, isConnected: true, innerHTML: '', querySelector: (s) => s === '[data-wr-compare]' ? cmp : null }, {});
  for (let i = 0; i < 8 && !seen.panel; i++) await tick();
  return { seen, RAo, cmp, closed: () => closed };
}
atest('MQ1: Compare prices on a scope with items opens Materials Quotation on that scope (no price, no mq_ call)', async () => {
  const { seen, RAo, cmp, closed } = await scopePopUp([{ line_id: 'l1', description: 'Cement', unit: 'bag', still_to_buy: 3, state: 'hold' }], true);
  ok(/data-wr-compare/.test(seen.panel.actions) && /Compare prices/.test(seen.panel.actions), seen.panel.actions);
  cmp.handlers.click();
  eq(RAo.state.mqScope, { work_id: 'F', sub_item_id: 'b', label: 'Ceiling Works' }, 'hand-off');
  eq(seen.switched, 'reqQuotation', 'opens the screen');
  ok(closed() >= 1, 'closes the scope pop-up first');
  ok(!/\bmq_[a-z_]+/.test(read(path.join(JS_DIR, 'work-readiness-screen.js'))), 'work-readiness-screen.js names no mq_ function');
});
atest('MQ2: no Compare prices for a scope with no items, or before Materials Quotation is loaded', async () => {
  const a = await scopePopUp([], true);
  ok(!/Compare prices/.test(a.seen.panel.actions || ''), 'no items');
  const b = await scopePopUp([{ line_id: 'l1', description: 'Cement', unit: 'bag', still_to_buy: 3, state: 'hold' }], false);
  ok(!/Compare prices/.test(b.seen.panel.actions || ''), 'module not loaded');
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
