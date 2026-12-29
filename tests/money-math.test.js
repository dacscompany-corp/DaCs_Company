// ════════════════════════════════════════════════════════════════════
// MONEY MATH TESTS — run with:  node tests/money-math.test.js
//
// Zero dependencies, no framework. Each test feeds known inputs into the
// REAL functions (extracted from the live JS files at run time — never a
// copy) and fails loudly if any money rule is broken.
//
// The rules under guard (see CLAUDE.md and docs/OVERHEAD_MODULE.md):
//   1. Every peso lands in exactly ONE bucket (labor / material / overhead).
//   2. Indirect labor is Overhead, not Labor. Statutory burden follows the
//      worker it was paid for (coordinator's SSS → Overhead, mason's → Labor).
//   3. Overhead / indirect pay NEVER draws down a pakyaw contract.
//   4. Profit is measured on EARNED revenue (percentage-of-completion).
//      No accomplishment data → labelled Forecast, never Earned.
//   5. Company P&L: unmeasured projects book ZERO profit (losses immediately);
//      company overhead = company-scope rows only, soft-deleted excluded.
//   6. Soft-deleted overhead expenses never count anywhere.
//
// If a test fails with "SLICE NOT FOUND", the source file was restructured —
// update the extraction markers below, don't delete the test.
// ════════════════════════════════════════════════════════════════════
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// ── tiny test harness ────────────────────────────────────────────────
let passed = 0, failed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function eq(actual, expected, label) {
  const a = typeof actual === 'number' ? +actual.toFixed(6) : actual;
  const b = typeof expected === 'number' ? +expected.toFixed(6) : expected;
  if (a !== b) throw new Error((label || 'value') + ': expected ' + JSON.stringify(b) + ', got ' + JSON.stringify(a));
}
function ok(cond, label) { if (!cond) throw new Error(label || 'expected truthy'); }
// Sections that drive an async function (the two merge sections) register their
// promise here; the tally at the bottom waits for all of them, so no section can
// report after the totals have already been printed.
const asyncSections = [];

// ── extract live functions from a source file ────────────────────────
// slice(file, startMarker, endMarker) → source text between the markers.
function slice(src, start, end, file) {
  const i = src.indexOf(start);
  if (i === -1) throw new Error('SLICE NOT FOUND: "' + start + '" in ' + file + ' — file restructured; update tests/money-math.test.js markers');
  const j = src.indexOf(end, i);
  if (j === -1) throw new Error('SLICE NOT FOUND: end "' + end + '" in ' + file);
  return src.slice(i, j);
}
// Evaluate source with injected globals; return the named bindings.
function evalWith(src, ctx, names) {
  const fn = new Function('ctx', 'with(ctx){' + src + '\n; return {' + names.join(',') + '};}');
  return fn(ctx);
}

// ════════════════════════════════════════════════════════════════════
// Load the live code
// ════════════════════════════════════════════════════════════════════
const portalSrc = read('js/portal-app.compiled.js');
const expensesSrc = read('js/expenses-module.js');
const overheadSrc = read('js/overhead-module.js');
const pmSrc = read('js/pm-admin.js');

// portal helpers: classifier, money helpers, buildProject, BOQ math
const portal = evalWith(
  slice(portalSrc, 'const LIABILITY_KEYWORDS', 'function mapExpenseDoc', 'portal-app.compiled.js')
  + slice(portalSrc, 'function _isOverheadPay', 'function FoldersGrid', 'portal-app.compiled.js')
  + '\nfunction shortRef(p, id){ return p + "-" + id; }\n',
  { window: undefined },
  ['classifyLabor', 'mapPayrollDoc', '_isOverheadPay', '_projOverhead', '_projSpent',
   '_folderCompletion', '_projEarned', '_projMargin', '_recognisedProfit', '_companyOverhead',
   '_ocmStatus', 'buildProject', 'boqGrandTotal', 'boqAccTotal']
);

// pakyaw drawdown: lcDrawsDown / lcPaid / lcStats read the expPayroll global
test('allocation planning never enters Spent, Earned or recognised Profit', () => {
  for (const name of ['_projSpent', '_projEarned', '_projMargin', '_recognisedProfit']) {
    ok(!/pcAllocation|pcPeriodAllocation|pcProjectAllocation|pcActuals|allocationMap|targetMarginReserve/.test(portal[name].toString()), name + ' must stay independent of allocation planning');
  }
  const project = { revenue: 200000, labor: 72000, material: 0, overhead: 24000,
    completion: { hasData: true, pct: 0.6 }, targetMarginReserve: 999999, allocationMap: { directPct: 1 } };
  eq(portal._projSpent(project), 96000);
  eq(portal._projEarned(project), 120000);
  eq(portal._projMargin(project).profit, 24000);
  eq(portal._recognisedProfit(project), 24000);
  project.completion = null;
  eq(portal._projMargin(project).isForecast, true);
  eq(portal._recognisedProfit(project), 0);
});

// 0122: labor and overhead paid from a staff buyer's petty cash count exactly
// once, like any other row — petty cash only says how they were paid.
test('labor and overhead paid from petty cash count once, like any other (0122)', () => {
  for (const name of ['buildProject', '_projSpent', '_projOverhead', '_companyOverhead', '_projEarned', '_projMargin', '_recognisedProfit']) {
    ok(!/pettyCashBy|petty_cash_by|pur_cash_spends|DacsPettyCash/.test(portal[name].toString()), name + ' must not read petty cash');
  }
  eq(portal.mapPayrollDoc({ id: 'x', laborType: 'direct', totalSalary: 1, pettyCashBy: 'b-1' }).pettyCashBy, 'b-1', 'carried for display');
  eq(portal.mapPayrollDoc({ id: 'x', laborType: 'direct', totalSalary: 1 }).pettyCashBy, null);
  const folder = { id: 'f1', totalBudget: 100000 };
  const months = [{ id: 'm1', monthlyBudget: 50000, fundingType: 'progress' }];
  const labor = [{ projectId: 'm1', type: 'direct', liabilityFor: 'direct', amount: 1500 },
                 { projectId: 'm1', type: 'indirect', liabilityFor: 'direct', amount: 700 }];
  const ovhd = [{ folderId: 'f1', amount: 800 }];
  const a = portal.buildProject(folder, months, labor, [], ovhd);
  const b = portal.buildProject(folder, months, labor.map(r => ({ ...r, pettyCashBy: 'b-1' })), [], ovhd.map(r => ({ ...r, pettyCashBy: 'b-1' })));
  for (const k of ['labor', 'overhead', 'spent', 'coverCost']) eq(b[k], a[k], k + ' unchanged by petty cash');
  eq(b.spent, 1500 + 700 + 800, 'each peso once');
});

// 2A-4a (0102): supplier payments, petty cash, refunds, supplier credit and a
// buyer's own money are tracked against the purchase, never as expense rows.
// No Spent / Earned / Profit function may read them, and a payment state on
// a purchase-made row (Project Control's owner badge) changes no total.
test('payments, petty cash and own money never enter Spent, Earned or recognised Profit', () => {
  for (const name of ['_projSpent', '_projEarned', '_projMargin', '_recognisedProfit', 'buildProject']) {
    ok(!/pur_pay|pur_payments|payBadge|PayBadge|pettyCash|petty_cash|ownMoney|own_money|supplierCredit|pur_refunds|cashHeld|owesBuyer/.test(portal[name].toString()),
      name + ' must stay independent of payments');
  }
  const folder = { id: 'f1', totalBudget: 100000 };
  const months = [{ id: 'm1', monthlyBudget: 50000, fundingType: 'progress' }];
  const rows = [{ projectId: 'm1', amount: 3000, docs: {}, purchaseLineId: 'L1' }];
  const paid = rows.map(r => ({ ...r, payState: 'overpaid', payPaid: 9000 }));
  const a = portal.buildProject(folder, months, [], rows, []);
  const b = portal.buildProject(folder, months, [], paid, []);
  eq(b.material, a.material); eq(b.spent, a.spent); eq(b.coverCost, a.coverCost);
  eq(b.spent, 3000);   // the purchase, not what was paid
});

function pakyaw(expPayroll) {
  return evalWith(
    slice(expensesSrc, 'function lcDrawsDown', '// Worker names seen on this folder', 'expenses-module.js'),
    { expPayroll },
    ['lcDrawsDown', 'lcPaid', 'lcStats', 'lcIsOutsource', 'lcWorksList', 'lcIsLumpsum']
  );
}

// admin Overhead page merge: reads _ovhdExpenses/_ovAllPayroll/expProjects globals
function adminOverhead(ctx) {
  return evalWith(
    slice(overheadSrc, 'const _OVHD_INDIRECT_KEYWORDS', '// ── Init', 'overhead-module.js'),
    Object.assign({ _ovhdExpenses: [], _ovAllPayroll: [], expPayroll: [], expProjects: [] }, ctx),
    ['_ovhdIsIndirectPay', '_ovhdIndirectRows', '_ovhdRows']
  );
}

// ════════════════════════════════════════════════════════════════════
// A. Cost buckets — buildProject
// ════════════════════════════════════════════════════════════════════
console.log('\nA. Cost buckets (buildProject)');
{
  const folder = { id: 'f1', totalBudget: 1000000 };
  const months = [{ id: 'm1', monthlyBudget: 900000, fundingType: '' }];
  const labor = [
    { projectId: 'm1', type: 'direct',    liabilityFor: 'direct',   amount: 300000 }, // masons
    { projectId: 'm1', type: 'indirect',  liabilityFor: 'direct',   amount: 50000 },  // coordinator
    { projectId: 'm1', type: 'liability', liabilityFor: 'direct',   amount: 20000 },  // masons' SSS
    { projectId: 'm1', type: 'liability', liabilityFor: 'indirect', amount: 4000 }    // coordinator's SSS
  ];
  const material = [{ projectId: 'm1', amount: 400000, docs: {} }];
  const ovhd = [
    { folderId: 'f1', amount: 30000 },                         // fuel/utilities
    { folderId: 'f1', amount: 10000, deletedAt: 'x' }          // soft-deleted
  ];
  const p = portal.buildProject(folder, months, labor, material, ovhd);

  test('labor = direct + DIRECT burden only', () => eq(p.labor, 320000));
  test('overhead = indirect + indirect burden + operating costs', () => eq(p.overhead, 84000));
  test('overhead breakdown: indirect labor slice', () => eq(p.overheadBreakdown.indirectLabor, 54000));
  test('overhead breakdown: operating costs slice', () => eq(p.overheadBreakdown.expenses, 30000));
  test('soft-deleted overhead expense excluded', () => ok(p.overheadBreakdown.expenses === 30000, '10k deleted row leaked in'));
  test('liability total stays the TRUE total (both burdens)', () => eq(p.laborBreakdown.liability, 24000));
  test('EVERY PESO ONCE: spent = all live money exactly', () => eq(p.spent, 300000 + 50000 + 20000 + 4000 + 400000 + 30000));
  test('_projSpent agrees with buildProject.spent', () => eq(portal._projSpent(p), p.spent));
  test('period attribution keeps assigned and unallocated project overhead in Spent once', () => {
    const rows = [
      { folderId: 'f1', billingPeriodId: 'm1', amount: 3000 },
      { folderId: 'f1', billingPeriodId: null, amount: 2000 },
      { folderId: 'f1', billingPeriodId: 'other-folder-period', amount: 1000 },
      { folderId: 'f1', scope: 'company', billingPeriodId: 'm1', amount: 9000 },
      { folderId: 'f1', billingPeriodId: 'm1', amount: 8000, deletedAt: 'x' }
    ];
    const built = portal.buildProject(folder, months, [], [], rows);
    eq(built.overhead, 6000);
    eq(built.spent, 6000);
  });
  test('admin indirect payroll retains its billing-period projectId', () => {
    const rows = adminOverhead({ expProjects: [{ id: 'm1', folderId: 'f1' }],
      expPayroll: [{ id: 'pay1', projectId: 'm1', laborType: 'indirect', totalSalary: 500 }] })._ovhdRows();
    eq(rows[0].projectId, 'm1');
    eq(rows[0].amount, 500);
  });
}

// ════════════════════════════════════════════════════════════════════
// B. Percentage-of-completion — earned margin
// ════════════════════════════════════════════════════════════════════
console.log('\nB. Percentage-of-completion (earned margin)');
{
  const boq = (pct) => [{ folderId: 'f1', costItems: [{ subItems: [{ lineItems: [
    { qty: 1, materialRate: 600000, laborRate: 400000, percentCompletion: pct }
  ] }] }] }];
  const proj = (boqRaw, spend) => ({
    revenue: 1000000, labor: spend, material: 0, overhead: 0,
    completion: portal._folderCompletion(boqRaw, 'f1')
  });

  test('10% built, 80k spent → 20% EARNED margin (not 92%)', () => {
    const m = portal._projMargin(proj(boq(10), 80000));
    eq(m.isForecast, false, 'isForecast'); eq(m.pct, 20, 'margin'); eq(m.earned, 100000, 'earned');
  });
  test('50% built, 560k spent → −12% (overrun exposed, not +44%)', () => {
    const m = portal._projMargin(proj(boq(50), 560000));
    eq(m.isForecast, false); eq(m.pct, -12, 'margin');
  });
  test('100% built, 780k spent → 22%', () => {
    const m = portal._projMargin(proj(boq(100), 780000));
    eq(m.pct, 22, 'margin');
  });
  test('BOQ all zeros → FORECAST fallback (no false "losing money")', () => {
    const m = portal._projMargin(proj(boq(0), 80000));
    eq(m.isForecast, true, 'isForecast'); eq(m.earned, 1000000, 'earned falls back to contract');
  });
  test('no BOQ at all → FORECAST fallback', () => {
    const m = portal._projMargin(proj([], 80000));
    eq(m.isForecast, true);
  });
  test('completion is clamped to 100% (bad data cannot inflate earned)', () => {
    const c = portal._folderCompletion(boq(150), 'f1');
    eq(c.pct, 1, 'pct clamped');
  });
}

// ════════════════════════════════════════════════════════════════════
// C. Company P&L — recognition rules
// ════════════════════════════════════════════════════════════════════
console.log('\nC. Company P&L (zero-profit method + immediate losses)');
{
  const comp = (pct) => ({ hasData: pct > 0, pct: pct / 100 });
  const P = (rev, cost, pct) => ({ revenue: rev, labor: cost, material: 0, overhead: 0, completion: comp(pct) });

  test('measured healthy job books its earned profit', () =>
    eq(portal._recognisedProfit(P(1000000, 500000, 60)), 100000));
  test('measured overrun books its earned loss', () =>
    eq(portal._recognisedProfit(P(1000000, 560000, 50)), -60000));
  test('UNMEASURED healthy job books ZERO (not +1.8M of fiction)', () =>
    eq(portal._recognisedProfit(P(2000000, 200000, 0)), 0));
  test('unmeasured job already OVER contract books the loss immediately', () =>
    eq(portal._recognisedProfit(P(500000, 700000, 0)), -200000));
  test('company overhead: company scope + legacy no-folder rows, minus deleted/project', () => {
    const rows = [
      { scope: 'company', amount: 120000 },
      { scope: 'project', folderId: 'f1', amount: 30000 },       // project — excluded
      { folderId: 'f9', amount: 15000 },                          // legacy project — excluded
      { amount: 40000 },                                          // legacy company — included
      { scope: 'company', amount: 99999, deletedAt: 'x' }         // deleted — excluded
    ];
    eq(portal._companyOverhead(rows), 160000);
  });
}

// ════════════════════════════════════════════════════════════════════
// D. Pakyaw contracts — overhead pay never draws down
// ════════════════════════════════════════════════════════════════════
console.log('\nD. Pakyaw drawdown (lcPaid / lcStats)');
{
  const rows = [
    { id: 'p1', contractId: 'c1', laborType: 'direct',    totalSalary: 30000 },
    { id: 'p2', contractId: 'c1', laborType: 'indirect',  totalSalary: 8000 },  // must NOT draw down
    { id: 'p3', contractId: 'c1', laborType: 'liability', totalSalary: 5000 },
    { id: 'p4', contractId: 'c2', laborType: 'direct',    totalSalary: 9999 }   // other contract
  ];
  const lc = pakyaw(rows);

  test('OVERHEAD PAY NEVER DRAWS DOWN: indirect row skipped even with contractId', () =>
    eq(lc.lcPaid('c1'), 35000, 'paid (30k direct + 5k liability, NOT the 8k indirect)'));
  test('remaining balance reflects only drawdown rows', () =>
    eq(lc.lcStats({ id: 'c1', agreedAmount: 100000 }).remaining, 65000));
  test('excludeRowId lets an edit ignore its own old amount', () =>
    eq(lc.lcPaid('c1', 'p1'), 5000));
  test('no contract → zero', () => eq(lc.lcPaid(null), 0));
}

// ════════════════════════════════════════════════════════════════════
// E. Routing — which rows belong to Overhead
// ════════════════════════════════════════════════════════════════════
console.log('\nE. Overhead routing (portal + admin page agree)');
{
  test('portal: indirect pay routes to Overhead', () =>
    ok(portal._isOverheadPay({ type: 'indirect' })));
  test("portal: coordinator's SSS (liabilityFor indirect) routes to Overhead", () =>
    ok(portal._isOverheadPay({ type: 'liability', liabilityFor: 'indirect' })));
  test("portal: mason's SSS stays in Labor", () =>
    ok(!portal._isOverheadPay({ type: 'liability', liabilityFor: 'direct' })));
  test('portal: legacy liability row (no flag) stays in Labor — nothing reclassified silently', () =>
    ok(!portal._isOverheadPay({ type: 'liability' })));

  const ctx = {
    expProjects: [{ id: 'm1', folderId: 'f1' }],
    _ovAllPayroll: [
      { id: 'p1', projectId: 'm1', workerName: 'Mark Frias', role: 'Coordinator Site Supervision', laborType: 'indirect', totalSalary: 8000, paymentDate: '2026-07-04' },
      { id: 'p2', projectId: 'm1', workerName: 'Juan Cruz', role: 'Mason', laborType: 'direct', totalSalary: 5000, paymentDate: '2026-07-04' },
      { id: 'p3', projectId: 'm1', workerName: 'Ana Reyes', role: 'Procurement Staff', totalSalary: 6000, paymentDate: '2026-07-05' },          // legacy: no laborType
      { id: 'p4', projectId: 'm1', workerName: 'SSS Remit', role: 'SSS', laborType: 'liability', liabilityFor: 'indirect', totalSalary: 900, paymentDate: '2026-07-06' },
      { id: 'p5', projectId: 'm1', workerName: 'SSS Remit', role: 'SSS', laborType: 'liability', totalSalary: 1200, paymentDate: '2026-07-06' }  // direct burden
    ],
    _ovhdExpenses: [{ id: 'e1', scope: 'project', folderId: 'f1', category: 'Fuel', amount: 3000, date: '2026-07-02' }]
  };
  const adm = adminOverhead(ctx);
  const rows = adm._ovhdIndirectRows();

  test('admin page: coordinator appears (tagged indirect)', () =>
    ok(rows.some(r => r.expenseName === 'Mark Frias')));
  test('admin page: legacy Procurement row caught by role keyword', () =>
    ok(rows.some(r => r.expenseName === 'Ana Reyes')));
  test("admin page: coordinator's SSS included, mason's SSS excluded", () => {
    eq(rows.filter(r => r.category === 'SSS').length, 1, 'exactly one SSS row');
    eq(rows.filter(r => r.category === 'SSS')[0].amount, 900);
  });
  test('admin page: mason excluded', () => ok(!rows.some(r => r.expenseName === 'Juan Cruz')));
  test('admin page: payroll rows are namespaced (pay:) so they can never be edited as expenses', () =>
    ok(rows.every(r => String(r.id).startsWith('pay:'))));
  test('admin page: merged rows = expenses + indirect payroll', () =>
    eq(adm._ovhdRows().length, 1 + rows.length));
}

// ════════════════════════════════════════════════════════════════════
// F. Legacy classifier — your wording must be recognised
// ════════════════════════════════════════════════════════════════════
console.log('\nF. Legacy classifier (rows saved before laborType existed)');
{
  test('"Coordinator Site Supervision" → indirect (the Mark Frias case)', () =>
    eq(portal.classifyLabor('Coordinator Site Supervision', 'Mark Frias'), 'indirect'));
  test('"Supervision" alone → indirect (substring bug fixed)', () =>
    eq(portal.classifyLabor('Supervision', ''), 'indirect'));
  test('"Procurement Staff" → indirect', () =>
    eq(portal.classifyLabor('Procurement Staff', ''), 'indirect'));
  test('"Mason" → direct', () => eq(portal.classifyLabor('Mason', ''), 'direct'));
  test('"SSS" → liability (liability keywords win)', () => eq(portal.classifyLabor('SSS', ''), 'liability'));
  test('explicit laborType always beats the keyword guess', () =>
    eq(portal.mapPayrollDoc({ id: 'x', laborType: 'direct', role: 'Coordinator', totalSalary: 1 }).type, 'direct'));
}

// ════════════════════════════════════════════════════════════════════
// G. BOQ totals — the base of earned revenue
// ════════════════════════════════════════════════════════════════════
console.log('\nG. BOQ totals');
{
  const items = [{ subItems: [{ lineItems: [
    { qty: 2, materialRate: 100, laborRate: 50, percentCompletion: 50 },   // 300 total, 150 done
    { qty: 1, materialRate: 1000, laborRate: 0, percentCompletion: 100 },  // 1000 total, 1000 done
    { qty: 3, materialRate: '1,000', laborRate: 0, percentCompletion: 0 }  // comma string → 3000
  ] }] }];
  test('grand total handles qty × (material + labor) and comma strings', () =>
    eq(portal.boqGrandTotal(items), 4300));
  test('accomplished total weights each line by its % completion', () =>
    eq(portal.boqAccTotal(items), 1150));
  test('material/labor overrides zero out that component', () =>
    eq(portal.boqGrandTotal([{ subItems: [{ lineItems: [{ qty: 2, materialRate: 100, laborRate: 50, materialOverride: true }] }] }]), 100));
}

// ════════════════════════════════════════════════════════════════════
// H. OCM allowance — priced overhead vs actual
// ════════════════════════════════════════════════════════════════════
console.log('\nH. OCM allowance (priced vs actual overhead)');
{
  test('10% of a 1M contract → 100k allowance; 81k spent = 81% used, within', () => {
    const o = portal._ocmStatus(1000000, 10, 81000);
    eq(o.allowance, 100000); eq(o.usedPct, 81); eq(o.over, false); eq(o.remaining, 19000);
  });
  test('overrun flagged: 120k spent on a 100k allowance → over, −20k remaining', () => {
    const o = portal._ocmStatus(1000000, 10, 120000);
    eq(o.over, true); eq(o.remaining, -20000); eq(o.usedPct, 120);
  });
  test('no allowance configured (pct 0 / null / no contract) → null, never a fake comparison', () => {
    ok(portal._ocmStatus(1000000, 0, 50000) === null, 'pct 0');
    ok(portal._ocmStatus(1000000, null, 50000) === null, 'pct null');
    ok(portal._ocmStatus(0, 10, 50000) === null, 'no contract');
  });
  test('zero spend on a set allowance → 0% used, full remaining', () => {
    const o = portal._ocmStatus(2000000, 8, 0);
    eq(o.allowance, 160000); eq(o.usedPct, 0); eq(o.remaining, 160000);
  });
}

