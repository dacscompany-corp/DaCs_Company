// ════════════════════════════════════════════════════════════════════
// ADD EXPENSE REDESIGN (Option C) TESTS: run with  node tests/add-expense-ui.test.js
//
// Zero dependencies. The Add Expense pop-up got a new look ON TOP of its old
// fields: every input/select keeps its id and value, js/add-expense-ui.js
// draws buttons from them and a live summary. Nothing saved changes.
//   T…  the pure half of js/add-expense-ui.js (no document);
//   M…  the pop-up markup in admin.html — every old id kept, hidden selects
//       still focusable, Edit Expense untouched;
//   H…  the hooks in js/expenses-module.js — and the save code untouched.
// Spec: docs/superpowers/specs/2026-12-15-add-expense-redesign-design.md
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

const UI_SRC = read('js/add-expense-ui.js');
const HTML = read('admin.html');
const EXP = read('js/expenses-module.js');

function loadUI() {
  const sandbox = { window: {}, console };
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);
  vm.runInContext(UI_SRC, sandbox, { filename: 'add-expense-ui.js' });
  return sandbox.window.AddExpenseUI;
}

// ── T: the pure half ─────────────────────────────────────────────────
console.log('\nadd-expense-ui: the pure half');
let UI = null;
test('T0 the file loads without a document and sets window.AddExpenseUI', () => {
  assert(UI_SRC, 'js/add-expense-ui.js is missing');
  UI = loadUI();
  assert(UI && typeof UI.summary === 'function', 'AddExpenseUI.summary missing');
});

test('T1 peso and num', () => {
  eq(UI.peso(4900), '₱4,900.00');
  eq(UI.peso(0.5), '₱0.50');
  eq(UI.peso('x'), '₱0.00');
  eq(UI.num('1,234.50'), 1234.5);
  eq(UI.num(''), 0);
  eq(UI.num('abc'), 0);
});

test('T2 methodChoice maps every value the old "Paid with" list can hold', () => {
  const cases = {
    '': { main: '', sub: '' }, 'Cash': { main: 'Cash', sub: '' }, 'GCash': { main: 'GCash', sub: '' },
    'Maya': { main: 'Maya', sub: '' }, 'Cheque': { main: 'Cheque', sub: '' },
    'Bank Transfer': { main: 'bank', sub: 'Bank Transfer' }, 'BDO': { main: 'bank', sub: 'BDO' },
    'BPI': { main: 'bank', sub: 'BPI' }, 'Metrobank': { main: 'bank', sub: 'Metrobank' },
    'Lalamove': { main: 'other', sub: 'Lalamove' }, 'Credit Card': { main: 'other', sub: 'Credit Card' },
    'Other': { main: 'other', sub: 'Other' },
  };
  for (const [v, want] of Object.entries(cases)) eq(UI.methodChoice(v), want, '"' + v + '"');
  // every old option value is reachable from a button
  const reach = new Set([...UI.METHOD_MAIN, ...UI.METHOD_BANK, ...UI.METHOD_OTHER].map(b => b.value));
  const sel = HTML.slice(HTML.indexOf('<select id="expPaymentMethod"'), HTML.indexOf('</select>', HTML.indexOf('<select id="expPaymentMethod"')));
  const vals = [...sel.matchAll(/<option value="([^"]*)"/g)].map(m => m[1]).filter(Boolean);
  assert(vals.length === 11, 'expected 11 non-empty Paid with values, got ' + vals.length);
  vals.forEach(v => assert(reach.has(v), 'no button records "' + v + '"'));
});

