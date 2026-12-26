// ════════════════════════════════════════════════════════════════════
// ADD / EDIT PAYROLL REDESIGN TESTS: run with  node tests/add-payroll-ui.test.js
//
// Zero dependencies. The two payroll pop-ups got a new look ON TOP of their old
// fields: every input/select keeps its id and value, js/add-payroll-ui.js draws
// the job list, the buttons and the pay slip from them.
//   U…  the pure half of js/add-payroll-ui.js (no document);
//   M…  the Add markup in admin.html;   E…  the Edit markup;
//   H…  the hooks and the two fixes in js/expenses-module.js.
// Spec: docs/superpowers/specs/2026-12-24-add-payroll-redesign-design.md
// ════════════════════════════════════════════════════════════════════
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (rel) => { const p = path.join(ROOT, rel); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n') : ''; };

let passed = 0, failed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
function eq(actual, expected, label) {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  if (a !== b) throw new Error((label || '') + ' expected ' + b + ', got ' + a);
}

const UI_SRC = read('js/add-payroll-ui.js');
const HTML = read('admin.html');
const EXP = read('js/expenses-module.js');

function loadUI() {
  const sandbox = { window: {}, console };
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);
  vm.runInContext(read('js/add-expense-ui.js'), sandbox, { filename: 'add-expense-ui.js' });
  vm.runInContext(UI_SRC, sandbox, { filename: 'add-payroll-ui.js' });
  return sandbox.window.AddPayrollUI;
}

// ── U: the pure half ─────────────────────────────────────────────────
console.log('\nadd-payroll-ui: the pure half');
let UI = null;
test('U0 the file loads without a document and sets window.AddPayrollUI', () => {
  assert(UI_SRC, 'js/add-payroll-ui.js is missing');
  UI = loadUI();
  assert(UI && typeof UI.slip === 'function', 'AddPayrollUI.slip missing');
});

const CONTRACTS = [
  { id: 'r1', workerName: 'Ramon Santos', scope: 'Drywall works', agreedAmount: 18000, trade: 'Carpenter', category: 'labor' },
  { id: 'r2', workerName: 'ramon  santos ', scope: 'Pull-out works', agreedAmount: 24000, category: 'labor' },
  { id: 'r3', workerName: 'Ramon Santos', scope: 'Ceiling works', agreedAmount: 9000, category: 'labor' },
  { id: 'j1', workerName: 'Joel Cruz', scope: 'Masonry works', payBasis: 'daily', trade: 'Mason', category: 'labor' },
  { id: 'b1', workerName: 'Bright Electrical', scope: 'Electrical works', agreedAmount: 45000, category: 'outsource' },
];
const PAID = { r1: 12500, r2: 16800, r3: 9000, j1: 12400, b1: 0 };
const stats = (c) => {
  const paid = PAID[c.id] || 0;
  if (c.payBasis === 'daily') return { agreed: 0, paid, remaining: 0, daily: true };
  const agreed = Number(c.agreedAmount) || 0;
  return { agreed, paid, remaining: agreed - paid, daily: false };
};
const jobs = (o) => UI.jobs(Object.assign({ contracts: CONTRACTS, name: 'Ramon Santos', picks: [], others: false, staff: false, stats, tagOf: () => '' }, o));
const ids = (r) => r.rows.map(x => x.id);

test('U1 key ignores capitals and extra spaces', () => {
  eq(UI.key('  Ramon   SANTOS '), 'ramon santos');
  eq(UI.key(null), '');
});

test('U2 people: one per name, last paid first, role from the latest payment then from the contract', () => {
  const p = UI.people([
    { workerName: 'Dante Lim', role: 'Painter', paymentDate: '2026-12-01' },
    { workerName: 'dante lim', role: '', paymentDate: '2026-12-20T09:30' },
    { workerName: 'Ana Reyes', role: 'Site coordinator', paymentDate: '', createdAt: new Date(2026, 11, 22) },
    { workerName: 'Dante Lim', role: 'Helper', paymentDate: '2026-11-02' },
    { workerName: '  ', role: 'Nobody', paymentDate: '2026-12-24' },
  ], CONTRACTS);
  eq(p.map(x => x.name), ['Ana Reyes', 'dante lim', 'Bright Electrical', 'Joel Cruz', 'Ramon Santos']);
  eq(p[1].role, 'Painter', 'the latest payment that says a role');
  eq(p[3].role, 'Mason', 'the contract\'s trade when never paid');
});

