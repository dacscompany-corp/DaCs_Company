'use strict';
// PM Billing Documents (migration 0116): the Billing Request page, the choice
// the receipt dialog offers, the calls to the server, and what must never call
// them. Loads js/billing-receipts.js and js/pm-billing-docs.js into one sandbox.
// Spec: docs/superpowers/specs/2026-11-18-pm-billing-documents-design.md
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const brSource = read('js/billing-receipts.js');
const source = read('js/pm-billing-docs.js');

function load(win) {
  const ctx = { window: win, console: { error() {}, log() {} }, Date, Number, String, Promise, Math, JSON, Object, Array };
  vm.createContext(ctx);
  vm.runInContext(brSource, ctx);
  vm.runInContext(source, ctx);
  return win;
}
function harness(role = 'owner', respond) {
  const calls = [], alerts = [], opened = [];
  const win = { currentUserRole: role, location: { origin: 'https://example.test' },
    alert: m => alerts.push(m),
    open() { const p = popup(); opened.push(p); return p; },
    sbClient: { rpc: async (name, args) => { calls.push([name, args]); return respond ? respond(name, args, calls) : { data: STATE, error: null }; } } };
  load(win);
  return { win, api: win.PMBillingDocs, calls, alerts, opened };
}
function popup() {
  const p = { closed: false, html: '', closes: 0,
    close() { this.closes++; this.closed = true; },
    document: { open() { p.html = ''; }, write(v) { p.html += v; }, close() {} } };
  return p;
}

// Objects made inside the sandbox have its own prototypes: compare their content.
const same = (a, b, m) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), m);

let passed = 0;
const pending = [];
function test(name, fn) { pending.push(async () => { await fn(); passed++; console.log('  ok  ' + name); }); }

const PAYMENTS = [
  { id: 'p1', date: '2026-07-24', reference: null, label: 'Payment received (Jul 24, 2026)', amount: 200000, source: 'self_payment' },
  { id: 'v2', date: '2026-10-02', reference: null, label: 'Payment received (Oct 2, 2026)', amount: 140000.5, source: 'self_payment' },
  { id: 'v1', date: '2026-11-13', reference: 'GC-123', label: 'Payment received (Nov 13, 2026) · Ref. GC-123', amount: 389000, source: 'manual_payment' },
];
const STATE = {
  project: { id: 'pa', name: 'Sample Residence', address: 'Quezon City', client_name: 'Sample Client', client_email: 'client@x.test', budget: 1000000 },
  received_from: 'Sample Client', received_by: 'Cristher Dacome',
  business: { name: "DAC'S Building Design Services", tin: '', address: 'Quezon City' },
  payment_details: { method: 'gcash', gcashNumber: '0917', gcashName: 'Sample Name' },
  payments: PAYMENTS, total_received: 729000.5, receipts: [],
};
const RECEIPT = {
  id: 'r1', project_id: 'pa', payment_id: 'v1', receipt_no: 'AR-202611-004', issued_on: '2026-11-18',
  billing_label: 'Payment received (Nov 13, 2026) · Ref. GC-123', amount: 389000,
  received_from: 'Sample Client', received_by: 'Cristher Dacome', business: STATE.business,
  payment_details: STATE.payment_details, voided_at: null, void_reason: null,
};
const withReceipts = (...receipts) => ({ ...STATE, receipts });
const { api } = harness();
const NOW = new Date(2026, 10, 18, 9, 30);
const page = (state = STATE, extra = {}) => api.requestPageHTML(state, { percent: 10, amount: 100000, preparedBy: 'Ana Cruz', now: NOW, ...extra });

console.log('\nWhich payments are paid');
test('paid amount follows the Total cash receipt rule', () => {
  assert.strictEqual(api.paidAmount({ status: 'verified', amountPaid: 0, paidAmount: 140000.5 }), 140000.5);
  assert.strictEqual(api.paidAmount({ status: 'verified', amountPaid: 0, paidAmount: 0, totalAmount: 9 }), 9);
  assert.strictEqual(api.paidAmount({ status: 'paid', amountPaid: 200000 }), 200000);
  assert.strictEqual(api.paidAmount({ status: 'partial', amountPaid: 5 }), 5);
  assert.strictEqual(api.paidAmount({ status: 'submitted', amountPaid: 7, paidAmount: 7 }), 0);
  assert.strictEqual(api.paidAmount({ status: 'rejected', paidAmount: 30000 }), 0);
  assert.strictEqual(api.isPaidRow({ status: 'verified', amountPaid: 1 }), true);
  assert.strictEqual(api.isPaidRow({ status: 'unpaid', totalAmount: 10000 }), false);
});

