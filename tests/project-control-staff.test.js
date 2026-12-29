// Execute the live Project Control components and their export/print handlers.
// Removing a staff branch must expose a fixture amount or a financial action
// here, even if the money arithmetic itself still passes.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { source, end, harness, nodes, text, button, choice } = require('./helpers/portal-harness.js');
function staffSafe(tree) {
  const output = JSON.stringify(tree);
  assert(!/₱|\bPHP\b|1,234|1234/.test(output), 'staff output contains a peso amount: ' + text(tree));
  assert(!nodes(tree).some(n => n.type === 'img' || (n.type === 'a' && n.props.href)), 'staff can open a financial document');
}
// Materials and Labor lists show staff the peso amounts they enter (owner
// decision 2026-10-15) — but never a share of the CONTRACT, which together
// with the pesos would reveal the contract value, and never a document.
function staffEntrySafe(tree, contractShares) {
  const out = text(tree);
  contractShares.forEach(p => assert(!out.includes(p), 'staff sees share of contract ' + p + ': ' + out));
  assert(!/Share of contract|of contract/.test(out), 'staff sees a share-of-contract label');
  assert(!nodes(tree).some(n => n.type === 'img' || (n.type === 'a' && n.props.href)), 'staff can open a financial document');
}
const project = { id: 'f1', name: 'Pilot house', code: 'PC-1', revenue: 100000, allocated: 50000,
  labor: 1234, material: 1234, overhead: 1234, coverCost: 1234, completion: null,
  docCounts: { po: 1, dr: 1, si: 1, pay: 1 }, materialCount: 1,
  laborBreakdown: { direct: 1234, indirect: 0, liability: 0, liabilityIndirect: 0 },
  overheadBreakdown: { indirectLabor: 0, expenses: 1234 } };
const material = { id: 'e1', projectId: 'p1', name: 'Wire', category: 'Electrical', amount: 1234,
  date: '2026-10-12', quantity: 2, docs: { po: true, dr: true, si: true, pay: true },
  docUrls: { po: 'https://example.test/receipt', si: 'https://example.test/invoice' },
  firstReceipt: 'https://example.test/receipt', receipts: ['https://example.test/receipt'] };
const pay = { id: 'pay1', projectId: 'p1', name: 'Mason', workerName: 'Mason', role: 'Mason',
  type: 'direct', laborType: 'direct', amount: 1234, totalSalary: 1234, contractId: 'c1', date: '2026-10-12' };
const contract = { id: 'c1', folderId: 'f1', workerName: 'Mason', agreedAmount: 5000,
  scopeOfWork: 'Wall', category: 'labor' };
const months = [{ id: 'p1', folderId: 'f1', month: 'October', year: 2026, monthlyBudget: 50000 }];
const materialProps = { project, materialTx: [material], childMonths: months, activeFolder: project, folderId: 'f1' };
const laborProps = { project, laborTx: [pay], childMonths: months, contracts: [contract],
  folderPayroll: [pay], activeFolder: project, folderId: 'f1', pmPaidByContractId: {} };
