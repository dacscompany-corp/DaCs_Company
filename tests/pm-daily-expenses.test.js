'use strict';
// Project Management → Daily Expenses, redesign of 28 Dec 2026 ("Build option A").
// Spec: docs/superpowers/specs/2026-12-28-daily-expenses-redesign-design.md
//
// Runs the REAL js/pm-admin.js (tests/helpers/pm-admin-sandbox.js) and reads the
// REAL markup in admin.html. How a bill is saved is fenced elsewhere too:
// money-math §S (the amount box) and pm-empty-daily-bill (a day with no costs).
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { loadPmAdmin } = require('./helpers/pm-admin-sandbox.js');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const SRC = read('js/pm-admin.js');
const HTML = read('admin.html');

let pass = 0, fail = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const eq = assert.strictEqual;
const has = (s, part) => assert(String(s).includes(part), JSON.stringify(part) + ' not in ' + String(s).slice(0, 700));
const hasNot = (s, part) => assert(!String(s).includes(part), JSON.stringify(part) + ' found in ' + String(s).slice(0, 700));

const pad = (n) => String(n).padStart(2, '0');
const key = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const TODAY = key(new Date());

// One project open on its Daily Expenses tab, with these saved bills.
function setup({ bills = [], day = TODAY, failLoad = false, failSave = false, answer = true, fee = 15, contracts = [] } = {}) {
  const box = loadPmAdmin({ role: 'owner' });
  const { ctx } = box;
  const store = bills.map((b) => ({ ...b }));
  const state = { failLoad, failSave, answer, asked: [], alerts: [], writes: [] };
  const el = (id) => {
    const e = ctx.document.getElementById(id);
    if (!e._cls) {
      e._cls = new Set(); e.attrs = {};
      e.classList = { add: (c) => e._cls.add(c), remove: (c) => e._cls.delete(c), contains: (c) => e._cls.has(c),
        toggle: (c, on) => { const v = on === undefined ? !e._cls.has(c) : !!on; if (v) e._cls.add(c); else e._cls.delete(c); return v; } };
      e.setAttribute = (k, v) => { e.attrs[k] = String(v); };
      e.removeAttribute = (k) => { delete e.attrs[k]; };
      e.scrollIntoView = () => {};
    }
    return e;
  };
  const real = ctx.document.getElementById;
  const seen = new Set();
  ctx.document.getElementById = (id) => { const e = real(id); if (!seen.has(id)) { seen.add(id); el(id); } return e; };
  el('ws-panel-week').classList.add('active');
  ctx.confirm = (m) => { state.asked.push(m); return state.answer; };
  ctx.alert = (m) => { state.alerts.push(m); };
  ctx.firebase.auth = () => ({ currentUser: { uid: 'u1' } });
  const billsCol = {
    orderBy: () => billsCol,
    get: () => state.failLoad ? Promise.reject(new Error('down'))
      : Promise.resolve({ docs: store.map((b) => ({ id: b.id, data: () => { const { id, ...rest } = b; return JSON.parse(JSON.stringify(rest)); } })) }),
    add: (d) => { state.writes.push(['add', d]); if (state.failSave) return Promise.reject(new Error('no net')); store.push({ id: 'new' + store.length, ...d }); return Promise.resolve({}); },
    doc: (id) => ({ update: (d) => { state.writes.push(['update', d, id]); if (state.failSave) return Promise.reject(new Error('no net')); Object.assign(store.find((b) => b.id === id), d); return Promise.resolve(); } }),
  };
  const empty = { get: () => Promise.resolve({ docs: contracts.map((c) => ({ id: c.id, data: () => ({ ...c }) })) }), where: () => empty, orderBy: () => empty };
  ctx.db = { collection: (n) => n === 'constructionProjects'
    ? { doc: () => ({ collection: (sub) => sub === 'weeklyBills' ? billsCol : empty }) }
    : { where: () => ({ get: () => Promise.resolve({ docs: [] }) }) } };
  box.run(`_pmActiveProject = { id: 'p1', managementFeePct: ${fee} }; _pmResetWeekDraft(); _pmWeekDate = ${JSON.stringify(day)};`);
  const open = async () => { await box.run('_pmLoadWeekBuilder()'); await new Promise((r) => setTimeout(r, 0)); };
  const type = (vals) => Object.keys(vals).forEach((id) => { el(id).value = String(vals[id]); });
  const add = (cat, details, amount, more = {}) => {
    ctx.pmWeekSetCat(cat); type({ 'pm-week-details': details, 'pm-week-amount': amount, ...more }); ctx.pmWeekAddEntry();
  };
  const entries = () => JSON.parse(box.run('JSON.stringify(_pmWeekEntries)'));
  return { ...box, el, state, store, open, type, add, entries, list: () => el('pm-week-entries').innerHTML,
    text: (id) => el(id).textContent, shown: (id) => el(id).style.display !== 'none' };
}
const bill = (over = {}) => ({ id: 'b1', weekEndingDate: TODAY, labor: 2500, materials: 340, combined: 0, overhead: 0,
  directCostTotal: 2840, managementFee: 426, grandTotal: 3266, status: 'Submitted',
  entries: [{ type: 'labor', details: 'Yogen', amount: 2500, days: 1 },
    { type: 'materials', details: 'Cement', amount: 340, qty: 1, unit: 'pcs', category: 'Kitchen (Ana)', receipts: ['r/a.jpg'] }], ...over });

