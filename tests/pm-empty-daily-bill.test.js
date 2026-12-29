// A daily bill with no expenses saves as a ₱0 bill (owner, 22 Dec 2026).
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '../js/pm-admin.js'), 'utf8').replace(/\r\n/g, '\n');
function slice(start) {
    const i = src.indexOf(start), j = src.indexOf('\n}', i);
    if (i < 0 || j < 0) throw new Error('SLICE NOT FOUND: ' + start);
    return src.slice(i, j + 2) + ';\n';
}
// The page's words (a client job's, or a company branch's) come from one table.
const wA = src.indexOf('const _PMW_TIP ='), wB = src.indexOf('// Put the open project\'s words on the page.', wA);
if (wA < 0 || wB < 0) throw new Error('SLICE NOT FOUND: the words of Daily Expenses');
const code = src.slice(wA, wB) + slice('function _pmWeekHasTypedLine()') + slice('function _pmWeekTotals()') + slice('window.pmWeekSave = async function()');
async function run({ editing = null, loadedFor = 'p1', typed = '', staged = [] } = {}) {
    const calls = [], alerts = [], toasts = [];
    const col = { add: async d => calls.push(['add', d]), doc: id => ({ update: async d => calls.push(['update', d, id]) }) };
    const ctx = {
        window: {}, console, alert: m => alerts.push(m), _pmToast: (m, bad) => toasts.push([m, !!bad]),
        document: { getElementById: id => id === 'pm-week-details' ? { value: typed } : { value: '' } },
        db: { collection: () => ({ doc: () => ({ collection: () => col }) }) },
        firebase: { firestore: { FieldValue: { serverTimestamp: () => 'now' } } },
        CompanyBranch: { is: () => false }, _pmActiveProject: { id: 'p1' }, _pmWeekEntries: [], _pmWeekStagedReceipts: staged, _pmWeekDate: '2026-12-22',
        _pmWeekEditingId: editing, _pmWeekLoadedFor: loadedFor, _pmFeePct: () => 15,
        _pmEntryReceiptList: () => [], _pmLoadWeekBuilder: async () => {},
        _pmWeekSaving: false, _pmWeekRemoved: null, _pmWeekSyncBill: () => {}, pmWeekCancelEdit: () => {}, confirm: () => true,
    };
    vm.runInNewContext(code, ctx);
    await ctx.window.pmWeekSave();
    return { calls, alerts, toasts };
}
(async () => {
    let r = await run();
    assert.deepStrictEqual([r.alerts.length, r.calls.length, r.calls[0][0]], [0, 1, 'add']);
    const d = r.calls[0][1];
    ['labor', 'materials', 'combined', 'overhead', 'directCostTotal', 'managementFee', 'grandTotal'].forEach(k => assert.strictEqual(d[k], 0, k));
    assert.strictEqual(d.entries.length, 0);
    assert.strictEqual(d.status, 'Submitted');
    r = await run({ editing: 'b1' });
    assert.deepStrictEqual([r.alerts.length, r.calls[0][0], r.calls[0][2]], [0, 'update', 'b1']);
    for (const o of [{ loadedFor: null }, { loadedFor: 'other' }, { typed: 'Mason' }, { staged: [{}] }]) {
        r = await run(o);
        assert.deepStrictEqual([r.alerts.length, r.calls.length], [1, 0], JSON.stringify(o));
    }
    console.log('pm-empty-daily-bill: all passed');
})().catch(e => { console.error(e); process.exit(1); });