console.log('\nWhat pressing a receipt button offers');
test('planFor offers to issue, reopen, or void and re-issue', () => {
  const fresh = api.planFor(STATE, 'v1');
  assert.strictEqual(fresh.kind, 'new');
  assert.strictEqual(fresh.amount, 389000);
  same({ ...fresh.period }, { id: 'v1', label: 'Payment received (Nov 13, 2026) · Ref. GC-123' });
  assert.strictEqual(api.planFor(withReceipts(RECEIPT), 'v1').kind, 'issued');
  assert.strictEqual(api.planFor(withReceipts({ ...RECEIPT, amount: 390000 }), 'v1').kind, 'changed');
  assert.strictEqual(api.planFor(withReceipts({ ...RECEIPT, amount: 388999.99 }), 'v1').kind, 'changed');
  const old = { ...RECEIPT, id: 'r0', voided_at: '2026-11-17', void_reason: 'x' };
  same(api.planFor(withReceipts(old, RECEIPT), 'v1').voided.map(r => r.id), ['r0']);
});
test('a receipt whose payment is no longer paid: changed, nothing to re-issue', () => {
  const plan = api.planFor({ ...STATE, payments: PAYMENTS.filter(p => p.id !== 'v1'), receipts: [RECEIPT] }, 'v1');
  assert.strictEqual(plan.kind, 'changed');
  assert.strictEqual(plan.amount, 0);
  assert.strictEqual(plan.period.label, RECEIPT.billing_label);
  assert.strictEqual(plan.live.id, 'r1');
});
test('not paid and no receipt: nothing to issue', () => {
  assert.strictEqual(api.planFor(STATE, 's1').kind, 'not_paid');
});
test('pressing the receipt button opens the shared dialog with Project Management wording', async () => {
  const h = harness();
  const seen = [];
  h.win.BillingReceipts.openReceiptDialog = (state, plan, ops) => seen.push({ state, plan, ops });
  await h.api.openReceipt('pa', 'v1');
  same(h.calls, [['pmar_state', { p_project: 'pa' }]]);
  assert.strictEqual(seen.length, 1);
  assert.strictEqual(seen[0].plan.kind, 'new');
  assert.strictEqual(seen[0].ops.amountLabel, 'Amount paid');
  assert.strictEqual(seen[0].ops.noAmountText, 'This payment is no longer marked paid, so no new receipt can be issued.');
  assert.strictEqual(seen[0].ops.autoLine(seen[0].plan), 'Payment received (Nov 13, 2026) · Ref. GC-123', 'the Description box starts with the payment line');
});
test('issue and reissue with a typed description use 0118, still never an amount', async () => {
  const h = harness('owner', () => ({ data: RECEIPT, error: null }));
  await h.api.actions.issue(popup(), 'v1', 'Julienne Camba', 'Ana', undefined, 'Full Payment of the Down Payment (Nov 20, 2026)');
  await h.api.actions.reissue(popup(), 'r1', 'Wording', 'Julienne Camba', 'Ana', undefined, 'Down payment');
  same(h.calls, [
    ['pmar_issue_described', { p_payment: 'v1', p_received_from: 'Julienne Camba', p_received_by: 'Ana', p_description: 'Full Payment of the Down Payment (Nov 20, 2026)' }],
    ['pmar_reissue_described', { p_receipt: 'r1', p_reason: 'Wording', p_received_from: 'Julienne Camba', p_received_by: 'Ana', p_description: 'Down payment' }]]);
});
test('issue and reissue read the payment\'s method (0141), still never an amount', async () => {
  const h = harness('owner', () => ({ data: RECEIPT, error: null }));
  await h.api.actions.issue(popup(), 'v1', 'Julienne Camba', 'Ana', undefined, 'Line', null);
  await h.api.actions.reissue(popup(), 'r1', 'Wrong account', 'Julienne Camba', 'Ana', undefined, 'Line', 'bdo');
  same(h.calls, [
    ['pmar_issue_method', { p_payment: 'v1', p_received_from: 'Julienne Camba', p_received_by: 'Ana', p_description: 'Line', p_method: null }],
    ['pmar_reissue_method', { p_receipt: 'r1', p_reason: 'Wrong account', p_received_from: 'Julienne Camba', p_received_by: 'Ana', p_description: 'Line', p_method: 'bdo' }]]);
});
test('the receipt window asks the server for the payment\'s method', async () => {
  const h = harness('owner', (name) => ({ data: name === 'pmar_payment_method' ? 'cheque' : null, error: null }));
  const src = read('js/pm-billing-docs.js');
  const ops = src.slice(src.indexOf('const OPS'), src.indexOf('};', src.indexOf('const OPS')));
  assert(/paidVia:/.test(ops), 'OPS asks for Paid via');
  const m = await h.api.paymentMethod({ period: { id: 'v1' } });
  assert.strictEqual(m, 'cheque');
  same(h.calls, [['pmar_payment_method', { p_payment: 'v1' }]]);
  const none = harness('owner', () => ({ data: null, error: null }));
  assert.strictEqual(await none.api.paymentMethod({ period: { id: 'v2' } }), '', 'none saved reads as empty');
});
test('a database without 0141 says 0141, not 0116', () => {
  for (const fn of ['pmar_issue_method', 'pmar_reissue_method', 'pmar_payment_method']) {
    assert.strictEqual(api.refusalText({ code: 'PGRST202', message: 'Could not find the function public.' + fn }),
      'Recording the payment method needs database update 0141 applied first.', fn);
  }
  assert.strictEqual(api.refusalText({ message: 'PAID_VIA_UNKNOWN' }), 'That payment account is not on the list. Please refresh and choose again.');
});
test('only js/pm-billing-docs.js calls pmar_*; only js/billing-receipts.js calls ar_*', () => {
  const others = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js'));
  assert.deepStrictEqual(others.filter(f => f !== 'pm-billing-docs.js' && /\bpmar_[a-z_]+/.test(read('js/' + f))), [], 'pmar_ callers');
  assert.deepStrictEqual(others.filter(f => f !== 'billing-receipts.js' && /\bar_paid_via/.test(read('js/' + f))), [], 'ar_ callers');
});
test('a database without 0118 says so', () => {
  assert(/0118/.test(api.refusalText({ code: 'PGRST202', message: 'Could not find the function public.pmar_issue_described' })));
});

