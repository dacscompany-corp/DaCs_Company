// ═════════════════════════════════════════════════
// PARTIAL DOWNPAYMENTS (owner, 20 Dec 2026)
//   node tests/partial-downpayments.test.js
// A project's first downpayment is "Downpayment", each one after it "Partial Downpayment 1", 2, …
// The rule (js/project-finance.js), both billing windows, and every place that names a billing.
// The owner's choice of which one is the Downpayment: 0145.
// Receipts: migrations 0144 and 0145, supabase/tests/partial_downpayments.pglite.mjs.
// Spec: docs/superpowers/specs/2026-12-20-partial-downpayments-design.md
// ═════════════════════════════════════════════════
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const PF = require('../js/project-finance.js');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const admin = read('admin.html'), exp = read('js/expenses-module.js'), portal = read('js/portal-app.compiled.js');
const client = read('js/client-app.js'), clientHtml = read('client.html');
const cut = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); if (a < 0 || b < 0) throw new Error('SLICE NOT FOUND: ' + from); return src.slice(a, b); };

let passed = 0, failed = 0;
const eq = (a, b, m) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, m);
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e.stack || e)); }
}
const at = (iso) => ({ toMillis: () => new Date(iso).getTime() });
const dp = (id, month, year, createdAt, more) => ({ id, folderId: 'f', fundingType: 'downpayment', month, year, createdAt, ...more });
const names = (list) => Object.fromEntries(PF.pfNumberDownpayments(list).map((p) => [p.id, PF.pfDownpaymentName(p)]));

