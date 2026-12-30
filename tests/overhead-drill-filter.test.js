'use strict';
// Project Control › Overhead (OverheadDrill), redesigned 30 Dec 2026: the groups, the daily list,
// the search box and dates, and the allowance. Display only: nothing here changes a saved record or
// the total, and a staff account can never find or read a row by its pesos.
// Spec: docs/superpowers/specs/2026-12-30-overhead-screen-redesign-design.md

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'portal-app.compiled.js'), 'utf8');
const slice = (start, end) => {
  const from = source.indexOf(start), to = source.indexOf(end, from);
  assert.ok(from !== -1 && to !== -1, 'SLICE NOT FOUND: ' + start);
  return source.slice(from, to);
};
const drillSource = slice('const LBR_ICONS = {', '// Project Control › Labor.') + slice('function _ocmStatus(', 'function buildProject(')
  + slice('function OverheadDrill(', 'function _awId()') + '\nthis.kindId = _ovhKindId;';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (err) { failed++; console.log('  FAIL ' + name + '\n       ' + (err && err.message)); }
}

const periods = [
  { id: 'p1', folderId: 'f1', month: 'November', year: 2026, billingNumber: 1, monthlyBudget: 1000 },
  { id: 'p2', folderId: 'f1', month: 'December', year: 2026, billingNumber: 2, monthlyBudget: 1000 }
];
const PHOTO = 'https://example.test/r.jpg';
const sample = [
  { id: 'o1', category: 'Fuel', amount: 1234, date: '2026-11-03', description: 'Diesel for genset', billingPeriodId: 'p1', receiptUrl: PHOTO },
  { id: 'o2', category: 'Water', amount: 500, date: '2026-11-20', description: 'Maynilad bill', billingPeriodId: 'p2', pettyCashBy: 'u9' },
  { id: 'o3', category: 'Rent', amount: 9000, date: '2026-12-01', description: 'Site office', billingPeriodId: null, receiptUrl: PHOTO }
];
const payroll = [{ id: 'w1', projectId: 'p2', role: 'Foreman', amount: 2718.5, date: '2026-11-20', name: 'Juan Cruz' }];

function harness(role, over) {
  const state = [], writes = [];
  let cursor = 0;
  const context = vm.createContext({
    console,
    React: {
      Fragment: 'fragment',
      createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
      useState: initial => { const i = cursor++; if (!(i in state)) state[i] = initial; return [state[i], next => { state[i] = typeof next === 'function' ? next(state[i]) : next; }]; },
      useRef: initial => { const i = cursor++; if (!(i in state)) state[i] = { current: initial }; return state[i]; },
      useEffect() {}
    },
    _staff: () => role === 'staff', peso: n => Number(n || 0).toLocaleString('en-PH', { maximumFractionDigits: 0 }), Ico: {}, ExpenseInboxMount() {},
    _ovhdLocalToday: () => '2026-12-11', _pcTag: () => 'Petty cash',
    window: { OverheadReceipts: { of: r => r.receiptUrl ? [r.receiptUrl] : [] }, openEditPayrollModal: id => writes.push(['payroll editor', id]) },
    firebase: { firestore: { FieldValue: { serverTimestamp: () => 'now' } } }, alert() {}, confirm: () => false,
    db: { collection: name => ({ doc: id => ({ update: async data => { writes.push([name, id, JSON.parse(JSON.stringify(data))]); } }) }) }
  });
  vm.runInContext(drillSource, context);
  const props = { project: { name: 'Sample Residence', code: 'FLD-1' }, folderId: 'f1', childMonths: periods, overheadTx: sample, indirectTx: payroll,
    contractAmount: 100000, allTimeOverhead: 13452.5, ocmPct: 0, period: 'All Time', onBack() {}, ...over };
  const render = () => { cursor = 0; return context.OverheadDrill(props); };
  const nodes = tree => [tree, ...(tree && tree.children || []).flatMap(c => typeof c === 'object' && c ? nodes(c) : [])];
  const text = tree => !tree || typeof tree === 'boolean' ? '' : typeof tree !== 'object' ? String(tree) : (tree.children || []).map(text).join('');
  const all = cls => nodes(render()).filter(n => (' ' + (n.props && n.props.className || '') + ' ').includes(' ' + cls + ' '));
  const find = pred => nodes(render()).find(pred);
  const box = label => find(n => n.props && n.props['aria-label'] === label && /^(input|select)$/.test(n.type));
  const press = label => { const b = find(n => n.type === 'button' && (text(n) === label || n.props.title === label)); assert.ok(b, 'no button "' + label + '"'); return b.props.onClick(); };
  const tile = name => all('ovh-tile').find(t => text(t).startsWith(name));
  const type = (label, value) => { const b = box(label); assert.ok(b, 'no box "' + label + '"'); b.props.onChange({ target: { value } }); };
  return { props, writes, render, find, all, box, press, tile, type, text, nodes, kindId: context.kindId,
    rows: () => all('ovh-row').map(n => n.props.key),
    words: cls => all(cls).map(text),
    days: () => all('ovh-day').map(d => [text(nodes(d).find(n => n.type === 'h3')), nodes(d).filter(n => (n.props && n.props.className || '').startsWith('ovh-row')).map(n => n.props.key)]) };
}