// ── Q. Only the questions this kind of cost needs ───────────────────
test('Q1 each kind asks its own question and hides the others', async () => {
  const s = setup(); await s.open();
  const want = {
    labor:     ['Who did you pay?',    ['pm-week-days-wrap', 'pm-week-contract-wrap']],
    materials: ['What did you buy?',   ['pm-week-qty-wrap', 'pm-week-matcat-wrap']],
    both:      ['What was the job?',   ['pm-week-outsource-wrap']],
    overhead:  ['What was it for?',    []],
  };
  const wraps = ['pm-week-days-wrap', 'pm-week-qty-wrap', 'pm-week-matcat-wrap', 'pm-week-contract-wrap', 'pm-week-outsource-wrap'];
  Object.keys(want).forEach((cat) => {
    s.ctx.pmWeekSetCat(cat);
    eq(s.text('pmd-q-details'), want[cat][0], cat);
    wraps.forEach((w) => eq(s.shown(w), want[cat][1].includes(w), cat + ' ' + w));
    ['labor', 'materials', 'both', 'overhead'].forEach((c) => eq(s.el('pmw-seg-' + c).attrs['aria-pressed'], String(c === cat), cat + ' box ' + c));
  });
});
test('Q2 the button repeats the amount, and says what is missing', async () => {
  const s = setup(); await s.open();
  eq(s.text('pmd-add-text'), 'Add to the bill');
  s.type({ 'pm-week-amount': '1340' }); s.ctx.pmWeekAmountChanged();
  eq(s.text('pmd-add-text'), 'Add ₱1,340 to the bill');
  s.type({ 'pm-week-amount': '' }); s.ctx.pmWeekAmountChanged();
  eq(s.shown('pmd-amount-err'), false, 'no message before Add');
  s.ctx.pmWeekAddEntry();
  eq(s.entries().length, 0); eq(s.shown('pmd-amount-err'), true); eq(s.el('pm-week-amount').attrs['aria-invalid'], 'true');
  s.type({ 'pm-week-amount': '5' }); s.ctx.pmWeekAmountChanged();
  eq(s.shown('pmd-amount-err'), false, 'the message goes once an amount is typed');
});
test('Q3 a cost with no name is named by its kind', async () => {
  const s = setup(); await s.open();
  ['labor', 'materials', 'both', 'overhead'].forEach((c) => s.add(c, '', '10'));
  assert.deepStrictEqual(s.entries().map((e) => e.details), ['Labor cost', 'Materials', 'Materials & labor', 'Overhead']);
});
test('Q4 the pencil puts the cost back in the form; saving keeps its place', async () => {
  const s = setup({ bills: [bill()] }); await s.open();
  const id = s.entries()[0].id;
  s.ctx.pmWeekEditEntry(id);
  eq(s.text('pmd-form-title'), 'Change this cost'); eq(s.text('pmd-add-text'), 'Save this change'); eq(s.shown('pm-week-cancel-btn'), true);
  eq(s.el('pm-week-amount').value, '2,500'); has(s.list(), 'is-editing');
  s.type({ 'pm-week-amount': '3,000' }); s.ctx.pmWeekAddEntry();
  assert.deepStrictEqual(s.entries().map((e) => [e.details, e.amount]), [['Yogen', 3000], ['Cement', 340]]);
  eq(s.text('pmd-form-title'), 'Add a cost'); hasNot(s.list(), 'is-editing');
});
test('Q5 Cancel empties every box, the pickers too', async () => {
  const s = setup({ bills: [bill()] }); await s.open();
  s.ctx.pmWeekEditEntry(s.entries()[1].id);
  s.el('pm-week-outsource').value = 'x';
  s.ctx.pmWeekCancelEdit();
  ['pm-week-details', 'pm-week-amount', 'pm-week-qty', 'pm-week-matcat', 'pm-week-outsource'].forEach((id) => eq(s.el(id).value, '', id));
  eq(s.text('pmd-form-title'), 'Add a cost'); hasNot(s.list(), 'is-editing');
});

