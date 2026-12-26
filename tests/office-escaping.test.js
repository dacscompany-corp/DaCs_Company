// ════════════════════════════════════════════════════════════════════
// TYPED TEXT ON THE OFFICE SCREENS — run with:  node tests/office-escaping.test.js
// Zero dependencies. Takes the REAL functions that draw the lists out of the
// js/ files, gives them names and notes that contain HTML and button code,
// reads the result the way a browser would, and fails if any of it became a
// tag, an attribute or code. It also checks that ordinary text ("Peña & Sons",
// "Driver's fee") still reads the same.
// If it fails with "NOT FOUND", a function was renamed — update the name here,
// never delete the check.
// ════════════════════════════════════════════════════════════════════
'use strict';
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ok  ' + m); } else { fail++; console.log('  FAIL  ' + m); } }

// Tries to become a tag, to leave a "…" attribute, and to leave '…' in a button's code.
const BAD = '<img src=x onerror=HACK()>" onfocus="HACK()" y="\');HACK();//';
const GOOD = "Peña & Sons' <Main>";

const files = {};
const read = f => files[f] || (files[f] = fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8').replace(/\r\n/g, '\n'));
const rx = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// One whole function, found by its name and closed by the brace at its own indentation.
const taken = {};
function take(file, name) { const k = file + ' ' + name; return k in taken ? taken[k] : (taken[k] = cut(file, name)); }
function cut(file, name) {
  const re = new RegExp('\\n( *)((?:async )?function ' + rx(name) + '\\(|' + rx(name) + ' = (?:async )?function ?\\()');
  const src = read(file), m = re.exec(src);
  if (!m) return null;
  const from = m.index + 1 + m[1].length, first = src.indexOf('\n', from);
  const line = src.slice(from, first);
  if (/\}[;)]*\s*$/.test(line) && (line.match(/\{/g) || []).length === (line.match(/\}/g) || []).length) return line.replace(/^[\w.]+ = /, '').replace(/;\s*$/, '');
  // A page's own CSS can hold a brace at the same indentation: take the first end that is a whole function.
  for (let end = from; (end = src.indexOf('\n' + m[1] + '}', end + 1)) >= 0;) {
    const body = src.slice(from, end + 2 + m[1].length).replace(/^[\w.]+ = /, '');
    try { new Function('return (' + body + '\n)'); return body; } catch (e) { if (!(e instanceof SyntaxError)) throw e; }
  }
  return null;
}

// A page with nothing on it: every element exists and remembers the HTML it was given.
function page(values) {
  const html = [], els = {};
  const el = id => { let v = ''; return {
    id, style: { setProperty() {} }, dataset: {}, options: [], children: [], files: [], checked: false, textContent: '', value: (values || {})[id] || '',
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    get innerHTML() { return v; }, set innerHTML(x) { v = String(x); html.push(v); },
    insertAdjacentHTML(_, x) { html.push(String(x)); }, appendChild() {}, append() {}, remove() {}, setAttribute() {}, removeAttribute() {}, getAttribute() { return null; },
    addEventListener() {}, querySelector(s) { return el(s); }, querySelectorAll() { return []; }, closest() { return null; }, focus() {}, scrollIntoView() {} }; };
  return { html, document: { body: el('body'), getElementById: id => els[id] || (els[id] = el(id)), createElement: () => el(''),
    querySelector: () => null, querySelectorAll: q => ((values || {})[q] || []), addEventListener() {}, write(x) { html.push(String(x)); }, open() {}, close() {} } };
}
// Stands in for whatever a function mentions that this check does not care about.
const nothing = new Proxy(function () { return ''; }, {
  get(t, k) { if (k === Symbol.toPrimitive) return () => ''; if (k === 'then') return undefined; return k in Array.prototype ? (typeof [][k] === 'function' ? [][k].bind([]) : [][k]) : nothing; },
  apply() { return ''; } });