(async () => {
console.log('\nOverhead: the groups');

await test('each name goes to a plain group; the first match wins', () => {
  const { kindId } = harness('owner');
  const want = {
    tax: ['Business Loan', 'BIR PAYMENT 1st to 3rd Qtr', 'PCAB LICENSING', 'ITR 2026', 'Permits & Fees'],
    bills: ['Rental Space', 'Rent', 'OVERHEAD UTILITIES', 'WATER AND ELECTRICITY', 'Electrical UTILITY BILL', 'LOAD', 'Load Allowance', 'LOAD PHONE PAYMENT', 'Water', 'Internet', 'Globe Postpaid', 'Temporary Utilities'],
    move: ['Delivery Fee', 'Delivery Fee of Phone', 'Delivery and Toll Gate', 'HAULING', 'Hualing Services', 'Lalamove', 'Ladder Delivery', 'Mobilization', 'Pullout Items'],
    food: ['Allowance', 'Food Allowance', 'Grab Food', 'Food Bill', 'Pizza Allowance', 'worker food', 'Workers Meryenda', 'Incentive', 'Site Visit Food Allowance', 'Engineering Dept. Allowance'],
    ride: ['Autosweep RFID', 'RFID TOLL FEE', 'Gas Allowance', 'Gasoline', 'Fuel', 'Transpo Fee', 'Transportation', 'Painter Transportation Allowance', 'Grab Fee', 'angkas', 'Car Wash', 'CAR WASH & ALLOWANCE.', 'Parking', 'Car Maintenance', 'Project Site Visit', 'NLEX PAYMENT'],
    items: ['S PEN TABLET', 'AI Tool', 'Sako', 'A4 Bond Paper', 'Face Mask', 'Office Supplies', 'Equipment Rental', 'Safety Equipment', 'Welding Machine'],
    else: ['Seminar Fee', 'Training', 'Security', 'Miscellaneous', 'Uncategorized', 'Safety Office', '', null]
  };
  for (const [id, names] of Object.entries(want)) for (const n of names) assert.strictEqual(kindId(n), id, String(n));
});

await test('tiles: biggest first, Everything else last, empty groups left out, and they add up to the total', () => {
  const d = harness('owner', { overheadTx: [...sample, { id: 'o4', category: 'Seminar Fee', amount: 50000, date: '2026-10-01' }] });
  assert.deepStrictEqual(d.words('ovh-tname'), ['Rent, power, water and phone', 'Office and supervision pay', 'Toll, gas and transport', 'Everything else']);
  assert.deepStrictEqual(d.words('ovh-tamt'), ['₱ 9,500', '₱ 2,719', '₱ 1,234', '₱ 50,000']);
  assert.strictEqual(d.words('ovh-total')[0], '₱ 63,453');
});

await test('pay from Payroll is its own group, whatever the role is called', () => {
  const d = harness('owner', { indirectTx: [{ ...payroll[0], role: 'Delivery Coordinator' }] });
  d.tile('Office and supervision pay').props.onClick();
  assert.deepStrictEqual(d.rows(), ['w1']);
});

await test('pressing a tile lists its group; again, the total, or Show all entries brings all back', () => {
  const d = harness('owner'), name = 'Rent, power, water and phone';
  assert.strictEqual(d.words('ovh-ltitle')[0], 'All entries');
  assert.ok(!d.all('ovh-cols')[0].props.className.includes('picked'));
  d.tile(name).props.onClick();
  assert.deepStrictEqual(d.rows(), ['o3', 'o2']);
  assert.strictEqual(d.words('ovh-ltitle')[0], name);
  assert.strictEqual(d.tile(name).props['aria-pressed'], true);
  assert.ok(d.all('ovh-cols')[0].props.className.includes('picked'), 'a phone shows the group alone');
  d.press('Show all entries'); assert.strictEqual(d.rows().length, 4);
  d.tile(name).props.onClick(); d.tile(name).props.onClick(); assert.strictEqual(d.rows().length, 4);
  d.tile(name).props.onClick(); d.all('ovh-all')[0].props.onClick(); assert.strictEqual(d.rows().length, 4);
});

await test('a group with several names offers them; capital letters do not make another name', () => {
  const d = harness('owner', { overheadTx: [...sample, { id: 'a1', category: 'DACS Allowance', amount: 10, date: '2026-12-02' },
    { id: 'a2', category: 'Dacs Allowance', amount: 20, date: '2026-12-03' }, { id: 'a3', category: 'Food', amount: 5, date: '2026-12-04' }] });
  assert.ok(!d.box('Name'), 'not before a group is pressed');
  d.tile('Allowances and food').props.onClick();
  const options = d.box('Name').children.map(d.text);
  assert.deepStrictEqual(options, ['All names', 'Dacs Allowance, ₱ 30', 'Food, ₱ 5']);
  d.type('Name', 'dacs allowance'); assert.deepStrictEqual(d.rows(), ['a2', 'a1']);
  d.tile('Toll, gas and transport').props.onClick();
  assert.ok(!d.box('Name'), 'one name needs no box'); assert.deepStrictEqual(d.rows(), ['o1'], 'another group forgets the name');
});

await test('a group or a month whose last entry is deleted does not strand the list', () => {
  const d = harness('owner');
  d.tile('Toll, gas and transport').props.onClick(); assert.deepStrictEqual(d.rows(), ['o1']);
  d.props.overheadTx = sample.slice(1); assert.strictEqual(d.rows().length, 3, 'back to every entry');
  d.type('Dates', '2026-12'); d.props.overheadTx = sample.slice(0, 2);
  assert.ok(d.box('Dates').children.some(o => o.props.value === '2026-12'), 'the box still names the month it filters by');
});

console.log('\nOverhead: the daily list');

await test('entries sit under their day, newest first, with the day\'s total', () => {
  const d = harness('owner', { overheadTx: [...sample, { id: 'x', category: 'Water', amount: 7, date: '' }] });
  assert.deepStrictEqual(d.days(), [['Tuesday, 1 December 2026₱ 9,000', ['o3']], ['Friday, 20 November 2026₱ 3,219', ['w1', 'o2']],
    ['Tuesday, 3 November 2026₱ 1,234', ['o1']], ['No date₱ 7', ['x']]]);
});

await test('twelve entries first, never half a day, then twenty more', () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ id: 'm' + i, category: 'Water', amount: 1, date: i < 10 ? '2026-12-20' : i < 15 ? '2026-12-19' : '2026-12-' + String(18 - Math.floor((i - 15) / 2)).padStart(2, '0') }));
  const d = harness('owner', { overheadTx: many, indirectTx: [] });
  assert.strictEqual(d.rows().length, 15, 'the 19th is shown whole');
  d.press('Show 20 more'); assert.strictEqual(d.rows().length, 35);
  d.press('Show the last 5'); assert.strictEqual(d.rows().length, 40);
  assert.ok(!d.find(n => n.type === 'button' && /^Show (20|the last)/.test(d.text(n))));
  d.type('Search overhead', 'water'); assert.strictEqual(d.rows().length, 15, 'a new search starts at the top');
});

