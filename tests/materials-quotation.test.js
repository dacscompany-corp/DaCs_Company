// ════════════════════════════════════════════════════════════════════
// MATERIALS QUOTATION (0127) — browser tests:  node tests/materials-quotation.test.js
//
// Zero dependencies. Loads the REAL js/materials-quotation-core.js (pure) and,
// in later sections, js/materials-quotation.js in a vm sandbox with stub
// RequestsAdmin / SplitView / WR. Every on-screen word checked here comes from
// spec §13 (docs/superpowers/specs/2026-11-26-materials-quotation-design.md).
// ════════════════════════════════════════════════════════════════════
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');

let passed = 0, failed = 0;
const failures = [];
const pending = [];
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function atest(name, fn) {
  pending.push(Promise.resolve().then(fn).then(() => { passed++; console.log('  ok  ' + name); },
    (e) => { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }));
}
function assert(c, m) { if (!c) throw new Error(m); }
function eq(a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || 'not equal') + ': ' + JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

const C = require(path.join(ROOT, 'js/materials-quotation-core.js'));
const WORDS = { needsScope: 'Needs a scope', pickScope: 'Pick a scope', gone: 'Scope no longer in the BOQ', canBuy: 'Can buy now', onHold: 'On hold' };

// A line as mq_list returns it.
function mkLine(o = {}) {
  return Object.assign({
    line_id: 'l1', request_id: 'r1', kind: 'material', description: 'Cement', spec: '', unit: 'bag', catalog_item_id: 'i1',
    item: { name: 'Cement', spec: 'Portland, 40 kg', unit: 'bag' }, units_differ: false,
    project_id: 'p1', project_name: 'Sample Residence', work_id: 'p1', work_name: 'Main Contract', requester_name: 'Mario Santos',
    still_to_buy: 20, scope: { state: 'now', why: 'off', sub_item_id: null, scope_name: null }, in_warehouse: 0, in_warehouse_unit: 'bag',
    top: [{ supplier_id: 's1', name: 'Wilcon', branch: 'Malolos', contact: '0917', unit_price: 258, price_date: '2026-11-24', brand: '', supplier_text: 'Cement 40kg', added_by_name: 'Ana Reyes' },
          { supplier_id: 's2', name: 'CW Home', branch: '', contact: '', unit_price: 262, price_date: '2026-11-20', brand: '', supplier_text: '', added_by_name: 'Ana Reyes' }],
    more: 0, pick: null,
  }, o);
}

console.log('\nA. Pure half (MaterialsQuotationCore)');
test('A1 manilaToday and isOld (60 days)', () => {
  eq(C.manilaToday(new Date('2026-11-25T16:30:00Z')), '2026-11-26');
  eq(C.manilaToday(new Date('2026-11-25T15:59:00Z')), '2026-11-25');
  eq(C.OLD_DAYS, 60);
  eq(C.isOld('2026-09-26', '2026-11-26'), true);
  eq(C.isOld('2026-09-27', '2026-11-26'), false);
  eq(C.isOld(null, '2026-11-26'), false);
});
test('A2 parsePrice', () => {
  eq(C.parsePrice('₱1,450.00'), 1450);
  eq(C.parsePrice('P 145'), 145);
  eq(C.parsePrice('PHP145.5'), 145.5);
  eq(C.parsePrice('145-'), 145);
  eq(C.parsePrice(' 12.345 '), 12.35);
  eq(C.parsePrice(258), 258);
  for (const bad of ['abc', '0', '', null, '-5', '1.2.3']) eq(C.parsePrice(bad), null, 'bad ' + bad);
});
test('A3 csvToRows: quotes, CRLF, BOM', () => {
  eq(C.csvToRows('a,"b,""c"""\r\n1,2'), [['a', 'b,"c"'], ['1', '2']]);
  eq(C.csvToRows('﻿Item,Price\nCement,265\n'), [['Item', 'Price'], ['Cement', '265']]);
});
test('A4 rowsFromSheet skips blank items', () => {
  const rows = [['Wilcon price list, Nov'], ['Item', 'Unit', 'Price'], ['Cement Portland 40kg', 'bag', '₱265.00'], ['', 'bag', '10'], ['Sand', 'cu.m', 'call']];
  const out = C.rowsFromSheet(rows, { item: 0, unit: 1, price: 2, firstRow: 2 });
  eq(out.map(r => [r.row, r.supplier_text, r.unit_text, r.price_text, r.price]),
     [[3, 'Cement Portland 40kg', 'bag', '₱265.00', 265], [5, 'Sand', 'cu.m', 'call', null]]);
  eq(C.rowsFromSheet([['Cement', '265']], { item: 0, unit: null, price: 1, firstRow: 0 })[0].unit_text, '');
});
test('A5 suggestItems: closest active item of the same kind', () => {
  const items = [
    { id: 'a', kind: 'material', name: 'PVC pipe', spec: '1/2 in, 3 m', unit: 'piece', active: true, aliases: [] },
    { id: 'b', kind: 'material', name: 'Cement', spec: 'Portland, 40 kg', unit: 'bag', active: true, aliases: [] },
    { id: 'c', kind: 'tool', name: 'PVC pipe cutter', spec: '1/2 in', unit: 'piece', active: true, aliases: [] },
    { id: 'd', kind: 'material', name: 'PVC pipe', spec: '1/2 in, 3 m', unit: 'piece', active: false, aliases: [] },
  ];
  const s = C.suggestItems('PVC pipe 1/2" x 3m (Neltex)', items, 'material');
  eq(s[0].item.id, 'a');
  assert(!s.some(x => x.item.kind === 'tool' || !x.item.active), 'never a tool or an inactive item');
  assert(s.every(x => x.score > 0.3) && s.length <= 3, JSON.stringify(s));
  eq(C.suggestItems('Cement Portland 40kg', items, 'material')[0].item.id, 'b');
  eq(C.suggestItems('zzz', items, 'material'), []);
});
test('A6 priceWarning and unitWarning (spec §13.3)', () => {
  eq(C.priceWarning(null, 145), 'Enter a price.');
  eq(C.priceWarning(1450, 145), 'Check this price: over 3× the cheapest now (₱145.00).');
  eq(C.priceWarning(40, 145), 'Check this price: under a third of the cheapest now (₱145.00).');
  eq(C.priceWarning(150, 145), '');
  eq(C.priceWarning(150, null), '');
  eq(C.unitWarning('Bag ', { unit: 'bag' }), '');
  eq(C.unitWarning('', { unit: 'bag' }), '');
  eq(C.unitWarning('box', { unit: 'piece' }), 'The supplier sells per box; this item is per piece. Type the price per piece, or pick another item.');
});
test('A7 supplierLabel', () => {
  eq(C.supplierLabel({ name: 'Wilcon', branch: 'Malolos' }), 'Wilcon – Malolos');
  eq(C.supplierLabel({ name: 'CW Home', branch: '' }), 'CW Home');
});
test('A8 effectivePick: saved, cheapest, falls back when the pick has no price', () => {
  eq(C.effectivePick(mkLine({ top: [] })), null);
  const cheap = C.effectivePick(mkLine());
  eq([cheap.supplier_id, cheap.unit_price, cheap.saved, cheap.fellBack], ['s1', 258, false, false]);
  const saved = C.effectivePick(mkLine({ pick: { supplier_id: 's2', name: 'CW Home', branch: '', contact: '', picked_by_name: 'Ben', pick_price: 262 } }));
  eq([saved.supplier_id, saved.unit_price, saved.saved, saved.fellBack, saved.picked_by_name, saved.price_date], ['s2', 262, true, false, 'Ben', '2026-11-20']);
  const fell = C.effectivePick(mkLine({ pick: { supplier_id: 's9', name: 'Gone', branch: '', contact: '', picked_by_name: 'Ben', pick_price: null } }));
  eq([fell.supplier_id, fell.saved, fell.fellBack], ['s1', false, true]);
});
test('A9 nextStepText: the five "What to do now" lines (spec §13.2)', () => {
  eq(C.nextStepText(mkLine({ pick: { supplier_id: 's2', name: 'Bayanihan Hardware', branch: '', pick_price: 262 } })),
     'Bayanihan Hardware is picked. Pick another below if it\'s better.');
  eq(C.nextStepText(mkLine()), 'Pick where to buy it. Until someone picks, the cheapest (Wilcon – Malolos) goes on the buy list.');
  eq(C.nextStepText(mkLine({ pick: { supplier_id: 's9', name: 'CW Home', branch: '', pick_price: null } })),
     'Your pick (CW Home) has no price now, so the cheapest (Wilcon – Malolos) is used. Pick again below.');
  eq(C.nextStepText(mkLine({ top: [] })), 'No supplier has a price for it yet. Canvass one, then add the price.');
  eq(C.nextStepText(mkLine({ item: null, catalog_item_id: null, top: [] })), 'A worker typed this. Match it to a catalogue item to see its prices.');
});
test('A10 buyList groups by supplier, sums, skips units that differ', () => {
  const a = mkLine({ line_id: 'a', project_name: 'Sample Residence' });
  const b = mkLine({ line_id: 'b', project_name: 'Sample Clinic', still_to_buy: 10 });
  const c = mkLine({ line_id: 'c', units_differ: true, unit: 'pcs', still_to_buy: 5 });
  const d = mkLine({ line_id: 'd', item: null, catalog_item_id: null, top: [] });
  const e = mkLine({ line_id: 'e', top: [] });
  const out = C.buyList([a, b, c, d, e], '2026-12-01');
  eq(out.suppliers.length, 1);
  const s = out.suppliers[0];
  eq([s.supplier_id, s.name, s.branch, s.contact, s.count], ['s1', 'Wilcon', 'Malolos', '0917', 3]);
  eq(s.rows.map(r => [r.line_id, r.qty, r.amount]), [['b', 10, 2580], ['a', 20, 5160], ['c', 5, null]]);
  eq(s.rows[0].label, 'Cement · Portland, 40 kg (bag)');
  eq([s.subtotal, out.total], [7740, 7740]);
  eq([out.notMatched, out.noPrices], [1, 1]);
  eq(s.rows[0].saved, false);
});
test('A11 buyList moves on-hold lines to hold (pick kept)', () => {
  const held = mkLine({ line_id: 'h', scope: { state: 'hold', why: 'not_started', sub_item_id: 's-wall', scope_name: 'Wall Works' },
                        pick: { supplier_id: 's2', name: 'CW Home', branch: '', contact: '', picked_by_name: 'Ana', pick_price: 262 } });
  const typed = mkLine({ line_id: 't', item: null, catalog_item_id: null, top: [], description: 'semento',
                         scope: { state: 'hold', why: 'needs_scope', sub_item_id: null, scope_name: null } });
  const out = C.buyList([held, typed, mkLine({ line_id: 'n' })], '2026-12-01');
  eq(out.suppliers.map(s => s.rows.map(r => r.line_id)), [['n']]);
  eq(out.hold.map(h => [h.line_id, h.label, h.qty, h.pick_name]), [['h', 'Cement · Portland, 40 kg (bag)', 20, 'CW Home'], ['t', '"semento"', 20, null]]);
  eq([out.notMatched, out.noPrices], [0, 0], 'held lines are not counted as missing');
});
test('A12 buyList marks old prices', () => {
  const out = C.buyList([mkLine({ top: [Object.assign({}, mkLine().top[0], { price_date: '2026-09-01' })] })], '2026-12-01');
  eq(out.suppliers[0].rows[0].old, true);
});
test('A13 holdSummary', () => {
  const h = (why, name) => ({ scope: { state: 'hold', why, scope_name: name } });
  eq(C.holdSummary([h('not_started', 'Wall Works'), h('needs_scope'), h('not_started', 'Wall Works')], WORDS), 'Wall Works 2 · Needs a scope 1');
  eq(C.holdSummary([h('gone', 'Old'), h('pick_scope')], WORDS), 'Pick a scope 1 · Scope no longer in the BOQ 1');
  eq(C.holdSummary([], WORDS), '');
});
test('A14 errorText: one plain sentence per refusal (spec §13.6)', () => {
  eq(C.errorText({ message: 'ERROR: NO_PRICE (P0001)' }), 'This supplier has no current price for this item. Pick another supplier.');
  eq(C.errorText(new Error('OFFICE_ONLY')), 'Only office accounts can use Materials Quotation.');
  eq(C.errorText({ message: 'network down' }), 'Something went wrong: network down');
  const codes = ['OFFICE_ONLY', 'NOT_FOUND', 'BAD_SUPPLIER', 'SUPPLIER_INACTIVE', 'BAD_DATE', 'BAD_SOURCE', 'NO_LINES', 'TOO_MANY_LINES',
    'BAD_ITEM', 'BAD_PRICE', 'BAD_FILE', 'REASON_REQUIRED', 'NOT_ALLOWED', 'ALREADY_VOID', 'NO_PRICE', 'BAD_NAME', 'BAD_OPERATION'];
  const spec = read('docs/superpowers/specs/2026-11-26-materials-quotation-design.md');
  for (const c of codes) {
    const t = C.errorText({ message: c });
    assert(t && !t.includes(c) && !t.startsWith('Something went wrong:'), c + ' has its own sentence');
    assert(spec.includes('`' + c + '`') && spec.includes(t), c + ': sentence matches spec §13.6');
  }
});

