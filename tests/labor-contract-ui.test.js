// ════════════════════════════════════════════════════════════════════
// NEW / EDIT LABOR CONTRACT REDESIGN TESTS: run with  node tests/labor-contract-ui.test.js
//
// Zero dependencies. The contract pop-up got a new look ON TOP of its old fields:
// every input keeps its id and value, js/labor-contract-ui.js draws the names to tap,
// the agreement and the checklist from them.
//   U…  the pure half of js/labor-contract-ui.js (no document);
//   M…  the markup in admin.html;
//   H…  the hooks in js/expenses-module.js and js/linked-labor.js;
//   P…  Project Management's two pop-ups (worker, Out Source) and js/pm-admin.js.
// Spec: docs/superpowers/specs/2026-12-26-labor-contract-form-redesign-design.md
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
function slice(src, from, to) {
  const a = src.indexOf(from); assert(a >= 0, 'SLICE NOT FOUND: ' + from);
  const b = src.indexOf(to, a + from.length); assert(b > a, 'SLICE END NOT FOUND: ' + to);
  return src.slice(a, b);
}

const UI_SRC = read('js/labor-contract-ui.js');
const HTML = read('admin.html');
const EXP = read('js/expenses-module.js');
const LL = read('js/linked-labor.js');
const PM = read('js/pm-admin.js');

function loadUI() {
  const sandbox = { window: {}, console };
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);
  for (const f of ['add-expense-ui.js', 'add-payroll-ui.js', 'labor-contract-ui.js'])
    vm.runInContext(read('js/' + f), sandbox, { filename: f });
  return sandbox.window.LaborContractUI;
}

// ── U: the pure half ─────────────────────────────────────────────────
console.log('\nlabor-contract-ui: the pure half');
let UI = null;
test('U0 the file loads without a document and sets window.LaborContractUI', () => {
  assert(UI_SRC, 'js/labor-contract-ui.js is missing');
  UI = loadUI();
  assert(UI && typeof UI.agreement === 'function', 'LaborContractUI.agreement missing');
  for (const form of [UI, UI.pmLc, UI.pmOc]) assert(form.ready() === true, 'without a page, ready() must not stop a save');
});

const CONTRACTS = [
  { id: 'n1', workerName: 'Nestor Villaruz', trade: 'Tile setter', category: 'labor' },
  { id: 'd1', workerName: 'Dante Escario', trade: '', category: 'labor' },
  { id: 'v1', workerName: 'Bright Electrical', category: 'outsource' },
];
const PAYROLL = [
  { workerName: 'Dante Escario', role: 'Foreman', contractId: 'd1', paymentDate: '2026-12-20' },
  { workerName: 'Bright Electrical', role: '', contractId: 'v1', paymentDate: '2026-12-22' },
  { workerName: 'Rey Montefalco', role: 'Helper', paymentDate: '2026-12-01' },
];
const s = (o) => Object.assign({ mode: 'new', category: 'labor', shape: 'single', name: 'Nestor Villaruz', trade: 'Tile setter',
  payType: 'pakyaw', job: 'Kitchen tiling', works: [], amount: 48000, signed: false, account: null, jobWasBlank: false }, o);
const left = (a) => a.checks.filter(c => !c.done).map(c => c.key);