await test('each entry says what it was for, and has the right buttons', () => {
  const d = harness('owner');
  assert.deepStrictEqual(d.words('ovh-sub'), ['Site office · Not in a billing', 'Juan Cruz · From Payroll · December 2026 billing',
    'Maynilad bill · Petty cash · No receipt · December 2026 billing', 'Diesel for genset · November 2026 billing']);
  const has = id => { const row = d.all('ovh-row').find(r => r.props.key === id); return d.nodes(row).filter(n => (n.props && n.props.className || '').split(' ').includes('ovh-act')).map(n => n.props.title); };
  assert.deepStrictEqual(has('o1'), ['View receipt', 'Edit', 'Delete']);
  assert.deepStrictEqual(has('o2'), ['Edit', 'Delete'], 'no receipt, no button');
  assert.deepStrictEqual(has('w1'), ['Edit in Payroll'], 'payroll pay is edited in Payroll and never deleted here');
  d.press('Edit in Payroll'); assert.deepStrictEqual(d.writes, [['payroll editor', 'w1']]);
});

console.log('\nOverhead: search and dates');

await test('search finds category, description, billing period and the tags, any case', () => {
  const d = harness('owner'), find = (q, want) => { d.type('Search overhead', q); assert.deepStrictEqual(d.rows().sort(), want, q); };
  find('fuel', ['o1']); find('MAYNILAD', ['o2']); find('december 2026', ['o2', 'w1']); find('unallocated', ['o3']); find('not in a billing', ['o3']);
  find('payroll', ['w1']); find('juan', ['w1']); find('petty cash', ['o2']); find('no receipt', ['o2']); find('   ', ['o1', 'o2', 'o3', 'w1']);
});

