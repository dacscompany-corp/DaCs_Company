// Overhead receipt URLs (security review, 3 Dec 2026).
//
// overhead_expenses.receipt_url / receipt_images (0123) are writable by staff
// through the API (RLS overhead_rw = can_access), and every value lands in an
// href, an <img src> or the receipt viewer on the owner's screen. Only this
// project's own stored files under uploads/overheadReceipts/ may be shown; the
// viewer must never parse a URL as HTML; 0128 makes the database refuse the rest.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const eq = (a, b, m) => assert.deepStrictEqual(a, b, m);
const plain = v => JSON.parse(JSON.stringify(v));
let checks = 0;
const check = (name, fn) => { fn(); checks++; };

const SUPA = 'https://hqbgduyonlbbsvjuapre.supabase.co';
const RU = name => SUPA + '/storage/v1/object/public/uploads/overheadReceipts/' + name;
const JS = 'javascript:alert(document.cookie)';

const overheadSource = read('js/overhead-module.js');
const portalSource = read('js/portal-app.compiled.js');
const expensesSource = read('js/expenses-module.js');
const configSource = read('js/supabase-config.js');

// The live project URL the browser actually uses.
check('fixtures use the live project origin', () => {
  assert.ok(configSource.includes(`const SUPABASE_URL      = '${SUPA}';`), 'SUPABASE_URL changed: update SUPA here');
});

// ── overhead-module.js, loaded as the browser loads it ──────────────────────
function loadOverhead() {
  const made = [];
  const el = () => ({ value: '', style: {}, innerHTML: '', classList: { add() {}, remove() {} } });
  const opened = [];
  const listeners = [];
  const context = vm.createContext({
    console, SUPABASE_URL: SUPA, setTimeout: fn => fn(),
    window: { open: (u) => { opened.push(u); return null; } },
    document: {
      getElementById: () => null, querySelector: () => null,
      createElement: tag => { const n = { tag, style: {}, children: [], appendChild(c) { this.children.push(c); }, remove() {} }; made.push(n); return n; },
      body: { appendChild() {}, removeChild() {} },
      addEventListener: (t, fn) => listeners.push(fn), removeEventListener() {}
    },
    firebase: { firestore: { FieldValue: { serverTimestamp: () => 'now' } } }
  });
  vm.runInContext(overheadSource, context);
  return { context, api: context.window.OverheadReceipts, made, opened, el };
}

const { api, context: ovCtx } = loadOverhead();

check('the shared helper keeps only overheadReceipts/ stored files of this project', () => {
  assert.ok(api && typeof api.safe === 'function' && typeof api.of === 'function', 'window.OverheadReceipts.safe / .of');
  const ok = [RU('0b6c2c1e-1111-4a4a-9c9c-123456789abc_1764000000000_0.jpg'), RU('owner_T_1.png'), RU('a.pdf')];
  ok.forEach(u => eq(api.safe(u), u, 'kept: ' + u));
  const bad = [
    JS, ' javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'data:image/svg+xml,<svg onload=alert(1)>', 'vbscript:x',
    'http://hqbgduyonlbbsvjuapre.supabase.co/storage/v1/object/public/uploads/overheadReceipts/a.jpg',
    'https://evil.example/storage/v1/object/public/uploads/overheadReceipts/a.jpg',
    'https://hqbgduyonlbbsvjuapre.supabase.co.evil.example/storage/v1/object/public/uploads/overheadReceipts/a.jpg',
    'https://otherref.supabase.co/storage/v1/object/public/uploads/overheadReceipts/a.jpg',
    SUPA + '/storage/v1/object/public/uploads/purchases/a.jpg',
    SUPA + '/storage/v1/object/public/uploads/overheadReceipts/',
    RU('a.jpg" onerror="alert(1)'), RU("a.jpg' onerror='alert(1)"), RU('a.jpg><script>alert(1)</script>'),
    RU('../purchases/a.jpg'), RU('..'), RU('.hidden'), RU('sub/a.jpg'), RU('a.jpg?x=1'), RU('a.jpg#x'), RU('a%2F..%2Fb.jpg'),
    RU('a.jpg\n'), RU('a b.jpg'), '', null, undefined, 42, {}, ['x']
  ];
  bad.forEach(u => eq(api.safe(u), '', 'dropped: ' + JSON.stringify(u)));
});

check('with no project URL loaded, nothing is shown (fails closed)', () => {
  const c = vm.createContext({ console, window: {}, document: { getElementById: () => null, querySelector: () => null, createElement: () => ({ style: {} }), body: { appendChild() {} } } });
  vm.runInContext(overheadSource, c);
  eq(c.window.OverheadReceipts.safe(RU('a.jpg')), '');
  vm.runInContext("var SUPABASE_URL = 'javascript:alert(1)//';", c);
  eq(c.window.OverheadReceipts.safe('javascript:alert(1)///storage/v1/object/public/uploads/overheadReceipts/a.jpg'), '', 'a non-https base is refused');
});

