// The Cost and budget page of a project (spec 2026-12-24-cost-budget-redesign-design.md): the model behind
// every row, then what the owner and staff see. The drawn case has the amounts on the owner's drawing; every name is made up.
'use strict';
const assert = require('node:assert/strict');
const PF = require('../js/project-finance.js');

let passed = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), m); passed++; };
const ok = (v, m) => { assert.ok(v, m); passed++; };

const policy = { directPct: 70, indirectPct: 20, targetMarginPct: 10 };
const period = (id, fundingType, month, monthlyBudget, extra) => ({ id, folderId: 'f', fundingType, month, year: 2026, monthlyBudget, billingNumber: 0, partialNo: 0, ...extra });

// A job with every kind of row: four billings, loose overhead, Cover billings, loose purchases, Additional Works.
function job() {
  return {
    folderId: 'f', childFolderIds: ['aw'], allTime: true,
    periods: [
      period('p2', 'progress', 'December', 420000, { billingNumber: 2 }),
      period('p1', 'progress', 'October', 420000, { billingNumber: 1 }),
      period('dp', 'downpayment', 'June', 1000000),
      period('mob', 'mobilization', 'May', 50000),
      period('cov', 'president', 'July', 900000),
      period('cov2', 'president', 'August', 0),
      { ...period('w', 'downpayment', 'July', 10000), folderId: 'aw' },
      { ...period('far', 'progress', 'July', 999999), folderId: 'other' }
    ],
    payroll: [
      { projectId: 'mob', totalSalary: 300000, laborType: 'direct' },
      { projectId: 'p2', totalSalary: 77460.4, laborType: 'direct' },
      { projectId: 'cov', totalSalary: 1500, laborType: 'direct' },
      { projectId: 'w', totalSalary: 2000, laborType: 'direct' },
      { projectId: 'far', totalSalary: 5555, laborType: 'direct' }
    ],
    expenses: [
      { projectId: 'mob', amount: 92297.55 },
      { projectId: 'dp', amount: 200000 }, { projectId: 'dp', amount: -13429.1 },   // a credit counts signed
      { projectId: 'p1', amount: 285399, coverExpense: true },                       // Cover filed in a billing stays there
      { projectId: 'p2', amount: 300000 },
      { projectId: 'cov2', amount: 700.25 },
      { projectId: null, folderId: 'f', amount: 100, coverExpense: true }, { projectId: null, folderId: 'f', amount: 11.11, coverExpense: true },
      { projectId: null, folderId: 'f', amount: 40 },
      { projectId: null, folderId: 'aw', amount: 519 },
      { projectId: null, folderId: 'other', amount: 8888 }
    ],
    overhead: [
      { folderId: 'f', billingPeriodId: null, amount: 170000 }, { folderId: 'f', billingPeriodId: 'w', amount: 128 },
      { folderId: 'f', billingPeriodId: 'dp', amount: 0.5 },
      { folderId: 'aw', billingPeriodId: null, amount: 60 },
      { folderId: 'f', billingPeriodId: null, amount: 9999, deletedAt: 'x' }, { folderId: 'f', scope: 'company', amount: 7777 }
    ],
    allocationMap: { mob: policy, dp: policy, p1: policy, p2: policy, w: policy, cov: policy, far: policy }
  };
}
const table = over => PF.pfBillingTable({ ...job(), ...over });
const row = (t, key) => t.rows.find(r => r.key === key);
const adds = (t, cents, what) => {
  eq(t.rows.reduce((s, r) => s + r.spentCents, 0), cents, what + ': the rows add up');
  eq(t.spentCents, cents, what + ': the total is the same figure');
};
const spent = 300000 + 77460.4 + 1500 + 2000 + 92297.55 + 200000 - 13429.1 + 285399 + 300000 + 700.25 + 100 + 11.11 + 40 + 519 + 170000 + 128 + 0.5 + 60;