test('Q6 the pencil asks before it writes over a cost being typed', async () => {
  const s = setup({ bills: [bill()], answer: false }); await s.open();
  s.type({ 'pm-week-details': 'Nails', 'pm-week-amount': '60' });
  s.ctx.pmWeekEditEntry(s.entries()[0].id);
  eq(s.state.asked.length, 1); eq(s.el('pm-week-details').value, 'Nails'); eq(s.text('pmd-form-title'), 'Add a cost');
  s.state.answer = true; s.ctx.pmWeekEditEntry(s.entries()[0].id);
  eq(s.el('pm-week-details').value, 'Yogen');
  s.ctx.pmWeekEditEntry(s.entries()[1].id); eq(s.state.asked.length, 2, 'going from one saved cost to another is not asked');
});

// ── B. The bill never says Sent over something the client has not got ─
const STATES = { draft: 'Not sent yet', changed: 'Change not sent', total: 'Different total', sent: 'Sent to client' };
const isState = (s, st, send, disabled) => {
  eq(s.text('pmw-status-badge'), STATES[st]); eq(s.text('pmd-send-text'), send); eq(!!s.el('pm-week-save-btn').disabled, !!disabled, 'button');
};
test('B1 a new day: not sent, and a day with no costs can still be sent', async () => {
  const s = setup(); await s.open();
  isState(s, 'draft', 'Send a bill with no costs'); has(s.list(), 'Nothing on this bill yet');
  s.add('labor', 'Yogen', '2,500');
  isState(s, 'draft', 'Send bill to client');
  eq(s.text('pm-week-grand'), '₱2,875'); eq(s.text('pmd-bar-total'), '₱2,875');
});
test('B2 a saved day rests; each kind of change wakes it, and undoing the change rests it again', async () => {
  const s = setup({ bills: [bill()] }); await s.open();
  isState(s, 'sent', 'Sent', true);
  s.add('overhead', 'Permit', '100');
  isState(s, 'changed', 'Send the change to client'); has(s.text('pmd-send-note'), '₱3,266');
  s.ctx.pmWeekRemoveEntry(s.entries()[2].id);
  isState(s, 'sent', 'Sent', true);
  s.ctx.pmWeekEditEntry(s.entries()[0].id); s.type({ 'pm-week-details': 'Yogen and Ben' }); s.ctx.pmWeekAddEntry();
  isState(s, 'changed', 'Send the change to client');
});
test('B3 a photo swapped for another one is a change', async () => {
  const s = setup({ bills: [bill()] }); await s.open();
  s.ctx.pmWeekEditEntry(s.entries()[1].id);
  s.ctx.pmWeekRemoveStagedReceipt(0);
  s.run("_pmWeekStagedReceipts.push({ file: { name: 'b.jpg' }, dataUrl: 'data:image/png;base64,AA', url: '' })");
  s.ctx.pmWeekAddEntry();
  eq(s.entries()[1].receipts.length, 1);
  isState(s, 'changed', 'Send the change to client');
});
test('B4 a fee changed since: the client has another total, so it does not say Sent', async () => {
  const s = setup({ bills: [bill()], fee: 10 }); await s.open();
  eq(s.text('pm-week-grand'), '₱3,124');
  isState(s, 'total', 'Send the new total'); has(s.text('pmd-send-note'), '₱3,266');
});
test('B5 sending makes it Sent, and saves what it always saved', async () => {
  const s = setup(); await s.open();
  s.add('labor', 'Yogen', '2,500', { 'pm-week-days': '1' }); s.add('materials', 'Cement', '340', { 'pm-week-qty': '2', 'pm-week-unit': 'bags' });
  await s.ctx.pmWeekSave();
  isState(s, 'sent', 'Sent', true);
  const [kind, d] = s.state.writes[0];
  eq(kind, 'add'); eq(d.weekEndingDate, TODAY); eq(d.status, 'Submitted');
  assert.deepStrictEqual([d.labor, d.materials, d.combined, d.overhead, d.directCostTotal, d.managementFee, d.grandTotal], [2500, 340, 0, 0, 2840, 426, 3266]);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(d.entries)), [{ type: 'labor', details: 'Yogen', amount: 2500, days: 1 },
    { type: 'materials', details: 'Cement', amount: 340, qty: 2, unit: 'bags' }]);
});
test('B6 a save that fails gives the button its words back and keeps the costs', async () => {
  const s = setup({ failSave: true }); await s.open();
  s.add('labor', 'Yogen', '2,500'); await s.ctx.pmWeekSave();
  isState(s, 'draft', 'Send bill to client'); eq(s.entries().length, 1); eq(s.toasts[0][1], true);
});
test('B7 bills that did not load: no sending, no adding, and it says so', async () => {
  const s = setup({ failLoad: true }); await s.open();
  eq(s.text('pmw-status-badge'), 'Not loaded'); eq(s.el('pm-week-save-btn').disabled, true); eq(s.shown('pmd-retry'), true);
  s.add('labor', 'Yogen', '2,500');
  eq(s.entries().length, 0); eq(s.toasts.length, 1); eq(s.el('pm-week-details').value, 'Yogen', 'what was typed stays');
  s.state.failLoad = false; await s.open();
  eq(s.shown('pmd-retry'), false); isState(s, 'draft', 'Send a bill with no costs');
});
test('B8 while a bill is being sent nothing on it can move', async () => {
  const s = setup({ bills: [bill()] }); await s.open();
  s.add('labor', 'Ben', '100');
  const ids = s.entries().map((e) => e.id);
  const going = s.ctx.pmWeekSave();
  s.ctx.pmWeekRemoveEntry(ids[0]); s.ctx.pmWeekShift(1); s.add('labor', 'Cy', '200');
  assert.deepStrictEqual(s.entries().map((e) => e.id), ids); eq(s.run('_pmWeekDate'), TODAY);
  eq(s.el('pm-week-save-btn').disabled, true);
  await going;
  eq(s.state.writes.length, 1); eq(s.state.writes[0][1].weekEndingDate, TODAY); eq(s.state.writes[0][1].entries.length, 3);
});
test('B9 a cost still in the form is asked about before sending', async () => {
  const s = setup({ bills: [bill()], answer: false }); await s.open();
  s.ctx.pmWeekEditEntry(s.entries()[0].id); s.type({ 'pm-week-amount': '9,000' });
  s.run('_pmWeekEntries[1].amount = 400');
  await s.ctx.pmWeekSave();
  eq(s.state.asked.length, 1); eq(s.state.writes.length, 0); eq(s.el('pm-week-amount').value, '9,000');
  s.state.answer = true; await s.ctx.pmWeekSave();
  eq(s.state.writes.length, 1); eq(s.el('pm-week-amount').value, '', 'no half-changed cost left behind to be added twice');
});