await test('owner: amounts are found however they are typed', () => {
  const d = harness('owner');
  for (const q of ['1234', '1,234', '₱ 1,234.00', 'PHP1234']) { d.type('Search overhead', q); assert.deepStrictEqual(d.rows(), ['o1'], q); }
  d.type('Search overhead', '2718.5'); assert.deepStrictEqual(d.rows(), ['w1']);
});

await test('dates: one month, or from and to; one side alone works and backwards reads the same', () => {
  const d = harness('owner');
  assert.deepStrictEqual(d.box('Dates').children.map(d.text), ['All dates', 'December 2026', 'November 2026', 'Choose dates']);
  assert.ok(!d.box('From date'), 'the two date boxes wait for Choose dates');
  d.type('Dates', '2026-11'); assert.deepStrictEqual(d.rows().sort(), ['o1', 'o2', 'w1']);
  d.type('Dates', 'pick'); assert.strictEqual(d.rows().length, 4, 'nothing chosen yet, so everything');
  d.type('From date', '2026-11-03'); d.type('To date', '2026-11-20'); assert.deepStrictEqual(d.rows().sort(), ['o1', 'o2', 'w1'], 'both ends count');
  d.type('From date', '2026-12-01'); assert.deepStrictEqual(d.rows().sort(), ['o2', 'o3', 'w1'], 'backwards');
  d.type('To date', ''); assert.deepStrictEqual(d.rows(), ['o3'], 'From alone');
  d.type('From date', ''); d.type('To date', '2026-11-03'); assert.deepStrictEqual(d.rows(), ['o1'], 'To alone');
  d.type('Dates', 'all'); assert.strictEqual(d.rows().length, 4);
});

await test('group, search and dates combine, and never move the total, the tiles or the allowance', () => {
  const d = harness('owner', { ocmPct: 10 }), still = () => JSON.stringify([d.words('ovh-total'), d.words('ovh-tamt'), d.words('ovh-allow')]), before = still();
  assert.strictEqual(d.words('ovh-ltext')[0], '4 entries, ₱ 13,453, newest first');
  d.tile('Rent, power, water and phone').props.onClick(); d.type('Dates', '2026-11'); d.type('Search overhead', 'may');
  assert.deepStrictEqual(d.rows(), ['o2']);
  assert.strictEqual(d.words('ovh-ltext')[0], 'Showing 1 entry, ₱ 500, newest first');
  assert.strictEqual(still(), before);
  d.type('Search overhead', 'nothing like this');
  assert.deepStrictEqual(d.rows(), []); assert.ok(/Nothing matches/.test(d.words('ovh-none')[0]));
});