test('T3 categoryTabs: Works (the project\'s works) and Added (Edit list) on two tabs', () => {
  const W = n => ({ value: n, label: n, group: 'Labor contract workers' });
  const C = n => ({ value: n, label: n, group: 'Custom categories' });
  const opts = [{ value: '', label: 'Select category…', group: '' }]
    .concat(['Ceiling (Mark Frias)', 'Tiling Works (Arturo Quines)'].map(W))
    .concat(['Cement', 'Paint', 'Rebar'].map(C))
    .concat([{ value: 'Worker', label: 'Worker', group: 'Currently set' }]);
  const v = arr => arr.map(b => b.value);
  // Nothing chosen: opens on Works (an old value sits with the works).
  const r = UI.categoryTabs(opts, '', null);
  eq(r.tabs, true); eq(r.tab, 'works');
  eq(v(r.list), ['Ceiling (Mark Frias)', 'Tiling Works (Arturo Quines)', 'Worker']);
  eq(r.worksCount, 3); eq(r.addedCount, 3); eq(r.elsewhere, '');
  // The Added tab lists only the added ones.
  eq(v(UI.categoryTabs(opts, '', 'added').list), ['Cement', 'Paint', 'Rebar']);
  // An added category already chosen: opens on Added.
  eq(UI.categoryTabs(opts, 'Paint', null).tab, 'added');
  eq(UI.categoryTabs(opts, 'Ceiling (Mark Frias)', null).tab, 'works');
  // The other tab opened: it says where the chosen one is.
  eq(UI.categoryTabs(opts, 'Paint', 'works').elsewhere, 'Paint');
  eq(UI.categoryTabs(opts, 'Ceiling (Mark Frias)', 'added').elsewhere, 'Ceiling (Mark Frias)');
  // Only one kind on the project: no tabs, one list.
  const n = UI.categoryTabs(opts.filter(o2 => o2.group !== 'Labor contract workers'), '', null);
  eq(n.tabs, false); eq(v(n.list), ['Cement', 'Paint', 'Rebar', 'Worker']);
  const w = UI.categoryTabs(opts.filter(o2 => o2.group !== 'Custom categories'), '', 'added');
  eq(w.tabs, false); eq(w.tab, 'works'); eq(v(w.list), ['Ceiling (Mark Frias)', 'Tiling Works (Arturo Quines)', 'Worker']);
  eq(UI.categoryTabs([], '', null).list.length, 0);
});

test('T4 dateLabel', () => {
  eq(UI.dateLabel('2026-12-15', '2026-12-15'), 'Today, 15 Dec 2026');
  eq(UI.dateLabel('2026-12-14', '2026-12-15'), 'Yesterday, 14 Dec 2026');
  eq(UI.dateLabel('2026-03-01', '2026-03-02'), 'Yesterday, 1 Mar 2026');
  eq(UI.dateLabel('2026-12-03', '2026-12-15'), '3 Dec 2026');
  eq(UI.dateLabel('', '2026-12-15'), 'Not set');
});

const base = { item: 'Portland cement, 40 kg', category: 'Cement', qty: '20', price: '245.00', total: '4,900',
  date: '2026-12-15', time: '', store: 'Wilcon Depot', canBuy: true, paidNow: 'none', paidAmount: '',
  method: '', paidFrom: '', todayKey: '2026-12-15', photos: 1 };

test('T5 summary: payment for each choice', () => {
  eq(UI.summary(base).payment, 'Not paid yet');
  eq(UI.summary({ ...base, paidNow: 'full', method: 'Cash', paidFrom: 'Company' }).payment, 'Paid in full · Cash · Company');
  eq(UI.summary({ ...base, paidNow: 'full' }).payment, 'Paid in full');
  eq(UI.summary({ ...base, paidNow: 'part', paidAmount: '1,000' }).payment, 'Part paid ₱1,000.00 of ₱4,900.00');
  eq(UI.summary({ ...base, canBuy: false, method: 'GCash' }).payment, 'GCash');
  eq(UI.summary({ ...base, canBuy: false, paidNow: 'full' }).payment, 'Not set', 'no Buyer switch: the choice is never read');
});

test('T6 summary: the rest and the Ready flags', () => {
  const s = UI.summary(base);
  eq([s.total, s.perUnit, s.item, s.category, s.bought, s.store, s.photos],
     ['₱4,900.00', '20 × ₱245.00', 'Portland cement, 40 kg', 'Cement', 'Today, 15 Dec 2026', 'Wilcon Depot', '1 of 4 added']);
  eq(s.ready, { item: true, category: true, total: true, date: true }); eq(s.allReady, true);
  const e = UI.summary({ ...base, item: ' ', category: '', total: '0', date: '', store: '', price: '', photos: 0 });
  eq([e.item, e.category, e.store, e.perUnit, e.photos], ['—', '—', '—', '', '0 of 4 added']);
  eq(e.ready, { item: false, category: false, total: false, date: false }); eq(e.allReady, false);
  eq(UI.summary({ ...base, time: '14:30' }).bought, 'Today, 15 Dec 2026 · 2:30 PM');
});