// ════════════════════════════════════════════════════════════════════
// I. Cover / president money — spending, not a fourth bucket
// ════════════════════════════════════════════════════════════════════
// "Cover" (a president-funded period, or a row flagged coverExpense) is the
// same work, paid out of the company's own pocket because the client's
// allocation ran out. It is therefore SPENDING: it belongs in Labor and in
// Material like any other cost, and the Cover figure reported beside them is
// a SUBSET of those totals — never added on top.
//
// This went wrong once (fixed 2026-08-20): the Reports KPI row dropped only
// the coverExpense FLAG from materials but the whole president PERIOD from
// labor. Cover material then showed inside Materials AND inside Cover — the
// same pesos twice on one row — while cover payroll showed in neither Labor
// nor Total Spent, so Project Control and Reports disagreed on the total.
console.log('\nI. Cover / president money');
{
  const folder = { id: 'f1', totalBudget: 1000000 };
  const months = [
    { id: 'm1', monthlyBudget: 500000, fundingType: 'progress'  },  // client-funded
    { id: 'm2', monthlyBudget: 0,      fundingType: 'president' }   // the cover pool
  ];
  const labor = [
    { projectId: 'm1', type: 'direct', liabilityFor: 'direct', amount: 200000 },
    { projectId: 'm2', type: 'direct', liabilityFor: 'direct', amount: 40000  }   // cover payroll
  ];
  const material = [
    { projectId: 'm1', amount: 100000, docs: {} },
    { projectId: 'm2', amount: 60000,  docs: {} },                                // cover material
    { projectId: 'm1', amount: 5000,   docs: {}, coverExpense: true }             // flagged overflow
  ];
  const p = portal.buildProject(folder, months, labor, material, []);

  test('cover payroll counts as Labor', () => eq(p.labor, 240000));
  test('cover material counts as Material', () => eq(p.material, 165000));
  test('EVERY PESO ONCE: spent includes cover exactly once', () => eq(p.spent, 405000));
  test('coverCost reports the overflow slice', () => eq(p.coverCost, 105000));
  test('coverCost is a SUBSET of spent, never an addition', () =>
    ok(p.coverCost < p.spent && p.spent === p.labor + p.material + p.overhead,
       'cover must not be a fourth bucket added to spent'));
  test('a project with no cover pool is unaffected', () => {
    const q2 = portal.buildProject(folder, [months[0]], [labor[0]], [material[0]], []);
    eq(q2.coverCost, 0); eq(q2.spent, 300000);
  });
}

