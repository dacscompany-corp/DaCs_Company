'use strict';
// The year switch (js/year-view.js) and the screens that ask it what to draw.
// Spec: docs/superpowers/specs/2026-12-28-year-switch-design.md
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { create, screen, VIEWS, LATER } = require('../js/year-view.js');
const { loadPmAdmin } = require('./helpers/pm-admin-sandbox.js');
const { harness } = require('./helpers/portal-harness.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

let pass = 0, fail = 0;
const tests = [];
const t = (name, fn) => tests.push([name, fn]);
// A switch whose clock can be moved. `at` is Manila time.
function clock(at) { let ms = Date.parse(at + '+08:00'); const y = create({ now: () => ms }); y.go = v => { ms = Date.parse(v + '+08:00'); }; return y; }
const DEC = '2026-12-31T23:59:00', JAN = '2027-01-01T00:00:00', JAN7 = '2027-01-01T07:00:00';
// Cuts a function (or any piece) out of a live file.
function cut(file, from, to) {
  const src = read(file), a = src.indexOf(from), b = src.indexOf(to, a + 1);
  assert(a >= 0 && b > a, 'SLICE NOT FOUND in ' + file + ': ' + from);
  return src.slice(a, b);
}

t('the year turns at midnight in Manila', () => {
  assert.strictEqual(clock(DEC).year(), 2026);
  assert.strictEqual(clock(JAN).year(), 2027);
  assert.deepStrictEqual(clock(DEC).years(), [2026]);
  assert.deepStrictEqual(clock(JAN7).years(), [2027, 2026]);
});
t('dates are read as Manila days, whatever shape they come in', () => {
  const y = clock(JAN7);
  assert.strictEqual(y.yearOf('2026-12-31'), 2026);
  assert.strictEqual(y.yearOf('2026-12-31T23:30'), 2026);
  assert.strictEqual(y.yearOf('2027-01-01'), 2027);
  assert.strictEqual(y.yearOf('2026-12-31T17:00:00Z'), 2027, '17:00 UTC is already 1 January in Manila');
  assert.strictEqual(y.yearOf('2026-12-31T17:00:00+00:00'), 2027);
  assert.strictEqual(y.yearOf({ toDate: () => new Date('2026-12-31T15:00:00Z') }), 2026);
  assert.strictEqual(y.yearOf({ seconds: Date.parse('2026-12-31T17:00:00Z') / 1000 }), 2027);
  ['', null, undefined, 'soon'].forEach(v => assert.strictEqual(y.yearOf(v), 0));
});
t('one-day records stay in their year; open ones follow; finished ones stay behind', () => {
  const y = clock(JAN7);
  assert.strictEqual(y.shownOn('2026-12-28'), false);
  assert.strictEqual(y.shownOn('2026-12-28', 2026), true);
  assert.strictEqual(y.shownIn('2026-05-01', null), true);
  assert.strictEqual(y.shownIn('2026-05-01', null, 2026), true);
  assert.strictEqual(y.shownIn('2026-05-01', '2026-11-02'), false);
  assert.strictEqual(y.shownIn('2026-05-01', '2027-01-01', 2026), true);
  assert.strictEqual(y.shownIn('2026-05-01', '2027-01-01'), true);
});
t('every record is in at least one year on the list', () => {
  const dates = [null, '', 'bad', '2025-03-01', '2026-01-01', '2026-12-31', '2027-01-01', '2028-06-01'];
  [clock(DEC), clock(JAN7), clock('2029-03-01T09:00:00')].forEach(y => dates.forEach(a => dates.forEach(b =>
    assert(y.years().some(n => y.shownIn(a, b, n)), a + ' to ' + b + ' is in no year of ' + y.years()))));
});
t('a record dated next year shows this year until then', () => {
  const y = clock(DEC);
  assert.strictEqual(y.shownOn('2027-01-15'), true);
  y.go(JAN7);
  assert.strictEqual(y.shownOn('2027-01-15', 2026), false);
  assert.strictEqual(y.shownOn('2027-01-15'), true);
});
t('a tab left open moves to the new year, unless a past year was picked', () => {
  const y = clock(DEC); const told = [];
  const stop = y.onChange(n => told.push(n));
  assert.strictEqual(y.tell(), false);
  y.go(JAN7);
  assert.strictEqual(y.tell(), true);
  assert.deepStrictEqual(told, [2027]);
  assert.strictEqual(y.set(2026), true);
  y.go('2028-01-01T07:00:00');
  assert.strictEqual(y.year(), 2026);
  assert.strictEqual(y.tell(), false);
  stop(); y.set(2028);
  assert.deepStrictEqual(told, [2027, 2026]);
  assert.strictEqual(y.set(2030), false, 'no future year');
});
t('new entries start at 31 December of a past year', () => {
  const y = clock(JAN7);
  assert.strictEqual(y.defaultDay('2027-01-01'), '2027-01-01');
  y.set(2026);
  assert.strictEqual(y.defaultDay('2027-01-01'), '2026-12-31');
});
t('the note counts what is hidden and points at its year', () => {
  const y = clock(JAN7);
  const s = y.split(['2026-02-01', '2026-03-01', '2027-01-01'], x => x);
  assert.deepStrictEqual([s.shown, s.hidden.length, s.see], [['2027-01-01'], 2, 2026]);
  assert(y.note(s, 'project', 'projects').includes('2 more projects are in other years.'));
  assert(y.note(s, 'project', 'projects').includes('data-yv-year="2026"'));
  assert.strictEqual(y.note(y.split([], x => x), 'a', 'b'), '');
});
t('every screen the button changes is a real screen', () => {
  const html = read('admin.html');
  VIEWS.concat(LATER).forEach(v => assert(new RegExp("['\"\\s]" + v + "['\"\\s:]").test(html) || html.includes('id="' + v + 'View"'), v));
  assert(html.indexOf('<script src="js/year-view.js') > 0 && html.indexOf('<script src="js/year-view.js') < html.indexOf('<script src="js/admin.js'));
  assert(html.includes('YearView.viewChanged(view)'));
  assert(!html.includes('pmRptYearSel'));
});

// ── Projects ──
const day = (y, m) => ({ toDate: () => new Date(Date.UTC(y, m - 1, 10)), toMillis: () => Date.UTC(y, m - 1, 10) });
const PM = [
  { id: 'a', projectName: 'Open job', status: 'ready', createdAt: day(2026, 5) },
  { id: 'b', projectName: 'Old job', status: 'completed', createdAt: day(2026, 5), terminatedAt: day(2026, 9) },
  { id: 'c', projectName: 'Undated job', status: 'completed', createdAt: day(2026, 5) },
  { id: 'd', projectName: 'Late plan', status: 'ready', createdAt: day(2026, 12), startDate: '2027-02-01' },
];
function pmGrid(year, q) {
  const box = loadPmAdmin();
  const y = clock(JAN7); y.set(year); box.ctx.YearView = y;
  if (q) box.run("_pmGridView = { filter: 'active', q: '" + q + "' }"); else box.run("_pmGridView = { filter: 'all', q: '' }");
  box.ctx._pmRenderProjectCards(PM);
  const html = box.els.get('pm-cards-grid').innerHTML;
  const open = [...html.matchAll(/<article [^>]*data-pm-id="(\w)"[^>]*>/g)].filter(m => !/ hidden/.test(m[0])).map(m => m[1]).sort().join('');
  return { html, open };
}
t('Project Management: finished projects stay in 2026, open ones are in both', () => {
  assert.strictEqual(pmGrid(2027).open, 'acd');
  assert.strictEqual(pmGrid(2026).open, 'abcd', 'the start is the earlier of the two dates');
  assert(pmGrid(2027).html.includes('1 more project is in another year.'));
  assert(pmGrid(2027).html.includes('From 2026') && !pmGrid(2026).html.includes('From 2026'));
});
t('Project Management: a search still finds a project of another year', () => {
  assert.strictEqual(pmGrid(2027, 'old').open, 'b');
});

t('Project Control: the grid follows the year and a project keeps its whole Spent', () => {
  const f = (id, name, done, start) => ({ id, name, createdAt: day(2026, 5), completedAt: done || null, startDate: start || '' });
  const folders = [f('f1', 'Open house'), f('f2', 'Finished house', '2026-11-01T00:00:00Z')];
  const months = [{ id: 'm1', folderId: 'f1', month: 'May', year: 2026, monthlyBudget: 9000, fundingType: 'progress', billingNumber: 1 }];
  const grid = year => {
    const h = harness('owner'); const y = clock(JAN7); y.set(year); h.window.YearView = y;
    const seen = [];
    h.window.aiSummarizeFolder = x => seen.push(x.spent);
    const tree = h.render('FoldersGrid', { folders, foldersRaw: folders, monthsRaw: months, payrollRaw: [], overheadRaw: [], boqRaw: [], onPickFolder() {},
      expensesRaw: [{ id: 'e1', projectId: 'm1', amount: 1234, quantity: 1, category: 'Paint', dateTime: '2026-06-01' }] }, { 1: 0, 4: true, 5: true });
    const all = JSON.stringify(tree);
    return { all, money: (all.match(/1,234/g) || []).length };
  };
  const now = grid(2027), before = grid(2026);
  assert(now.all.includes('Open house') && !now.all.includes('Finished house'));
  assert(before.all.includes('Open house') && before.all.includes('Finished house'));
  assert(now.all.includes('1 more project is in another year.') && now.all.includes('From 2026'));
  assert(now.money > 0 && now.money === before.money, 'the 2026 cost is still in the project in 2027');
});

// ── The lists: the live split of each, cut out of its file ──
function listIn(year, code, extra) {
  const y = clock(JAN7); y.set(year);
  const ctx = vm.createContext(Object.assign({ YearView: y, String, Array }, extra)); ctx.window = ctx;
  return vm.runInContext(code, ctx);
}
const ids = s => Array.from(s.shown, x => x.id).join('');
t('Quotations: undecided ones follow, decided ones stay', () => {
  const list = [{ id: 'a', quoteDate: '2026-04-01', status: 'draft' }, { id: 'b', quoteDate: '2026-04-01', status: 'sent' },
    { id: 'c', quoteDate: '2026-04-01', status: 'won', decidedAt: '2026-05-01T01:00:00Z' },
    { id: 'd', quoteDate: '2026-12-20', status: 'lost', decidedAt: '2027-01-01T01:00:00Z' }];
  const code = cut('js/quotation-module.js', 'function qtInYear()', '    function qtFilteredList(') + '; qtInYear()';
  assert.strictEqual(ids(listIn(2027, code, { qtState: { list } })), 'abd');
  assert.strictEqual(ids(listIn(2026, code, { qtState: { list } })), 'abcd');
});
t('Reimbursement: pending ones follow; dates typed by hand win', () => {
  const rows = [{ id: 'a', expenseDate: '2026-06-01', status: 'pending' },
    { id: 'b', expenseDate: '2026-06-01', status: 'reimbursed', history: [{ status: 'reimbursed', at: '2026-07-01T00:00:00Z' }] },
    { id: 'c', expenseDate: '2026-06-01', status: 'cancelled' }, { id: 'd', expenseDate: '2027-01-01', status: 'pending' }];
  const code = cut('js/reimbursement-module.js', 'function _rbSettledOn(', '    function _rbFiltered(') + '; _rbInYear()';
  const box = from => ({ _rbRows: rows, _rbFrom: from, _rbTo: '' });
  assert.strictEqual(ids(listIn(2027, code, box(''))), 'ad');
  assert.strictEqual(ids(listIn(2026, code, box(''))), 'abc');
  assert.strictEqual(ids(listIn(2027, code, box('2026-01-01'))), 'abcd');
});
t('Warranty: running ones follow; a draw stays in its year; the money card never asks the year', () => {
  const ended = {};
  const rows = [{ id: 'a', completedAt: '2026-08-01', releaseDue: '2027-08-01' }, { id: 'b', completedAt: '2026-02-01', releaseDue: '2026-08-01', over: 1 },
    { id: 'c', completedAt: '2026-02-01', status: 'void' }];
  const code = cut('js/warranty-fund.js', 'function _wfYearRet()', '    function _wfYearNote(');
  const box = { _wfRet: rows, _wfExp: [{ id: 'x', expenseDate: '2026-09-01' }], WF_WINDOW: { ended }, _wfWindow: r => (r.over ? ended : null) };
  assert.strictEqual(ids(listIn(2027, code + '; _wfYearRet()', box)), 'a');
  assert.strictEqual(ids(listIn(2026, code + '; _wfYearRet()', box)), 'abc');
  assert.strictEqual(ids(listIn(2027, code + '; _wfYearExp()', box)), '');
  assert(!/YearView|_wfYear/.test(cut('js/warranty-fund.js', 'function _wfTotals()', 'window.wfRecordCloseout')));
  assert(!/YearView|_wfYear/.test(cut('js/warranty-fund.js', 'function _wfRenderMoneyCard()', 'function _wfRenderWarrantyBars()')));
});
t('Cash advances: an unpaid one follows, a fully paid one stops with its last repayment', () => {
  const CA = { totals: a => ({ status: a.st }) };
  const code = cut('js/cash-advance-admin.js', 'function settledOn(', '    function renderResults(') + '; settledOn';
  const f = listIn(2027, code, { CA: () => CA });
  assert.strictEqual(f({ st: 'partial', issued_on: '2026-02-01' }), null);
  assert.strictEqual(f({ st: 'paid', issued_on: '2026-02-01', repayments: [{ paid_on: '2027-01-01' }, { paid_on: '2026-03-01' }, { paid_on: '2027-09-09', voided_at: 'x' }] }), '2027-01-01');
  assert.strictEqual(f({ st: 'voided', voided_at: '2026-04-01' }), '2026-04-01');
});
t('Attendance hours: seven days, never before 1 January, the last week of a past year', () => {
  const code = cut('js/attendance-admin.js', 'function attDateKey(', '    async function attLoadRange(') + '; attDefaultRange()';
  const at = (year, now) => { const y = clock(now); y.set(year);
    const D = class extends Date { constructor(...a) { a.length ? super(...a) : super(...now.slice(0, 10).split('-').map((v, i) => (i === 1 ? v - 1 : +v))); } };
    const ctx = vm.createContext({ YearView: y, Date: D, String, Number }); ctx.window = ctx; return { ...vm.runInContext(code, ctx) }; };
  assert.deepStrictEqual(at(2027, '2027-01-03T08:00:00'), { from: '2027-01-01', to: '2027-01-03' });
  assert.deepStrictEqual(at(2027, '2027-02-03T08:00:00'), { from: '2027-01-28', to: '2027-02-03' });
  assert.deepStrictEqual(at(2026, '2027-02-03T08:00:00'), { from: '2026-12-25', to: '2026-12-31' });
});

// ── The button and the line under a date ──
function page(at) {
  const els = {}, handlers = {}, calls = [];
  const el = id => els[id] || (els[id] = { id, innerHTML: '', hidden: false, value: '', textContent: '', addEventListener() {}, setAttribute() {},
    insertAdjacentElement(_, x) { els[x.id] = x; } });
  const y = clock(at);
  const keep = { doc: globalThis.document, sw: globalThis.switchView };
  globalThis.document = { getElementById: id => (id in els || !/YearLine$/.test(id) ? el(id) : null), createElement: () => ({ setAttribute() {} }),
    addEventListener: (k, f) => { handlers[k] = f; }, querySelector: () => null };
  globalThis.switchView = v => calls.push(v);
  const ui = screen(y);
  const click = year => handlers.click({ target: { closest: q => (q === '[data-yv-year]' ? { getAttribute: () => String(year) } : null) } });
  return { y, ui, els, calls, click, done() { globalThis.document = keep.doc; globalThis.switchView = keep.sw; } };
}
t('the button: strip on a past year, greyed where nothing changes, reopens the screen', () => {
  const p = page(JAN7);
  try {
    p.ui.viewChanged('quoteList');
    assert.strictEqual(p.els.yearViewStrip.hidden, true);
    p.click(2026);
    assert.deepStrictEqual(p.calls, ['quoteList']);
    assert(p.els.yearViewStrip.innerHTML.includes('a past year. You can still add or fix 2026 records, and they stay in 2026.'));
    assert(p.els.yearViewStrip.innerHTML.includes('Back to 2027'));
    p.ui.viewChanged('reqStock');
    assert(p.els.yearViewHost.innerHTML.includes('disabled') && p.els.yearViewHost.innerHTML.includes('Same in every year'));
    assert.strictEqual(p.els.yearViewStrip.hidden, true);
    p.ui.viewChanged('boqBuilder'); p.click(2027);
    assert.deepStrictEqual(p.calls, ['quoteList'], 'an open Accomplishment Report is never reopened');
  } finally { p.done(); }
});
t('the line under a date says which year it will show in', () => {
  const p = page(JAN7);
  try {
    assert.strictEqual(p.ui.dateLine('2027-01-01'), '');
    assert.strictEqual(p.ui.dateLine('2026-12-31'), 'This will show in 2026, not in 2027.');
    p.y.set(2026);
    assert(p.ui.dateLine('2026-12-31').startsWith('You’re adding to 2026.'));
    assert.strictEqual(p.ui.dateLine('2027-01-01'), 'This will show in 2027, not in 2026.');
  } finally { p.done(); }
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e.stack || e)); }
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