test('T7 summary in Edit: the payment reads what will happen now', () => {
  const ed = { ...base, mode: 'edit' };
  eq(UI.summary({ ...ed, canBuy: false, method: '' }).payment, 'Not set');
  eq(UI.summary({ ...ed, canBuy: false, method: 'BDO' }).payment, 'BDO');
  eq(UI.summary({ ...ed, locked: true, paidNow: 'full', method: 'Cash' }).payment, 'Already paid · Cash');
  eq(UI.summary({ ...ed, paidNow: 'none' }).payment, 'No new payment');
  eq(UI.summary({ ...ed, paidNow: 'full', fullLabel: 'Paid the rest', method: 'GCash', paidFrom: 'Company' }).payment, 'Paid the rest · GCash · Company');
  eq(UI.summary({ ...ed, paidNow: 'full' }).payment, 'Paid in full');
  eq(UI.summary({ ...ed, paidNow: 'part', paidAmount: '500' }).payment, 'Paying ₱500.00 now');
  eq(UI.summary(base).payment, 'Not paid yet', 'Add keeps its own words');
});

// ── M: the markup ────────────────────────────────────────────────────
console.log('\nadd-expense-ui: the pop-up markup (admin.html)');
const start = HTML.indexOf('<div id="addExpenseModal"');
const MODAL = start >= 0 ? HTML.slice(start, HTML.indexOf('<!-- Add Payroll', start)) : '';

test('M1 every id and flag the old code and tests rely on is still there', () => {
  assert(MODAL, 'addExpenseModal not found');
  [/<select id="expPaidNow" onchange="expTogglePaidNow\(\)">\s+<option value="none">Not paid yet \/ record later<\/option>/,
   /<select id="expPaidHow" onchange="this\.dataset\.touched = '1'">/,
   /<div id="expPaidNowWrap" style="display:none;">/,
   /<select id="expPaymentMethod"/, /<select id="expCategory"[^>]*required/, /<input[^>]*id="expAmount"[^>]*required|<input[^>]*required[^>]*id="expAmount"/,
   /id="expDate"[^>]*required|required[^>]*id="expDate"/,
  ].forEach(re => assert(re.test(MODAL), 'missing: ' + re));
  ['expPendingBox', 'expBudgetBanner', 'expFundingSourceWrap', 'expFundingSourceSelect', 'expSplitPreview', 'expName',
   'catManagerPanel', 'catNameInput', 'catColorInput', 'expCategoryList', 'expQty', 'expUnitCost', 'expTime',
   'expPaidAmountWrap', 'expPaidAmount', 'expPaidFromRow', 'expPaidFrom', 'expPaidPersonRow', 'expPaidPerson',
   'expSupplier', 'expSupplierList', 'expNotes', 'expToInventory', 'expInventoryFields', 'expInvUnit', 'expInvMinStock',
   'addExpenseForm'].forEach(id => assert(MODAL.includes('id="' + id + '"'), 'missing id ' + id));
  [['expDocPO', 'po', 'expDocPOState'], ['expDocDR', 'dr', 'expDocDRState'], ['expDocSI', 'si', 'expDocSIState'], ['expDocPR', 'pay', 'expDocPRState']]
    .forEach(([id, key, st]) => assert(new RegExp('<input type="file" id="' + id + '" accept="image/\\*" data-doc-key="' + key + '" data-state-id="' + st + '">').test(MODAL), 'doc input ' + id));
  assert(/<label class="doc-upload[^"]*" for="expDocPO">/.test(MODAL), 'doc input sits in its label.doc-upload');
});