test('B10 another project opened while photos are on their way: the bill still goes to its own', async () => {
  const s = setup(); await s.open();
  const cols = []; const was = s.ctx.db.collection;
  s.ctx.db.collection = (n) => { const c = was(n); return { ...c, doc: (id) => { cols.push(id); return c.doc(id); } }; };
  let up; s.ctx.storage = { ref: () => ({ put: () => new Promise((r) => { up = r; }), getDownloadURL: async () => 'r/new.jpg' }) };
  s.run("_pmWeekStagedReceipts.push({ file: { name: 'a.jpg' }, dataUrl: 'data:x', url: '' })");
  s.add('labor', 'Yogen', '2,500');
  const going = s.ctx.pmWeekSave();
  eq(s.text('pmd-send-text'), 'Sending photos…');
  s.run("_pmActiveProject = { id: 'p2' }; _pmResetWeekDraft(); _pmWeekDate = '2020-01-01';");
  cols.length = 0; up(); await going;
  assert.deepStrictEqual(cols, ['p1'], 'saved to the project it was made in, and the other one left alone');
  const d = s.state.writes[0][1];
  eq(d.weekEndingDate, TODAY); eq(d.directCostTotal, 2500); eq(d.entries[0].receipts[0], 'r/new.jpg');
});
test('B11 a slow answer for a project no longer open is ignored', async () => {
  const s = setup({ bills: [bill()] });
  const going = s.run('_pmLoadWeekBuilder()');
  s.run("_pmActiveProject = { id: 'p2' }; _pmWeekBills = [];");
  await going;
  eq(s.run('_pmWeekBills.length'), 0); eq(s.entries().length, 0);
});