let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (error) { failed++; console.error('  FAIL ' + name + '\n       ' + error.message); }
}
(async () => {
  for (const coverCost of [1234, 12340]) await test('staff Cover status hides total and threshold: ' + coverCost, () => {
    const tree = harness('staff').render('KPIStrip', { project: { ...project, coverCost } });
    staffSafe(tree); assert(text(tree).includes(coverCost > 10000 ? 'OVER LIMIT' : 'OK'));
  });
  for (const role of ['staff', 'owner']) await test(role + ' recent entries use the right visibility', () => {
    const tree = harness(role).render('RecentEntries', { onOpen() {}, laborTx: [pay], materialTx: [material] });
    assert(text(tree).includes('Wire')); assert(text(tree).includes('Mason'));
    if (role === 'staff') staffSafe(tree); else assert(text(tree).includes('₱  1,234'));
  });
  await test('staff expanded folder hides amounts and financial editor/AI shortcuts', () => {
    const tree = harness('staff').render('FoldersGrid', { folders: [project], foldersRaw: [project],
      monthsRaw: months, payrollRaw: [pay], expensesRaw: [{ ...material, expenseName: 'Wire' }],
      overheadRaw: [], boqRaw: [], onPickFolder() {} }, { 1: 0, 4: true, 5: true });
    staffSafe(tree); assert(button(tree, 'Open Project'));
    assert(!button(tree, 'AI budget summary')); assert(!button(tree, 'Edit folder'));
  });
  for (const role of ['staff', 'owner']) await test(role + ' material list and category totals', () => {
    const tree = harness(role).render('MaterialDrill', materialProps);
    assert(text(tree).includes('Wire'));
    if (role === 'staff') {
      staffEntrySafe(tree, ['1.23%', '1.2%']); assert(text(tree).includes('1,234'), 'staff sees the amount they entered');
      for (const label of ['Export CSV', 'Print receipt for this material expense']) assert(!button(tree, label), label + ' visible');
      // Staff record and correct materials (owner decision 2026-10-15) — the
      // list itself still shows no pesos (staffSafe above).
      for (const label of ['Add Expense', 'Edit']) assert(button(tree, label), label + ' missing for staff');
    } else { assert(text(tree).includes('1,234')); assert(button(tree, 'Export CSV')); assert(button(tree, 'Add Expense')); }
  });
  // Date range filter (26 Nov 2026). State slots: 0 search, 1 docs, 2 details,
  // 3 From, 4 To. Days are the ones the Date column shows; backwards reads the same.
  await test('material date filter keeps only rows in the range', () => {
    const rows = [['Nails', '2026-10-10T08:00'], ['Wire', '2026-10-12T00:00:00'], ['Tape', '2026-10-15T17:30']]
      .map(([name, dateTime], i) => ({ ...material, id: 'd' + i, name, dateTime, date: dateTime.slice(0, 10) }));
    for (const [from, to, want] of [['2026-10-11', '2026-10-12', ['Wire']], ['2026-10-12', '2026-10-11', ['Wire']],
      ['2026-10-12', '', ['Wire', 'Tape']], ['', '2026-10-10', ['Nails']], ['', '', ['Nails', 'Wire', 'Tape']]]) {
      const out = text(harness('owner').render('MaterialDrill', { ...materialProps, materialTx: rows }, { 3: from, 4: to }));
      for (const n of ['Nails', 'Wire', 'Tape']) assert.equal(out.includes(n), want.includes(n), from + '..' + to + ' ' + n + ': ' + out);
    }
  });
  // Search by amount (26 Nov 2026): "2718", "2,718", "₱ 2,718.00" all find it.
  await test('material search finds a row by its amount', () => {
    const rows = [{ ...material, id: 'a1', name: 'Wilcon', amount: 2718 }, { ...material, id: 'a2', name: 'Sand haul', amount: 209.5 }];
    for (const [q, want] of [['2718', ['Wilcon']], ['2,718', ['Wilcon']], ['₱ 2,718.00', ['Wilcon']], ['209.50', ['Sand haul']],
      ['209.', ['Sand haul']], ['wil', ['Wilcon']], ['999', []]]) {
      const out = text(harness('owner').render('MaterialDrill', { ...materialProps, materialTx: rows }, { 0: q }));
      for (const n of ['Wilcon', 'Sand haul']) assert.equal(out.includes(n), want.includes(n), q + ' ' + n + ': ' + out);
    }
  });
  await test('staff searching numbers never finds a stock cost move by its hidden amount', () => {
    const h = harness('staff');
    h.window.expIsStockCostRow = (r) => !!(r && r.stkCostMoveId);
    const rows = [{ ...material, id: 's1', name: 'Tape', amount: 777 },
      { ...material, id: 's2', name: 'From warehouse — Cement', amount: 4321, stkCostMoveId: 'c1' }];
    assert(!text(h.render('MaterialDrill', { ...materialProps, materialTx: rows }, { 0: '4321' })).includes('Cement'), 'cost move found by amount');
    assert(text(h.render('MaterialDrill', { ...materialProps, materialTx: rows }, { 0: '777' })).includes('Tape'), 'staff can search what they see');
  });
  for (const role of ['staff', 'owner']) await test(role + ' material details and attachments', () => {
    const tree = harness(role).render('ItemDetailsModal', { item: material, billingNum: 1, onClose() {}, onPrint() {} });
    if (role === 'staff') { staffEntrySafe(tree, ['1.23%']); assert(text(tree).includes('1,234')); assert(!button(tree, 'Print Receipt')); assert(button(tree, 'Edit')); }
    else { assert(text(tree).includes('1,234')); assert(button(tree, 'Print Receipt')); }
  });
  for (const role of ['staff', 'owner']) await test(role + ' expanded labor and worker statement menu', () => {
    // Everything open: the statement list (2), the worker (3), a payment's phone buttons (7), Print and settings (9).
    const tree = harness(role).render('LaborDrill', { ...laborProps, folderPayroll: [{ ...pay, hasPhoto: true }], laborTx: [{ ...pay, hasPhoto: true }] },
      { 2: true, 3: { Mason: true }, 7: pay.id, 9: true });
    const money = ['Print and settings', 'Print a statement', 'Blank agreement form', 'Business settings', 'Download the list', 'New contract', 'Print statement',
      'Raise the agreed price', 'Edit the contract', 'Add a file', 'See files', 'Delete the contract', 'Photo', 'Receipt'];
    if (role === 'staff') {
      staffEntrySafe(tree, ['1.2%']); assert(text(tree).includes('1,234'), 'staff sees the payment they entered');
      for (const label of money) assert(!choice(tree, label), label + ' visible');
      assert(!nodes(tree).some(n => / lbr-tool /.test(' ' + (n.props.className || '') + ' ')), 'staff get no job buttons');
      // Staff record and correct payroll (owner decision 2026-10-15).
      for (const label of ['Edit', 'Delete', 'Pay', 'Add payment']) assert(button(tree, label), label + ' missing for staff');
    } else { assert(text(tree).includes('1,234')); for (const label of money) assert(choice(tree, label), label + ' missing for the owner'); }
  });
  for (const role of ['staff', 'owner']) await test(role + ' overhead records', () => {
    const tree = harness(role).render('OverheadDrill', { project, overheadTx: [{ id: 'o1', amount: 1234,
      date: '2026-10-12', category: 'Water', receiptUrl: 'https://example.test/receipt' }],
      indirectTx: [], folderId: 'f1', childMonths: months, contractAmount: 100000, allTimeOverhead: 1234, ocmPct: 10 });
    if (role === 'staff') staffSafe(tree); else assert(text(tree).includes('1,234'));
  });
  await test('staff cannot open priced Additional Works breakdown', () => {
    const tree = harness('staff').render('AdditionalWorksDrill', { project, childFolders: [project],
      additionalWorksRaw: [], onOpenChild() {}, folderId: 'f1' });
    staffSafe(tree); assert(!button(tree, 'Edit BOQ breakdown'));
  });
  // OJT office accounts (0129): PortalApp sits outside the extraction slice, so the
  // helpers and the strip run live and PortalApp's wiring is read from its source.
  const portalEnd = source.indexOf('\n(function() {\n  const mount', end);
  assert(portalEnd > end, 'SLICE NOT FOUND: PortalApp end marker');
  const portal = source.slice(end, portalEnd); // PortalApp's own text only
  const ojtHarness = () => { const h = harness('staff'); h.window.currentIsOjt = true; return h; };
  await test('ojt staff: workspace opens on Materials, never renders Labor, the dashboard or billing periods', () => {
    const h = ojtHarness();
    assert.equal(h.api._ojt(), true);
    // the first render (state "dashboard") and every non-allowed target land on Materials
    for (const v of ['dashboard', 'labor', 'periods', 'nonsense', undefined]) assert.equal(h.api._ojtView(v), 'material', String(v));
    assert(/const shownView = _ojt\(\) \? _ojtView\(view\) : view;/.test(portal), 'PortalApp must derive view through _ojtView');
    assert(/const setView = \(v\) => setRawView\(_ojt\(\) \? _ojtView\(v\) : v\);/.test(portal), 'PortalApp setView must map through _ojtView');
    // every panel condition must read the mapped view, never the raw state
    assert(!/\bview === "/.test(portal), 'PortalApp renders a panel from the raw view');
    for (const v of ['dashboard', 'labor', 'periods', 'material', 'overhead', 'additionalWorks'])
      assert(portal.includes('shownView === "' + v + '"'), 'panel "' + v + '" must be gated on shownView');
    assert(/hasAdditionalWorks: childFolderStats\.length > 0/.test(portal), 'strip shows Additional Works only when the folder has children');
  });
  await test('ojt staff: Back from a drill stays on Materials', () => {
    const h = ojtHarness();
    assert.equal(h.api._ojtView('dashboard'), 'material'); // every drill's onBack is setView("dashboard")
    assert(!/onBack: \(\) => setRawView/.test(portal), 'drills must go back through the mapped setView');
    const backs = portal.match(/onBack: [^,}]*/g) || [];
    assert(backs.length >= 5 && backs.every(b => b.trim() === 'onBack: () => setView("dashboard")'), 'every drill Back is setView("dashboard")');
    assert(/onOpenChild: \(id\) => \{ setProjectId\(id\); if \(_ojt\(\)\) setRawView\("material"\); \}/.test(portal), 'opening an Additional Works child opens Materials');
  });
  await test('ojt staff: Overhead and Additional Works open; Additional Works shows no peso amount', () => {
    const h = ojtHarness();
    for (const v of ['material', 'overhead', 'additionalWorks']) assert.equal(h.api._ojtView(v), v);
    const withAw = h.render('OjtStrip', { view: 'material', onOpen() {}, hasAdditionalWorks: true });
    assert.deepEqual(nodes(withAw).filter(n => n.type === 'button').map(n => text(n).trim()), ['Materials', 'Overhead', 'Additional Works']);
    const without = h.render('OjtStrip', { view: 'material', onOpen() {}, hasAdditionalWorks: false });
    assert.deepEqual(nodes(without).filter(n => n.type === 'button').map(n => text(n).trim()), ['Materials', 'Overhead']);
    let opened = null;
    button(h.render('OjtStrip', { view: 'material', onOpen: v => { opened = v; }, hasAdditionalWorks: true }), 'Overhead').props.onClick();
    assert.equal(opened, 'overhead');
    const tree = h.render('AdditionalWorksDrill', { project, childFolders: [project], additionalWorksRaw: [], onOpenChild() {}, folderId: 'f1' });
    staffSafe(tree);
  });
  await test('plain staff and owners: not OJT, default view stays the dashboard', () => {
    const h = harness('staff');
    assert.equal(h.api._ojt(), false);
    const owner = harness('owner'); owner.window.currentIsOjt = true;
    assert.equal(owner.api._ojt(), false, 'owner is never OJT');
    assert(/React\.useState\("dashboard"\)/.test(portal) && /const \[view, setRawView\]/.test(portal), 'default view is the dashboard');
    assert(/_ojt\(\) && React\.createElement\(OjtStrip/.test(portal), 'strip renders only for OJT');
  });
  await test('staff contract rollup cannot display caps or payments', () => {
    staffSafe(harness('staff').render('ContractRollup', { contracts: [contract], folderPayroll: [pay], onOpen() {} }));
  });
  for (const [name, props, label, state] of [['MaterialDrill', materialProps, 'Export CSV', {}], ['LaborDrill', laborProps, 'Download the list', { 9: true }]]) {
    await test(name + ' stale export handler rechecks staff before downloading', () => {
      const h = harness('owner'), tree = h.render(name, props, state);
      h.window.currentUserRole = 'staff'; choice(tree, label).props.onClick();
      assert.equal(h.downloads.length, 0);
    });
    await test(name + ' owner CSV keeps amount column and value', async () => {
      const h = harness('owner'), tree = h.render(name, props, state);
      choice(tree, label).props.onClick();
      assert.equal(h.downloads.length, 1);
      const csv = await h.downloads[0].text(); assert(csv.includes('Amount (PHP)')); assert(csv.includes('"1234"'));
    });
  }
  await test('stale material print handler refuses staff', () => {
    const h = harness('owner'), tree = h.render('MaterialDrill', materialProps);
    h.window.currentUserRole = 'staff'; button(tree, 'Print receipt for this material expense').props.onClick({ stopPropagation() {} });
    assert.equal(h.popups.length, 0);
  });
  await test('owner material receipt retains the amount', () => {
    const h = harness('owner'), tree = h.render('MaterialDrill', materialProps);
    button(tree, 'Print receipt for this material expense').props.onClick({ stopPropagation() {} });
    assert.equal(h.popups.length, 1); assert(h.popups[0].html.includes('₱ 1,234'));
  });
  await test('staff document status is visible but cannot open or attach a receipt', () => {
    const h = harness('staff'); const tree = h.render('DocPill', { m: material, k: 'po', label: 'PO', title: 'Purchase Order' });
    assert(text(tree).includes('PO')); assert(!tree.props.onClick); assert(!tree.props.role);
  });
  await test('staff entry shortcut opens the payroll and expense forms', async () => {
    const h = harness('staff');
    await h.api.openAddEntry('labor', months, project);
    await h.api.openAddEntry('material', months, project);
    assert.deepEqual(h.calls, ['addPayrollModal', 'addExpenseModal']);
  });
  // Pay on a worker's row used to open an empty form: it never said whose row it was.
  for (const role of ['owner', 'staff']) await test('Pay on a row opens the form for that worker and their job: ' + role, async () => {
    const press = async (props, label) => {
      const h = harness(role), seen = [];
      h.window.AddPayrollUI = { startWith: (who) => { seen.push([who, h.calls.length]); } };
      button(h.render('LaborDrill', { ...laborProps, ...props }), label).props.onClick({ stopPropagation() {} });
      await new Promise(r => setTimeout(r, 0));
      assert.deepEqual(h.calls, ['addPayrollModal']);
      return JSON.parse(JSON.stringify(seen));
    };
    assert.deepEqual(await press({}, 'Pay'), [[{ name: 'Mason', jobs: ['c1'] }, 0]], 'said before the form opens');
    assert.deepEqual(await press({ contracts: [contract, { ...contract, id: 'c2' }] }, 'Pay'), [[{ name: 'Mason', jobs: ['c1', 'c2'] }, 0]], 'every job of the row');
    assert.deepEqual(await press({ contracts: [], laborTx: [{ ...pay, contractId: null }] }, 'Pay'), [[{ name: 'Mason', jobs: [] }, 0]], 'no contract');
    assert.deepEqual(await press({}, 'Add payment'), [[null, 0]], 'Add payment names nobody');
  });
  await test('staff header cannot open the folder budget editor', () => {
    const tree = harness('staff').render('PageHead', { project, projects: [project], period: 'All Time' });
    staffSafe(tree); assert(!button(tree, 'Edit folder')); assert(!button(tree, 'Print Summary'));
  });
  await test('staff billing periods cannot open financial forms', () => {
    const tree = harness('staff').render('BillingPeriodsDrill', { project, childMonths: months,
      payrollRaw: [pay], expensesRaw: [material], overheadRaw: [], allocationMap: {} });
    staffSafe(tree); assert(text(tree).includes('October'));
    assert(!button(tree, 'Edit period')); assert(!button(tree, 'New Billing Period'));
  });
  await test('staff inbox mount cannot embed financial receipt encoding', () => {
    const tree = harness('staff').render('ExpenseInboxMount', { folderId: 'f1', label: 'Pilot' });
    assert(!nodes(tree).some(n => /eiPanelPortal/.test(n.props.id || '')));
  });
  await test('staff cannot render an already-open overhead amount editor', () => {
    const tree = harness('staff').render('OverheadDrill', { project, overheadTx: [], indirectTx: [],
      folderId: 'f1', childMonths: months, contractAmount: 100000, allTimeOverhead: 0 },
      { 0: true, 1: { category: 'Water', amount: '1234', date: '2026-10-12', description: '', billingPeriodId: '' } });
    staffSafe(tree);
  });
  // 16 Oct 2026 fixes from the 2A-1 browser checks.
  await test('a row on the Cover period reads "Billing #2 (Cover)"', () => {
    const cover = { id: 'p2', folderId: 'f1', month: 'October', year: 2026, monthlyBudget: 0, fundingType: 'president' };
    const tree = harness('owner').render('MaterialDrill', { ...materialProps, childMonths: [...months, cover],
      materialTx: [material, { ...material, id: 'e2', projectId: 'p2', name: 'Sand' }] });
    const out = text(tree);
    assert(/Billing #\s*2 \(Cover\)/.test(out), out);
    assert(/Billing #\s*1(?! \(Cover\))/.test(out), 'a client period must not say Cover');
  });
  await test('owner Material Total notes the Additional Works share', () => {
    const owner = text(harness('owner').render('MaterialDrill', { ...materialProps, project: { ...project, awMaterial: 1000 } }));
    assert(/incl\. ₱\s*1,000\s+Additional Works/.test(owner), owner);
    const none = text(harness('owner').render('MaterialDrill', materialProps));
    assert(!/Additional Works/.test(none), 'no note when the project has no Additional Works cost');
  });
  await test('no billing period: staff are sent to the owner, not to Budget Overview', async () => {
    const said = [], savedAlert = globalThis.alert;
    globalThis.alert = msg => said.push(msg);
    try {
      await harness('staff').api.openAddEntry('material', [], { id: 'f9' });
      await harness('owner').api.openAddEntry('material', [], { id: 'f9' });
    } finally { globalThis.alert = savedAlert; }
    assert(/Ask the owner/.test(said[0]) && !/Budget Overview/.test(said[0]), said[0]);
    assert(/Manage Periods/.test(said[1]), said[1]);
  });
  await test('Additional Works: two quick clicks make ONE hidden period', async () => {
    const saved = { db: globalThis.db, firebase: globalThis.firebase };
    let adds = 0;
    globalThis.firebase = { auth: () => ({ currentUser: { uid: 'u1' } }),
      firestore: { FieldValue: { serverTimestamp: () => 'ts' } } };
    globalThis.db = { collection: () => ({ add: async () => { adds++; await new Promise(r => setImmediate(r)); return { id: 'aw-p' + adds }; } }) };
    try {
      const h = harness('staff'), aw = { id: 'aw1', parentFolderId: 'f1' };
      await Promise.all([h.api.openAddEntry('material', [], aw), h.api.openAddEntry('material', [], aw)]);
      await h.api.openAddEntry('labor', [], aw);   // later click, period list not refreshed yet
      assert.equal(adds, 1, 'periods created: ' + adds);
      assert.deepEqual(h.calls, ['addExpenseModal', 'addExpenseModal', 'addPayrollModal']);
    } finally { globalThis.db = saved.db; globalThis.firebase = saved.firebase; }
  });
  // 2C (0105): a stock cost move's rows are the owner's value — staff see the
  // row and its tag, never its pesos, and their subtotals leave it out.
  const costIn = { id: 'e2', projectId: 'p1', name: 'From warehouse — Cement', category: 'Electrical', amount: 1234,
    date: '2026-10-13', quantity: 4, docs: {}, docUrls: {}, receipts: [], stkCostMoveId: 'c1' };
  const plain = { ...material, id: 'e3', name: 'Tape', amount: 777, docUrls: {}, firstReceipt: '', receipts: [] };
  for (const role of ['staff', 'owner']) await test(role + ': a stock cost move row in Materials', () => {
    const h = harness(role);
    h.window.expIsStockCostRow = (r) => !!(r && (r.stkCostMoveId || (r._parts || []).some(p => p.stkCostMoveId)));
    const tree = h.render('MaterialDrill', { ...materialProps, materialTx: [plain, costIn] });
    const out = text(tree);
    assert(out.includes('From warehouse — Cement') && out.includes('Stock cost move'), 'the row and its tag: ' + out);
    if (role === 'staff') {
      assert(!/1,234|1234/.test(JSON.stringify(tree)), 'staff see a cost move\'s pesos: ' + out);
      assert(out.includes('777'), 'staff still see the amounts they enter');
      assert(!out.includes('2,011'), 'a staff subtotal leaves the cost move out: ' + out);
    } else {
      assert(out.includes('1,234') && out.includes('2,011'), 'the owner sees it, and the subtotal counts it: ' + out);
    }
    const modal = h.render('ItemDetailsModal', { item: costIn, billingNum: 1, billingOf: () => 1, onClose() {}, onOpenImage() {}, onPrint() {} });
    assert(role === 'staff' ? !/1,234|1234/.test(JSON.stringify(modal)) : text(modal).includes('1,234'), role + ' details: ' + text(modal));
  });
  // F2 (2B-b pilot): a purchase split ₱200 on the billing period + ₱100 on
  // Cover. The owner sees each part and which is Cover; staff see the total
  // they entered and the period once — no per-part pesos (they would show the
  // budget left) and never Cover. The details window opens for a split row.
  const part = (i, amount, extra) => ({ ...material, id: 'w' + i, name: 'Wire (' + i + '/2)', amount, projectId: 'p1',
    splitGroup: 'purchase:P9:1', splitIndex: i, splitTotal: 2, docUrls: {}, firstReceipt: '', receipts: [], ...extra });
  const wireParts = [part(1, 200, { purchaseLineId: 'L9' }), part(2, 100, { purchaseLineId: 'L9', coverExpense: true })];
  for (const role of ['staff', 'owner']) await test(role + ': a split purchase on its billing period and Cover', () => {
    const h = harness(role);
    h.window.expGroupSplitRows = require('../js/expense-split-rows.js').groupSplitRows;
    h.window.expIsPurchaseRow = require('../js/expense-split-rows.js').isPurchaseRow;
    const tree = h.render('MaterialDrill', { ...materialProps, materialTx: wireParts });
    const out = text(tree).replace(/\s+/g, ' ');
    assert(out.includes('300'), 'the row\'s total: ' + out);
    if (role === 'staff') {
      assert(!/₱200|₱100|\b200\.00\b|\b100\.00\b/.test(out) && !/Cover/.test(out), 'staff see a part\'s pesos or Cover: ' + out);
      assert.equal((out.match(/Billing #1/g) || []).length, 1, 'the period once: ' + out);
    } else {
      assert(/Billing #1 ₱200(\.00)? · Billing #1 \(Cover\) ₱100/.test(out), 'the owner sees each part and the Cover one: ' + out);
    }
    const row = h.window.expGroupSplitRows(wireParts, 'name')[0];
    const modal = h.render('ItemDetailsModal', { item: row, billingNum: 1, billingOf: () => 1, onClose() {}, onOpenImage() {}, onPrint() {} });
    const m = text(modal).replace(/\s+/g, ' ');
    if (role === 'staff') assert(!/₱ 200|₱ 100/.test(m) && !/Cover/.test(m), 'staff details show a part\'s pesos or Cover: ' + m);
    else assert(/₱ 200/.test(m) && /₱ 100/.test(m) && /Cover/.test(m), 'owner details: ' + m);
  });
  await test('a stock cost move is read-only in Project Control: no part-by-part edit, and it maps its link', () => {
    assert(/stkCostMoveId: d\.stkCostMoveId \|\| null,/.test(source), 'mapExpense keeps the link');
    assert(/const isOldSplit = \(m\) => [^\n]*window\.expIsStockCostRow\(m\)\);/.test(source), 'never edited part by part');
  });
  // Contract totals (owner decision 2026-11-09). Staff enter payroll, so they
  // see the pesos paid; anything measuring those pesos against the agreed total
  // gives the total away. The "identical" checks say it literally: change the
  // total and nothing staff can see may change.
  const TOTALS = [5000, 1234, 900, 100000];   // under, exactly paid, over, far under
  const laborWith = (agreedAmount, extra = {}) => ({ ...laborProps,
    contracts: [{ ...contract, agreedAmount, ...extra }] });
  const laborViews = [['worker closed', {}], ['worker open', { 3: { Mason: true } }],
    ['every panel open', { 2: true, 3: { Mason: true }, 7: 'c1', 9: true }]];
  for (const [label, state] of laborViews) {
    await test('staff labor screen is identical whatever the contract total: ' + label, () => {
      const h = harness('staff');
      const seen = TOTALS.map(a => JSON.stringify(h.render('LaborDrill', laborWith(a), state)));
      seen.forEach(s => assert.equal(s, seen[0]));
    });
    await test('staff labor screen names no share, balance or status of a contract: ' + label, () => {
      const tree = harness('staff').render('LaborDrill', laborWith(5000), state);
      const out = text(tree);
      for (const bad of [/\d\s*%/, /agreed/i, /still to pay/i, /fully paid/i, /\bleft\b/i, /\bover\b/i])
        assert(!bad.test(out), bad + ' shown: ' + out);
      assert(!nodes(tree).some(n => /lbr-(bar|due|over)/.test(n.props.className || '')), 'a progress bar is a share of the contract');
    });
  }
  await test('staff keep the labor amounts they need for payroll entry', () => {
    const tree = harness('staff').render('LaborDrill', laborWith(5000), { 3: { Mason: true } });
    const out = text(tree);
    assert(/Paid so far\s*₱1,234\s*to 1 worker/.test(out), 'the total paid: ' + out);
    assert(/₱1,234 paid/.test(out), 'what the worker was paid: ' + out);
    for (const label of ['Edit', 'Pay', 'Add payment']) assert(button(tree, label), label + ' missing for staff');
  });
  await test('staff: a daily job has no total to hide, so its paid pesos and label stay', () => {
    const out = text(harness('staff').render('LaborDrill', laborWith(0, { payBasis: 'daily' }), laborViews[1][1]));
    assert(/paid by the day/.test(out) && out.includes('1,234'), out);
  });
  await test('staff still see that the owner ended a contract', () => {
    assert(text(harness('staff').render('LaborDrill', laborWith(5000, { endedAt: '2026-11-01' }), laborViews[1][1])).includes('Ended'));
  });
  await test('staff keep a project\'s real completion: no contract total decides it', () => {
    const done = { ...project, id: 'f2', name: 'Done house', completedAt: '2026-11-01T00:00:00Z' };
    const out = text(harness('staff').render('FoldersGrid', { folders: [project, done], foldersRaw: [project, done],
      monthsRaw: months, payrollRaw: [pay], expensesRaw: [{ ...material, expenseName: 'Wire' }],
      overheadRaw: [], boqRaw: [], onPickFolder() {} }, { 1: 0, 4: true, 5: true }));
    assert(/Completed/.test(out) && out.includes('Done house'), out);
  });
  await test('owner keeps every contract figure on the labor screen', () => {
    const tree = harness('owner').render('LaborDrill', laborWith(5000), laborViews[2][1]);
    const out = text(tree);
    assert(/The agreed price for 1 job is ₱5,000\./.test(out) && /Labor is 1\.2% of the contract price\./.test(out), 'the sentence: ' + out);
    assert(/₱1,234 paid of ₱5,000/.test(out) && /₱3,766 left/.test(out), 'the balance: ' + out);
    assert(/Still to pay\s*₱3,766\s*to 1 worker/.test(out), 'the total: ' + out);
    assert(nodes(tree).some(n => /lbr-bar/.test(n.props.className || '')), 'the owner keeps the bar');
    assert(/Fully paid/.test(text(harness('owner').render('LaborDrill', laborWith(1234), laborViews[2][1]))), 'the owner keeps Fully paid');
  });

  // The Add / Edit Payment forms, from the live functions in expenses-module.js.
  const expSrc = fs.readFileSync(path.join(__dirname, '../js/expenses-module.js'), 'utf8');
  const expFn = name => {
    const at = expSrc.indexOf('function ' + name + '(');
    assert(at >= 0, 'SLICE NOT FOUND: ' + name + ' in expenses-module.js');
    const eol = expSrc.indexOf('\n', at);
    if (expSrc.slice(at, eol).trimEnd().endsWith('}')) return expSrc.slice(at, eol);
    const end = expSrc.indexOf('\n}\n', at);
    assert(end > at, 'SLICE NOT FOUND: end of ' + name);
    return expSrc.slice(at, end + 2);
  };
  const EXP_FNS = ['lcDrawsDown', 'lcIsOverheadPay', 'lcPaid', 'lcStats', 'lcIsOutsource', 'lcIsDaily',
    'lcListByCategory', 'lcLaborOnly', 'lcOutsourceOnly', 'lcWorksList', 'lcPopulatePayrollPicker', 'lcPickerLabel',
    'lcCheckedContractIds', 'lcApplyDailyPickLock', 'lcAllocateAcrossContracts', '_updatePayContractPreview',
    'lcUpdateRemainingHint', 'lcConfirmOverCapMulti', 'lcConfirmOverCap'];
  function payForms(role, contracts, payroll) {
    const els = {}, confirms = [];
    let checked = [], answer = false;
    const el = id => els[id] || (els[id] = { id, innerHTML: '', value: '', style: {} });
    const document = { getElementById: el,
      querySelectorAll: sel => (/:checked/.test(sel) ? checked.map(value => ({ value })) : []) };
    const api = new Function('window', 'document', 'confirm', 'expLaborContracts', 'expPayroll', '_mvpEsc', 'formatNum', 'lcFillWorkerDatalist',
      EXP_FNS.map(expFn).join('\n') + '\nreturn {' + EXP_FNS.join(',') + '};')(
        { currentUserRole: role }, document, msg => { confirms.push(msg); return answer; }, contracts, payroll,
        s => String(s), n => Number(n).toLocaleString('en-US'), () => {});
    return { api, el, confirms, tick: ids => { checked = ids; }, answer: v => { answer = v; },
      html: (...ids) => ids.map(id => el(id).innerHTML + '|' + el(id).style.display).join('\n') };
  }
  const job = (id, agreedAmount, extra) => ({ id, workerName: 'Mason', scope: 'Wall ' + id, agreedAmount, category: 'labor', ...extra });
  const paidRow = { id: 'r1', contractId: 'c1', laborType: 'direct', totalSalary: 1234 };
  const FORM_IDS = ['payContractList', 'editPayContract', 'payContractRemaining', 'editPayContractRemaining'];
  const fillForms = f => {
    f.el('payMilestoneRow').style.display = 'none';
    f.api.lcPopulatePayrollPicker();
    f.tick(['c1']); f.api.lcUpdateRemainingHint('payContract', 'payContractRemaining');
    f.el('editPayContract').value = 'c1'; f.api.lcUpdateRemainingHint('editPayContract', 'editPayContractRemaining');
    return f;
  };
  await test('staff payment forms are identical whatever the contract total', () => {
    const seen = TOTALS.map(a => fillForms(payForms('staff', [job('c1', a)], [paidRow])).html(...FORM_IDS));
    seen.forEach(s => assert.equal(s, seen[0]));
  });
  await test('staff payment forms state no balance, but still list the contract and its milestone', () => {
    const f = fillForms(payForms('staff', [job('c1', 5000)], [paidRow]));
    const out = f.html(...FORM_IDS);
    assert(!/₱|left|remaining|agreed/i.test(out.replace(/display|editPayContract/g, '')), out);
    assert(f.el('payContractList').innerHTML.includes('Mason · Wall c1') && f.el('editPayContract').innerHTML.includes('Mason · Wall c1'), out);
    assert.equal(f.el('payMilestoneRow').style.display, '', 'staff can still pick the milestone');
  });
  await test('staff split: says how many contracts, no balance; the split of THIS payment stays', () => {
    const f = payForms('staff', [job('c1', 5000), job('c2', 3000)], [paidRow]);
    f.el('payTotal').value = '1,000'; f.tick(['c1', 'c2']);
    f.api.lcUpdateRemainingHint('payContract', 'payContractRemaining');
    const hint = f.el('payContractRemaining').innerHTML;
    assert(/Splitting across <strong>2 contracts<\/strong>/.test(hint) && !/₱|remaining/i.test(hint), hint);
    assert(/Split across 2 contracts/.test(f.el('payContractSplitPreview').innerHTML) && /₱1,000/.test(f.el('payContractSplitPreview').innerHTML),
      'the amounts being entered: ' + f.el('payContractSplitPreview').innerHTML);
  });
  await test('staff: a daily job keeps what it has been paid in the picker', () => {
    const f = payForms('staff', [job('c1', 0, { payBasis: 'daily' })], [paidRow]);
    f.api.lcPopulatePayrollPicker();
    assert(f.el('payContractList').innerHTML.includes('₱1,234 paid · daily'), f.el('payContractList').innerHTML);
  });
  await test('staff over-cap stop still fires and obeys the answer, without any figure', () => {
    const f = payForms('staff', [job('c1', 5000)], [paidRow]);
    assert.equal(f.api.lcConfirmOverCap('c1', 100), true, 'under the cap: no stop');
    assert.equal(f.confirms.length, 0);
    assert.equal(f.api.lcConfirmOverCap('c1', 9000), false, 'over the cap and refused');
    assert(!/\d|₱/.test(f.confirms[0]), f.confirms[0]);
    f.answer(true);
    assert.equal(f.api.lcConfirmOverCap('c1', 9000), true, 'over the cap and accepted');
    const multi = f.api.lcConfirmOverCapMulti([{ contract: job('c1', 5000), contractId: 'c1', amount: 9000 }]);
    assert.equal(multi, true);
    assert(f.confirms[2].includes('Mason · Wall c1') && !/₱/.test(f.confirms[2]), f.confirms[2]);
  });
  await test('owner payment forms keep every figure', () => {
    const f = fillForms(payForms('owner', [job('c1', 5000)], [paidRow]));
    assert(f.el('payContractList').innerHTML.includes('₱3,766 left'), 'the tick list');
    assert(f.el('editPayContract').innerHTML.includes('(remaining ₱3,766)'), 'the dropdown');
    assert(/₱3,766<\/strong> of ₱5,000 agreed/.test(f.el('payContractRemaining').innerHTML), f.el('payContractRemaining').innerHTML);
    f.api.lcConfirmOverCap('c1', 9000);
    assert(/₱10,234.*₱5,000.*₱5,234/.test(f.confirms[0]), f.confirms[0]);
    f.api.lcConfirmOverCapMulti([{ contract: job('c1', 5000), contractId: 'c1', amount: 9000 }]);
    assert(/₱10,234 of ₱5,000 \(over by ₱5,234\)/.test(f.confirms[1]), f.confirms[1]);
  });
  // ── Financial MVP Phase 1 (spec 2026-11-14 §3.2–3.5): what each figure IS ──
  const fa = { id: 'fa', name: 'Alpha', totalBudget: 100000 };
  const fb = { id: 'fb', name: 'Beta', totalBudget: 100000 };
  const gridMonths = [{ id: 'ma', folderId: 'fa', month: 'October', year: 2026, monthlyBudget: 90000 },
    { id: 'mb', folderId: 'fb', month: 'October', year: 2026, monthlyBudget: 100000 }];
  const gridPay = [{ id: 'pa', projectId: 'ma', laborType: 'direct', totalSalary: 50000, paymentDate: '2026-10-12' },
    { id: 'pb', projectId: 'mb', laborType: 'direct', totalSalary: 92000, paymentDate: '2026-10-12' }];
  const draftBoq = { folderId: 'fa', status: 'draft', updatedAt: '2026-11-01T00:00:00Z',
    costItems: [{ subItems: [{ lineItems: [{ qty: 1, materialRate: 1000, laborRate: 0, percentCompletion: 40 }] }] }] };
  const grid_ = (role, folders) => harness(role).render('FoldersGrid', { folders, foldersRaw: folders,
    monthsRaw: gridMonths, payrollRaw: gridPay, expensesRaw: [], overheadRaw: [], boqRaw: [draftBoq], onPickFolder() {} },
    { 0: { fa: true, fb: true }, 1: 0 });
  // The company strip, the health banner and the old card grid sit AFTER
  // FoldersGrid's `return` (the 2026 picker redesign) — they do not render
  // today. They are corrected anyway so they cannot come back wrong; the live
  // picker shows no profit figure at all.
  const grid = source.slice(source.indexOf('function FoldersGrid('), source.indexOf('function PageHead('));
  await test('dormant company strip and health banner carry the honest labels', () => {
    for (const label of ['Company profit estimate \\xB7 BOQ-based', 'BOQ-based estimate \\xB7 all projects', 'After company overhead',
      'projects measured by BOQ', 'showing a loss (BOQ-based estimate, or cost above the contract)', 'with a low BOQ-based margin',
      'PF_LABELS.totalRemaining']) assert(grid.includes(label), 'missing ' + label);
    assert(!/"Net Profit"|"Net Loss"|Gross Profit|Company Profit \\xB7 To Date|losing money|low profit margin|_marginOf|"Remaining"/.test(grid),
      'an old profit label survives in FoldersGrid');
    // the low-margin rule needs a CURRENT BOQ estimate; contract − cost is never a margin
    assert(/_lowM = cards\.filter\(\(c\) => c\.remaining >= 0 && c\.pv\.boq\.available && c\.pv\.boq\.basis\.current/.test(grid));
  });
  await test('owner live picker shows no profit figure and keeps the AI summary', () => {
    const tree = grid_('owner', [fa, fb]);
    assert(!/Profit|profit|estimate/.test(text(tree)), text(tree));
    assert(button(tree, 'AI budget summary'));
  });
  await test('staff company strip and grid stay amount-free', () => {
    const tree = grid_('staff', [fa, fb]);
    staffSafe(tree);
    assert(!/estimate|[Aa]llocation [Rr]emaining/.test(text(tree)), text(tree));
  });
  const fx = require('./fixtures/sample-residence-2026-11-12.json');
  const sampleDrill = (role, period) => harness(role).render('BillingPeriodsDrill', { project: { id: fx.folder.id, name: 'Sample Residence' },
    childMonths: fx.periods, payrollRaw: fx.payroll, expensesRaw: fx.expenses, overheadRaw: fx.overhead, allocationMap: {}, period });
  const dupText = 'Billing #3 is used by 2 periods (September 2026, October 2026) — check and renumber';
  await test('owner billing periods: fund balance per period id, both #3 periods distinct, duplicate flagged once', () => {
    const tree = sampleDrill('owner', 'All Time');
    const out = text(tree);
    assert.equal(out.split(dupText).length - 1, 1, 'the duplicate note appears once: ' + out);
    assert(out.includes('Total Allocation Remaining'), out);
    const cards = nodes(tree).filter(n => n.props && n.props.className === 'pc-period-card');
    const sep = cards.find(n => text(n).includes('September')), oct = cards.find(n => text(n).includes('October'));
    assert(sep && oct && sep !== oct, 'two separate #3 cards');
    assert(/Fund balance ₱ 879,210\.00/.test(text(sep)), text(sep));
    assert(/Fund balance −₱ 91,662\.00/.test(text(oct)), text(oct));
    assert(/Total Allocation Remaining ₱ 1,394,266\.77/.test(out), 'the total carries centavos: ' + out);
    assert(!/\bRemaining\b/.test(out.replace(/Total Allocation Remaining/g, '')), out);
  });
  await test('billing periods show the SAME total allocation remaining as the hero, Additional Works named', () => {
    // The hero's finance view covers the project AND its Additional Works (here
    // ₱50,000.00 of AW cost); the cards list only this project's billings.
    const withAw = { remaining: { totalCents: 139426677 - 5000000 } };
    let out = text(harness('owner').render('BillingPeriodsDrill', { project: { id: fx.folder.id, name: 'Sample Residence' },
      childMonths: fx.periods, payrollRaw: fx.payroll, expensesRaw: fx.expenses, overheadRaw: fx.overhead, allocationMap: {},
      period: 'All Time', finance: withAw }));
    assert(/Total Allocation Remaining ₱ 1,344,266\.77/.test(out), out);
    assert(out.includes("includes this project's Additional Works") && out.includes('−₱ 50,000.00'), out);
    assert(/Total Allocated ₱ 5,940,000\.00/.test(out) && /Total Spent ₱ 4,545,733\.23/.test(out), 'header figures carry centavos: ' + out);
    out = text(sampleDrill('owner', 'All Time'));
    assert(!out.includes('Additional Works'), 'no note without Additional Works: ' + out);
  });
  await test('testBillingPeriodsAllTimeOnly: cumulative balances read All Time only under every other filter', () => {
    for (const period of ['This Month', 'Last 30 days', 'Quarter to Date', 'Year to Date']) {
      const out = text(sampleDrill('owner', period));
      assert(out.includes('All Time only'), period + ': ' + out);
      assert(!/879,210|91,662|1,394,267/.test(out), period + ' shows a cumulative balance: ' + out);
    }
  });
  await test('staff billing periods see the duplicate note, never a peso', () => {
    const tree = sampleDrill('staff', 'All Time');
    staffSafe(tree);
    assert(text(tree).includes(dupText), text(tree));
  });
  await test('Additional Works: contract − cost is "Contract value minus costs", All Time only under a filter', () => {
    const child = { id: 'aw1', name: 'Kitchen', revenue: 50000, labor: 10000, material: 0, overhead: 0, raw: { id: 'aw1' } };
    const props = { project, onBack() {}, childFolders: [child], additionalWorksRaw: [], onOpenChild() {}, folderId: 'f1' };
    let out = text(harness('owner').render('AdditionalWorksDrill', { ...props, period: 'All Time' }));
    assert(out.includes('Contract value minus costs') && out.includes('₱ 40,000.00'), out);
    assert(!/\bRemaining\b/.test(out), out);
    out = text(harness('owner').render('AdditionalWorksDrill', { ...props, period: 'This Month' }));
    assert(out.includes('All Time only') && !out.includes('40,000.00'), out);
  });

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exitCode = 1;
})();
