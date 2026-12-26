// Payment Requests and Invoice Receipt were removed from Project Control on
// 25 Dec 2026 (owner). This checks that nothing still points at them, and that
// what other screens borrowed from them works without them: Business settings,
// the Payment QR codes window, the closeout invoice number and the bell.
// Run with:  node tests/billing-screens-removed.test.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { failed++; console.log('  FAIL  ' + name + '\n        ' + (e.stack || e)); }
}

// A page that remembers which windows were added, and a database of plain rows.
function load(file, tables, opts) {
  const els = {}, added = [], alerts = [], writes = [], reads = [];
  const el = id => ({ id, style: {}, value: '', files: [], src: '', textContent: '', innerHTML: '', disabled: false,
    addEventListener() {}, remove() { delete els[id]; } });
  (opts && opts.ids || []).forEach(id => { els[id] = el(id); });
  const get = async (table, rows) => { reads.push(table); if (opts && opts.fail === table) throw new Error('offline'); return rows; };
  const db = { collection: t => ({
    where: () => ({ get: () => get(t, { docs: (tables[t] || []).map((r, i) => ({ id: 'r' + i, data: () => r })) }) }),
    add: async row => { writes.push([t, row]); return { id: 'new1' }; },
    doc: id => ({ get: () => get(t, { exists: !!(tables[t] || {})[id], data: () => (tables[t] || {})[id] }),
      set: async row => { writes.push([t + '/' + id, row]); }, collection: () => ({ add: async () => ({}) }) }) }) };
  const window = {};
  const box = { window, db, console: { ...console, warn() {}, error() {} }, alert: m => alerts.push(m), setTimeout, Date,
    firebase: { auth: () => ({ currentUser: { uid: 'owner1' } }), firestore: { FieldValue: { serverTimestamp: () => 'now' } } },
    document: { getElementById: id => els[id] || null, createElement: () => el(''), querySelector: () => null,
      body: { appendChild(m) { els[m.id] = m; added.push(m); } }, addEventListener() {} } };
  vm.runInNewContext(read(file), box, { filename: file });
  return { window, els, added, alerts, writes, reads };
}
const SAVED = { businessName: "Sample Builders", businessTin: '123', businessAddress: 'Sample City', logos: [{ src: 'logo.png', enabled: true }],
  paymentDetails: { method: 'bank', bank: 'BDO Unibank', accountNo: '0001' } };

(async () => {
  console.log('\nThe two screens are gone');
  await test('no tab, page, window or script is left in the office portal', () => {
    const html = read('admin.html'), admin = read('js/admin.js');
    for (const x of ['data-view="paymentRequests"', 'data-view="invoices"', 'id="paymentRequestsView"', 'id="invoicesView"', 'prCreateModal',
      'prDetailModal', 'sowaModal', 'prGuideModal', 'invGuideModal', 'js/payment-requests.js', 'initInvoiceModule', 'initPaymentRequests'])
      assert(!html.includes(x), x + ' is still in admin.html');
    assert(!/view: '(paymentRequests|invoices)'/.test(admin), 'still in the menu');
    assert(!fs.existsSync(path.join(__dirname, '..', 'js/payment-requests.js')));
  });
  await test('no office file still opens them', () => {
    for (const f of fs.readdirSync(path.join(__dirname, '..', 'js')).filter(f => f.endsWith('.js')))
      assert(!/switchView\(['"](paymentRequests|invoices)['"]\)/.test(read('js/' + f)), f);
  });
  await test('every button in admin.html that calls these files still finds its function', () => {
    const src = read('js/payment-qr.js') + read('js/invoice-module.js'), html = read('admin.html');
    const called = new Set([...html.matchAll(/on(?:click|change|input)="[^"]*?\b((?:pr|inv)[A-Z]\w*)\(/g)].map(m => m[1]));
    assert(called.has('prOpenQRSettings') && called.has('invOpenSettings'), 'both windows still have a button');
    for (const name of called) assert(src.includes('window.' + name + ' = '), name + ' has no function');
  });

  console.log('\nBusiness settings');
  await test('opens with the saved details, though no screen loaded them first', async () => {
    const p = load('js/invoice-module.js', { settings: { invoiceDefaults: SAVED } });
    await p.window.invOpenSettings();
    assert.equal(p.added.length, 1);
    for (const x of ['Sample Builders', 'Sample City', '0001']) assert(p.added[0].innerHTML.includes(x), x + ' is not in the window');
  });
  await test('does not open when the details cannot be read, so blanks are never saved over them', async () => {
    const p = load('js/invoice-module.js', { settings: { invoiceDefaults: SAVED } }, { fail: 'settings' });
    await p.window.invOpenSettings();
    assert.equal(p.added.length, 0); assert.equal(p.alerts.length, 1); assert.equal(p.writes.length, 0);
  });

  console.log('\nPayment QR codes');
  await test('the window reads the codes in use when it opens', async () => {
    const p = load('js/payment-qr.js', { settings: { paymentQR: { gcashQrBase64: 'data:gcash' } } },
      { ids: ['prQRSettingsModal', 'prQSGcashCurrent', 'prQSGcashNone', 'prQSBankCurrent', 'prQSBankNone'] });
    p.window.prOpenQRSettings();
    await new Promise(r => setTimeout(r, 0));
    assert.equal(p.els.prQRSettingsModal.style.display, 'flex');
    assert.equal(p.els.prQSGcashCurrent.src, 'data:gcash');
    assert.equal(p.els.prQSBankNone.style.display, 'block');
  });

  console.log('\nThe final invoice at Project Closeout');
  await test('takes the number after the highest one issued this month', async () => {
    const d = new Date(), month = `INV-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}-`;
    const p = load('js/invoice-module.js', { users: {}, settings: { invoiceDefaults: SAVED },
      invoices: [{ invoiceNo: month + '007' }, { invoiceNo: month + '002' }, { invoiceNo: 'INV-202001-099' }] });
    assert.equal(await p.window.invGenerateFromCloseout({ id: 't1', remainingBalance: 500, outcome: 'completed', projectName: 'Sample' }), 'new1');
    assert.equal(p.writes[0][0], 'invoices'); assert.equal(p.writes[0][1].invoiceNo, month + '008'); assert.equal(p.writes[0][1].totalAmount, 500);
  });

  console.log('\nThe bell');
  await test('a client payment opens its project on Money; others open no missing screen', async () => {
    const src = read('js/construction-module.js');
    const i = src.indexOf('async function _openNotifPayment('), body = src.slice(i, src.indexOf('\n}\n', i) + 2);
    const go = async (id, row) => { const calls = [];
      await vm.runInNewContext('(' + body + ')', { console, switchView: v => calls.push(v), pmOpenProjectById: async (...a) => calls.push(a.join(' ')),
        db: { collection: () => ({ doc: () => ({ get: async () => ({ exists: !!row, data: () => row }) }) }) } })(id);
      return calls; };
    assert.deepEqual(await go('r1', { constructionProjectId: 'p1' }), ['p1 money']);
    assert.deepEqual(await go('r1', { constructionProjectId: null }), []);
    assert.deepEqual(await go('r1', null), []);
    assert.deepEqual(await go(''), ['pmProjects']);
    assert(!/'sowa_(request|ready)'.*dest: 'payment'/.test(src));
  });

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exitCode = failed ? 1 : 0;
})();
