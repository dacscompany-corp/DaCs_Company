'use strict';
// The Billing Request page (the amount requested, each billing's amount and the
// total allocated), the buttons on the Billing Periods screen, and its Total
// Spent. Runs the real code, against data shaped like the live tables.
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const source = fs.readFileSync('js/portal-app.compiled.js', 'utf8');
const start = source.indexOf('function _pcBillingRequestHTML(');
assert(start >= 0, 'percentage request renderer exists');
const end = source.indexOf('\nasync function ', start);
const ctx = { Date, window: {}, pfDownpaymentName: require('../js/project-finance.js').pfDownpaymentName };
vm.createContext(ctx);
// The real billing names, so the page is checked against what the client will read.
const NAMES = source.slice(source.indexOf('const FUNDING_LBLS'), source.indexOf('\n', source.indexOf('function _pcBillingWhen(')));
vm.runInContext(NAMES + '\n' + source.slice(start, end), ctx);

// The one formula for the requested amount lives in the receipts module.
const receiptsWindow = { location: { origin: '' } };
const receiptsCtx = { window: receiptsWindow, console, Date, Number, String, Promise };
vm.createContext(receiptsCtx);
vm.runInContext(fs.readFileSync('js/billing-receipts.js', 'utf8'), receiptsCtx);
const receipts = receiptsWindow.BillingReceipts;
ctx.window.BillingReceipts = receipts;   // as in admin.html: Download PDF comes from the receipts module

const REQUEST = { percent: 10, amount: 660000 };
const render = (budget, request = REQUEST) => ctx._pcBillingRequestHTML({ name: '<Project>', id: 'f' },
  [{ id: 'p', fundingType: 'progress', billingNumber: 1, month: 'November', year: 2026, monthlyBudget: budget }], request);