// ════ B. The screen (js/materials-quotation.js) ═══════════════════════
const vm = require('vm');
const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const daysAgo = (n) => { const t = Date.UTC(...C.manilaToday().split('-').map((x, i) => i === 1 ? +x - 1 : +x)) - n * 86400000;
  const d = new Date(t); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'); };
const tick = () => new Promise(r => setTimeout(r, 0));
const ticks = async (n = 8) => { for (let i = 0; i < n; i++) await tick(); };

// A fake element: querySelector(All) answer from a map of selector → elements; clicks are stored.
function fakeEl(map) {
  const el = { innerHTML: '', dataset: {}, isConnected: true, handlers: {}, addEventListener(k, f) { this.handlers[k] = f; }, removeEventListener() {},
    children: [], appendChild(c) { this.children.push(c); return c; }, cls: [],
    querySelectorAll: (s) => (map && map[s]) || [], querySelector: (s) => ((map && map[s]) || [])[0] || null };
  el.classList = { add: (c) => el.cls.push(c), toggle() {}, remove: (c) => { el.cls = el.cls.filter(x => x !== c); }, contains: (c) => el.cls.includes(c) };
  return el;
}
function fakeBtn(dataset, value) {
  return { dataset: dataset || {}, value: value === undefined ? '' : value, checked: false, disabled: false, handlers: {},
    addEventListener(k, f) { this.handlers[k] = f; }, getAttribute: () => null };
}

// Loads the real split-view.js, work-readiness.js, the core and the screen into one sandbox.
function loadScreen(answers, opts = {}) {
  const seen = { renders: [], fills: [], toasts: [], errors: [], calls: [], args: {}, opened: [], picks: [], modal: null, pages: [], forms: [] };
  const sb = { console, Promise, setTimeout, clearTimeout, Date, Math, JSON, Intl };
  sb.window = sb; sb.globalThis = sb;
  sb.document = { getElementById: () => null, createElement: () => fakeEl(), body: fakeEl() };
  vm.createContext(sb);
  vm.runInContext(read('js/split-view.js'), sb, { filename: 'split-view.js' });
  const SV = sb.SplitView;
  Object.assign(SV, {
    render: (host, cfg) => { seen.renders.push(cfg); seen.cfg = cfg; },
    fill: (panel, html) => { panel.innerHTML = html; seen.fills.push(html); },
    toast: (t) => seen.toasts.push(t), error: (where, msg) => { seen.errors.push(msg); }, closePop: () => {}, open: (k, id) => seen.opened.push([k, id]),
    page: (panel, p) => { seen.pages.push(p); const body = fakeEl(); seen.pageBody = body; panel.innerHTML = ''; return body; },
    form: (panel, o) => { seen.forms.push(o); panel.innerHTML = o.body; return { close() {} }; },
  });
  sb.RequestsAdmin = {
    esc, state: {}, views: {}, icons: () => {}, fail: (host, e) => seen.errors.push(String(e && e.message || e)),
    formatQty: (n) => String(Number(n)), formatDay: (d) => 'day ' + d, cutoffLabel: (iso) => 'cut ' + iso,
    itemLabel: (it) => it.name + (it.spec ? ' · ' + it.spec : '') + ' (' + it.unit + ')',
    openRequest: (id) => seen.opened.push(['request', id]),
    errorMessage: (e) => 'RA: ' + ((e && e.message) || e),
    modal: (o) => { seen.modal = o; },
    rpc: async (name, args) => {
      seen.calls.push(name);
      (seen.args[name] = seen.args[name] || []).push(args);
      const a = answers[name];
      if (a instanceof Error) throw a;
      return typeof a === 'function' ? a(args) : a;
    },
  };
  sb.switchView = (v) => seen.opened.push(['view', v]);
  vm.runInContext(read('js/work-readiness.js'), sb, { filename: 'work-readiness.js' });
  sb.WR.pickScope = async (lineId) => { seen.picks.push(lineId); return { state: 'now' }; };
  vm.runInContext(read('js/materials-quotation-core.js'), sb, { filename: 'materials-quotation-core.js' });
  vm.runInContext(read('js/materials-quotation.js'), sb, { filename: 'materials-quotation.js' });
  Object.assign(sb, opts.extra || {});
  return { sb, seen, RA: sb.RequestsAdmin };
}
const recent = (o) => Object.assign({ supplier_id: 's1', name: 'Wilcon', branch: 'Malolos', contact: '0917', unit_price: 258, price_date: daysAgo(3), brand: '', supplier_text: 'Cement 40kg', added_by_name: 'Ana Reyes' }, o);
const SCOPE = { off: { state: 'now', why: 'off', sub_item_id: null, scope_name: null },
  started: { state: 'now', why: 'started', sub_item_id: 's-ceil', scope_name: 'Ceiling Works' },
  held: { state: 'hold', why: 'not_started', sub_item_id: 's-wall', scope_name: 'Wall Works' },
  needs: { state: 'hold', why: 'needs_scope', sub_item_id: null, scope_name: null } };
function screenLines() {
  return [
    mkLine({ line_id: 'cheap', top: [recent({ price_date: daysAgo(70) }), recent({ supplier_id: 's2', name: 'CW Home', branch: '', unit_price: 262 })], more: 1 }),
    mkLine({ line_id: 'picked', top: [recent(), recent({ supplier_id: 's2', name: 'CW Home', branch: '', unit_price: 262 })],
             pick: { supplier_id: 's2', name: 'CW Home', branch: '', contact: '', picked_by_name: 'Ana Reyes', picked_at: '2026-11-30T01:00:00Z', pick_price: 262 } }),
    mkLine({ line_id: 'typed', item: null, catalog_item_id: null, top: [], description: 'semento 40kg' }),
    mkLine({ line_id: 'units', units_differ: true, unit: 'pcs', top: [recent()] }),
    mkLine({ line_id: 'none', top: [], item: { name: 'Sand', spec: 'washed', unit: 'cu.m' }, unit: 'cu.m' }),
    mkLine({ line_id: 'stock', in_warehouse: 12, top: [recent()] }),
  ];
}
const groupOf = (cfg, title) => (cfg.groups || []).find(g => g.title === title);
const cardOf = (cfg, id) => (cfg.groups || []).reduce((a, g) => a.concat(g.rows || []), []).find(r => r.id === id);
const host = () => fakeEl();

console.log('\nB. The Items tab, the nav, Compare prices');
test('B1 wiring: nav module after Scopes, REQ_VIEWS, title, view div, script order', () => {
  const adminJs = read('js/admin.js'), html = read('admin.html');
  const nav = adminJs.slice(adminJs.indexOf("id: 'requests'"), adminJs.indexOf("view: 'reqBatches'"));
  assert(/\{ view: 'reqQuotation',\s*label: 'Materials Quotation',\s*icon: 'tags' \}/.test(nav), 'PRIMARY_NAV module');
  assert(nav.indexOf("'reqScopes'") < nav.indexOf("'reqQuotation'") && nav.indexOf("'reqQuotation'") < nav.indexOf("'reqPurchasing'"), 'between Scopes and Purchasing');
  assert(/const REQ_VIEWS\s*=\s*\[[^\]]*'reqQuotation'/.test(html), 'REQ_VIEWS');
  assert(/reqQuotation:\s*'Materials Quotation'/.test(html), 'title map');
  assert(/<div id="reqQuotationView" class="content-view" style="display: none;"><\/div>/.test(html), 'view div');
  const at = (f) => html.search(new RegExp('src="js/' + f.replace('.', '\\.') + '\\?v='));
  for (const f of ['work-readiness-screen.js', 'tools-admin.js', 'materials-quotation-core.js', 'materials-quotation.js']) assert(at(f) > 0, f + ' tag');
  assert(at('work-readiness-screen.js') < at('materials-quotation-core.js') && at('tools-admin.js') < at('materials-quotation-core.js') &&
         at('materials-quotation-core.js') < at('materials-quotation.js'), 'script order');
});
atest('B2 the frame: title, line, main button, help panel, tabs (spec §13.1)', async () => {
  const { seen, RA } = loadScreen({ pr_office_batches: [], mq_list: screenLines() });
  await RA.views.reqQuotation(host());
  const cfg = seen.cfg;
  eq([cfg.key, cfg.title, cfg.primary.label], ['reqQuotation', 'Materials Quotation', 'Add supplier prices']);
  eq(cfg.sub, 'Compare supplier prices for requested materials and tools. See the 3 cheapest for each item, pick where to buy, and print or download a buy list for each supplier.');
  eq(cfg.how.title, 'How Materials Quotation works');
  eq(cfg.how.rows.map(r => r[0]), ['Where prices come from', 'Which price counts', 'Can buy now · On hold', 'Picking a supplier', 'Picking items by hand', 'Old price', 'Not money']);
  eq(cfg.how.rows[6][1], 'Prices, picks and the buy list are estimates. Nothing is bought or paid until a purchase is recorded in Purchasing.');
  eq(cfg.tabs.map(t => t.label), ['Items', 'Buy list', 'Price lists']);
  eq(cfg.tab, 'items');
  eq(cfg.search.placeholder, 'Item, scope, project or supplier…');
});
atest('B3 cards and groups (spec §13.2)', async () => {
  const { seen, RA } = loadScreen({ pr_office_batches: [], mq_list: screenLines() });
  await RA.views.reqQuotation(host());
  const cfg = seen.cfg;
  eq(cfg.groups.map(g => g.title), ['Pick a supplier', 'Match to the catalogue first', 'No supplier prices yet']);
  assert(groupOf(cfg, 'Pick a supplier').meta.includes('Cheapest first. If nobody picks, the cheapest goes on the buy list.'), 'pick meta');
  assert(groupOf(cfg, 'Match to the catalogue first').meta.includes('A worker typed these. Their prices show once the office matches each one to a catalogue item.'), 'match meta');
  assert(groupOf(cfg, 'No supplier prices yet').meta.includes('No price list has these items yet. Canvass a supplier, then add the prices.'), 'none meta');
  const c = cardOf(cfg, 'cheap');
  eq([c.title, c.pill.text, c.right, c.nextLabel], ['Cement · Portland, 40 kg (bag)', 'No pick yet', '₱258.00 / bag', undefined], 'picks are on the card, no step button');
  eq(c.sub, 'Sample Residence · Main Contract · 20 bag still to buy · requested by Mario Santos');
  eq(c.meta, 'Cheapest: Wilcon – Malolos · 3 suppliers have a price');
  assert(c.chips.some(x => x.text === 'Old price'), 'Old price for a 70-day-old price');
  const p = cardOf(cfg, 'picked');
  eq([p.pill.text, p.meta, p.right], ['Picked', 'Buy from CW Home · picked by Ana Reyes', '₱262.00 / bag']);
  assert(!p.chips.some(x => x.text === 'Old price'), 'a recent price is not old');
  const t = cardOf(cfg, 'typed');
  eq([t.title, t.pill.text, t.meta, t.nextLabel], ['"semento 40kg"', 'Not matched', 'Typed by a worker. Match it to the catalogue to see prices.', 'Match…']);
  eq(cardOf(cfg, 'units').chips.map(x => x.text), ["Units don't match"]);
  const n = cardOf(cfg, 'none');
  eq([n.pill.text, n.meta, n.nextLabel], ['No prices', 'No supplier\'s price list has it yet.', 'Add prices…']);
  eq(cardOf(cfg, 'stock').chips.map(x => x.text), ['In warehouse']);
  eq(cfg.empty, 'Nothing still to buy here.');
});
atest('B11 a card lists its cheapest suppliers to pick from (Claude Design layout)', async () => {
  const lines = screenLines().concat([
    mkLine({ line_id: 'far', top: [recent(), recent({ supplier_id: 's2', name: 'CW Home', branch: '', unit_price: 262 }), recent({ supplier_id: 's3', name: 'Golden Rod', branch: '', unit_price: 270, brand: 'Holcim' })],
             pick: { supplier_id: 's4', name: 'Bayanihan Hardware', branch: '', contact: '', picked_by_name: 'Ben Cruz', picked_at: '2026-11-30T01:00:00Z', pick_price: 280 } })]);
  const { seen, RA } = loadScreen({ pr_office_batches: [], mq_list: lines });
  await RA.views.reqQuotation(host());
  const cheap = cardOf(seen.cfg, 'cheap').extra;
  eq((cheap.match(/data-mq-opt="/g) || []).length, 2, 'one choice per supplier with a price');
  assert(/class="mq-opt is-default"[^>]*aria-pressed="false"[^>]*data-mq-opt="s1"/.test(cheap), 'the cheapest is marked as the one used when nobody picks');
  assert(cheap.includes('>1<') && cheap.includes('Wilcon – Malolos') && cheap.includes('₱258.00') && cheap.includes('/ bag') && cheap.includes('added by Ana Reyes'), 'rank, supplier, price per unit, who added it');
  assert(cheap.includes('Old price'), 'a 70-day-old price says so');
  assert(/data-mq-more[^>]*>\+ 1 more supplier</.test(cheap), 'the rest are one press away');
  assert(cheap.includes('est. 20 bag × ₱258.00 = ₱5,160.00'), 'the estimate of the price in use');
  const picked = cardOf(seen.cfg, 'picked').extra;
  assert(/class="mq-opt is-on"[^>]*aria-pressed="true"[^>]*data-mq-opt="s2"/.test(picked) && !picked.includes('is-default'), 'the pick is on');
  const far = cardOf(seen.cfg, 'far').extra;
  eq((far.match(/data-mq-opt="/g) || []).length, 4, 'a pick below the 3 cheapest is still shown');
  assert(/is-on[^>]*data-mq-opt="s4"/.test(far) && far.includes('Bayanihan Hardware') && far.includes('₱280.00') && far.includes('picked by Ben Cruz'), 'with its own price');
  assert(far.includes('Holcim'), 'a brand shows');
  eq(cardOf(seen.cfg, 'units').extra.includes('est.'), false, 'no estimate when the units don\'t match');
  eq([cardOf(seen.cfg, 'typed').extra, cardOf(seen.cfg, 'none').extra], [undefined, undefined], 'nothing to pick yet');
});
atest('B12 pressing a supplier on a card picks it; the same one again does nothing; + more opens the item', async () => {
  const s = loadScreen({ pr_office_batches: [], mq_list: screenLines(), mq_pick: { line_id: 'cheap' } });
  await s.RA.views.reqQuotation(host());
  const root = fakeEl();
  s.seen.cfg.onToolbar(root);
  const press = async (dataset, sel) => { const b = fakeBtn(dataset); await root.handlers.click({ target: { closest: (q) => q === sel ? b : null } }); await ticks(); return b; };
  await press({ mqOpt: 's2', line: 'cheap' }, '[data-mq-opt]');
  eq(s.seen.args.mq_pick, [{ p_line: 'cheap', p_supplier: 's2' }]);
  eq(s.seen.toasts, ['Picked CW Home for Cement.']);
  await press({ mqOpt: 's2', line: 'picked' }, '[data-mq-opt]');
  eq(s.seen.args.mq_pick.length, 1, 'already picked: no call');
  await press({ line: 'cheap' }, '[data-mq-more]');
  assert(s.seen.opened.some(o => o[0] === 'reqQuotation' && o[1] === 'cheap'), 'opens the item\'s pop-up');
  const e = loadScreen({ pr_office_batches: [], mq_list: screenLines(), mq_pick: new Error('NO_PRICE') });
  await e.RA.views.reqQuotation(host());
  const r2 = fakeEl(); e.seen.cfg.onToolbar(r2);
  const b = fakeBtn({ mqOpt: 's2', line: 'cheap' });
  await r2.handlers.click({ target: { closest: (q) => q === '[data-mq-opt]' ? b : null } }); await ticks();
  assert(e.seen.toasts.includes('This supplier has no current price for this item. Pick another supplier.') && b.disabled === false, 'a plain sentence; the button works again');
});
atest('B4 the Can buy now · On hold · All switch: hidden without Work Readiness; the On hold view', async () => {
  const { seen, RA } = loadScreen({ pr_office_batches: [], mq_list: screenLines() });
  await RA.views.reqQuotation(host());
  assert(!/data-mq-mode/.test(seen.cfg.toolbar), 'no switch when no line is held or released by a scope');
  const lines = [mkLine({ line_id: 'now', scope: SCOPE.started, top: [recent()] }), mkLine({ line_id: 'held', scope: SCOPE.held, top: [recent()] }),
                 mkLine({ line_id: 'tag', scope: SCOPE.needs, top: [recent()] })];
  const s2 = loadScreen({ pr_office_batches: [], mq_list: lines });
  await s2.RA.views.reqQuotation(host());
  const tb = s2.seen.cfg.toolbar;
  assert(tb.includes('Can buy now · 1') && tb.includes('On hold · 2') && tb.includes('All · 3'), tb);
  eq(s2.seen.cfg.groups[0].rows.map(r => r.id), ['now'], 'opens on Can buy now');
  const btn = fakeBtn({ mqMode: 'hold' });
  s2.seen.cfg.onToolbar(fakeEl({ '[data-mq-mode]': [btn] }));
  btn.handlers.click();
  await ticks();
  const cfg = s2.seen.cfg;
  eq(cfg.groups[0].title, 'Compare now, buy when the scope starts');
  assert(cfg.groups[0].meta.includes('You can pick now. The item joins the buy list when its scope starts.'), 'hold meta');
  eq(cfg.groups[0].rows.map(r => r.id), ['held', 'tag']);
  eq(cfg.groups[0].rows.map(r => r.chips[0].text), ['On hold · Wall Works', 'Needs a scope'], 'WR.chip words');
  assert(cfg.groups[0].rows.every(r => r.tint), 'on-hold cards are tinted');
  eq(cfg.empty, 'Nothing is on hold here.');
});
async function openItem(lines, id, answers = {}) {
  const s = loadScreen(Object.assign({ pr_office_batches: [], mq_list: lines, mq_item_prices: [], mq_pick_history: [] }, answers));
  await s.RA.views.reqQuotation(host());
  const panel = fakeEl(); panel.dataset.svId = id;
  s.seen.cfg.onSelect(id, panel, {});
  await ticks();
  return Object.assign(s, { panel, html: () => panel.innerHTML });
}
const clickPanel = async (s, dataset) => {
  const btn = fakeBtn(dataset);
  await s.panel.onclick({ target: { closest: (sel) => sel === '[data-mq]' ? btn : null } });
  await ticks();
};
atest('B5 the pop-up: What to do now, suppliers, estimate, more, older prices, pick history', async () => {
  const prices = [
    { supplier_id: 's1', name: 'Wilcon', branch: 'Malolos', unit_price: 258, current: true, cheapest_of_supplier: true, price_date: daysAgo(3), brand: '', supplier_text: 'a', added_by_name: 'Ana Reyes' },
    { supplier_id: 's1', name: 'Wilcon', branch: 'Malolos', unit_price: 262, current: true, cheapest_of_supplier: false, price_date: daysAgo(3), brand: 'Holcim', supplier_text: 'b', added_by_name: 'Ana Reyes' },
    { supplier_id: 's2', name: 'CW Home', branch: '', unit_price: 262, current: true, cheapest_of_supplier: true, price_date: daysAgo(3), brand: '', supplier_text: '', added_by_name: 'Ana Reyes' },
    { supplier_id: 's1', name: 'Wilcon', branch: 'Malolos', unit_price: 250, current: false, cheapest_of_supplier: false, price_date: daysAgo(40), brand: '', supplier_text: '', added_by_name: 'Ben' }];
  const s = await openItem(screenLines(), 'picked', { mq_item_prices: prices,
    mq_pick_history: [{ supplier_name: 'CW Home', actor_name: 'Ana Reyes', at: '2026-11-30T01:00:00Z' }] });
  const h = s.html();
  assert(h.includes('Requested item') && !/REQ-/.test(h), 'kicker without a request number');
  assert(h.includes('What to do now') && h.includes('CW Home is picked. Pick another below if it&#39;s better.') || h.includes('CW Home is picked. Pick another below if it\'s better.'), 'next step');
  assert(h.includes('Suppliers (2)') && h.includes('Per bag') && h.includes('₱5,160.00') && h.includes('Cheapest') && h.includes('Picked'), 'supplier lines');
  assert(/data-mq="pick"[^>]*data-sup="s1"/.test(h), 'a Pick button for the other supplier');
  assert(h.includes('Also on this list: Holcim ₱262.00 (the cheaper price counts)'), 'two brands note');
  assert(h.includes('Older prices (kept, not counted)') && h.includes('A newer price list replaced it'), 'older prices');
  assert(h.includes('Pick history') && h.includes('Ana Reyes picked CW Home'), 'pick history');
  assert(h.includes('+ Add prices for this item') && h.includes('Clear pick') && h.includes('Next item'), 'actions');
});
atest('B6 the pop-up lines: fallen-back pick, on hold, no scope, warehouse, units (spec §13.2)', async () => {
  const lines = [
    mkLine({ line_id: 'fell', top: [recent()], pick: { supplier_id: 's9', name: 'CW Home', branch: '', picked_by_name: 'Ben', pick_price: null } }),
    mkLine({ line_id: 'held', scope: SCOPE.held, top: [recent()] }),
    mkLine({ line_id: 'tag', scope: SCOPE.needs, top: [recent()] }),
    mkLine({ line_id: 'stock', in_warehouse: 12, top: [recent()] }),
    mkLine({ line_id: 'units', units_differ: true, unit: 'pcs', top: [recent()] }),
    mkLine({ line_id: 'typed', item: null, catalog_item_id: null, top: [], description: 'semento' }),
    mkLine({ line_id: 'none', top: [] }),
  ];
  const html = async (id) => (await openItem(lines, id)).html();
  assert((await html('fell')).includes('Your pick (CW Home) has no price now, so the cheapest (Wilcon – Malolos) is used. Pick again below.'), 'fallen back');
  const held = await html('held');
  assert(held.includes('On hold · Wall Works hasn') && held.includes('Not on the buy list until it starts. You can still pick a supplier now.'), 'on hold notice');
  assert(/data-mq="scope"[^>]*>Change</.test(held), 'Change when it has a scope');
  assert(/<strong>Wall Works<\/strong> <span[^>]*>Not started<\/span>/.test(held), 'the scope name once, then its state');
  const tag = await html('tag');
  assert(tag.includes('It has no scope yet, so it counts as on hold.') && /data-mq="scope"[^>]*>Pick a scope</.test(tag), 'no scope');
  assert((await html('stock')).includes('In warehouse: 12 bag — check before buying'), 'warehouse');
  const units = await html('units');
  assert(units.includes('Units don') && units.includes('Requested in pcs, but prices are per bag. Change the request') && units.includes('no estimate'), 'units');
  const typed = await html('typed');
  assert(typed.includes('A worker typed this. Match it to a catalogue item to see its prices.') && /data-mq="match"/.test(typed), 'match');
  const none = await html('none');
  assert(none.includes('No supplier has a price for it yet. Canvass one, then add the price.') && /data-mq="add"/.test(none), 'add prices');
});
atest('B7 clicks: Pick saves and says so; Clear pick; scope picker; Match opens the request', async () => {
  const s = await openItem(screenLines(), 'cheap', { mq_pick: { line_id: 'cheap' } });
  await clickPanel(s, { mq: 'pick', sup: 's1' });
  eq(s.seen.args.mq_pick[0], { p_line: 'cheap', p_supplier: 's1' });
  eq(s.seen.toasts[0], 'Picked Wilcon – Malolos for Cement.');
  await clickPanel(s, { mq: 'clear' });
  eq(s.seen.args.mq_pick[1], { p_line: 'cheap', p_supplier: null });
  eq(s.seen.toasts[1], 'Pick cleared. The cheapest will be used.');
  await clickPanel(s, { mq: 'scope' });
  eq(s.seen.picks, ['cheap']);
  const t = await openItem(screenLines(), 'typed', { pr_office_catalog: [] });
  await clickPanel(t, { mq: 'match' });
  eq(t.seen.forms.map(f => f.title), ['Match to the catalogue'], 'Match opens here, not in the Queue');
  assert(!t.seen.opened.some(o => o[0] === 'request'), 'the request is not opened');
  const e = await openItem(screenLines(), 'cheap', { mq_pick: new Error('NO_PRICE') });
  await clickPanel(e, { mq: 'pick', sup: 's2' });
  assert(e.seen.toasts.concat(e.seen.errors).some(m => m === 'This supplier has no current price for this item. Pick another supplier.'), 'plain error');
});
const CAT = [{ id: 'i1', kind: 'material', name: 'Cement', spec: 'Portland, 40 kg', unit: 'bag', active: true, aliases: ['semento'] },
             { id: 'i2', kind: 'material', name: 'Cement', spec: 'Type 1P, 40 kg', unit: 'bag', active: true, aliases: [] },
             { id: 'i3', kind: 'material', name: 'Hollow block', spec: '4 in', unit: 'pcs', active: true, aliases: [] },
             { id: 't1', kind: 'tool', name: 'Cement mixer', spec: '', unit: 'unit', active: true, aliases: [] },
             { id: 'x1', kind: 'material', name: 'Cement', spec: 'old', unit: 'bag', active: false, aliases: [] }];
atest('B13 Match… inside Materials Quotation: closest catalogue items, a search, the unit check, the Queue\'s own save', async () => {
  const lines = [mkLine({ line_id: 'typed', item: null, catalog_item_id: null, top: [], description: 'Cement 40kg', unit: 'bag' })];
  const s = await openItem(lines, 'typed', { pr_office_catalog: CAT, pr_office_match_item: { ok: true } });
  await clickPanel(s, { mq: 'match' });
  const f = s.seen.forms[0];
  eq([f.kicker, f.title, f.submitLabel], ['Requested item', 'Match to the catalogue', 'Save match']);
  eq(f.sub, '"Cement 40kg" · 20 bag still to buy · Sample Residence · requested by Mario Santos');
  assert(f.body.includes('Closest catalogue items') && /value="i1"/.test(f.body) && /value="i2"/.test(f.body), 'closest items of the same kind');
  assert(!/value="t1"/.test(f.body) && !/value="x1"/.test(f.body), 'no tool for a material line, no switched-off item');
  assert(f.body.includes('Or find another catalogue item') && f.body.includes('data-mq-find'), 'a search');
  assert(f.body.includes('The worker&#39;s own words stay on the request.') || f.body.includes('The worker\'s own words stay on the request.'), 'what Match changes');
  const MQ = s.sb.MaterialsQuotation;
  eq(MQ.matchList(CAT, 'material', 'hollow').map(i => i.id), ['i3'], 'the search finds by name, size or unit');
  eq(MQ.unitLine({ unit: 'bag' }, CAT[0]), 'Units match: requested per bag, and the item is per bag.');
  eq(MQ.unitLine({ unit: 'pcs' }, CAT[0]), 'Units don\'t match: requested per pcs, but the item is per bag. Prices show with no estimate until they match.');
  let err = null;
  try { await f.onSubmit({ item: { value: '' } }); } catch (e) { err = e; }
  assert(err, 'nothing chosen: no save');
  await f.onSubmit({ item: { value: 'i1' } });
  eq(s.seen.args.pr_office_match_item, [{ p_line: 'typed', p_item: 'i1' }], 'the Queue\'s own function, for this line');
  eq(f.doneText, 'Matched to Cement · Portland, 40 kg (bag).');
  await f.onDone(); await ticks();
  assert(s.seen.calls.filter(c => c === 'mq_list').length >= 2, 'the list is read again');
  const t = await openItem(lines, 'typed', { pr_office_catalog: CAT });
  t.seen.cfg.onSelect('typed', t.panel, { start: true }); await ticks();
  eq(t.seen.forms.map(x => x.title), ['Match to the catalogue'], 'the card\'s Match… opens it straight away');
});
atest('B8 Compare prices: only that scope, on All, with the Scope chip; the hand-off is cleared', async () => {
  const lines = [mkLine({ line_id: 'c1', work_id: 'W', scope: SCOPE.started, top: [recent()] }),
                 mkLine({ line_id: 'c2', work_id: 'W', scope: Object.assign({}, SCOPE.held, { sub_item_id: 's-ceil', scope_name: 'Ceiling Works', why: 'not_started' }), top: [recent()] }),
                 mkLine({ line_id: 'w1', work_id: 'W', scope: SCOPE.held, top: [recent()] }),
                 mkLine({ line_id: 'x1', work_id: 'X', scope: SCOPE.started, top: [recent()] })];
  const s = loadScreen({ pr_office_batches: [], mq_list: lines });
  s.RA.state.mqScope = { work_id: 'W', sub_item_id: 's-ceil', label: 'Ceiling Works' };
  await s.RA.views.reqQuotation(host());
  const ids = s.seen.cfg.groups.reduce((a, g) => a.concat(g.rows.map(r => r.id)), []);
  eq(ids.sort(), ['c1', 'c2']);
  assert(s.seen.cfg.toolbar.includes('Scope: Ceiling Works') && /data-mq-scope-clear/.test(s.seen.cfg.toolbar), 'chip');
  eq(s.RA.state.mqScope, null, 'cleared');
  const x = fakeBtn({});
  s.seen.cfg.onToolbar(fakeEl({ '[data-mq-scope-clear]': [x] }));
  x.handlers.click();
  await ticks();
  eq(s.seen.cfg.groups.reduce((a, g) => a + g.rows.length, 0), 4, '✕ shows every item again (still on All)');
  assert(!s.seen.cfg.toolbar.includes('Scope: Ceiling Works'), 'chip gone');
});
test('B9 guards: only mq_* (and the catalogue / batch readers) are called; no wr_ call, no release name, no code on screen', () => {
  const files = ['js/materials-quotation.js', 'js/materials-quotation-core.js'];
  const allowed = new Set(['pr_office_batches', 'pr_office_catalog', 'pr_office_save_item', 'pr_office_match_item']);
  for (const f of files) {
    const src = read(f);
    for (const m of src.matchAll(/\brpc\(\s*'([a-z0-9_]+)'/g)) assert(/^mq_/.test(m[1]) || allowed.has(m[1]), f + ' calls ' + m[1]);
    assert(!/'wr_[a-z_]+'/.test(src), f + ' names a wr_ function');
    assert(!/\bpur_[a-z_]+\(|'pur_/.test(src), f + ' names a pur_ function');
    assert(!/quotation_|'quotations'/.test(src), f + ' touches the client quotations');
    assert(!/Release 2/.test(src.replace(/\/\/[^\n]*/g, '')), f + ' shows a release name');
  }
});
atest('B10 nothing on screen shows an mq_ name or a refusal code', async () => {
  const { seen, RA } = loadScreen({ pr_office_batches: [], mq_list: screenLines() });
  await RA.views.reqQuotation(host());
  const text = JSON.stringify(seen.cfg, (k, v) => typeof v === 'function' ? undefined : v);
  assert(!/mq_|[A-Z]{3,}_[A-Z]{3,}/.test(text), text.match(/mq_\w+|[A-Z]{3,}_[A-Z]{3,}/));
});

// ════ C. Add supplier prices (typed, CSV, Excel) ══════════════════════
console.log('\nC. Add supplier prices');
test('C1 storage: supplierPrices/ is an office folder in the storage-access fence', () => {
  assert(/supplierPrices:\s*'admin'/.test(read('tests/storage-access.test.js')), 'FOLDERS entry');
});
test('C2 core: file kinds, the upload button (the Excel reader ships in js/vendor), the column guess, the path', () => {
  eq([C.sourceOf('Wilcon Nov.XLSX'), C.sourceOf('list.xls'), C.sourceOf('list.csv'), C.sourceOf('photo.jpg')], ['excel', 'excel', 'csv', null]);
  eq(C.fileInput(), { label: 'Upload Excel / CSV', accept: '.csv,.xlsx,.xls' });
  eq(C.guessCols([['Wilcon prices'], ['Description', 'UOM', 'SRP'], ['Cement', 'bag', '265']]), { item: 0, unit: 1, price: 2, firstRow: 2 });
  eq(C.guessCols([['Cement', '265']]), { item: 0, unit: null, price: 1, firstRow: 0 });
  assert(/^supplierPrices\/OWN\/2026-12\/[0-9a-f-]{36}\.xlsx$/.test(C.uploadPath('OWN', '2026-12-01', 'list.xlsx')), C.uploadPath('OWN', '2026-12-01', 'list.xlsx'));
});
function addController(answers, opts = {}) {
  const s = loadScreen(Object.assign({ mq_suppliers: [{ id: 's1', name: 'Wilcon', branch: 'Malolos', contact: '' }],
    pr_office_catalog: [{ id: 'i1', kind: 'material', name: 'Cement', spec: 'Portland, 40 kg', unit: 'bag', active: true, aliases: [] },
                        { id: 'i2', kind: 'material', name: 'PVC pipe', spec: '1/2 in, 3 m', unit: 'piece', active: true, aliases: [] }] }, answers));
  const store = opts.store || {};
  const uploads = [];
  const add = s.sb.MaterialsQuotation.AddPrices({ itemId: opts.itemId || null, owner: 'OWN',
    storage: { get: (k) => (k in store ? store[k] : null), set: (k, v) => { store[k] = v; } },
    upload: async (file, path) => { uploads.push([file.name, path]); return path; } });
  return Object.assign(s, { add, store, uploads });
}
atest('C3 typed: only ready lines are sent, as typed; the toast says how many were skipped', async () => {
  const c = addController({ mq_save_price_list: { list_id: 'L1', replayed: false, saved: 2 } });
  await c.add.load();
  c.add.setSupplier('s1');
  c.add.typeIn();
  eq(c.add.st.rows.length, 5, 'five empty lines to type into');
  c.add.setRow(0, { supplier_text: 'Cement 40kg', price_text: '₱265', item_id: 'i1' });
  c.add.setRow(1, { supplier_text: 'PVC 1/2', price_text: '145', item_id: 'i2', brand: 'Neltex' });
  c.add.setRow(2, { supplier_text: 'no item yet', price_text: '99' });
  eq(c.add.readyCount(), 2);
  const toast = await c.add.save();
  const sent = c.seen.args.mq_save_price_list[0];
  eq(sent.p_body.source, 'typed');
  eq(sent.p_body.file_path, null);
  eq(sent.p_body.lines.map(l => [l.catalog_item_id, l.unit_price, l.brand, l.supplier_text]), [['i1', 265, '', 'Cement 40kg'], ['i2', 145, 'Neltex', 'PVC 1/2']]);
  eq(toast, 'Saved 2 prices from Wilcon – Malolos. 1 line skipped.');
});
atest('C4 the op id survives a failed save; the file is uploaded once', async () => {
  let n = 0;
  const c = addController({ mq_save_price_list: () => { if (++n === 1) throw new Error('network'); return { list_id: 'L', replayed: false, saved: 1 }; } });
  await c.add.load();
  c.add.setSupplier('s1');
  c.add.useFile({ name: 'wilcon.csv' }, [['Item', 'Unit', 'Price'], ['Cement Portland 40kg', 'bag', '265']]);
  c.add.setCols({ item: 0, unit: 1, price: 2, firstRow: 1 });
  eq(c.add.st.rows[0].item_id, 'i1', 'the closest catalogue item is suggested');
  let err = null;
  try { await c.add.save(); } catch (e) { err = e; }
  assert(err, 'the first save fails');
  const toast = await c.add.save();
  const ops = c.seen.args.mq_save_price_list.map(a => a.p_op);
  eq(ops.length, 2); eq(ops[0], ops[1], 'same op on the retry');
  eq(c.uploads.length, 1, 'uploaded once');
  eq(c.seen.args.mq_save_price_list[1].p_body.source, 'csv');
  assert(/^supplierPrices\/OWN\//.test(c.seen.args.mq_save_price_list[1].p_body.file_path), 'file path');
  eq(toast, 'Saved 1 price from Wilcon – Malolos.');
});
atest('C5 the column choice is remembered per supplier', async () => {
  const store = { 'mq.cols.s1': JSON.stringify({ item: 1, unit: null, price: 2, firstRow: 0 }) };
  const c = addController({}, { store });
  await c.add.load();
  c.add.setSupplier('s1');
  c.add.useFile({ name: 'a.xlsx' }, [['x', 'Cement', '265']]);
  eq([c.add.st.needCols, c.add.st.rows.length, c.add.st.rows[0].price], [false, 1, 265], 'saved columns applied');
  const d = addController({}, {});
  await d.add.load();
  d.add.setSupplier('s1');
  d.add.useFile({ name: 'a.xlsx' }, [['Item', 'Price'], ['Cement', '265']]);
  eq(d.add.st.needCols, true, 'asks for the columns the first time');
  d.add.setCols({ item: 0, unit: null, price: 1, firstRow: 1 });
  eq(JSON.parse(d.store['mq.cols.s1']), { item: 0, unit: null, price: 1, firstRow: 1 });
  eq(d.add.st.source, 'excel');
});
atest('C6 a new supplier: added, picked; an existing one says so', async () => {
  const c = addController({ mq_add_supplier: { id: 's1', existing: true } });
  await c.add.load();
  eq(await c.add.addSupplier('wilcon', 'malolos', ''), 'Wilcon – Malolos is already on the list, so it\'s picked.');
  eq(c.add.st.supplierId, 's1');
  const d = addController({ mq_add_supplier: { id: 's9', existing: false }, mq_suppliers: () => [{ id: 's9', name: 'Golden Rod', branch: '', contact: '' }] });
  await d.add.load();
  eq(await d.add.addSupplier('Golden Rod', '', ''), null);
  eq(d.add.st.supplierId, 's9');
});
atest('C7 opened for one item: the first line is that item; nothing ready means no save', async () => {
  const c = addController({}, { itemId: 'i2' });
  await c.add.load();
  eq(c.add.st.rows[0].item_id, 'i2');
  c.add.setSupplier('s1');
  eq(c.add.readyCount(), 0);
  let err = null;
  try { await c.add.save(); } catch (e) { err = e; }
  assert(err && /NO_LINES/.test(err.message), 'refused before any call');
  assert(!(c.seen.args.mq_save_price_list), 'no server call');
});
atest('C7b typed lines get the closest catalogue item until staff pick one themselves', async () => {
  const c = addController({});
  await c.add.load();
  c.add.typeIn();
  c.add.setRow(0, { supplier_text: 'Cement Portland 40kg' });
  eq(c.add.st.rows[0].item_id, 'i1', 'suggested');
  c.add.setRow(0, { item_id: 'i2', touched: true });
  c.add.setRow(0, { supplier_text: 'Cement Portland 40kg bag' });
  eq(c.add.st.rows[0].item_id, 'i2', 'a pick by staff is never replaced');
  c.add.setRow(1, { skip: true, touched: true });
  c.add.setRow(1, { supplier_text: 'Cement' });
  eq([c.add.st.rows[1].item_id, c.add.st.rows[1].skip], ['', true], 'a skipped line stays skipped');
});
atest('C8 the page shows §13.3 words', async () => {
  const c = addController({});
  await c.add.load();
  c.add.setSupplier('s1');
  c.add.typeIn();
  c.add.setRow(0, { supplier_text: 'Cement 40kg', price_text: '1450', item_id: 'i1', unit_text: 'box' });
  const h = c.sb.MaterialsQuotation.addPageHtml(c.add);
  for (const w of ['Supplier', '+ New supplier', 'Price date', 'The date on the supplier', 'Note', 'Upload Excel / CSV', 'Type it in',
                   'As the supplier wrote it', 'Unit', 'Price', 'Catalogue item', 'Brand', 'Add new catalogue item…', 'Skip this line', 'Save 1 price',
                   'The supplier sells per box; this item is per bag.']) assert(h.includes(w), 'missing: ' + w);
  assert(h.includes('accept=".csv,.xlsx,.xls"'), 'Excel and CSV files accepted');
});

// ════ D. Price lists tab and voids ════════════════════════════════════
console.log('\nD. Price lists and voids');
const LISTS = [
  { id: 'L1', supplier_name: 'Wilcon', branch: 'Malolos', price_date: daysAgo(2), source: 'excel', file_path: 'supplierPrices/OWN/2026-12/x.xlsx',
    note: 'valid until 15 Dec', lines: 12, created_by_name: 'Ana Reyes', status: 'active', void_reason: null, voided_by_name: null, mine: true, can_void: true },
  { id: 'L2', supplier_name: 'CW Home', branch: '', price_date: daysAgo(80), source: 'typed', file_path: null, note: '', lines: 3,
    created_by_name: 'Ben', status: 'active', void_reason: null, voided_by_name: null, mine: false, can_void: false },
  { id: 'L3', supplier_name: 'Golden Rod', branch: '', price_date: daysAgo(5), source: 'csv', file_path: 'supplierPrices/OWN/2026-12/y.csv', note: '', lines: 0,
    created_by_name: 'Ana Reyes', status: 'void', void_reason: 'wrong supplier', voided_by_name: 'Ana Reyes', mine: true, can_void: false },
];
async function openLists(answers) {
  const s = loadScreen(Object.assign({ pr_office_batches: [], mq_list: [], mq_price_lists_page: LISTS }, answers));
  await s.RA.views.reqQuotation(host());
  s.seen.cfg.onTab('lists');
  await ticks();
  return s;
}
atest('D1 the cards: newest first, source pill, Old price, voided ones hidden until asked, then dimmed with the reason', async () => {
  const s = await openLists({});
  let cfg = s.seen.cfg;
  eq(cfg.tab, 'lists');
  const rows = cfg.groups.reduce((a, g) => a.concat(g.rows), []);
  eq(rows.map(r => r.id), ['L1', 'L2'], 'voided hidden by default');
  eq([rows[0].title, rows[0].pill.text, rows[0].sub], ['Wilcon – Malolos', 'Excel', '12 prices · added by Ana Reyes · Excel file · valid until 15 Dec']);
  eq(rows[1].pill.text, 'Typed');
  assert(rows[1].chips.some(c => c.text === 'Old price') && !rows[0].chips.some(c => c.text === 'Old price'), 'Old price');
  assert(/Show voided/.test(cfg.toolbar) && /data-mq-void/.test(cfg.toolbar), 'Show voided');
  const box = fakeBtn({}); box.checked = true;
  cfg.onToolbar(fakeEl({ '[data-mq-void]': [box] }));
  box.handlers.change({ target: box });
  await ticks();
  cfg = s.seen.cfg;
  const v = cfg.groups.reduce((a, g) => a.concat(g.rows), []).find(r => r.id === 'L3');
  assert(v && v.dim && v.chips.some(c => c.text === 'Voided') && v.meta === 'Voided by Ana Reyes: wrong supplier', JSON.stringify(v));
  eq(cfg.tabs.find(t => t.id === 'lists').count, 2, 'the tab counts active lists');
});
atest('D2 an empty Price lists tab says how to start', async () => {
  const s = await openLists({ mq_price_lists_page: [] });
  eq(s.seen.cfg.empty, 'No price lists yet. Press + Add supplier prices to add the first one.');
});
const LINES = [
  { id: 'p1', line_no: 1, item_label: 'Cement · Portland, 40 kg (bag)', unit_price: 258, brand: '', supplier_text: 'Cement 40kg', status: 'active', void_reason: null, can_void: true },
  { id: 'p2', line_no: 2, item_label: 'PVC pipe · 1/2 in, 3 m (piece)', unit_price: 145, brand: 'Neltex', supplier_text: 'PVC', status: 'void', void_reason: 'typo', can_void: false },
];
async function openList(id, answers) {
  const s = await openLists(Object.assign({ mq_price_list_lines: LINES }, answers));
  const panel = fakeEl(); panel.dataset.svId = id;
  s.seen.cfg.onSelect(id, panel, {});
  await ticks();
  return Object.assign(s, { panel });
}
atest('D3 a list pop-up: its lines, Void price… only where allowed, Void list…, Open file', async () => {
  const s = await openList('L1', {});
  const h = s.panel.innerHTML;
  for (const w of ['Catalogue item', 'Price', 'Brand', 'As the supplier wrote it', 'Cement · Portland, 40 kg (bag)', '₱258.00', 'Void list…', 'Open file'])
    assert(h.includes(w), 'missing ' + w);
  eq((h.match(/data-mq-l="voidprice"/g) || []).length, 1, 'one Void price… (p1 only)');
  assert(h.includes('Voided: typo'), 'a voided line says why');
  const other = await openList('L2', {});
  assert(!/Void list…|data-mq-l="voidprice"/.test(other.panel.innerHTML), 'no void buttons when can_void is false');
});
atest('D4 voiding asks why, refuses a blank reason before calling, sends the typed reason, then says so', async () => {
  const s = await openList('L1', { mq_void_price_list: { id: 'L1', status: 'void' }, mq_void_price: { id: 'p1', status: 'void' } });
  const btn = fakeBtn({ mqL: 'voidlist' });
  await s.panel.onclick({ target: { closest: (sel) => sel === '[data-mq-l]' ? btn : null } });
  const m = s.seen.forms[0];
  eq([m.kicker, m.title, m.submitLabel, m.warn], ['Void with a reason', 'Void this price list', 'Void', true], 'the Claude Design void pop-up, §13 words');
  assert(/^Wilcon – Malolos · /.test(m.sub), m.sub);
  assert(m.body.includes('The whole list stays on record, marked voided, and stops counting.'), 'what voiding does');
  assert(m.body.includes('Why are you voiding it?') && /maxlength="300"/.test(m.body), m.body);
  assert(!s.seen.modal, 'not the old modal');
  let err = null;
  try { await m.onSubmit({ reason: { value: '   ' } }); } catch (e) { err = e; }
  assert(err && m.errorMessage(err) === 'Type a reason (up to 300 characters).', 'blank refused with the plain sentence');
  assert(!s.seen.args.mq_void_price_list, 'no call for a blank reason');
  await m.onSubmit({ reason: { value: ' wrong supplier ' } });
  eq(s.seen.args.mq_void_price_list[0], { p_list: 'L1', p_reason: 'wrong supplier' });
  eq(m.doneText, 'Voided. It stays on record.');
  await m.onDone(); await ticks();
  assert(s.seen.calls.filter(c => c === 'mq_price_lists_page').length >= 2, 'the lists are read again');
  const s2 = await openList('L1', { mq_void_price: { id: 'p1', status: 'void' } });
  const pb = fakeBtn({ mqL: 'voidprice', price: 'p1' });
  await s2.panel.onclick({ target: { closest: (sel) => sel === '[data-mq-l]' ? pb : null } });
  const p = s2.seen.forms[0];
  eq([p.title, p.sub], ['Void this price', '"Cement 40kg" · ₱258.00 · Cement · Portland, 40 kg (bag)']);
  assert(p.body.includes('This one price stays on record, marked voided, and stops counting. The rest of the list is unchanged.'), 'what voiding one price does');
  await p.onSubmit({ reason: { value: 'typo' } });
  eq(s2.seen.args.mq_void_price[0], { p_price: 'p1', p_reason: 'typo' });
  p.onCancel(); await ticks();
  assert(s2.panel.innerHTML.includes('Void list…'), 'Cancel goes back to the price list');
});

// ════ E. Buy list tab and print ═══════════════════════════════════════
console.log('\nE. Buy list and print');
function buyLines() {
  return [
    mkLine({ line_id: 'a', project_name: 'Sample Residence', top: [recent()] }),
    mkLine({ line_id: 'b', project_name: 'Sample Clinic', still_to_buy: 10, top: [recent()],
             pick: { supplier_id: 's1', name: 'Wilcon', branch: 'Malolos', contact: '0917', picked_by_name: 'Ana Reyes', pick_price: 258 } }),
    mkLine({ line_id: 'u', units_differ: true, unit: 'pcs', still_to_buy: 5, top: [recent()] }),
    mkLine({ line_id: 'h', scope: SCOPE.held, top: [recent()],
             pick: { supplier_id: 's2', name: 'CW Home', branch: '', contact: '', picked_by_name: 'Ben', pick_price: 262 } }),
    mkLine({ line_id: 'm', item: null, catalog_item_id: null, top: [], description: 'semento' }),
    mkLine({ line_id: 'n', top: [] }),
  ];
}
async function openBuy(lines) {
  const s = loadScreen({ pr_office_batches: [], mq_list: lines });
  const writes = [];
  s.sb.open = () => ({ document: { open() {}, write: (h) => writes.push(h), close() {} }, focus() {}, close() {} });
  await s.RA.views.reqQuotation(host());
  s.seen.cfg.onTab('buy');
  await ticks();
  const el = fakeEl();
  s.seen.cfg.onCustom(el);
  return Object.assign(s, { el, writes });
}
atest('E1 the tab: the estimate banner, one box per supplier, totals, the footer counts', async () => {
  const s = await openBuy(buyLines());
  const h = s.el.innerHTML;
  assert(h.includes('Estimate — not a purchase') &&
         h.includes('Still to buy × each supplier&#39;s latest price.') || h.includes('Still to buy × each supplier\'s latest price.'), 'banner');
  assert(h.includes('Nothing is bought or paid until you record the purchase in Purchasing.'), 'banner line 2');
  assert(h.includes('Wilcon – Malolos') && h.includes('0917') && h.includes('3 items') && h.includes('est. ₱7,740.00'), 'supplier heading');
  for (const c of ['Item', 'Qty', 'Price', 'Estimate', 'Project · scope', 'Why this supplier']) assert(h.includes(c), 'column ' + c);
  assert(h.includes('Picked by Ana Reyes') && h.includes('Cheapest (no pick)'), 'why this supplier');
  assert(h.includes('no estimate'), 'units row has no estimate');
  assert(h.includes('All suppliers, estimate:') && h.includes('₱7,740.00'), 'total');
  assert(h.includes('Can buy now, but not on this list: 1 not matched to the catalogue · 1 with no supplier prices'), 'footer');
  eq(s.seen.cfg.tabs.find(t => t.id === 'buy').count, 1, 'Buy list counts suppliers');
});
atest('E2 on-hold lines: in their own box with their pick, never in a supplier table, no peso total', async () => {
  const s = await openBuy(buyLines());
  const h = s.el.innerHTML;
  const i = h.indexOf('On hold: not on this buy list');
  assert(i > 0, 'the box');
  const box = h.slice(i);
  assert(box.includes('1 item · Wall Works 1') && box.includes('Picked: CW Home · by Ben') && box.includes('See them'), box.slice(0, 400));
  assert(box.includes('Their scope hasn') && box.includes('Record purchase asks why.') && box.includes('Their estimates aren'), 'the explaining line');
  assert(!/₱/.test(box), 'no peso in the on-hold box');
  assert(!/CW Home<\/strong>/.test(h.slice(0, i)), 'CW Home has no supplier box');
  const see = fakeBtn({ mqB: 'seehold' });
  await s.el.handlers.click({ target: { closest: (sel) => sel === '[data-mq-b]' ? see : null } });
  await ticks();
  eq([s.seen.cfg.tab, s.seen.cfg.groups[0].title], ['items', 'Compare now, buy when the scope starts'], 'See them opens Items on hold');
});
atest('E3 Print buy list: an A4 preview in the pop-up (Claude Design layout), the §13.4 printout, no new window', async () => {
  const s = await openBuy(buyLines());
  let printed = 0;
  s.sb.print = () => { printed++; };
  const made = [];
  s.sb.document.createElement = () => { const e = fakeEl(); made.push(e); return e; };
  const pr = fakeBtn({});
  s.seen.cfg.onToolbar(fakeEl({ '[data-mq-print]': [pr] }));
  assert(/data-mq-print/.test(s.seen.cfg.toolbar) && s.seen.cfg.toolbar.includes('Print buy list'), 'the button');
  pr.handlers.click();
  await ticks();
  eq(s.writes.length, 0, 'no new window');
  const panel = fakeEl();
  s.seen.cfg.onSelect(s.seen.cfg.selectedId, panel, {});
  await ticks();
  const page = s.seen.pages[s.seen.pages.length - 1];
  eq([page.kicker, page.title, page.wide], ['Buy list', 'Print preview', true]);
  const h = s.seen.pageBody.innerHTML;
  assert(/data-mq-p="print"[^>]*>Print</.test(h) && /data-mq-p="close"[^>]*>Close</.test(h), 'Print and Close');
  assert(h.includes('Buy list — ') && h.includes('Estimate — not a purchase · only items that can be bought now'), 'title and subtitle');
  assert(h.includes('☐') && h.includes('no estimate') && h.includes('est. ₱7,740.00'), 'ticks, no estimate, subtotal');
  assert(h.includes('All suppliers, estimate: ₱7,740.00'), 'the total');
  assert(/Left off: 1 item on hold \(Wall Works 1\)\. They join the list when their scope starts\./.test(h), 'left off line');
  assert(!/Do not buy/i.test(h), 'never "Do not buy"');
  assert(h.indexOf('Left off:') > h.lastIndexOf('</table>'), 'Left off comes last');
  const pb = fakeBtn({ mqP: 'print' });
  s.seen.pageBody.onclick({ target: { closest: (q) => q === '[data-mq-p]' ? pb : null } });
  eq(printed, 1, 'the browser prints');
  const holder = s.sb.document.body.children.find(c => c.id === 'mqPrintRoot');
  assert(holder && holder.innerHTML.includes('Buy list — '), 'only the paper is put out for printing');
  assert(s.sb.document.body.classList.contains('mq-printing'), 'the page hides the rest while printing');
  s.sb.document.body.handlers = {};
  (s.sb.handlers && s.sb.handlers.afterprint || (() => {}))();
  const cb = fakeBtn({ mqP: 'close' });
  let closed = 0; s.sb.SplitView.closePop = () => { closed++; };
  s.seen.pageBody.onclick({ target: { closest: (q) => q === '[data-mq-p]' ? cb : null } });
  eq(closed, 1, 'Close shuts the preview');
});
test('E5 print CSS: while printing, only the paper shows', () => {
  const css = read('css/materials-quotation.css');
  assert(/@media print \{[\s\S]*body\.mq-printing > \*:not\(#mqPrintRoot\) \{ display: none !important; \}/.test(css), 'everything else hidden');
  assert(/#mqPrintRoot \{ display: none; \}/.test(css) && /body\.mq-printing #mqPrintRoot \{ display: block; \}/.test(css), 'the paper only in print');
});
atest('E4 an empty buy list says so', async () => {
  const s = await openBuy([mkLine({ line_id: 'm', item: null, catalog_item_id: null, top: [] })]);
  assert(s.el.innerHTML.includes('Nothing that can be bought now has prices yet.'), s.el.innerHTML);
});

// ════ F. Fences ═══════════════════════════════════════════════════════
console.log('\nF. Fences');
test('F1 only js/materials-quotation*.js call an mq_ function (js/ and admin.html scanned)', () => {
  const dir = path.join(ROOT, 'js');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.js')).map(f => 'js/' + f).concat(['admin.html']);
  for (const f of files) {
    if (/^js\/materials-quotation[a-z-]*\.js$/.test(f)) continue;
    const src = read(f);
    const hit = src.match(/['"`]mq_[a-z_]+['"`]|\bmq_[a-z_]+\s*\(/);
    assert(!hit, f + ' names ' + (hit && hit[0]));
  }
});
test('F2 js/materials-quotation*.js reach Work Readiness only through WR helpers', () => {
  for (const f of ['js/materials-quotation.js', 'js/materials-quotation-core.js', 'js/materials-quotation-pdf.js']) {
    const src = read(f);
    assert(!/\bwr_[a-z_]+/.test(src.replace(/\/\/[^\n]*/g, '')), f + ' names a wr_ function');
  }
  // Every WR function this screen calls (WR().x(, w.x(, wr.x() is one of the Shopping list's own helpers.
  const called = [...read('js/materials-quotation.js').matchAll(/(?:WR\(\)|\bwr|\bw)\.([A-Za-z]+)\(/g)].map(m => m[1]);
  assert(called.length >= 4, 'found the WR calls: ' + called);
  for (const u of called) assert(['chip', 'shopSwitch', 'filterLines', 'pickScope'].includes(u), 'calls WR.' + u);
});
test('F3 0127: mq_list reads the state from wr_line_state (link page §2)', () => {
  const sql = read('supabase/migrations/0127_materials_quotation.sql');
  const i = sql.indexOf('create or replace function mq_list(');
  assert(i >= 0, 'SLICE NOT FOUND: mq_list');
  assert(/wr_line_state\(/.test(sql.slice(i, sql.indexOf('\n$$;', i))), 'mq_list calls wr_line_state');
});
test('F4 CLAUDE.md records the money rule and the staff exception', () => {
  const md = read('CLAUDE.md').replace(/\s+/g, ' ');
  assert(/Materials Quotation \(0127\) is outside the money model/.test(md), 'money-model bullet');
  assert(/supplier names, prices per unit and buy-list estimates in Materials Quotation only/.test(md), 'staff exception');
});

// ════ G. Excel files — the REAL SheetJS in js/vendor ═════════════════
console.log('\nG. Excel files (real SheetJS)');
const X = require(path.join(ROOT, 'js/vendor/xlsx.full.min.js'));
// A workbook file made by SheetJS itself, as bytes, the way the browser hands it over.
// sheets: [[name, rows, origin?]] — origin 'B3' puts the first row at B3, as many suppliers do.
function bookBytes(sheets, bookType) {
  const wb = X.utils.book_new();
  for (const [name, aoa, origin] of sheets) X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(aoa, origin ? { origin } : {}), name);
  return X.write(wb, { type: 'array', bookType: bookType || 'xlsx' });
}
const openBook = (bytes) => X.read(bytes, { type: 'array' });
const PESO = '"₱"#,##0.00';
const ACCOUNTING = '_("₱"* #,##0.00_);_("₱"* \\(#,##0.00\\);_("₱"* "-"??_);_(@_)';

test('G1 the Excel reader is SheetJS 0.20.3 with its header line and licence', () => {
  eq(X.version, '0.20.3');
  assert(/^\/\* SheetJS Community Edition 0\.20\.3 .*sha256 .*cc015130aa8521e7f088f88898eba949ccdcbfb38df0bd129b44b7273c3a6f41/.test(read('js/vendor/xlsx.full.min.js').split('\n')[0]), 'header line');
  assert(/Apache License/.test(read('js/vendor/LICENSE-sheetjs.txt')), 'licence kept beside it');
  assert(!/xlsx\.full\.min\.js/.test(read('admin.html')), 'not loaded on every page: opened only when an Excel file is picked');
});
test('G2 rows and columns match Excel when the list does not start at A1', () => {
  const wb = openBook(bookBytes([['Prices', [['Wilcon price list'], [], ['Description', 'U/M', 'Unit Price'], ['Cement 40kg', 'bag', 265]], 'B3']]));
  const rows = C.sheetRows(X, wb.Sheets.Prices);
  eq(rows[4][1], 'Description', 'the header is on Excel row 5, column B');
  const cols = C.guessCols(rows);
  eq(cols, { item: 1, unit: 2, price: 3, firstRow: 5 });
  eq(C.rowsFromSheet(rows, cols), [{ row: 6, supplier_text: 'Cement 40kg', unit_text: 'bag', price_text: '265', price: 265 }], 'row 6, as Excel shows it');
  eq([0, 1, 25, 26, 27, 701, 702].map(C.colLetter), ['A', 'B', 'Z', 'AA', 'AB', 'ZZ', 'AAA']);
});
test('G3 prices formatted as pesos, with commas or as text read as numbers', () => {
  const wb = openBook(bookBytes([['S', [['Item', 'Unit', 'Price'],
    ['Cement', 'bag', { t: 'n', v: 1450, z: PESO }], ['PVC pipe', 'pc', { t: 'n', v: 145.5, z: '#,##0.00' }],
    ['Nails', 'kg', { t: 'n', v: 1234.5, z: ACCOUNTING }], ['Tie wire', 'roll', 'P 99'], ['Sand', 'cu.m', 1200]]]]));
  const rows = C.rowsFromSheet(C.sheetRows(X, wb.Sheets.S), { item: 0, unit: 1, price: 2, firstRow: 1 });
  eq(rows.map(r => r.price), [1450, 145.5, 1234.5, 99, 1200]);
  eq(rows[0].price_text, '₱1,450.00', 'shown as the supplier wrote it');
});
test('G4 an old .xls file reads the same', () => {
  const wb = openBook(bookBytes([['S', [['Item', 'Unit', 'Price'], ['Cement', 'bag', { t: 'n', v: 265, z: PESO }]]]], 'biff8'));
  eq(C.rowsFromSheet(C.sheetRows(X, wb.Sheets.S), C.guessCols(C.sheetRows(X, wb.Sheets.S))).map(r => [r.supplier_text, r.price]), [['Cement', 265]]);
});
test('G5 bookSheets: every sheet with something in it, in workbook order; blank sheets left out', () => {
  const wb = openBook(bookBytes([['Terms', [['Prices valid 30 days']]], ['Blank', []], ['Cement', [['Item', 'Price'], ['Cement', 265]]],
    ['Steel', [['Item', 'Price'], ['Rebar 10mm', 185]]], ['Spaces', [[' ', '']]]]));
  const s = C.bookSheets(X, wb);
  eq(s.map(x => x.name), ['Terms', 'Cement', 'Steel']);
  eq(s[2].rows[1], ['Rebar 10mm', '185']);
});
test('G6 guessCols: Description over Item No., U/M as the unit, Unit Price over Amount, a header lower down', () => {
  eq(C.guessCols([['Item No.', 'Description', 'Qty', 'U/M', 'Unit Price', 'Amount'], ['1', 'Cement', '10', 'bag', '265', '2650']]),
    { item: 1, unit: 3, price: 4, firstRow: 1 });
  eq(C.guessCols([['QTY', 'UNIT', 'PARTICULARS', 'AMOUNT'], ['10', 'bag', 'Cement', '2650']]), { item: 2, unit: 1, price: 3, firstRow: 1 });
  const tall = Array.from({ length: 25 }, (_, i) => ['Letterhead line ' + i]).concat([['Item', 'Price'], ['Cement', '265']]);
  eq(C.guessCols(tall), { item: 0, unit: null, price: 1, firstRow: 26 });
});
// The screen's file reader with a fake <script> loader; onload puts the real SheetJS in place.
function readerSandbox(mode) {
  const s = addController({});
  const added = [];
  s.sb.document = Object.assign({}, s.sb.document, {
    createElement: () => ({}),
    head: { appendChild: (el) => { added.push(el.src); setTimeout(() => {
      if (mode.fail && mode.fail-- > 0) el.onerror(new Error('offline'));
      else { s.sb.XLSX = mode.reader || X; el.onload(); } }, 0); } },
  });
  return Object.assign(s, { added, MQ: s.sb.MaterialsQuotation });
}
const fileOf = (name, bytes) => ({ name, arrayBuffer: async () => bytes, text: async () => Buffer.from(bytes).toString('utf8') });
atest('G7 an Excel file opens the reader once, then reads every sheet with something in it', async () => {
  const r = readerSandbox({});
  const bytes = bookBytes([['Cement', [['Item', 'Price'], ['Cement', 265]]], ['Steel', [['Item', 'Price'], ['Rebar 10mm', 185]]]]);
  const a = await r.MQ.readSheet(fileOf('wilcon.xlsx', bytes));
  const b = await r.MQ.readSheet(fileOf('wilcon.xlsx', bytes));
  eq(r.added, ['js/vendor/xlsx.full.min.js?v=0.20.3'], 'one script tag, only now');
  eq(a.map(x => x.name), ['Cement', 'Steel']);
  eq(b[1].rows[1], ['Rebar 10mm', '185']);
  const csv = await r.MQ.readSheet(fileOf('list.csv', Buffer.from('Item,Price\r\nCement,265')));
  eq(csv, [{ name: '', rows: [['Item', 'Price'], ['Cement', '265']] }], 'a CSV needs no reader');
  eq(r.added.length, 1);
});
atest('G8 the reader failing to load, a locked file and an empty file each say what to do', async () => {
  const r = readerSandbox({ fail: 1 });
  const bytes = bookBytes([['S', [['Item', 'Price'], ['Cement', 265]]]]);
  let err = null;
  try { await r.MQ.readSheet(fileOf('a.xlsx', bytes)); } catch (e) { err = e; }
  eq(err && err.message, C.FILE_WORDS.readerFailed);
  eq(C.FILE_WORDS.readerFailed, 'The Excel reader didn\'t load. Check the internet connection and try again, or save the file as CSV.');
  eq((await r.MQ.readSheet(fileOf('a.xlsx', bytes)))[0].name, 'S', 'a second try loads it');
  eq(r.added.length, 2);
  const locked = readerSandbox({ reader: { read: () => { throw new Error('File is password-protected'); }, utils: X.utils } });
  err = null;
  try { await locked.MQ.readSheet(fileOf('locked.xlsx', bytes)); } catch (e) { err = e; }
  eq(err && err.message, 'This Excel file can\'t be opened. If it has a password, remove it and try again, or save it as CSV.');
  err = null;
  try { await r.MQ.readSheet(fileOf('blank.xlsx', bookBytes([['S', []]]))); } catch (e) { err = e; }
  eq(err && err.message, 'There\'s nothing to read in this file.');
  err = null;
  try { await r.MQ.readSheet(fileOf('blank.csv', Buffer.from(' ,\r\n'))); } catch (e) { err = e; }
  eq(err && err.message, 'There\'s nothing to read in this file.');
});
atest('G9 two sheets: "Which sheet has the prices?" picks the rows; one sheet asks nothing', async () => {
  const c = addController({});
  await c.add.load();
  c.add.setSupplier('s1');
  const sheets = [{ name: 'Terms', rows: [['Prices valid 30 days']] }, { name: 'Price list', rows: [['Item', 'Price'], ['Cement', '265']] }];
  c.add.useFile({ name: 'a.xlsx' }, sheets[0].rows, sheets);
  let h = c.sb.MaterialsQuotation.addPageHtml(c.add);
  assert(h.includes('Which sheet has the prices?'), 'asks which sheet');
  assert(h.includes('>Terms</option>') && h.includes('>Price list</option>'), 'lists both sheets');
  assert(h.includes('Column A — Prices valid 30 days') || h.includes('Column A'), 'columns of the first sheet');
  c.add.setSheet('Price list');
  eq([c.add.st.sheetName, c.add.st.needCols, c.add.st.cols], ['Price list', true, { item: 0, unit: null, price: 1, firstRow: 1 }], 'that sheet, columns asked again');
  h = c.sb.MaterialsQuotation.addPageHtml(c.add);
  assert(/<option value="Price list" selected>/.test(h), 'the chosen sheet stays selected');
  c.add.setCols(c.add.st.cols);
  eq(c.add.st.rows.map(r => [r.supplier_text, r.price, r.row]), [['Cement', 265, 2]]);
  const d = addController({});
  await d.add.load();
  d.add.useFile({ name: 'b.xlsx' }, sheets[1].rows, [sheets[1]]);
  assert(!d.sb.MaterialsQuotation.addPageHtml(d.add).includes('Which sheet has the prices?'), 'one sheet: no question');
  const wide = addController({});
  await wide.add.load();
  wide.add.useFile({ name: 'w.xlsx' }, [Array.from({ length: 28 }, (_, i) => 'h' + i)]);
  assert(wide.sb.MaterialsQuotation.addPageHtml(wide.add).includes('Column AB — h27'), 'columns past Z are named as Excel names them');
  wide.add.st.reading = true;
  assert(wide.sb.MaterialsQuotation.addPageHtml(wide.add).includes('Opening the file…'), 'says it is opening a big file');
});
atest('G10 a terms sheet first: the pop-up starts on the sheet that looks like a price list', async () => {
  const sheets = [{ name: 'Terms', rows: [['Prices valid 30 days']] }, { name: 'Notes', rows: [['Call 0917']] },
                  { name: 'Price list', rows: [['Wilcon'], ['Description', 'U/M', 'Unit Price'], ['Cement', 'bag', '265']] }];
  eq(C.priceSheet(sheets), 2);
  eq(C.priceSheet([{ name: 'A', rows: [['x']] }, { name: 'B', rows: [['y']] }]), 0, 'no header anywhere: the first sheet');
  const c = addController({});
  await c.add.load();
  c.add.useFile({ name: 'a.xlsx' }, null, sheets);
  eq([c.add.st.sheetName, c.add.st.cols], ['Price list', { item: 0, unit: 1, price: 2, firstRow: 2 }]);
});
atest('G13 remembered columns can be changed when a supplier changes the layout', async () => {
  const store = { 'mq.cols.s1': JSON.stringify({ item: 1, unit: null, price: 2, firstRow: 0 }) };
  const c = addController({}, { store });
  await c.add.load();
  c.add.setSupplier('s1');
  c.add.useFile({ name: 'a.xlsx' }, [['Description', 'Unit', 'Price'], ['Cement', 'bag', '265']]);
  eq(c.add.st.needCols, false, 'the remembered columns were used');
  let h = c.sb.MaterialsQuotation.addPageHtml(c.add);
  assert(h.includes('data-add="changecols"') && h.includes('Change columns'), 'a way to choose again');
  c.add.changeCols();
  eq([c.add.st.needCols, c.add.st.cols], [true, { item: 1, unit: null, price: 2, firstRow: 0 }], 'asks again, starting from the remembered choice');
  h = c.sb.MaterialsQuotation.addPageHtml(c.add);
  assert(h.includes('Which column has the item name?') && !h.includes('Change columns'), 'the column questions, once');
  const typed = addController({});
  await typed.add.load();
  typed.add.typeIn();
  assert(!typed.sb.MaterialsQuotation.addPageHtml(typed.add).includes('Change columns'), 'typed lines have no columns');
});
// A long supplier list against a big catalogue: every line once, no line carrying the whole catalogue.
function bigCatalogue(n) {
  return Array.from({ length: n }, (_, i) => ({ id: 'x' + i, kind: 'material', name: 'Item ' + i + ' ' + ['bolt', 'nut', 'board', 'paint', 'tile'][i % 5],
    spec: '', unit: 'piece', active: true, aliases: [] }));
}
atest('G14 1,000 lines against a 1,000-item catalogue: read and drawn quickly; each line lists only its closest items', async () => {
  const cat = bigCatalogue(1000);
  const c = addController({ pr_office_catalog: cat });
  await c.add.load();
  c.add.setSupplier('s1');
  const rows = [['Description', 'Unit', 'Price']].concat(Array.from({ length: 1000 }, (_, i) => ['Item ' + i + ' ' + ['bolt', 'nut', 'board', 'paint', 'tile'][i % 5], 'piece', String(10 + i)]));
  const t0 = Date.now();
  c.add.useFile({ name: 'long.xlsx' }, rows);
  c.add.setCols({ item: 0, unit: 1, price: 2, firstRow: 1 });
  const h = c.sb.MaterialsQuotation.addPageHtml(c.add);
  c.add.setRow(0, { price_text: '11' });
  c.sb.MaterialsQuotation.addPageHtml(c.add);
  const ms = Date.now() - t0;
  assert(ms < 4000, 'took ' + ms + ' ms');
  const options = (h.match(/<option/g) || []).length;
  assert(options <= 1000 * 8 + 50, options + ' options drawn');
  eq(c.add.st.rows[999].item_id, 'x999', 'still matched to the closest item');
  eq(C.catalogueRest(cat.slice(0, 4), ['x1', 'x3']).map(i => i.id), ['x0', 'x2'], 'the rest of the catalogue, for when a list is opened');
  eq(C.catalogueRest([{ id: 'b', name: 'Bolt' }, { id: 'a', name: 'anchor' }], []).map(i => i.id), ['a', 'b'], 'sorted by name');
});
atest('G15 a line keeps its catalogue item on screen even when it is not among the closest', async () => {
  const c = addController({});
  await c.add.load();
  c.add.typeIn();
  c.add.setRow(0, { supplier_text: 'Cement Portland 40kg', item_id: 'i2', touched: true });
  const h = c.sb.MaterialsQuotation.addPageHtml(c.add);
  assert(/<option value="i2" selected>PVC pipe/.test(h), 'the picked item is shown, selected');
  assert(h.includes('data-f="item_id"'), 'the list fills with the whole catalogue when opened');
});
atest('G16 more than 500 ready lines: Save waits, with the 500-price sentence', async () => {
  const c = addController({ pr_office_catalog: bigCatalogue(600) });
  await c.add.load();
  c.add.setSupplier('s1');
  c.add.useFile({ name: 'big.xlsx' }, Array.from({ length: 501 }, (_, i) => ['Item ' + i + ' ' + ['bolt', 'nut', 'board', 'paint', 'tile'][i % 5], String(10 + i)]));
  c.add.setCols({ item: 0, unit: null, price: 1, firstRow: 0 });
  eq(c.add.readyCount(), 501);
  const h = c.sb.MaterialsQuotation.addPageHtml(c.add);
  assert(h.includes('One price list can hold up to 500 prices. Split it into two.'), 'says why');
  assert(/data-add="save" disabled/.test(h), 'Save waits');
});
atest('G17 each line and the Save area can be redrawn on their own (a change to one line redraws only that line)', async () => {
  const c = addController({});
  await c.add.load();
  c.add.setSupplier('s1');
  c.add.typeIn();
  c.add.setRow(1, { supplier_text: 'Cement 40kg', price_text: '265', item_id: 'i1' });
  const MQ = c.sb.MaterialsQuotation;
  const page = MQ.addPageHtml(c.add);
  const line = MQ.lineHtml(c.add, 1);
  assert(/^<tbody data-line="1">[\s\S]*<\/tbody>$/.test(line), 'one tbody per line');
  assert(page.includes(line), 'the line as the page draws it');
  assert(page.includes(MQ.saveHtml(c.add)) && /^<div class="mq-add-save">/.test(MQ.saveHtml(c.add)), 'the Save area as the page draws it');
  c.add.setRow(1, { price_text: '' });
  assert(MQ.lineHtml(c.add, 1).includes('Enter a price.') && MQ.saveHtml(c.add).includes('Save 0 prices'), 'both follow the change');
});
test('G11 headings and notes (no price at all) are left out; a price that can\'t be read stays, flagged', () => {
  const rows = [['Description', 'Unit', 'Price'], ['PLUMBING', '', ''], ['PVC pipe 1/2', 'pc', '145'], ['Tie wire', 'roll', 'call for price'],
                ['Prices are VAT inclusive', '', '  ']];
  eq(C.rowsFromSheet(rows, { item: 0, unit: 1, price: 2, firstRow: 1 }).map(r => [r.row, r.supplier_text, r.price]),
     [[3, 'PVC pipe 1/2', 145], [4, 'Tie wire', null]]);
});
test('G12 the same unit written another way is not a mismatch (pc = piece, bags = bag, kgs = kg)', () => {
  const same = [['pc', 'piece'], ['pcs', 'piece'], ['PC.', 'piece'], ['pieces', 'pc'], ['bags', 'bag'], ['kgs', 'kg'], ['kilo', 'kg'],
                ['mtr', 'meter'], ['m', 'meter'], ['ltr', 'liter'], ['litre', 'liter'], ['gal', 'gallon'], ['cu.m', 'cu m'], ['m3', 'cu.m'],
                ['shts', 'sheet'], ['lgth', 'length'], ['rolls', 'roll'], ['boxes', 'box'], ['bx', 'box'], ['ea', 'piece'], ['pails', 'pail']];
  for (const [s, u] of same) eq(C.unitWarning(s, { unit: u }), '', s + ' = ' + u);
  eq(C.unitWarning('box', { unit: 'pc' }), 'The supplier sells per box; this item is per pc. Type the price per pc, or pick another item.');
  eq(C.unitWarning('m', { unit: 'roll' }) !== '', true, 'a meter is not a roll');
});

// ════ H. Picked by hand + the supplier's PDF: the rules (0139) ════════
// Spec: docs/superpowers/specs/2026-12-19-supplier-buy-list-pdf-design.md
console.log('\nH. Picked by hand: the rules');
// A row as mq_extras_list returns it.
function mkExtra(o = {}) {
  return Object.assign({
    id: 'x1', supplier_id: 's9', name: 'Excelcon', branch: '', contact: '0918 000 0000', supplier_active: true,
    catalog_item_id: 'g1', item: { name: 'Gypsum Board', spec: '9mm, 4x8 ft', unit: 'sheet' }, unit: 'sheet', quantity: 20, note: '',
    unit_price: null, price_date: null, added_by_name: 'Ana Reyes', added_at: '2026-12-19T01:00:00Z', changed_by_name: null, changed_at: null,
  }, o);
}
// A requested gypsum board that Excelcon has a price for.
function gypLine(o = {}) {
  return mkLine(Object.assign({ line_id: 'g', catalog_item_id: 'g1', unit: 'sheet', still_to_buy: 50, project_name: 'Sample Residence', requester_name: 'Mario Santos',
    item: { name: 'Gypsum Board', spec: '9mm, 4x8 ft', unit: 'sheet' },
    top: [{ supplier_id: 's9', name: 'Excelcon', branch: '', contact: '0918 000 0000', unit_price: 450, price_date: '2026-12-01', brand: '', supplier_text: '', added_by_name: 'Ana Reyes' }] }, o));
}
const TODAY = '2026-12-19';

test('H1 buyList puts requested and hand-picked rows in one box per supplier', () => {
  const out = C.buyList([gypLine(), mkLine({ line_id: 'a' })], TODAY, { extras: [
    mkExtra({ unit_price: 450, price_date: '2026-12-01', note: 'matte', changed_by_name: 'Ben Cruz' }),
    mkExtra({ id: 'x2', supplier_id: 's8', name: 'New Supplier', contact: '', catalog_item_id: 'f1', item: { name: 'Furring', spec: '5 m', unit: 'length' }, unit: 'length', quantity: 120 }) ] });
  eq(out.suppliers.map(g => [g.name, g.count, g.subtotal, g.priced]), [['Excelcon', 2, 31500, true], ['New Supplier', 1, 0, false], ['Wilcon', 1, 5160, true]]);
  eq(out.total, 36660, 'hand-picked estimates are in the total');
  const ex = out.suppliers[0].rows;
  eq(ex.map(r => [r.kind, r.label, r.qty, r.unit, r.unit_price, r.amount]),
     [['request', 'Gypsum Board · 9mm, 4x8 ft (sheet)', 50, 'sheet', 450, 22500], ['hand', 'Gypsum Board · 9mm, 4x8 ft (sheet)', 20, 'sheet', 450, 9000]]);
  eq([ex[1].extra_id, ex[1].note, ex[1].added_by_name, ex[1].changed_by_name], ['x1', 'matte', 'Ana Reyes', 'Ben Cruz']);
  const alone = out.suppliers[1].rows[0];
  eq([alone.unit_price, alone.amount, alone.old], [null, null, false], 'no price: no estimate');
  eq(C.buyList([gypLine()], TODAY).suppliers[0].rows.length, 1, 'without extras it works as before');
});
test('H2 a hand-picked row keeps the unit it was picked in; another unit now means no estimate', () => {
  const g = C.buyList([], TODAY, { extras: [mkExtra({ unit_price: 100, price_date: '2026-09-01', item: { name: 'Gypsum Board', spec: '', unit: 'box' } })] }).suppliers[0];
  eq([g.rows[0].label, g.rows[0].unit, g.rows[0].amount, g.rows[0].old], ['Gypsum Board (sheet)', 'sheet', null, true]);
});
test('H3 pdfModel: the same item in the same unit is one line, quantities added; other units stay apart', () => {
  const group = C.buyList([gypLine(), gypLine({ line_id: 'g2', still_to_buy: 10, project_name: 'Sample Clinic' }), gypLine({ line_id: 'g3', unit: 'box', units_differ: true, still_to_buy: 2 })],
    TODAY, { extras: [mkExtra({ unit: 'sheets', quantity: 20.5, note: 'Matte' }), mkExtra({ id: 'x2', quantity: 0.1, note: 'matte' }),
                      mkExtra({ id: 'x3', catalog_item_id: 'a0', item: { name: 'Access Panel', spec: '', unit: 'pc' }, unit: 'pc', quantity: 0.2, note: 'white' })] }).suppliers[0];
  const m = C.pdfModel(group, { today: TODAY, preparedBy: 'Ana Reyes' });
  eq(m.lines, [{ item: 'Access Panel', qty: '0.2', unit: 'pc', note: 'white' },
               { item: 'Gypsum Board · 9mm, 4x8 ft', qty: '2', unit: 'box', note: '' },
               { item: 'Gypsum Board · 9mm, 4x8 ft', qty: '80.6', unit: 'sheet', note: 'matte' }]);
  eq([m.supplier, m.contact, m.date, m.preparedBy, m.fileName], ['Excelcon', '0918 000 0000', '19 Dec 2026', 'Ana Reyes', 'Buy list - Excelcon - 2026-12-19.pdf']);
  eq(Object.keys(m).sort(), ['contact', 'date', 'fileName', 'lines', 'preparedBy', 'supplier']);
  eq(C.pdfModel(C.buyList([], TODAY, { extras: [mkExtra({ quantity: 0.1 }), mkExtra({ id: 'b', quantity: 0.2 })] }).suppliers[0], { today: TODAY }).lines[0].qty, '0.3', 'no 0.30000000000000004');
});
test('H4 nothing private reaches the PDF: no price, project, scope, worker, picker, other supplier or on-hold item', () => {
  const held = gypLine({ line_id: 'held', catalog_item_id: 'h1', item: { name: 'Held Item', spec: '', unit: 'pc' }, scope: { state: 'hold', why: 'not_started', sub_item_id: 's', scope_name: 'Wall Works' } });
  const b = C.buyList([gypLine({ scope: { state: 'now', why: 'started', sub_item_id: 'c', scope_name: 'Ceiling Works' } }), held, mkLine({ line_id: 'a' })], TODAY,
    { extras: [mkExtra({ unit_price: 451, price_date: '2026-12-01', added_by_name: 'Picker Person', changed_by_name: 'Changer Person' })] });
  const text = JSON.stringify(C.pdfModel(b.suppliers.find(g => g.name === 'Excelcon'), { today: TODAY, preparedBy: 'Office Person' }));
  for (const no of ['450', '451', '22500', '₱', 'Sample Residence', 'Ceiling', 'Mario', 'Picker', 'Changer', 'Wilcon', 'Cement', 'Held Item', 'line_id', 'price', 'amount'])
    assert(!text.includes(no), no + ' is in the PDF data');
});
test('H5 the file name is safe and tells branches apart', () => {
  const name = (o) => C.pdfModel(C.buyList([], TODAY, { extras: [mkExtra(o)] }).suppliers[0], { today: TODAY }).fileName;
  eq(name({ name: 'A/B: "C" <D>|E?*\\F', branch: ' Malolos ' }), 'Buy list - A B C D E F - Malolos - 2026-12-19.pdf');
  eq(name({ name: 'Excelcon Industries Philippines, Inc.' }), 'Buy list - Excelcon Industries Philippines, Inc. - 2026-12-19.pdf');
});
test('H6 alsoRequested: where the same item is also requested', () => {
  const also = (lines, o) => C.buyList(lines, TODAY, { extras: [mkExtra(o)] }).suppliers.find(g => g.name === 'Excelcon').rows.find(r => r.kind === 'hand').also;
  eq(also([gypLine(), gypLine({ line_id: 'g2', still_to_buy: 5 })]), 'Also requested: 55 sheet');
  eq(also([gypLine({ top: [{ supplier_id: 's1', name: 'Wilcon', branch: 'Malolos', unit_price: 400, price_date: '2026-12-01' }] })]), 'Also requested: 50 sheet (Wilcon – Malolos)');
  eq(also([gypLine({ top: [] })]), 'Also requested: 50 sheet (no supplier price yet)');
  eq(also([gypLine({ scope: { state: 'hold', why: 'not_started', scope_name: 'Wall Works' } })]), 'Also requested: 50 sheet (on hold)');
  eq(also([gypLine(), gypLine({ line_id: 'g2', still_to_buy: 5, top: [] })]), 'Also requested: 50 sheet · 5 sheet (no supplier price yet)');
  eq(also([mkLine()]), '');
  // A project filter hides the line from the box, but the warning still looks at every line.
  const out = C.buyList([], TODAY, { extras: [mkExtra()], allLines: [gypLine()] });
  eq(out.suppliers[0].rows.map(r => r.also), ['Also requested: 50 sheet']);
});
test('H7 searchItems: every word, any order; what this supplier sells first; switched-off items never', () => {
  const cat = [
    { id: '1', kind: 'material', name: 'Gypsum Board – Regular', spec: '12mm, 4x8 ft', unit: 'sheet', category: 'Ceiling', active: true, aliases: ['drywall'] },
    { id: '2', kind: 'material', name: 'Gypsum Board – Regular', spec: '9mm, 4x8 ft', unit: 'sheet', category: 'Ceiling', active: true },
    { id: '3', kind: 'material', name: 'A Gypsum Screw', spec: '', unit: 'pc', active: true },
    { id: '4', kind: 'tool', name: 'Drywall Saw', spec: '', unit: 'pc', active: true },
    { id: '5', kind: 'material', name: 'Gypsum Off', spec: '', unit: 'pc', active: false }];
  const priced = { 2: { unit_price: 450 } };
  const ids = (t, skip, n) => C.searchItems(cat, priced, t, skip || [], n || 10).list.map(i => i.id);
  eq(ids('gypsum'), ['2', '3', '1']);
  eq(ids('9MM board'), ['2']);
  eq(ids('drywall'), ['4', '1'], 'other names count, and tools too');
  eq(ids('gypsum', ['2']), ['3', '1']);
  eq(C.searchItems(cat, priced, '', [], 2), { list: [cat[1], cat[2]], more: 2 });
  eq(ids('zzz'), []);
});
test('H8 parseQty, fmtQty and isMissingFunction', () => {
  eq(['50', ' 1,200 ', '12.125', '0', '-1', '1.2345', '1000001', 'abc', '1,5', '', null].map(C.parseQty), [50, 1200, 12.125, null, null, null, null, null, null, null, null]);
  eq([C.fmtQty(1200), C.fmtQty(0.1 + 0.2), C.fmtQty(50)], ['1,200', '0.3', '50']);
  eq([{ code: 'PGRST202' }, { code: 'PGRST301' }, { message: 'Failed to fetch' }, { message: 'OFFICE_ONLY', code: 'P0001' }, null].map(C.isMissingFunction), [true, false, false, false, false]);
});
test('H9 one plain sentence per new refusal, and the paper shows hand-picked rows', () => {
  for (const c of ['NO_ITEMS', 'TOO_MANY_ITEMS', 'BAD_QTY', 'EXTRA_GONE']) {
    const t = C.errorText({ message: c });
    assert(t && !t.includes(c) && !t.startsWith('Something went wrong:'), c);
  }
  const h = C.buyListPaperHtml(C.buyList([], TODAY, { extras: [mkExtra({ note: 'matte <b>' })] }), { dateLabel: '19 Dec 2026' });
  assert(h.includes('Picked by hand') && h.includes('matte &lt;b&gt;') && h.includes('no estimate') && !/null|NaN|undefined/.test(h), h.slice(0, 900));
});

// ════ I. The supplier's PDF (js/materials-quotation-pdf.js) ═══════════
console.log('\nI. The supplier\'s PDF');
// Loads the real file with a jsPDF that writes down every call, page by page.
function loadPdf(extra) {
  const sb = Object.assign({ console, Promise, setTimeout, clearTimeout, location: { origin: 'https://example.test' } }, extra || {});
  sb.window = sb; sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(read('js/materials-quotation-pdf.js'), sb, { filename: 'materials-quotation-pdf.js' });
  return sb;
}
function FakeJsPDF(opts) {
  const d = this;
  Object.assign(d, { opts, page: 1, pages: 1, size: 10, calls: [], saved: [], images: 0 });
  const chain = (f) => function () { if (f) f.apply(null, arguments); return d; };
  for (const k of ['setFont', 'setTextColor', 'setDrawColor', 'setFillColor', 'setLineWidth', 'line', 'rect', 'setProperties']) d[k] = chain();
  d.setFontSize = chain((n) => { d.size = n; });
  d.text = chain((t, x, y, o) => (Array.isArray(t) ? t : [t]).forEach((one, i) => {
    assert(typeof one === 'string', 'text must be a string, got ' + typeof one);
    d.calls.push({ page: d.page, text: one, x, y: y + i * d.size * 0.42, size: d.size, align: o && o.align });
  }));
  d.splitTextToSize = (t, w) => { const n = Math.max(1, Math.floor(w / (d.size * 0.19))); const out = []; let line = '';
    for (const word of String(t).split(' ')) { if (line && (line + ' ' + word).length > n) { out.push(line); line = word; } else line = line ? line + ' ' + word : word; }
    out.push(line); return out; };
  d.addPage = chain(() => { d.pages++; d.page = d.pages; });
  d.setPage = chain((n) => { d.page = n; });
  d.getNumberOfPages = () => d.pages;
  d.getImageProperties = () => ({ width: 200, height: 100 });
  d.addImage = chain(() => { d.images++; });
  d.save = chain((n) => d.saved.push(n));
}
const mkModel = (o) => Object.assign({ supplier: 'Excelcon', contact: '0918 000 0000', date: '19 Dec 2026', preparedBy: 'Ana Reyes', fileName: 'Buy list - Excelcon - 2026-12-19.pdf',
  lines: [{ item: 'Gypsum Board · 9mm', qty: '70', unit: 'sheet', note: 'matte finish' }, { item: 'Furring', qty: '1,200', unit: 'length', note: '' }] }, o);
const FOOTER = 'This is a request for quotation, not a purchase order.';

test('I1 one page: letterhead, titles, To, date, prepared by, six headings, the lines, the footer', () => {
  const d = loadPdf().MaterialsQuotationPdf.build(FakeJsPDF, mkModel(), 'data:image/png;base64,x');
  eq([d.opts.format, d.opts.unit, d.opts.orientation, d.pages, d.images], ['a4', 'mm', 'portrait', 1, 1]);
  const t = d.calls.map(c => c.text);
  for (const w of ['DAC\'S BUILDING DESIGN SERVICES', 'Buy list', 'Request for quotation', 'Excelcon', '0918 000 0000', '19 Dec 2026', 'Ana Reyes',
    '#', 'Item', 'Qty', 'Unit', 'Unit price', 'Total', '1', 'Gypsum Board · 9mm', '70', 'sheet', 'matte finish', '2', 'Furring', '1,200', 'length', FOOTER, 'Page 1 of 1'])
    assert(t.includes(w), w + ' is missing from: ' + t.join(' | '));
  const bare = loadPdf().MaterialsQuotationPdf.build(FakeJsPDF, mkModel({ contact: '', preparedBy: '' }), null);
  assert(!bare.calls.some(c => /Prepared by/i.test(c.text)) && bare.images === 0, 'no name, no logo: left out');
});
test('I2 a long list: more pages, the heading row on each, every line once, nothing over the footer', () => {
  const lines = Array.from({ length: 120 }, (_, i) => ({ item: 'Item no ' + (i + 1) + (i % 7 === 0 ? ' with a much longer name that runs on to a second line of the item column, code ABC-123' : ''), qty: '5', unit: 'pc', note: i % 11 === 0 ? 'white' : '' }));
  const d = loadPdf().MaterialsQuotationPdf.build(FakeJsPDF, mkModel({ lines }), null);
  assert(d.pages >= 4, 'pages: ' + d.pages);
  for (let p = 1; p <= d.pages; p++) {
    const on = d.calls.filter(c => c.page === p);
    eq(['#', 'Item', 'Qty', 'Unit', 'Unit price', 'Total'].map(h => on.filter(c => c.text === h).length), [1, 1, 1, 1, 1, 1], 'headings on page ' + p);
    assert(on.some(c => c.text === 'Page ' + p + ' of ' + d.pages) && on.some(c => c.text === FOOTER), 'footer on page ' + p);
    const foot = on.find(c => c.text === FOOTER).y;
    assert(on.every(c => c.y <= foot && c.y > 0), 'something is below the footer on page ' + p);
    assert(on.filter(c => c.text !== FOOTER && !/^Page \d/.test(c.text)).every(c => c.y < foot - 3), 'a row touches the footer on page ' + p);
    assert(p === 1 || on.some(c => /Excelcon/.test(c.text)), 'page ' + p + ' says whose list it is');
  }
  for (let i = 1; i <= 120; i++) eq(d.calls.filter(c => c.text === String(i) && c.x < 20).length, 1, 'line ' + i);
});
test('I3 a long name wraps, and the next row starts below it', () => {
  const long = Array.from({ length: 26 }, () => 'board').join(' ');
  const d = loadPdf().MaterialsQuotationPdf.build(FakeJsPDF, mkModel({ lines: [{ item: long, qty: '1', unit: 'pc', note: long }, { item: 'Next', qty: '2', unit: 'pc', note: '' }] }), null);
  const parts = d.calls.filter(c => /^board/.test(c.text));
  assert(parts.length >= 4, 'wrapped: ' + parts.length);
  assert(d.calls.find(c => c.text === 'Next').y > Math.max(...parts.map(c => c.y)) + 2, 'the next row is below');
});
test('I4 pdfText: only characters the PDF can show', () => {
  const f = loadPdf().MaterialsQuotationPdf.pdfText;
  eq(f('25mm Φ, 14mm² – 3” × 2 · 270° ‘A’ ½'), '25mm Ø, 14mm² – 3” × 2 · 270° ‘A’ ½');
  eq(f('₱5 12″ 4′ ≤ ≥ a\u00a0b\tc\nd'), 'PHP 5 12" 4\' <= >= a b c d');
  eq([f('木 ok'), f(null), f(5)], ['? ok', '', '5']);
});
atest('I5 download: saves under the file name; no logo is fine; no library ends with a plain refusal', async () => {
  let doc = null;
  const Rec = function (o) { FakeJsPDF.call(this, o); doc = this; };
  const ok = loadPdf({ _dacsEnsureJsPDF: async () => Rec, _dacsImgDataUrl: async () => { throw new Error('no logo'); } });
  await ok.MaterialsQuotationPdf.download(mkModel());
  eq([doc.saved, doc.images], [['Buy list - Excelcon - 2026-12-19.pdf'], 0]);
  const codeOf = async (sb) => { try { await sb.MaterialsQuotationPdf.download(mkModel()); return 'no error'; } catch (e) { return e.message; } };
  eq(await codeOf(loadPdf({ _dacsEnsureJsPDF: async () => { throw new Error('offline?'); }, _dacsImgDataUrl: async () => null })), 'PDF_LIBRARY');
  eq(await codeOf(loadPdf({})), 'PDF_LIBRARY');
  const waits = [];
  const never = loadPdf({ _dacsEnsureJsPDF: () => new Promise(() => {}), _dacsImgDataUrl: async () => null, setTimeout: (f, ms) => { waits.push(ms); return setTimeout(f, 0); } });
  eq([await codeOf(never), Math.max(...waits)], ['PDF_LIBRARY', 30000], 'a loader that never answers');
  assert(/internet/.test(C.errorText({ message: 'PDF_LIBRARY' })), 'a plain sentence for it');
});
test('I6 the PDF file reaches no server and knows no price, estimate or project', () => {
  const src = read('js/materials-quotation-pdf.js').replace(/\/\/[^\n]*/g, '');
  assert(!/\brpc\b|sbClient|\bmq_|\bwr_|\bpur_/.test(src), 'calls the server');
  assert(!/unit_price|amount|subtotal|project|scope_name|estimate|picked_by|added_by/.test(src), 'names a private field');
  const html = read('admin.html');
  const at = (f) => html.search(new RegExp('src="js/' + f.replace('.', '\\.') + '\\?v='));
  assert(at('materials-quotation-core.js') < at('materials-quotation-pdf.js') && at('materials-quotation-pdf.js') < at('materials-quotation.js') && at('print-utils.js') > 0, 'script order in admin.html');
});

// ════ T. The Buy list tab: pick by hand, Change, Remove, Download PDF ═
console.log('\nT. The Buy list tab with items picked by hand');
const HAND = () => [mkExtra({ unit_price: 450, price_date: daysAgo(5), note: 'matte <x>', changed_by_name: 'Ben Cruz' }),
  mkExtra({ id: 'x2', supplier_id: 's8', name: 'Quote Only', contact: '', catalog_item_id: 'f1', item: { name: 'Furring', spec: '5 m', unit: 'length' }, unit: 'length', quantity: 120 })];
async function openHand(answers, extra, before) {
  const pdfs = [];
  const s = loadScreen(Object.assign({ pr_office_batches: [], mq_list: [gypLine({ project_id: 'p1' }), mkLine({ line_id: 'a', top: [recent()], project_id: 'p2', project_name: 'Sample Clinic' })], mq_extras_list: HAND() }, answers || {}),
    { extra: Object.assign({ MaterialsQuotationPdf: { download: async (m) => { pdfs.push(m); } } }, extra || {}) });
  s.RA.officeName = async () => 'Ana Reyes';
  await s.RA.views.reqQuotation(host());
  if (before) before(s);
  if (s.seen.cfg) { s.seen.cfg.onTab('buy'); await ticks(); }
  const el = fakeEl();
  if (s.seen.cfg) s.seen.cfg.onCustom(el);
  const press = async (act, d) => { const b = fakeBtn(Object.assign({ mqB: act }, d || {})); await el.handlers.click({ target: { closest: (q) => q === '[data-mq-b]' ? b : null } }); await ticks(); return b; };
  return Object.assign(s, { el, pdfs, press });
}
atest('T1 the box: both kinds of rows, who picked, Change, Remove, + Add item, Download PDF', async () => {
  const s = await openHand();
  const h = s.el.innerHTML;
  const boxes = h.split('<div class="mq-supbox').slice(1);
  eq(boxes.length, 3);
  const ex = boxes[0];
  assert(ex.includes('Excelcon') && ex.includes('2 items') && ex.includes('est. ₱31,500.00'), ex.slice(0, 500));
  assert(ex.includes('Picked by hand') && ex.includes('Ana Reyes') && ex.includes('changed by Ben Cruz') && ex.includes('matte &lt;x&gt;') && ex.includes('Also requested: 50 sheet'), 'the hand-picked row');
  assert(/data-mq-b="change" data-extra="x1"/.test(ex) && /data-mq-b="remove" data-extra="x1"/.test(ex), 'Change and Remove');
  assert(/data-mq-b="additem" data-sup="s9"/.test(ex) && /data-mq-b="pdf" data-sup="s9"[^>]*>[\s\S]*?Download PDF/.test(ex), 'the box buttons');
  eq((ex.match(/data-mq-b="change"/g) || []).length, 1, 'a requested row has no Change');
  const quote = boxes[1];
  assert(quote.includes('Quote Only') && quote.includes('no estimate') && !/₱0\.00|null|NaN|undefined/.test(quote), 'no price: no estimate, never ₱0.00');
  assert(/data-mq-hand/.test(s.seen.cfg.toolbar) && s.seen.cfg.toolbar.includes('Pick items by hand'), 'the toolbar button');
  assert(h.includes('₱36,660.00'), 'the total counts hand-picked estimates');
  eq(s.seen.cfg.tabs.find(t => t.id === 'buy').count, 3);
});
atest('T2 only hand-picked items: the tab still has a list; nothing at all says how to start', async () => {
  const one = await openHand({ mq_list: [] });
  assert(one.el.innerHTML.includes('Quote Only') && !one.el.innerHTML.includes('Nothing that can be bought now has prices yet.'), 'boxes from hand-picked items alone');
  const none = await openHand({ mq_list: [], mq_extras_list: [] });
  assert(none.el.innerHTML.includes('Nothing that can be bought now has prices yet.') && none.el.innerHTML.includes('Press + Pick items by hand'), none.el.innerHTML);
});
atest('T3 0139 not applied: the tab works as today, without the pick buttons; Download PDF stays', async () => {
  const s = await openHand({ mq_extras_list: () => { throw Object.assign(new Error('Could not find the function public.mq_extras_list'), { code: 'PGRST202' }); } });
  const h = s.el.innerHTML;
  assert(h.includes('Excelcon') && h.includes('Wilcon') && /data-mq-b="pdf"/.test(h), 'requested items and the PDF button');
  assert(!/data-mq-b="(additem|change|remove)"/.test(h) && !/data-mq-hand/.test(s.seen.cfg.toolbar) && !/by hand/i.test(h), 'no pick buttons or words');
  assert(!s.seen.cfg.how.rows.some(r => /by hand/i.test(r[0])), 'nor in the help');
  eq(s.seen.errors, []);
});
atest('T4 any other failure shows the error and draws no list: a short list must not pass for the complete one', async () => {
  const s = await openHand({ mq_extras_list: () => { throw new Error('Failed to fetch'); } });
  // RA.fail writes "Something went wrong: " before it, so it is not sent twice.
  eq([s.seen.renders.length, s.seen.errors], [0, ['Failed to fetch']]);
});
atest('T5 Download PDF: loads the list again, then builds that supplier\'s newest list only', async () => {
  let n = 0;
  const s = await openHand({ mq_extras_list: () => (++n === 1 ? HAND() : [mkExtra({ quantity: 35 })]) });
  await s.press('pdf', { sup: 's9' });
  eq([s.seen.calls.filter(c => c === 'mq_list').length, s.seen.calls.filter(c => c === 'mq_extras_list').length], [2, 2]);
  eq(s.pdfs, [{ supplier: 'Excelcon', contact: '0918 000 0000', date: C.fmtDate(C.manilaToday()), preparedBy: 'Ana Reyes', fileName: 'Buy list - Excelcon - ' + C.manilaToday() + '.pdf',
    lines: [{ item: 'Gypsum Board · 9mm, 4x8 ft', qty: '85', unit: 'sheet', note: '' }] }]);
  assert(/Excelcon/.test(s.seen.toasts[0]) && !/filter/.test(s.seen.toasts[0]), s.seen.toasts[0]);
});
atest('T6 Download PDF: nothing left, no signal, and no PDF library each say so and make no PDF', async () => {
  let n = 0;
  const gone = await openHand({ mq_list: () => (++n === 1 ? [gypLine()] : []), mq_extras_list: [] });
  await gone.press('pdf', { sup: 's9' });
  eq([gone.pdfs.length, gone.seen.toasts], [0, ['Nothing is left on this supplier\'s list.']]);
  let m = 0;
  const off = await openHand({ mq_list: () => { if (++m > 1) throw new Error('Failed to fetch'); return [gypLine()]; } });
  const b = await off.press('pdf', { sup: 's9' });
  eq([off.pdfs.length, off.seen.toasts, b.disabled], [0, ['Something went wrong: Failed to fetch'], false]);
  const lib = await openHand({}, { MaterialsQuotationPdf: { download: async () => { throw new Error('PDF_LIBRARY'); } } });
  await lib.press('pdf', { sup: 's9' });
  eq(lib.seen.toasts, [C.ERRORS.PDF_LIBRARY]);
});
atest('T7 a filter on: the tab and the message both say the list may not be complete', async () => {
  const s = await openHand({}, {}, (x) => { x.seen.cfg.onToolbar(fakeEl({ '[data-mq-folder]': [x.folder = fakeBtn()] })); x.folder.handlers.change({ target: { value: 'p2' } }); });
  const h = s.el.innerHTML;
  assert(/project filter is on/.test(h), 'the note on the tab');
  assert(h.includes('Excelcon') && h.includes('Quote Only') && h.includes('Wilcon'), 'hand-picked items show under every filter');
  assert(!h.includes('Sample Residence') && h.includes('Also requested: 50 sheet'), 'the hidden request is still mentioned');
  await s.press('pdf', { sup: 's9' });
  eq(s.pdfs[0].lines.map(l => l.qty), ['20'], 'exactly what the box shows');
  assert(/project filter is on/.test(s.seen.toasts[0]), s.seen.toasts[0]);
  assert(!/filter is on/.test((await openHand()).el.innerHTML), 'no note without a filter');
});
const pickOf = (s, o) => s.sb.MaterialsQuotation.PickByHand(o || {});
const PICK = { mq_suppliers: [{ id: 's9', name: 'Excelcon', branch: '', contact: '' }, { id: 's8', name: 'Quote Only', branch: '', contact: '' }],
  pr_office_catalog: [{ id: 'g1', kind: 'material', name: 'Gypsum Board', spec: '9mm', unit: 'sheet', active: true }, { id: 'f1', kind: 'material', name: 'Furring', spec: '5 m', unit: 'length', active: true }, { id: 'z', kind: 'material', name: 'Off', unit: 'pc', active: false }],
  mq_extra_prices: (a) => (a.p_supplier === 's9' ? [{ catalog_item_id: 'g1', unit_price: 450, price_date: daysAgo(3) }] : []), mq_extra_add: { saved: 2, replayed: false } };
atest('T8 picking: one row per item, each needs a quantity, one save sends them all', async () => {
  const s = await openHand(PICK);
  const p = pickOf(s, { supplierId: 's9' });
  await p.load();
  eq([p.st.catalog.length, p.st.prices.g1.unit_price], [2, 450], 'active items, and this supplier\'s prices');
  eq(p.problem(), C.ERRORS.NO_ITEMS);
  p.add('g1'); p.add('f1'); p.add('g1');
  eq(p.st.rows.map(r => r.item.id), ['g1', 'f1'], 'twice is once');
  eq(p.problem(), 'Type a quantity for Gypsum Board · 9mm.');
  p.setRow('g1', { qty: '1,200', note: ' matte ' });
  p.setRow('f1', { qty: '1,5' });
  assert(p.problem().startsWith('Check the quantity for Furring · 5 m.'), p.problem());
  p.setRow('f1', { qty: '12.5' });
  eq(p.problem(), '');
  eq(await p.save(), 'Added 2 items to Excelcon\'s buy list.');
  const sent = s.seen.args.mq_extra_add[0];
  eq([sent.p_supplier, sent.p_lines], ['s9', [{ catalog_item_id: 'g1', quantity: 1200, note: 'matte' }, { catalog_item_id: 'f1', quantity: 12.5, note: '' }]]);
  const q = pickOf(s); await q.load(); q.add('g1'); q.setRow('g1', { qty: '1' });
  eq(q.problem(), C.ERRORS.BAD_SUPPLIER, 'a supplier first');
});
atest('T9 a lost answer: the same items are sent again with the same op id; a refusal may be corrected', async () => {
  let n = 0;
  const s = await openHand(Object.assign({}, PICK, { mq_extra_add: () => { n++; if (n === 1) throw new Error('Failed to fetch'); if (n === 3) throw Object.assign(new Error('BAD_ITEM'), { code: 'P0001' }); return { saved: 1, replayed: n === 2 }; } }));
  const p = pickOf(s, { supplierId: 's9' });
  await p.load(); p.add('g1'); p.setRow('g1', { qty: '5' });
  let err = null; try { await p.save(); } catch (e) { err = e; }
  assert(/No answer from the server/.test(p.said(err)) && p.st.sent, p.said(err));
  p.setRow('g1', { qty: '99' }); p.add('f1');
  eq([p.st.rows.length, p.st.rows[0].qty], [1, '5'], 'frozen until the answer is known');
  await p.save();
  const a = s.seen.args.mq_extra_add;
  eq(a[0], a[1], 'the same save, sent twice');
  eq(p.st.sent, null);
  const r = pickOf(s, { supplierId: 's9' });
  await r.load(); r.add('g1'); r.setRow('g1', { qty: '5' });
  try { await r.save(); } catch (e) { err = e; }
  eq([r.said(err), r.st.sent], [C.ERRORS.BAD_ITEM, null]);
  r.setRow('g1', { qty: '6' });
  eq(r.st.rows[0].qty, '6', 'a refusal saved nothing, so it can be corrected');
});
atest('T10 a slow price list never lands on the next supplier', async () => {
  const waits = {};
  const s = await openHand(Object.assign({}, PICK, { mq_extra_prices: (a) => new Promise(r => { waits[a.p_supplier] = r; }) }));
  const p = pickOf(s); await p.load();
  const one = p.setSupplier('s9'); const two = p.setSupplier('s8');
  await ticks();
  waits.s8([]); await two;
  waits.s9([{ catalog_item_id: 'g1', unit_price: 450, price_date: daysAgo(3) }]); await one;
  eq([p.st.supplierId, Object.keys(p.st.prices)], ['s8', []]);
});
atest('T11 the pop-up: priced items first, what is already listed, leaving asks only when something is picked', async () => {
  const asked = [];
  let answer = false;
  const s = await openHand(PICK, { confirm: (t) => { asked.push(t); return answer; } });
  let guard = null;
  s.sb.SplitView.guardClose = (panel, f) => { guard = f; };
  await s.press('additem', { sup: 's9' });
  s.seen.cfg.onSelect(s.seen.cfg.selectedId, fakeEl(), {});
  await ticks();
  const page = s.seen.pages[s.seen.pages.length - 1];
  eq([page.title, page.keep, page.wide], ['Pick items by hand', true, true]);
  const body = s.seen.pageBody;
  const h = body.innerHTML;
  assert(/<option value="s9" selected>Excelcon<\/option>/.test(h), 'the box\'s supplier is chosen');
  assert(h.indexOf('Gypsum Board') < h.indexOf('Furring') && h.includes('₱450.00') && h.includes('No price yet'), 'priced first');
  assert(h.includes('On the list now: 70 sheet'), 'what is already on this list');
  eq(guard(), true, 'nothing picked: just closes');
  eq(asked.length, 0);
  const click = async (d) => { body.onclick({ target: { closest: (q) => q === '[data-mq-k]' ? fakeBtn(d) : null } }); await ticks(); };
  await click({ mqK: 'add', item: 'f1' });
  eq([guard(), asked.length], [false, 1], 'one picked: asks, and stays on No');
  answer = true;
  eq(guard(), true);
  let stopped = 0;
  const search = { dataset: { mqSearch: '' }, value: 'furr' };
  body.onkeydown({ key: 'Escape', target: search, preventDefault() {}, stopPropagation() { stopped++; } });
  eq([search.value, stopped], ['', 1], 'Escape in the search clears it, and does not close the pop-up');
  await click({ mqK: 'save' });
  assert(!s.seen.calls.includes('mq_extra_add'), 'no quantity: not sent');
  body.oninput({ target: { dataset: { row: 'f1', f: 'qty' }, value: '12' } });
  await click({ mqK: 'save' });
  eq(s.seen.args.mq_extra_add.length, 1);
  assert(s.seen.toasts.includes('Added 1 item to Excelcon\'s buy list.'), s.seen.toasts.join('|'));
  assert(s.seen.calls.filter(c => c === 'mq_extras_list').length >= 2, 'the list is loaded again');
});
atest('T12 Change and Remove: the values go to the server; someone else got there first says so', async () => {
  const s = await openHand({ mq_extra_change: {}, mq_extra_remove: {} });
  await s.press('change', { extra: 'x1' });
  s.seen.cfg.onSelect(s.seen.cfg.selectedId, fakeEl(), {});
  const f = s.seen.forms[0];
  assert(f.title.includes('Gypsum Board') && f.body.includes('value="20"') && f.body.includes('matte &lt;x&gt;') && f.body.includes('sheet') && /prints on the PDF/.test(f.body), f.body);
  let err = null;
  try { await f.onSubmit({ qty: { value: '0' }, note: { value: '' } }); } catch (e) { err = e; }
  eq([f.errorMessage(err), s.seen.calls.includes('mq_extra_change')], [C.ERRORS.BAD_QTY, false]);
  await f.onSubmit({ qty: { value: '1,250.5' }, note: { value: ' gloss ' } });
  eq(s.seen.args.mq_extra_change, [{ p_extra: 'x1', p_quantity: 1250.5, p_note: 'gloss' }]);
  eq(f.errorMessage({ message: 'EXTRA_GONE', code: 'P0001' }), C.ERRORS.EXTRA_GONE);
  await s.press('remove', { extra: 'x2' });
  s.seen.cfg.onSelect(s.seen.cfg.selectedId, fakeEl(), {});
  const r = s.seen.forms[1];
  assert(r.warn && r.sub.includes('Furring') && r.sub.includes('120 length') && r.sub.includes('Quote Only'), r.sub);
  await r.onSubmit({});
  eq(s.seen.args.mq_extra_remove, [{ p_extra: 'x2' }]);
});
atest('T13 Print buy list holds the hand-picked rows too', async () => {
  const s = await openHand();
  const pr = fakeBtn({});
  s.seen.cfg.onToolbar(fakeEl({ '[data-mq-print]': [pr] }));
  pr.handlers.click(); await ticks();
  s.seen.cfg.onSelect(s.seen.cfg.selectedId, fakeEl(), {});
  const h = s.seen.pageBody.innerHTML;
  assert(h.includes('Quote Only — no estimate') && h.includes('Picked by hand') && h.includes('matte &lt;x&gt;'), h.slice(0, 600));
});
atest('T14 at the server\'s 500-item limit the tab and the download both say requested items may be missing', async () => {
  const many = (n) => Array.from({ length: n }, (_, i) => gypLine({ line_id: 'm' + i }));
  const ok = await openHand({ mq_list: many(499) });
  assert(!/only the first 500/i.test(ok.el.innerHTML) && ok.el.innerHTML.includes('Excelcon'), 'no warning under the limit');
  const s = await openHand({ mq_list: many(500) });
  assert(/only the first 500 requested items/i.test(s.el.innerHTML), 'said on the tab');
  await s.press('pdf', { sup: 's9' });
  eq(s.pdfs.length, 1);
  assert(/only the first 500 requested items/i.test(s.seen.toasts[0]), s.seen.toasts[0]);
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