// ── R. Removing a cost can be undone ────────────────────────────────
test('R1 Undo puts the cost back where it was, photo and all', async () => {
  const s = setup({ bills: [bill()] }); await s.open();
  const before = s.entries();
  s.ctx.pmWeekRemoveEntry(before[0].id);
  eq(s.shown('pmd-undo'), true); has(s.text('pmd-undo-text'), 'Yogen'); eq(s.entries().length, 1);
  s.ctx.pmWeekUndoRemove();
  assert.deepStrictEqual(s.entries(), before); eq(s.shown('pmd-undo'), false); isState(s, 'sent', 'Sent', true);
});
test('R2 Undo is gone after the next step and on another day', async () => {
  const s = setup({ bills: [bill()] }); await s.open();
  s.ctx.pmWeekRemoveEntry(s.entries()[0].id); s.add('labor', 'Ben', '100');
  eq(s.shown('pmd-undo'), false); s.ctx.pmWeekUndoRemove(); eq(s.entries().length, 2);
  s.ctx.pmWeekRemoveEntry(s.entries()[0].id); s.ctx.pmWeekShift(1);
  eq(s.shown('pmd-undo'), false); s.ctx.pmWeekUndoRemove(); eq(s.entries().length, 0, 'never onto another day');
});
test('R3 removing the cost being changed empties the form', async () => {
  const s = setup({ bills: [bill()] }); await s.open();
  const id = s.entries()[0].id;
  s.ctx.pmWeekEditEntry(id); s.ctx.pmWeekRemoveEntry(id);
  eq(s.el('pm-week-details').value, ''); eq(s.text('pmd-form-title'), 'Add a cost');
});

// ── L. Leaving with costs not sent asks first ───────────────────────
test('L1 the day arrows ask, and No keeps everything', async () => {
  const s = setup({ answer: false }); await s.open();
  s.ctx.pmWeekShift(1); eq(s.state.asked.length, 0, 'nothing to lose, nothing asked'); s.ctx.pmWeekShift(-1);
  s.add('labor', 'Yogen', '2,500'); s.ctx.pmWeekShift(1);
  eq(s.state.asked.length, 1); eq(s.run('_pmWeekDate'), TODAY); eq(s.entries().length, 1);
  s.state.answer = true; s.ctx.pmWeekShift(1);
  eq(s.entries().length, 0);
});
test('L2 the other tabs ask too', async () => {
  const s = setup({ answer: false }); await s.open();
  s.add('labor', 'Yogen', '2,500'); s.ctx.pmWsTab('contracts');
  eq(s.state.asked.length, 1); eq(s.el('ws-panel-week')._cls.has('active'), true); eq(s.entries().length, 1);
});
test('L3 a cost only typed, not added, moves to the next day with its photo', async () => {
  const s = setup({ answer: false }); await s.open();
  s.type({ 'pm-week-details': 'Yogen' });
  s.run("_pmWeekStagedReceipts.push({ file: null, dataUrl: 'data:x', url: '' })");
  s.ctx.pmWeekShift(1);
  eq(s.state.asked.length, 0); eq(s.el('pm-week-details').value, 'Yogen'); eq(s.run('_pmWeekStagedReceipts.length'), 1);
});