// ── rows, in order, and every peso in one of them ────────────────────
let t = table();
eq(t.rows.map(r => r.key), ['mob', 'dp', 'p1', 'p2', 'overhead', 'cover', 'coverPurchases', 'purchases', 'additionalWorks']);
adds(t, PF.pfCents(spent), 'every kind of row');
eq([row(t, 'mob').budgetCents, row(t, 'mob').spentCents, row(t, 'mob').leftCents, row(t, 'mob').status], [4500000, 39229755, -34729755, 'over']);
eq([row(t, 'dp').spentCents, row(t, 'dp').status], [18657140, 'healthy'], 'credits and attached overhead are in the billing');
eq([row(t, 'p1').spentCents, row(t, 'p1').status], [28539900, 'healthy'], 'a Cover purchase filed in a billing stays in that billing');
eq([row(t, 'p2').leftCents, row(t, 'p2').status], [53960, 'high']);
eq([row(t, 'overhead').count, row(t, 'overhead').spentCents, row(t, 'overhead').status, row(t, 'overhead').budgetCents], [2, 17012800, 'needs', null],
  'deleted, company and Additional Works overhead are not in this row; a link to another folder is');
eq([row(t, 'cover').count, row(t, 'cover').spentCents, row(t, 'cover').status], [2, 220025, 'company']);
eq([row(t, 'coverPurchases').count, row(t, 'coverPurchases').spentCents, row(t, 'coverPurchases').status], [2, 11111, 'company']);
eq([row(t, 'purchases').count, row(t, 'purchases').spentCents, row(t, 'purchases').status], [1, 4000, 'needs']);
eq([row(t, 'additionalWorks').count, row(t, 'additionalWorks').spentCents, row(t, 'additionalWorks').budgetCents, row(t, 'additionalWorks').status], [1, 257900, 900000, 'healthy']);
eq([t.billings, t.hasBillings, t.hasSplit, t.missing, t.split], [4, true, true, 0, policy]);
eq([t.directCents, t.indirectCents, t.reserveCents, t.budgetCents], [133000000, 38000000, 19000000, 171000000], 'Cover carries no budget, whatever was saved on it');
eq(t.overhead, { rows: 2, cents: 17012800 });
const remaining = PF.pfAllocationRemaining({ periods: job().periods.filter(p => p.folderId !== 'other'), allocationMap: job().allocationMap, spentCents: 0, allTime: true });
eq([t.directCents, t.indirectCents, t.reserveCents], [remaining.directCents, remaining.indirectCents, remaining.reserveCents], 'the same budgets as the profit box');

// ── order: year, month, then kind, then number ───────────────────────
const order = periods => PF.pfBillingTable({ folderId: 'f', periods, allocationMap: { a: policy } }).rows.map(r => r.key);
eq(order([period('a', 'final', 'May', 1), period('b', 'progress', 'May', 1, { billingNumber: 10 }), period('c', 'progress', 'May', 1, { billingNumber: 2 }),
  period('d', 'downpayment', 'May', 1, { partialNo: 1 }), period('e', 'downpayment', 'May', 1), period('g', 'mobilization', 'May', 1),
  period('h', 'progress', 'January', 1, { year: '2027' }), period('i', 'final', 'April', 1)]), ['i', 'g', 'e', 'd', 'c', 'b', 'a', 'h']);