// Execute the shared report and the actual outputs. Removing cover costs,
// charging G&A, double-counting overhead, or spending the planning reserve
// must change these hand-derived amounts and fail the tests.
{
  const vm = require('vm');
  const elements = {};
  let printed = '';
  const report = vm.createContext({ ...require('../js/billing-allocation.js'), ...require('../js/project-finance.js'),
    console: { log() {}, error: console.error },
    window: { currentUserRole:'owner', location:{origin:'https://example.test'},
      open:() => ({ document:{ write(html) { printed = html; }, close() {} } }) },
    document: { addEventListener() {}, getElementById(id) {
      return elements[id] || (elements[id] = { innerHTML:'', style:{} });
    } } });
  vm.runInContext(expensesSrc, report);
  const printSource = fs.readFileSync(path.join(__dirname, '../js/print-utils.js'), 'utf8');
  vm.runInContext(printSource.slice(printSource.indexOf('window.dacsPrintHeader ='),
    printSource.indexOf('\n/**', printSource.indexOf('window.dacsPrintHeader ='))), report);
  vm.runInContext(`
    expFolders = [{id:'f',name:'Job',totalBudget:5000}];
    expProjects = [{id:'p',folderId:'f',month:'September',year:2026,monthlyBudget:1000},
      {id:'cover',folderId:'f',month:'September',year:2026,monthlyBudget:999,fundingType:'president'}];
    _pcAllocationMap = {p:{directPct:70,indirectPct:20,targetMarginPct:10}};
    _ovAllExpenses = [
      {projectId:'p',amount:100}, {projectId:'p',amount:20,coverExpense:true}, {projectId:'cover',amount:30}];
    _ovAllPayroll = [
      {projectId:'p',totalSalary:50,laborType:'direct'},
      {projectId:'p',totalSalary:5,laborType:'liability',liabilityFor:'direct'},
      {projectId:'p',totalSalary:20,laborType:'indirect'},
      {projectId:'p',totalSalary:2,laborType:'liability',liabilityFor:'indirect'},
      {projectId:'cover',totalSalary:25,laborType:'direct'}];
    _rptOvhdRows = [{folderId:'f',billingPeriodId:'p',amount:8}, {folderId:'f',amount:9},
      {folderId:'f',amount:777,scope:'company'}, {folderId:'f',amount:888,deletedAt:'deleted'}];
    _rptState = {folderId:'f',period:'annual',year:2026,allExpenses:_ovAllExpenses,allPayroll:_ovAllPayroll};
  `, report);
  const model = report._pcDashboardReport().model;
  test('report materials retain period and flagged cover costs', () => eq(model.totals.mats, 150));
  test('report labor retains cover pay and direct statutory burden', () => eq(model.totals.labor, 80));
  test('report overhead includes indirect burden and unallocated job costs once', () => eq(model.totals.overhead, 39));
  test('report Spent excludes company G&A, deleted rows and reserve', () => eq(model.totals.totalSpent, 269));
  test('report Allocated excludes cover budget and Remaining uses allocated funds', () => {
    eq(model.totals.budget, 1000); eq(model.totals.remaining, 731);
  });
  test('report Cover stays a subset of normal cost buckets', () => eq(model.totals.cover, 75));
  test('report KPI renders cover disclosure with the actual remaining funds', () => {
    report._rptRenderKPIs(model);
    ok(elements.rptKpiRow.innerHTML.includes('₱731.00'), 'Funds Available must be allocated minus spent');
    ok(elements.rptKpiRow.innerHTML.includes('included above'), 'Cover must be identified as included');
  });
  for (const [name, arg, spent, remaining] of [
    ['printFullBillingSummary','f','269.00','731.00'],
    ['printBillingSummaryReceipt','p','205.00','795.00'],
    ['printReportsDashboard',null,'269.00','731.00']
  ]) {
    test(name + ' prints actual Spent and allocated-minus-Spent balance', () => {
      report[name](arg);
      const actual = printed.match(/<caption>Actual Costs<\/caption>[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/)[1];
      ok(actual.includes('₱' + spent), 'incorrect Spent');
      ok(actual.includes('₱' + remaining), 'incorrect Funds Available');
      ok(!actual.includes('4,731'), 'contract-minus-spent is not available cash');
    });
  }
  test('P. report totals are unchanged when the same rows come from a purchase', () => {
    vm.runInContext(`_ovAllExpenses.forEach((e, i) => { e.purchaseLineId = 'L' + i; if (e.coverExpense) e.purchaseChargeId = 'C'; });
                     _rptState.allExpenses = _ovAllExpenses;`, report);
    const m2 = report._pcDashboardReport().model;
    eq(m2.totals.mats, 150); eq(m2.totals.totalSpent, 269); eq(m2.totals.cover, 75); eq(m2.totals.remaining, 731);
  });
  // A purchase on a project with NO billing period (0096): one ₱40 Cover row
  // tied to the project. Every Spent site must count it once, inside Cover.
  test('P. a no-period purchase row counts once in the report: Material, Spent, Cover', () => {
    vm.runInContext(`_ovAllExpenses.push({folderId:'f',amount:40,coverExpense:true,purchaseLineId:'LNP',dateTime:'2026-09-15T08:00'});
                     _rptState.allExpenses = _ovAllExpenses;`, report);
    const m3 = report._pcDashboardReport().model;
    eq(m3.totals.mats, 190); eq(m3.totals.totalSpent, 309); eq(m3.totals.cover, 115); eq(m3.totals.remaining, 691);
    eq(m3.totals.noPeriodMaterial, 40);
    report._rptRenderKPIs(m3);
    ok(elements.rptKpiRow.innerHTML.includes('₱691.00'), 'KPI Funds Available must include the no-period row');
  });
  for (const [name, arg, spent, remaining] of [
    ['printFullBillingSummary','f','309.00','691.00'],
    ['printBillingSummaryReceipt','p','205.00','795.00'],
    ['printReportsDashboard',null,'309.00','691.00']
  ]) {
    test('P. ' + name + ' counts the no-period row exactly where it belongs', () => {
      report[name](arg);
      const actual = printed.match(/<caption>Actual Costs<\/caption>[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/)[1];
      ok(actual.includes('₱' + spent), 'incorrect Spent');
      ok(actual.includes('₱' + remaining), 'incorrect Funds Available');
      ok(name === 'printBillingSummaryReceipt' ? !printed.includes('No billing period') : printed.includes('No billing period'),
         'the no-period line belongs on the project summaries, never on one period\'s receipt');
    });
  }
}

// == P. PURCHASES (0096) ARE ORDINARY EXPENSE ROWS ======================
// WorkMate Stage 2A-1: a purchase is charged by writing ordinary `expenses`
// rows (spec §3.2), linked back by purchaseLineId / purchaseChargeId, Cover
// rows flagged coverExpense. Every site that totals Spent or Cover must read
// them EXACTLY like any other expense row — the link fields may never change
// a total, and the funding decision lives only on the server (pur_record).
// A project with NO billing period gets a Cover row tied to the project
// itself (folderId, no projectId): it counts once, inside Cover.
console.log('\nP. Purchases are ordinary expense rows');
{
  const folder = { id: 'f1', totalBudget: 1000000 };
  const months = [
    { id: 'm1', monthlyBudget: 7000, fundingType: 'progress' },
    { id: 'm2', monthlyBudget: 0,    fundingType: 'president' }
  ];
  // The §3.3 example as the server writes it: 3,000 + 4,000 + 1,000 Cover.
  const plain = [
    { projectId: 'm1', amount: 3000, docs: {} },
    { projectId: 'm1', amount: 4000, docs: {} },
    { projectId: 'm2', amount: 1000, docs: {}, coverExpense: true }
  ];
  const linked = plain.map((r, i) => ({ ...r, purchaseLineId: 'L1', ...(i === 2 ? { purchaseChargeId: 'C1' } : {}) }));
  const a = portal.buildProject(folder, months, [], plain, []);
  const b = portal.buildProject(folder, months, [], linked, []);
  test('Project Control: purchase links change no total', () => {
    eq(b.material, a.material); eq(b.spent, a.spent); eq(b.coverCost, a.coverCost);
  });
  test('Project Control: the purchase counts once, Cover inside it', () => {
    eq(b.spent, 8000); eq(b.coverCost, 1000);
  });
  test('Project Control: a no-period Cover row counts once in Material, Spent and Cover', () => {
    const c = portal.buildProject(folder, months, [], linked.concat([{ folderId: 'f1', amount: 500, docs: {}, coverExpense: true, purchaseLineId: 'L2' }]), []);
    eq(c.material, 8500); eq(c.spent, 8500); eq(c.coverCost, 1500);
  });
  test('Add expense decides no funding in the browser (pur_record does)', () => {
    const add = expensesSrc.slice(expensesSrc.indexOf('async function handleAddExpense('), expensesSrc.indexOf('\nasync function deleteExpense('));
    // Stage 4 (R121): the request goes through the client bound to the account
    // that pressed Save — calls.record, which is pur_record.
    const at = expensesSrc.indexOf('async function _expBoundCalls(');
    const bound = at === -1 ? '' : expensesSrc.slice(at, expensesSrc.indexOf('\n}\n', at));
    ok(/record: calls\.record/.test(add) && bound.includes("record: (args) => c.rpc('pur_record', args)"), 'Add expense must record through pur_record');
    ok(!/sortedSources|\.remain\b|coverExpense/.test(add), 'Add expense still splits or picks Cover itself');
  });
}

// == X. STOCK COST MOVES (0105) ARE ORDINARY EXPENSE ROWS ================
// WorkMate Stage 2C: when the main owner approves a stock cost move, the
// server writes ordinary `expenses` rows tied to it (stkCostMoveId) — the
// receiving project funded like a purchase, the giving project NEGATIVE rows
// on every billing period / Cover group that carried the lot's cost, in
// proportion. Every Spent / Cover site must read them exactly like any other
// row: the link may never change a total, a negative row is never dropped,
// and company stock (no project) is never anyone's Spent. Only staff lose a
// cost move's amount on screen (_hideStockCost) — never a total that is Spent.
console.log('\nX. Stock cost moves are ordinary expense rows');
{
  const folder = { id: 'f1', totalBudget: 1000000 };
  const months = [
    { id: 'm1', monthlyBudget: 7000, fundingType: 'progress' },
    { id: 'm2', monthlyBudget: 0,    fundingType: 'president' }
  ];
  // A ₱1,500 line: ₱1,000 on the period, ₱500 Cover. Half its goods moved to
  // another project — ₱750 off, in proportion: ₱500 period, ₱250 Cover.
  const line = [
    { projectId: 'm1', amount: 1000, docs: {}, purchaseLineId: 'L1' },
    { projectId: 'm2', amount: 500,  docs: {}, coverExpense: true, purchaseLineId: 'L1' }
  ];
  const out = [
    { projectId: 'm1', amount: -500, docs: {}, stkCostMoveId: 'K1' },
    { projectId: 'm2', amount: -250, docs: {}, coverExpense: true, stkCostMoveId: 'K1' }
  ];
  const giving = portal.buildProject(folder, months, [], line.concat(out), []);
  test('the giving project: Material and Spent drop by the value moved; Cover stays inside it', () => {
    eq(giving.material, 750); eq(giving.spent, 750); eq(giving.coverCost, 250);
  });
  const unlinked = portal.buildProject(folder, months, [], line.concat(out.map(r => ({ ...r, stkCostMoveId: undefined }))), []);
  test('the cost-move link changes no total', () => {
    eq(giving.material, unlinked.material); eq(giving.spent, unlinked.spent); eq(giving.coverCost, unlinked.coverCost);
  });
  const receiving = portal.buildProject({ id: 'f2', totalBudget: 1000000 }, [{ id: 'n1', monthlyBudget: 600, fundingType: 'progress' }], [],
    [{ projectId: 'n1', amount: 600, docs: {}, stkCostMoveId: 'K1' }, { folderId: 'f2', amount: 150, docs: {}, coverExpense: true, stkCostMoveId: 'K1' }], []);
  test('the receiving project: counted like a purchase, its no-period Cover row inside Cover', () => {
    eq(receiving.material, 750); eq(receiving.spent, 750); eq(receiving.coverCost, 150);
  });
  test('the line still adds up: giving + receiving = what was bought', () => {
    eq(giving.spent + receiving.spent, 1500);
  });
  test('the browser never filters, funds or totals cost moves itself (display only)', () => {
    const uses = portalSrc.split('\n').filter(l => l.includes('stkCostMoveId'));
    ok(uses.length === 2, 'portal-app uses stkCostMoveId in ' + uses.length + ' lines');
    ok(uses.some(l => /^const _hideStockCost = \(m\) => _staff\(\) && /.test(l)), 'the staff-only hiding');
    ok(uses.some(l => /^\s+stkCostMoveId: d\.stkCostMoveId \|\| null,$/.test(l)), 'the mapped link');
    for (const name of ['buildProject', '_projSpent', '_projEarned', '_projMargin', '_recognisedProfit']) {
      const i = portalSrc.indexOf('function ' + name + '(');
      ok(i !== -1, name + ' not found');
      ok(!/_shownAmount|_hideStockCost|stkCostMoveId/.test(portalSrc.slice(i, portalSrc.indexOf('\n}\n', i))), name + ' reads a display helper');
    }
    const add = expensesSrc.slice(expensesSrc.indexOf('async function handleAddExpense('), expensesSrc.indexOf('\nasync function deleteExpense('));
    ok(!/stkCostMoveId|stk_cost/.test(add), 'Add expense never writes a cost move');
  });
}

// == J. OUT SOURCE IS NOT A FOURTH BUCKET (migration 0057) ==========
// Project Control Out Source contracts are VENDOR subcontracts living in the
// SAME `labor_contracts` table as in-house labor, split only by `category`.
// They are drawn down by the SAME payroll rows, so their pesos stay inside the
// Labor bucket:
//
//     Labor = direct + (liability - liabilityIndirect)      <- unchanged
//
// The in-house / Out Source split shown in the Worker Tracker is a READING AID,
// derived at render time from each payment's contract. It must never become a
// fourth bucket in Spent, and must never be stamped on the payroll row (that
// would need a backfill and would freeze history against later recategorising).
{
  test('Out Source contracts are split by `category`, not a separate table', () =>
    ok(expensesSrc.indexOf("c.category === 'outsource'") !== -1,
       'the category discriminator is gone - outsource and labor contracts have been split apart'));

  test('the contract array stays MIXED so id lookups still resolve either kind', () =>
    ok(expensesSrc.indexOf('function lcListByCategory(cat)') !== -1,
       'lcListByCategory is gone; if expLaborContracts were filtered at the source, every .find(x => x.id === id) breaks for one kind'));

  test('Out Source draws down through payroll, exactly like a labor contract', () =>
    ok(/function lcPaid\(contractId, excludeRowId\)[\s\S]{0,400}expPayroll/.test(expensesSrc),
       'lcPaid no longer sums payroll - the outsource drawdown path has been rerouted'));

  test('the in-house / Out Source split is DERIVED, not a stored payroll field', () =>
    ok(portalSrc.indexOf('const _osIds = new Set((contracts || []).filter(_isOutsourceC)') !== -1,
       'the derived split is gone; if it became a payroll column it needs a migration and a backfill'));

  test('the derived split reads the CONTRACT, never a flag on the payroll row', () =>
    ok(portalSrc.indexOf('p.contractId && _osIds.has(p.contractId)') !== -1,
       'the split stopped resolving through the contract - a stamped payroll flag freezes history'));

  // Superseded 2026-09-05. A vendor DOES sign an agreement now — its own Out
  // Source subcontract, never the employee policy manual. What must stay true
  // is that the two are different documents kept in different places: the same
  // storage folder would file a supplier's subcontract as an employee record.
  test('a vendor signs the OUT SOURCE agreement, never the worker manual', () => {
    ok(expensesSrc.indexOf("doc: 'outsourceAgreement'") !== -1,
       'the Out Source template is gone — vendors would fall back to the employee manual');
    ok(expensesSrc.indexOf("doc: 'workerAgreement'") !== -1,
       'the worker template doc id changed — every agreement already saved reads from it');
    ok(expensesSrc.indexOf('vendors sign no Worker Agreement') === -1,
       'the old suppress-the-agreement branch is back; vendors can no longer attach a signed copy');
  });

  test('the two agreements are stored APART, never in one folder', () => {
    const cfg = slice(expensesSrc, 'const LC_AGR_TPL = {', '};', 'js/expenses-module.js');
    ['workerAgreementGlobal', 'outsourceAgreementGlobal', 'workerAgreements', 'outsourceAgreements']
      .forEach((f) => ok(cfg.indexOf("'" + f + "'") !== -1, 'storage folder ' + f + ' is gone'));
    // The save path must read the folder off the CATEGORY, not hardcode one.
    ok(expensesSrc.indexOf("storage.ref(agrCfg.contracts + '/'") !== -1,
       'the signed-PDF upload hardcodes a folder again — vendor and worker copies would share one');
  });

  test('a vendor contract never carries a trade', () =>
    ok(expensesSrc.indexOf("const trade = isOutsource ? ''") !== -1,
       'Out Source contracts are writing a trade again - that is a worker field'));
}

// == K. ONE WORK AGREEMENT PER WORKER ==============================
// A worker hired for several capped jobs signs ONE pakyaw contract, not one
// sheet per job: the form's "SAKLAW NG TRABAHO / SCOPE OF WORK" lists every
// job and "NAPAGKASUNDUANG HALAGA / AGREED CONTRACT AMOUNT" is the SUM of
// their caps. This is a PRINTING rule, not a money rule — each job still draws
// down its own cap, and nothing here may ever add a peso to Spent.
//
// Two grouping rules are load-bearing, and are what these tests fence:
//   * the sheet covers exactly the jobs the WORKER CARD shows — trimmed name,
//     case-SENSITIVE — so a job typed "francis febra" stays its own card and is
//     never swept into someone else's contract amount;
//   * Project Control's contract array is MIXED across categories, so a VENDOR
//     subcontract must never land on a worker's agreement.
{
  const pcFixtures = [
    { id: 'a1', folderId: 'f1', workerName: 'Francis Febra',  scope: 'Architectural/Interior Finishing Works', agreedAmount: 50000, payType: 'pakyaw' },
    { id: 'b2', folderId: 'f1', workerName: 'Francis Febra ', scope: 'Carpentry Works', agreedAmount: 35000, payType: 'pakyaw' },
    { id: 'c3', folderId: 'f1', workerName: 'Francis Febra',  scope: 'Civil Works',     agreedAmount: 40000, payType: 'pakyaw' },
    { id: 'd4', folderId: 'f1', workerName: 'Francis Febra',  scope: 'Owner Supply',    agreedAmount: 30000, payType: 'pakyaw' },
    { id: 'e5', folderId: 'f1', workerName: 'Francis Febra',  scope: 'Plumbing Works',  agreedAmount: 45000, payType: 'pakyaw' },
    // Same NAME, vendor side of the same table — must never join the sheet.
    { id: 'v6', folderId: 'f1', workerName: 'Francis Febra',  scope: 'Windows supply & install', agreedAmount: 90000, category: 'outsource' },
    // Same person, different capitalisation: its own card, so its own sheet.
    { id: 'x7', folderId: 'f1', workerName: 'francis febra',  scope: 'Painting', agreedAmount: 12000, payType: 'pakyaw' },
    { id: 'n8', folderId: 'f1', workerName: '', scope: 'Nameless one', agreedAmount: 1000, payType: 'pakyaw' },
    { id: 'n9', folderId: 'f1', workerName: '', scope: 'Nameless two', agreedAmount: 2000, payType: 'pakyaw' },
  ];
  // Francis's payment history. b2 is the EARLIEST dated row (the downpayment);
  // the indirect row is older still and must be ignored; the undated row must
  // never win the slot just because '' sorts first.
  const pcPayroll = [
    { id: 'r3', contractId: 'c3', paymentDate: '2026-03-02', totalSalary: 40000, paymentMethod: 'cash' },
    { id: 'r1', contractId: 'a1', paymentDate: '2026-02-10', totalSalary: 50000, paymentMethod: 'gcash' },
    { id: 'r0', contractId: 'a1', paymentDate: '2026-01-01', totalSalary: 99999, laborType: 'indirect' },
    { id: 'rX', contractId: 'd4', paymentDate: '',           totalSalary: 12345, paymentMethod: 'cheque' },
  ];
  const pc = evalWith(
    slice(expensesSrc, 'function lcWorkerContracts(',
          '// Orientation date as it prints on the manual', 'js/expenses-module.js'),
    {
      lcIsOutsource: (c) => !!c && c.category === 'outsource',
      // The LIVE lumpsum helper (migration 0062), not a stub: the scope line
      // expands a lumpsum contract into its works, so the sheet must be built
      // with the same code the screen uses.
      lcWorksList: pakyaw([]).lcWorksList,
      lcOrientationDateLabel: () => 'September 4, 2026',
      expFolders: [{ id: 'f1', name: 'Los Churreros', code: 'LC-01' }],
      expLaborContracts: pcFixtures,
      // Page 4's UNANG BAYAD block reads real payroll rows. Deliberately out of
      // order, and one INDIRECT row that must never count as a payment.
      expPayroll: pcPayroll,
      lcDrawsDown: (p) => !(p.laborType === 'indirect' || (p.laborType === 'liability' && p.liabilityFor === 'indirect')),
    },
    ['lcWorkerContracts', 'lcWorkerAgreementDetails', 'lcFirstPayment']);
  const FF = pcFixtures[2];                                   // opened from job 3 of 5

  test('PC: one sheet covers every LABOR job the worker holds', () =>
    eq(pc.lcWorkerContracts(FF).length, 5, 'jobs on the sheet'));

  test('PC: AGREED CONTRACT AMOUNT is the SUM of the caps, never one job', () =>
    eq(pc.lcWorkerAgreementDetails(pc.lcWorkerContracts(FF)).amount, '200,000.00', 'combined amount'));

  test('PC: SCOPE OF WORK lists every job, numbered', () =>
    eq(pc.lcWorkerAgreementDetails(pc.lcWorkerContracts(FF)).scope,
       '1) Architectural/Interior Finishing Works  2) Carpentry Works  3) Civil Works  4) Owner Supply  5) Plumbing Works',
       'combined scope'));

  test('PC: a VENDOR subcontract never lands on a worker agreement', () =>
    ok(!pc.lcWorkerContracts(FF).some((c) => c.category === 'outsource'),
       'an Out Source job leaked onto the worker sheet — the category filter is gone'));

  test('PC: a vendor sheet covers only vendor jobs', () => {
    const v = pc.lcWorkerContracts(pcFixtures[5]);
    eq(v.length, 1, 'vendor jobs');
    eq(v[0].id, 'v6', 'vendor job');
  });

  test('PC: a differently-CASED name stays its own worker, matching its card', () =>
    eq(pc.lcWorkerContracts(pcFixtures[6]).length, 1, 'lowercase-name jobs'));

  test('PC: nameless contracts share a card but NEVER share an agreement', () =>
    eq(pc.lcWorkerContracts(pcFixtures[7]).length, 1, 'nameless jobs on one sheet'));

  test('PC: a single job prints unnumbered, at its own amount', () => {
    const one = pc.lcWorkerAgreementDetails(pc.lcWorkerContracts(pcFixtures[6]));
    eq(one.scope, 'Painting', 'single scope');
    eq(one.amount, '12,000.00', 'single amount');
  });

  test('PC: pay type reads Mixed when the jobs disagree, never one job’s terms', () => {
    const cs = pc.lcWorkerContracts(FF);
    eq(pc.lcWorkerAgreementDetails(cs).payType, 'Pakyaw', 'all pakyaw');
    eq(pc.lcWorkerAgreementDetails(cs.concat([{ scope: 'z', agreedAmount: 0, payType: 'inhouse' }])).payType,
       'Mixed', 'mixed pay types');
  });

  const pmFixtures = [
    { id: 'a1', workerName: 'Francis Febra',  scope: 'Architectural/Interior Finishing Works', agreedAmount: 50000, payType: 'pakyaw' },
    { id: 'b2', workerName: 'Francis Febra ', scope: 'Carpentry Works', agreedAmount: 35000, payType: 'pakyaw' },
    { id: 'c3', workerName: 'Francis Febra',  scope: 'Civil Works',     agreedAmount: 40000, payType: 'pakyaw' },
    { id: 'd4', workerName: 'Francis Febra',  scope: 'Owner Supply',    agreedAmount: 30000, payType: 'pakyaw' },
    { id: 'e5', workerName: 'Francis Febra',  scope: 'Plumbing Works',  agreedAmount: 45000, payType: 'pakyaw' },
    { id: 'z9', workerName: 'Mark Frias',     scope: 'Masonry',         agreedAmount: 10000, payType: 'inhouse' },
  ];
  // The PM drawdown lives in weeklyBills.entries[], not payroll. Same story as
  // pcPayroll: out of order, with a MATERIALS line that is not a labor payment.
  const pmBills = [
    { weekEndingDate: '2026-03-02', entries: [{ type: 'labor', contractId: 'c3', amount: 40000 }] },
    { weekEndingDate: '2026-02-10', entries: [
        { type: 'materials', contractId: 'a1', amount: 99999 },
        { type: 'labor',     contractId: 'a1', amount: 50000 } ] },
    // A VENDOR subcontract is drawn down by 'both' (supply & install) lines, not
    // 'labor' ones. Deliberately dated EARLIER than every labor payment: if the
    // two pools ever crossed, this row would surface on a worker's sheet.
    { weekEndingDate: '2026-01-05', entries: [{ type: 'both', contractId: 'v1', amount: 25000 }] },
  ];
  // Same NAME as a worker on purpose — a supplier that shares a person's name
  // must not pull that person's jobs onto a vendor subcontract, or the reverse.
  const pmVendors = [
    { id: 'v1', workerName: 'Francis Febra', scope: 'Windows supply & install', agreedAmount: 120000, payType: 'pakyaw', category: 'outsource' },
    { id: 'v2', workerName: 'Francis Febra', scope: 'Aluminum works',           agreedAmount:  80000, payType: 'pakyaw', category: 'outsource' },
  ];
  const pm = evalWith(
    slice(pmSrc, 'function _pmWorkerContracts(', 'async function _pmOpenWorkerAgreement(', 'js/pm-admin.js'),
    { _pmActiveProject: { id: 'p1', projectName: 'Los Churreros' }, _pmLaborContracts: pmFixtures,
      _pmWeekBills: pmBills,
      // The PM twin of lcIsOutsource, stubbed the same way PC's is.
      _pmIsOutsource: (c) => !!c && c.category === 'outsource',
      _pmOutsourceContracts: pmVendors },
    ['_pmWorkerContracts', '_pmWorkerAgreementDetails', '_pmFirstPayment']);
  const PMFF = pmFixtures[2];

  test('PM: one sheet covers every job the worker holds on the project', () =>
    eq(pm._pmWorkerContracts(PMFF).length, 5, 'jobs on the sheet'));

  test('PM: AGREED CONTRACT AMOUNT is the SUM of the caps', () =>
    eq(pm._pmWorkerAgreementDetails(pm._pmWorkerContracts(PMFF)).amount, '200,000.00', 'combined amount'));

  test('PM: SCOPE OF WORK lists every job, numbered', () =>
    eq(pm._pmWorkerAgreementDetails(pm._pmWorkerContracts(PMFF)).scope,
       '1) Architectural/Interior Finishing Works  2) Carpentry Works  3) Civil Works  4) Owner Supply  5) Plumbing Works',
       'combined scope'));

  test('PM: another worker keeps their own sheet', () =>
    eq(pm._pmWorkerContracts(pmFixtures[5]).length, 1, 'Mark’s jobs'));

  test('PM and PC agree on the same worker’s combined amount', () =>
    eq(pm._pmWorkerAgreementDetails(pm._pmWorkerContracts(PMFF)).amount,
       pc.lcWorkerAgreementDetails(pc.lcWorkerContracts(FF)).amount,
       'the two modules disagree about what the worker agreed to'));

  test('the sheet prints agreed CAPS — it never TOTALS what was paid', () => {
    // The sheet may state ONE recorded payment as a fact (page 4's UNANG BAYAD
    // block, added 2026-09-05 — see the downpayment tests below). What it must
    // never do is TOTAL payments: a paid-to-date figure on this sheet would be
    // restating Spent on a document that is not part of the money model. The
    // two summing helpers are therefore still banned by name.
    ok(slice(expensesSrc, 'function lcWorkerAgreementDetails(', '\n}\n', 'js/expenses-module.js')
        .indexOf('lcPaid') === -1, 'the PC sheet is totalling payments — it prints agreed caps only');
    ok(slice(pmSrc, 'function _pmWorkerAgreementDetails(', '\n}\n', 'js/pm-admin.js')
        .indexOf('_pmContractPaid') === -1, 'the PM sheet is totalling payments — it prints agreed caps only');
  });

  // ── Page 4: "10% DOWNPAYMENT — UNANG BAYAD" ───────────────────────
  // Owner's call (2026-09-05): the worker's FIRST recorded payment IS the
  // downpayment, whatever it is. The heading's "10%" is fixed text in the
  // uploaded PDF, so the block can state a figure that is not 10% of the cap —
  // accepted deliberately, and fenced here so nobody "fixes" it back later.
  test('PC: the UNANG BAYAD block states the EARLIEST payment, not the biggest', () => {
    const d = pc.lcWorkerAgreementDetails(pc.lcWorkerContracts(FF));
    eq(d.dpAmount, '50,000.00', 'downpayment amount');
    eq(d.dpDate,   'February 10, 2026', 'downpayment date');
    eq(d.dpMode,   'GCash', 'downpayment mode');
  });

  test('PC: INDIRECT pay is overhead — it can never be the downpayment', () => {
    // The indirect row is dated January, a month before the real first payment.
    // If it ever won the slot the manual would state 99,999 as what the worker
    // was paid, and overhead would have leaked onto a labor contract.
    ok(pc.lcWorkerAgreementDetails(pc.lcWorkerContracts(FF)).dpAmount !== '99,999.00',
       'an indirect (overhead) row was printed as the worker downpayment');
  });

  test('PC: an UNDATED payment never wins the slot over a dated one', () =>
    ok(pc.lcWorkerAgreementDetails(pc.lcWorkerContracts(FF)).dpAmount !== '12,345.00',
       'a dateless row sorted first and was printed as the downpayment'));

  test('PC: the block states the WHOLE payment when it was split across jobs', () => {
    // Legs of ONE payment share a splitGroup and are re-added, so the manual
    // states the payment (30,000) rather than one job's leg of it (10,000).
    // The later, separate payment must NOT be swept in.
    const legs = [
      { id: 'g1', contractId: 'a1', paymentDate: '2026-02-01', totalSalary: 10000, splitGroup: 'g', paymentMethod: 'cash' },
      { id: 'g2', contractId: 'b2', paymentDate: '2026-02-01', totalSalary: 10000, splitGroup: 'g' },
      { id: 'g3', contractId: 'c3', paymentDate: '2026-02-01', totalSalary: 10000, splitGroup: 'g' },
      { id: 'g4', contractId: 'a1', paymentDate: '2026-05-01', totalSalary: 77000 },
    ];
    const split = evalWith(
      slice(expensesSrc, 'function lcWorkerContracts(',
            '// Orientation date as it prints on the manual', 'js/expenses-module.js'),
      { lcIsOutsource: (c) => !!c && c.category === 'outsource',
        lcWorksList: pakyaw([]).lcWorksList,
        lcOrientationDateLabel: () => 'September 4, 2026',
        expFolders: [], expLaborContracts: pcFixtures,
        expPayroll: legs, lcDrawsDown: (p) => !(p.laborType === 'indirect' || (p.laborType === 'liability' && p.liabilityFor === 'indirect')) },
      ['lcFirstPayment']);
    eq(split.lcFirstPayment([{ id: 'a1' }, { id: 'b2' }, { id: 'c3' }]).amount,
       '30,000.00', 'a split payment must print as ONE payment, not one leg');
  });

  test('PC: a worker with NO payments prints a BLANK block, never a zero', () => {
    // A printed "0.00" on a contract reads as an agreed figure. Nothing paid
    // yet must leave the line empty for the hand-filled copy.
    const none = pc.lcWorkerAgreementDetails(pc.lcWorkerContracts(pcFixtures[6]));
    eq(none.dpAmount, '', 'unpaid worker downpayment amount');
    eq(none.dpDate,   '', 'unpaid worker downpayment date');
    eq(none.dpMode,   '', 'unpaid worker downpayment mode');
  });

  test('PC: the downpayment is a FACT about one payment, not 10% of the cap', () => {
    // 200,000 of caps; ten percent would be 20,000. The block states 50,000
    // because that is what was actually paid first. This is the owner's call.
    const d = pc.lcWorkerAgreementDetails(pc.lcWorkerContracts(FF));
    eq(d.amount, '200,000.00', 'agreed total');
    ok(d.dpAmount !== '20,000.00', 'the block computed 10% instead of stating the real first payment');
  });

  test('PM: the same rule, read from the weekly bills instead of payroll', () => {
    const d = pm._pmWorkerAgreementDetails(pm._pmWorkerContracts(PMFF));
    eq(d.dpAmount, '50,000.00', 'PM downpayment amount');
    eq(d.dpDate,   'February 10, 2026', 'PM downpayment date');
  });

  test('PM: a MATERIALS line is not a labor payment', () =>
    ok(pm._pmWorkerAgreementDetails(pm._pmWorkerContracts(PMFF)).dpAmount !== '99,999.00',
       'a materials line was printed as the worker downpayment'));

  test('PM and PC state the SAME first payment for the same worker', () =>
    eq(pm._pmWorkerAgreementDetails(pm._pmWorkerContracts(PMFF)).dpAmount,
       pc.lcWorkerAgreementDetails(pc.lcWorkerContracts(FF)).dpAmount,
       'the two modules disagree about the worker downpayment'));

  test('PM states no MODE — a weekly-bill entry has no payment method', () =>
    eq(pm._pmWorkerAgreementDetails(pm._pmWorkerContracts(PMFF)).dpMode, '',
       'PM invented a payment mode it has no column for'));

  test('the stamper actually fills the three page-4 boxes', () => {
    // The details are useless if _dacsFillWorkerForm never writes them; this is
    // the leg that gets forgotten (see CLAUDE.md §Finishing a change).
    const f = slice(read('js/print-utils.js'), 'function _dacsFillWorkerForm(', '\n}\n', 'js/print-utils.js');
    ['dpAmount', 'dpDate', 'dpMode'].forEach((k) =>
      ok(f.indexOf('d.' + k) !== -1, 'the stamper never writes ' + k + ' onto the form'));
  });

  // ── The REAL AcroForm, pinned ─────────────────────────────────────
  // Read out of assets/Worker-Agreement.pdf and assets/Outsource-Agreement.pdf
  // on 2026-09-05 — both carry the SAME 41 fields. The PDFs themselves are
  // gitignored (binary), so the names live here: this is what the stamper is
  // actually aiming at, and a template revision that renames a field should
  // break a test rather than silently print a blank line.
  const PDF_FIELDS = [
    'ack_date', 'ack_employee_name', 'ack_orientation_date', 'ack_position_trade',
    'ack_printed_name', 'ack_project_branch', 'contract_amount', 'contract_ref_no',
    'cover_effective_date', 'cover_project',
    'downpayment_amount', 'downpayment_date', 'downpayment_mode',
    'grace_period_minutes', 'official_tools',
    'p03_date', 'p03_printed_name', 'p04_date', 'p04_printed_name',
    'p05_date', 'p05_printed_name', 'p06_date', 'p06_printed_name',
    'p07_date', 'p07_printed_name', 'p08_date', 'p08_printed_name',
    'p09_date', 'p09_printed_name', 'p10_date', 'p10_printed_name',
    'p11_date', 'p11_printed_name', 'p12_date', 'p12_printed_name',
    'pay_type', 'project', 'scope_of_work_1', 'scope_of_work_2', 'scope_of_work_3', 'worker'
  ];
  const stamperSrc = slice(read('js/print-utils.js'), 'function _dacsFillWorkerForm(', '\n}\n', 'js/print-utils.js');

  test('the page-4 field names match the REAL form, not a guess', () =>
    ['downpayment_amount', 'downpayment_date', 'downpayment_mode'].forEach((n) => {
      ok(PDF_FIELDS.indexOf(n) !== -1, n + ' is not a field on the real PDF');
      ok(stamperSrc.indexOf("'" + n + "'") !== -1, 'the stamper stopped naming ' + n);
    }));

  test('the cover page is filled — project and effective date', () =>
    ['cover_project', 'cover_effective_date'].forEach((n) =>
      ok(stamperSrc.indexOf("set('" + n + "'") !== -1, 'the cover field ' + n + ' is blank again')));

  test('every PETSA over a signature line gets today’s date', () => {
    // Owner's call (2026-09-05), reversing the older hand-dating rule. The
    // regex is pulled from the source and run against the REAL field list, so
    // this checks what the stamper does — not that a comment still says so.
    const m = stamperSrc.match(/names\.forEach\(n => \{ if \((\/[^/]+\/i?)\.test\(n\)\) set\(n, d\.printDate\)/);
    ok(m, 'the signature-date fill is gone — every PETSA would print blank again');
    const re = new RegExp(m[1].replace(/^\//, '').replace(/\/i?$/, ''), 'i');
    const hit = PDF_FIELDS.filter((n) => re.test(n)).sort();
    const want = ['ack_date', 'p03_date', 'p04_date', 'p05_date', 'p06_date', 'p07_date',
                  'p08_date', 'p09_date', 'p10_date', 'p11_date', 'p12_date'].sort();
    eq(hit.join(','), want.join(','), 'the signature-date regex covers the wrong fields');
  });

  test('the date sweep never swallows a field that is not a signature date', () => {
    // ack_orientation_date is contract data (when orientation happened) and
    // downpayment_date is a recorded payment. Neither may be overwritten with
    // today just because its name ends in _date.
    const m = stamperSrc.match(/names\.forEach\(n => \{ if \((\/[^/]+\/i?)\.test\(n\)\) set\(n, d\.printDate\)/);
    const re = new RegExp(m[1].replace(/^\//, '').replace(/\/i?$/, ''), 'i');
    ['ack_orientation_date', 'downpayment_date'].forEach((n) =>
      ok(!re.test(n), n + ' is being overwritten with today’s date'));
  });

  test('both modules supply printDate, or every date line prints blank', () => {
    ok(slice(expensesSrc, 'function lcWorkerAgreementDetails(', '\n}\n', 'js/expenses-module.js')
        .indexOf('printDate') !== -1, 'PC stopped supplying printDate');
    ok(slice(pmSrc, 'function _pmWorkerAgreementDetails(', '\n}\n', 'js/pm-admin.js')
        .indexOf('printDate') !== -1, 'PM stopped supplying printDate');
  });

  test('printDate is built from LOCAL parts, never toISOString', () => {
    // PH is UTC+8: a morning print built from toISOString would date the whole
    // manual to yesterday (CLAUDE.md §Dates).
    // Comments stripped first: both functions carry a "never toISOString()"
    // warning, and matching that would make the test pass on the warning.
    const code = (s) => s.split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n');
    [['js/expenses-module.js', expensesSrc, 'function lcWorkerAgreementDetails('],
     ['js/pm-admin.js', pmSrc, 'function _pmWorkerAgreementDetails(']].forEach(([f, src, marker]) =>
      ok(code(slice(src, marker, '\n}\n', f)).indexOf('toISOString') === -1,
         f + ' builds a printed date from toISOString — it will roll back a day'));
  });

  // ── Out Source gets its OWN agreement (owner's call, 2026-09-05) ───
  // A vendor is a company that was hired, not an employee who was inducted, so
  // it signs a subcontract rather than the employee policy manual. The rule
  // that matters here: the two kinds never share a SHEET, whatever they share
  // in the database.
  test('PM: a vendor sheet covers only that vendor’s jobs', () => {
    const v = pm._pmWorkerContracts(pmVendors[0]);
    eq(v.length, 2, 'vendor jobs on the sheet');
    ok(v.every((c) => c.category === 'outsource'),
       'a labor job leaked onto a vendor subcontract — the category filter is gone');
  });

  test('PM: a same-named WORKER never pulls the vendor’s jobs, or the reverse', () => {
    // Both fixtures are called "Francis Febra" on purpose. Project Control has
    // fenced this since migration 0057; PM had no such filter until now.
    eq(pm._pmWorkerContracts(PMFF).length, 5, 'the worker still sees only their own 5 jobs');
    ok(pm._pmWorkerContracts(PMFF).every((c) => c.category !== 'outsource'),
       'a vendor subcontract leaked onto the worker sheet');
  });

  test('PM: the sheet says which kind it is', () => {
    ok(pm._pmWorkerAgreementDetails(pm._pmWorkerContracts(pmVendors[0])).isOutsource,
       'a vendor sheet does not know it is a vendor sheet');
    ok(!pm._pmWorkerAgreementDetails(pm._pmWorkerContracts(PMFF)).isOutsource,
       'a worker sheet is claiming to be a vendor subcontract');
  });

  test('PM: a vendor is paid by SUPPLY & INSTALL lines, not labor lines', () => {
    // 'both' is the Out Source drawdown type (the same one _pmOcPaid sums).
    // Reading 'labor' here would print a blank block for every vendor.
    const d = pm._pmWorkerAgreementDetails(pm._pmWorkerContracts(pmVendors[0]));
    eq(d.dpAmount, '25,000.00', 'vendor downpayment amount');
    eq(d.dpDate,   'January 5, 2026', 'vendor downpayment date');
  });

  test('PM: the vendor’s EARLIER payment never becomes the worker’s downpayment', () =>
    // The vendor row is dated a month before every labor payment. If the pools
    // crossed, the worker's block would state 25,000 instead of 50,000.
    eq(pm._pmWorkerAgreementDetails(pm._pmWorkerContracts(PMFF)).dpAmount, '50,000.00',
       'a vendor payment was printed as the worker downpayment'));

  test('PC: a vendor sheet knows it is one too', () =>
    ok(pc.lcWorkerAgreementDetails(pc.lcWorkerContracts(pcFixtures[5])).isOutsource,
       'the PC vendor sheet does not carry isOutsource'));

  test('both modules can reach the SAME two templates', () => {
    // PM has no template loader of its own; it borrows Project Control's. If
    // that export goes, PM silently falls back to "no agreement PDF" and the
    // two modules print different documents.
    ok(expensesSrc.indexOf('window.lcLoadAgrTemplate') !== -1,
       'the template loader is no longer exported — PM cannot read the templates');
    ok(pmSrc.indexOf('window.lcLoadAgrTemplate(') !== -1,
       'PM stopped reading the shared templates');
  });

  test('the PM agreement button no longer waits for an attached PDF', () =>
    // It used to render only when some job already carried a signed PDF, so a
    // brand-new contract had no way to print the sheet it needed signed.
    ok(pmSrc.indexOf("const agrJob  = isLabor ? cs.find(c => c.agreementPdfUrl") === -1,
       'the PM agreement button is gated on an attached PDF again'));

  // ── PM Out Source can attach a signed agreement (2026-09-05) ───────
  // The PM vendor modal had no upload at all — the vendor twin of the labor
  // block. This is pure wiring across two files, which is exactly the fan-out
  // CLAUDE.md warns about: an id that exists in one file and not the other
  // fails silently at runtime, with no import and no type checker to catch it.
  test('PM: every Out Source agreement element exists in BOTH files', () => {
    const html = read('admin.html');
    ['pmOcAgrPdfInput', 'pmOcAgrPdfLink', 'pmOcAgrPdfName', 'pmOcAgrPdfRemoveBtn', 'pmOcAgrWorkerName']
      .forEach((id) => {
        ok(html.indexOf('id="' + id + '"') !== -1, id + ' is missing from admin.html');
        ok(pmSrc.indexOf("'" + id + "'") !== -1, 'pm-admin.js never reads ' + id);
      });
  });

  test('PM: every Out Source agreement handler the markup calls is defined', () => {
    const html = read('admin.html');
    ['pmOcAgrPdfPick', 'pmOcAgrPdfRemove', 'pmOcAgrSyncVendorName'].forEach((fn) => {
      ok(html.indexOf(fn + '(') !== -1, 'admin.html never calls ' + fn);
      ok(pmSrc.indexOf('window.' + fn + ' =') !== -1, fn + ' is not defined — the button would throw');
    });
  });

  test('PM: a vendor’s signed PDF is stored APART from the workers’', () => {
    const save = slice(pmSrc, 'window.pmOcSave = async function(e) {', '\n};\n', 'js/pm-admin.js');
    ok(save.indexOf("storage.ref('outsourceAgreements/") !== -1,
       'the PM vendor upload does not use outsourceAgreements/ — a subcontract would be filed as an employee record');
    ok(save.indexOf("storage.ref('workerAgreements/") === -1,
       'the PM vendor upload writes into workerAgreements/');
  });

  test('PM: the vendor upload state is its OWN, never shared with labor', () =>
    // One shared _pmLcAgrFile would let a PDF picked in the vendor modal ride
    // into the next worker save — both modals can be built in one session.
    ok(pmSrc.indexOf('let _pmOcAgrFile = null') !== -1,
       'the PM vendor modal is sharing the labor modal’s picked-file state'));

  test('PM: opening the vendor modal always resets the picked PDF', () => {
    // Without this, a PDF picked, then cancelled, then a DIFFERENT vendor
    // opened, would silently attach to the wrong contract on save.
    ['window.pmOcOpenNew', 'window.pmOcOpenEdit'].forEach((fn) => {
      const body = slice(pmSrc, fn + ' = function(', '\n};\n', 'js/pm-admin.js');
      ok(body.indexOf('_pmOcAgrPopulate(') !== -1, fn + ' does not reset the agreement panel');
    });
  });

  test('PM: a plain vendor save never touches the agreement columns', () => {
    // Those columns arrived in migration 0036. Writing them unconditionally
    // would break every contract save on a database without it — the same
    // guard the labor twin has carried since.
    const save = slice(pmSrc, 'window.pmOcSave = async function(e) {', '\n};\n', 'js/pm-admin.js');
    ok(save.indexOf('let agrFields = null;') !== -1 && save.indexOf('if (agrFields) Object.assign(upd,') !== -1,
       'the vendor save writes agreement columns unconditionally');
  });
}


// == L. ONE PAYMENT, SEVERAL JOBS — THE SPLIT ======================
// A day's labor pay often covers several of a worker's capped jobs at once.
// Ticking more than one splits the amount pro-rata by what each job still
// owes, and each leg is saved as its own row/entry, because the drawdown sums
// by contractId — one row could only ever credit one job.
//
// The invariant that matters for the money model: THE LEGS RE-ADD TO THE
// AMOUNT ENTERED. If they did not, splitting a payment would quietly change
// Spent. Project Control (lcAllocateAcrossContracts) and Project Management
// (_pmAllocateAcrossContracts) must agree — the same payment split in the two
// modules has to land the same way.
{
  const mkPC = (rows) => evalWith(
    slice(expensesSrc, 'function lcAllocateAcrossContracts(', '\n// Show the per-contract breakdown', 'js/expenses-module.js'),
    { expLaborContracts: rows, lcStats: (c) => ({ remaining: c.remaining }),
      // Daily jobs (migration 0063) are tagged alone; these fixtures are capped.
      lcIsDaily: (c) => !!c && c.payBasis === 'daily' },
    ['lcAllocateAcrossContracts']).lcAllocateAcrossContracts;
  const mkPM = (rows) => evalWith(
    slice(pmSrc, 'function _pmAllocateAcrossContracts(', '\n// What each ticked job will be charged', 'js/pm-admin.js'),
    { _pmLaborContracts: rows, _pmContractStats: (c) => ({ remaining: c.remaining }),
      // Daily jobs (migration 0063) are tagged alone; these fixtures are capped.
      _pmIsDaily: (c) => !!c && c.payBasis === 'daily' },
    ['_pmAllocateAcrossContracts'])._pmAllocateAcrossContracts;

  const rows = [
    { id: 'a', remaining: 50000 },
    { id: 'b', remaining: 30000 },
    { id: 'c', remaining: 20000 },
  ];
  const ids = ['a', 'b', 'c'];
  const sum = (legs) => legs.reduce((s, l) => s + l.amount, 0);

  test('split is pro-rata by what each job still owes', () => {
    const legs = mkPM(rows)(ids, 10000);
    eq(legs[0].amount, 5000, 'job a (50% of the remaining work)');
    eq(legs[1].amount, 3000, 'job b');
    eq(legs[2].amount, 2000, 'job c');
  });

  test('the legs re-add to the amount entered — Spent cannot drift', () => {
    [10000, 13000, 1, 7777.77, 99999.99].forEach((total) => {
      eq(sum(mkPM(rows)(ids, total)), total, 'PM legs for ' + total);
      eq(sum(mkPC(rows)(ids, total)), total, 'PC legs for ' + total);
    });
  });

  test('an awkward amount puts the rounding on the LAST leg, not nowhere', () => {
    const legs = mkPM(rows)(ids, 1);
    eq(legs.length, 3, 'legs');
    eq(sum(legs), 1, 'total');
    ok(legs.every((l) => l.amount >= 0), 'a leg went negative');
  });

  test('all jobs settled falls back to an EVEN split, never a dropped payment', () => {
    const settled = [{ id: 'a', remaining: 0 }, { id: 'b', remaining: 0 }];
    const legs = mkPM(settled)(['a', 'b'], 900);
    eq(legs.length, 2, 'legs');
    eq(sum(legs), 900, 'total');
    eq(legs[0].amount, 450, 'even leg');
  });

  test('an over-drawn job carries no NEGATIVE weight in the split', () => {
    // Weights are clamped at 0: a job already over its cap must not pull a
    // negative share and hand another job more than the payment.
    const over = [{ id: 'a', remaining: -5000 }, { id: 'b', remaining: 10000 }];
    const legs = mkPM(over)(['a', 'b'], 1000);
    eq(sum(legs), 1000, 'total');
    eq(legs[0].amount, 0, 'the over-drawn job takes nothing');
    eq(legs[1].amount, 1000, 'the open job takes it all');
  });

  test('a single tick is ONE leg for the whole amount', () => {
    const legs = mkPM(rows)(['b'], 4200);
    eq(legs.length, 1, 'legs');
    eq(legs[0].amount, 4200, 'amount');
    eq(legs[0].contractId, 'b', 'contract');
  });

  test('nothing ticked, or a zero amount, allocates nothing at all', () => {
    eq(mkPM(rows)([], 5000).length, 0, 'no ticks');
    eq(mkPM(rows)(ids, 0).length, 0, 'zero amount');
  });

  test('PM and PC split the same payment identically', () => {
    const a = mkPM(rows)(ids, 13000).map((l) => l.contractId + ':' + l.amount).join('|');
    const b = mkPC(rows)(ids, 13000).map((l) => l.contractId + ':' + l.amount).join('|');
    eq(a, b, 'the two modules disagree about how one payment splits');
  });

  test('a split leg is saved with its own contractId, never a shared row', () =>
    // The whole point of splitting into legs: _pmContractPaid sums entries by
    // contractId, so a single entry carrying several ids would credit nobody.
    ok(pmSrc.indexOf('contractId: leg.contractId') !== -1,
       'the split stopped stamping each leg with its own contract'));

  test('days are not repeated across split legs', () =>
    ok(pmSrc.indexOf('days: split ? 0 : days') !== -1,
       'a 3-way split is reporting 3x the days worked'));
}



// == M. LUMPSUM CONTRACTS (migration 0062) =========================
// A LUMPSUM contract is ONE capped agreement covering SEVERAL works: the works
// are text lines carried in `works`, and the whole list is paid from a single
// cap by a single payment stream. Francis Febra's five jobs at 200,000 become
// ONE contract at 200,000 that lists five works, so a 23,000 payment is tagged
// ONCE instead of being split five ways.
//
// MONEY: nothing moves. A lumpsum is still one capped contract drawn down by
// payroll rows, so
//
//     Labor = direct + (liability - liabilityIndirect)      <- unchanged
//
// and `works` carries NO pesos — it is a list of names. The invariant these
// tests fence: five jobs totalling 200,000 and one lumpsum of 200,000 must
// produce the IDENTICAL agreed / paid / remaining, or the shape of a contract
// would be changing the money.
//
// It is deliberately NOT a third `category`: a lumpsum is still a labor (or Out
// Source) contract, so every list filter, id lookup and drawdown path keeps
// working untouched. Non-empty `works` IS the discriminator — no second flag to
// drift out of sync.
console.log('\nM. Lumpsum contracts');
{
  const WORKS = ['Plumbing Works', 'Owner Supply', 'Architectural/Interior Finishing Works',
                 'Carpentry Works', 'Civil Works'];
  // The SAME 200,000 agreed with Francis, shaped two ways.
  const asFiveJobs = [
    { id: 'a1', folderId: 'f1', workerName: 'Francis Febra', scope: 'Plumbing Works',  agreedAmount: 45000, payType: 'pakyaw' },
    { id: 'a2', folderId: 'f1', workerName: 'Francis Febra', scope: 'Owner Supply',    agreedAmount: 30000, payType: 'pakyaw' },
    { id: 'a3', folderId: 'f1', workerName: 'Francis Febra', scope: 'Architectural/Interior Finishing Works', agreedAmount: 50000, payType: 'pakyaw' },
    { id: 'a4', folderId: 'f1', workerName: 'Francis Febra', scope: 'Carpentry Works', agreedAmount: 35000, payType: 'pakyaw' },
    { id: 'a5', folderId: 'f1', workerName: 'Francis Febra', scope: 'Civil Works',     agreedAmount: 40000, payType: 'pakyaw' },
  ];
  const asLumpsum = { id: 'L1', folderId: 'f1', workerName: 'Francis Febra',
                      scope: 'General Works Package', agreedAmount: 200000, payType: 'pakyaw',
                      works: WORKS.slice() };

  // 23,000 paid: five tagged rows on the old shape, ONE row on the lumpsum.
  const splitPay = [
    { id: 'p1', contractId: 'a1', totalSalary: 5175 },
    { id: 'p2', contractId: 'a2', totalSalary: 3450 },
    { id: 'p3', contractId: 'a3', totalSalary: 5750 },
    { id: 'p4', contractId: 'a4', totalSalary: 4025 },
    { id: 'p5', contractId: 'a5', totalSalary: 4600 },
  ];
  const onePay = [{ id: 'p1', contractId: 'L1', totalSalary: 23000 }];

  const lump  = pakyaw(onePay);
  const split = pakyaw(splitPay);

  test('a contract carrying works is a lumpsum; a plain job is not', () => {
    ok(lump.lcIsLumpsum(asLumpsum), 'a 5-work contract did not read as lumpsum');
    ok(!lump.lcIsLumpsum(asFiveJobs[0]), 'a plain single job read as lumpsum');
    ok(!lump.lcIsLumpsum({ works: [] }), 'an empty works list is not a lumpsum');
    ok(!lump.lcIsLumpsum(undefined), 'a missing contract is not a lumpsum');
  });

  test('the works list is cleaned: blanks and stray whitespace never survive', () =>
    eq(lump.lcWorksList({ works: ['  Plumbing Works ', '', '   ', 'Civil Works'] }).join('|'),
       'Plumbing Works|Civil Works', 'cleaned works'));

  test('a contract with no works column at all reads as an empty list', () => {
    // Migration 0062 unapplied reads as undefined — the old behaviour must survive.
    eq(lump.lcWorksList({ id: 'x' }).length, 0, 'undefined works');
    eq(lump.lcWorksList({ works: 'Plumbing' }).length, 0, 'a non-array works');
  });

  test('ONE payment draws down the WHOLE lumpsum — no splitting', () => {
    const st = lump.lcStats(asLumpsum);
    eq(st.agreed, 200000, 'agreed');
    eq(st.paid, 23000, 'paid');
    eq(st.remaining, 177000, 'still to pay');
  });

  test('MONEY UNCHANGED: five jobs and one lumpsum give the identical balance', () => {
    const five = asFiveJobs.reduce((a, c) => {
      const s = split.lcStats(c);
      return { agreed: a.agreed + s.agreed, paid: a.paid + s.paid, remaining: a.remaining + s.remaining };
    }, { agreed: 0, paid: 0, remaining: 0 });
    const one = lump.lcStats(asLumpsum);
    eq(one.agreed, five.agreed, 'agreed drifted when the contract was reshaped');
    eq(one.paid, five.paid, 'paid drifted when the contract was reshaped');
    eq(one.remaining, five.remaining, 'remaining drifted when the contract was reshaped');
  });

  test('works carry NO pesos — adding them never moves a balance', () => {
    const bare = { id: 'L1', agreedAmount: 200000 };
    const withWorks = { id: 'L1', agreedAmount: 200000, works: WORKS.slice() };
    eq(lump.lcStats(withWorks).paid, lump.lcStats(bare).paid, 'paid');
    eq(lump.lcStats(withWorks).agreed, lump.lcStats(bare).agreed, 'agreed');
    eq(lump.lcStats(withWorks).remaining, lump.lcStats(bare).remaining, 'remaining');
  });

  test('overhead pay still never draws down a lumpsum cap', () => {
    // Rule 3 must survive the new shape: an indirect row tagged to the lumpsum
    // is Overhead, and Overhead never eats a pakyaw contract.
    const withIndirect = pakyaw(onePay.concat([{ id: 'p9', contractId: 'L1', totalSalary: 9999, laborType: 'indirect' }]));
    eq(withIndirect.lcStats(asLumpsum).paid, 23000, 'indirect pay drew down the lumpsum');
  });

  test('a lumpsum is NOT a third category — it stays a labor contract', () => {
    // If it became `category: 'lumpsum'` every list filter, segment tab and id
    // lookup built on the labor/outsource split would silently drop it.
    ok(!lump.lcIsOutsource(asLumpsum), 'the lumpsum fell out of the labor side');
    ok(lump.lcIsLumpsum({ category: 'outsource', works: WORKS.slice() }),
       'an Out Source lumpsum stopped reading as lumpsum');
  });

  // ── The printed agreement lists the WORKS, not the container ──────
  const lumpFixtures = [asLumpsum];
  const pcL = evalWith(
    slice(expensesSrc, 'function lcWorkerContracts(',
          '// Orientation date as it prints on the manual', 'js/expenses-module.js'),
    {
      lcIsOutsource: (c) => !!c && c.category === 'outsource',
      lcWorksList: lump.lcWorksList,          // the LIVE helper, not a stub
      lcOrientationDateLabel: () => 'September 4, 2026',
      expFolders: [{ id: 'f1', name: 'Los Churreros', code: 'LC-01' }],
      expLaborContracts: lumpFixtures,
      expPayroll: [],
      lcDrawsDown: (p) => !(p.laborType === 'indirect' || (p.laborType === 'liability' && p.liabilityFor === 'indirect')),
    },
    ['lcWorkerContracts', 'lcWorkerAgreementDetails']);

  test('PC: the agreement lists the lumpsum WORKS, numbered — not its title', () =>
    eq(pcL.lcWorkerAgreementDetails(pcL.lcWorkerContracts(asLumpsum)).scope,
       '1) Plumbing Works  2) Owner Supply  3) Architectural/Interior Finishing Works'
       + '  4) Carpentry Works  5) Civil Works', 'lumpsum scope line'));

  test('PC: the agreement amount is the ONE cap, never multiplied by the works', () =>
    eq(pcL.lcWorkerAgreementDetails(pcL.lcWorkerContracts(asLumpsum)).amount,
       '200,000.00', 'lumpsum agreed amount'));

  test('PC: a lumpsum with a single work still prints unnumbered', () =>
    eq(pcL.lcWorkerAgreementDetails([{ scope: 'Package', agreedAmount: 10, works: ['Painting'] }]).scope,
       'Painting', 'single-work scope'));

  const pmL = evalWith(
    slice(pmSrc, 'function _pmWorkerContracts(', 'async function _pmOpenWorkerAgreement(', 'js/pm-admin.js'),
    { _pmActiveProject: { id: 'p1', projectName: 'Los Churreros' }, _pmLaborContracts: lumpFixtures,
      _pmWeekBills: [],
      _pmIsOutsource: (c) => !!c && c.category === 'outsource',
      _pmOutsourceContracts: [] },
    ['_pmWorkerContracts', '_pmWorkerAgreementDetails', '_pmWorksList', '_pmIsLumpsum']);

  test('PM: the same works helper, with the same cleaning rules', () => {
    ok(pmL._pmIsLumpsum(asLumpsum), 'PM did not read the contract as lumpsum');
    ok(!pmL._pmIsLumpsum(asFiveJobs[0]), 'PM read a plain job as lumpsum');
    eq(pmL._pmWorksList({ works: [' A ', '', 'B'] }).join('|'), 'A|B', 'PM cleaned works');
  });

  test('PM: the agreement lists the lumpsum works, numbered', () =>
    eq(pmL._pmWorkerAgreementDetails(pmL._pmWorkerContracts(asLumpsum)).scope,
       '1) Plumbing Works  2) Owner Supply  3) Architectural/Interior Finishing Works'
       + '  4) Carpentry Works  5) Civil Works', 'PM lumpsum scope line'));

  test('PM and PC print the same works line for the same lumpsum', () =>
    eq(pmL._pmWorkerAgreementDetails(pmL._pmWorkerContracts(asLumpsum)).scope,
       pcL.lcWorkerAgreementDetails(pcL.lcWorkerContracts(asLumpsum)).scope,
       'the two modules disagree about what the lumpsum covers'));

  // ── Wiring guards: a works list that cannot round-trip is worse than none ──
  test('`works` is registered as JSON in the shim for BOTH contract tables', () => {
    const shim = read('js/supabase-config.js');
    const lines = shim.split('\n');
    const pcReg = lines.find(l => l.indexOf("laborContracts: { table: 'labor_contracts'") !== -1) || '';
    const pmReg = lines.find(l => l.indexOf("'constructionProjects/laborContracts'") !== -1) || '';
    ok(/json:\s*\[[^\]]*'works'/.test(pcReg), 'Project Control: works is not in the json registry — it will not round-trip');
    ok(/json:\s*\[[^\]]*'works'/.test(pmReg), 'Project Management: works is not in the json registry — it will not round-trip');
  });

  test('a migration adds the `works` column to both contract tables', () => {
    const dir = path.join(ROOT, 'supabase', 'migrations');
    const sql = fs.readdirSync(dir).filter(f => /\.sql$/.test(f))
      .map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
    ok(/alter table labor_contracts[\s\S]{0,160}works jsonb/.test(sql),
       'no migration adds labor_contracts.works — the save will fail silently');
    ok(/alter table pm_labor_contracts[\s\S]{0,160}works jsonb/.test(sql),
       'no migration adds pm_labor_contracts.works — the save will fail silently');
  });

  test('both save paths write `works`, on create AND on edit', () => {
    // Four call sites: PC create/edit (expenses-module.js) and PM create/edit
    // (pm-admin.js). Miss one and a lumpsum silently loses its works on save.
    ok((expensesSrc.match(/[,{]\s*works[,\s}]/g) || []).length >= 2,
       'Project Control is not writing works on both create and edit');
    ok((pmSrc.match(/[,{]\s*works[,\s}]/g) || []).length >= 2,
       'Project Management is not writing works on both create and edit');
  });
}


// == N. MERGING JOBS INTO ONE LUMPSUM (migrations 0062, 0113) ========
// Collapsing a worker's five contracts into ONE lumpsum rewrites live money
// records. Since Linked Labor (0113) it is ONE server step, lc_merge, all or
// nothing, in the order that keeps the money whole:
//
//   1. update the KEEPER (title, summed cap, works, a capHistory line)
//   2. REPOINT the other contracts' payroll rows onto it
//   3. DELETE the now-empty contracts (their terms kept in lc_events)
//
// `payroll.contract_id` is `on delete set null` (migration 0014). Delete before
// repointing and every payment silently unlinks: the worker's paid-to-date drops
// to 0 and the pesos reappear as "Other (uncapped) payments".
//
// The browser's part, fenced here: send exactly ONE person's jobs (the card's
// lcWorkerContracts — never a vendor, another worker, or a same-name other
// linked account), pick the keeper that holds the signed agreement, write
// nothing itself, and say so when nothing changed. The server's part — the
// order above and MONEY UNCHANGED — is fenced by the source checks below and,
// on a real database, by ll_linked_labor.pglite.mjs (G1–G5).
//
// MONEY: the merge must be a pure reshape. The new cap is the SUM of the old
// caps and every payroll row survives with only its contract_id changed, so
// agreed / paid / remaining read exactly as they did before.
{
  // Francis Febra as the screen shows him: 5 jobs, 200,000 agreed, 53,000 paid.
  const mkContracts = (o) => [
    { id: 'a1', folderId: 'f1', workerName: 'Francis Febra', scope: 'Architectural/Interior Finishing Works', agreedAmount: 50000, payType: 'pakyaw' },
    { id: 'a2', folderId: 'f1', workerName: 'Francis Febra', scope: 'Carpentry Works', agreedAmount: 35000, payType: 'pakyaw' },
    { id: 'a3', folderId: 'f1', workerName: 'Francis Febra', scope: 'Civil Works',     agreedAmount: 40000, payType: 'pakyaw',
      agreementPdfUrl: (o && o.pdfOnA3) ? 'https://x/signed.pdf' : '' },
    { id: 'a4', folderId: 'f1', workerName: 'Francis Febra', scope: 'Owner Supply',    agreedAmount: 30000, payType: 'pakyaw',
      payBasis: (o && o.dailyA4) ? 'daily' : 'fixed' },
    { id: 'a5', folderId: (o && o.otherProjectA5) ? 'f2' : 'f1', workerName: 'Francis Febra', scope: 'Plumbing Works',  agreedAmount: 45000, payType: 'pakyaw' },
    // A vendor of the same name, and a second worker: neither may be swept in.
    { id: 'v9', folderId: 'f1', workerName: 'Francis Febra', scope: 'Windows supply & install', agreedAmount: 90000, category: 'outsource' },
    { id: 'z9', folderId: 'f1', workerName: 'Mark Frias',    scope: 'Masonry',         agreedAmount: 10000, payType: 'pakyaw' },
    // Linked Labor: two jobs of a DIFFERENT Francis Febra, linked to his own account.
    { id: 'k1', folderId: 'f1', workerName: 'Francis Febra', workerId: 'acct-2', scope: 'Ceiling', agreedAmount: 8000, payType: 'pakyaw' },
    { id: 'k2', folderId: 'f1', workerName: 'Francis Febra (Ceiling)', workerId: 'acct-2', scope: 'Drywall', agreedAmount: 6000, payType: 'pakyaw' },
  ];
  const mkPayroll = () => [
    { id: 'p1', contractId: 'a1', totalSalary: 13250 },
    { id: 'p2', contractId: 'a2', totalSalary: 9275 },
    { id: 'p3', contractId: 'a3', totalSalary: 10600 },
    { id: 'p4', contractId: 'a4', totalSalary: 7950 },
    { id: 'p5', contractId: 'a5', totalSalary: 11925 },
    { id: 'p6', contractId: 'v9', totalSalary: 5000 },
    { id: 'p7', contractId: 'z9', totalSalary: 2000 },
    { id: 'p8', contractId: null, totalSalary: 500 },
  ];
  const LL = require(path.join(ROOT, 'js/linked-labor.js'));

  // The browser half, driven against a recording stand-in for the server call
  // (window.LinkedLabor.merge) and a db that records any direct write.
  function harness(opts) {
    opts = opts || {};
    const contracts = mkContracts(opts), payroll = mkPayroll();
    const log = [], calls = [];
    const db = { collection: (name) => ({ doc: (id) => ({
      update: async () => { log.push(name + ':update:' + id); },
      delete: async () => { log.push(name + ':delete:' + id); },
    }) }) };
    const window = { LinkedLabor: Object.assign({}, LL, {
      labelOf: (c) => String(c.workerName || ''),
      merge: async (ids, keeper, title, reason) => {
        calls.push({ ids, keeper, title, reason });
        if (opts.serverFails) { const e = new Error('Linked Labor needs migration 0113 applied first.'); e.raw = {}; throw e; }
        return { keeper, merged: ids.filter(x => x !== keeper) };
      },
    }) };
    const merge = evalWith(
      slice(expensesSrc, 'async function lcMergeToLumpsum(', '// Confirm-and-name dialog.', 'js/expenses-module.js')
        + '\n' + slice(expensesSrc, 'function lcMergeSeed(', 'async function lcMergeToLumpsum(', 'js/expenses-module.js'),
      {
        db, window,
        expLaborContracts: contracts,
        expPayroll: payroll,
        _staff: () => !!opts.staff,
        showDeleteConfirm: async () => opts.confirm !== false,
        showExpNotif: (m, k) => log.push('notif:' + (k || '') + ':' + m),
        formatNum: (n) => String(n),
        // The LIVE grouping helper, so the merge is tested against the same code
        // the worker card and the agreement are built from.
        lcWorkerContracts: evalWith(
          slice(expensesSrc, 'function lcWorkerContracts(', '// Orientation date as it prints on the manual', 'js/expenses-module.js'),
          { lcIsOutsource: (c) => !!c && c.category === 'outsource',
            lcWorksList: pakyaw([]).lcWorksList,
            lcOrientationDateLabel: () => '', expFolders: [], expLaborContracts: contracts },
          ['lcWorkerContracts']).lcWorkerContracts,
        lcWorksList: pakyaw([]).lcWorksList,
        lcPaid: (cid) => payroll.filter(p => p.contractId === cid)
                                .reduce((s, p) => s + (Number(p.totalSalary) || 0), 0),
      },
      ['lcMergeToLumpsum']);
    return { merge: merge.lcMergeToLumpsum, contracts, payroll, log, calls };
  }

  const run = (opts, arg) => {
    const h = harness(opts);
    return h.merge(arg || 'Francis Febra', 'General Works Package', !!(opts && opts.preconfirmed), 'one agreement').then(() => h, () => h);
  };
  const results = {};
  const pending = [
    run().then(r => { results.ok = r; }),
    run({ pdfOnA3: true }).then(r => { results.pdf = r; }),
    run({ serverFails: true }).then(r => { results.failed = r; }),
    run({ confirm: false }).then(r => { results.cancelled = r; }),
    run({ staff: true }).then(r => { results.staff = r; }),
    run({ dailyA4: true }).then(r => { results.basis = r; }),
    run({ otherProjectA5: true }).then(r => { results.project = r; }),
    run({ preconfirmed: true }, 'k1').then(r => { results.linked = r; }),
  ];
  const M113 = read('supabase/migrations/0113_linked_labor.sql');
  const lcMergeSql = slice(M113, 'create or replace function lc_merge(', '\n$$;', 'supabase/migrations/0113_linked_labor.sql');

  asyncSections.push(Promise.all(pending).then(() => {
    console.log('\nN. Merging jobs into one lumpsum');
    test('ONE server merge, with exactly the person’s five jobs, in card order', () => {
      eq(results.ok.calls.length, 1, 'server merges');
      eq(results.ok.calls[0].ids.join(','), 'a1,a2,a3,a4,a5', 'the jobs sent');
      eq(results.ok.calls[0].title, 'General Works Package', 'title');
      eq(results.ok.calls[0].reason, 'one agreement', 'the reason is passed on');
    });

    test('the vendor, another worker and a same-name LINKED person are never sent', () => {
      const ids = results.ok.calls[0].ids;
      ['v9', 'z9', 'k1', 'k2'].forEach(x => ok(ids.indexOf(x) === -1, x + ' was swept into the merge'));
    });

    test('a linked person merges only their own account’s jobs, whatever the typed names', () => {
      eq(results.linked.calls.length, 1, 'server merges');
      eq(results.linked.calls[0].ids.slice().sort().join(','), 'k1,k2', 'the account’s jobs');
    });

    test('the keeper carries the signed agreement when one of them does', () => {
      eq(results.pdf.calls[0].keeper, 'a3', 'keeper with the PDF');
      eq(results.ok.calls[0].keeper, 'a1', 'keeper without any PDF: the first job');
    });

    test('the browser writes nothing itself — no contract or payment write', () => {
      [results.ok, results.failed, results.linked].forEach(h =>
        ok(!h.log.some(l => /^(laborContracts|payroll):/.test(l)), 'a direct write was issued: ' + h.log.join(' | ')));
    });

    test('daily and fixed jobs are refused before anything is sent', () => {
      eq(results.basis.calls.length, 0, 'a mixed-basis merge reached the server');
      ok(results.basis.log.some(l => /^notif:error:.*[Dd]aily and fixed/.test(l)), 'no reason given to the user');
    });

    test('jobs on two projects are refused before anything is sent — and by the server too', () => {
      eq(results.project.calls.length, 0, 'a two-project merge reached the server');
      ok(results.project.log.some(l => /^notif:error:.*same project/.test(l)), 'no reason given to the user');
      ok(/count\(distinct coalesce\(folder_id::text, '-'\)\)[\s\S]{0,140}LC_MERGE_FOLDER/.test(lcMergeSql),
         'lc_merge no longer refuses contracts on different projects');
    });

    test('a failed merge says that nothing changed', () => {
      ok(results.failed.log.some(l => /^notif:error:/.test(l) && /Nothing was changed/.test(l)),
         'the user is not told the merge was a no-op — they may re-run it blind');
    });

    test('the merge dialog is the ONLY confirmation — no second Delete prompt', () => {
      // lcOpenMerge's dialog already states the works, the cap and the deletes.
      ok(/lcMergeToLumpsum\(seed\.id, title, true, reason\)/.test(expensesSrc),
         'the merge dialog stopped passing preconfirmed — the user gets a second, mislabelled Delete prompt');
      ok(/if \(!preconfirmed\) \{[\s\S]{0,600}?if \(!await showDeleteConfirm\(msg\)\) return;/.test(expensesSrc),
         'the preconfirmed guard is gone; either the dialog is bypassed or the double prompt is back');
    });

    test('declining the confirm sends nothing at all', () => {
      eq(results.cancelled.calls.length, 0, 'a merge was sent after Cancel');
      eq(results.cancelled.log.filter(l => l.indexOf('notif:') !== 0).length, 0, 'a write was issued after Cancel');
    });

    test('staff cannot merge — it rewrites caps, which they may not even see', () => {
      eq(results.staff.calls.length, 0, 'a staff account sent a merge');
      eq(results.staff.log.length, 0, 'a staff account issued a write');
    });

    // The server's order, at the source: keeper, then repoint, then delete.
    test('the server merge writes the keeper, then repoints, then deletes', () => {
      const keeper = lcMergeSql.indexOf('update labor_contracts set scope = v_title, agreed_amount = v_total');
      const repoint = lcMergeSql.indexOf('update payroll set contract_id = p_keeper where contract_id = any (v_others)');
      const del = lcMergeSql.indexOf('delete from labor_contracts where id = any (v_others)');
      ok(keeper !== -1 && repoint !== -1 && del !== -1, 'a merge step is missing from lc_merge');
      ok(keeper < repoint && repoint < del,
         'lc_merge no longer writes keeper → repoint → delete; on delete set null would unlink every payment');
    });

    test('MONEY UNCHANGED stays proven on a real database (ll_linked_labor G1)', () => {
      const suite = read('supabase/tests/ll_linked_labor.pglite.mjs');
      ok(/eq\(await paidOf\(db, c\.id\), paidBefore\)/.test(suite), 'the merge money check (G1) is gone');
      ok(/eq\(\[r\.agreed, r\.works\], \[22000,/.test(suite), 'the summed-cap check (G1) is gone');
    });

  }));
}


// == O. PM: MERGING JOBS INTO ONE LUMPSUM (migration 0062) ==========
// The Project Management twin of §N. Same three steps in the same order, but the
// repoint is materially riskier: Project Control re-tags a payment by writing one
// `payroll.contract_id` COLUMN, whereas PM's tag lives inside the
// `weeklyBills.entries[]` JSON blob. Repointing therefore rewrites whole entry
// ARRAYS — and every other field in every entry (amount, days, receipts, type,
// worker) has to survive that rewrite untouched. Losing one is losing real data
// that no foreign key will restore.
//
// PM also has NO foreign key on the tag, so deleting a contract leaves orphaned
// contractIds rather than nulling them. The keeper-first ordering still holds:
// it is the migration-0062 guard, and it keeps a half-finished merge re-runnable.
{
  const mkContracts = () => [
    { id: 'c1', workerName: 'Francis Febra', scope: 'Carpentry Works', agreedAmount: 35000, payType: 'pakyaw' },
    { id: 'c2', workerName: 'Francis Febra', scope: 'Flooring Works',  agreedAmount: 15000, payType: 'pakyaw' },
    { id: 'c3', workerName: 'Francis Febra', scope: 'Metal Works',     agreedAmount: 20000, payType: 'pakyaw' },
    { id: 'c4', workerName: 'Mark Frias',    scope: 'Masonry',         agreedAmount: 10000, payType: 'pakyaw' },
  ];
  // Two bills. Entries carry more than a tag — amounts, days, receipts and type
  // all have to come through the rewrite byte for byte.
  const mkBills = () => [
    { id: 'b1', entries: [
        { id: 'e1', type: 'labor', contractId: 'c1', amount: 4064.52, days: 3, worker: 'Francis Febra', receipts: ['r1.jpg'] },
        { id: 'e2', type: 'labor', contractId: 'c2', amount: 1741.93, days: 1, worker: 'Francis Febra' },
        { id: 'e3', type: 'labor', contractId: 'c4', amount: 2000,    days: 2, worker: 'Mark Frias' },
      ] },
    { id: 'b2', entries: [
        { id: 'e4', type: 'labor', contractId: 'c3', amount: 2322.58, days: 2, worker: 'Francis Febra' },
        { id: 'e5', type: 'material', contractId: null, amount: 900, note: 'cement' },
      ] },
    // Mentions nobody being merged — must not be written at all.
    { id: 'b3', entries: [{ id: 'e6', type: 'labor', contractId: 'c4', amount: 500, days: 1 }] },
  ];

  function harness(opts) {
    opts = opts || {};
    const contracts = mkContracts(), bills = mkBills(), log = [];
    const docFor = (path, id) => ({
      update: async (patch) => {
        log.push(path + ':update:' + id);
        if (path === 'contracts' && opts.failKeeperUpdate) {
          throw new Error('column "works" of relation "pm_labor_contracts" does not exist');
        }
        const row = (path === 'bills' ? bills : contracts).find(x => x.id === id);
        if (row) Object.assign(row, patch);
      },
      delete: async () => {
        log.push(path + ':delete:' + id);
        const i = contracts.findIndex(x => x.id === id);
        if (i !== -1) contracts.splice(i, 1);   // PM has no FK: tags are left orphaned
      },
    });
    const merged = evalWith(
      slice(pmSrc, 'async function _pmMergeToLumpsum(', '// Confirm-and-name dialog.', 'js/pm-admin.js'),
      {
        _pmActiveProject: { id: 'p1' },
        _pmLaborContracts: contracts,
        _pmOutsourceContracts: [],
        _pmWeekBills: bills,
        _pmWorksList: pakyaw([]).lcWorksList,      // identical rules; §M proves the twins agree
        _pmLcCol: () => ({ doc: (id) => docFor('contracts', id) }),
        _pmOcCol: () => ({ doc: (id) => docFor('contracts', id) }),
        _pmToast: (m, e) => log.push('toast:' + (e ? 'err:' : '') + m),
        _pmLoadLaborTab: async () => { log.push('reload'); },
        _pmLoadOutsourceTab: async () => { log.push('reload'); },
        _pmRenderContractsTab: undefined,
        firebase: { firestore: { FieldValue: { serverTimestamp: () => 'TS' } } },
        db: { collection: () => ({ doc: () => ({ collection: () => ({ doc: (id) => docFor('bills', id) }) }) }) },
      },
      ['_pmMergeToLumpsum']);
    return { merge: merged._pmMergeToLumpsum, contracts, bills, log };
  }

  const paidOf = (bills, cid) => bills.reduce((s, b) => s + (b.entries || [])
    .filter(e => e.type === 'labor' && e.contractId === cid)
    .reduce((t, e) => t + (Number(e.amount) || 0), 0), 0);

  const run = (opts) => {
    const h = harness(opts);
    return h.merge('Francis Febra', 'General Works Package', 'labor')
      .then(() => h, () => h);
  };

  asyncSections.push(Promise.all([run(), run({ failKeeperUpdate: true })]).then(([ok_, failed]) => {
    console.log('\nO. PM: merging jobs into one lumpsum');
    test('PM: the keeper is written BEFORE any bill is rewritten or contract dies', () => {
      const w = ok_.log.filter(l => l.indexOf('toast:') !== 0 && l !== 'reload');
      const firstBill = w.findIndex(l => l.indexOf('bills:update:') === 0);
      const firstDel  = w.findIndex(l => l.indexOf(':delete:') !== -1);
      eq(w[0], 'contracts:update:c1', 'first write is not the keeper update');
      ok(firstBill !== -1 && firstBill < firstDel,
         'a contract was deleted before its entries were re-tagged — they would point at a dead id');
    });

    test('PM: every merged entry now carries the keeper’s id', () => {
      const { bills } = ok_;
      const ids = bills.flatMap(b => b.entries.filter(e => e.worker === 'Francis Febra').map(e => e.contractId));
      eq([...new Set(ids)].join(','), 'c1', 'Francis’s entries do not all point at the one contract');
    });

    test('PM MONEY UNCHANGED: the same paid total under one summed cap', () => {
      const keeper = ok_.contracts.find(c => c.id === 'c1');
      eq(keeper.agreedAmount, 70000, 'the merged cap is not the sum of the three');
      eq(paidOf(ok_.bills, 'c1'), 8129.03, 'paid-to-date moved during the merge');
    });

    test('PM: the rewrite preserves every other field of every entry', () => {
      // The whole hazard of a JSON blob: rewriting an array can silently drop
      // fields no column would have protected.
      const e1 = ok_.bills.find(b => b.id === 'b1').entries.find(e => e.id === 'e1');
      eq(e1.amount, 4064.52, 'amount');
      eq(e1.days, 3, 'days');
      eq((e1.receipts || []).join(','), 'r1.jpg', 'receipts were lost in the re-tag');
      eq(e1.type, 'labor', 'type');
      eq(e1.worker, 'Francis Febra', 'worker');
    });

    test('PM: another worker’s entries and the material line are untouched', () => {
      const b1 = ok_.bills.find(b => b.id === 'b1');
      eq(b1.entries.find(e => e.id === 'e3').contractId, 'c4', 'Mark’s entry was re-tagged');
      eq(ok_.bills.find(b => b.id === 'b2').entries.find(e => e.id === 'e5').contractId, null,
         'a material line was captured by a labor merge');
    });

    test('PM: a bill mentioning nobody merged is never written', () =>
      ok(!ok_.log.some(l => l === 'bills:update:b3'),
         'an untouched bill was rewritten — needless writes on a JSON blob risk needless loss'));

    test('PM: exactly the two spare contracts are deleted', () => {
      eq(ok_.contracts.filter(c => c.workerName === 'Francis Febra').length, 1, 'Francis rows');
      ok(ok_.contracts.some(c => c.id === 'c4'), 'another worker’s contract was deleted');
    });

    test('PM: the three jobs become the works list under the given title', () => {
      const keeper = ok_.contracts.find(c => c.id === 'c1');
      eq((keeper.works || []).join(' | '), 'Carpentry Works | Flooring Works | Metal Works', 'works');
      eq(keeper.scope, 'General Works Package', 'title');
    });

    test('PM: a failed keeper write rewrites NO bill and deletes NO contract', () => {
      const { contracts, bills, log } = failed;
      eq(contracts.length, 4, 'contracts were deleted after the merge had already failed');
      eq(paidOf(bills, 'c1'), 4064.52, 'entries were re-tagged after the merge had already failed');
      ok(!log.some(l => l.indexOf('bills:update:') === 0), 'a bill was rewritten after the keeper write failed');
      ok(!log.some(l => l.indexOf(':delete:') !== -1), 'a delete ran after the keeper write failed');
    });

    test('PM: a failed merge names migration 0062 and says nothing changed', () =>
      ok(failed.log.some(l => /0062/.test(l) && /[Nn]othing was changed/.test(l)),
         'the user is not told the merge was a no-op — they may re-run it blind'));

    test('PM: the source still re-tags before deleting', () => {
      const src = slice(pmSrc, 'async function _pmMergeToLumpsum(', '// Confirm-and-name dialog.', 'js/pm-admin.js');
      ok(src.indexOf('bills.doc(b.id).update') < src.indexOf('.delete()'),
         'the delete loop now runs before the re-tag loop — entries would point at a dead contract');
    });

    test('PM: the Merge button passes the worker name as DATA, not as JS source', () => {
      // _esc escapes an apostrophe to &#39;, and the browser decodes entities
      // BEFORE parsing an inline handler — so a name spliced into a quoted
      // argument breaks the button for "O'Brien" and executes for a crafted
      // name. The value must travel in a data attribute and be read back with
      // this.dataset, where it stays data the whole way.
      ok(/data-worker="' \+ _esc\(name\) \+ '"/.test(pmSrc),
         'the worker name is no longer carried in a data attribute');
      ok(/pmOpenMerge\(this\.dataset\.worker,this\.dataset\.seg\)/.test(pmSrc),
         'the merge handler stopped reading the name from dataset');
      ok(!/pmOpenMerge\(\s*'\s*"\s*\+/.test(pmSrc) && pmSrc.indexOf("pmOpenMerge('\" +") === -1,
         'the worker name is being interpolated into the onclick as a JS string again');
    });

    test('PM and PC merges agree: keeper first, repoint, then delete', () => {
      // Project Control merges on the server since Linked Labor (lc_merge, 0113);
      // Project Management still merges in the browser. Both sum the caps and
      // write the works list.
      const pc = slice(read('supabase/migrations/0113_linked_labor.sql'), 'create or replace function lc_merge(', '\n$$;', '0113_linked_labor.sql');
      const pm = slice(pmSrc, 'async function _pmMergeToLumpsum(', '// Confirm-and-name dialog.', 'js/pm-admin.js');
      ok(/select coalesce\(sum\(coalesce\(agreed_amount, 0\)\), 0\) into v_total/.test(pc) && /agreed_amount = v_total/.test(pc),
         'PC: the merged cap is no longer the sum of the caps');
      ok(/works = v_works/.test(pc), 'PC: the merge stopped writing the works list');
      ok(/agreedAmount: total/.test(pm), 'PM: the merged cap is no longer the sum of the caps');
      ok(/works: works/.test(pm), 'PM: the merge stopped writing the works list');
    });

  }));
}


// == P. MATERIAL CATEGORIES FOR A LUMPSUM (migration 0062) =========
// The materials category picker offers one label per labor contract, in the
// format "scope (worker)". Merging a worker's jobs into ONE lumpsum therefore
// collapsed that list: five options like "Plumbing Works (Francis Febra)" became
// the single "General Works Package (Francis Febra)", and a materials cost could
// no longer say which work it belonged to.
//
// So a lumpsum contributes ONE LABEL PER WORK, plus its container for a cost that
// belongs to the package as a whole.
//
// This is LABELLING, not money. A category is free text stamped on the expense
// row — it never tags a contract and never draws anything down, so no label here
// can touch the single cap a lumpsum is paid from. What these tests protect is
// that merging does not quietly delete the choices the user had before, and that
// the two modules keep offering the SAME list.
console.log('\nP. Material categories for a lumpsum');
{
  const WORKS = ['Carpentry Works', 'Flooring Works', 'Metal Works'];
  const lumpsum = { id: 'L1', workerName: 'Francis Febra', scope: 'General Works Package', works: WORKS.slice() };
  const plainJob = { id: 'j1', workerName: 'Mark Frias', scope: 'Masonry' };
  // The wart the screenshot showed: a contract titled with the worker's own name
  // rendered as "Francis Febra (Francis Febra)".
  const selfTitled = { id: 's1', workerName: 'Ana Cruz', scope: 'Ana Cruz' };
  const noScope = { id: 'n1', workerName: 'Jun Diaz', scope: '' };

  const contracts = [lumpsum, plainJob, selfTitled, noScope];

  const pcLabels = evalWith(
    slice(expensesSrc, 'function _expContractLabels', '// The hand-managed `categories` list', 'js/expenses-module.js'),
    { lcLaborOnly: () => contracts, expLaborContracts: contracts, lcWorksList: pakyaw([]).lcWorksList },
    ['_expContractLabels'])._expContractLabels;

  const pmLabels = evalWith(
    // NOTE the end marker: slice() stops BEFORE it, so '\n}\n' would cut the
    // function's own closing brace off. §K can use that form because it only
    // text-searches the result; anything eval'd needs a marker that sits past
    // the end of the function.
    slice(pmSrc, 'function _pmMatCatContractLabels', '\n/**\n * Rebuild the option list', 'js/pm-admin.js'),
    { _pmLaborContracts: contracts, _pmWorksList: pakyaw([]).lcWorksList },
    ['_pmMatCatContractLabels'])._pmMatCatContractLabels;

  test('PC: every work of a lumpsum is its own category', () => {
    const got = pcLabels();
    WORKS.forEach(w => ok(got.indexOf(w + ' (Francis Febra)') !== -1,
      'merging deleted the "' + w + '" category — a materials cost can no longer name that work'));
  });

  test('PC: the container is offered too, for a cost covering the whole package', () =>
    ok(pcLabels().indexOf('General Works Package (Francis Febra)') !== -1, 'container label'));

  test('PC: a plain single job is unchanged', () =>
    ok(pcLabels().indexOf('Masonry (Mark Frias)') !== -1, 'the ordinary contract label moved'));

  test('PC: a contract titled with the worker’s own name says it once', () => {
    const got = pcLabels();
    ok(got.indexOf('Ana Cruz') !== -1, 'the de-duplicated label is missing');
    ok(got.indexOf('Ana Cruz (Ana Cruz)') === -1, 'the doubled label is back');
  });

  test('PC: a contract with no scope still offers the worker', () =>
    ok(pcLabels().indexOf('Jun Diaz') !== -1, 'a scopeless contract vanished from the picker'));

  test('PM offers exactly the same categories as PC', () =>
    eq(pmLabels().join(' | '), pcLabels().join(' | '),
       'the two modules disagree about the material categories for the same contracts'));

  test('merging never REMOVES a category that existed before it', () => {
    // The regression this section exists for: before the merge each job was its
    // own contract and its own label. After the merge every one of those labels
    // must still be on offer.
    const before = [
      { id: 'b1', workerName: 'Francis Febra', scope: 'Carpentry Works' },
      { id: 'b2', workerName: 'Francis Febra', scope: 'Flooring Works' },
      { id: 'b3', workerName: 'Francis Febra', scope: 'Metal Works' },
    ];
    const beforeLabels = evalWith(
      slice(expensesSrc, 'function _expContractLabels', '// The hand-managed `categories` list', 'js/expenses-module.js'),
      { lcLaborOnly: () => before, expLaborContracts: before, lcWorksList: pakyaw([]).lcWorksList },
      ['_expContractLabels'])._expContractLabels();
    const afterLabels = evalWith(
      slice(expensesSrc, 'function _expContractLabels', '// The hand-managed `categories` list', 'js/expenses-module.js'),
      { lcLaborOnly: () => [lumpsum], expLaborContracts: [lumpsum], lcWorksList: pakyaw([]).lcWorksList },
      ['_expContractLabels'])._expContractLabels();
    beforeLabels.forEach(l => ok(afterLabels.indexOf(l) !== -1,
      'the merge dropped the category "' + l + '" that existed before it'));
  });

  test('a lumpsum category is a LABEL — it carries no contract tag', () => {
    // If a category ever started tagging a contract it would draw down a cap.
    // The picker builds plain strings; this fences that it stays that way.
    const src = slice(expensesSrc, 'function _expContractLabels', '// The hand-managed `categories` list', 'js/expenses-module.js');
    ok(src.indexOf('contractId') === -1 && src.indexOf('agreedAmount') === -1,
       'the category builder is reading contract money or ids — categories are free text, not a drawdown');
  });
}

// == Q. DAILY BASIS — UNCAPPED CONTRACTS (migration 0063) ===========
// A worker hired BY THE DAY has no agreed total. Every contract until now was a
// capped agreement, so the danger is a screen that keeps reporting cap-shaped
// figures against a cap that does not exist: a "remaining" nobody agreed to, a
// percentage of nothing, or an "over cap" warning on a hire with no cap.
//
// The MONEY MODEL is untouched — a daily contract is drawn down by the same
// payroll rows / weeklyBills entries as any other, and its pesos land in Labor
// exactly as before. `pay_basis` carries no money. What is fenced here is what
// the screens may CLAIM.
console.log('\nQ. Daily basis — uncapped contracts');
{
  const mkPCStats = (rows, payroll) => evalWith(
    slice(expensesSrc, 'function lcStats(', '// ── Out Source vs in-house labor', 'js/expenses-module.js'),
    { lcIsDaily: (c) => !!c && c.payBasis === 'daily',
      lcPaid: (id) => (payroll || []).filter(p => p.contractId === id)
                        .reduce((s, p) => s + (Number(p.totalSalary) || 0), 0) },
    ['lcStats']).lcStats;

  const mkPMStats = (payByIdArg) => evalWith(
    slice(pmSrc, 'function _pmContractStats(', '// ── Labor add-row picker', 'js/pm-admin.js'),
    { _pmIsDaily: (c) => !!c && c.payBasis === 'daily',
      _pmContractPaid: (id) => payByIdArg[id] || 0 },
    ['_pmContractStats'])._pmContractStats;

  const dailyC  = { id: 'd1', workerName: 'Drywall Labor Installer', scope: 'Kiosk Works', agreedAmount: 0, payBasis: 'daily' };
  const cappedC = { id: 'k1', workerName: 'Jason Sanchez', scope: 'Signage', agreedAmount: 55000, payBasis: 'fixed' };
  const pcPay = [
    { contractId: 'd1', totalSalary: 12000 }, { contractId: 'd1', totalSalary: 8000 },
    { contractId: 'k1', totalSalary: 50000 },
  ];
  const pcStats = mkPCStats(null, pcPay);
  const pmStats = mkPMStats({ d1: 20000, k1: 50000 });

  test('PC: a daily contract reports what was PAID and nothing else', () => {
    const st = pcStats(dailyC);
    eq(st.paid, 20000, 'daily paid');
    ok(st.daily === true, 'the daily flag is missing — every reader would treat it as capped');
    eq(st.agreed, 0, 'a daily contract must not report an agreed total');
  });

  test('PC: a daily contract NEVER reports a remaining or a percentage', () => {
    // These are the two figures that would be a lie: "0 left to pay" reads as a
    // settled balance, and "0%" reads as no progress.
    const st = pcStats(dailyC);
    eq(st.remaining, 0, 'remaining must be an inert 0, never a computed balance');
    eq(st.pct, 0, 'pct must be an inert 0');
    ok(st.status === 'Ongoing', 'a daily hire is never Completed or Over by arithmetic');
  });

  test('PC: paying past nothing is never "Over cap"', () =>
    // 20,000 paid against a cap of 0 is exactly the case that would read as
    // "Over by 20,000" if the daily branch were dropped.
    ok(pcStats(dailyC).status !== 'Over', 'a daily contract went Over a cap it does not have'));

  test('PC: a CAPPED contract is completely unaffected', () => {
    const st = pcStats(cappedC);
    eq(st.agreed, 55000, 'capped agreed'); eq(st.paid, 50000, 'capped paid');
    eq(st.remaining, 5000, 'capped remaining');
    ok(st.daily === false, 'a capped contract is claiming to be daily');
  });

  test('PM: the twin reports identically', () => {
    const pmD = pmStats(dailyC), pcD = pcStats(dailyC);
    eq(pmD.paid, pcD.paid, 'the two modules disagree about what a daily worker was paid');
    eq(pmD.remaining, pcD.remaining, 'the two modules disagree about a daily remaining');
    ok(pmD.daily === true && pcD.daily === true, 'one module lost the daily flag');
  });

  // PM Out Source gained the Daily shape on 2026-09-08 (owner's call). It was
  // fenced OUT here until then, on the reading that a vendor subcontract is
  // always a priced supply & install — but Project Control's shared modal has
  // offered Daily on outsource contracts since 0063, so PM was the odd one out
  // and a vendor hired by the day had to be given an invented cap.
  test('PM: a daily VENDOR reports exactly like the labor twin', () => {
    const ocStats = evalWith(
      slice(pmSrc, 'function _pmOcStats(', '// ── Out Source add-row picker', 'js/pm-admin.js'),
      { _pmOcPaid: () => 25000, _pmIsDaily: (c) => !!c && c.payBasis === 'daily' },
      ['_pmOcStats'])._pmOcStats;
    const d = ocStats({ id: 'v2', payBasis: 'daily' });
    ok(d.daily === true, 'the Out Source stats lost the daily flag');
    eq(d.paid, 25000, 'daily vendor paid');
    // The three figures that would be a lie against a cap that does not exist.
    eq(d.agreed, 0, 'a daily vendor must not report an agreed total');
    eq(d.remaining, 0, 'remaining must be an inert 0, never a computed balance');
    eq(d.pct, 0, 'pct must be an inert 0');
    ok(d.status === 'Ongoing', 'a daily vendor went Over/Completed on a cap it does not have');
  });

  test('PM: a CAPPED vendor is completely unaffected', () => {
    const ocStats = evalWith(
      slice(pmSrc, 'function _pmOcStats(', '// ── Out Source add-row picker', 'js/pm-admin.js'),
      { _pmOcPaid: () => 25000, _pmIsDaily: (c) => !!c && c.payBasis === 'daily' },
      ['_pmOcStats'])._pmOcStats;
    const st = ocStats({ id: 'v1', agreedAmount: 120000 });
    ok(st.daily === false, 'a capped vendor is claiming to be daily');
    eq(st.agreed, 120000, 'capped vendor agreed');
    eq(st.remaining, 95000, 'capped vendor remaining');
  });

  // ── Tagged alone (owner's call, 2026-09-05) ──
  test('a daily job takes the payment WHOLE — it is never split', () => {
    const rows = [
      { id: 'd1', payBasis: 'daily', remaining: 0 },
      { id: 'a1', remaining: 40000 },
    ];
    const pcAlloc = evalWith(
      slice(expensesSrc, 'function lcAllocateAcrossContracts(', '\n// Show the per-contract breakdown', 'js/expenses-module.js'),
      { expLaborContracts: rows, lcStats: (c) => ({ remaining: c.remaining }),
        lcIsDaily: (c) => !!c && c.payBasis === 'daily' },
      ['lcAllocateAcrossContracts']).lcAllocateAcrossContracts;
    const pmAlloc = evalWith(
      slice(pmSrc, 'function _pmAllocateAcrossContracts(', '\n// What each ticked job will be charged', 'js/pm-admin.js'),
      { _pmLaborContracts: rows, _pmContractStats: (c) => ({ remaining: c.remaining }),
        _pmIsDaily: (c) => !!c && c.payBasis === 'daily' },
      ['_pmAllocateAcrossContracts'])._pmAllocateAcrossContracts;
    [['PC', pcAlloc], ['PM', pmAlloc]].forEach(([who, alloc]) => {
      const legs = alloc(['d1', 'a1'], 9000);
      eq(legs.length, 1, who + ': a daily job was split with a capped one');
      eq(legs[0].contractId, 'd1', who + ': the daily job did not take the payment');
      eq(legs[0].amount, 9000, who + ': the payment lost pesos in the split');
    });
  });

  test('SPENT CANNOT DRIFT: the single leg still equals the amount entered', () => {
    // The whole point of the allocator: whatever it returns must re-add to what
    // was typed, or Labor (and therefore Spent) moves.
    const rows = [{ id: 'd1', payBasis: 'daily', remaining: 0 }, { id: 'a1', remaining: 40000 }];
    const alloc = evalWith(
      slice(pmSrc, 'function _pmAllocateAcrossContracts(', '\n// What each ticked job will be charged', 'js/pm-admin.js'),
      { _pmLaborContracts: rows, _pmContractStats: (c) => ({ remaining: c.remaining }),
        _pmIsDaily: (c) => !!c && c.payBasis === 'daily' },
      ['_pmAllocateAcrossContracts'])._pmAllocateAcrossContracts;
    [9000, 1234.56, 0.01].forEach((amt) =>
      eq(alloc(['d1', 'a1'], amt).reduce((s, l) => s + l.amount, 0), amt,
         'the legs do not re-add to ' + amt));
  });

  test('a capped-only pick is split exactly as it always was', () => {
    const rows = [{ id: 'a1', remaining: 30000 }, { id: 'b2', remaining: 10000 }];
    const alloc = evalWith(
      slice(expensesSrc, 'function lcAllocateAcrossContracts(', '\n// Show the per-contract breakdown', 'js/expenses-module.js'),
      { expLaborContracts: rows, lcStats: (c) => ({ remaining: c.remaining }),
        lcIsDaily: (c) => !!c && c.payBasis === 'daily' },
      ['lcAllocateAcrossContracts']).lcAllocateAcrossContracts;
    const legs = alloc(['a1', 'b2'], 8000);
    eq(legs.length, 2, 'the capped split lost a leg');
    eq(legs[0].amount, 6000, 'pro-rata by remaining, 3:1');
    eq(legs[1].amount, 2000, 'pro-rata by remaining, 3:1');
  });

  // ── The wiring that makes it reachable ──
  test('all three contract modals offer the Daily basis shape', () => {
    const html = read('admin.html');
    // pmOcShape is Project Management's Out Source modal — the one that had no
    // shape group at all until 2026-09-08.
    ['lcShape', 'pmLcShape', 'pmOcShape'].forEach((n) =>
      ok(new RegExp('name="' + n + '"[^>]*value="daily"').test(html)
         || new RegExp('value="daily"[^>]*name="' + n + '"').test(html),
         n + ' has no Daily basis option — the shape is unreachable'));
  });

  test('a card badge states the BASIS on a daily job, never a percentage of nothing', () => {
    // The badge was the last figure on the Contracts-tab cards still doing
    // arithmetic on a cap that does not exist ("0% · In progress", which reads
    // as no progress rather than no ceiling). It serves BOTH the job rows and
    // the worker/vendor header, so the daily branch has to come first.
    const badge = slice(pmSrc, 'const badgeOf = (st, ongoingLbl) => {', 'const jobHtml =', 'js/pm-admin.js');
    ok(badge.indexOf('st.daily') !== -1 && badge.indexOf('st.daily') < badge.indexOf("st.status === 'Over'"),
       'the contract-card badge reports a percentage on an uncapped job');
    // The header rolls several jobs up, so it may only claim daily when EVERY
    // job under it is uncapped — a mixed card still has a real cap.
    ok(/daily: allDaily/.test(pmSrc),
       'the worker/vendor header badge lost its all-daily test — a mixed card would claim no cap');
  });

  test('the cap guard is lifted for daily in BOTH LABOR save paths', () => {
    [['js/expenses-module.js', expensesSrc, 'async function handleSaveLaborContract('],
     ['js/pm-admin.js', pmSrc, 'window.pmLcSave = async function(e) {']].forEach(([f, src, marker]) => {
      const body = slice(src, marker, 'agreedAmount', f) + src.slice(src.indexOf(marker));
      ok(/if \(!daily && agreedAmount <= 0\)/.test(body),
         f + ': the cap guard is unconditional again — a daily contract cannot be saved');
    });
  });

  test('OUT SOURCE lifts the cap guard for DAILY ONLY — a priced job still needs a price', () => {
    // The guard is conditional, never gone: a fixed-price vendor saved with no
    // agreed amount is still the bug this fences.
    const oc = slice(pmSrc, 'window.pmOcSave = async function(e) {', '\n};\n', 'js/pm-admin.js');
    ok(/if \(!daily && agreedAmount <= 0\)/.test(oc),
       'the Out Source cap guard is unconditional again (or gone) — daily is unsaveable, or a priced job needs no price');
    ok(/const agreedAmount = daily \? 0/.test(oc),
       'the hidden amount box is still read on a daily Out Source save — an old ceiling would come back');
    ok(/payBasis/.test(oc),
       'the Out Source save never writes payBasis — the shape would not survive a reload');
  });

  test('a daily save forces the cap to 0 — a stale box never restores an old ceiling', () =>
    [['js/expenses-module.js', expensesSrc], ['js/pm-admin.js', pmSrc]].forEach(([f, src]) =>
      ok(/const agreedAmount = daily \? 0/.test(src),
         f + ': the hidden amount box is still being read on a daily save')));

  test('payBasis is written on BOTH create and edit, in BOTH modules', () => {
    // A field saved on create but not on edit is the classic half-wired column
    // (CLAUDE.md §Adding a data field: "Save path — usually TWO").
    eq((expensesSrc.match(/payBasis/g) || []).length >= 4, true, 'PC barely mentions payBasis');
    eq((pmSrc.match(/payBasis/g) || []).length >= 4, true, 'PM barely mentions payBasis');
    ok(/works, payBasis,\s*$/m.test(expensesSrc) || expensesSrc.indexOf('works, payBasis,') !== -1,
       'PC does not write payBasis alongside works');
    ok(pmSrc.indexOf('works, payBasis,') !== -1, 'PM does not write payBasis alongside works');
  });

  test('the migration exists, covers BOTH tables, and defaults to capped', () => {
    const sql = read('supabase/migrations/0063_daily_basis_contracts.sql');
    ['labor_contracts', 'pm_labor_contracts'].forEach((t) =>
      ok(new RegExp('alter table ' + t + '\\s+add column if not exists pay_basis').test(sql),
         t + ' does not get the pay_basis column'));
    ok(/default 'fixed'/.test(sql),
       'the column does not default to fixed — existing capped contracts would read as uncapped');
    ok(/check \(pay_basis in \('fixed', 'daily'\)\)/.test(sql),
       'no check constraint — a typo would silently read as "not daily"');
  });

  test('the over-cap warning cannot fire on a contract with no cap', () =>
    // Both guards already gate on `agreed > 0`, and a daily contract saves 0.
    // Fenced because dropping that gate would pop a confirm on every daily pay.
    [['lcConfirmOverCap', expensesSrc], ['lcConfirmOverCapMulti', expensesSrc]].forEach(([fn, src]) => {
      const body = slice(src, 'function ' + fn + '(', '\n}\n', 'js/expenses-module.js');
      ok(body.indexOf('agreed > 0') !== -1, fn + ' no longer checks that a cap exists');
    }));

  test('a daily job is never counted into a capped balance', () => {
    // The subtle one: a worker holding one capped job AND one daily job. Folding
    // both into a single total subtracts the daily payments from a ceiling they
    // were never drawn against, and the card reads "Over by" on an untouched cap.
    [['js/pm-admin.js', pmSrc, 'const capped   = cs.filter'],
     ['js/portal-app.compiled.js', read('js/portal-app.compiled.js'), 'const capped = p.jobs.filter((r) => r.capped)']]
      .forEach(([f, src, marker]) =>
        ok(src.indexOf(marker) !== -1,
           f + ': the worker card sums capped and daily jobs together again'));
  });
}

// == R. THE SOA CONTRACT BAND — ONE DOCUMENT, TWO LEDGERS ===========
// Project Control's Statement of Account (printWorkerLaborSOA, invoice-module)
// and Project Management's (_pmContractSOA, pm-admin) are the SAME document over
// two different payment ledgers. The band and its status pill are therefore
// built by one shared helper in print-utils.js — two copies drifted before, and
// PM's copy was missing the band entirely.
//
// This is a PRINTED CONTRACT DOCUMENT, so the rule is about what it may CLAIM.
// The bug that prompted this: a DAILY contract printed "Napagkasunduan ₱0.00"
// with "Lampas / Over cap ₱2,000.00" under it — an overpayment claimed against
// a cap that does not exist.
console.log('\nR. The SOA contract band');
{
  const printSrc = read('js/print-utils.js');
  const band = evalWith(
    slice(printSrc, 'window.dacsContractStat = function', 'window.dacsStatementSigns', 'js/print-utils.js'),
    { window: {} }, ['window']).window;

  test('a capped contract states contract, paid and still-to-pay', () => {
    // Arturo Quines from the reported screenshot: 75,000 agreed, 46,500 paid.
    const s = band.dacsContractStat({ jobs: 1, agreed: 75000, paid: 46500 });
    eq(s.remaining, 28500, 'still to pay');
    eq(Math.round(s.pct), 62, 'percent paid');
    eq(s.label, 'Ongoing · 62%', 'status pill');
  });

  test('the band renders the bar and all three figures', () => {
    const html = band.dacsContractBand({ jobs: 1, agreed: 75000, paid: 46500 });
    ok(/ws-contract-fill[^>]*width:62\.0%/.test(html), 'the progress bar is gone or misfilled');
    ['Kabuuang kontrata', 'Nabayaran na', 'Natitira / Still to pay'].forEach((k) =>
      ok(html.indexOf(k) !== -1, 'the band lost "' + k + '"'));
  });

  test('a DAILY contract never claims an over cap', () => {
    // The exact reported case: 2,000 paid, no agreed total.
    const st = { jobs: 1, agreed: 0, paid: 2000, daily: true };
    const s = band.dacsContractStat(st);
    const html = band.dacsContractBand(st);
    eq(s.remaining, 0, 'a daily contract must not compute a balance');
    ok(s.over === false, 'a daily contract went over a cap it does not have');
    ok(!/[Oo]ver cap/.test(html), 'the band printed an over-cap claim against no cap');
    ok(!/ws-contract-bar/.test(html), 'a progress bar implies a target — a daily hire has none');
    eq(s.label, 'Daily basis', 'status pill');
  });

  test('a DAILY band still reports the running total', () =>
    // It is the one figure that matters on an uncapped hire; omitting the band
    // outright (the old `agreed > 0` gate) would have dropped it.
    ok(band.dacsContractBand({ jobs: 1, agreed: 0, paid: 2000, daily: true })
        .indexOf('2,000.00') !== -1, 'the daily band does not state what was paid'));

  test('a worker with NO contract gets no band at all', () =>
    // Zeros in a contract band read as an agreement for nothing.
    eq(band.dacsContractBand({ jobs: 0, agreed: 0, paid: 5000 }), '',
       'a plain payroll worker is being given a contract band'));

  test('a genuine over-cap still says so', () => {
    const s = band.dacsContractStat({ jobs: 1, agreed: 10000, paid: 12000 });
    eq(s.label, 'Over cap', 'status pill');
    eq(s.remaining, -2000, 'over by');
    ok(/st-over/.test(band.dacsContractBand({ jobs: 1, agreed: 10000, paid: 12000 })),
       'the over-cap colour state is gone');
  });

  test('BOTH statements render the band, from the SHARED helper', () => {
    // PM had no band at all before this. If either file rebuilds its own, the
    // two documents drift — which is how they got out of step.
    [['js/invoice-module.js', read('js/invoice-module.js'), '${_contractBand}'],
     ['js/pm-admin.js', pmSrc, '${contractBand}']].forEach(([f, src, interp]) => {
      ok(src.indexOf('window.dacsContractBand(') !== -1, f + ' does not build the contract band');
      ok(src.indexOf('window.dacsContractStat(') !== -1, f + ' does not use the shared status helper');
      ok(src.indexOf('ws-contract-fill') === -1, f + ' rebuilt its own band — the two will drift');
      // Building it is not printing it: the band has to be interpolated into
      // the document, immediately after the Kalagayan / Status band.
      ok(src.indexOf(interp) !== -1, f + ' builds the band but never puts it on the page');
      ok(src.indexOf('Kalagayan / Status') < src.indexOf(interp),
         f + ' prints the band above the status band — the two must read top-down');
    });
  });

  test('PC excludes daily jobs from the agreed total it passes in', () =>
    // A worker holding one capped and one daily job: summing both agreed totals
    // would state a ceiling nobody set for the daily half.
    ok(read('js/invoice-module.js').indexOf('_isD(c) ? 0 : (parseFloat(c.agreedAmount) || 0)') !== -1,
       'the PC statement is summing a daily contract into the agreed total'));

  test('PM’s totals stack states no cap instead of a zero one', () => {
    const soa = slice(pmSrc, 'Napagkasunduan / Agreed amount', 'Kabuuang Bayad', 'js/pm-admin.js');
    ok(soa.indexOf('isDaily') !== -1,
       'the PM totals stack prints a flat agreed amount — a daily job shows ₱0.00 and then "Over cap"');
  });
}

// == S. THE DAILY-EXPENSES AMOUNT FIELD =============================
// Cosmetic on the face of it — thousand separators while typing — but this box
// is where a PM labor/materials peso ENTERS the system, so the only thing that
// really matters is that what it displays still parses back to the same number.
// A separator the reader does not strip would turn 22,222 into 22.
console.log('\nS. The daily-expenses amount field');
{
  const fmt = evalWith(
    slice(pmSrc, 'function _pmFmtAmountInput(', 'window.pmWeekAmountChanged', 'js/pm-admin.js'),
    {}, ['_pmFmtAmountInput'])._pmFmtAmountInput;
  // A minimal stand-in for the input element: the formatter reads .value and
  // .selectionStart and writes both back.
  const el = (v) => ({ value: v, selectionStart: String(v).length, setSelectionRange(a) { this.caret = a; } });
  const show = (v) => { const e = el(v); fmt(e); return e.value; };
  // The EXACT expression pmWeekAddEntry and _pmUpdateContractSplitPreview use.
  const parse = (v) => parseInt(String(v).replace(/[^0-9]/g, ''), 10) || 0;

  test('the field shows separators', () => {
    eq(show('22222'), '22,222', 'the reported case');
    eq(show('1234567'), '1,234,567', 'millions');
    eq(show('999'), '999', 'under a thousand is untouched');
  });

  test('ROUND TRIP: what is displayed parses back to what was typed', () =>
    // The one that protects the money: format then parse must be identity.
    ['1', '999', '1000', '22222', '1234567', '100000000'].forEach((n) =>
      eq(parse(show(n)), Number(n), 'formatting changed the value of ' + n)));

  test('the amount readers strip separators — both of them', () =>
    // pmWeekAddEntry writes the entry; _pmUpdateContractSplitPreview drives the
    // split preview. If either stopped stripping, a comma would truncate the
    // amount and Labor would silently drop pesos.
    eq((pmSrc.match(/parseInt\(String\(amtEl\.value\)\.replace\(\/\[\^0-9\]\/g, ?''\), 10\)/g) || []).length, 2,
       'an amount reader stopped stripping separators'));

  test('empty and zero stay exactly as they are', () => {
    eq(show(''), '', 'empty must not become 0');
    eq(show('0'), '0', 'zero is left alone');
  });

  test('the field is INTEGER-only, matching what actually gets saved', () => {
    // The readers parseInt after stripping every non-digit, so "1234.50" was
    // already being stored as 123450 — the field just used to hide it. Dropping
    // the point makes the display agree with the saved value.
    eq(show('1234.50'), '123,450', 'the decimal point is no longer dropped in the field');
    eq(parse(show('1234.50')), parse('1234.50'), 'the field and the saver disagree about a typed decimal');
  });

  test('junk keystrokes cannot inject characters', () =>
    eq(show('abc12x3'), '123', 'a non-digit survived into the amount field'));

  test('editing an entry re-formats the saved amount', () => {
    // Loading 22222 back into the box must show 22,222, not a bare number —
    // otherwise the field looks different depending on how you got there.
    const load = slice(pmSrc, "const amtEl  = document.getElementById('pm-week-amount');\n    if (amtEl)", 'daysEl', 'js/pm-admin.js');
    ok(load.indexOf('_pmFmtAmountInput(amtEl)') !== -1,
       'the edit path loads the amount unformatted');
  });

  // ── The two CAP fields use the DECIMAL formatter ──
  // pmLcAmount (labor cap) and pmOcAmount (Out Source cap) are read with
  // parseFloat after stripping commas, so centavos are real on them — unlike the
  // daily-expenses box above. They take fmtBudgetInput, not _pmFmtAmountInput;
  // pairing either field with the wrong formatter silently changes the amount.
  const budgetFmt = evalWith(
    slice(expensesSrc, 'function fmtBudgetInput(', '// ── Overview: global all-expenses', 'js/expenses-module.js'),
    {}, ['fmtBudgetInput']).fmtBudgetInput;
  const showB = (v) => { const e = { value: v, selectionStart: String(v).length, setSelectionRange() {} }; budgetFmt(e); return e.value; };
  const parseCap = (v) => parseFloat(String(v || '').replace(/,/g, '')) || 0;

  test('both PM cap fields format while typing', () => {
    const html = read('admin.html');
    ['pmLcAmount', 'pmOcAmount'].forEach((id) => {
      const tag = html.slice(html.indexOf('id="' + id + '"') - 200, html.indexOf('id="' + id + '"') + 200);
      ok(/oninput="fmtBudgetInput\(this\)"/.test(tag), id + ' does not format while typing');
    });
  });

  test('CAP ROUND TRIP: centavos survive the separators', () =>
    // The reason these two do NOT use the integer formatter: 1,234.50 must stay
    // 1234.5, not become 123450.
    [['55000', 55000], ['1234567', 1234567], ['1234.50', 1234.5], ['0.75', 0.75]].forEach(([typed, want]) =>
      eq(parseCap(showB(typed)), want, 'formatting changed the cap typed as ' + typed)));

  test('the cap savers still strip separators — both of them', () =>
    eq((pmSrc.match(/parseFloat\(\(document\.getElementById\('pm(?:Lc|Oc)Amount'\)\.value \|\| ''\)\.replace\(\/,\/g, ''\)\)/g) || []).length, 2,
       'a cap saver stopped stripping separators — a comma would truncate the cap'));

  test('the edit-populate path agrees with the typed format', () =>
    // pmLcOpenEdit / pmOcOpenEdit fill the box with toLocaleString. That must
    // parse back to the stored cap, or opening and saving a contract unchanged
    // would move its number.
    [55000, 1234.5].forEach((n) =>
      eq(parseCap(Number(n).toLocaleString('en-PH')), n, 'the edit path mangles a cap of ' + n)));
}

// == T. DIRECT-COST BREAKDOWN → DATA VIEW ===========================
// Each row of the Overview's Direct-cost breakdown opens the Data View filtered
// to its OWN category. No new filtering is introduced — the rows set the same
// `_pmDvFilter` the chips already set — so what has to hold is that each row is
// wired to the category it is labelled with. A row labelled Materials that
// opened the Labor entries would be worse than no link at all.
console.log('\nT. Direct-cost breakdown → Data View');
{
  // The category keys the Data View actually understands, read from its own
  // declaration rather than restated here.
  const KEYS = ['all', 'labor', 'materials', 'both', 'overhead'];

  test('the Data View still filters by these exact keys', () =>
    ok(pmSrc.indexOf("let _pmDvFilter = 'all';      // all | labor | materials | both") !== -1,
       'the Data View filter keys changed — the breakdown rows may now point at nothing'));

  test('every breakdown row opens its OWN category', () => {
    // Pairs the row's visible LABEL with the key it passes, so a copy-paste that
    // sends Materials to 'labor' fails here.
    const want = { 'Labor': 'labor', 'Materials': 'materials', 'Out Source': 'both', 'Indirect Cost': 'overhead' };
    const found = {};
    [...pmSrc.matchAll(/bdRow\('([^']+)'[\s\S]{0,320}?'(labor|materials|both|overhead|all)'\)\}/g)]
      .forEach((m) => { found[m[1]] = m[2]; });
    Object.keys(want).forEach((label) => {
      ok(found[label], 'the "' + label + '" breakdown row passes no category at all');
      eq(found[label], want[label], 'the "' + label + '" row opens the wrong category');
    });
    eq(Object.keys(found).length, 4, 'a breakdown row was added or lost without wiring');
  });

  test('the rows add up to the total shown under them', () => {
    // The total always included indirect cost, but no row showed it, so the card
    // read ₱369,319 of rows under a ₱385,303 total (fixed 2026-12-19).
    const { _pmOvBreakdown } = evalWith(
      slice(pmSrc, 'function _pmOvBreakdown(bills) {', '\n}\n', 'js/pm-admin.js') + '\n}',
      {}, ['_pmOvBreakdown']);
    const bd = _pmOvBreakdown([
      { labor: 158700, materials: 210619, combined: 88010, overhead: 15984 },
      { labor: 100, materials: 0, entries: [{ type: 'labor', amount: 100 }, { type: 'overhead', amount: 50 }] },
    ]);
    eq(bd.overhead, 16034, 'indirect cost, stored field and line entries');
    eq(bd.overheadCount, 2, 'indirect entry count');
    eq(bd.labor + bd.materials + bd.combined + bd.overhead, bd.direct, 'rows vs total');
  });

  test('the Indirect Cost row follows the date range like the others', () =>
    // Drawn once, then refreshed by id in pmOvApplyRange. A missed setter leaves
    // the all-time figure standing beside this week's labor.
    ["setAmt('pm-ov-indirect',", "setBpct('pm-ov-indirect-bpct',", "setCnt('pm-ov-indirect-cnt',",
     "_pmSet('pm-ov-indirect-pct',", "setSeg('pm-ov-seg-indirect',"].forEach((call) =>
      ok(pmSrc.indexOf(call) !== -1, 'pmOvApplyRange never refreshes ' + call)));

  test('the Direct cost total opens every category', () =>
    ok(/pmOvViewData\('all'\)/.test(pmSrc),
       'the total row does not open the unfiltered Data View'));

  test('an unknown category falls back to "all", never to a blank view', () => {
    // pmOvViewData is called from inline onclick attributes; a typo there would
    // otherwise set a filter that matches no entry and show an empty page.
    const fn = evalWith(
      'let _pmDvFilter, _pmDvQuery, _pmDvResizeBound = true;\n'
      + 'const window = { addEventListener() {}, scrollTo() {} };\n'
      + 'const document = { querySelectorAll: () => [], getElementById: () => null };\n'
      + 'function _pmDvRender() {}\n'
      + slice(pmSrc, 'window.pmOvViewData = function(filter) {', '\n};\n', 'js/pm-admin.js').replace('window.pmOvViewData =', 'const _open =')
      + '\n};\nfunction _read(){ return _pmDvFilter; }',
      {}, ['_open', '_read']);
    KEYS.forEach((k) => { fn._open(k); eq(fn._read(), k, 'a valid key was rejected: ' + k); });
    [undefined, '', 'LABOR', 'materails', null].forEach((bad) => {
      fn._open(bad);
      eq(fn._read(), 'all', 'an unknown key (' + JSON.stringify(bad) + ') was accepted as a filter');
    });
  });

  test('the rows are reachable by KEYBOARD, not just the mouse', () =>
    // A div with an onclick is mouse-only. These are real navigation, so they
    // carry role=button, tabindex and an Enter/Space handler.
    ['role="button"', 'tabindex="0"', "event.key==='Enter'"].forEach((bit) =>
      ok(pmSrc.indexOf(bit) !== -1, 'the breakdown rows lost ' + bit)));

  test('the rows LOOK clickable', () => {
    const css = read('css/pm-admin.css');
    ok(/\.pm-ov-bdrow[^}]*cursor: pointer/.test(css), 'no pointer cursor — the rows do not read as clickable');
    ok(/\.pm-ov-bdrow:hover/.test(css), 'no hover state');
    ok(/\.pm-ov-bdrow:focus-visible/.test(css), 'no focus ring — keyboard users cannot see where they are');
  });

  test('the live-updated element ids are untouched', () =>
    // The amounts, bars and counts are refreshed in place by id after the card
    // is built. Wrapping the row must not have renamed any of them.
    ['pm-ov-labor', 'pm-ov-materials', 'pm-ov-combined', 'pm-ov-direct',
     'pm-ov-seg-labor', 'pm-ov-seg-materials', 'pm-ov-seg-combined',
     'pm-ov-labor-cnt', 'pm-ov-materials-cnt', 'pm-ov-combined-cnt',
     'pm-ov-indirect', 'pm-ov-seg-indirect', 'pm-ov-indirect-cnt'].forEach((id) =>
      ok(pmSrc.indexOf("'" + id + "'") !== -1, 'the breakdown lost the id ' + id)));

  // -- Project costs page + its printed report (redesign 19 Dec 2026) --------
  // The old page left indirect cost out of its day totals and its total, so the
  // Overhead view printed "TOTAL · UNDEFINED ₱0.00" for ₱15,984 of entries and
  // "All" came up short by the same amount. These read the live helpers.
  const dv = evalWith(
    slice(pmSrc, "const PM_ENTRY_TYPES = ['labor'", '\nlet _pmWeekStagedReceipts', 'js/pm-admin.js')
    + slice(pmSrc, '// ── Project costs: pure helpers', '// ── end of Project costs helpers ──', 'js/pm-admin.js')
    + slice(pmSrc, 'function _esc(str) {', 'function _nextFriday', 'js/pm-admin.js'),
    {}, ['_pmDvModel', '_pmDvReportHtml', '_pmDvCatName']);
  const dvBills = [
    { weekEndingDate: '2026-12-02', entries: [
      { type: 'both', details: 'Concordia Cabarles', amount: 10000 },
      { type: 'both', details: 'Jason Sanchez', amount: 5000 },
      { type: 'overhead', details: 'Site Supervision', amount: 6000 },
      { type: 'labor', details: 'Mason', amount: 1200 } ] },
    { weekEndingDate: '2026-12-17', entries: [
      { type: 'overhead', details: 'Delivery Fee', amount: 94 },
      { type: 'materials', details: 'Cement', amount: 2500.5 } ] },
  ];
  const dvCtx = { project: 'Sample', rangeLabel: 'All time', isAllTime: true, printed: 'December 19, 2026', logo: '/x.png' };

  test('Project costs: the Indirect Cost view totals its own entries', () => {
    const m = dv._pmDvModel(dvBills, 'overhead', '');
    eq(m.shownTotal, 6094, 'Indirect Cost total');
    eq(m.catTotal, 6094, 'Indirect Cost box');
    eq(m.shownCount, 2, 'Indirect Cost entries');
    m.days.forEach((d) => eq(d.total, d.entries.reduce((s, e) => s + e.amount, 0), 'a day total'));
  });

  test('Project costs: "All costs" counts indirect cost exactly once', () => {
    const m = dv._pmDvModel(dvBills, 'all', '');
    eq(m.grand, 24794.5, 'all costs');
    eq(m.shownTotal, m.grand, 'the table total vs the All costs box');
    eq(m.cats.labor.amount + m.cats.materials.amount + m.cats.both.amount + m.cats.overhead.amount, m.grand, 'boxes vs total');
    eq(m.days[0].date, '2026-12-17', 'newest day first');
  });

  test('Project costs: a search narrows the table, never the boxes', () => {
    const m = dv._pmDvModel(dvBills, 'all', '10,000');
    eq(m.shownCount, 1, '"10,000" finds the 10000 entry');
    eq(m.grand, 24794.5, 'the boxes ignore the search');
    eq(dv._pmDvModel(dvBills, 'both', 'jason').shownTotal, 5000, 'a name search');
    eq(dv._pmDvModel(dvBills, 'nonsense', '').filter, 'all', 'an unknown category falls back to all');
  });

  test('Project costs: every category prints a named report and its real total', () => {
    const titles = { all: 'Project Cost Report', labor: 'Labor Report', materials: 'Materials Report',
                     both: 'Out Source Report', overhead: 'Indirect Cost Report' };
    Object.keys(titles).forEach((k) => {
      const m = dv._pmDvModel(dvBills, k, '');
      const html = dv._pmDvReportHtml(m, dvCtx);
      ok(html.indexOf('<h1>' + titles[k] + '</h1>') !== -1, k + ' prints the wrong title');
      ok(!/undefined/i.test(html), k + ' prints "undefined"');
      const total = '₱' + m.shownTotal.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      ok(html.indexOf('<td class="r g">' + total + '</td>') !== -1, k + ' prints the wrong total (want ' + total + ')');
    });
  });

  test('Project costs: the printed total is not a repeating <tfoot>', () => {
    // A <tfoot> repeats at the foot of every printed page, so a long report
    // would show the grand total under page 1's entries.
    const html = dv._pmDvReportHtml(dv._pmDvModel(dvBills, 'all', ''), dvCtx);
    ok(html.indexOf('<tfoot') === -1, 'the report total moved into a <tfoot>');
  });

  test('Project costs: names typed by the office are escaped on the printout', () => {
    const m = dv._pmDvModel([{ weekEndingDate: '2026-12-01', entries: [{ type: 'labor', details: '<img src=x onerror=alert(1)>', amount: 1 }] }], 'all', '');
    const html = dv._pmDvReportHtml(m, Object.assign({}, dvCtx, { project: '<b>P</b>' }));
    ok(html.indexOf('<img src=x') === -1 && html.indexOf('<b>P</b>') === -1, 'raw HTML reached the printout');
  });

  // -- Download PDF (19 Dec 2026): the same report, cut into A4 sheets --------
  const dvp = evalWith(
    slice(pmSrc, "const PM_ENTRY_TYPES = ['labor'", '\nlet _pmWeekStagedReceipts', 'js/pm-admin.js')
    + slice(pmSrc, '// ── Project costs: pure helpers', '// ── end of Project costs helpers ──', 'js/pm-admin.js')
    + slice(pmSrc, 'function _esc(str) {', 'function _nextFriday', 'js/pm-admin.js'),
    {}, ['_pmDvModel', '_pmDvReportParts', '_pmDvReportHtml', '_pmDvPaginate', '_pmDvSheetHtml', '_pmDvFileName', 'PM_DV_PDF_USABLE']);
  // Every row exactly once, in order, from the sheets _pmDvPaginate returns.
  const dvRowsOf = (sheets) => [].concat(...sheets.map((s) => [].concat(...s.segs.map((g) => {
    const out = []; for (let i = g.from; i < g.to; i++) out.push(g.day + ':' + i); return out; }))));
  const dvAllRows = (rows) => [].concat(...rows.map((r, d) => r.map((_, i) => d + ':' + i)));
  const dvH = (rows) => ({ head: 330, thead: 30, total: 50, close: 120, rows });
  const U = 1011;

  test('Download PDF: a short report is one sheet with its total and sign-off', () => {
    const rows = [[36, 36], [36]];
    const sheets = dvp._pmDvPaginate(dvH(rows), U);
    eq(sheets.length, 1, 'sheets');
    ok(sheets[0].head && sheets[0].end, 'the one sheet has the letterhead and the total');
    eq(dvRowsOf(sheets).join(), dvAllRows(rows).join(), 'rows');
  });

  test('Download PDF: a long report keeps every row once and every day whole', () => {
    const rows = []; for (let d = 0; d < 40; d++) rows.push(new Array(1 + (d % 4)).fill(36));
    const sheets = dvp._pmDvPaginate(dvH(rows), U);
    ok(sheets.length > 2, 'a 100-entry report fits on ' + sheets.length + ' sheet(s)?');
    eq(dvRowsOf(sheets).join(), dvAllRows(rows).join(), 'a row was lost, repeated or moved');
    // The first day after the summary may run on; no other day is split.
    const seen = {};
    sheets.forEach((s) => s.segs.forEach((g) => { seen[g.day] = (seen[g.day] || 0) + 1; }));
    Object.keys(seen).forEach((d) => ok(seen[d] === 1 || d === '0', 'day ' + d + ' split across sheets'));
    sheets.forEach((s, n) => {
      let used = (s.head ? 330 : 0) + 30 + (s.end ? 50 + 120 : 0);
      s.segs.forEach((g) => { used += rows[g.day].slice(g.from, g.to).reduce((a, b) => a + b, 0); });
      ok(used <= U, 'sheet ' + (n + 1) + ' overflows (' + used + 'px of ' + U + ')');
      eq(!!s.head, n === 0, 'letterhead only on sheet 1');
      eq(!!s.end, n === sheets.length - 1, 'the total only on the last sheet');
    });
    ok(sheets[sheets.length - 1].segs.length > 0, 'the total stands alone on the last sheet');
  });

  test('Download PDF: a day longer than a sheet runs on, marked "continued"', () => {
    const rows = [[36], new Array(40).fill(36), [36]];
    const sheets = dvp._pmDvPaginate(dvH(rows), U);
    eq(dvRowsOf(sheets).join(), dvAllRows(rows).join(), 'rows');
    const m = dvp._pmDvModel([{ weekEndingDate: '2026-12-01', entries: new Array(3).fill(0).map((_, i) => ({ type: 'labor', details: 'W' + i, amount: 10 })) }], 'labor', '');
    const p = dvp._pmDvReportParts(m, dvCtx);
    const tail = p.dayHtml(0, 1, 3);
    ok(tail.indexOf('continued') !== -1, 'the run-on part has no "continued" date');
    ok(tail.indexOf('₱30.00') !== -1, 'the day total moved off the day\'s last row');
    ok(p.dayHtml(0, 0, 1).indexOf('₱30.00') === -1, 'the day total printed before the day ended');
  });

  test('Download PDF: the sheets hold the printed report\'s rows, total and page numbers', () => {
    const many = [];
    for (let d = 1; d <= 28; d++) many.push({ weekEndingDate: '2026-11-' + String(d).padStart(2, '0'),
      entries: [{ type: 'both', details: 'Crew ' + d, amount: 1000 + d }, { type: 'overhead', details: 'Fee ' + d, amount: 50 }] });
    const m = dvp._pmDvModel(many, 'all', '');
    const p = dvp._pmDvReportParts(m, dvCtx);
    const sheets = dvp._pmDvPaginate({ head: 330, thead: 30, total: 50, close: 120,
      rows: m.days.map((d) => d.entries.map(() => 36)) }, dvp.PM_DV_PDF_USABLE);
    const html = sheets.map((s, n) => dvp._pmDvSheetHtml(p, s, n + 1, sheets.length));
    const all = html.join('');
    eq((all.match(/<tbody class="day">/g) || []).length >= m.days.length, true, 'days');
    eq((all.match(/<tr><td>/g) || []).length, m.shownCount, 'entry rows across the sheets');
    eq((all.match(/<td class="r g">/g) || []).length, 1, 'the total prints once');
    ok(html[html.length - 1].indexOf('<td class="r g">' + '₱' + m.shownTotal.toLocaleString('en-PH', { minimumFractionDigits: 2 }) + '</td>') !== -1, 'the last sheet has the real total');
    html.forEach((h, n) => {
      ok(h.indexOf('<thead>') !== -1, 'sheet ' + (n + 1) + ' has no column headings');
      ok(h.indexOf('Page ' + (n + 1) + ' of ' + html.length) !== -1, 'sheet ' + (n + 1) + ' page number');
    });
    ok(all.indexOf('<tfoot') === -1 && !/undefined/i.test(all), 'tfoot or "undefined" on the PDF');
    // Print and PDF are cut from the same pieces, so they cannot disagree.
    const printed = dvp._pmDvReportHtml(m, dvCtx);
    ok(printed.indexOf(p.head) !== -1 && printed.indexOf(p.total) !== -1, 'Print report and Download PDF drifted apart');
  });

  test('Download PDF: the file is named after the report, project and local day', () => {
    eq(dvp._pmDvFileName(dvp._pmDvModel(dvBills, 'both', ''), 'Sample Residence', '2026-12-19'),
      'Out-Source-Report-Sample-Residence-2026-12-19.pdf', 'out source');
    eq(dvp._pmDvFileName(dvp._pmDvModel(dvBills, 'all', ''), '', '2026-12-19'),
      'Project-Cost-Report-2026-12-19.pdf', 'no project name');
    eq(dvp._pmDvFileName(dvp._pmDvModel(dvBills, 'overhead', ''), '  <Rosa / Unit 3>  ', '2026-12-19'),
      'Indirect-Cost-Report-Rosa-Unit-3-2026-12-19.pdf', 'odd characters');
    const dl = slice(pmSrc, 'window.pmDvDownload = async function', '\n};', 'js/pm-admin.js');
    ok(dl.indexOf('toISOString') === -1 && dl.indexOf('_pmDateStr(new Date())') !== -1,
      'the file date must be the local day (PH is UTC+8)');
  });

  test('Download PDF: the square logo is never sized by object-fit', () => {
    // html2canvas ignores object-fit: an 80x56 box stretched the logo in the file.
    const css = slice(pmSrc, 'const PM_DV_REPORT_CSS = `', '`;', 'js/pm-admin.js');
    ok(css.indexOf('object-fit') === -1, 'object-fit in the report stylesheet');
    const img = /\.hd img\{width:(\d+)px;height:(\d+)px;/.exec(css);
    ok(img && img[1] === img[2], 'the logo box must be square, like the logo');
  });
}

// == U. EVERY WRITTEN FIELD HAS A REAL COLUMN =======================
// CLAUDE.md's hard rule: the shim maps camelCase straight to snake_case, so
// writing a field whose column does not exist fails the WHOLE statement — not
// just that field. Editing a billing period wrote `isPresident`, `projects` has
// no is_president column, and every edit died with "Failed to update project."
// while silently discarding the month/year/funding change the user made.
//
// `projects` is the billing period (CLAUDE.md), so this is money plumbing: a
// funding type that will not save is a period charged to the wrong pool.
console.log('\nU. Every written field has a real column');
{
  // The columns `projects` actually has, read from the migration that creates
  // it. No later migration alters the table.
  const sql = read('supabase/migrations/0001_init.sql');
  const body = slice(sql, 'create table projects (', ');', 'supabase/migrations/0001_init.sql');
  const columns = body.split('\n').slice(1)
    .map((l) => (l.trim().match(/^([a-z_]+)\s/) || [])[1])
    .filter(Boolean);
  const snake = (f) => f.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
  // The shim renames the owner field; everything else is a plain camel→snake.
  const ALIAS = { userId: 'owner_id' };
  const col = (f) => ALIAS[f] || snake(f);

  test('the projects table has the columns we think it has', () =>
    ['month', 'year', 'funding_type', 'billing_number', 'folder_id', 'owner_id']
      .forEach((c) => ok(columns.indexOf(c) >= 0, 'projects lost the column ' + c)));

  test('there is still NO is_president column', () =>
    // If someone adds one, this test should be deleted along with the derived
    // reads — not left passing while two sources of truth drift apart.
    ok(columns.indexOf('is_president') === -1,
       'an is_president column appeared — president-funded is DERIVED from funding_type, not stored'));

  test('editing a billing period writes only real columns', () => {
    const upd = slice(expensesSrc, "await db.collection('projects').doc(id).update({", '});', 'js/expenses-module.js');
    // KEYS only. Splitting on commas and taking the left of each ":" avoids
    // matching the VALUE in `fundingType: funding`, which would otherwise be
    // reported as a phantom "funding" column and hide the real offender.
    const fields = upd.split('{')[1].split(',')
      .map((part) => (part.split(':')[0] || '').trim())
      .filter((f) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(f));
    ok(fields.length > 0, 'could not read the update payload — the marker moved');
    ok(fields.indexOf('month') >= 0 && fields.indexOf('fundingType') >= 0,
       'the payload parser is not seeing the real keys: ' + JSON.stringify(fields));
    fields.forEach((f) =>
      ok(columns.indexOf(col(f)) >= 0,
         'the period edit writes "' + f + '" → column ' + col(f) + ', which does not exist — the whole update will fail'));
  });

  test('creating a billing period writes only real columns', () => {
    // The create path was always correct; fencing it so the two stay in step.
    const add = slice(expensesSrc, 'userId: _uid(), month, year,', 'createdAt', 'js/expenses-module.js');
    ['userId', 'month', 'year', 'fundingType', 'billingNumber', 'folderId'].forEach((f) =>
      ok(columns.indexOf(col(f)) >= 0, 'the period create writes "' + f + '" with no column'));
    ok(add.indexOf('isPresident') === -1, 'the create path picked up the isPresident field too');
  });

  test('"president-funded" is derived from fundingType everywhere', () => {
    // Six readers already decide it this way. The fix relies on that: dropping
    // the stored copy is only safe while nothing reads one back.
    ok((expensesSrc.match(/fundingType === 'president'/g) || []).length >= 5,
       'the derived president check is disappearing — something may be reading a stored flag instead');
    const reads = expensesSrc.match(/[a-zA-Z_$][\w$]*\.isPresident\b/g) || [];
    eq(reads.length, 0, 'something now reads a STORED isPresident: ' + reads.join(', '));
  });
}

// ════════════════════════════════════════════════════════════════════
// V. A PM fee change re-bills overhead too
// ════════════════════════════════════════════════════════════════════
// PM overhead is a BILLABLE direct cost: the fee is charged on it
// (ARCHITECTURE §3). Changing a project's fee used to re-bill unpaid bills at
// labor + materials only, dropping the fee on overhead and leaving grandTotal
// short of directCostTotal + fee (found 2026-09-27; no live bill was hit).
console.log('\nV. A PM fee change re-bills overhead too');
{
  const { _pmRebillAmounts } = evalWith(
    slice(pmSrc, 'function _pmRebillAmounts(', 'async function _pmRecomputeUnpaidBills(', 'js/pm-admin.js'),
    {}, ['_pmRebillAmounts']);

  test('the fee is charged on overhead as well as labor and materials', () => {
    const r = _pmRebillAmounts({ labor: 100, materials: 200, overhead: 50 }, 10);
    eq(r.direct, 350);
    eq(r.fee, 35, 'fee on 350, not on 300');
    eq(r.grand, 385, 'was 330 before the fix');
  });

  test('re-billing matches what the bill was first saved with', () => {
    // _pmWeekTotals: direct = labor + mats (incl. combined) + overhead.
    const saved = { labor: 1000, materials: 500, combined: 200, overhead: 300,
                    directCostTotal: 1800, managementFee: 270, grandTotal: 2070 };
    const r = _pmRebillAmounts(saved, 15);
    eq(r.direct, saved.directCostTotal, 'combined is already inside materials, not added twice');
    eq(r.fee, saved.managementFee);
    eq(r.grand, saved.grandTotal);
  });

  test('a bill with no overhead is unchanged by the fix', () => {
    eq(_pmRebillAmounts({ labor: 100, materials: 200 }, 10).grand, 330);
  });

  test('the recompute uses the shared rule, not its own sum', () => {
    const body = slice(pmSrc, 'async function _pmRecomputeUnpaidBills(', '\n}\n', 'js/pm-admin.js');
    ok(body.indexOf('_pmRebillAmounts(') !== -1, 'recompute no longer calls _pmRebillAmounts');
    ok(!/\(b\.labor \|\| 0\) \+ \(b\.materials \|\| 0\)/.test(body), 'recompute has its own labor+materials sum again');
  });
}

// ════════════════════════════════════════════════════════════════════
// W. An indirect worker's burden never draws down a pakyaw contract
// ════════════════════════════════════════════════════════════════════
// "Overhead pay never draws down a pakyaw contract" (CLAUDE.md). A coordinator's
// SSS is Overhead (_isOverheadPay), but lcDrawsDown and both save paths only
// excluded laborType 'indirect', so the burden was counted as Overhead AND taken
// off the worker's balance (found 2026-09-27; no live row was hit).
console.log('\nW. An indirect worker\'s burden never draws down a pakyaw contract');
{
  const L = evalWith(
    slice(expensesSrc, 'function lcDrawsDown(', '\n// Paid-to-date', 'js/expenses-module.js'),
    {}, ['lcIsOverheadPay', 'lcDrawsDown']);
  const P = evalWith(slice(portalSrc, 'function _isOverheadPay(', '\n}\n', 'js/portal-app.compiled.js') + '\n}',
    {}, ['_isOverheadPay']);

  test('indirect burden does not draw down; direct burden still does', () => {
    eq(L.lcDrawsDown({ laborType: 'liability', liabilityFor: 'indirect' }), false, 'the bug');
    eq(L.lcDrawsDown({ laborType: 'liability', liabilityFor: 'direct' }), true);
    eq(L.lcDrawsDown({ laborType: 'indirect' }), false);
    eq(L.lcDrawsDown({ laborType: 'direct' }), true);
  });

  test('a legacy liability row with no liabilityFor stays direct burden', () => {
    eq(L.lcDrawsDown({ laborType: 'liability' }), true, 'no legacy balance may move');
  });

  test('drawdown and the money model agree on every tag', () => {
    // The portal maps laborType → type; the rule must be the same one.
    [['direct', null], ['indirect', null], ['liability', 'direct'],
     ['liability', 'indirect'], ['liability', null]].forEach(([t, f]) =>
      eq(L.lcIsOverheadPay(t, f), P._isOverheadPay({ type: t, liabilityFor: f }),
         t + '/' + f + ': drawdown and Overhead disagree'));
  });

  test('both save paths and the picker use the shared predicate', () => {
    const create = slice(expensesSrc, 'const contractIds  =', '\n', 'js/expenses-module.js');
    ok(create.indexOf('lcIsOverheadPay(laborType, liabilityFor)') !== -1, 'create path: ' + create);
    const edit = slice(expensesSrc, 'const editContractId =', '\n', 'js/expenses-module.js');
    ok(edit.indexOf('lcIsOverheadPay(laborType, liabilityFor)') !== -1, 'edit path: ' + edit);
    const picker = slice(expensesSrc, 'window.payToggleContractForType = function(which) {', '\n};\n', 'js/expenses-module.js');
    ok(picker.indexOf('lcIsOverheadPay(') !== -1, 'picker does not use the shared predicate');
  });
}

// == Y. RECONCILIATION (0109, STAGE 4) READS AND POINTS =================
// The owner's Reconciliation tab, "Cover is right", "Bill checked", Project
// Control's "Paid now?" and the Reports note for months changed later never
// feed a money figure: no Spent / Earned / Profit function reads them, the
// tab writes no expense row, and a payment is never taken from "Paid with".
console.log('\nY. Reconciliation reads and points; a payment only from the person\'s choice');
{
  const recSrc = read('js/reconciliation-admin.js');
  const body = (src, name) => { const i = src.indexOf('function ' + name + '('); ok(i !== -1, name + ' not found'); return src.slice(i, src.indexOf('\n}\n', i) + 3); };
  test('no money function reads a Stage 4 helper', () => {
    for (const name of ['buildProject', '_projSpent', '_projEarned', '_projMargin', '_recognisedProfit', '_companyOverhead']) {
      ok(!/rec_|Reconciliation|_pcLateCostMove|_expPaidNow|_expSupplier/.test(body(portalSrc, name)), name + ' reads a Stage 4 helper');
    }
    ok(!/rec_|_pcLateCostMove|_expPaidNow/.test(body(expensesSrc, '_pcReportModel')), 'the report totals read a Stage 4 helper');
    ok(!/['"]rec_[a-z_]+['"]/.test(portalSrc) && !/['"]rec_[a-z_]+['"]/.test(expensesSrc), 'Project Control never calls a rec_ function');
  });
  test('the Reconciliation tab writes no expense row, payment, billing period or bill', () => {
    const browser = recSrc.slice(recSrc.indexOf('// ── Browser'));
    ok(!/\.from\(|\.collection\(|sbClient/.test(browser), 'direct table access');
    const writes = [...new Set([...browser.matchAll(/RA\.rpc\('([a-z_]+)'/g)].map(m => m[1])
      .filter(f => !/^rec_(purchase_places|waiting|review_lines|bills|money_out)$/.test(f)))].sort();
    eq(JSON.stringify(writes), JSON.stringify(['rec_accept_cover', 'rec_bill_check', 'rec_withdraw_cover']));
  });
  test('"Paid with" never becomes a payment: Not paid yet sends none, whatever "Paid with" says', () => {
    const f = evalWith(body(expensesSrc, '_expPayHowOf') + body(expensesSrc, '_expPaidNowPayments'),
      { _EXP_PAY_HOW: { cash: 1, gcash: 1, bank_transfer: 1, check: 1, other: 1 } }, ['_expPayHowOf', '_expPaidNowPayments']);
    for (const paidWith of ['', 'Cash', 'GCash', 'Maya', 'Lalamove', 'Bank Transfer', 'BDO', 'BPI', 'Metrobank', 'Cheque', 'Credit Card', 'Other']) {
      eq(f._expPaidNowPayments('none', 1000, '', 'company', f._expPayHowOf(paidWith), '2026-10-24').length, 0, paidWith);
    }
    eq(f._expPaidNowPayments('full', 1000, '', 'company', 'gcash', '2026-10-24')[0].amount, '1000', 'Paid in full: the total');
  });
}

// == Z. LINKED LABOR (0113) MOVES NO MONEY ==============================
// Linking a contract to a WorkMate account, the contract history, ending a
// contract and the worker's own view never feed a money figure: no Spent /
// Earned / Profit function reads a Linked Labor symbol, the drawdown (lcPaid /
// lcStats) never reads the link or the end, ending a contract marks nothing
// paid, and neither the browser module nor the migration writes payroll, an
// expense or a bill — apart from the merge's repoint of contract_id, which
// §N and ll_linked_labor G1 prove keeps every peso where it was.
console.log('\nZ. Linked Labor moves no money');
{
  const llSrc = read('js/linked-labor.js');
  const mig = read('supabase/migrations/0113_linked_labor.sql');
  const body = (src, name) => { const i = src.indexOf('function ' + name + '('); ok(i !== -1, name + ' not found'); return src.slice(i, src.indexOf('\n}\n', i) + 3); };
  const LLSYM = /workerId|worker_id|endedAt|ended_at|lc_events|LinkedLabor|_LL\b|ll_my_agreements|lc_link|_cardKey|_llTick/;
  test('no money function reads a Linked Labor symbol', () => {
    for (const name of ['buildProject', '_projSpent', '_projEarned', '_projMargin', '_recognisedProfit', '_companyOverhead', '_folderCompletion']) {
      ok(!LLSYM.test(body(portalSrc, name)), name + ' reads Linked Labor');
    }
    const drawdown = slice(expensesSrc, 'function lcDrawsDown', '// Worker names seen on this folder', 'expenses-module.js');
    ok(!LLSYM.test(drawdown), 'the drawdown (lcPaid / lcStats) reads Linked Labor');
  });
  test('ending a contract marks nothing paid: the balance ignores the end', () => {
    const pk = pakyaw([{ id: 'p1', contractId: 'c1', totalSalary: 20000, laborType: 'direct' }]);
    const c = { id: 'c1', agreedAmount: 50000 };
    eq(JSON.stringify(pk.lcStats({ ...c, endedAt: '2026-11-08T00:00:00Z', workerId: 'acct-1' })), JSON.stringify(pk.lcStats(c)));
    eq(pk.lcStats({ ...c, endedAt: '2026-11-08T00:00:00Z' }).remaining, 30000);
    eq(pk.lcStats({ ...c, endedAt: '2026-11-08T00:00:00Z' }).status, 'Ongoing');
  });
  test('linked-labor.js calls only its own functions and touches no money table', () => {
    const browser = llSrc.slice(llSrc.indexOf('// ── Browser half'));
    const rpcs = [...new Set([...browser.matchAll(/rpc\('([a-z_]+)'/g)].map(m => m[1]))].sort();
    eq(JSON.stringify(rpcs), JSON.stringify(['lc_delete', 'lc_edit', 'lc_end', 'lc_link', 'lc_link_candidates', 'lc_merge', 'lc_reopen', 'wk_me']));
    const tables = [...new Set([...browser.matchAll(/\.from\('([a-z_]+)'\)/g)].map(m => m[1]))].sort();
    eq(JSON.stringify(tables), JSON.stringify(['lc_events', 'profiles']));
    ok(!/collection\(/.test(browser), 'linked-labor.js writes through the shim');
  });
  test('0113 inserts no payroll, expense or bill; its one payroll write is the merge repoint', () => {
    ok(!/insert into (payroll|expenses|weekly_bills|invoices|payments|projects)\b/i.test(mig), '0113 inserts a money row');
    ok(!/update (expenses|weekly_bills|invoices|payments|projects)\b/i.test(mig), '0113 updates a money row');
    ok(!/delete from (payroll|expenses|weekly_bills|invoices|payments)\b/i.test(mig), '0113 deletes a money row');
    const payrollUpdates = [...mig.matchAll(/update payroll set ([^;]+);/g)].map(m => m[1]);
    eq(JSON.stringify(payrollUpdates), JSON.stringify(['contract_id = p_keeper where contract_id = any (v_others)']));
  });
}

// == AA. WORK READINESS (0124) MOVES NO MONEY ===========================
// Work Readiness decides what may be bought now; it never counts a peso. No
// Spent / Earned / Profit function mentions it, and 0124 reads no peso column
// outside the BOQ-percentage calculation (wr_boq_scopes), comments stripped.
// The verbatim copies of pur_cover_lines / pur_shopping_list and the wr_pur_*
// wrappers contain none of the listed words, so nothing else needs excluding.
console.log('\nAA. Work Readiness moves no money');
{
  // One function's own source: a one-line function ends at its line end, a block
  // function at the first "\n}\n". Loud SLICE NOT FOUND if either end is missing.
  const body = (src, name) => {
    const i = src.indexOf('function ' + name + '(');
    if (i === -1) throw new Error('SLICE NOT FOUND: function ' + name + ' in js/portal-app.compiled.js');
    let eol = src.indexOf('\n', i); if (eol === -1) eol = src.length;
    let end;
    if (/\}\s*$/.test(src.slice(i, eol))) end = eol;                       // one-liner
    else { const j = src.indexOf('\n}\n', i); if (j === -1) throw new Error('SLICE NOT FOUND: end of ' + name + ' in js/portal-app.compiled.js'); end = j + 2; }
    const out = src.slice(i, end);
    if (out.length <= 20) throw new Error('SLICE NOT FOUND: ' + name + ' slice is trivially short');
    return out;
  };
  const FOUR = ['_projSpent', '_projEarned', '_projMargin', '_recognisedProfit'];
  for (const fn of FOUR) {
    test(fn + ' mentions no Work Readiness symbol', () => {
      const s = body(portalSrc, fn);
      ok(s.startsWith('function ' + fn + '('), fn + ' slice does not start at its own declaration');
      ok((s.match(/\bfunction\s+[A-Za-z_$][\w$]*\s*\(/g) || []).length === 1, fn + ' slice contains another function declaration');
      ok(!/\bwr_|\bWR\./.test(s), fn + ' mentions Work Readiness');
    });
  }
  test('0124 reads no peso column outside the BOQ % calculation', () => {
    let mig = read('supabase/migrations/0124_work_readiness.sql').replace(/\r\n/g, '\n');
    // cut one whole function: from its own "create or replace function <name>(" to its closing $$;
    const cut = (src, name) => {
      const i = src.indexOf('create or replace function ' + name + '(');
      ok(i !== -1, 'SLICE NOT FOUND: function ' + name + ' in 0124');
      const j = src.indexOf('\n$$;', i);
      ok(j !== -1, 'SLICE NOT FOUND: end of ' + name + ' in 0124');
      return src.slice(0, i) + src.slice(j + 4);
    };
    mig = cut(mig, 'wr_boq_scopes');
    mig = mig.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');
    const hit = mig.match(/\b(amount|receipt_total|unit_price|materialRate|laborRate)\b/);
    ok(!hit, '0124 reads a peso column outside the BOQ % calculation: ' + (hit && hit[0]));
  });
  // 0125 (the review fixes) replaces wr_* functions only and does not redefine
  // wr_boq_scopes, so the whole file, comments stripped, must read no peso column.
  test('0125 reads no peso column and writes no money table', () => {
    const mig = read('supabase/migrations/0125_work_readiness_fixes.sql').replace(/\r\n/g, '\n')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');
    ok(mig.length > 1000, 'SLICE NOT FOUND: 0125 is empty');
    const hit = mig.match(/\b(amount|receipt_total|unit_price|materialRate|laborRate)\b/);
    ok(!hit, '0125 reads a peso column: ' + (hit && hit[0]));
    const w = mig.match(/\b(insert\s+into|update|delete\s+from)\s+(expenses|payroll|purchases|purchase_lines|purchase_line_covers|projects|project_budgets|overhead_expenses)\b/i);
    ok(!w, '0125 writes a money table: ' + (w && w[0]));
    ok(!/create or replace function\s+(?!wr_)/i.test(mig), '0125 replaces a function that is not wr_*');
  });
}

// == AB. MATERIALS QUOTATION (0127) MOVES NO MONEY ======================
// Supplier prices, picks and buy-list amounts are estimates. No Spent /
// Earned / Profit function, and no money module, may mention Materials
// Quotation; 0127 writes no money table and never touches the client
// Quotations (0045). Same slicing rule as §AA (loud SLICE NOT FOUND).
console.log('\nAB. Materials Quotation moves no money');
{
  const body = (src, name) => {
    const i = src.indexOf('function ' + name + '(');
    if (i === -1) throw new Error('SLICE NOT FOUND: function ' + name + ' in js/portal-app.compiled.js');
    let eol = src.indexOf('\n', i); if (eol === -1) eol = src.length;
    let end;
    if (/\}\s*$/.test(src.slice(i, eol))) end = eol;
    else { const j = src.indexOf('\n}\n', i); if (j === -1) throw new Error('SLICE NOT FOUND: end of ' + name + ' in js/portal-app.compiled.js'); end = j + 2; }
    const out = src.slice(i, end);
    if (out.length <= 20) throw new Error('SLICE NOT FOUND: ' + name + ' slice is trivially short');
    return out;
  };
  for (const fn of ['buildProject', '_projSpent', '_projEarned', '_projMargin', '_recognisedProfit', '_companyOverhead']) {
    test(fn + ' mentions no Materials Quotation symbol', () => {
      const s = body(portalSrc, fn);
      ok(s.startsWith('function ' + fn + '('), fn + ' slice does not start at its own declaration');
      ok(!/\bmq_|MaterialsQuotation/.test(s), fn + ' mentions Materials Quotation');
    });
  }
  test('the money modules never name an mq_ function', () => {
    for (const f of ['js/portal-app.compiled.js', 'js/expenses-module.js', 'js/overhead-module.js', 'js/billing-allocation.js']) {
      const src = read(f);
      ok(src.length > 1000, 'SLICE NOT FOUND: ' + f + ' is empty');
      ok(!/\bmq_[a-z_]+/.test(src) && !/MaterialsQuotation/.test(src), f + ' names Materials Quotation');
    }
  });
  test('0127 writes no money table and never touches the client quotations', () => {
    const mig = read('supabase/migrations/0127_materials_quotation.sql').replace(/\r\n/g, '\n')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');
    ok(mig.length > 1000, 'SLICE NOT FOUND: 0127 is empty');
    const w = mig.match(/\b(insert\s+into|update|delete\s+from)\s+(public\.)?(expenses|payroll|purchases|purchase_lines|purchase_line_covers|payments|purchase_payments|projects|project_budgets|overhead_expenses)\b/i);
    ok(!w, '0127 writes a money table: ' + (w && w[0]));
    ok(!/\bquotations?\b|quotation_/i.test(mig), '0127 names the client quotations');
  });
}

// == AC. SITE DAILY REPORT (0130) MOVES NO MONEY ========================
// A supervisor's daily report is a record of work, needs and photos. No Spent /
// Earned / Profit function, and no money module, may mention it; 0130 writes no
// money table. Same slicing rule as §AB (loud SLICE NOT FOUND).
console.log('\nAC. Site Daily Report moves no money');
{
  const body = (src, name) => {
    const i = src.indexOf('function ' + name + '(');
    if (i === -1) throw new Error('SLICE NOT FOUND: function ' + name + ' in js/portal-app.compiled.js');
    let eol = src.indexOf('\n', i); if (eol === -1) eol = src.length;
    let end;
    if (/\}\s*$/.test(src.slice(i, eol))) end = eol;
    else { const j = src.indexOf('\n}\n', i); if (j === -1) throw new Error('SLICE NOT FOUND: end of ' + name + ' in js/portal-app.compiled.js'); end = j + 2; }
    const out = src.slice(i, end);
    if (out.length <= 20) throw new Error('SLICE NOT FOUND: ' + name + ' slice is trivially short');
    return out;
  };
  for (const fn of ['buildProject', '_projSpent', '_projEarned', '_projMargin', '_recognisedProfit', '_companyOverhead']) {
    test(fn + ' mentions no Site Daily Report symbol', () => {
      const s = body(portalSrc, fn);
      ok(s.startsWith('function ' + fn + '('), fn + ' slice does not start at its own declaration');
      ok(!/\bsr_|SiteReport/.test(s), fn + ' mentions the Site Daily Report');
    });
  }
  test('the money modules never name an sr_ function', () => {
    for (const f of ['js/portal-app.compiled.js', 'js/expenses-module.js', 'js/overhead-module.js', 'js/billing-allocation.js']) {
      const src = read(f);
      ok(src.length > 1000, 'SLICE NOT FOUND: ' + f + ' is empty');
      ok(!/\bsr_[a-z_]+/.test(src) && !/SiteReport/.test(src), f + ' names the Site Daily Report');
    }
  });
  test('0130 writes no money table', () => {
    const mig = read('supabase/migrations/0130_site_daily_report.sql').replace(/\r\n/g, '\n')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');
    ok(mig.length > 1000, 'SLICE NOT FOUND: 0130 is empty');
    const w = mig.match(/\b(insert\s+into|update|delete\s+from)\s+(public\.)?(expenses|payroll|purchases|purchase_lines|purchase_line_covers|payments|purchase_payments|projects|project_budgets|overhead_expenses|boq_documents)\b/i);
    ok(!w, '0130 writes a money table: ' + (w && w[0]));
  });
  // 0131: the problem boxes and the emailed record (a PDF of each report version).
  test('0131 and the sr-report-email function write no money table', () => {
    const strip = (s) => s.replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '').replace(/\/\/[^\n]*/g, '');
    const mig = strip(read('supabase/migrations/0131_site_report_problem_boxes_email.sql'));
    ok(mig.length > 1000, 'SLICE NOT FOUND: 0131 is empty');
    const w = mig.match(/\b(insert\s+into|update|delete\s+from)\s+(public\.)?(expenses|payroll|purchases|purchase_lines|purchase_line_covers|payments|purchase_payments|projects|project_budgets|overhead_expenses|boq_documents)\b/i);
    ok(!w, '0131 writes a money table: ' + (w && w[0]));
    const fn = strip(read('supabase/functions/sr-report-email/index.ts') + read('supabase/functions/sr-report-email/doc.mjs'));
    ok(fn.length > 1000, 'SLICE NOT FOUND: sr-report-email is empty');
    ok(!/\.from\(\s*["'](expenses|payroll|purchases|payments|projects|overhead_expenses|boq_documents)["']/.test(fn), 'sr-report-email reads a money table');
    ok(!/sr_email_(claim|done|failed|item)/.test(read('js/portal-app.compiled.js')), 'the portal names an email function');
  });
  // 0132: who gets the report email (main owner's list) and the Gmail run marker.
  test('0132 writes no money table', () => {
    const strip = (s) => s.replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');
    const mig = strip(read('supabase/migrations/0132_site_report_email_recipients.sql'));
    ok(mig.length > 1000, 'SLICE NOT FOUND: 0132 is empty');
    const w = mig.match(/\b(insert\s+into|update|delete\s+from)\s+(public\.)?(expenses|payroll|purchases|purchase_lines|purchase_line_covers|payments|purchase_payments|projects|project_budgets|overhead_expenses|boq_documents)\b/i);
    ok(!w, '0132 writes a money table: ' + (w && w[0]));
    ok(!/sr_(set_email_to|get_email_setup|email_seen)/.test(read('js/portal-app.compiled.js')), 'the portal names an email setup function');
  });
  // 0133: Project Management projects that are not finished can have a site supervisor.
  test('0133 writes no money table and no Project Management project', () => {
    const strip = (s) => s.replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');
    const mig = strip(read('supabase/migrations/0133_site_supervision_pm_projects.sql'));
    ok(mig.length > 300, 'SLICE NOT FOUND: 0133 is empty');
    const w = mig.match(/\b(insert\s+into|update|delete\s+from)\s+(public\.)?(expenses|payroll|purchases|purchase_lines|purchase_line_covers|payments|purchase_payments|projects|project_budgets|overhead_expenses|boq_documents)\b/i);
    ok(!w, '0133 writes a money table: ' + (w && w[0]));
    ok(!/(insert\s+into|update|delete\s+from)\s+(public\.)?construction_projects\b/i.test(mig), '0133 writes a Project Management project');
  });
  // 0149: the type of work at Time Out, and the morning progress report (one PDF per site).
  test('0149 and the progress-report-email function write no money table and read no amount', () => {
    const strip = (s) => s.replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '').replace(/\/\/[^\n]*/g, '');
    const mig = strip(read('supabase/migrations/0149_morning_progress_report.sql'));
    ok(mig.length > 1000, 'SLICE NOT FOUND: 0149 is empty');
    const w = mig.match(/\b(insert\s+into|update|delete\s+from)\s+(public\.)?(expenses|payroll|purchases|purchase_lines|purchase_line_covers|payments|purchase_payments|projects|project_budgets|overhead_expenses|boq_documents|folders|construction_projects)\b/i);
    ok(!w, '0149 writes a money or project table: ' + (w && w[0]));
    const r = mig.match(/\b(from|join)\s+(public\.)?(expenses|payroll|purchases|payments|projects|project_budgets|overhead_expenses|payment_requests)\b/i);
    ok(!r, '0149 reads a money table: ' + (r && r[0]));
    const fn = strip(['index.ts', 'step.mjs', 'doc.mjs'].map((f) => read('supabase/functions/progress-report-email/' + f)).join('\n'));
    ok(fn.length > 1000, 'SLICE NOT FOUND: progress-report-email is empty');
    ok(!/\.from\(\s*["'](expenses|payroll|purchases|payments|projects|overhead_expenses|boq_documents)["']/.test(fn), 'progress-report-email reads a money table');
    ok(!/\bmp_[a-z]/.test(read('js/portal-app.compiled.js')), 'the portal names a morning report function');
  });
}

// ════════════════════════════════════════════════════════════════════
// §N above is ASYNC — it drives the merge through a recording fake db — so the
// tally is a function §N calls once its assertions have run. Every other section
// is synchronous and has already reported by then.
function summary() {
  console.log('\n──────────────────────────────────────');
  console.log(passed + ' passed, ' + failed + ' failed');
  if (failed) {
    console.log('\nFAILED:');
    failures.forEach(f => console.log('  ✗ ' + f));
    console.log('\nA money rule is broken (or the source was restructured — see marker errors).');
    process.exit(1);
  }
  console.log('All money rules hold.');
}
// The year switch (js/year-view.js) decides what a screen DRAWS. No figure may read it.
{
  const src = read('js/portal-app.compiled.js');
  const YEAR = /YearView|_yv\b|_inYear/;
  ['buildProject', '_projSpent', '_projEarned', '_projMargin', '_recognisedProfit', '_companyOverhead'].forEach((name) => {
    test('the year switch is not in ' + name, () => {
      const a = src.indexOf('function ' + name + '('), b = src.indexOf('\nfunction ', a + 1);
      ok(a >= 0 && b > a, 'SLICE NOT FOUND: ' + name);
      ok(!YEAR.test(src.slice(a, b)), name + ' reads the year picked: a project would lose part of its cost');
    });
  });
  test('the year switch is not in the finance, allocation or sharing engines', () => {
    ['js/project-finance.js', 'js/billing-allocation.js', 'js/pm-sharing.js', 'js/cash-advance.js']
      .forEach((f) => ok(!YEAR.test(read(f)), f + ' reads the year picked'));
  });
}
// Profit Sharing groups (0151) are a saved set of projects: a view, never an input to a figure.
test('no money file reads a Profit Sharing group', () => {
  ['js/portal-app.compiled.js', 'js/expenses-module.js', 'js/overhead-module.js', 'js/project-finance.js', 'js/billing-allocation.js',
   'js/pm-sharing.js', 'js/pm-sharing-items.js', 'js/warranty-fund.js', 'js/cash-advance.js', 'js/pm-admin.js']
    .forEach((f) => ok(!/pm_sg_|PMShareGroups|pm_sharing_groups/.test(read(f)), f + ' reads a sharing group'));
});

// Every synchronous section has already reported by now; wait for the async ones
// before printing the totals, or a failure in them would land after the tally and
// the run would exit 0 on a broken money rule.
Promise.all(asyncSections).then(summary);