test('U2b suggestions: recent names when empty, matches while typing, nothing once the name is known', () => {
  const p = UI.people([{ workerName: 'Dante Lim', paymentDate: '2026-12-01' }, { workerName: 'Joel Cruz', paymentDate: '2026-12-02' }], CONTRACTS);
  eq(UI.suggest(p, ''), { known: false, label: 'Paid recently', names: ['Joel Cruz', 'Dante Lim'] });
  eq(UI.suggest(p, 'san'), { known: false, label: 'Is it', names: ['Ramon Santos'] });
  eq(UI.suggest(p, 'joel cruz').known, true);
  eq(UI.suggest(p, 'Nena'), { known: false, label: 'New name. It will be saved with this entry.', names: [] });
  eq(UI.suggest([], ''), { known: false, label: '', names: [] });
  eq(UI.suggest(UI.people([], CONTRACTS), '').label, 'On this project', 'nobody paid yet');
  const many = UI.people(Array.from({ length: 9 }, (_, i) => ({ workerName: 'W' + i, paymentDate: '2026-12-0' + (i + 1) })), []);
  eq(UI.suggest(many, '').names.length, 4, 'four at most');
});

test('U3 only the named worker\'s jobs; others on request; a linked account brings all its contracts', () => {
  eq(ids(jobs({})), ['r1', 'r2', 'r3']);
  eq([jobs({}).ownCount, jobs({}).otherCount], [3, 2]);
  eq(ids(jobs({ others: true })), ['r1', 'r2', 'r3', 'j1', 'b1'], 'every contract stays reachable, Out Source too');
  eq(ids(jobs({ picks: ['b1'] })), ['r1', 'r2', 'r3', 'b1'], 'a ticked job always shows');
  const linked = [{ id: 'a', workerName: 'Jun T.', workerId: 'w5', scope: 'A' }, { id: 'b', workerName: 'John Test', workerId: 'w5', scope: 'B' },
                  { id: 'c', workerName: 'John Test', workerId: 'w7', scope: 'C' }];
  const tagOf = (c) => ' · W-000' + c.workerId.slice(1);
  const r = UI.jobs({ contracts: linked, name: 'john test', picks: [], others: false, staff: false, stats, tagOf });
  eq(ids(r), ['a', 'b', 'c']);
  eq(r.rows.map(x => x.sub), ['W-0005', 'W-0005', 'W-0007'], 'two people with one name are told apart');
});

test('U4 what a row says to the owner', () => {
  const r = Object.fromEntries(jobs({ others: true, picks: ['r1'] }).rows.map(x => [x.id, x]));
  eq([r.r1.title, r.r1.on, r.r1.pct, r.r1.right, r.r1.rightSub], ['Drywall works', true, 69, '₱5,500.00 left', 'of ₱18,000.00']);
  eq([r.r3.right, r.r3.pct], ['Fully paid', 100]);
  eq([r.j1.sub, r.j1.right, r.j1.rightSub, r.j1.pct], ['Joel Cruz, Daily pay job', '₱12,400.00', 'paid so far', null]);
  eq(r.b1.sub, 'Bright Electrical, Out Source');
  const none = UI.jobs({ contracts: [{ id: 'z', workerName: 'A', scope: 'Z', agreedAmount: 0 }], name: 'A', picks: [], staff: false, stats, tagOf: () => '' }).rows[0];
  eq([none.right, none.pct], ['No amount set', null], 'never "Fully paid"');
  const over = UI.jobs({ contracts: [{ id: 'r3', workerName: 'A', scope: 'Z', agreedAmount: 8000 }], name: 'A', picks: [], staff: false, stats, tagOf: () => '' }).rows[0];
  eq([over.right, over.rightSub, over.pct], ['Fully paid', '₱1,000.00 over', 100]);
  eq(UI.jobs({ contracts: [{ id: 'q', workerName: 'A', scope: 'Package', works: ['x', { name: 'y' }], agreedAmount: 5 }], name: 'A', picks: [], staff: false, stats, tagOf: () => '' }).rows[0].title, 'Package (2 works)');
});