// ── splits: none, some, different, and no money yet ──────────────────
t = table({ allocationMap: {} });
eq([t.hasSplit, t.split, t.budgetCents], [false, null, null]); adds(t, PF.pfCents(spent), 'no split');
t = table({ allocationMap: { w: policy } });
eq(t.hasSplit, false, 'a split on Additional Works alone sets no budget for this project');
t = table({ allocationMap: { dp: policy } });
eq([t.hasSplit, t.missing, t.split, t.budgetCents], [true, 4, null, null], 'three billings and the Additional Works have money and no split');
eq([row(t, 'mob').budgetCents, row(t, 'mob').leftCents, row(t, 'mob').status, row(t, 'mob').split], [null, null, 'none', null]);
eq([row(t, 'dp').status, row(t, 'additionalWorks').budgetCents, row(t, 'additionalWorks').status], ['healthy', null, '']); adds(t, PF.pfCents(spent), 'some split');
const other = { directPct: 65, indirectPct: 25, targetMarginPct: 10 };
eq(table({ allocationMap: { ...job().allocationMap, p1: other } }).split, null, 'no single split to describe');
eq(row(table({ allocationMap: { ...job().allocationMap, p1: other } }), 'p1').split, other);
eq(row(table({ allocationMap: { ...job().allocationMap, p1: { directPct: 70, indirectPct: 50, targetMarginPct: 10 } } }), 'p1').split, null, 'a split that is not 100% is no split');
const early = { periods: [period('mob', 'mobilization', 'May', 0)], childFolderIds: [], allocationMap: { mob: policy } };
t = table(early);
eq([row(t, 'mob').budgetCents, row(t, 'mob').leftCents, row(t, 'mob').status, t.missing], [0, null, 'none', 0], 'no money yet is not over budget');
t = table({ ...early, allocationMap: {} });
eq([t.missing, t.hasSplit], [0, false], 'a billing with no money and no split is never called missing');

// ── edges ────────────────────────────────────────────────────────────
t = table({ allTime: false });
eq([t.budgetCents, t.allTime], [null, false]);
ok(t.rows.every(r => r.budgetCents === null && r.leftCents === null && r.pct === null), 'no budget is compared with part of the spending');
eq(row(t, 'mob').status, ''); eq(row(t, 'overhead').status, 'needs'); adds(t, PF.pfCents(spent), 'date filter');
eq(row(table({ expenses: [{ projectId: 'dp', amount: -500 }], payroll: [], overhead: [] }), 'dp').pct, 0, 'a credit never runs a bar backwards');
t = PF.pfBillingTable({ folderId: 'f', periods: [], overhead: [{ folderId: 'f', amount: 5 }] });
eq([t.rows.map(r => r.key), t.hasBillings, t.hasSplit, t.spentCents], [['overhead'], false, false, 500], 'a project with no billing');
eq(PF.pfBillingTable({}).rows, []);
eq(PF.pfBillingTable({ folderId: 'f', periods: [period('cov', 'president', 'July', 0)] }), { ...PF.pfBillingTable({ folderId: 'f' }), hasBillings: true }, 'an empty Cover billing makes no row');

// ── what the page says ───────────────────────────────────────────────
const { source, harness, nodes, text: raw, button } = require('./helpers/portal-harness.js');
const text = tree => raw(tree).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
const labels = tree => nodes(tree).map(n => (n.props || {})['aria-label']).filter(Boolean);
const has = (out, words, m) => words.forEach(w => ok(out.includes(w), (m || '') + ' missing "' + w + '" in: ' + out));
const hasNot = (out, re, m) => ok(!re.test(out), (m || 'found') + ' ' + re + ' in: ' + out);

const now = new Date();
const boq = (status, days) => ({ hasData: true, pct: 0.6, status, savedAt: new Date(now - (days || 0) * 864e5).toISOString() });
const NO_BOQ = { hasData: false, pct: 0 };
// The drawn project's money: 580,030 labor, 570,737 materials, 372,295 overhead on a 2,100,000 contract.
const project = over => ({ id: 'f', name: 'Job', revenue: 2100000, labor: 580030, material: 570737, overhead: 372295, completion: NO_BOQ,
  laborBreakdown: { direct: 579000, indirect: 0, liability: 1530, liabilityIndirect: 500, total: 0 },
  overheadBreakdown: { expenses: 371795, indirectLabor: 500 }, ...over });