const visible = html => html.replace(/<style>.*<\/style>/s, '');
assert.doesNotMatch(render(0), /NaN|Infinity/);
// The billing's amount and the total allocated show. Spending is not on this page at all.
assert.match(render(1000), /Progress Billing #1<small>November 2026<\/small><\/th><td>₱1,000\.00/);
assert.match(render(1000), /Total Allocated<\/th><td>₱1,000\.00/);
assert.doesNotMatch(visible(render(1000)), /fund position|Overall billing|Used|Remaining/, 'the Overall fund position box is gone');
assert.strictEqual((visible(render(1000)).match(/%/g) || []).length, 1, 'the only percentage on the page is the one requested');
assert.match(render(1000), /&lt;Project&gt;/);
// The amount being requested: the percentage set first, and the pesos it comes to.
assert.match(render(1000), /Requested this billing/);
assert.match(render(1000), /10% of Project Budget.*₱660,000\.00/);
assert.match(render(1000, { percent: 12.5, amount: 275000 }), /12\.5% of Project Budget.*₱275,000\.00/);
assert(render(1000).indexOf('Requested this billing') < render(1000).indexOf('<table'), 'the request comes before the breakdown');
// Design 1b: one formal page.
assert.doesNotMatch(render(1000), /Requested to|____/, 'no client on record: the Requested to box is left out');
assert.match(render(1000, { ...REQUEST, preparedBy: 'Ana <b>Cruz</b>' }), /<div class="line">Ana &lt;b&gt;Cruz&lt;\/b&gt;<\/div>/, 'the typed name sits on the signature line, escaped');
assert.match(render(1000), /<div class="line"><\/div>/, 'left blank, the line is signed by hand');
for (const text of ['Date issued', 'Billing breakdown', 'No.', 'Prepared by', 'Signature over printed name', 'Generated ']) {
  assert(render(1000).includes(text), 'design 1b needs: ' + text);
}
assert.match(render(1000), /<td class="no">01<\/td>/, 'billings are numbered');
assert.doesNotMatch(render(1000), /Received by|Percentages use/, 'design 1b has no Received by line and no explanation note');
assert.match(render(1000), /print-color-adjust:exact/, 'the shaded box must survive Save as PDF');
assert.match(render(1000), /@media print\{.*\.toolbar\{display:none\}/, 'the print button never prints');
assert.match(render(1000), /@media print\{.*\.sigs,\.foot,\.bk tr\{break-inside:avoid\}/, 'the signature and footer never split across pages');
assert.match(render(1000), /@media print\{.*\.page\{[^}]*min-height:275mm/, 'on paper the page fills the A4 sheet, so Prepared by sits at the bottom');
assert.match(render(1000), /\.spacer\{flex:1/, 'the spacer takes the free space above Prepared by');
// Download PDF (11 Dec 2026): the receipt's download, beside Print / Save PDF.
assert.match(render(1000), /<button type="button" id="dlPdf">Download PDF<\/button><button type="button" class="ghost" onclick="window\.print\(\)">Print \/ Save PDF<\/button>/, 'both buttons');
assert(render(1000).includes(receipts.downloadPdfScript('Billing Request - Project')), 'the shared download, named after the project (unsafe characters dropped)');
assert.match(render(1000), /@media print\{.*\.toolbar\{display:none\}/, 'neither button prints');
assert.match(render(1000), /body\.pdf \.page\{width:794px;max-width:none;min-height:1118px;margin:0;padding:38px/, 'the file is one A4 sheet with the paper margins');
assert.match(render(1000), /body\.pdf \.sigs,body\.pdf \.foot,body\.pdf \.bk tr\{break-inside:avoid\}/, 'the file gets the same tight rules as the printed page');
const noReceipts = (() => { const saved = ctx.window.BillingReceipts; delete ctx.window.BillingReceipts;
  try { return render(1000); } finally { ctx.window.BillingReceipts = saved; } })();
assert(!noReceipts.includes('dlPdf') && noReceipts.includes('window.print()'), 'without the receipts module: no dead Download button, Print still works');
assert(!noReceipts.includes('class="pay"') && noReceipts.includes('Total Allocated'), 'without the receipts module: no Payment details box, the rest still prints');
const withBillings = n => ctx._pcBillingRequestHTML({ name: 'P', id: 'f' }, Array.from({ length: n }, (_, i) =>
  ({ id: 'p' + i, fundingType: 'progress', billingNumber: i + 1, month: 'November', year: 2026, monthlyBudget: 1000 })), REQUEST);
// Payment details takes room (owner's layout, 14 Dec 2026), so lists go on one line from 4 billings.
assert.doesNotMatch(withBillings(3), /\.bk small\{display:inline/, 'up to 3 billings keep the two-line rows on paper');
assert.match(withBillings(3), /@media print\{.*\.pay-qr\{width:120px\}/, 'and the full-size card');
assert.match(withBillings(4), /@media print\{.*\.bk small\{display:inline/, 'longer lists go on one line so the request stays on one sheet');
assert.match(withBillings(4), /@media print\{.*\.pay-qr\{width:90px\}/, 'with a smaller card');

// The owner's layout (14 Dec 2026), the same as Project Management's: Billing No., no second
// title lines, Requested to with the client's company, Payment details and the e-signature.
assert(render(1000).includes('<th scope="col" class="no">Billing No.</th><th scope="col">Billing</th><th scope="col">Amount</th>'), 'Billing No. heads the first column');
assert(!render(1000).includes('>No.</th>'), 'no bare No. heading');
assert(render(1000).includes('.bk .no{width:1%;white-space:nowrap}'), 'as wide as its heading');
assert(render(1000).includes('<div class="titlebar"><div><h1>Billing Request</h1></div>'), 'nothing under the title');
assert(render(1000).includes('<div class="sec eb g">Billing breakdown</div>'), 'the table keeps its heading');
const client = { name: 'P', id: 'f', clientName: 'Client', clientEmail: 'c@x.test' };
const oneBilling = [{ id: 'p', fundingType: 'progress', billingNumber: 1, month: 'November', year: 2026, monthlyBudget: 1000 }];
assert(ctx._pcBillingRequestHTML(client, oneBilling, { ...REQUEST, company: ' Matt19 Food and Beverage House ' })
  .includes('<div class="eb">Requested to</div><div class="n">Client</div><div class="d">Matt19 Food and Beverage House</div>'), 'the typed company under the name');
assert(ctx._pcBillingRequestHTML(client, oneBilling, REQUEST).includes('<div class="n">Client</div><div class="d">c@x.test</div>'), 'none typed: the email, as before');
assert(ctx._pcBillingRequestHTML(client, oneBilling, { ...REQUEST, company: '<b>' }).includes('<div class="d">&lt;b&gt;</div>'), 'escaped');
const paid = render(1000);
assert(paid.includes(receipts.requestPayBoxHTML()), 'the shared Payment details box');
for (const text of ['<dt>Bank</dt><dd>BDO</dd>', '<dt>Account name</dt><dd>CRISTHER DACOME</dd>', '<dt>Account no.</dt><dd>013570037929</dd>']) {
  assert(paid.includes(text), 'Payment details: ' + text);
}
assert(paid.indexOf('Total Allocated') < paid.indexOf('class="pay"') && paid.indexOf('class="pay"') < paid.indexOf('class="sigs"'), 'between the table and Prepared by');
assert(paid.includes(receipts.requestExtrasCSS), 'with its screen rules');
assert(/\.line\{position:relative;/.test(paid), 'the name is drawn over the signature\'s lower edge');
receiptsWindow.location.origin = 'https://example.test';
try {
  const pictures = render(1000);
  assert(pictures.includes('<img class="pay-qr" alt="BDO InstaPay QR code" src="https://example.test/assets/images/bdo-instapay-qr.png?v='), 'the InstaPay card');
  assert(pictures.includes('<div class="eb">Prepared by</div><img class="esign" alt="" src="https://example.test/assets/images/E-Sign.jpg?v='), 'the e-signature above the name');
} finally { receiptsWindow.location.origin = ''; }
assert(!paid.includes('<img'), 'no page address: no pictures, the words stay');
assert.match(render(1000), /<h1>Billing Request<\/h1>/);
assert.match(render(1000), /Please release the next billing funds/);
assert.doesNotMatch(render(1000), /Acknowledgement Receipt|I acknowledge/);

// Each client billing with its amount, in date order, then the total allocated.
const overall = ctx._pcBillingRequestHTML({ name: 'P', id: 'f' }, [
  { id: 'q', fundingType: 'progress', billingNumber: 2, month: 'December', year: 2026, monthlyBudget: 3000 },
  { id: 'p', fundingType: 'mobilization', month: 'October', year: 2026, monthlyBudget: 1000 },
  { id: 'd', fundingType: 'downpayment', month: 'November', year: 2026, monthlyBudget: 0 },
  { id: 'cover', fundingType: 'president', month: 'November', year: 2026, monthlyBudget: 750 }
], REQUEST);
assert.match(overall, /Mobilization<small>October 2026<\/small><\/th><td>₱1,000\.00/);
assert.match(overall, /Downpayment<small>November 2026<\/small><\/th><td>₱0\.00/);
assert.match(overall, /Progress Billing #2<small>December 2026<\/small><\/th><td>₱3,000\.00/);
assert.match(overall, /Total Allocated<\/th><td>₱4,000\.00/);
assert(overall.indexOf('Mobilization') < overall.indexOf('Downpayment') && overall.indexOf('Downpayment') < overall.indexOf('Progress Billing #2'), 'date order');
assert.doesNotMatch(overall, /Cover|₱750\.00/);
assert.match(overall, /Please release the next billing funds/);
assert.throws(() => ctx._pcBillingRequestHTML({ name: 'P', id: 'f' },
  [{ id: 'cover', fundingType: 'president', monthlyBudget: 500 }], REQUEST), /No client billing/);

const realPrintSource = source.slice(source.indexOf('async function _pcPrintBillingRequest('), source.indexOf('\nfunction BillingPeriodsDrill('));
async function testLoadingPath() {
  const tables = {
    folders: [{ id: 'abcdef123', userId: 'owner', name: 'Test project', description: 'Quezon City', clientEmail: 'client@example.test' }],
    projects: [{ id: 'p1', folderId: 'abcdef123', month: 'November', year: 2026, fundingType: 'progress', billingNumber: 1 },
      { id: 'p0', folderId: 'abcdef123', month: 'October', year: 2026, fundingType: 'progress', billingNumber: 2 },
      { id: 'cover', folderId: 'abcdef123', month: 'November', year: 2026, fundingType: 'president' }],
    projectBudgets: [{ id: 'p1', monthlyBudget: 1000 }, { id: 'p0', monthlyBudget: 1000 }],
    folderBudgets: [{ id: 'abcdef123', totalBudget: 5000 }],
    clientUsers: [{ id: 'client', email: 'client@example.test', firstName: 'Client', lastName: '<Name>' }]
  };
  Object.entries(tables).forEach(([name, rows]) => { if (name !== 'clientUsers') rows.forEach(row => { row.userId = 'owner'; }); });
  async function run(options = {}) {
    let html = '', closed = false, opened = 0, writes = 0;
    const reads = [];
    const popup = { closed: false, close() { closed = true; }, document: {
      open() { html = ''; }, write(value) { html += value; }, close() {}
    } };
    const snap = row => ({ id: row && row.id, exists: !!row, data: () => row });
    const env = { Date, shortRef: (prefix, id) => prefix + '-' + id.slice(0, 6).toUpperCase(),
      console: { error() {} },
      window: { currentUserRole: options.role || 'owner', open() { opened++; return popup; }, alert() {}, BillingReceipts: receipts,
        dacsPrintHeader: () => '<header>DAC’S BUILDING DESIGN SERVICES<img alt="Logo"></header>' },
      db: { collection(name) {
        let id, predicates = [];
        const q = { doc(value) { id = value; return q; }, where(key, op, value) { predicates.push(r => r[key] === value); return q; },
          omit() { return q; }, async get() {
            reads.push(name);
            if (options.fail === name) throw Error('Read failed');
            if (options.revoke && name === 'projectBudgets') env.window.currentUserRole = 'staff';
            const rows = options.noContract && name === 'folderBudgets' ? [] : tables[name];
            assert(rows, 'unexpected collection: ' + name);
            return id ? snap(rows.find(r => r.id === id)) : { docs: rows.filter(r => predicates.every(test => test(r))).map(snap) };
          } };
        return new Proxy(q, { get(target, key) {
          if (['add', 'set', 'update', 'delete', 'addMany'].includes(key)) return () => { writes++; throw Error('Unexpected write'); };
          return target[key];
        } });
      } }
    };
    vm.createContext(env);
    vm.runInContext(NAMES + '\n' + source.slice(start, end) + '\n' + realPrintSource, env);
    await env._pcPrintBillingRequest({ id: 'abcdef123', code: 'STALE', location: 'STALE' }, 'percent' in options ? options.percent : 10, options.preparedBy, options.company);
    assert.equal(writes, 0, 'request never writes business data');
    return { html, closed, opened, reads };
  }
  const all = await run();
  assert.deepEqual(all.reads.slice().sort(), ['clientUsers', 'folderBudgets', 'folders', 'projectBudgets', 'projects'],
    'only these are read: the page shows no spending, so payroll, expenses and overhead are never loaded');
  assert.match(all.html, /FLD-ABCDEF/);
  assert.match(all.html, /Quezon City/);
  assert.match(all.html, /Client &lt;Name&gt;/);
  assert.match(all.html, /Requested to/, 'a client on record is still named');
  assert.match(all.html, /client@example\.test/, 'the client email shows under the name');
  assert.match((await run({ company: 'Matt19 Food and Beverage House' })).html, /<div class="d">Matt19 Food and Beverage House<\/div>/, 'the company typed in the window reaches the page');
  assert.match(all.html, /Reference<\/span><span>FLD-ABCDEF/, 'the project code is the reference');
  // Still a DAC'S page (the account holder's surname has "DAC" in it, so look for the company's name).
  assert.match(all.html, /DAC’S BUILDING DESIGN SERVICES/, 'the DAC\'S letterhead');
  assert.match(all.html, /DAC'S Building Design Services · Billing Request/, 'and the DAC\'S footer');
  assert.match(all.html, /Progress Billing #1<small>November 2026<\/small><\/th><td>₱1,000\.00/, 'amounts come from the budgets table');
  assert.match(all.html, /Total Allocated<\/th><td>₱2,000\.00/);
  assert(all.html.indexOf('Progress Billing #2') < all.html.indexOf('Progress Billing #1'), 'date order on real rows');
  assert.match(all.html, /10% of Project Budget.*₱500\.00/, 'the amount comes from the freshly read contract');
  assert.doesNotMatch(all.html, /₱5,000\.00/, 'the contract figure itself is not printed');
  assert.doesNotMatch(all.html, /STALE|Cover/);
  assert.match((await run({ preparedBy: 'Ana Cruz' })).html, /<div class="line">Ana Cruz<\/div>/, 'the name typed in the window reaches the page');
  assert.equal((await run({ percent: 0 })).opened, 0, 'no percentage, no page');
  assert.equal((await run({ percent: undefined })).opened, 0, 'no percentage, no page');
  const noContract = await run({ noContract: true });
  assert(noContract.closed, 'no contract closes output');
  assert.doesNotMatch(noContract.html, /<table/);
  assert(all.html.indexOf('Please release') < all.html.indexOf('<table'), 'request precedes financial details');
  for (const name of Object.keys(tables)) {
    const failed = await run({ fail: name });
    assert(failed.closed, name + ' failure closes output');
    assert.doesNotMatch(failed.html, /<table/, 'failed reads never print partial or cached figures');
  }
  assert.equal((await run({ role: 'staff' })).opened, 0);
  assert((await run({ revoke: true })).closed, 'access loss while loading prevents output');
  console.log('Billing Request loading path: real table shapes, budgets, identity, scope, failures and no writes pass.');
}
async function testSettingThePercentage() {
  async function start(options = {}) {
    const asked = [], printed = [], alerts = [];
    let reads = 0;
    const env = { console: { error() {} }, PC_EXPENSE_IMAGE_FIELDS: [], PF_LABELS: require('../js/project-finance.js').PF_LABELS,
      window: { currentUserRole: options.role || 'owner', alert: message => alerts.push(message), BillingReceipts: { askRequestPercent: o => asked.push(o) } },
      db: { collection(name) { return { doc() { return { async get() {
        assert.equal(name, 'folderBudgets');
        reads++;
        if (options.revoke) env.window.currentUserRole = 'staff';
        if (options.fail) throw Error('Read failed');
        return options.contract == null ? { exists: false } : { exists: true, data: () => ({ totalBudget: options.contract }) };
      } }; } }; } } };
    vm.createContext(env);
    vm.runInContext(realPrintSource, env);
    env._pcPrintBillingRequest = (project, percent, preparedBy, company) => printed.push([project.id, percent, preparedBy, company]);
    await env._pcStartBillingRequest({ id: 'f', name: 'Sample Residence' }, 5940000);
    return { asked, printed, alerts, reads };
  }
  const ok = await start({ contract: 6600000 });
  assert.equal(ok.asked.length, 1, 'the percentage is asked first');
  assert.equal(ok.printed.length, 0, 'nothing opens until a percentage is set');
  assert.equal(ok.asked[0].contract, 6600000);
  assert.equal(ok.asked[0].allocated, 5940000);
  assert.equal(ok.asked[0].projectName, 'Sample Residence');
  assert.equal(ok.asked[0].companyKey, 'dacs.billingRequest.company.pc.f', 'the window asks for the company, kept per project');
  // The shares and what is left of the contract (owner, 14 Dec 2026), under the money rules' name.
  assert.equal(ok.asked[0].showRemaining, true);
  assert.equal(ok.asked[0].remainingLabel, 'Contract less allocated funds', 'never "Remaining" in Project Control');
  assert.equal(ok.asked[0].shareLabel, 'the contract');
  ok.asked[0].onContinue(10, 'Ana Cruz', 'Matt19 Food and Beverage House');
  assert.deepEqual(ok.printed, [['f', 10, 'Ana Cruz', 'Matt19 Food and Beverage House']], 'the page opens with the percentage, name and company set');
  const staff = await start({ role: 'staff', contract: 6600000 });
  assert.equal(staff.asked.length, 0, 'staff get nothing');
  assert.equal(staff.reads, 0, 'staff never even load the contract');
  assert.equal((await start({ revoke: true, contract: 6600000 })).asked.length, 0, 'owner access lost while loading stops it');
  for (const options of [{ contract: 0 }, {}, { fail: true, contract: 1 }]) {
    const refused = await start(options);
    assert.equal(refused.asked.length, 0, JSON.stringify(options));
    assert.equal(refused.alerts.length, 1, 'and says why');
  }
  console.log('Billing Request percentage: asked first, from the fresh contract, refused without one.');
}
testSettingThePercentage().catch(error => { console.error(error); process.exitCode = 1; });
testLoadingPath().catch(error => { console.error(error); process.exitCode = 1; });

const asyncStart = source.indexOf('async function _pcPrintBillingRequest(');
vm.runInContext(source.slice(asyncStart, source.indexOf('\nfunction BillingPeriodsDrill(', asyncStart)), ctx);
let opened = false;
ctx.window = { currentUserRole: 'staff', open: () => { opened = true; } };
ctx._pcPrintBillingRequest({ id: 'f' });
assert.equal(opened, false, 'staff cannot open billing requests');

// Render the real Billing Periods screen.
Object.assign(ctx, {
  React: { createElement: (type, props, ...children) => ({ type, props, children }), useState: () => [null, () => {}] },
  _staff: () => ctx.window.currentUserRole === 'staff', _pcMoneyAction: fn => fn, _pcBillingWhen: m => m.when || '', _pcBillingName: m => m.name,
  Ico: {}, peso: String, pcAllocationStatus: () => ({ key: 'healthy', pct: 20 }),
  PC_PERIOD_BANDS: { healthy: {}, empty: {} }, pcPeriodAllocationView: () => null,
  AllocationBands: () => {}, AllocationHistory: () => {},
  // The labelling layer (duplicate billing numbers, All Time only, labels).
  ...require('../js/project-finance.js')
});
ctx._pcActualsForPeriod = p => ({ directActual: p.cost, indirectActual: 0 });
// Proof of Payments (20 Dec 2026): the button reads this project's contract amount and how each billing was paid
// (0142 / 0143, as saved on project_budgets), and passes both on.
const expenses = fs.readFileSync(require.resolve('../js/expenses-module.js'), 'utf8');
const payOfStart = expenses.indexOf('window.bpPaymentOf = function');
const payOfSource = expenses.slice(payOfStart, expenses.indexOf('\n};', payOfStart) + 3);
const overallStart = source.indexOf('async function _pcOpenOverall(');
const overallSource = source.slice(overallStart, source.indexOf('\n// The Billing Request button', overallStart));
const BUDGET_ROWS = [{ id: 'p1', monthlyBudget: 50000, paymentMethod: 'bank_transfer', paymentBank: 'BPI', paymentReference: '437904' }, { id: 'p2', monthlyBudget: 190000 }];
async function openOverallWith(role, get, folder = () => ({ exists: true, data: () => ({ userId: 'u' }) }), rows = () => BUDGET_ROWS) {
  const opened = [], alerts = [], reads = [];
  const env = { console: { error() {} }, window: { currentUserRole: role, alert: m => alerts.push(m),
    BillingReceipts: { openOverall: (project, contract, payments) => opened.push([project.id, contract, payments]) } },
    db: { collection: name => ({ doc: id => ({ get: async () => { reads.push([name, id]); return name === 'folders' ? folder() : get(); } }),
      where: (field, op, value) => ({ get: async () => { reads.push([name, field, op, value]); return { docs: rows().map(r => ({ id: r.id, data: () => r })) }; } }) }) } };
  vm.createContext(env);
  vm.runInContext(payOfSource, env);
  vm.runInContext(overallSource, env);
  await env._pcOpenOverall({ id: 'f' });
  return JSON.parse(JSON.stringify({ opened, alerts, reads }));
}
const overallChecks = (async () => {
  const ok = await openOverallWith('owner', () => ({ exists: true, data: () => ({ totalBudget: '950000' }) }));
  const paid = { p1: { method: 'bank_transfer', bank: 'BPI', reference: '437904', receiptPath: '' } };
  assert.deepEqual(ok, { opened: [['f', 950000, paid]], alerts: [], reads: [['folderBudgets', 'f'], ['folders', 'f'], ['projectBudgets', 'userId', '==', 'u']] },
    'the contract amount is passed as a number, with the payments that are recorded');
  const none = await openOverallWith('owner', () => ({ exists: false }));
  assert.deepEqual(none.opened, [['f', 0, paid]], 'no contract yet: the page still opens, without percentages');
  const failed = await openOverallWith('owner', () => { throw new Error('offline'); });
  assert.deepEqual([failed.opened, failed.alerts.length], [[], 1], 'a failed read says so and opens nothing');
  for (const [why, folder, rows] of [['the payments cannot be read', undefined, () => { throw new Error('offline'); }], ['the project is gone', () => ({ exists: false }), undefined],
    ['the project has no owner', () => ({ exists: true, data: () => ({}) }), undefined]]) {
    const bad = await openOverallWith('owner', () => ({ exists: true, data: () => ({ totalBudget: 1 }) }), folder, rows);
    assert.deepEqual([bad.opened, bad.alerts.length], [[], 1], why + ': says so, never opens with payments missing');
  }
  const staff = await openOverallWith('staff', () => { throw new Error('never read'); });
  assert.deepEqual([staff.opened, staff.reads, staff.alerts], [[], [], []], 'owner accounts only: staff read nothing');
})();
overallChecks.catch(error => { console.error(error); process.exit(1); });

const drillStart = source.indexOf('function BillingPeriodsDrill(');
vm.runInContext(source.slice(drillStart, source.indexOf('\nfunction RecentEntries(', drillStart)), ctx);
const props = { project: { id: 'f', name: 'P' }, childMonths: [
  { id: 'p', name: 'Progress', monthlyBudget: 1000, cost: 200 },
  { id: 'cover', name: 'Cover', fundingType: 'president', cost: 100 }
], payrollRaw: [], expensesRaw: [], overheadRaw: [], allocationMap: {} };
function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  return tree && typeof tree === 'object' ? [tree, ...tree.children.flatMap(nodes)] : [];
}
const documentButtons = tree => nodes(tree).filter(n => n.type === 'button'
  && n.children.some(c => typeof c === 'string' && /Billing Request|Acknowledgement/.test(c)));
const labelOf = button => button.children.find(c => typeof c === 'string');

ctx.window.currentUserRole = 'owner';
const calls = [];
ctx.window.BillingReceipts = {};
ctx._pcStartBillingRequest = (project, allocated) => calls.push(['request', project.id, allocated]);
ctx._pcOpenReceipt = (project, id) => calls.push(['receipt', id]);
ctx._pcOpenOverall = project => calls.push(['overall', project.id]);
const buttons = documentButtons(ctx.BillingPeriodsDrill(props));
assert.deepEqual(buttons.map(labelOf), ['Overall Billing Acknowledgement', 'Billing Request', 'Acknowledgement Receipt'],
  'two page buttons, and one receipt button for the client billing; none on the Cover card');
buttons.forEach(button => button.props.onClick());
assert.deepEqual(calls, [['overall', 'f'], ['request', 'f', 1000], ['receipt', 'p']], 'each button opens its own document; the request is told the total allocated');
assert.equal(documentButtons(ctx.BillingPeriodsDrill({ ...props, childMonths: [] })).length, 0, 'no billings, no buttons');
assert.equal(documentButtons(ctx.BillingPeriodsDrill({ ...props, childMonths: [props.childMonths[1]] })).length, 0, 'no documents for a Cover-only project');

const totalTree = ctx.BillingPeriodsDrill({ ...props, expensesRaw: [{ folderId: 'f', amount: 100 }], overheadRaw: [
  { folderId: 'f', scope: 'project', amount: 700 },
  { folderId: 'f', scope: 'project', amount: 900, billingPeriodId: 'p' }, // already on its card: never counted again
  { folderId: 'f', scope: 'project', amount: 900, deletedAt: 'deleted' },
  { folderId: 'f', scope: 'company', amount: 900 },
  { folderId: 'elsewhere', scope: 'project', amount: 900 }
] });
const totalStat = nodes(totalTree).find(n => n.props && n.props.className === 'drill-stat' && n.children[0].children[0] === 'Total Spent');
assert.equal(totalStat.children[1].children[0], '₱ 1,100.00', 'project total includes no-period material and unassigned project overhead once');

ctx.window.currentUserRole = 'staff';
assert.equal(documentButtons(ctx.BillingPeriodsDrill(props)).length, 0, 'document buttons remain owner-only');
console.log('Billing Request: requested amount, billing amounts, total allocated, button placement and owner-only access pass.');