// Runs one function from a file. Helpers it calls come from the same file; `env` wins.
async function run(file, name, args, env, values) {
  const pg = page(values), own = { document: pg.document, window: { currentUserRole: 'owner', location: { origin: 'https://x.test', href: 'https://x.test/admin.html' }, open: () => ({ document: pg.document, focus() {}, print() {}, close() {} }), ...(env.windowHas || {}) }, console: { log() {}, warn() {}, error() {} }, ...env };
  const scope = new Proxy({}, {
    has: (_, k) => typeof k === 'string',
    get(_, k) {
      if (typeof k !== 'string') return undefined;
      if (k in own) return own[k];
      if (k in globalThis && k !== 'name') return globalThis[k];
      const src = take(file, k);
      return (own[k] = src ? make(src) : nothing);
    },
    set(_, k, v) { own[k] = v; return true; } });
  const make = src => new Function('scope', 'with(scope){ return (' + src + '\n); }')(scope);
  const src = take(file, name);
  if (!src) throw new Error('NOT FOUND: ' + name + ' in js/' + file);
  const out = make(src)(...args);
  const r = await out;
  for (let i = 0; i < 5; i++) await new Promise(next => setTimeout(next, 0));   // screens that load first, then draw
  return pg.html.join('\n') + (typeof r === 'string' ? r : '');
}

const plain = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&');
// Reads HTML like a browser: tags, their attributes, and the text between them.
function parse(html) {
  const tags = []; let text = '', i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt < 0) { text += html.slice(i); break; }
    text += html.slice(i, lt);
    const m = /^<\/?([a-zA-Z][^\s/>]*)/.exec(html.slice(lt, lt + 60));
    if (!m) { text += '<'; i = lt + 1; continue; }
    let j = lt + m[0].length; const attrs = [];
    while (j < html.length && html[j] !== '>') {
      const a = /^[\s/]*([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/.exec(html.slice(j, j + 20000));
      if (!a || !a[0]) { j++; continue; }
      attrs.push([a[1].toLowerCase(), plain(a[2] ?? a[3] ?? a[4] ?? '')]); j += a[0].length;
      while (/\s/.test(html[j] || '')) j++;
    }
    tags.push({ name: m[1].toLowerCase(), attrs }); i = j + 1;
  }
  return { tags, text: plain(text) };
}
function trouble(html) {
  for (const t of parse(html).tags) for (const [k, v] of t.attrs) {
    if (k.startsWith('on') && v.includes('HACK')) return '<' + t.name + ' ' + k + '="' + v.slice(0, 70) + '">';
    if (k === 'src' && v === 'x') return 'typed text became an <img>';
  }
  return '';
}
// Draws with hostile text, then with ordinary text. `find` = how often GOOD must be readable.
async function check(what, draw, find = 1) {
  let bad = '', good = '';
  try { bad = await draw(BAD); good = await draw(GOOD); } catch (e) { return ok(false, what + ' — could not draw it: ' + e.message); }
  const t = trouble(bad);
  ok(bad.includes('HACK') && !t, what + (t ? ' — ' + t : bad.includes('HACK') ? '' : ' — the typed text was not drawn at all'));
  const p = parse(good), seen = p.text.split(GOOD).length - 1 + p.tags.reduce((n, x) => n + x.attrs.filter(a => a[1].includes(GOOD)).length, 0);
  ok(seen >= find, what + ': ordinary text reads the same' + (seen >= find ? '' : ' (seen ' + seen + ' of ' + find + ')'));
}

// Presses a drawn button (or picture) and checks what its code is called with.
async function press(what, html, fn, want) {
  const own = fn.split('.').pop(); let got = null, err = '';
  for (const t of parse(await html).tags) {
    const a = Object.fromEntries(t.attrs), code = a.onclick;
    if (!code || !code.includes(own + '(')) continue;
    const dataset = {};
    for (const [k, v] of t.attrs) if (k.startsWith('data-')) dataset[k.slice(5).replace(/-(.)/g, (_, c) => c.toUpperCase())] = v;
    const spy = (...x) => { got = x; };
    try { new Function(own, 'window', 'event', code).call({ dataset, src: a.src }, spy, { [own]: spy }, {}); } catch (e) { err = e.message; }
    break;
  }
  const args = got && got.filter(x => typeof x === 'string');
  ok(!!args && JSON.stringify(args) === JSON.stringify(want), what + (args ? (JSON.stringify(args) === JSON.stringify(want) ? '' : ' — got ' + JSON.stringify(args)) : ' — the button does not work: ' + (err || 'not found')));
}