check('the reader drops a javascript: URL from the list and from receiptUrl', () => {
  eq(plain(api.of({ receiptImages: [JS, RU('a.jpg'), RU('b.jpg" onerror="x'), 7, RU('c.pdf')], receiptUrl: RU('a.jpg') })),
    [RU('a.jpg'), RU('c.pdf')], 'list: only stored files, in order');
  eq(plain(api.of({ receiptUrl: JS })), [], 'receiptUrl: javascript: dropped');
  eq(plain(api.of({ receiptImages: [JS], receiptUrl: JS })), [], 'both bad: nothing');
  eq(plain(api.of({ receiptImages: [JS], receiptUrl: RU('a.jpg') })), [RU('a.jpg')], 'a bad list falls back to a good receiptUrl');
  eq(plain(api.of({ receiptUrl: RU('a.jpg') })), [RU('a.jpg')], 'pre-0123 rows still work');
  eq(plain(api.of(null)), []);
});

check('opening receipts never opens or links a javascript: URL', () => {
  const o = loadOverhead();
  o.api.open([JS], 'Receipts', null);
  eq(o.opened, [], 'a single bad URL opens nothing');
  o.api.open([JS, RU('a.jpg')], 'Receipts', null);
  eq(o.opened, [RU('a.jpg')], 'what is left is one good photo, opened as before');
  o.api.open([JS, RU('a.pdf'), RU('b.jpg')], 'Receipts', null);
  const links = o.made.filter(n => n.tag === 'a');
  eq(links.map(a => a.href), [RU('a.pdf'), RU('b.jpg')], 'the link menu holds only stored files');
  // The receipt viewer path: images handed to the lightbox are filtered too.
  const store = {};
  o.context.window._receiptStore = store;
  o.context.window.openLightbox = () => {};
  o.api.open([JS, RU('a.jpg'), RU('b.jpg'), 'x" onerror="alert(1)'], 'Receipts', null);
  eq(plain(store.ovhd_receipts.images), [RU('a.jpg'), RU('b.jpg')], 'viewer gets only stored files');
});

check('every Overhead page link reads through the reader', () => {
  assert.ok(!/_esc\(ex\.receiptUrl\)/.test(overheadSource), 'the row link must not print ex.receiptUrl itself');
  assert.ok(/_ovhdReceiptKept = _ovhdReceiptsOf\(ex\)\.slice\(\)/.test(overheadSource), 'saved photos in the edit form come from the reader');
  eq((overheadSource.match(/_ovhdReceiptKept = (?!\[\])/g) || []).length, 1, 'kept photos are set only from the reader');
  assert.ok(/const list = \(urls \|\| \[\]\)\.filter\(_ovhdSafeReceiptUrl\);/.test(overheadSource), 'open() filters what it is given');
});

check('the Overhead page row shows no link for a javascript: receiptUrl', () => {
  const fn = vm.runInContext('_ovhdReceiptsOf', ovCtx);
  const ex = { id: 'e1', receiptUrl: JS };
  eq(fn(ex).length, 0, 'the row template gets no URL, so it renders no <a>');
});

// ── Project Control's Overhead tab (portal-app.compiled.js) ──────────────────
check('Project Control reads overhead receipts through the same reader', () => {
  const start = portalSource.indexOf('const ovhdReceiptsOf = (row) =>');
  assert.ok(start > 0, 'SLICE NOT FOUND: ovhdReceiptsOf');
  const line = portalSource.slice(start, portalSource.indexOf('\n', start));
  assert.ok(/window\.OverheadReceipts\.of\(row\)/.test(line), 'delegates to overhead-module.js');
  assert.ok(!/receiptUrl/.test(line) && !/receiptImages/.test(line), 'no reader of its own');
  const run = win => vm.runInContext(line.replace('const ovhdReceiptsOf =', '(').replace(/;\s*$/, '') + ')', vm.createContext({ window: win }));
  eq(plain(run({ OverheadReceipts: api })({ receiptImages: [JS, RU('a.jpg')], receiptUrl: JS })), [RU('a.jpg')]);
  eq(plain(run({ OverheadReceipts: api })({ receiptUrl: JS })), [], 'a javascript: receiptUrl gives no link');
  eq(plain(run({})({ receiptUrl: RU('a.jpg') })), [], 'without the reader, no receipt is shown');
  // Every href / src of an overhead receipt in the tab comes from that reader.
  assert.ok(portalSource.includes('const pics = _staff() || x.fromPayroll ? [] : ovhdReceiptsOf(x)'), 'an entry\'s photos come from the reader');
  eq((portalSource.match(/href: pics\[0\]/g) || []).length, 1, 'the one-photo row link');
  assert.ok(/setKeptReceipts\(ovhdReceiptsOf\(x\)\)/.test(portalSource), 'saved thumbnails come from the reader');
  assert.ok(!/href: x\.receiptUrl|href: row\.receiptUrl|src: x\.receiptUrl/.test(portalSource), 'no raw receipt column in a link');
});

