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

Promise.all(pending).then(() => {
  console.log('\n──────────────────────────────────────');
  console.log(passed + ' passed, ' + failed + ' failed');
  if (failed) {
    console.log('\nFAILED:');
    failures.forEach(f => console.log('  ✗ ' + f));
    process.exit(1);
  }
});