test('U1 known people: last paid first, with the work they were last recorded with', () => {
  eq(UI.known(PAYROLL, CONTRACTS, 'labor').map(p => [p.name, p.role]),
     [['Dante Escario', 'Foreman'], ['Rey Montefalco', 'Helper'], ['Nestor Villaruz', 'Tile setter']]);
});
test('U2 a vendor is never offered as a worker, nor a worker as a vendor', () => {
  assert(!UI.known(PAYROLL, CONTRACTS, 'labor').some(p => /Bright/.test(p.name)), 'a vendor among the workers');
  eq(UI.known(PAYROLL, CONTRACTS, 'outsource').map(p => p.name), ['Bright Electrical']);
});
test('U3 names to tap: known people, then matches while typing, nothing once the name is known', () => {
  const list = UI.known(PAYROLL, CONTRACTS, 'labor');
  eq(UI.names(list, ''), { label: 'Worked with you before:', names: ['Dante Escario', 'Rey Montefalco', 'Nestor Villaruz'] });
  eq(UI.names(list, 'nes'), { label: 'Is it', names: ['Nestor Villaruz'] });
  eq(UI.names(list, 'nestor  VILLARUZ'), { label: '', names: [] });
  eq(UI.names(list, 'Someone New'), { label: '', names: [] });
  eq(UI.names([], ''), { label: '', names: [] });
});
test('U4 one job: the agreement and the checklist', () => {
  const a = UI.agreement(s());
  eq([a.name, a.named, a.big, a.bigOn, a.small], ['Nestor Villaruz', true, '₱48,000.00', true, 'Total agreed price']);
  eq([a.jobsHead, a.jobs], ['Job', ['Kitchen tiling']]);
  eq(a.rows, [['Their work', 'Tile setter'], ['Worker type', 'Pakyaw']]);
  eq([a.sign, a.todo, a.title], ['No signed copy yet', 0, 'Ready to save']);
  eq(a.checks.map(c => c.label), ['Worker’s name', 'The job', 'Total price']);
});
test('U5 an empty form says what is missing, and invents nothing', () => {
  const a = UI.agreement(s({ name: '  ', trade: '', job: '', amount: 0 }));
  eq([a.name, a.named, a.big, a.bigOn], ['Worker’s name', false, '₱0.00', false]);
  eq(a.jobs, ['No job typed yet']);
  eq(left(a), ['name', 'job', 'amount']);
  eq([a.todo, a.title], [3, '3 more to fill in']);
});
test('U6 many jobs need one job, not a short name; paid per day needs no price', () => {
  const many = UI.agreement(s({ shape: 'lumpsum', job: '', works: ['Masonry', 'Plumbing'] }));
  eq([many.jobsHead, many.jobs, many.small, many.todo], ['Jobs', ['Masonry', 'Plumbing'], 'One price for all the jobs', 0]);
  const none = UI.agreement(s({ shape: 'lumpsum', job: 'General works', works: [] }));
  eq([none.jobs, left(none)], [['No jobs typed yet'], ['job']]);
  const day = UI.agreement(s({ shape: 'daily', amount: 0 }));
  eq([day.big, day.bigOn, day.small, day.todo], ['Paid per day', true, 'No total price', 0]);
});
test('U7 Edit: a contract saved without a job name is not refused for it, but a name cannot be cleared', () => {
  eq(left(UI.agreement(s({ mode: 'edit', job: '', jobWasBlank: true }))), []);
  eq(left(UI.agreement(s({ mode: 'edit', job: '', jobWasBlank: false }))), ['job']);
});
test('U8 only what the form asks is in the agreement; the signed copy shows', () => {
  // trade null, payType '' and account null = that question is not on this form.
  const a = UI.agreement(s({ category: 'outsource', name: 'Bright Electrical', signed: true, trade: null, payType: '' }));
  eq(a.rows, [['Kind', 'Out Source']]);
  eq(UI.agreement(s({ category: 'outsource', trade: null, payType: 'inhouse' })).rows, [['Kind', 'Out Source'], ['Hired as', 'In-house']], 'Project Management asks a vendor too');
  eq(UI.agreement(s({ trade: null })).rows, [['Worker type', 'Pakyaw']], 'Project Management has no box for their work');
  eq([a.sign, a.checks[0].label, a.who], ['Signed copy added', 'Company or crew name', 'Company or crew']);
});
test('U9 the WorkMate line shows only where the account is known or can be chosen', () => {
  eq(UI.agreement(s({ account: false })).rows[2], ['WorkMate app', 'Not linked']);
  eq(UI.agreement(s({ account: true })).rows[2], ['WorkMate app', 'Linked']);
  eq(UI.agreement(s({ account: null })).rows.length, 2);
});

test('U10 the words that change with the kind of agreement', () => {
  const w = (o) => UI.words(s(o));
  eq([w().job, w().hint, w().example, w().price], ['What is the job?', '', 'e.g. Tiling, kitchen and bathroom', 'What is the total agreed price?']);
  eq([w({ shape: 'lumpsum' }).job, w({ shape: 'lumpsum' }).hint], ['Short name for this contract', 'Optional. Blank uses the job names.']);
  eq(w({ shape: 'lumpsum', mode: 'edit' }).hint, 'Optional.', 'Edit saves a blank as a blank, so nothing else is promised');
  assert(/one total price/.test(w({ shape: 'lumpsum' }).price) && /Do not split/.test(w({ shape: 'lumpsum' }).priceHint), 'one price for many jobs');
  assert(/Windows/.test(w({ category: 'outsource' }).example), 'a vendor example');
});
test('U11 Project Management: a payment is a line of a daily bill, and names its worker by the contract', () => {
  const cs = [{ id: 'a', workerName: 'Ana Cruz' }, { id: 'b', workerName: 'Ben Lim' }, { id: 'c', workerName: 'Carlo Uy' }];
  const bills = [{ weekEndingDate: '2026-12-01', entries: [{ contractId: 'c' }, { contractId: 'gone' }, {}, null] },
    { weekEndingDate: '2026-12-20', entries: [{ contractId: 'b' }] }, { weekEndingDate: '2026-12-21' }];
  eq(UI.knownFromBills(bills, cs).map(p => p.name), ['Ben Lim', 'Carlo Uy', 'Ana Cruz'], 'last paid first, then the rest');
  eq(UI.knownFromBills(undefined, undefined), []);
});