(async () => {
  const EX = 'expenses-module.js', noFilter = { name: '', category: '', amtMin: '', amtMax: '', month: '' };
  const day = '2026-10-01', per = t => ({ id: 'p1', folderId: 'f1', month: t, year: t, monthlyBudget: 100, fundingType: 'progress', billingNumber: 1 });
  const exp = t => ({ id: 'e1', projectId: 'p1', expenseName: t, notes: t, category: t, quantity: 1, amount: 5, dateTime: day, receiptImages: [t] });
  const pay = t => ({ id: 'w1', projectId: 'p1', workerName: t, role: t, notes: t, daysWorked: 1, dailyRate: 5, totalSalary: 5, paymentDate: day, receiptImages: [t] });
  const base = t => ({ expCurrentProject: per(t), expCurrentFolder: { id: 'f1', name: t }, expFolders: [{ id: 'f1', name: t, description: t }], expProjects: [per(t)], expExpenses: [exp(t)], expPayroll: [pay(t)],
    expCategories: [{ id: 'c1', name: t, color: '#112233' }], _expSearch: { ...noFilter }, _paySearch: { ...noFilter }, _receiptStore: {}, formatNum: String, formatDate: String, expBudgets: [] });

  console.log('\nProject Control');
  await check('expense categories', t => run(EX, 'renderCategoryManager', [], base(t)));
  await check('expense categories: saved colour', t => run(EX, 'loadCategories', [], { currentUser: { uid: 'u' }, _uid: () => 'u', db: rowsDb([{ id: 'c1', data: () => ({ name: t, color: t }) }]) }));
  const chip = await run(EX, 'loadCategories', [], { currentUser: { uid: 'u' }, _uid: () => 'u', db: rowsDb([{ id: 'c1', data: () => ({ name: 'Paint', color: '#12AB9f' }) }]) });
  ok(chip.includes('background:#12AB9f'), 'expense categories: an ordinary colour is kept');
  await check('"Name:" search chip', t => run(EX, '_renderFilterChips', [], { _expSearch: { ...noFilter, name: t } }));
  await check('search highlight, no search', t => run(EX, '_highlightMatch', [t, ''], {}));
  await check('search highlight, no match', t => run(EX, '_highlightMatch', [t, 'zzz'], {}));
  await check('search highlight, all of it matches', t => run(EX, '_highlightMatch', [t, t], {}));
  const none = () => '', sheet = { dacsPayMethodLabel: none, dacsPayMethodSplit: none, dacsStatementRef: none, dacsStatementSigns: none, dacsStatementCSS: none, dacsStatementHead: none, dacsStatementFoot: none, dacsStatementPrintScript: none };
  const mark = await run(EX, '_highlightMatch', ['A&B <Cement> co', '<cement>'], {});
  ok(mark === 'A&amp;B <mark class="exp-search-highlight">&lt;Cement&gt;</mark> co', 'the highlight still marks exactly the part searched for');
  await check('expense category badge', t => run(EX, 'getCategoryBadgeHTML', [t], base(t)));
  await check('expense category pill', t => run(EX, 'getCategoryPillHTML', [t], base(t)));
  await check('receipt photos in a list', t => run(EX, 'getReceiptThumbsHTML', [exp(t)], base(t)));
  await check('materials list', t => run(EX, 'renderExpensesTable', [], base(t)), 3);
  await check('payroll list', t => run(EX, 'renderPayrollTable', [], base(t)), 4);
  await check('monthly pop-up: expenses', t => run(EX, '_pmRenderExpTable', [], { ...base(t), _pmExp: [exp(t)] }), 3);
  await check('monthly pop-up: payroll', t => run(EX, '_pmRenderPayTable', [], { ...base(t), _pmPay: [pay(t)] }), 4);
  await check('project detail: payroll', t => run(EX, 'mvpRenderPayrollInDetail', [[pay(t)]], base(t)), 4);
  await check("worker's receipts pop-up", t => run(EX, 'openWorkerSummaryModal', [t], base(t)), 2);
  await check("worker's receipts printout", t => run(EX, 'printWorkerReceiptSummary', [t], { ...base(t), DacsReceipts: { signHtml: async h => h }, windowHas: sheet }), 2);
  await check('Edit Payroll photos', t => run(EX, '_renderEditPayGrid', [], { _editPayKept: [t], _editPayStaged: [] }));
  await check('period list', t => run(EX, 'renderProjectPanel', [], base(t)));
  await check('project cards, month and year', t => run(EX, 'mvpRenderProjectGrid', ['f1'], base(t)));
  await check('all projects table, month and year', t => run(EX, 'mvpRenderAllProjectsTable', [], base(t)));
  await check('Add Expense: split across billings', t => run(EX, '_updateExpSplitPreview', [], { _expSources: [{ id: 's1', label: t, remain: 5 }] }, { expAmount: '9', 'input[name="expFundingSrc"]:checked': [{ value: 's1' }] }));
  await check('Edit Expense: billing choices', t => run(EX, 'openEditExpenseModal', ['e1'], { ...base(t), windowHas: { editExpTogglePaidNow() {} } }));
  await check('Move to folder', t => run(EX, 'openMoveToFolderModal', ['p1'], base(t)));
  await check('Overview payments', t => run(EX, '_ovRenderPayments', [{ clientEmail: 'a@b.test' }], { ...base(t), ...paymentsDb(t) }), 2);

  console.log('\nOther office screens');
  await check('Overhead breakdown', t => run('overhead-module.js', '_ovhdRenderBreakdown', [{ [t]: 5 }, 5], {}), 2);
  await check('BOQ photos', t => run('boq-module.js', 'buildPhotosRow', ['c1', { id: 's1', images: [{ url: t, name: t }] }], {}), 2);
  await check('BOQ photos after an upload', t => run('boq-module.js', 'refreshPhotosGrid', ['c1', 's1'], { findSubItem: () => ({ id: 's1', images: [{ url: t, name: t }] }), boq: { costItems: [{ id: 'c1', subItems: [{ id: 's1', images: [{ url: t, name: t }] }] }] } }), 2);
  await check('BOQ line quantity', t => run('boq-module.js', 'renderLineItemRow', ['c1', 's1', { id: 'l1', qty: t, description: t, unit: t }, 0, false], { boq: { costItems: [] }, fmt: () => '0' }), 3);
  await check('BOQ line quantity, while editing', t => run('boq-module.js', 'renderLineItemRow', ['c1', 's1', { id: 'l1', qty: t, description: t, unit: t }, 0, true], { boq: { costItems: [] }, fmt: () => '0' }), 3);
  const boqDoc = t => ({ collectHeader() {}, windowHas: { dacsPrintHeader: () => '' }, boq: { terms: { signOff: {} }, doc: null, status: 'draft', currentFolderId: 'f1', folders: [{ id: 'f1', name: t }], header: { projectName: t, area: t, ownerName: t, location: t, date: '' },
    costItems: [{ id: 'c1', label: t, subItems: [{ id: 's1', label: t, images: [], lineItems: [{ id: 'l1', qty: t, unit: t, description: t }] }] }] } });
  await check('BOQ document info', t => { const e = boqDoc(t); e.boq.costItems = []; return run('boq-module.js', 'renderBuilderArea', [], e); }, 5);
  await check('BOQ printout', t => run('boq-module.js', 'window.boqPrintReport', [], boqDoc(t)), 5);
  await check('notifications', t => run('construction-module.js', 'renderNotificationDropdown', [], { notificationsData: [{ id: 'n1', relatedId: t, type: t, message: t }], _NOTIF_META: {} }));
  await check('material request card', t => run('construction-module.js', 'renderRequestCard', [{ id: 'q1', workerName: t, status: t, items: [{ id: 'i1', name: t, quantity: t, unit: t, notes: t, status: 'pending' }] }], {}), 3);
  const oneBatch = t => ({ db: { collection: c => { const q = { where: () => q, orderBy: () => q, doc: () => ({ get: async () => ({ exists: true, id: 'b1', data: () => ({ status: t }) }) }), get: async () => ({ docs: [{ id: 'q1', data: () => ({ workerName: t, status: t, items: [] }) }] }) }; return q; } } });
  await check('delivery batch details', t => run('construction-module.js', 'viewBatchDetails', ['b1'], oneBatch(t)));
  await check('delivery batch history', t => run('construction-module.js', 'renderBatchHistory', [[{ id: 'b1', status: t, totalItems: 1 }]], {}));
  await check('Project Management report lists', t => run('pm-admin.js', '_pmRptRenderDetailTables', [], { _pmRptState: { projectId: 'p1', year: 2026, contracts: [{ id: 'k1', workerName: t }],
    bills: [{ weekEndingDate: day, entries: [{ type: 'labor', contractId: 'k1', days: 1, amount: 5 }, { type: 'labor', details: t, days: t, amount: 5 }, { type: 'material', details: t, qty: t, amount: 5 }] }] } }), 3);
  const conFiles = t => run('pm-admin.js', '_pmContractFilesViewer', [{ workerName: t, capHistory: [{ fileUrl: t, fileName: t }] }, 'labor', 'k1'], { _pmLcCol: () => ({}) });
  await check('contract files', conFiles, 2);
  const inbox = t => run('expense-inbox.js', '_eiRender', ['box'], { _eiState: { box: { sys: 'pm', filter: 'pending', collapsed: false, label: t, expandedId: 'i1', expanded: { i1: true },
    items: [{ id: 'i1', status: 'pending', entryType: t, note: t, imageUrl: 'https://x.test/a.jpg', imageName: t, createdBy: t, projectName: t, categoryName: t, laborName: t }] } } });
  await check('Expense Inbox', inbox, 2);
  await check('Edit logos', t => run('invoice-module.js', '_renderLogoSettingsGrid', [], { _defaults: { logos: [{ src: t, enabled: true }] } }));
  await check('invoice logo', t => run('invoice-module.js', '_buildLogoHtml', [[t]], {}));
  await check('labor invoice logo', t => run('labor-invoice-module.js', '_buildLogoHtml', [[t]], {}));
  await check('agreement page', t => run('print-utils.js', 'window.dacsAgreementHtml', [{ docLinkUrl: t, title: t }], {}));

  console.log('\nThe buttons still open the right person, category or photo');
  const workerRow = pay(GOOD);
  await press('payroll list: View All Receipts', run(EX, 'renderPayrollTable', [], base(GOOD)), 'openWorkerSummaryModal', [GOOD]);
  await press('project detail: View All Receipts', run(EX, 'mvpRenderPayrollInDetail', [[workerRow]], base(GOOD)), 'openWorkerSummaryModal', [GOOD]);
  const jpg = "https://x.test/uploads/Ana's receipt (1).jpg?token=a&b=c";
  await press('Overhead category', run('overhead-module.js', '_ovhdRenderBreakdown', [{ "Driver's fee": 5 }, 5], { _ovhdCatColor: () => '#123456' }), 'openCategoryDetail', ["Driver's fee", '#123456']);
  await press('BOQ photo', run('boq-module.js', 'buildPhotosRow', ['c1', { id: 's1', images: [{ url: jpg, name: 'a' }] }], {}), 'boqOpenPhoto', [jpg]);
  await press('Expense Inbox: Download', run('expense-inbox.js', '_eiRender', ['box'], { _eiState: { box: { sys: 'pm', filter: 'pending', collapsed: false, expandedId: 'i1', expanded: { i1: true }, items: [{ id: 'i1', status: 'pending', imageUrl: jpg, imageName: "Ana's.jpg", createdBy: 'a' }] } } }), '_eiDownload', [jpg, "Ana's.jpg"]);
  const conJpg = run('pm-admin.js', '_pmContractFilesViewer', [{ workerName: 'A', capHistory: [{ fileUrl: jpg, fileName: 'a' }] }, 'labor', 'k1'], { _pmLcCol: () => ({}) });
  await press('contract file: Edit', conJpg, '_pmContractFileRename', ['k1', jpg, 'labor']);
  await press('contract file: Delete', conJpg, '_pmContractFileDelete', ['k1', jpg, 'labor']);
  await press('agreement page: Open Agreement PDF', run('print-utils.js', 'window.dacsAgreementHtml', [{ docLinkUrl: jpg }], {}), 'window.open', [jpg, '_blank']);
  await press('material request: Mark as Purchased', run('construction-module.js', 'renderRequestCard', [{ id: 'q1', workerName: 'A', status: 'pending', items: [{ id: "i'1", name: 'a', quantity: 1, status: 'pending' }] }], {}), 'updateItemStatus', ['q1', "i'1", 'purchased']);
  await press('notification', run('construction-module.js', 'renderNotificationDropdown', [], { notificationsData: [{ id: 'n1', relatedId: 'r1', type: 'request', message: 'a' }], _NOTIF_META: {} }), 'handleNotificationClick', ['n1', 'r1', 'request']);

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();

function rowsDb(docs) {
  const q = { where: () => q, orderBy: () => q, get: async () => ({ empty: !docs.length, docs }) };
  return { collection: () => q };
}
function paymentsDb(t) {
  const docs = [{ id: 'r1', data: () => ({ billingPeriod: t, projectName: t, status: 'pending', amount: 5 }) }];
  const q = { where: () => q, get: async () => ({ empty: false, docs }) };
  return { db: { collection: () => q } };
}