test('M2 both expense pop-ups share the .aec look; the old .aer-scope look is gone', () => {
  assert(/<div id="addExpenseModal" class="exp-modal aec">/.test(HTML), 'addExpenseModal carries class aec');
  assert(/<div id="editExpenseModal" class="exp-modal aec">/.test(HTML), 'editExpenseModal carries class aec');
  assert(/class="aer-body aec-form"/.test(MODAL), 'left column keeps aer-body (pending-save lock)');
  assert(!/class="[^"]*\baer-scope\b/.test(HTML), 'no element uses .aer-scope any more');
  assert(!/\.aer-scope\s/.test(HTML), 'its unused styles were removed');
  assert(/\.exp-modal\.aec \.eer-pay\{/.test(HTML) && /\.exp-modal\.aec \.eer-purchase\{/.test(HTML), 'the reason box and "Payment so far" keep their styles');
});

test('M3 the selects behind the buttons are hidden visually, never display:none', () => {
  ['expCategory', 'expPaymentMethod', 'expPaidNow', 'expPaidFrom', 'expPaidPerson', 'expPaidHow'].forEach(id => {
    const m = MODAL.match(new RegExp('<select id="' + id + '"[^>]*>'));
    assert(m, 'no select ' + id);
    assert(!/display\s*:\s*none/.test(m[0]), id + ' must not be display:none');
  });
  assert(/\.aec-sr\s*\{[^}]*clip/.test(HTML), 'the aec-sr clip rule');
  ['expCategory', 'expPaymentMethod', 'expPaidNow', 'expPaidFrom', 'expPaidPerson'].forEach(id =>
    assert(new RegExp('<div class="aec-sr">\\s*<select id="' + id + '"').test(MODAL), id + ' sits in an aec-sr box'));
});

test('M4 Save is the old submit button, inside the form', () => {
  const form = MODAL.slice(MODAL.indexOf('<form id="addExpenseForm"'), MODAL.indexOf('</form>'));
  assert(/<button type="submit" id="addExpenseBtn"[^>]*data-label="Save expense"/.test(form), 'addExpenseBtn inside the form');
});

test('M5 the script loads right after expenses-module.js', () => {
  const a = HTML.indexOf('src="js/expenses-module.js'), b = HTML.indexOf('src="js/add-expense-ui.js');
  assert(a > 0 && b > a, 'add-expense-ui.js must load after expenses-module.js');
});

test('M6 the words from spec §6', () => {
  ['What did you buy?', 'Category', 'Edit list', 'How many?', 'Price each', 'Date bought', 'Add the time',
   'Different on the receipt? Type the real total.', 'Have you paid for it?',
   'Choose “Yes” only when the money has really been handed over.', 'Amount paid',
   'How did you pay?', 'Whose money paid for it?', 'Store or supplier', 'Receipt photos', 'Notes',
   'Your expense', 'Ready to save', 'Save expense', 'Cancel', 'Fill in the form — the summary builds up as you go.']
    .forEach(w => assert(MODAL.includes(w), 'missing words: ' + w));
  ['Not yet', 'Yes, in full', 'Part only (deposit)', 'Bank transfer', 'Which bank?', 'Works', 'Added', 'Chosen: '].forEach(w =>
    assert(UI_SRC.includes("'" + w), 'missing button words: ' + w));
  assert(!MODAL.includes('A payment never changes Spent'), 'the old technical note left this form');
});

console.log('\nadd-expense-ui: the Edit Expense pop-up (admin.html)');
const eStart = HTML.indexOf('<div id="editExpenseModal"');
const EDIT = eStart >= 0 ? HTML.slice(eStart, HTML.indexOf('<!-- Edit Payroll Modal -->', eStart)) : '';

test('E1 every id, option and onchange the edit code reads is still there', () => {
  assert(EDIT, 'editExpenseModal not found');
  [/<select id="editExpPaymentMethod" onchange="editExpTogglePaidNow\(\)">/,
   /<select id="editExpPaidNow" onchange="editExpTogglePaidNow\(\)">\s+<option value="none">Not paid yet \/ record later<\/option>\s+<option value="full">Paid in full<\/option>\s+<option value="part">Paid part \(deposit\)<\/option>/,
   /<select id="editExpPaidFrom" onchange="editExpTogglePaidNow\(\)">/,
   /<select id="editExpPaidHow" onchange="this\.dataset\.touched = '1'">/,
   /<div id="editExpPaidNowWrap" style="display:none;">/,
   /<select id="editExpCategory"[^>]*required/, /<input[^>]*id="editExpAmount"[^>]*required/,
   /<input[^>]*id="editExpDate"[^>]*required/, /<input[^>]*id="editExpName"[^>]*required/,
   /<input[^>]*id="editExpSupplier"[^>]*list="expSupplierList"/,
   /<button type="submit" id="editExpenseBtn"[^>]*data-label="Save changes"/,
  ].forEach(re => assert(re.test(EDIT), 'missing: ' + re));
  ['editExpReasonGroup', 'editExpReason', 'editExpReasonPayHint', 'editExpFundingGroup', 'editExpFundingSource',
   'editExpQty', 'editExpUnitCost', 'editExpTime', 'editExpPayWrap', 'editExpPayBox', 'editExpPaidAmountWrap',
   'editExpPaidAmount', 'editExpPaidFromRow', 'editExpPaidOnRow', 'editExpPaidOn', 'editExpPaidPersonWrap',
   'editExpPaidPerson', 'editExpPaidNowHint', 'editExpPaidLockedNote', 'editExpSupplierWrap', 'editExpNotes', 'editExpenseForm']
    .forEach(id => assert(EDIT.includes('id="' + id + '"'), 'missing id ' + id));
  const sel = EDIT.slice(EDIT.indexOf('<select id="editExpPaymentMethod"'), EDIT.indexOf('</select>', EDIT.indexOf('<select id="editExpPaymentMethod"')));
  eq([...sel.matchAll(/<option value="([^"]*)"/g)].map(m => m[1]),
     ['', 'Cash', 'GCash', 'Maya', 'Lalamove', 'Bank Transfer', 'BDO', 'BPI', 'Metrobank', 'Cheque', 'Credit Card', 'Other'], 'Paid with options');
  ['editExpCategory', 'editExpPaymentMethod', 'editExpPaidNow', 'editExpPaidFrom', 'editExpPaidPerson'].forEach(id =>
    assert(new RegExp('<div class="aec-sr">\\s*<select id="' + id + '"').test(EDIT), id + ' sits in an aec-sr box'));
  const form = EDIT.slice(EDIT.indexOf('<form id="editExpenseForm"'), EDIT.indexOf('</form>'));
  assert(form.includes('id="editExpenseBtn"'), 'Save changes inside the form');
  assert(/class="aer-body aec-form"/.test(EDIT), 'same two columns');
});

test('E2 photo tiles keep label > body > state (openEditExpenseModal marks the label through the state)', () => {
  [['editExpDocPO', 'po', 'PO'], ['editExpDocDR', 'dr', 'DR'], ['editExpDocSI', 'si', 'SI'], ['editExpDocPR', 'pay', 'PR']].forEach(([id, key, code]) => {
    const re = new RegExp('<label class="doc-upload" for="' + id + '">\\s*<span class="doc-upload-icon">' + code +
      '</span>\\s*<span class="doc-upload-body"><span class="doc-upload-title">[^<]+</span><span class="doc-upload-state" id="' + id +
      'State">Tap to attach</span></span>\\s*<input type="file" id="' + id + '" accept="image/\\*" data-doc-key="' + key + '" data-state-id="' + id + 'State">');
    assert(re.test(EDIT), 'tile ' + id);
  });
});

test('E4 both pop-ups have the Works / Added tabs over the category list', () => {
  [['aec', MODAL], ['eec', EDIT]].forEach(([k, src]) => {
    const re = new RegExp('<div class="aec-tabs" id="' + k + 'CatTabs" style="display:none;">\\s*' +
      '<button type="button" class="aec-tab" id="' + k + 'CatTabWorks"[^>]*>Works</button>\\s*' +
      '<button type="button" class="aec-tab" id="' + k + 'CatTabAdded"[^>]*>Added</button>\\s*</div>\\s*' +
      '<div class="aec-catlist" id="' + k + 'CatList" role="radiogroup" aria-labelledby="' + k + 'CatQ"></div>');
    assert(re.test(src), k + ': tabs + list');
    assert(!src.includes(k + 'CatChips') && !src.includes(k + 'CatSub'), k + ': the old category buttons are gone');
  });
  assert(/\.exp-modal\.aec \.aec-catlist\{[^}]*max-height:[^}]*overflow-y:auto/.test(HTML), 'the list scrolls inside itself');
});