const drawn = over => PF.pfBillingTable({ folderId: 'f', allTime: true,
  periods: [period('mob', 'mobilization', 'May', 50000), period('dp', 'downpayment', 'June', 1000000),
    period('p1', 'progress', 'October', 420000, { billingNumber: 1 }), period('p2', 'progress', 'December', 420000, { billingNumber: 2 })],
  expenses: [{ projectId: 'mob', amount: 392297 }, { projectId: 'dp', amount: 186571 }, { projectId: 'p1', amount: 285399 }, { projectId: 'p2', amount: 377460 },
    { folderId: 'f', amount: 111207, coverExpense: true }],
  overhead: [{ folderId: 'f', amount: 170000 }, { folderId: 'f', amount: 128 }],
  allocationMap: { mob: policy, dp: policy, p1: policy, p2: policy }, ...over });
const material = [{ id: 'm1', name: 'Cement', amount: 100, docs: { po: true, si: true } }, { id: 'm2', name: 'Wire', amount: 50, docs: {} },
  { id: 's1', name: 'Steel (1/2)', amount: 30, splitGroup: 'g', splitTotal: 2, splitIndex: 1, docs: { pay: true } },
  { id: 's2', name: 'Steel (2/2)', amount: 20, splitGroup: 'g', splitTotal: 2, splitIndex: 2, docs: {} }];
const portal = role => {
  const h = harness(role);
  h.window.expGroupSplitRows = require('../js/expense-split-rows.js').groupSplitRows;
  return h;
};
const finance = (p, period) => ({ allTime: !period || period === 'All Time',
  profit: PF.pfProfitView({ contract: p.revenue, spent: p.labor + p.material + p.overhead, completion: p.completion, today: now, period }), remaining: null });
const cost = (role, table, over, period) => {
  const h = portal(role), p = project(over);
  return h.render('CostBudget', { project: p, table, finance: finance(p, period), materialTx: material, inboxPending: { labor: 2 }, onOpen() {} });
};