console.log('\nThe receipt page');
test("the receipt page is 0114's page, the payment line's date and reference as Payment Details rows", () => {
  const html = harness().win.BillingReceipts.receiptHTML(RECEIPT);
  for (const text of ['ACKNOWLEDGEMENT RECEIPT', 'AR-202611-004', '<td>1</td><td>Payment received</td>',
    '<td>Payment Date</td><td>Nov 13, 2026</td>', '<td>Reference No.</td><td>GC-123</td>', 'Sample Client']) {
    assert(html.includes(text), 'missing: ' + text);
  }
  assert.strictEqual(html.split('₱389,000.00').length - 1, 1, 'the total');
});

console.log('\nThe Billing Request page');
test('the Billing Request page carries the request, every payment and the total', () => {
  const html = page();
  for (const text of ['Billing Request', 'Please release the next billing funds to support continued project work. The breakdown below lists each payment received so far.',
    '10% of Project Budget', '₱100,000.00', 'Total Received', '₱729,000.50', 'Sample Client', 'client@x.test', 'Sample Residence',
    'Quezon City', 'Ana Cruz', 'Ref. GC-123', '₱200,000.00', '₱140,000.50', '₱389,000.00', 'Payments received']) {
    assert(html.includes(text), 'missing: ' + text);
  }
  assert(html.indexOf('Jul 24, 2026') < html.indexOf('Oct 2, 2026') && html.indexOf('Oct 2, 2026') < html.indexOf('Nov 13, 2026'), 'oldest first');
  for (const text of ['₱1,000,000.00', 'Spent', 'spent', 'Cover']) assert(!html.includes(text), 'must not show: ' + text);
});
test('the Billing Request carries a Reference, like Project Control\'s FLD- one', () => {
  const html = page({ ...STATE, project: { ...STATE.project, id: '4f1c9a2e-77b0-4c1d-9e2f-0a1b2c3d4e5f' } });
  assert(/<span>Reference<\/span><span>PM-4F1C9A<\/span>/.test(html), 'Reference PM-4F1C9A');
  assert(html.indexOf('Reference') < html.indexOf('Date issued'), 'Reference above Date issued');
  assert(!page({ ...STATE, project: { ...STATE.project, id: '' } }).includes('Reference'), 'no id, no Reference line');
});
test('the Billing Request prints with no payments yet', () => {
  const html = page({ ...STATE, payments: [], total_received: 0 });
  assert(html.includes('No payments received yet'));
  assert(/Total Received<\/th><td>₱0\.00/.test(html), 'Total Received ₱0.00');
});
test('printing hides the print button', () => {
  assert(/@media print\{[^]*\.toolbar\{display:none\}/.test(page()));
  assert(page().includes('window.print()'));
});
test('on paper Prepared by sits at the bottom of the A4 sheet', () => {
  assert(/@media print\{[^]*\.page\{[^}]*min-height:275mm/.test(page()), 'the page fills the sheet');
  assert(/\.spacer\{flex:1/.test(page()), 'the spacer takes the free space above Prepared by');
  assert(page().indexOf('class="spacer"') < page().indexOf('class="sigs"'), 'the spacer comes before the signature');
});
test('the Billing Request is from CV Builders: no DAC\'S name, logo or letterhead (owner, 11 Dec 2026)', () => {
  // Even where the DAC'S letterhead is loaded (admin.html loads print-utils.js) it is not used.
  const { win } = harness();
  win.dacsPrintHeader = () => '<div>DAC\'S BUILDING DESIGN SERVICES<img src="/assets/images/DACS-TRANSPARENT.png"></div>';
  const html = win.PMBillingDocs.requestPageHTML(STATE, { percent: 10, amount: 100000, preparedBy: '', now: NOW });
  assert(html.includes('<div class="lh-name">CV Builders</div>'), 'CV Builders heads the page');
  assert(html.includes('<span>CV Builders · Billing Request</span>'), 'and signs the footer');
  // The account holder's surname has "DAC" in it, so look for the company's name itself.
  assert(!/DAC'S|DAC&#39;S|Building Design|DACS-TRANSPARENT|dacs-signature/i.test(html), 'no DAC\'S name, tagline, logo or signature anywhere');
  assert.deepStrictEqual(html.match(/<img [^>]*>/g).map(img => img.match(/class="([^"]+)"/)[1]), ['pay-qr', 'esign'], 'its only pictures: the InstaPay card and the e-signature');
  assert(html.includes('<div class="lh-doc"><div class="lh-title">Billing Request</div></div>'), 'the document name stays on the right, with no line under it');
});

console.log('\nThe owner\'s layout (14 Dec 2026)');
test('the first column is Billing No., as wide as its heading', () => {
  const html = page();
  assert(html.includes('<th scope="col" class="no">Billing No.</th><th scope="col">Payment</th><th scope="col">Amount</th>'));
  assert(!html.includes('>No.</th>'), 'no bare No. heading');
  assert(html.includes('.bk .no{width:1%;white-space:nowrap}'), 'never wrapped');
  assert(html.includes('<td class="no">01</td>') && html.includes('<td class="no">03</td>'), 'rows still count 01, 02, 03');
});
test('no second title lines: the letterhead and the title stand alone', () => {
  const html = page();
  assert(!html.includes('Payments received · All time'), 'nothing under BILLING REQUEST');
  assert(html.includes('<div class="titlebar"><div><h1>Billing Request</h1></div>'), 'nothing under the title');
  assert(html.includes('<div class="sec eb g">Payments received</div>'), 'the table keeps its heading');
});
test('Payment details: CV Builders\' BDO account, the notes and the InstaPay card, after Total Received', () => {
  const html = page();
  for (const text of ['<div class="pay-h">Payment details</div>', '<dt>Bank</dt><dd>BDO</dd>', '<dt>Account name</dt><dd>CRISTHER DACOME</dd>',
    '<dt>Account no.</dt><dd>013570037929</dd>', 'BDO to BDO transfers are free. Fees may apply for non-BDO transfers.<br>Please send proof of payment after every transfer.',
    '<img class="pay-qr" alt="BDO InstaPay QR code" src="https://example.test/assets/images/bdo-instapay-qr.png?v=20261206a" onerror="this.style.display=\'none\'">']) {
    assert(html.includes(text), 'missing: ' + text);
  }
  assert(html.indexOf('Total Received') < html.indexOf('class="pay"') && html.indexOf('class="pay"') < html.indexOf('class="sigs"'), 'between the table and Prepared by');
  assert(html.includes('body.pdf .pay{break-inside:avoid}'), 'never split across pages');
  assert(fs.existsSync(path.join(ROOT, 'assets/images/bdo-instapay-qr.png')), 'the card is in the site');
});
test('LACECS: its name heads the page and signs the footer, and its own BDO card prints (owner, 15 Dec 2026)', () => {
  const html = page(STATE, { from: 'LACECS' });
  assert(html.includes('<div class="lh-name">LACECS</div>'), 'LACECS heads the page');
  assert(html.includes('<span>LACECS · Billing Request</span>'), 'and signs the footer');
  assert(!html.includes('CV Builders'), 'no CV Builders name anywhere');
  assert(html.includes('<img class="pay-qr" alt="BDO InstaPay QR code" src="https://example.test/assets/images/bdo-instapay-qr-lacecs.png?v=20261215a" onerror="this.style.display=\'none\'">'), 'the LACECS card');
  assert(!html.includes('bdo-instapay-qr.png'), 'not the CV Builders card');
  assert(html.includes('<dt>Account name</dt><dd>CRISTHER DACOME</dd>') && html.includes('<dt>Account no.</dt><dd>013570037929</dd>'), 'the same BDO account');
  assert(html.includes('filename:"Billing Request - Sample Residence - LACECS"+\'.pdf\''), 'saved under its own file name');
  assert(page().includes('filename:"Billing Request - Sample Residence"+\'.pdf\''), 'CV Builders\' file name is unchanged');
});
test('both cards stay in the site: adding LACECS never replaced the CV Builders card', () => {
  for (const file of ['assets/images/bdo-instapay-qr.png', 'assets/images/bdo-instapay-qr-lacecs.png']) {
    assert(fs.existsSync(path.join(ROOT, file)), file);
  }
  const BR = harness().win.BillingReceipts;
  assert.strictEqual(BR.requestFrom().name, 'CV Builders', 'CV Builders is the default');
  for (const from of [undefined, '', 'cv builders', 'Someone Else']) {
    const html = page(STATE, { from });
    assert(html.includes('<div class="lh-name">CV Builders</div>') && html.includes('/assets/images/bdo-instapay-qr.png?v=20261206a'), 'CV Builders and its card: ' + from);
  }
  assert(page(STATE, { from: ' lacecs ' }).includes('<div class="lh-name">LACECS</div>'), 'matched without case or spaces');
  assert.strictEqual(BR.requestPayBoxHTML(), BR.requestPayBoxHTML('CV Builders'), 'Project Control (no company) prints the CV Builders card as before');
});
test('the percentage window asks who the request is from, kept per project; Continue prints it', async () => {
  const h = harness();
  let o;
  h.win.BillingReceipts.askRequestPercent = opts => { o = opts; };
  await h.api.openBillingRequest('pa');
  assert.strictEqual(o.fromKey, 'dacs.billingRequest.from.pm.pa', 'one key per project');
  await o.onContinue(40, 'LACECS', 'Matt19 Food and Beverage House', 'LACECS');
  assert(h.opened[0].html.includes('<div class="lh-name">LACECS</div>') && h.opened[0].html.includes('bdo-instapay-qr-lacecs.png'));
  assert(/o\.fromKey \? '<label for="brFrom"/.test(brSource), 'the choice shows only when a key is given');
  assert(!read('js/portal-app.compiled.js').includes('fromKey'), 'Project Control\'s request does not ask (it stays DAC\'S with the CV Builders card)');
});
test('the box, its rules and the e-signature are the shared ones, so both Billing Requests match', () => {
  const BR = harness().win.BillingReceipts;
  const html = page();
  assert(html.includes(BR.requestPayBoxHTML()) && html.includes(BR.requestExtrasCSS) && html.includes(BR.requestSignHTML()));
  assert(!/PAY_TO|013570037929|E-Sign\.jpg/.test(source), 'no copy of the account or the signature in this file');
  const pc = read('js/portal-app.compiled.js');
  for (const fn of ['requestPayBoxHTML()', 'requestSignHTML()', 'requestExtrasCSS', 'requestExtrasPaperCSS(manyRows)']) {
    assert(pc.includes('receipts.' + fn), 'Project Control uses ' + fn);
  }
  assert(!/013570037929|E-Sign\.jpg/.test(pc), 'and keeps no copy of its own');
});
test('the account is the one every quotation prints (js/quotation-print.js PAYMENT)', () => {
  const qt = read('js/quotation-print.js');
  const block = qt.slice(qt.indexOf('const PAYMENT = {'), qt.indexOf('};', qt.indexOf('const PAYMENT = {')));
  const field = (src, key) => (src.match(new RegExp('\\b' + key + ':\\s*\'([^\']*)\'')) || [])[1];
  const shared = brSource.slice(brSource.indexOf('const REQUEST_PAY_TO = {'), brSource.indexOf('};', brSource.indexOf('const REQUEST_PAY_TO = {')));
  for (const key of ['bank', 'name', 'number', 'qr', 'note', 'remind']) {
    assert(field(block, key), 'quotation PAYMENT.' + key);
    assert.strictEqual(field(shared, key), field(block, key), key);
  }
});
test('the e-signature sits above the Prepared by name', () => {
  const html = page();
  const sig = '<img class="esign" alt="" src="https://example.test/assets/images/E-Sign.jpg?v=20261214a" onerror="this.style.display=\'none\'">';
  assert(html.includes('<div class="eb">Prepared by</div>' + sig + '<div class="line">Ana Cruz</div>'));
  assert(/\.line\{position:relative;/.test(html), 'the name is drawn over the signature\'s lower edge');
  assert(fs.existsSync(path.join(ROOT, 'assets/images/E-Sign.jpg')), 'the e-signature is in the site');
});
test('no page address (a test window): the pictures are left out, the words stay', () => {
  const { win } = harness();
  delete win.location;
  const html = win.PMBillingDocs.requestPageHTML(STATE, { percent: 10, amount: 100000, preparedBy: 'Ana Cruz', now: NOW });
  assert(!html.includes('<img'), 'no picture without a full address');
  assert(html.includes('<dt>Account no.</dt><dd>013570037929</dd>') && html.includes('<div class="line">Ana Cruz</div>'));
});
test('from 4 payments on, one line each and a smaller card, so the sheet still fits one page', () => {
  const rows = n => Array.from({ length: n }, (_, i) => ({ ...PAYMENTS[0], id: 'p' + i }));
  const three = page({ ...STATE, payments: rows(3) }), four = page({ ...STATE, payments: rows(4) });
  assert(!three.includes('.bk small{display:inline;margin-left:8px}') && three.includes('.pay-qr{width:120px}'), '3 payments: two lines each, full-size card');
  assert(four.includes('.bk small{display:inline;margin-left:8px}') && four.includes('.pay-qr{width:90px}'), '4 payments: one line each, smaller card');
});
test('Requested to: the client\'s company under the name when typed, else the email', () => {
  const typed = page(STATE, { company: '  Matt19 Food and Beverage House ' });
  assert(typed.includes('<div class="eb">Requested to</div><div class="n">Sample Client</div><div class="d">Matt19 Food and Beverage House</div>'));
  assert(!typed.includes('client@x.test'), 'the company takes the email\'s place');
  assert(page(STATE, { company: '' }).includes('<div class="n">Sample Client</div><div class="d">client@x.test</div>'));
  const noEmail = page({ ...STATE, project: { ...STATE.project, client_email: '' } }, { company: '' });
  assert(noEmail.includes('<div class="n">Sample Client</div></div>'), 'neither: just the name');
  assert(page(STATE, { company: '<b>' }).includes('<div class="d">&lt;b&gt;</div>'), 'escaped');
});
test('the percentage window asks for the company, kept per project; Continue prints it', async () => {
  const h = harness();
  let o;
  h.win.BillingReceipts.askRequestPercent = opts => { o = opts; };
  await h.api.openBillingRequest('pa');
  assert.strictEqual(o.companyKey, 'dacs.billingRequest.company.pm.pa', 'one key per project');
  await o.onContinue(40, 'CV Builders', 'Matt19 Food and Beverage House');
  assert(h.opened[0].html.includes('<div class="d">Matt19 Food and Beverage House</div>'));
  assert(h.opened[0].html.includes('<div class="line">CV Builders</div>'));
  assert(/o\.companyKey \? '<label for="brCompany"/.test(brSource), 'the box shows only when a key is given');
  assert(read('js/portal-app.compiled.js').includes('companyKey: "dacs.billingRequest.company.pc." + project.id'),
    'Project Control asks too (14 Dec 2026), under its own key, so a PM and a PC project never share one');
});
test('Download PDF sits beside Print / Save PDF and saves the same page as a file', () => {
  const html = page();
  assert(html.includes('<button type="button" id="dlPdf">Download PDF</button><button type="button" class="ghost" onclick="window.print()">Print / Save PDF</button>'), 'both buttons');
  assert(html.includes(harness().win.BillingReceipts.downloadPdfScript('Billing Request - Sample Residence')), 'the receipt\'s download, named after the project');
  assert(html.includes('html2pdf(page,'), 'saves through html2pdf');
  assert(/body\.pdf \.page\{width:794px;max-width:none;min-height:1118px;margin:0;padding:38px/.test(html), 'the file is one A4 sheet with the paper margins');
  assert(html.includes('body.pdf .sigs,body.pdf .foot,body.pdf .bk tr{break-inside:avoid}'), 'the file gets the same tight rules as the printed page');
  const named = page({ ...STATE, project: { ...STATE.project, name: 'A/B: "C" <D>' } });
  assert(named.includes('filename:"Billing Request - A B C D"+\'.pdf\''), 'characters a file name cannot hold are dropped, so the script stays safe');
});
test('the Billing Request page escapes every typed text', () => {
  const html = page({ ...STATE, project: { ...STATE.project, client_name: 'A<b>&"\'', name: "DAC'S <i>" },
    payments: [{ ...PAYMENTS[2], reference: '<script>' }] }, { preparedBy: '<img src=x>' });
  // The page's one script is its own Download PDF, after the sheet; nothing typed may add another.
  assert.strictEqual((html.match(/<script>/g) || []).length, 1, 'only the Download PDF script');
  assert(html.indexOf('<script>') > html.lastIndexOf('</div>'), 'and it sits after the page');
  const typed = html.slice(0, html.indexOf('<script>'));
  for (const raw of ['A<b>', '<i>', '<script>', '<img src=x>']) assert(!typed.includes(raw), 'raw: ' + raw);
  for (const safe of ['A&lt;b&gt;&amp;&quot;&#39;', 'DAC&#39;S &lt;i&gt;', '&lt;script&gt;', '&lt;img src=x&gt;']) assert(html.includes(safe), 'escaped: ' + safe);
});
test('a client with no name falls back to the email; with neither, the box is left out', () => {
  assert(page({ ...STATE, project: { ...STATE.project, client_name: '' } }).includes('client@x.test'));
  assert(!page({ ...STATE, project: { ...STATE.project, client_name: '', client_email: '' } }).includes('Requested to'));
});

console.log('\nThe percentage');
test('over-budget warnings use the spec wording', () => {
  assert.strictEqual(api.requestWarning(1000000, 950000, 100000),
    'This request is over what is left of the Project Budget (₱50,000.00). You can still continue.');
  assert.strictEqual(api.requestWarning(1000000, 1000000, 1),
    'This project has already received its full Project Budget, so this request goes over it. You can still continue.');
  assert.strictEqual(api.requestWarning(1000000, 900000, 100000), '');
});
test('remaining and percentages for the percentage window', () => {
  const BR = harness().win.BillingReceipts;
  same(BR.requestSummary(778000, 389000, 10),
    { receivedPct: '50%', remaining: 389000, remainingPct: '50%', amount: 77800, after: 311200, afterPct: '40%' });
  same(BR.requestSummary(300000, 100000, 0),
    { receivedPct: '33.33%', remaining: 200000, remainingPct: '66.67%', amount: 0, after: 200000, afterPct: '66.67%' });
  same(BR.requestSummary(1000, 1200, 10),
    { receivedPct: '120%', remaining: 0, remainingPct: '0%', amount: 100, after: 0, afterPct: '0%' }, 'over budget never goes below zero');
  assert.strictEqual(BR.requestSummary(0, 5, 10).remainingPct, '', 'no budget, no percentage');
});
test('the PM window shows received and remaining with their share of the Project Budget', () => {
  const BR = harness().win.BillingReceipts;
  const o = { contract: 778000, allocated: 389000, contractLabel: 'Project Budget', allocatedLabel: 'Total received so far', showRemaining: true };
  const top = BR.percentWindowTop(o).replace(/<[^>]+>/g, '');
  for (const s of ['Project Budget: ₱778,000.00', 'Total received so far: ₱389,000.00 (50% of Project Budget)',
                   'Remaining: ₱389,000.00 (50% of Project Budget)']) assert(top.includes(s), 'missing: ' + s);
  assert.strictEqual(BR.percentPreviewText(o, 10),
    'Requested amount: ₱77,800.00. Remaining after this request: ₱311,200.00 (40% of Project Budget)');
});
test("Project Control's percentage window: allocated share and Contract less allocated funds, never \"Remaining\" (owner, 14 Dec 2026)", () => {
  const BR = harness().win.BillingReceipts;
  // Without the options the window still reads as it did: the two figures, no shares.
  const plain = BR.percentWindowTop({ contract: 6600000, allocated: 5940000 }).replace(/<[^>]+>/g, '');
  assert(plain.includes('Project Budget (contract): ₱6,600,000.00') && plain.includes('Total Allocated so far: ₱5,940,000.00'));
  assert(!plain.includes('Remaining') && !plain.includes('%'));
  // What Project Control passes: contract − Fund Allocated under its money-rules name.
  const o = { contract: 6600000, allocated: 5940000, showRemaining: true, remainingLabel: 'Contract less allocated funds', shareLabel: 'the contract' };
  const top = BR.percentWindowTop(o).replace(/<[^>]+>/g, '');
  for (const s of ['Project Budget (contract): ₱6,600,000.00', 'Total Allocated so far: ₱5,940,000.00 (90% of the contract)',
                   'Contract less allocated funds: ₱660,000.00 (10% of the contract)']) assert(top.includes(s), 'missing: ' + s + ' in ' + top);
  assert(!/\bRemaining\b/.test(top), 'Project Control never says "Remaining": ' + top);
  assert.strictEqual(BR.percentPreviewText(o, 5),
    'Requested amount: ₱330,000.00. Contract less allocated funds after this request: ₱330,000.00 (5% of the contract)');
  assert(!/\bRemaining\b/.test(BR.percentPreviewText(o, 5)));
  assert(/showRemaining: true, remainingLabel: PF_LABELS\.contractLessAllocated, shareLabel: "the contract"/.test(read('js/portal-app.compiled.js')),
    'Project Control asks for the shares under its own name');
});
test('the percentage window says Project Budget and Total received so far', async () => {
  const h = harness();
  const asked = [];
  h.win.BillingReceipts.askRequestPercent = o => asked.push(o);
  await h.api.openBillingRequest('pa');
  assert.strictEqual(asked.length, 1);
  const o = asked[0];
  same([o.projectName, o.contract, o.allocated, o.contractLabel, o.allocatedLabel, o.showRemaining],
    ['Sample Residence', 1000000, 729000.5, 'Project Budget', 'Total received so far', true]);
  assert.strictEqual(o.warning, h.api.requestWarning);
});
test('continuing re-reads the project and prints the page in the window it opened', async () => {
  const h = harness();
  let onContinue;
  h.win.BillingReceipts.askRequestPercent = o => { onContinue = o.onContinue; };
  await h.api.openBillingRequest('pa');
  await onContinue(10, 'Ana Cruz');
  assert.strictEqual(h.opened.length, 1);
  same(h.calls.map(c => c[0]), ['pmar_state', 'pmar_state']);
  assert(h.opened[0].html.includes('₱100,000.00') && h.opened[0].html.includes('Ana Cruz'));
});
test('no Project Budget: message, no window', async () => {
  for (const budget of [null, 0]) {
    const h = harness('owner', () => ({ data: { ...STATE, project: { ...STATE.project, budget } }, error: null }));
    let asked = 0;
    h.win.BillingReceipts.askRequestPercent = () => { asked++; };
    await h.api.openBillingRequest('pa');
    same(h.alerts, ['This project has no Project Budget yet, so a percentage cannot be worked out.']);
    assert.strictEqual(h.opened.length, 0);
    assert.strictEqual(asked, 0);
  }
});
test('a failed fresh read closes the window and prints nothing', async () => {
  const h = harness('owner', (name, args, calls) => calls.length > 1 ? { data: null, error: { message: 'network down' } } : { data: STATE, error: null });
  let onContinue;
  h.win.BillingReceipts.askRequestPercent = o => { onContinue = o.onContinue; };
  await h.api.openBillingRequest('pa');
  await onContinue(10, '');
  assert.strictEqual(h.opened[0].closed, true);
  assert(!h.opened[0].html.includes('<table'));
  same(h.alerts, ['Could not prepare the billing request. Please refresh and try again.']);
});

console.log('\nTalking to the server');
test('refusals read in plain words', () => {
  assert.strictEqual(api.refusalText({ message: 'NOT_PAID' }), 'This payment is not marked paid, so there is nothing to acknowledge.');
  assert.strictEqual(api.refusalText({ message: 'OWNER_ONLY' }), 'Only owner accounts can do this.');
  assert(/already voided/.test(api.refusalText({ message: 'ALREADY_VOID' })));
  for (const e of [{ code: 'PGRST202', message: 'Could not find the function public.pmar_state' }, { message: 'relation "pm_billing_receipts" does not exist' }]) {
    assert.strictEqual(api.refusalText(e), 'Acknowledgement Receipts in Project Management need database update 0116 applied first.');
  }
});
test('issue and reissue call only pmar_ functions with no amount', async () => {
  const h = harness('owner', () => ({ data: RECEIPT, error: null }));
  const p1 = popup(), p2 = popup();
  await h.api.actions.issue(p1, 'v1', 'Sample Client', 'Ana');
  await h.api.actions.reissue(p2, 'r1', 'Amount corrected', 'Sample Client', 'Ana');
  same(h.calls, [
    ['pmar_issue', { p_payment: 'v1', p_received_from: 'Sample Client', p_received_by: 'Ana' }],
    ['pmar_reissue', { p_receipt: 'r1', p_reason: 'Amount corrected', p_received_from: 'Sample Client', p_received_by: 'Ana' }]]);
  assert(h.calls.every(([, args]) => Object.keys(args).every(k => !/amount/i.test(k))));
  assert(p1.html.includes('AR-202611-004') && p2.html.includes('ACKNOWLEDGEMENT RECEIPT'));
});
test('a refusal closes the window and says why', async () => {
  const h = harness('owner', () => ({ data: null, error: { code: 'P0001', message: 'NOT_PAID' } }));
  const p = popup();
  await assert.rejects(h.api.actions.issue(p, 's1', 'A', 'B'), /not marked paid/);
  assert.strictEqual(p.closed, true);
});
test('staff and other roles open nothing', async () => {
  for (const role of ['staff', 'worker', 'client', '', null]) {
    const h = harness(role);
    let asked = 0, dialogs = 0;
    h.win.BillingReceipts.askRequestPercent = () => { asked++; };
    h.win.BillingReceipts.openReceiptDialog = () => { dialogs++; };
    await h.api.openReceipt('pa', 'v1');
    await h.api.openBillingRequest('pa');
    same([h.calls.length, h.opened.length, asked, dialogs], [0, 0, 0, 0], String(role));
  }
});

console.log('\nWhere it stands in the app');
test('only pm-billing-docs.js calls pmar_, and no money file mentions the PM receipts', () => {
  const offenders = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js') && f !== 'pm-billing-docs.js')
    .filter(f => /\bpmar_/.test(read('js/' + f)));
  same(offenders, []);
  for (const f of ['portal-app.compiled.js', 'expenses-module.js', 'pm-sharing.js', 'warranty-fund.js', 'cash-advance.js', 'project-finance.js']) {
    assert(!/pm_billing_receipt|pmar_|PMBillingDocs/.test(read('js/' + f)), f);
  }
});
test('the module writes to nothing but its own server functions', () => {
  assert(!/\.collection\(|\.from\(|\.insert\(|\.upsert\(|\.delete\(|\.update\(/.test(source));
});
test("Project Control's dialogs and window keep their wording", () => {
  assert(/amountLabel: 'Fund Allocated'/.test(brSource), 'PC dialogs say Fund Allocated');
  assert(brSource.includes("noAmountText: 'A new receipt can be issued once this billing has Fund Allocated.'"));
  assert(brSource.includes("o.contractLabel || 'Project Budget (contract)'"));
  assert(brSource.includes("o.allocatedLabel || 'Total Allocated so far'"));
});
test('admin.html loads the module right after billing-receipts.js', () => {
  const admin = read('admin.html');
  const at = (re) => { const m = admin.match(re); return m ? m.index : -1; };
  const br = at(/<script src="js\/billing-receipts\.js\?v=\d{8}[a-z]"><\/script>/);
  const pm = at(/<script src="js\/pm-billing-docs\.js\?v=\d{8}[a-z]"><\/script>/);
  assert(br > 0 && pm > br, 'order');
  assert(pm < admin.indexOf('js/pm-admin.js'), 'before pm-admin.js');
});

(async () => {
  for (const run of pending) await run();
  console.log(`\nPM billing documents: ${passed} passed`);
})().catch(error => { console.error(error); process.exitCode = 1; });