(async () => {
  console.log('\nThe rule');
  await test('one downpayment keeps its plain name, whatever billing number it carries', () => {
    eq(names([dp('a', 'July', 2026, at('2026-07-01'), { billingNumber: 1 })]), { a: 'Downpayment' });
  });
  await test('the first is Downpayment, the next ones Partial Downpayment 1, 2, 3, by billing month', () => {
    eq(names([dp('d', 'January', 2027), dp('b', 'October', 2026), dp('c', 'December', 2026), dp('a', 'February', 2026)]),
      { d: 'Partial Downpayment 3', b: 'Partial Downpayment 1', c: 'Partial Downpayment 2', a: 'Downpayment' });
  });
  await test('in the same month, the one added first comes first; one not saved yet is the newest', () => {
    eq(names([dp('new', 'July', 2026, null), dp('b', 'July', 2026, at('2026-07-09T03:00:00Z')), dp('a', 'July', 2026, '2026-07-09T02:59:59.999Z')]),
      { new: 'Partial Downpayment 2', b: 'Partial Downpayment 1', a: 'Downpayment' });
    eq(names([dp('z', 'July', 2026, at('2026-07-09')), dp('y', 'July', 2026, at('2026-07-09'))]), { z: 'Partial Downpayment 1', y: 'Downpayment' }, 'an exact tie goes by id');
  });
  await test('other billings and other projects are never counted', () => {
    const list = [dp('a', 'May', 2026), { id: 'm', folderId: 'f', fundingType: 'mobilization', month: 'April', year: 2026 },
      { id: 'p', folderId: 'f', fundingType: 'progress', billingNumber: 2, month: 'April', year: 2026 }, { ...dp('o', 'June', 2026), folderId: 'g' }, { ...dp('n', 'April', 2026), folderId: null }];
    eq(PF.pfNumberDownpayments(list).map((p) => p.partialNo), [0, 0, 0, 0, 0]);
    eq(list.map((p) => p.id), ['a', 'm', 'p', 'o', 'n'], 'the list keeps its order');
  });
  await test('removing one renumbers the rest; a billing number is never written', () => {
    const list = [dp('a', 'May', 2026), dp('b', 'June', 2026), dp('c', 'July', 2026)];
    eq(names(list).c, 'Partial Downpayment 2');
    eq(names(list.slice(1)), { b: 'Downpayment', c: 'Partial Downpayment 1' });
    assert(!list.some((p) => 'billingNumber' in p));
    eq(PF.pfDuplicateBillingNumbers(list), [], 'no false "Billing #1 is used twice"');
  });

  await test('the one the owner chose is the Downpayment; the rest stay in date order; the newest choice wins', () => {
    const list = () => [dp('a', 'September', 2026, at('2026-09-01')), dp('b', 'September', 2026, at('2026-12-19')), dp('c', 'October', 2026, at('2026-10-01'))];
    const l = list(); l[1].downpaymentFirstAt = at('2026-12-20T01:00:00Z');
    eq(names(l), { a: 'Partial Downpayment 1', b: 'Downpayment', c: 'Partial Downpayment 2' });
    l[2].downpaymentFirstAt = '2026-12-20T02:00:00.123456+00:00';
    eq(names(l), { a: 'Partial Downpayment 1', b: 'Partial Downpayment 2', c: 'Downpayment' });
    l[0].downpaymentFirstAt = at('2026-12-20T03:00:00Z');
    eq(names(l), names(list()), 'choosing the original again puts everything back');
  });

  console.log('\nThe two windows');
  const CODE = [cut(exp, 'function openEditProjectModal', '// ── How the client paid a billing'),
    cut(exp, 'const _FUNDING_AMOUNT_LABELS', '// ════════════════════════════════════════════════════════════\n// SELECT PROJECT'),
    cut(exp, 'function openCreateMonthModal', 'window.onFillFromPaymentRequest'),
    cut(exp, 'function onFundingTypeChange', '// ════════════════════════════════════════════════════════════\n// FOLDER CRUD')].join('\n');
  function page(projects) {
    const els = {}, radios = { fundingType: 'mobilization', editFundingType: 'mobilization' }, adds = [], notes = [], sets = [], fail = {};
    const el = (id) => els[id] || (els[id] = { id, style: {}, value: '', textContent: '', hidden: false });
    el('createProjectForm').reset = () => { radios.fundingType = 'mobilization'; ['projMonth', 'projYear', 'projBudget'].forEach((i) => { el(i).value = ''; }); el('createProjectFirst').checked = false; };
    const ctx = { ...PF, console: { error() {} }, Number, window: {}, expFolders: [{ id: 'f', name: 'De Leon Residence' }], expProjects: PF.pfNumberDownpayments(projects),
      _pendingFolderId: null, _expandedFolders: new Set(), _bpPayMap: {}, _bpPayOpen() {}, _bpPayPatch: async () => ({}), _uid: () => 'u',
      _pcPrepareEditProjectAllocation() {}, pcRenderBillingPreview() {}, pcFolderPolicy: () => ({}), _pcInsertInitialAllocation: async () => {}, _pcIsOwner: () => true,
      openExpModal() {}, closeExpModal() {}, showExpLoading() {}, showExpNotif: (t, k) => notes.push([k, t]), selectProject() {},
      pcSaveAllocationAdjustment: async () => {}, _pcAllocationChanged: () => false, _pcAllocationMap: { a: {}, b: {} }, _bpPayNeedsUpdate: () => '', _bpPayError() {}, _bpPayDupe: () => '',
      firebase: { firestore: { FieldValue: { serverTimestamp: () => 'now' } } },
      db: { collection: (t) => ({ add: async (d) => { adds.push([t, d]); return { id: 'new' }; }, doc: (id) => ({ set: async (d) => { sets.push([t, id, d]); }, update: async (d) => { if (fail.update) throw new Error(fail.update); sets.push([t, id, d]); }, delete: async () => {} }) }) },
      document: { getElementById: (id) => (/^pmPr/.test(id) ? null : el(id)), querySelector(q) {
        const n = q.match(/name="(\w+)"/)[1], v = q.match(/value="(\w+)"/);
        return v ? { set checked(x) { if (x) radios[n] = v[1]; } } : { value: radios[n] };
      } } };
    vm.createContext(ctx);
    vm.runInContext(CODE, ctx);
    ctx.window.currentUserRole = 'owner'; ctx.window.pcReadPolicyInputs = () => ({});
    return { ctx, el, radios, adds, notes, sets, fail, shown: (m) => [el(m + 'DownName').textContent, el(m + 'DownSub').textContent, el(m === 'createProject' ? 'projBudgetLabel' : 'editProjBudgetLabel').textContent] };
  }
  const saved = () => [dp('a', 'October', 2025, at('2025-10-01')), dp('b', 'December', 2025, at('2025-12-01'))];

  await test('Add: a project with none keeps "Downpayment"; with one, the choice is named Partial Downpayment 1', () => {
    const none = page([]);
    none.ctx.openCreateMonthModal('f');
    eq(none.shown('createProject'), ['Downpayment', "Client's first payment", 'Mobilization amount']);
    const one = page(saved().slice(0, 1));
    one.ctx.openCreateMonthModal('f');
    eq(one.shown('createProject'), ['Partial Downpayment 1', 'Another part of the downpayment', 'Mobilization amount'], 'named before it is chosen');
    one.radios.fundingType = 'downpayment'; one.ctx.onFundingTypeChange();
    eq(one.shown('createProject')[2], 'Partial Downpayment 1 amount');
  });
  await test('Add: the name follows the month typed, so an earlier one becomes the first', () => {
    const p = page(saved());
    p.ctx.openCreateMonthModal('f', 'downpayment');
    eq(p.shown('createProject')[0], 'Partial Downpayment 2');
    p.el('projMonth').value = 'November'; p.el('projYear').value = '2025'; p.ctx.window.bpNameDownpayment('createProject');
    eq(p.shown('createProject'), ['Partial Downpayment 1', 'Another part of the downpayment', 'Partial Downpayment 1 amount']);
    p.el('projMonth').value = 'September'; p.ctx.window.bpNameDownpayment('createProject');
    eq(p.shown('createProject'), ['Downpayment', "Client's first payment", 'Downpayment amount']);
    eq(p.ctx.expProjects.map((x) => x.partialNo), [0, 1], 'only a try-out: the saved billings keep their numbers');
  });
  await test('Edit: each downpayment shows its own name, and switching another billing to Downpayment names it', () => {
    const p = page([...saved(), { id: 'm', folderId: 'f', fundingType: 'mobilization', month: 'January', year: 2026, createdAt: at('2026-01-01') }]);
    p.ctx.openEditProjectModal('a');
    eq(p.shown('editProject'), ['Downpayment', "Client's first payment", 'Downpayment amount']);
    p.ctx.openEditProjectModal('b');
    eq(p.shown('editProject'), ['Partial Downpayment 1', 'Another part of the downpayment', 'Partial Downpayment 1 amount']);
    p.ctx.openEditProjectModal('m');
    eq(p.shown('editProject'), ['Partial Downpayment 2', 'Another part of the downpayment', 'Mobilization amount']);
  });
  await test('two downpayments, or two progress billings, can share a month; Mobilization and Final Payment still refuse a second one', async () => {
    const p = page([dp('a', 'July', 2026, at('2026-07-01')), { id: 'm', folderId: 'f', fundingType: 'mobilization', month: 'July', year: 2026 },
      { id: 'g', folderId: 'f', fundingType: 'progress', billingNumber: 1, month: 'July', year: 2026 }, { id: 'z', folderId: 'f', fundingType: 'final', month: 'July', year: 2026 }]);
    const add = async (type) => {
      p.ctx.openCreateMonthModal('f', type);
      p.el('projMonth').value = 'July'; p.el('projYear').value = '2026'; p.el('projBudget').value = '50,000';
      await p.ctx.handleCreateProject({ preventDefault() {} });
    };
    await add('downpayment');
    const row = p.adds.find(([t]) => t === 'projects')[1];
    eq([row.fundingType, row.month, row.year, 'billingNumber' in row, 'partialNo' in row], ['downpayment', 'July', 2026, false, false], 'the number is never stored');
    const before = p.adds.length;
    await add('mobilization');
    eq([p.adds.length - before, p.notes[p.notes.length - 1]], [0, ['error', 'July 2026 already has a mobilization period in this folder.']]);
    await add('final');
    eq([p.adds.length - before, p.notes[p.notes.length - 1]], [0, ['error', 'July 2026 already has a final period in this folder.']]);
    await add('progress');
    const prog = p.adds.filter(([t]) => t === 'projects').pop()[1];
    eq([p.adds.length - before > 0, prog.fundingType, prog.month, prog.billingNumber], [true, 'progress', 'July', 2], 'the second one this month is Progress Billing #2');
  });
  const sept = () => [dp('a', 'September', 2026, at('2026-09-01'), { monthlyBudget: 185000 }), dp('b', 'September', 2026, at('2026-12-19'), { monthlyBudget: 50000 })];
  await test('Edit: ticking "Make this one the Downpayment" swaps the two names, and only the choice is saved', async () => {
    const p = page(sept());
    p.ctx.openEditProjectModal('a');
    eq(p.el('editProjectFirstWrap').hidden, true, 'the Downpayment itself is not asked');
    p.ctx.openEditProjectModal('b');
    eq([p.el('editProjectFirstWrap').hidden, p.el('editProjectFirst').checked, p.el('editProjectFirstNote').textContent],
      [false, false, 'The September 2026 one (₱185,000.00) becomes Partial Downpayment 1.']);
    p.el('editProjectFirst').checked = true; p.ctx.window.bpNameDownpayment('editProject');
    eq(p.shown('editProject'), ['Downpayment', "Client's first payment", 'Downpayment amount']);
    await p.ctx.handleEditProject({ preventDefault() {} });
    eq(p.sets.filter(([t]) => t === 'projects'), [['projects', 'b', { month: 'September', year: 2026, fundingType: 'downpayment', downpaymentFirstAt: 'now' }]], 'one row, no created date touched');
    eq(p.sets.filter(([t]) => t === 'projectBudgets').map((x) => x[2].monthlyBudget), [50000], 'its own amount, unchanged');
    p.ctx.openEditProjectModal('b');
    eq(p.el('editProjectFirst').checked, false, 'opening again starts unticked');
    p.sets.length = 0; await p.ctx.handleEditProject({ preventDefault() {} });
    eq('downpaymentFirstAt' in p.sets.find(([t]) => t === 'projects')[2], false, 'unticked sends nothing');
  });
  await test('the choice is dropped when the billing stops being a partial; staff see no amount; a missing update says so', async () => {
    const p = page(sept());
    p.ctx.openEditProjectModal('b');
    p.el('editProjectFirst').checked = true; p.radios.editFundingType = 'final'; p.ctx.onEditFundingTypeChange();
    eq([p.el('editProjectFirstWrap').hidden, p.el('editProjectFirst').checked], [true, false]);
    p.ctx._pcIsOwner = () => false; p.ctx.openEditProjectModal('b');
    eq(p.el('editProjectFirstNote').textContent, 'The September 2026 one becomes Partial Downpayment 1.');
    p.fail.update = "Could not find the 'downpayment_first_at' column of 'projects' in the schema cache";
    p.el('editProjectFirst').checked = true; await p.ctx.handleEditProject({ preventDefault() {} });
    eq(p.notes.pop(), ['error', 'Choosing the Downpayment needs database update 0145 first.']);
  });
  await test('Add: the new one can take the name too', async () => {
    const p = page(sept().slice(0, 1));
    p.ctx.openCreateMonthModal('f', 'downpayment');
    p.el('projMonth').value = 'September'; p.el('projYear').value = '2026'; p.el('projBudget').value = '50,000'; p.ctx.window.bpNameDownpayment('createProject');
    eq([p.el('createProjectFirstWrap').hidden, p.shown('createProject')[0]], [false, 'Partial Downpayment 1']);
    p.el('createProjectFirst').checked = true; p.ctx.window.bpNameDownpayment('createProject');
    eq(p.shown('createProject')[0], 'Downpayment');
    await p.ctx.handleCreateProject({ preventDefault() {} });
    eq(p.adds.find(([t]) => t === 'projects')[1].downpaymentFirstAt, 'now');
  });
  await test('both windows carry the named parts once, and rename when the month or year changes', () => {
    for (const [mode, pre] of [['createProject', 'proj'], ['editProject', 'editProj']]) {
      for (const id of [mode + 'DownName', mode + 'DownSub', mode + 'FirstWrap', mode + 'First', mode + 'FirstNote']) eq(admin.split('id="' + id + '"').length - 1, 1, id);
      assert(new RegExp('id="' + pre + 'Month" required onchange="bpNameDownpayment\\(\'' + mode + '\'\\)"').test(admin), mode + ' month');
      assert(new RegExp('id="' + pre + 'Year" required oninput="bpNameDownpayment\\(\'' + mode + '\'\\)"').test(admin), mode + ' year');
    }
  });

  console.log('\nEvery other place that names a billing');
  await test('Project Control cards, overview and Billing Request', () => {
    const ctx = { ...PF }; vm.createContext(ctx);
    vm.runInContext(cut(portal, 'const FUNDING_LBLS', '\nfunction _pcBillingWhen('), ctx);
    vm.runInContext(cut(portal, 'function mapMonthlyProject(', '\n}\n') + '\n}', ctx);
    const months = PF.pfNumberDownpayments([...saved(), { id: 'p', folderId: 'f', fundingType: 'progress', billingNumber: 2, month: 'March', year: 2026 }]);
    eq(months.map((m) => ctx._pcBillingName(ctx.mapMonthlyProject(m))), ['Downpayment', 'Partial Downpayment 1', 'Progress Billing #2']);
    assert(/setMonthsRaw\(pfNumberDownpayments\(/.test(portal), 'the portal numbers them as they load');
  });
  await test('the old panel, pickers and printed report', () => {
    const ctx = { ...PF }; vm.createContext(ctx);
    vm.runInContext([cut(exp, 'function _fundingLabel(', '\n}\n') + '\n}', cut(exp, 'function _pcFundingLabel(', '\n}\n') + '\n}'].join('\n'), ctx);
    const [a, b] = PF.pfNumberDownpayments(saved());
    eq([ctx._fundingLabel(a), ctx._fundingLabel(b)], ['💰 Downpayment', '💰 Partial Downpayment 1']);
    eq([ctx._pcFundingLabel(a), ctx._pcFundingLabel(b)], ['Downpayment', 'Partial Downpayment 1']);
    assert(/expProjects = pfNumberDownpayments\(snap\.docs/.test(exp), 'expenses numbers them as they load');
  });
  await test("the client's own page", () => {
    const ctx = { ...PF }; vm.createContext(ctx);
    vm.runInContext(cut(client, 'function formatFundingType(', '\n}\n') + '\n}', ctx);
    eq([0, 1].map((n) => ctx.formatFundingType('downpayment', null, n)), ['Downpayment', 'Partial Downpayment 1']);
    assert(clientHtml.indexOf('js/project-finance.js') > 0 && clientHtml.indexOf('js/project-finance.js') < clientHtml.indexOf('js/client-app.js'), 'the rule loads before the page that uses it');
  });

  console.log(`\npartial-downpayments: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})();