test('U5 staff rows are the same whatever the contract total, and hold no balance', () => {
  const seen = [5000, 1000000, 100].map(a => JSON.stringify(UI.jobs({ contracts: [{ id: 'r1', workerName: 'A', scope: 'Wall', agreedAmount: a }], name: 'A', picks: ['r1'], staff: true, stats, tagOf: () => '' })));
  seen.forEach(s => eq(s, seen[0]));
  assert(!/₱|left|paid/i.test(seen[0]), seen[0]);
  const daily = jobs({ name: 'Joel Cruz', staff: true }).rows[0];
  eq(daily.right, '₱12,400.00', 'a daily job has no total, so what it was paid stays');
});

test('U6 Regular pay is ticked by itself only when the worker has no contract job', () => {
  const on = (o) => UI.regularOn(Object.assign({ applies: true, name: 'A', picks: [], ownCount: 0, regular: null, dropped: false }, o));
  eq(on({}), true);
  eq(on({ ownCount: 2 }), false, 'has jobs (also when they load late): must choose');
  eq(on({ ownCount: 2, regular: true }), true);
  eq(on({ regular: false }), false, 'unticked by hand');
  eq(on({ picks: ['r1'], regular: true }), false, 'a job is ticked');
  eq(on({ name: ' ' }), false);
  eq(on({ applies: false }), false, 'office pay');
});
test('U7 after a ticked job was dropped with the old name, nothing is chosen for them', () => {
  eq(UI.regularOn({ applies: true, name: 'B', picks: [], ownCount: 0, regular: null, dropped: true }), false);
  eq(UI.ownIds(CONTRACTS, 'RAMON santos'), ['r1', 'r2', 'r3']);
  eq(UI.ownIds(CONTRACTS, ''), []);
});

test('U8 the over-cap note: the owner sees by how much, staff see nothing while typing', () => {
  const l = [{ title: 'Drywall', amount: 6000, left: 5500, capped: true }, { title: 'X', amount: 10, left: 100, capped: true }];
  eq(UI.over(l, false), 'This is ₱500.00 more than what is left on the job. You can still save it.');
  eq(UI.over(l, true), '');
  eq(UI.over([{ title: 'D', amount: 900, left: 0, capped: false }], false), '', 'a daily job has no cap');
  eq(UI.over([{ title: 'D', amount: 100, left: -50, capped: true }], false), 'This is ₱100.00 more than what is left on the job. You can still save it.');
  eq(UI.over([{ title: 'D', amount: 5500, left: 5500, capped: true }], false), '');
});

const BASE = { mode: 'add', type: 'direct', overhead: false, name: 'Ramon Santos', amount: 5000, method: 'cash', from: 'company',
  who: '', whoName: '', date: '2026-12-24', dayOther: false, todayKey: '2026-12-24', picks: ['r1'], part: 'progress', regularOn: false, staff: false,
  lines: [{ title: 'Drywall works', amount: 5000, left: 5500, capped: true }] };
const slip = (o) => UI.slip(Object.assign({}, BASE, o));