test('E3 Edit words', () => {
  ['Edit expense', 'Reason for the change', 'Billing period', 'What did you buy?', 'Category', 'How many?',
   'Price each', 'Date bought', 'Total', 'Payment so far', 'Have you paid for it?', 'How did you pay?',
   'Whose money paid for it?', 'Date paid', 'Store or supplier', 'Receipt photos', 'Notes', 'This expense',
   'Ready to save', 'Save changes', 'Already paid — nothing left to pay.']
    .forEach(w => assert(EDIT.includes(w), 'missing words: ' + w));
  assert(!EDIT.includes('A payment never changes Spent'), 'the old technical note left this form too');
  assert(UI_SRC.includes("'Yes, the rest'"), 'the button follows "Paid the rest"');
});

// ── H: the hooks ─────────────────────────────────────────────────────
console.log('\nadd-expense-ui: hooks in expenses-module.js');
function body(src, name) {
  const i = src.search(new RegExp('(async\\s+)?function ' + name + '\\s*\\(|window\\.' + name + '\\s*=\\s*function'));
  if (i < 0) return '';
  const open = /\)\s*\{/g; open.lastIndex = i; const om = open.exec(src);   // the body's brace, not a default `= {}`
  let d = 0, j = om ? om.index + om[0].length - 1 : -1;
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1); } }
  return '';
}
const REFRESH = 'window.AddExpenseUI && window.AddExpenseUI.refresh()';

