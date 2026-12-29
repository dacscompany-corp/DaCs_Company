// Project Control → Reports (js/pc-expense-reports.js): grouping, periods and totals.
const assert = require('assert');
const R = require('../js/pc-expense-reports.js');

// Materials: delivery first, then non-materials, then a category naming works, then the name.
assert.strictEqual(R.materialGroup('Lalamove', 'Delivery of tiles'), 'Delivery, Transport & Toll');
assert.strictEqual(R.materialGroup('Others', '20% Downpayment'), 'Not materials - please check');
assert.strictEqual(R.materialGroup('Bank', 'Upholstered Beds Downpayment'), 'Upholstery');
assert.strictEqual(R.materialGroup('Electrical (Danilo)', 'Electrical Works Danilo Tapales'), 'Electrical & Lighting');
assert.strictEqual(R.materialGroup('Others', 'Tapal lahat ng Tapal Overhead'), 'Not materials - please check');
assert.strictEqual(R.materialGroup('Carpentry Works (Francis Febra)', 'ALUMINUM KITCHEN CABINET'), 'Carpentry & Cabinet Works');
assert.strictEqual(R.materialGroup('Bank', 'Tile Adhesive'), 'Tiles, Flooring & Masonry');
assert.strictEqual(R.materialGroup('Gcash', '------'), 'Other / name not clear');

// Overhead keywords.
assert.strictEqual(R.overheadGroup('Foreman', 'Team MARC'), 'Site Supervision');
assert.strictEqual(R.overheadGroup('ITR 2026 DACS', ''), 'Taxes, Permits & Licenses');
assert.strictEqual(R.overheadGroup('Load Allowance', ''), 'Allowance');
assert.strictEqual(R.overheadGroup('CAR WASH & ALLOWANCE.', ''), 'Allowance');
assert.strictEqual(R.overheadGroup('', 'Pullout Items'), 'Delivery (incl. pull-out & hauling)');

// Labor: the contract's scope wins over the typed role.
assert.deepStrictEqual(R.laborJob({ role: 'Team Lead' }, { scope: 'CABINET WORKS', trade: 'Carpenter' }), { label: 'Cabinet Works', kind: 'works' });
assert.deepStrictEqual(R.laborJob({ role: 'N/A' }, { scope: 'Francis Febra', trade: 'Civil Works' }), { label: 'Civil Works', kind: 'works' });
assert.deepStrictEqual(R.laborJob({ role: 'Flooring' }, { scope: 'Worker' }), { label: 'General Worker', kind: 'position' });
assert.deepStrictEqual(R.laborJob({ role: '' }, null), { label: 'Not stated', kind: 'position' });
assert.deepStrictEqual(R.laborJob({ role: 'Kitchen Fit-out' }, null), { label: 'Kitchen Fit-out', kind: 'works' });

// Periods hold the chosen day; the end is exclusive; weeks start Monday.
const span = (p, d) => { const w = R.periodWindow(p, d); return [w.start, w.end]; };
assert.deepStrictEqual(span('daily', '2026-12-31'), ['2026-12-31', '2027-01-01']);
assert.deepStrictEqual(span('weekly', '2026-12-06'), ['2026-11-30', '2026-12-07']);
assert.deepStrictEqual(span('monthly', '2026-12-04'), ['2026-12-01', '2027-01-01']);
assert.deepStrictEqual(span('quarterly', '2026-05-15'), ['2026-04-01', '2026-07-01']);
assert.deepStrictEqual(span('semi', '2026-07-01'), ['2026-07-01', '2027-01-01']);
assert.deepStrictEqual(span('annual', '2026-07-01'), ['2026-01-01', '2027-01-01']);
assert.strictEqual(R.rowDay('2026-12-04T00:30'), '2026-12-04');
assert.strictEqual(R.rowDay('2026-12-04'), '2026-12-04');