{ // owner, as drawn
  const tree = cost('owner', drawn()), out = text(tree);
  has(out, ['Labor 2 Pay for everyone on this site ₱ 580,030', 'Work pay ₱ 579,000', 'Government contributions ₱ 1,030', 'Purchases 3', 'Receipt files attached 3 of 12',
    'Site running costs ₱ 371,795', 'Support staff pay ₱ 500', '27.6%', '27.2%', '17.7%',
    'Labor and materials share one budget: ₱ 172,233 left', 'Getting close', '₱ 1,150,767 spent of ₱ 1,323,000 (87% used)',
    'Its own budget: ₱ 5,705 left', 'Almost used up', '₱ 372,295 spent of ₱ 378,000 (98% used)',
    'Target Margin Reserve', '₱ 189,000', 'No BOQ progress recorded, so no comparison yet.', 'See labor', 'See materials', 'See overhead']);
  has(labels(tree).join('|'), ['27.6% of the contract', '87% of the labor and materials budget is used', '98% of the overhead budget is used']);
  hasNot(out, /Total spent|Left to spend|2,100,000|[Pp]rofit kept/, 'the page must not repeat the profit box');
}
{ // the whole box opens its page: the button covers its box (css/expenses-mvp.css), and on a phone Overhead's own strip opens it too
  const h = portal('owner'), clicks = [], p = project();
  const tree = h.render('CostBudget', { project: p, table: drawn(), finance: finance(p), materialTx: material, inboxPending: {}, onOpen: v => clicks.push(v) });
  ['See labor', 'See materials', 'See overhead'].forEach(name => button(tree, name).props.onClick());
  const strips = nodes(tree).filter(n => (n.props.className || '').split(' ').includes('cbg-strip'));
  eq(strips.map(n => typeof n.props.onClick), ['undefined', 'function'], 'the shared strip is of two pages, so by itself it opens none');
  strips[1].props.onClick(); eq(clicks, ['labor', 'material', 'overhead', 'overhead']);
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '../css/expenses-mvp.css'), 'utf8');
  ok(/\.cbg \.cbg-box \{ position: relative;/.test(css) && /\.cbg \.cbg-see::after \{ content: ""; position: absolute; inset: 0;/.test(css), 'the button covers its box');
}
{ // the reserve is compared only with an approved, current BOQ
  const say = (completion, period) => text(cost('owner', drawn(period ? { allTime: false } : {}), { completion }, period));
  has(say(boq('approved')), ['₱ 452,062 short of plan , by the BOQ-based profit estimate.']);
  has(text(cost('owner', drawn(), { completion: { ...boq('approved'), pct: 0.9 } })), ['₱ 177,938 ahead of plan , by the BOQ-based profit estimate.']);
  has(say(boq('draft')), ['The BOQ is still a draft, so no comparison yet.']);
  has(say(boq('submitted', 66)), ['The BOQ is still for review and was last saved 66 days ago, so no comparison yet.']);
  hasNot(say(boq('approved', 66)) + say(boq('draft')), /ahead of plan|short of plan/);
  const month = say(boq('approved'), 'This Month');
  has(month, ['Labor and materials share one budget All Time only', 'Its own budget All Time only', 'Choose All Time to see the budgets.', '₱ 580,030']);
  hasNot(month, /left|over\b|used|plan\b,|On track|189,000|1,323,000/, 'a date filter never compares');
}
{ // no split, some split, no money yet, over, no contract
  const none = cost('owner', drawn({ allocationMap: {} })), out = text(none);
  has(out, ['27.6%', '₱ 580,030']); hasNot(out, /budget|Reserve|split/, 'no split shows no budget and nags nobody');
  const some = text(cost('owner', drawn({ allocationMap: { dp: policy } })));
  has(some, ['Labor and materials share one budget Incomplete: 3 billings have no split yet', 'Some billings have no split yet, so no comparison yet.']);
  hasNot(some, /left|On track|Getting close|Over budget|% used/, 'an incomplete budget is never called good or bad');
  has(text(cost('owner', drawn({ allocationMap: { mob: policy, dp: policy, p1: policy } }))), ['Incomplete: 1 billing has no split yet']);
  const early = drawn({ periods: [period('mob', 'mobilization', 'May', 0)], allocationMap: { mob: policy } });
  has(text(cost('owner', early)), ['No budget yet. No billing has money in it.', 'No billing has money in it, so no comparison yet.']);
  const over = cost('owner', drawn(), { labor: 1900000 });
  has(text(over), ['₱ 1,147,737 over', 'Over budget', '(187% used)', '90.5%']);
  eq(nodes(over).filter(n => n.type === 'i').map(n => n.props.className), ['over', 'cbg-overhead'], 'over budget is one red bar');
  hasNot(text(cost('owner', drawn(), { revenue: 0 })), /of contract/, 'no contract, no ring');
  has(text(cost('owner', drawn(), { labor: 2310000 })), ['110%']);
}
{ // the billing table
  const h = portal('owner'), clicks = [];
  const render = (table, more) => h.render('BillingBudgets', { table, onOpen: v => clicks.push(v), ...more });
  const tree = render(drawn()), out = text(tree);
  has(out, ['Budget of each billing All 4 billings are split the same way: 70% for labor and materials, 20% for overhead, 10% set aside.',
    'Mobilization May 2026 of ₱ 45,000 ₱ 392,297 spent ₱ 347,297 over Over budget', 'Downpayment June 2026 of ₱ 900,000 ₱ 186,571 spent ₱ 713,429 left On track',
    'Progress Billing #2 December 2026 of ₱ 378,000 ₱ 377,460 spent ₱ 540 left Almost used up',
    'Overhead not in any billing 2 entries No budget ₱ 170,128 spent – Needs a billing',
    'Cover purchases not in any billing 1 purchase No budget ₱ 111,207 spent – Company paid', 'Total spent ₱ 1,701,000 ₱ 1,523,062']);
  hasNot(out, /872%|Not set up/); ok(labels(tree).includes('99% of this budget is used'), 'never "100% used" with ₱ 540 left');
  button(tree, 'Manage billings').props.onClick(); eq(clicks, ['periods']);
  eq(nodes(tree).filter(n => n.type === 'th' && n.props.scope === 'col').length, 5);
  eq(nodes(tree).filter(n => n.type === 'th' && n.props.scope === 'row').length, 7);
  eq(render(drawn({ allocationMap: {} })), null, 'no split: no table of blanks');
  eq(render(null), null); eq(render(drawn(), { isAdditionalWorks: true }), null);
  const some = text(render(drawn({ allocationMap: { dp: policy } })));
  has(some, ['The small line under each name shows its split', 'June 2026 · 70 / 20 / 10', 'Mobilization May 2026 Not set up yet ₱ 392,297 spent – No budget set', 'Total spent Incomplete']);
  const month = text(render(drawn({ allTime: false })));
  has(month, ['Mobilization May 2026 All Time only ₱ 392,297 spent –', 'Total spent All Time only ₱ 1,523,062']); hasNot(month, /₱ [\d,]+ (over|left)|On track|No budget set/);
  has(text(render(drawn({ periods: [period('dp', 'downpayment', 'June', 1000000)] }))), ['This billing is split 70%']);
  const full = text(render(table()));
  has(full, ['Cover billings 2 billings No budget', 'Purchases not in any billing 1 purchase No budget ₱ 40 spent – Needs a billing', 'Additional Works 1 added of ₱ 9,000 ₱ 2,579 spent ₱ 6,421 left On track']);
}
{ // things to do
  const h = portal('owner'), clicks = [];
  const todo = (table, inbox, more) => h.render('NeedsAction', { table, inboxPending: inbox || {}, onOpen: v => clicks.push(v), ...more });
  const one = todo(drawn()), out = text(one);
  has(out, ['1 thing to do: put 2 overhead entries in a billing', "They add up to ₱ 170,128. They are in the total, but not in any billing's budget yet."]);
  button(one, 'Show the entries').props.onClick(); eq(clicks, ['overhead']);
  has(text(todo(drawn(), { labor: 2, unsure: 1 })), ['2 things to do', 'Enter 3 waiting receipts', 'Open the inbox', 'Put 2 overhead entries in a billing']);
  has(text(todo(drawn({ overhead: [] }), { labor: 1 })), ['1 thing to do: enter 1 waiting receipt']);
  has(text(todo(drawn({ overhead: [{ folderId: 'f', amount: 5 }] }))), ['put 1 overhead entry in a billing', 'It is ₱ 5.']);
  for (const t of [drawn({ overhead: [] }), null, drawn({ allocationMap: {}, overhead: [] }), drawn({ periods: [], allocationMap: {} })]) has(text(todo(t)), ['All caught up.']);
  has(text(todo(drawn(), {}, { isAdditionalWorks: true })), ['All caught up.']);
  const dated = text(todo(drawn({ overhead: [], allTime: false })));
  has(dated, ['Nothing to do in these dates.', 'Choose All Time']);
  ok(!/All caught up/.test(dated), 'dates picked: the rest of the project was not checked, so it is never called caught up');
  const aw = drawn({ childFolderIds: ['aw'], overhead: [{ folderId: 'aw', amount: 60 }] });
  has(text(todo(aw)), ['All caught up.']);
  eq(portal('staff').render('NeedsAction', { table: null, inboxPending: { labor: 3 }, onOpen() {} }), null, 'staff see no to-do');
}
{ // other pages
  const h = portal('owner'), clicks = [];
  const props = { table: drawn(), billing: { linked: true, folderId: 'f', accPct: 41.6 }, periodCount: 4, additionalWorksCount: 0, additionalWorksTotal: 0,
    laborTx: [{ id: 'l1', name: 'Ana', role: 'Mason', date: '2026-10-12', amount: 1234 }], materialTx: material, onOpen: v => clicks.push(v) };
  h.window.switchView = v => clicks.push(v);
  const more = (over, state) => h.render('OtherPages', { ...props, ...over }, state);
  let tree = more();
  has(text(tree), ['Recent entries 1 labor, 3 materials', 'Additional Works None yet (₱ 0)', 'Accomplishment (BOQ) 42% of the work billed']);
  hasNot(text(tree), /Billings|Invoices|Payment Requests/, 'the table has its own button');
  has(text(more({ table: drawn({ allocationMap: {} }) })), ['Billings 4 billings']);
  hasNot(text(more({ table: null, isAdditionalWorks: true })), /Billings/);
  has(text(more({ additionalWorksCount: 2, additionalWorksTotal: 300000, billing: { linked: false } })), ['2 added (₱ 300,000)', 'Accomplishment (BOQ) None yet']);
  const tile = (t, name) => nodes(t).find(n => n.type === 'button' && text(n).startsWith(name));
  eq(tile(tree, 'Recent').props['aria-expanded'], false); hasNot(text(tree), /Ana/);
  tree = more({}, { 0: true }); has(text(tree), ['All · 4', 'Ana Mason ₱ 1,234']); eq(tile(tree, 'Recent').props['aria-expanded'], true);
  tile(tree, 'Additional').props.onClick(); tile(tree, 'Accomplishment').props.onClick(); eq(clicks, ['additionalWorks', 'boqBuilder']);
}
{ // staff: no peso, no budget, no share of the contract, here or in Overhead
  const h = portal('staff');
  const tree = cost('staff', null), out = text(tree);
  has(out, ['Labor', 'Materials', 'Overhead', 'Purchases 3', 'Receipt files attached 3 of 12', 'See labor']);
  hasNot(JSON.stringify(tree), /₱|%|contract|budget|Reserve|580|570|372/i, 'staff');
  // A project with no overhead is the easy case: total share of the contract = Labor + Materials ÷ contract.
  for (const over of [{}, { overhead: 0, overheadBreakdown: { indirectLabor: 0, expenses: 0 } }, { revenue: 0 }]) {
    const ledger = h.render('ProjectLedger', { project: project(over), inboxPending: { labor: 2 }, finance: null });
    has(text(ledger), ['Needs action', '2 receipts need encoding']); hasNot(JSON.stringify(ledger), /₱|%|contract|Actual Cost/i, 'staff ledger');
  }
  const tiles = h.render('OtherPages', { table: null, billing: { linked: true, accPct: 10 }, periodCount: 4, additionalWorksCount: 2, additionalWorksTotal: 300000,
    laborTx: [{ id: 'l1', name: 'Ana', date: '2026-10-12', amount: 1234 }], materialTx: [], onOpen() {} }, { 0: true });
  has(text(tiles), ['Billings 4 billings', '2 added', 'Ana']); hasNot(text(tiles), /₱|300,000|1,234/, 'staff');
  const overhead = text(h.render('OverheadDrill', { project: project(), folderId: 'f', childMonths: [], indirectTx: [], contractAmount: 100000, allTimeOverhead: 1234, ocmPct: 10,
    overheadTx: [{ id: 'o1', amount: 1234, date: '2026-10-12', category: 'Water' }] }));
  has(overhead, ['Total Entries']); hasNot(overhead, /contract|1\.2%/i, 'staff Overhead');
  // Any other role keeps what it had: pesos, never a budget.
  const other = text(cost('admin', null)); has(other, ['₱ 580,030', '27.6%']); hasNot(other, /budget|Reserve/);
}
{ // only the owner's page is ever given the billing table
  eq((source.match(/pfBillingTable\(/g) || []).length, 1);
  ok(/const billingTable = isOwner && project \? pfBillingTable\(/.test(source));
  for (const part of ['NeedsAction', 'CostBudget', 'BillingBudgets', 'OtherPages']) ok(new RegExp('createElement\\(' + part + ', \\{[^}]*table: isOwner \\? billingTable : null').test(source), part);
  const page = source.slice(source.indexOf('shownView === "dashboard"'));
  const order = ['ProjectLedger', 'NeedsAction', 'CostBudget', 'BillingBudgets', 'KPIStrip', 'OtherPages', 'ExpenseInboxMount'].map(n => page.indexOf('createElement(' + n + ', {'));
  eq(order, order.slice().sort((a, b) => a - b), 'the page order');
}

console.log('cost-budget-page: ' + passed + ' checks passed');