check('admin.html loads overhead-module.js before Project Control', () => {
  const admin = read('admin.html');
  const ovhd = admin.indexOf('<script src="js/overhead-module.js');
  const portal = admin.indexOf('<script src="js/portal-app.compiled.js"');
  assert.ok(ovhd > 0 && portal > ovhd, 'the reader must exist before the portal renders');
});

// ── The receipt viewer (expenses-module.js _lbRender) ───────────────────────
check('the receipt viewer builds thumbnails as elements, never as HTML', () => {
  const a = expensesSource.indexOf('function _lbRender() {');
  const b = expensesSource.indexOf('function _lbClampTranslate()');
  assert.ok(a > 0 && b > a, 'SLICE NOT FOUND: _lbRender');
  const src = expensesSource.slice(a, b);
  assert.ok(!/innerHTML/.test(src), '_lbRender must not use innerHTML');
  const ids = {};
  const made = [];
  const node = id => ids[id] || (ids[id] = {
    id, style: {}, children: [], _html: '',
    set innerHTML(v) { throw new Error('innerHTML written on #' + id); },
    get innerHTML() { return ''; },
    set textContent(v) { this.children = []; }, appendChild(c) { this.children.push(c); }
  });
  const ctx = vm.createContext({
    document: { getElementById: node, createElement: tag => { const e = { tag, listeners: {}, attrs: {}, addEventListener(t, f) { this.listeners[t] = f; } }; made.push(e); return e; } },
    _lbImages: [RU('a.jpg'), 'x" onerror="alert(1)', JS], _lbCurrent: 0,
    _lbResetZoom() {}, _lbUpdateZoomUI() {}, gotoCalls: [], lbGoto(i) { ctx.gotoCalls.push(i); }
  });
  vm.runInContext(src + '\n_lbRender();', ctx);
  const thumbs = ids.lbThumbs.children;
  eq(thumbs.length, 3);
  eq(thumbs.map(t => t.src), [RU('a.jpg'), 'x" onerror="alert(1)', JS], 'src is set as a property, verbatim');
  assert.ok(thumbs.every(t => !('onerror' in t) && !t.attrs.onerror), 'no attribute comes from the URL');
  eq(thumbs.map(t => t.className), ['lb-thumb active', 'lb-thumb', 'lb-thumb']);
  thumbs[2].listeners.click();
  eq(ctx.gotoCalls, [2], 'clicking a thumbnail still moves to it');
  eq(ids.lbMainImg.src, RU('a.jpg'));
});

// ── 0128: the database refuses the rest ─────────────────────────────────────
check('0128 limits receipt_url and every receipt_images element to stored files', () => {
  const dir = path.join(root, 'supabase', 'migrations');
  const files = fs.readdirSync(dir).filter(f => /^\d{4}_/.test(f)).sort();
  const f = files.find(n => n.startsWith('0128_'));
  assert.ok(f, '0128 migration exists');
  eq(files.filter(n => n.startsWith('0128_')).length, 1, 'number 0128 used once');
  const sql = fs.readFileSync(path.join(dir, f), 'utf8');
  assert.ok(/add constraint overhead_expenses_receipt_url_storage/.test(sql));
  assert.ok(/add constraint overhead_expenses_receipt_images_storage/.test(sql));
  const re = "^https://[a-z0-9-]+[.]supabase[.]co/storage/v1/object/public/uploads/overheadReceipts/[A-Za-z0-9][A-Za-z0-9._-]*$";
  eq((sql.split(re).length - 1), 2, 'the same pattern for both columns');
  // The SQL pattern agrees with the browser helper on the cases that matter.
  const r = new RegExp(re);
  [RU('a.jpg'), RU('owner_T_1.png')].forEach(u => assert.ok(r.test(u), 'allowed: ' + u));
  [JS, RU('a.jpg" onerror="x'), RU('../x.jpg'), RU('sub/a.jpg'), 'http://x.supabase.co/storage/v1/object/public/uploads/overheadReceipts/a.jpg']
    .forEach(u => assert.ok(!r.test(u), 'refused: ' + u));
  assert.ok(/receipt_url = ''/.test(sql), "an empty receipt_url (no photo) stays allowed");
});

console.log(`overhead receipt URL tests passed (${checks} checks)`);