test('U9 the slip for one job', () => {
  const s = slip({});
  eq([s.lead, s.name, s.amount], ['You are paying', 'Ramon Santos', '₱5,000.00']);
  eq(s.lines, [{ title: 'Drywall works', sub: '₱500.00 left after this', amount: '' }]);
  eq([s.how, s.date, s.count, s.todo, s.title], ['Cash', 'Today, 24 Dec 2026', 'Labor', 0, 'Ready to save']);
  eq(s.checks.map(c => c.label), ['Worker’s name', 'Which job', 'Which part of the job', 'Amount', 'How you paid']);
  eq(slip({ staff: true }).lines, [{ title: 'Drywall works', sub: '', amount: '' }], 'staff: no balance');
  eq(slip({ mode: 'edit' }).lead, 'You paid');
});
test('U10 two jobs show how the payment is shared; regular, office and government say so', () => {
  const two = slip({ amount: 5080, picks: ['r1', 'r2'], lines: [{ title: 'A', amount: 2200, left: 5500, capped: true }, { title: 'B', amount: 2880, left: 7200, capped: true }] });
  eq(two.lines.map(l => [l.title, l.amount, l.sub]), [['A', '₱2,200.00', '₱3,300.00 left after this'], ['B', '₱2,880.00', '₱4,320.00 left after this']]);
  eq(slip({ picks: [], lines: [], regularOn: true }).lines[0].title, 'Regular pay');
  eq(slip({ picks: [], lines: [] }).lines[0].title, 'No job picked yet');
  const office = slip({ type: 'indirect', overhead: true, picks: [], lines: [] });
  eq([office.lines[0].title, office.count, office.checks.map(c => c.key).includes('job')], ['Office or supervision', 'Overhead', false]);
  const gov = slip({ type: 'liability', overhead: true, picks: [], lines: [] });
  eq([gov.lead, gov.lines[0].title, gov.count], ['Contribution for', 'Government contribution', 'Overhead']);
  const site = slip({ type: 'liability', picks: [], lines: [], regularOn: true });
  eq([site.lines[0].title, site.count], ['Government contribution', 'Labor'], 'the burden follows its worker');
});
test('U11 the checklist is what stops the save', () => {
  const s = slip({ name: ' ', amount: 0, method: '', date: '', picks: [], lines: [] });
  eq(s.checks.filter(c => !c.done).map(c => c.key), ['name', 'job', 'amount', 'how']);
  eq([s.title, s.name, s.how, s.date], ['4 more to fill in', 'No name yet', 'Not picked yet', 'Not set']);
  eq(slip({ picks: [], lines: [] }).checks.filter(c => !c.done).map(c => c.key), ['job'], 'a worker with jobs must choose');
  eq(slip({ date: '' }).todo, 0, 'the date is optional');
  eq(slip({ date: '', dayOther: true }).checks.filter(c => !c.done).map(c => c.key), ['date'], '"Other day" tapped, no day');
});
test('U13 a contract job needs its part: advance, progress or final (owner, 24 Dec 2026)', () => {
  const missing = (o) => slip(o).checks.filter(c => !c.done).map(c => c.key);
  eq(missing({ part: '' }), ['part'], 'one job');
  eq(missing({ part: '', picks: ['r1', 'r2'] }), ['part'], 'two jobs, asked once');
  eq(missing({ part: '', mode: 'edit' }), ['part'], 'Edit too');
  eq(missing({ part: '', staff: true }), ['part'], 'staff too');
  ['advance', 'progress', 'final'].forEach(v => eq(slip({ part: v }).title, 'Ready to save', v));
  const asked = (o) => slip(Object.assign({ part: '', picks: [], lines: [] }, o)).checks.some(c => c.key === 'part');
  eq([asked({ regularOn: true }), asked({ type: 'indirect', overhead: true }), asked({})], [false, false, false],
    'regular pay, office pay, or no job yet: the question is not on the screen');
});
test('U12 petty cash needs whose and a day', () => {
  const s = slip({ from: 'petty_cash', who: '', date: '' });
  eq(s.checks.filter(c => !c.done).map(c => c.key), ['whose', 'date']);
  eq(slip({ from: 'petty_cash', who: 'b-1', whoName: 'Liza Tan' }).how, 'Cash, petty cash of Liza Tan');
  const mine = slip({ from: 'mine', date: '' });
  eq(mine.checks.filter(c => !c.done).map(c => c.key), ['date'], 'my own: only the day');
  eq(mine.how, 'Cash, my petty cash');
});