// ── P. Contract jobs ────────────────────────────────────────────────
const JOBS = [{ id: 'c1', workerName: 'Yogen', scope: 'Kitchen tiles', agreedAmount: 5000 },
  { id: 'c2', workerName: 'Yogen', scope: 'Bath <b>', agreedAmount: 5000 },
  { id: 'c3', workerName: 'Ben', scope: 'Helper', payBasis: 'daily', agreedAmount: 0 }];
test('P1 a payment split over jobs is still split after reopening and sending again', async () => {
  const legs = [1, 2].map((i) => ({ type: 'labor', details: 'Yogen', amount: 500, contractId: 'c' + i, splitGroup: 'sp_1', splitIndex: i, splitTotal: 2 }));
  const s = setup({ bills: [bill({ entries: legs, labor: 1000, materials: 0, directCostTotal: 1000, managementFee: 150, grandTotal: 1150 })], contracts: JOBS });
  await s.open();
  has(s.list(), 'part 1 of 2');
  s.add('labor', 'Cy', '100'); await s.ctx.pmWeekSave();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(s.state.writes[0][1].entries.slice(0, 2))), legs);
});
test('P2 the line on the bill names the job, escaped', async () => {
  const s = setup({ bills: [bill({ entries: [{ type: 'labor', details: 'Yogen', amount: 2840, contractId: 'c2' }] })], contracts: JOBS });
  await s.open();
  has(s.list(), 'for Bath &lt;b&gt;'); hasNot(s.list(), 'Bath <b>');
});
test('P3 a job paid by the day never says "left of ₱0.00 agreed"', async () => {
  const s = setup({ contracts: JOBS }); await s.open();
  assert(s.run('_pmIsDaily(_pmLaborContracts.find(c => c.id === "c3"))'), 'fixture is a daily job');
  s.ctx.document.querySelectorAll = (q) => q.includes(':checked') ? [{ value: 'c3' }] : [];
  s.ctx.pmWeekContractHint();
  const h = s.el('pm-week-contract-remaining').innerHTML;
  has(h, 'paid so far'); hasNot(h, 'left'); hasNot(h, 'agreed');
});

// ── H. Past bills ───────────────────────────────────────────────────
test('H1 "Sent this month" counts this month only', async () => {
  const now = new Date();
  const last = key(new Date(now.getFullYear(), now.getMonth(), 0)), lastYear = (now.getFullYear() - 1) + TODAY.slice(4);
  const s = setup({ bills: [bill(), bill({ id: 'b2', weekEndingDate: last, grandTotal: 1000 }), bill({ id: 'b3', weekEndingDate: lastYear, grandTotal: 70 }),
    bill({ id: 'b4', weekEndingDate: TODAY.slice(0, 8) + '01', grandTotal: 34 })] });
  await s.open();
  eq(s.text('pmw-month-total'), '₱3,300');
  eq(s.text('pmw-hist-count'), '4 bills');
});
test('H2 a past bill shows every kind, its fee and its total, and cannot be changed', async () => {
  const s = setup({ bills: [bill({ overhead: 100, entries: bill().entries.concat({ type: 'overhead', details: 'Permit <i>', amount: 100 }) })] }); await s.open();
  s.ctx.pmWeekViewBill('b1');
  const h = s.el('pmw-readonly').innerHTML;
  ['Yogen', 'Cement', 'Permit &lt;i&gt;', '₱3,266', '₱426', 'Client pays', "pmWeekViewFilter('overhead')"].forEach((t) => has(h, t));
  ['pmWeekEditEntry', 'pmWeekRemoveEntry', 'Permit <i>'].forEach((t) => hasNot(h, t));
  eq(s.shown('pmw-build'), false); eq(s.shown('pmw-rail-action'), false); eq(s.shown('pmd-bar'), false);
  s.ctx.pmWeekViewFilter('overhead');
  has(s.el('pmw-readonly').innerHTML, 'Permit'); hasNot(s.el('pmw-readonly').innerHTML, 'Yogen');
  s.ctx.pmWeekBackToToday(); eq(s.shown('pmw-build'), true); eq(s.shown('pmd-bar'), true); has(s.list(), 'Yogen');
});