// ── M: the markup ────────────────────────────────────────────────────
console.log('\nadmin.html: the pop-up');
let MODAL = '';
test('M0 the pop-up is there, once, in the shared look', () => {
  MODAL = slice(HTML, '<div id="laborContractModal"', '<div id="editPayrollModal"');
  eq(HTML.split('id="laborContractModal"').length - 1, 1, 'copies of the pop-up');
  assert(/class="exp-modal apx lcx"/.test(MODAL) && /role="dialog"/.test(MODAL) && /aria-labelledby="lcModalTitle"/.test(MODAL), 'not the apx look');
});
test('M1 every old field is kept, once', () => {
  for (const id of ['lcId', 'lcCategory', 'lcModalTitle', 'lcWorkerLabel', 'lcWorker', 'lcScopeLabel', 'lcScope', 'lcAccountGroup', 'lcAccount', 'lcAccountNote',
    'lcWorksBox', 'lcWorksList', 'lcTradeRow', 'lcTrade', 'lcTradeNames', 'lcAmountRow', 'lcAmount', 'lcAmountHint', 'lcDailyNote', 'lcNotes',
    'lcReasonGroup', 'lcReasonLabel', 'lcReason', 'lcAgreementRow', 'lcAgreementLabel', 'lcAgrPdfInput', 'lcAgrPdfLink', 'lcAgrPdfName', 'lcAgrPdfRemoveBtn',
    'lcAgrWorkerName', 'lcAgrCompanyName', 'lcBasisLockNote', 'lcSaveBtn'])
    eq(HTML.split('id="' + id + '"').length - 1, 1, id);
  // LinkedLabor.formOpened locks daily ↔ fixed on these radios and dims their label.
  for (const v of ['single', 'lumpsum', 'daily'])
    assert(new RegExp('<label class="apx-card"><input type="radio" name="lcShape" value="' + v + '"[^>]*onchange="lcApplyShapeMode\\(\\)"').test(MODAL), 'lcShape ' + v);
  for (const v of ['pakyaw', 'inhouse']) assert(new RegExp('name="lcPayType" value="' + v + '"').test(MODAL), 'lcPayType ' + v);
  eq((MODAL.match(/name="lcShape"[^>]*checked/g) || []).length, 1, 'one shape picked');
});
test('M2 `required` stays on the name and price, so the form guards itself if the script fails', () => {
  assert(/id="lcWorker"[^>]*required/.test(MODAL), 'name');
  assert(/id="lcAmount"[^>]*required/.test(MODAL), 'price');
  const shape = slice(EXP, 'function lcApplyShapeMode()', '// Load a contract');
  assert(/removeAttribute\('required'\)/.test(shape), 'a hidden required price would block a paid-per-day save');
});
test('M3 plain words, and none of the old office words', () => {
  for (const w of ['Who are you hiring?', 'Their work', 'Are they from outside, or on your team?', 'What did you agree on?', 'One job, one price',
    'Many jobs, one price', 'Paid per day', 'What is the job?', 'Which jobs are included?', 'What is the total agreed price?', 'Anything to keep with it?',
    'Show it on their WorkMate app?', 'Ready to save'])
    assert(MODAL.includes(w), 'missing: ' + w);
  for (const w of ['Agreed Amount', '/ Cap', 'Pay Type', 'Contract Type', 'Scope / Job', 'Works Covered', 'policy manual'])
    assert(!MODAL.replace(/<!--[\s\S]*?-->/g, '').includes(w), 'still there: ' + w);
});
test('M4 each needed answer has its own message, and the needed ones come before the optional ones', () => {
  for (const k of ['name', 'job', 'amount']) assert(MODAL.includes('data-err="' + k + '"'), k);
  assert(MODAL.indexOf('id="lcAmount"') < MODAL.indexOf('id="lcAgreementRow"'), 'price before the signed copy');
  assert(MODAL.indexOf('id="lcAgreementRow"') < MODAL.indexOf('id="lcAccountGroup"'), 'signed copy before the account');
});
test('M5 the script loads after the three it needs, and the test is in npm test', () => {
  const at = (f) => HTML.indexOf('src="js/' + f);
  assert(at('labor-contract-ui.js') > 0, 'not loaded');
  for (const f of ['expenses-module.js', 'add-expense-ui.js', 'add-payroll-ui.js']) assert(at(f) > 0 && at(f) < at('labor-contract-ui.js'), 'loads before ' + f);
  assert(read('package.json').includes('node tests/labor-contract-ui.test.js'), 'not in npm test');
});