// ── M: the Add markup ────────────────────────────────────────────────
console.log('\nadd-payroll-ui: the pop-ups in admin.html');
const cut = (from, to) => { const i = HTML.indexOf(from), j = HTML.indexOf(to, i); return i >= 0 && j > i ? HTML.slice(i, j) : ''; };
const ADD = cut('<div id="addPayrollModal"', '<!-- /addPayrollModal -->');
const EDIT = cut('<div id="editPayrollModal"', '<!-- /editPayrollModal -->');
const has = (src, id) => new RegExp('id="' + id + '"').test(src);
const OLD_IDS = ['WorkerName', 'Role', 'ContractRow', 'ContractRemaining', 'MilestoneRow', 'Milestone', 'Method', 'PaidFromRow', 'PaidFrom',
  'PaidPersonRow', 'PaidPerson', 'LiabilityForRow', 'Total', 'Date', 'ReceiptGrid', 'Notes'];

test('M1 Add keeps every old field', () => {
  assert(ADD, 'the Add pop-up with its end marker');
  OLD_IDS.concat(['ContractList', 'ContractSplitPreview', 'Receipt']).forEach(n => assert(has(ADD, 'pay' + n), 'pay' + n));
  ['addPayrollForm', 'addPayrollBtn'].forEach(id => assert(has(ADD, id), id));
  assert(/<input type="radio" name="payMode" value="lamsam" checked/.test(ADD), 'lump sum');
  ['direct', 'indirect', 'liability'].forEach(v => assert(new RegExp('name="payLaborType" value="' + v + '"').test(ADD), v));
  ['direct', 'indirect'].forEach(v => assert(new RegExp('name="payLiabilityFor" value="' + v + '"').test(ADD), 'burden ' + v));
  ['cash', 'gcash', 'bank_transfer', 'cheque'].forEach(v => {
    assert(ADD.includes('<option value="' + v + '">'), 'option ' + v);
    assert(ADD.includes('data-method="' + v + '"'), 'button ' + v);
  });
  ['advance', 'progress', 'final'].forEach(v => assert(ADD.includes("paySetMilestone(this,'" + v + "')"), v));
  assert(/<input type="date"[^>]*id="payDate"/.test(ADD), 'the date is a day only');
  assert(/id="payTotal"[^>]*oninput="fmtBudgetInput\(this\)"/.test(ADD), 'the amount keeps its commas');
});
test('M2 the native `required` stays, so the form still guards itself if the script fails', () => {
  assert(/id="payWorkerName"[^>]*required/.test(ADD) && /id="payMethod" required/.test(ADD), 'Add');
  assert(!/novalidate/i.test(ADD + EDIT), 'only the script turns it off');
  assert(/\.noValidate = true/.test(UI_SRC), 'and the script does');
});
test('M3 plain words, and none of the old office words', () => {
  ['Add payroll entry', 'What is this payment for?', 'Work on site', 'Office or supervision', 'Government contribution',
   'Whose contribution is it?', 'Who are you paying?', 'Their work', 'Which job is it for?', 'Which part of the job?',
   'How much did you pay?', 'How did you pay?', 'Whose money was used?', 'When did you pay?', 'Anything to keep with it?',
   'Paid with', 'Counted in', 'Save entry'].forEach(w => assert(ADD.includes(w), 'missing words: ' + w));
  ['Labor category', 'Indirect', 'Liability<', 'Milestone<', 'Mode of Payment', 'burden', 'capped'].forEach(w =>
    assert(!ADD.replace(/<!--[\s\S]*?-->/g, '').includes(w), 'old words left: ' + w));
});
test('M4 the look: old styles gone, the new script loads after the two it needs', () => {
  assert(!/apr-scope/.test(HTML), 'no .apr-scope left');
  assert(/<div id="addPayrollModal" class="exp-modal apx">/.test(ADD) && /<div id="editPayrollModal" class="exp-modal apx">/.test(EDIT), 'both use .apx');
  const at = (f) => HTML.indexOf('<script src="js/' + f + '?v=');
  assert(at('add-payroll-ui.js') > at('add-expense-ui.js') && at('add-expense-ui.js') > at('expenses-module.js') && at('expenses-module.js') > 0, 'script order');
});