const data = {
    folders: [{ id: 'a', name: 'Barlin Residence' }, { id: 'b', name: 'Barlin Additional Works', parentFolderId: 'a' },
        { id: 'c', name: 'Prado <Residence>' }],
    periods: [{ id: 'pa', folderId: 'a', month: 'November', year: 2026 }, { id: 'pc', folderId: 'c', month: 'December', year: 2026 }],
    expenses: [
        { projectId: 'pa', category: 'Bank', expenseName: 'Tiles', amount: 0.1, dateTime: '2026-12-04T09:00' },
        { projectId: 'pa', category: 'Bank', expenseName: 'Tiles', amount: 0.2, dateTime: '2026-12-04T10:00' },
        { folderId: 'b', expenseName: 'Delivery', amount: 50, dateTime: '2026-12-03T10:00' },
        { projectId: 'pc', expenseName: 'Boards', amount: 7 },          // no date: its billing month
    ],
    payroll: [
        { projectId: 'pa', role: 'Carpentry', totalSalary: 100, paymentDate: '2026-12-04', laborType: 'direct' },
        { projectId: 'pa', role: 'IT', totalSalary: 40, paymentDate: '2026-12-04', laborType: 'indirect' },
    ],
    contracts: [],
    overhead: [
        { folderId: 'a', category: 'Internet', amount: 5, date: '2026-12-04' },
        { folderId: 'a', category: 'Internet', amount: 999, date: '2026-12-04', scope: 'company' },
        { folderId: 'a', category: 'Internet', amount: 999, date: '2026-12-04', deletedAt: '2026-12-04' },
    ],
};
const isOverheadPay = p => p.laborType === 'indirect';
const run = (section, period, extra) => R.report(data, { section, period, date: '2026-12-04', folderId: '', isOverheadPay, ...extra });

assert.strictEqual(run('materials', 'daily').total, 0.3, 'added in centavos');
assert.strictEqual(run('materials', 'weekly').total, 57.3, 'Monday 30 Nov to Sunday 6 Dec');
assert.strictEqual(run('materials', 'all').total, 57.3);
assert.strictEqual(run('materials', 'daily', { date: '2026-12-01' }).total, 7, 'undated row sits on the 1st of its billing month');
assert.strictEqual(run('materials', 'all', { folderId: 'a' }).total, 50.3, 'a project includes its sub-projects');
assert.strictEqual(run('labor', 'daily').total, 100, 'indirect pay is not Labor');
assert.strictEqual(run('overhead', 'daily').total, 45, 'indirect pay + project overhead; no company or deleted rows');
// The New Year week is one whole week, so 1 to 3 January 2027 are never left out.
const newYear = { ...data, expenses: [['2026-12-28T09:00', 1], ['2026-12-31T23:00', 10], ['2027-01-01T00:30', 100], ['2027-01-02T09:00', 1000],
    ['2027-01-03T23:59', 10000], ['2027-01-04T00:00', 100000]].map(([dateTime, amount]) => ({ projectId: 'pa', expenseName: 'Boards', amount, dateTime })) };
[['2026-12-31', 11111], ['2027-01-01', 11111], ['2027-01-03', 11111], ['2027-01-04', 100000]].forEach(([date, total]) =>
    assert.strictEqual(R.report(newYear, { section: 'materials', period: 'weekly', date, folderId: '', isOverheadPay }).total, total, 'the week of ' + date));
const empty = run('materials', 'daily', { date: '2026-01-01' });
assert.strictEqual(empty.count, 0);
assert.strictEqual(empty.latest, '2026-12-04');
assert.match(empty.html, /No materials recorded/);
assert.match(run('materials', 'all').html, /Materials per project/);
assert.match(run('materials', 'all').html, /Prado &lt;Residence&gt;/, 'names are escaped');
assert.doesNotMatch(run('materials', 'all').html, /<Residence>/);
for (const s of ['materials', 'labor', 'overhead']) {
    assert.ok(run(s, 'all').html.includes(R.SECTIONS[s].color), s + ' bars use their own colour');
}

console.log('✅ pc-expense-reports tests passed');
