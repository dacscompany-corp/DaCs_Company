'use strict';
// Project Control › Overhead Expenses: the search box and date range over Expense
// Records (11 Dec 2026, "same as materials"). Display filters only — the cards
// above never move, the records and By Category follow them, and a staff account
// can never find a row by its pesos.

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'portal-app.compiled.js'), 'utf8');
const START = 'function OverheadDrill(', END = 'function _awId()';
const from = source.indexOf(START), to = source.indexOf(END, from);
assert.ok(from !== -1 && to !== -1, 'SLICE NOT FOUND: OverheadDrill');
const drillSource = source.slice(from, to);

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (err) { failed++; console.log('  FAIL ' + name + '\n       ' + (err && err.message)); }
}

const periods = [
  { id: 'p1', folderId: 'f1', name: 'Billing 1', billingNumber: 1, monthlyBudget: 1000 },
  { id: 'p2', folderId: 'f1', name: 'Billing 2', billingNumber: 2, monthlyBudget: 1000 }
];
const overheadTx = [
  { id: 'o1', category: 'Fuel', amount: 1234, date: '2026-11-03', description: 'Diesel for genset', billingPeriodId: 'p1' },
  { id: 'o2', category: 'Water', amount: 500, date: '2026-11-20', description: 'Maynilad bill', billingPeriodId: 'p2' },
  { id: 'o3', category: 'Rent', amount: 9000, date: '2026-12-01', description: 'Site office', billingPeriodId: null }
];
const indirectTx = [{ id: 'w1', projectId: 'p2', role: 'Foreman', amount: 2718.5, date: '2026-11-25', name: 'Juan Cruz' }];

function harness(role) {
  const state = [];
  let cursor = 0;
  const peso = n => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const context = vm.createContext({
    console,
    React: {
      Fragment: 'fragment',
      createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
      useState: initial => { const i = cursor++; if (!(i in state)) state[i] = initial; return [state[i], next => { state[i] = typeof next === 'function' ? next(state[i]) : next; }]; },
      useRef: initial => { const i = cursor++; if (!(i in state)) state[i] = { current: initial }; return state[i]; },
      useEffect() {}
    },
    _staff: () => role === 'staff', _ocmStatus: () => null, peso, Ico: {}, ExpenseInboxMount() {},
    _ovhdLocalToday: () => '2026-12-11', _pcTag: () => 'Petty cash',
    window: { OverheadReceipts: { of: () => [] } },
    firebase: { firestore: { FieldValue: { serverTimestamp: () => 'now' } } }, alert() {}, confirm: () => false,
    db: { collection() { throw new Error('the filter must not write'); } }
  });
  vm.runInContext(drillSource, context);
  const props = { project: { name: 'Sample', code: 'FLD-1' }, folderId: 'f1', childMonths: periods, overheadTx, indirectTx, contractAmount: 100000, allTimeOverhead: 13452.5, ocmPct: 0 };
  const render = () => { cursor = 0; return context.OverheadDrill(props); };
  const nodes = tree => [tree, ...(tree && tree.children || []).flatMap(c => typeof c === 'object' && c ? nodes(c) : [])];
  const text = tree => !tree || typeof tree === 'boolean' ? '' : typeof tree !== 'object' ? String(tree) : (tree.children || []).map(text).join('');
  const find = pred => nodes(render()).find(pred);
  const search = () => find(n => n.type === 'input' && n.props['aria-label'] === 'Search overhead expenses');
  const fromBox = () => find(n => n.type === 'input' && n.props['aria-label'] === 'From date');
  const toBox = () => find(n => n.type === 'input' && n.props['aria-label'] === 'To date');
  // The ids of the rows Expense Records lists now (each row's key is its id).
  const rows = () => nodes(render()).filter(n => n.type === 'tr' && n.props.key && n.props.key !== 'empty').map(n => n.props.key);
  const type = (box, value) => box().props.onChange({ target: { value } });
  return { render, find, search, fromBox, toBox, rows, type, text, nodes };
}

console.log('\nOverhead Expenses: search and date filter');

test('the toolbar is there: a search box, From / To dates, and N of M', () => {
  const d = harness('owner');
  assert.ok(d.search(), 'search box');
  assert.ok(d.fromBox() && d.toBox(), 'date range');
  assert.strictEqual(d.fromBox().props.type, 'date');
  assert.deepStrictEqual(d.rows().sort(), ['o1', 'o2', 'o3', 'w1']);
  assert.ok(/4 of 4/.test(d.text(d.render())), 'N of M');
});