test('H1 the new layer is refreshed wherever the form changes underneath it', () => {
  assert(body(EXP, 'refreshCategoryDropdown').includes(REFRESH), 'refreshCategoryDropdown (categories arrive late, and after Edit list)');
  // _expSetupPaidNow fills "Whose money" (late, for the main owner) and resets the paid choice, then
  // calls expTogglePaidNow each time — so the hook sits at the end of expTogglePaidNow.
  const toggle = body(EXP, 'expTogglePaidNow');
  assert(toggle.trim().replace(/\s*\}$/, '').trim().endsWith(REFRESH + ';'), 'expTogglePaidNow ends with the refresh');
  const setup = body(EXP, '_expSetupPaidNow');
  assert((setup.match(/window\.expTogglePaidNow\(\);/g) || []).length === 2, '_expSetupPaidNow re-draws after both fills');
  const open = body(EXP, 'openExpModal');
  assert(open.includes(REFRESH), 'openExpModal (the date it fills in)');
  assert(/_expSetupPaidNow\(\);\n        _expCheckPending\(\);\n    \}/.test(EXP), 'the opening order the reconciliation test fences is unchanged');
  // A reset (after a save, a settled save, or Cancel) is caught by the form's own reset event.
  assert(/form\.addEventListener\('reset'/.test(UI_SRC), 'the form\'s reset event redraws the buttons and the summary');
});

test('H2 the save code is untouched', () => {
  const add = body(EXP, 'handleAddExpense');
  assert(/const paidNow  = window\.currentCanBuy \? \(document\.getElementById\('expPaidNow'\)\?\.value \|\| 'none'\) : 'none';/.test(add), 'the paidNow line');
  assert(/const paymentMethod = \(document\.getElementById\('expPaymentMethod'\)\?\.value \|\| ''\)\.trim\(\);/.test(add), 'the paymentMethod line');
  assert(!/AddExpenseUI/.test(add), 'handleAddExpense never reads the new layer');
});

test('H3 a "How did you pay?" button only ever writes the PaymentMethod select', () => {
  const fn = body(UI_SRC, 'pickMethod');
  assert(fn, 'pickMethod not found');
  assert(fn.includes("'PaymentMethod'"), 'pickMethod writes <prefix>PaymentMethod');
  assert(!/PaidNow|PaidAmount|PaidFrom|PaidOn|PaidPerson/.test(fn), 'pickMethod must not touch the paid choice');
  eq([...UI_SRC.matchAll(/\bp: '([a-zA-Z]+)'/g)].map(m => m[1]), ['exp', 'editExp'], 'the two pop-ups\' id prefixes');
});

test('H4 Edit: refreshed when its payment part changes and when it opens; its save code untouched', () => {
  const toggle = body(EXP, 'editExpTogglePaidNow');
  assert(toggle.trim().replace(/\s*\}$/, '').trim().endsWith(REFRESH + ';'), 'editExpTogglePaidNow ends with the refresh');
  const open = body(EXP, 'openEditExpenseModal');
  assert(/openExpModal\('editExpenseModal'\);\n    window\.AddExpenseUI && window\.AddExpenseUI\.opened\('editExpenseModal'\);/.test(open), 'opened right after openExpModal');
  const save = body(EXP, 'handleEditExpense') + body(EXP, '_purSaveCorrection') + body(EXP, '_editExpPaidNowPayment');
  assert(save && !/AddExpenseUI/.test(save), 'the save never reads the new layer');
  assert(/const choice = wrap && wrap\.style\.display !== 'none' && sel && !sel\.disabled \? \(sel\.value \|\| 'none'\) : 'none';/.test(save), 'Edit\'s payment still comes only from its own choice');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) { console.log('\nFailures:\n  ' + failures.join('\n  ')); process.exit(1); }