// ── H: the hooks ─────────────────────────────────────────────────────
console.log('\nexpenses-module.js / linked-labor.js: the hooks');
const SAVE = slice(EXP, 'async function handleSaveLaborContract(', '// Raise cap.');
test('H1 the save asks ready() first, and the old guards stay', () => {
  const ask = SAVE.indexOf('LaborContractUI.ready()');
  assert(ask > 0 && ask < SAVE.indexOf('showExpLoading('), 'ready() is not asked before saving');
  assert(/Enter the worker name\./.test(SAVE) && /if \(!daily && agreedAmount <= 0\)/.test(SAVE), 'an old guard is gone');
});
test('H1b a missing reason is said under its question, not in a message that covers Save', () => {
  const refused = SAVE.slice(SAVE.lastIndexOf('catch (err)'));
  assert(/err\.code === 'REASON_REQUIRED' && window\.LaborContractUI\) \{ window\.LaborContractUI\.askReason\(\); return; \}/.test(refused), 'not asked in the form');
  assert(refused.indexOf('askReason()') < refused.indexOf('showExpNotif('), 'the message comes first');
  assert(/finally \{ showExpLoading\('lcSaveBtn', false\); \}/.test(refused), 'Save stays switched off');
});
test('H2 a blank short name becomes the job names on a new contract only', () => {
  const line = (SAVE.match(/const scope = .*;/) || [''])[0];
  const scope = (typed, works, id) => new Function('typedScope', 'works', 'id', line + ' return scope;')(typed, works, id);
  assert(line, 'no scope line');
  eq(scope('', ['Masonry', 'Plumbing'], ''), 'Masonry, Plumbing');
  eq(scope('General works', ['Masonry'], ''), 'General works');
  eq(scope('', ['Masonry', 'Plumbing'], 'c1'), '', 'Edit: a blank stays a blank (a new name would be a change of terms)');
  eq(scope('', [], ''), '');
});
test('H3 New and Edit both open the look, and it is redrawn when the account list arrives', () => {
  const opens = slice(EXP, 'function lcOpenNew(', 'function setupLaborContractFormListeners(');
  assert(/lcFormOpened\(null, /.test(opens) && /lcFormOpened\(c, /.test(opens), 'an opening is not told');
  const fn = slice(EXP, 'function lcFormOpened(', '\n}');
  assert(/LaborContractUI\.opened\(c\)/.test(fn) && /\.then\(/.test(fn) && /LaborContractUI\.refresh\(\)/.test(fn), 'not redrawn');
  assert(/LaborContractUI\.refresh\(\)/.test(slice(EXP, 'function _lcAgrRenderState()', '\n}')), 'a picked or removed PDF is not redrawn');
});
test('H4 "Inputted By" sits in the heading, not inside the two-column form', () => {
  assert(!/InputtedBy\.mark\('laborContractForm'/.test(EXP), 'still put first inside the form');
  eq((EXP.match(/InputtedBy\.mark\(document\.querySelector\('#laborContractModal \.apx-hd-sub'\)/g) || []).length, 2, 'New and Edit');
});
test('H5 it only draws: no save, no table, and typed text is escaped', () => {
  const code = UI_SRC.replace(/\/\/.*$/gm, '');
  assert(!/sbClient|\bdb\.|\.rpc\(|collection\(|storage\./.test(code), 'it touches the database');
  assert(!/lc_link|LinkedLabor\.link/.test(code), 'it links an account');
  const paints = code.match(/innerHTML\s*=\s*[^;]+/g) || [];
  eq(paints.length, 1, 'one place writes HTML');
  assert(/esc\(n\)/.test(code) && /esc\(j\)/.test(code) && /esc\(r\[1\]\)/.test(code) && /esc\(c\.label\)/.test(code), 'typed text drawn without esc()');
});
test('H6 the account is never chosen from the typed name', () => {
  const code = UI_SRC.replace(/\/\/.*$/gm, '');
  assert(/Account'\)/.test(code), 'the account box is no longer read: update this test');
  assert(!/Account'\)\s*\.(value\s*=[^=]|selectedIndex)/.test(code), 'the script sets the account');
  assert(/No, keep it in the office only/.test(LL) && !/Not linked \(typed name only\)/.test(LL), 'the plain first choice');
});

// ── P: Project Management ────────────────────────────────────────────
console.log('\nProject Management: the worker and Out Source pop-ups');
const PMF = {
  pmLc: { modal: 'pmLaborContractModal', until: '<!-- Labor Contract ledger -->', form: 'pmLaborContractForm', shapes: ['single', 'lumpsum', 'daily'], save: 'window.pmLcSave = ', draw: 'function _pmLcAgrRenderState()',
    open: ['window.pmLcOpenNew = ', 'window.pmLcOpenEdit = '] },
  pmOc: { modal: 'pmOutsourceContractModal', until: '<!-- Out Source Contract ledger -->', form: 'pmOutsourceContractForm', shapes: ['fixed', 'daily'], save: 'window.pmOcSave = ', draw: 'function _pmOcAgrRenderState()',
    open: ['window.pmOcOpenNew = ', 'window.pmOcOpenEdit = '] },
};
const bothPm = (fn) => Object.keys(PMF).forEach((k) => fn(k, PMF[k], slice(HTML, '<div id="' + PMF[k].modal + '"', PMF[k].until)));

test('P1 both pop-ups are there, once, in the shared look, and still save through their own function', () => bothPm((k, f, html) => {
  eq(HTML.split('id="' + f.modal + '"').length - 1, 1, 'copies of ' + f.modal);
  assert(/class="exp-modal apx lcx[" ]/.test(html) && html.includes('aria-labelledby="' + k + 'ModalTitle"'), k + ': not the apx look');
  assert(html.includes('<form id="' + f.form + '" onsubmit="' + k + 'Save(event)">'), k + ': the form does not save');
}));
test('P2 every element the script needs is on all three forms', () => {
  // $('Name') is read as lcName, pmLcName and pmOcName; opt('Name') may be missing.
  const need = [...new Set([...UI_SRC.replace(/\/\/.*$/gm, '').matchAll(/\$\('(\w+)'\)|(?:put|paint|shown)\('(\w+)'/g)].map(m => m[1] || m[2]))];
  assert(need.length > 20, 'the script is read differently now: update this test (' + need.length + ')');
  for (const p of ['lc', 'pmLc', 'pmOc']) for (const n of need) eq(HTML.split('id="' + p + n + '"').length - 1, 1, p + n);
});
test('P3 every old field and choice is kept', () => {
  for (const id of ['pmLcId', 'pmLcWorkerNames', 'pmLcWorksBox', 'pmLcWorksList', 'pmLcAmountStep', 'pmLcDailyNote', 'pmLcAgrPdfLink', 'pmLcAgrPdfName', 'pmLcAgrCompanyName',
    'pmOcId', 'pmOcWorkerNames', 'pmOcAmountStep', 'pmOcDailyNote', 'pmOcAgrPdfLink', 'pmOcAgrPdfName']) eq(HTML.split('id="' + id + '"').length - 1, 1, id);
  bothPm((k, f, html) => {
    eq([...html.matchAll(new RegExp('name="' + k + 'Shape" value="(\\w+)"[^>]*onchange="' + k + 'ApplyShape\\(\\)"', 'g'))].map(m => m[1]), f.shapes, k + ' kinds of agreement');
    eq([...html.matchAll(new RegExp('name="' + k + 'PayType" value="(\\w+)"', 'g'))].map(m => m[1]), ['pakyaw', 'inhouse'], k + ' worker types');
    eq((html.match(/ checked[ >]/g) || []).length, 2, k + ': one shape and one worker type picked');
  });
});
test('P4 plain words, and none of the old office words', () => bothPm((k, f, html) => {
  const seen = html.replace(/<!--[\s\S]*?-->/g, '');
  for (const w of ['Are they from outside, or on your team?', 'What did you agree on?', 'Paid per day', 'What is the job?', 'What is the total agreed price?', 'Anything to keep with it?', 'Ready to save', 'Save contract'])
    assert(seen.includes(w), k + ' missing: ' + w);
  for (const w of ['Lumpsum</span>', 'Daily basis', 'ONE cap', 'over-cap', 'set limit', 'Works covered', 'printed name', 'Save job'])
    assert(!seen.includes(w), k + ' still there: ' + w);
}));
test('P5 a missing answer has its message; a stray click outside no longer throws the form away', () => bothPm((k, f, html) => {
  for (const e of ['name', 'job', 'amount'].concat(k === 'pmLc' ? ['works'] : [])) assert(html.includes('data-err="' + e + '"'), k + ' ' + e);
  assert(!/event\.target===this/.test(html), k + ': a click outside closes it');
  assert((html.match(new RegExp("pmCloseModal\\('" + f.modal + "'\\)", 'g')) || []).length === 2, k + ': the X and Cancel close it');
}));
test('P6 the save asks ready() first, keeps its old guards, and cannot be sent twice', () => bothPm((k, f) => {
  const save = slice(PM, f.save, '\n};\n');
  const ask = save.indexOf('LaborContractUI.' + k + '.ready()');
  assert(ask > 0 && ask < save.indexOf('storage.ref(') && ask < save.indexOf('.add('), k + ': ready() is not asked before saving');
  assert(/if \(!workerName\)/.test(save) && /if \(!daily && agreedAmount <= 0\)/.test(save), k + ': an old guard is gone');
  assert(save.indexOf("showExpLoading('" + k + "SaveBtn', true)") > ask && save.indexOf("showExpLoading('" + k + "SaveBtn', true)") < save.indexOf('storage.ref('), k + ': Save stays on while it saves');
  assert(new RegExp("finally \\{ showExpLoading\\('" + k + "SaveBtn', false\\); \\}").test(save), k + ': Save stays off after an error');
}));
test('P7 a blank short name becomes the job names on a new contract only', () => {
  const line = (slice(PM, PMF.pmLc.save, '\n};\n').match(/const scope = .*;/) || [''])[0];
  const scope = (typed, works, id) => new Function('typedScope', 'works', 'id', line + ' return scope;')(typed, works, id);
  eq([scope('', ['Masonry', 'Plumbing'], ''), scope('General works', ['Masonry'], ''), scope('', ['Masonry'], 'c1'), scope('', [], '')],
     ['Masonry, Plumbing', 'General works', '', '']);
});
test('P8 New and Edit open the look after the fields are filled, and a picked or removed PDF redraws it', () => bothPm((k, f) => {
  f.open.forEach((o, i) => {
    const fn = slice(PM, o, '\n};\n'), told = fn.indexOf('LaborContractUI.' + k + '.opened(' + (i ? 'c' : 'null') + ')');
    assert(told > 0 && told > fn.indexOf('AgrPopulate(') && told > fn.indexOf("Notes').value"), k + ': ' + o + 'is not told, or too early');
  });
  assert(slice(PM, f.draw, '\n}').includes('LaborContractUI.' + k + '.refresh()'), k + ': not redrawn');
}));
test('P9 "Inputted By" sits in the heading, not inside the two-column form', () => {
  const calls = [];
  const sub = { sub: 1 };
  const head = { nextElementSibling: 'the form', querySelector: (q) => (q === '.apx-hd-sub' ? sub : null) };
  const run = (inApx) => new Function('document', 'window', 'InputtedBy', slice(PM, 'function _pmInputtedBy(', '\n}') + '\n} _pmInputtedBy("t", {id:1});')(
    { getElementById: () => ({ closest: (q) => (q === (inApx ? '.apx-hd' : '.pm-modal-header') ? head : null) }) }, { InputtedBy: 1 }, { mark: (...a) => calls.push(a) });
  run(true); run(false);
  eq(calls, [[sub, { id: 1 }], ['the form', { id: 1 }, 'prepend']]);
});
test('P10 the old styles only these forms used are gone', () => {
  const css = read('css/pm-admin.css') + HTML;
  for (const c of ['pm-lc-step', 'pm-lc-payopt', 'pm-lc-amtbox', 'pm-lc-reassure', 'lc-shape', 'lc-works-box', 'lc-works-count']) assert(!css.includes(c), c);
  for (const c of ['.lc-work-row{', '.lc-work-input{', '.lc-work-del{', '.lc-work-add{']) assert(HTML.includes(c), 'still needed: ' + c);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) { failures.forEach(f => console.log('  - ' + f)); process.exit(1); }