test('search finds category, description, billing period and the Payroll tag, any case', () => {
  const d = harness('owner');
  d.type(d.search, 'fuel'); assert.deepStrictEqual(d.rows(), ['o1']);
  d.type(d.search, 'MAYNILAD'); assert.deepStrictEqual(d.rows(), ['o2']);
  d.type(d.search, 'billing 2'); assert.deepStrictEqual(d.rows().sort(), ['o2', 'w1']);
  d.type(d.search, 'unallocated'); assert.deepStrictEqual(d.rows(), ['o3']);
  d.type(d.search, 'payroll'); assert.deepStrictEqual(d.rows(), ['w1']);
  d.type(d.search, 'juan'); assert.deepStrictEqual(d.rows(), ['w1']);
  d.type(d.search, '   '); assert.strictEqual(d.rows().length, 4, 'blank search shows everything');
});

test('owner: amounts are found however they are typed', () => {
  const d = harness('owner');
  for (const q of ['1234', '1,234', '₱ 1,234.00', 'PHP1234']) { d.type(d.search, q); assert.deepStrictEqual(d.rows(), ['o1'], q); }
  d.type(d.search, '2718.5'); assert.deepStrictEqual(d.rows(), ['w1']);
});

test('staff: a number never finds a row by its pesos, and nothing filtered shows a peso', () => {
  const d = harness('staff');
  d.type(d.search, '1234'); assert.deepStrictEqual(d.rows(), [], 'amount search');
  d.type(d.search, '9,000'); assert.deepStrictEqual(d.rows(), []);
  d.type(d.search, 'fuel'); assert.deepStrictEqual(d.rows(), ['o1']);
  const out = JSON.stringify(d.render());
  assert.ok(!/₱|\bPHP\b|1,234|1234/.test(out), 'staff output carries a peso amount');
  assert.ok(!/amount/i.test(d.search().props.placeholder), 'staff placeholder offers amount search');
});

test('date range: inclusive, backwards reads the same, one side alone works, × clears', () => {
  const d = harness('owner');
  d.type(d.fromBox, '2026-11-03'); d.type(d.toBox, '2026-11-20');
  assert.deepStrictEqual(d.rows().sort(), ['o1', 'o2'], 'both ends inclusive');
  d.type(d.fromBox, '2026-11-25'); d.type(d.toBox, '2026-11-01');
  assert.deepStrictEqual(d.rows().sort(), ['o1', 'o2', 'w1'], 'backwards range');
  d.type(d.toBox, '');
  assert.deepStrictEqual(d.rows().sort(), ['o3', 'w1'], 'From alone');
  d.type(d.fromBox, ''); d.type(d.toBox, '2026-11-03');
  assert.deepStrictEqual(d.rows(), ['o1'], 'To alone');
  const clear = d.find(n => n.type === 'button' && n.props.title === 'Clear the date filter');
  assert.ok(clear, 'clear button while a date is set');
  clear.props.onClick();
  assert.strictEqual(d.rows().length, 4);
  assert.ok(!d.find(n => n.type === 'button' && n.props.title === 'Clear the date filter'), 'clear button gone');
});

test('search and dates combine', () => {
  const d = harness('owner');
  d.type(d.search, 'billing 2'); d.type(d.fromBox, '2026-11-21');
  assert.deepStrictEqual(d.rows(), ['w1']);
});

test('the cards above never move; By Category follows what is shown', () => {
  const d = harness('owner');
  const before = d.text(d.render());
  assert.ok(before.includes('13,452.50'), 'Total Overhead');
  d.type(d.search, 'fuel');
  const after = d.text(d.render());
  assert.ok(after.includes('13,452.50'), 'Total Overhead unchanged by the filter');
  assert.ok(/Shown: 1 of 4 entries · ₱ 1,234\.00/.test(after), 'By Category says what it covers');
  assert.ok(after.includes('100.0% of shown'), 'percent of what is shown');
  assert.ok(!after.includes('Water'), 'other categories leave By Category and the list');
  d.type(d.search, 'nothing like this');
  const none = d.text(d.render());
  assert.ok(none.includes('No entries match the current search or dates.'), 'empty list message');
  assert.ok(none.includes('Nothing matches the search or dates.'), 'empty By Category message');
});

test('staff By Category line shows the count only', () => {
  const d = harness('staff');
  d.type(d.search, 'billing');
  const out = d.text(d.render());
  assert.ok(/Shown: 3 of 4 entries(?! ·)/.test(out), out);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