// ── E: the Edit markup ───────────────────────────────────────────────
test('E1 Edit keeps every old field, one job at a time', () => {
  assert(EDIT, 'the Edit pop-up with its end marker');
  OLD_IDS.concat(['Contract', 'PettyNote', 'ReceiptInput']).forEach(n => assert(has(EDIT, 'editPay' + n), 'editPay' + n));
  ['editPayrollForm', 'editPayrollBtn'].forEach(id => assert(has(EDIT, id), id));
  assert(/<input type="radio" name="editPayMode" value="lamsam" checked/.test(EDIT), 'lump sum');
  assert(/<select id="editPayContract" onchange="lcUpdateRemainingHint\('editPayContract','editPayContractRemaining'\)">/.test(EDIT), 'one contract');
  ['advance', 'progress', 'final'].forEach(v => assert(new RegExp('data-mile="' + v + '"[^>]*editPaySetMilestone\\(this,\'' + v + '\'\\)').test(EDIT), v));
  ['Edit payroll entry', 'What is this payment for?', 'Which job is it for?', 'Save changes'].forEach(w => assert(EDIT.includes(w), w));
  assert(/id="editPayWorkerName"[^>]*required/.test(EDIT) && /id="editPayMethod" required/.test(EDIT), 'required');
});
test('E3 "Which part of the job?" is not optional, in Add and in Edit, and says so when missed', () => {
  [['Add', ADD, 'payMilestoneRow'], ['Edit', EDIT, 'editPayMilestoneRow']].forEach(([n, src, id]) => {
    const row = src.slice(src.indexOf('id="' + id + '"'), src.indexOf('</div>', src.indexOf('type="hidden"', src.indexOf('id="' + id + '"'))));
    assert(row.includes('Which part of the job?') && !/optional/i.test(row), n + ': no "optional"');
    assert(/data-err="part" style="display:none;">Tap Advance, Progress or Final\.</.test(row), n + ': the reminder sits in its own row');
  });
  assert(/part: val\(f, 'Milestone'\)/.test(UI_SRC), 'read from the field the save reads');
  assert(/if \(!picksOf\(f\)\.length && val\(f, 'Milestone'\)\) clearPart\(f\);/.test(UI_SRC), 'no job ticked: an old answer is not kept for the next one');
});
test('E2 Edit keeps the saved date as it is until another day is picked', () => {
  assert(/<input type="text"[^>]*id="editPayDate"/.test(EDIT), 'the raw value, not a date box that would drop the time');
  assert(has(EDIT, 'epxDay'), 'the day the person sees');
  const open = body('openEditPayrollModal');
  assert(/getElementById\('editPayDate'\)\.value\s*=\s*p\.paymentDate \|\| '';/.test(open), 'opened with the raw value');
  assert(!open.includes("'T00:00'"), 'no made-up midnight');
});