await test('the page\'s own date filter is named beside the total', () => {
  const all = harness('owner'), month = harness('owner', { period: 'This Month', ocmPct: 10 });
  assert.ok(all.text(all.all('ovh-all')[0]).startsWith('Total overhead so far'));
  assert.ok(month.text(month.all('ovh-all')[0]).startsWith('Total overhead, This Month'));
  assert.ok(/counts every date/i.test(month.words('ovh-allow')[0]), 'the allowance is always all-time');
  const none = harness('owner', { overheadTx: [], indirectTx: [] });
  assert.ok(/No overhead yet\. Press “Add expense”/.test(none.words('ovh-none')[0]));
});

console.log('\nOverhead: the allowance');

await test('left, almost used up, over: always from every date', () => {
  const say = over => harness('owner', over).words('ovh-allow')[0];
  assert.ok(/Not set yet/.test(say({})));
  assert.ok(/20% of the contract.*₱ 6,548 left.*Allowed ₱ 20,000, spent ₱ 13,453\./.test(say({ ocmPct: 20 })), say({ ocmPct: 20 }));
  assert.ok(/₱ 1,548 left.*Almost used up/.test(say({ ocmPct: 15 })));
  assert.ok(/₱ 3,453 over/.test(say({ ocmPct: 10 })));
  assert.ok(/₱ 10,000 over/.test(say({ ocmPct: 10, allTimeOverhead: 20000 })), 'spent is the all-time figure');
  const none = harness('owner', { contractAmount: 0 });
  assert.ok(/no contract amount/.test(none.words('ovh-allow')[0])); assert.ok(!none.find(n => n.type === 'button' && none.text(n) === 'Set allowance'));
});

await test('it is typed on the page and saved as folders.ocmPct', async () => {
  const d = harness('owner'), label = 'Overhead allowance, percent of the contract';
  d.press('Set allowance');
  d.press('10%'); assert.ok(/That is ₱ 10,000 of the ₱ 100,000 contract/.test(d.words('ovh-allow')[0]));
  d.type(label, '8.5'); await d.press('Save');
  assert.deepStrictEqual(d.writes, [['folders', 'f1', { ocmPct: 8.5 }]]);
  assert.ok(!d.box(label), 'the box closes');
  d.press('Set allowance'); d.type(label, '150'); await d.press('Save');
  assert.strictEqual(d.writes.length, 1); assert.ok(/from 0 to 100/.test(d.words('ovh-allow')[0]));
  d.press('Cancel'); assert.ok(!d.box(label));
  const e = harness('owner', { ocmPct: 10 });
  e.press('Change'); assert.strictEqual(e.box(label).props.value, '10');
  e.type(label, ''); await e.press('Save'); assert.deepStrictEqual(e.writes, [['folders', 'f1', { ocmPct: 0 }]], 'empty removes it');
});

console.log('\nOverhead: staff');

await test('staff see shares of the overhead only: no peso, no allowance, no contract, no buttons', () => {
  const d = harness('staff', { ocmPct: 10 });
  d.tile('Rent, power, water and phone').props.onClick();
  for (const tree of [harness('staff', { ocmPct: 10 }).render(), d.render()]) {
    assert.ok(!/₱|\bPHP\b|1,234|1234|9,000|9000|13,45|2,719|2718/.test(JSON.stringify(tree)), 'staff output carries a peso amount');
    assert.ok(!/contract|allowance, |Allowed/i.test(d.text(tree)), d.text(tree));
    assert.ok(!d.nodes(tree).some(n => n.type === 'a' || /ovh-act|ovh-dots/.test(n.props && n.props.className || '')), 'staff got a document or an edit button');
  }
  assert.deepStrictEqual(d.words('ovh-tamt'), ['71%', '20%', '9%']);
  assert.strictEqual(d.words('ovh-ltext')[0], '2 entries, newest first');
  assert.ok(!d.find(n => n.type === 'button' && d.text(n) === 'Add expense'));
  assert.ok(!d.words('ovh-sub').join().includes('No receipt'), 'receipts are not theirs to see');
});

await test('staff: a number never finds a row by its pesos, and the box does not offer it', () => {
  const d = harness('staff');
  for (const q of ['1234', '9,000', '500']) { d.type('Search overhead', q); assert.deepStrictEqual(d.rows(), [], q); }
  d.type('Search overhead', 'fuel'); assert.deepStrictEqual(d.rows(), ['o1']);
  assert.ok(!/amount/i.test(d.box('Search overhead').props.placeholder));
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
})();