// ── E. Typed text is never HTML ─────────────────────────────────────
test('E1 names on the bill and in the Undo bar are text', async () => {
  const s = setup(); await s.open();
  const bad = '<img src=x onerror=HACK()>\' "';
  s.add('labor', bad, '10'); hasNot(s.list(), '<img src=x'); has(s.list(), '&lt;img src=x');
  s.ctx.pmWeekRemoveEntry(s.entries()[0].id);
  has(s.text('pmd-undo-text'), bad); eq(s.el('pmd-undo-text').innerHTML, '', 'written as text, not HTML');
});

// ── M. The page has every part the code reads ───────────────────────
const from = HTML.indexOf('id="ws-panel-week"'), to = HTML.indexOf('/ws-panel-week', from);
const PANEL = HTML.slice(from, to);
test('M1 every id the code uses is on the page once, and none is left over', () => {
  assert(from > 0 && to > from, 'the Daily Expenses panel was not found');
  const used = new Set((SRC.match(/['"`](pm-week-[\w-]+|pmw-(?!statement)[\w-]+|pmd-[\w-]+)['"`]/g) || []).map((s) => s.slice(1, -1)));
  const ids = (PANEL.match(/\sid="[^"]+"/g) || []).map((s) => s.trim().slice(4, -1));
  eq(new Set(ids).size, ids.length, 'an id is on the page twice');
  const isId = (id) => SRC.includes(`getElementById('${id}')`) || SRC.includes(`_pmSet('${id}'`) || new RegExp(`_pmWeekShow\\('${id}'`).test(SRC);
  [...used].filter(isId).filter((id) => id !== 'pm-week-history').concat('pm-week-history').forEach((id) => assert(ids.includes(id), id + ' is read by js/pm-admin.js but is not on the page'));
  ['labor', 'materials', 'both', 'overhead'].forEach((c) => assert(ids.includes('pmw-seg-' + c), 'box ' + c));
  ids.filter((id) => /^pm[wd]-|^pm-week-/.test(id)).forEach((id) => {
    const partly = /^pmw-rail-(bills|soa)-(body|chev|btn)$/.test(id) || PANEL.includes(`for="${id}"`) || PANEL.includes(`aria-labelledby="${id}"`) || PANEL.includes(`aria-describedby="${id}"`);
    assert(partly || SRC.includes("'" + id + "'"), id + ' is on the page but nothing uses it');
  });
});
test('M2 every button on the page calls something that exists', () => {
  const calls = new Set((PANEL.match(/\bon\w+="[^"]+"/g) || []).join(' ').match(/\bpm[A-Z]\w+(?=\()/g) || []);
  assert(calls.size > 15, 'found only ' + calls.size + ' calls');
  calls.forEach((fn) => assert(SRC.includes('window.' + fn + ' = '), fn));
});
test('M3 every box has a question tied to it', () => {
  (PANEL.match(/<(input|select)\b[^>]*>/g) || []).filter((t) => !/type="file"/.test(t)).forEach((t) => {
    const id = (/\sid="([^"]+)"/.exec(t) || [])[1];
    assert(/aria-label=/.test(t) || PANEL.includes(`for="${id}"`), id + ' has no label');
  });
});
test('M4 printing shows the whole list, not the part on screen', () => {
  const css = read('css/pm-admin.css');
  const at = css.indexOf('@media print'); assert(at > 0, 'no print rule');
  assert(/#pm-week-entries[^}]*max-height:\s*none/.test(css.slice(at)), 'the list is cut when printed');
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); pass++; console.log('  ok  ' + name); }
    catch (e) { fail++; console.log('  FAIL  ' + name + '\n        ' + (e.stack || e.message).split('\n').slice(0, 4).join('\n        ')); }
  }
  console.log(`\npm-daily-expenses: ${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
})();