// ── H: hooks and fixes ───────────────────────────────────────────────
console.log('\nadd-payroll-ui: hooks in expenses-module.js');
function body(name) {
  const i = EXP.search(new RegExp('(async\\s+)?function ' + name + '\\s*\\(|window\\.' + name + '\\s*=\\s*function'));
  if (i < 0) return '';
  const j = EXP.indexOf('\n}', i);
  return EXP.slice(i, j + 2);
}
const REFRESH = 'window.AddPayrollUI && window.AddPayrollUI.refresh();';
test('H1 the new layer is redrawn when the form changes underneath it', () => {
  assert(body('lcPopulatePayrollPicker').includes(REFRESH), 'contracts or worker numbers arriving late');
  assert(body('payTogglePettyCash').includes(REFRESH), 'petty cash choices arriving late');
  assert(body('openExpModal').includes("window.AddPayrollUI && window.AddPayrollUI.opened('addPayrollModal');"), 'Add opens');
  assert(body('openEditPayrollModal').includes("window.AddPayrollUI && window.AddPayrollUI.opened('editPayrollModal');"), 'Edit opens');
  assert(body('openEditPayrollModal').includes("InputtedBy.mark(document.querySelector('#editPayrollModal .apx-hd-sub'), p)"), 'Inputted By stays');
});
test('H2 what is missing is shown before anything is built or sent', () => {
  const add = body('handleAddPayroll'), edit = body('handleEditPayroll');
  const g = (m) => "if (window.AddPayrollUI && !window.AddPayrollUI.ready('" + m + "')) return;";
  assert(add.includes(g('addPayrollModal')) && add.indexOf(g('addPayrollModal')) < add.indexOf('_fundable'), 'Add');
  assert(edit.includes(g('editPayrollModal')) && edit.indexOf(g('editPayrollModal')) < edit.indexOf('showExpLoading'), 'Edit');
  assert(add.includes('if (contractAlloc.length && !lcConfirmOverCapMulti(contractAlloc)) return;'), 'the over-cap stop stays');
});
test('H3 two split payments to one worker on one day stay two payments', () => {
  const m = /splitGroup: (.+?), splitIndex/.exec(body('handleAddPayroll'));
  assert(m, 'the splitGroup line');
  const make = new Function('paymentDate', '_splitStamp', 'workerName', 'return ' + m[1]);
  assert(make('2026-12-24', '1', 'A') !== make('2026-12-24', '2', 'A'), 'same day, two saves');
  assert(make('', '1', 'A') !== make('', '2', 'A'), 'no day, two saves');
  eq(make('2026-12-24', '1', 'A'), make('2026-12-24', '1', 'A'), 'legs of one save');
});
test('H4 the printed receipt shows a time only when one was recorded', () => {
  const f = body('_payDateText');
  assert(f, '_payDateText');
  const text = new Function(f + '; return _payDateText;')();
  assert(!/\d:\d\d/.test(text('2026-12-24')) && /24/.test(text('2026-12-24')), text('2026-12-24'));
  assert(!/\d:\d\d/.test(text('2026-12-24T00:00')), 'midnight is "no time"');
  assert(/3:30/.test(text('2026-12-24T15:30')), text('2026-12-24T15:30'));
  eq(text(''), '—');
  eq(text('<img src=x onerror=alert(1)>'), '—', 'it goes into the page as HTML: an unreadable date is never printed as typed');
  assert(body('printTransactionReceipt').includes('_payDateText(record.paymentDate)'), 'used by the receipt');
});
test('H6 Pay on a worker\u2019s row: filled in after the form is set up, dropped when it is closed', () => {
  const open = body('openExpModal'), close = body('closeExpModal');
  assert(open.indexOf("opened('addPayrollModal')") > open.indexOf('lcResetContractPicks()'), 'the ticks are cleared first, then the job is picked');
  assert(close.includes('window.AddPayrollUI && window.AddPayrollUI.closed(id);'), 'a cancelled Pay leaves no name behind');
  assert(/UI\.startWith = startWith;/.test(UI_SRC) && /UI\.closed = closed;/.test(UI_SRC), 'offered to the page');
  assert(/if \(who\.jobs\.length === 1\) pickJob\(f, who\.jobs\[0\]\);/.test(UI_SRC), 'one job is ticked; of several, the person chooses');
});
test('H7 Add always opens empty: closing it clears what was typed (owner, 24 Dec 2026)', () => {
  const src = /\n    function closed\(modalId\) \{[\s\S]*?\n    \}/.exec(UI_SRC);
  assert(src, 'closed()');
  const run = (mode, who) => {
    let resets = 0;
    const f = { mode, who, form: 'x' };
    new Function('of', '$', src[0] + '\nclosed("m");')((id) => (mode ? f : undefined), () => ({ reset() { resets++; } }));
    return [resets, f.who];
  };
  eq(run('add', null), [1, null], 'a cancelled Add Payment');
  eq(run('add', { name: 'A', jobs: [] }), [1, null], 'a cancelled Pay');
  eq(run('edit', null)[0], 0, 'Edit is filled from its row, never cleared here');
  eq(run('', null)[0], 0, 'any other pop-up');
});
test('H5 only a look: it never saves, and reads no table', () => {
  assert(UI_SRC && !/\.collection\(|\.rpc\(|sbClient|fetch\(|_saveRowsOnce|toISOString/.test(UI_SRC), 'no saving, no reading, no UTC dates');
  assert(UI_SRC.includes('window.lcIsOverheadPay(') && !/liabilityFor|=== 'indirect'/.test(UI_SRC), 'Labor or Overhead comes from the one rule in expenses-module.js');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) { failures.forEach(f => console.log(' - ' + f)); process.exit(1); }
