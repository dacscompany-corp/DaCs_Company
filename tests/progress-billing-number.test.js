// ═════════════════════════════════════════════════
// PROGRESS BILLING NUMBER (owner, 21 Dec 2026)
//   node tests/progress-billing-number.test.js
// The Billing # box in Add and Edit billing period: a payment entered out of the order it was paid takes its real
// number, and the ones in the way move by one. Runs the live pfPlaceProgressBilling (js/project-finance.js) and the
// live window code of js/expenses-module.js over a small stand-in page and database.
// The case it was built for: De Leon Residence's November ₱190,000 was entered after #2 and #3 and got #4.
// ═════════════════════════════════════════════════
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const admin = read('admin.html'), exp = read('js/expenses-module.js');
const PF = require('../js/project-finance.js');
const cut = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); if (a < 0 || b < 0) throw new Error('SLICE NOT FOUND: ' + from); return src.slice(a, b); };

let passed = 0, failed = 0;
const eq = (a, b, m) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, m);
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e.stack || e)); }
}
const prog = (id, n, month, extra = {}) => ({ id, folderId: 'f', fundingType: 'progress', billingNumber: n, month, year: 2026, ...extra });
// De Leon before the fix: the November ₱190,000 (n190) was entered last.
const deLeon = () => [prog('oct', 1, 'October'), prog('nov95', 2, 'November'), prog('dec95', 3, 'December'), prog('n190', 4, 'November'),
  { id: 'mob', folderId: 'f', fundingType: 'mobilization', month: 'August', year: 2026 }];
const moves = (r) => r.changes.map((c) => [c.id, c.from, c.to]);

(async () => {
  console.log('\nThe rule (pfPlaceProgressBilling)');
  const place = PF.pfPlaceProgressBilling;

  await test('Add: blank or the suggested number takes the next one and moves nothing', () => {
    const list = deLeon().slice(0, 3);
    for (const w of ['', ' ', '4', null]) eq([place(list, 'f', null, w).number, moves(place(list, 'f', null, w))], [4, []], String(w));
    eq([place(list, 'f', null, '').next, place(list, 'f', null, '').upper], [4, 4]);
  });
  await test('Add at #2: #2 and #3 move up by one', () => {
    eq(moves(place(deLeon().slice(0, 3), 'f', null, '2')), [['nov95', 2, 3], ['dec95', 3, 4]]);
  });
  await test('Edit, De Leon: the November ₱190,000 from #4 to #2 moves #2 and #3 up, nothing else', () => {
    const r = place(deLeon(), 'f', 'n190', '2');
    eq([r.number, moves(r), r.error], [2, [['nov95', 2, 3], ['dec95', 3, 4]], '']);
  });
  await test('Edit to a later number moves the ones in between down', () => {
    eq(moves(place(deLeon(), 'f', 'oct', '3')), [['nov95', 2, 1], ['dec95', 3, 2]]);
  });
  await test('Edit: its own number, or blank, changes nothing', () => {
    for (const w of ['3', '']) eq([place(deLeon(), 'f', 'dec95', w).number, moves(place(deLeon(), 'f', 'dec95', w))], [3, []]);
  });
  await test('only the ones in the way move: a free number (a gap) moves nobody, and the push stops at a gap', () => {
    const gap = [prog('a', 1, 'July'), prog('b', 3, 'August'), prog('c', 4, 'September')];
    eq(moves(place(gap, 'f', null, '2')), []);
    eq(moves(place(gap, 'f', null, '1')), [['a', 1, 2]], 'stops at the free #2');
  });
  await test('numbers from 1 to the end only; words, decimals and 0 are refused', () => {
    for (const w of ['0', '6', '2.5', 'two', '-1']) {
      const r = place(deLeon(), 'f', 'n190', w);
      eq([r.number, r.changes, r.error], [null, [], 'Choose a billing number from 1 to 4.'], w);
    }
    eq(place(deLeon().slice(0, 3), 'f', null, '5').error, 'Choose a billing number from 1 to 4.', 'Add: up to the next one');
  });
  await test('other projects, other billing types and Cover are never counted or moved', () => {
    const list = [...deLeon().slice(0, 3), prog('x', 2, 'May', { folderId: 'other' }), { id: 'cov', folderId: 'f', fundingType: 'president', billingNumber: 2 },
      { id: 'dp', folderId: 'f', fundingType: 'downpayment', billingNumber: 2 }];
    eq(moves(place(list, 'f', null, '2')), [['nov95', 2, 3], ['dec95', 3, 4]]);
  });
  await test('Edit, switching another billing to Progress: it takes the next number unless one is typed', () => {
    const list = [...deLeon().slice(0, 3), { id: 'fin', folderId: 'f', fundingType: 'final', billingNumber: null, month: 'December', year: 2026 }];
    eq([place(list, 'f', 'fin', '').number, place(list, 'f', 'fin', '').upper], [4, 4]);
    eq(moves(place(list, 'f', 'fin', '1')), [['oct', 1, 2], ['nov95', 2, 3], ['dec95', 3, 4]]);
  });
  await test('old billings with no number: the next one still counts them; a shared number elsewhere is left alone', () => {
    eq(place([prog('a', null, 'May'), prog('b', null, 'June')], 'f', null, '').next, 3);
    const shared = [prog('a', 1, 'May'), prog('b', 2, 'June'), prog('c', 2, 'July'), prog('d', 3, 'August')];
    eq(moves(place(shared, 'f', null, '5')), [], 'adding at the end moves nobody');
    eq(moves(place(shared, 'f', 'a', '2')), [['b', 2, 1], ['c', 2, 1]], 'both #2 move together, still flagged as shared');
  });

  // ── The windows ──
  const CODE = [
    cut(exp, 'function openEditProjectModal', '// ════════════════════════════════════════════════════════════\n// SELECT PROJECT'),
    cut(exp, 'function openCreateMonthModal', 'window.onFillFromPaymentRequest'),
    cut(exp, 'function onFundingTypeChange', '// ════════════════════════════════════════════════════════════\n// FOLDER CRUD'),
  ].join('\n');
  function page(projects, opts = {}) {
    const els = {}, log = { adds: [], updates: [], sets: [], notes: [], closed: [] };
    const el = (id) => els[id] || (els[id] = { id, style: {}, value: '', textContent: '', hidden: false, checked: false,
      classes: new Set(), get classList() { const s = this.classes; return { toggle: (c, on) => (on ? s.add(c) : s.delete(c)) }; },
      removeAttribute() {}, reset() {}, focus() {}, scrollIntoView() {} });
    const radios = { fundingType: 'mobilization', editFundingType: 'mobilization' };
    const ctx = { ...PF, console: { error() {} }, Number, String, parseInt, parseFloat, isNaN, Math, URL: { revokeObjectURL() {} },
      _uid: () => 'u', _pcIsOwner: () => ctx.window.currentUserRole === 'owner',
      expFolders: [{ id: 'f', name: 'De Leon Residence' }], expProjects: projects, _pendingFolderId: null, _expandedFolders: new Set(),
      _bpPayMap: {}, _pcAllocationMap: {}, _pcEditAllocationState: {},
      _pcPrepareEditProjectAllocation() {}, pcRenderBillingPreview() {}, pcFolderPolicy: () => ({}), _pcInsertInitialAllocation: async () => {},
      pcSaveAllocationAdjustment: async () => {}, _pcAllocationChanged: () => false, selectProject() {},
      showExpLoading() {}, showExpNotif: (t, k) => log.notes.push([k, t]), openExpModal() {}, closeExpModal: (id) => log.closed.push(id),
      firebase: { firestore: { FieldValue: { serverTimestamp: () => 'now' } } },
      document: { getElementById: (id) => (['pmPrSelectWrap', 'pmPrSelect'].includes(id) ? null : el(id)),
        querySelector(q) {
          const name = q.match(/name="(\w+)"/)[1], value = q.match(/value="(\w+)"/);
          return value ? { set checked(v) { if (v) radios[name] = value[1]; } } : { value: radios[name] };
        } },
      db: { collection: (t) => ({
        add: async (d) => { log.adds.push([t, d]); return { id: 'new' }; },
        doc: (id) => ({
          set: async (d) => { log.sets.push([t, id, d]); },
          update: async (d) => { if (t === 'projects' && opts.failMove === id) throw new Error('offline'); log.updates.push([t, id, d]); },
          delete: async () => {} }) }) },
      window: { currentUserRole: opts.role || 'owner', pcReadPolicyInputs: () => ({ directPct: 70, indirectPct: 20, targetMarginPct: 10 }) } };
    vm.createContext(ctx);
    vm.runInContext(CODE, ctx);
    el('createProjectForm').reset = () => { radios.fundingType = 'mobilization'; ['projMonth', 'projYear', 'projBudget'].forEach((i) => { el(i).value = ''; }); };
    return { ctx, el, log, radios,
      type(mode, v) { el(mode + 'Number').value = v; ctx.window.bpNumberChanged(mode); },
      add(month = 'November') { el('projMonth').value = month; el('projYear').value = '2026'; el('projBudget').value = '190,000'; return ctx.handleCreateProject({ preventDefault() {} }); },
      edit(id) { ctx._pcAllocationMap[id] = { directPct: 70, indirectPct: 20, targetMarginPct: 10 }; ctx.openEditProjectModal(id); },
      save() { return ctx.handleEditProject({ preventDefault() {} }); },
      moved() { return log.updates.filter(([t, , d]) => t === 'projects' && Object.keys(d).join() === 'billingNumber').map(([, id, d]) => [id, d.billingNumber]); } };
  }

  console.log('\nThe windows');
  await test('Add: Progress shows the box with the next number; other choices hide it', () => {
    const p = page(deLeon().slice(0, 3));
    p.ctx.openCreateMonthModal('f');
    eq([p.el('createProjectNumberWrap').hidden, p.el('progressBillingHint').style.display], [true, 'none']);
    p.radios.fundingType = 'progress'; p.ctx.onFundingTypeChange();
    eq([p.el('createProjectNumberWrap').hidden, p.el('createProjectNumber').value, p.el('progressBillingHint').textContent],
      [false, '4', 'This will be Progress Billing #4']);
    p.radios.fundingType = 'final'; p.ctx.onFundingTypeChange();
    eq([p.el('createProjectNumberWrap').hidden, p.el('progressBillingHint').style.display], [true, 'none']);
  });
  await test('Add at #2: the note names what moves before saving; Save stores #2, then moves the furthest first', async () => {
    const p = page(deLeon().slice(0, 3));
    p.ctx.openCreateMonthModal('f', 'progress');
    p.type('createProject', '2');
    assert.equal(p.el('progressBillingHint').textContent,
      'This will be Progress Billing #2. Saving also changes #2 (November 2026) becomes #3, #3 (December 2026) becomes #4.');
    assert.equal(p.log.updates.length, 0, 'typing saves nothing');
    await p.add();
    eq(p.log.adds.find(([t]) => t === 'projects')[1].billingNumber, 2);
    eq(p.moved(), [['dec95', 4], ['nov95', 3]]);
    eq([p.log.notes.pop(), p.log.closed], [['success', 'Billing period added!'], ['createProjectModal']]);
  });
  await test('Add: a number out of range is shown in red and stops the save; typing never refills the box', async () => {
    const p = page(deLeon().slice(0, 3));
    p.ctx.openCreateMonthModal('f', 'progress');
    p.type('createProject', '');
    eq([p.el('createProjectNumber').value, p.el('progressBillingHint').textContent], ['', 'This will be Progress Billing #4'], 'blank = the next one');
    p.type('createProject', '9');
    eq([p.el('progressBillingHint').textContent, p.el('progressBillingHint').classes.has('epr-hint--err')], ['Choose a billing number from 1 to 4.', true]);
    await p.add();
    eq([p.log.adds, p.log.notes.pop()], [[], ['error', 'Choose a billing number from 1 to 4.']]);
    p.type('createProject', '1');
    assert.equal(p.el('progressBillingHint').classes.has('epr-hint--err'), false);
  });
  await test('Add: a billing that fails to save moves nobody', async () => {
    const p = page(deLeon().slice(0, 3));
    p.ctx.openCreateMonthModal('f', 'progress'); p.type('createProject', '2');
    p.ctx.db.collection = (t) => ({ add: async () => { throw new Error('down'); }, doc: () => ({ set: async () => {}, update: async (d) => p.log.updates.push([t, d]), delete: async () => {} }) });
    await p.add();
    eq(p.log.updates, []);
  });
  await test('Add: one that cannot move is named, and the new billing is kept', async () => {
    const p = page(deLeon().slice(0, 3), { failMove: 'nov95' });
    p.ctx.openCreateMonthModal('f', 'progress'); p.type('createProject', '2');
    await p.add();
    eq(p.moved(), [['dec95', 4]]);
    eq([p.log.notes.pop(), p.log.closed], [['error', 'Saved, but Progress Billing #2 (November 2026) could not change to #3: offline. Two billings now share a number: edit one to fix it.'], ['createProjectModal']]);
  });
  await test('Edit, De Leon: the November ₱190,000 opens at #4; #2 saves it there and moves #2 and #3 up', async () => {
    const p = page(deLeon());
    p.edit('n190');
    eq([p.el('editProjectNumberWrap').hidden, p.el('editProjectNumber').value, p.el('editProjectNumberNote').textContent], [false, '4', 'This will be Progress Billing #4']);
    p.type('editProject', '2');
    assert.equal(p.el('editProjectNumberNote').textContent, 'This will be Progress Billing #2. Saving also changes #2 (November 2026) becomes #3, #3 (December 2026) becomes #4.');
    await p.save();
    eq(p.log.updates.find(([t, id]) => t === 'projects' && id === 'n190')[2], { month: 'November', year: 2026, fundingType: 'progress', billingNumber: 2 });
    eq(p.moved(), [['dec95', 4], ['nov95', 3]]);
    eq(p.log.notes.pop(), ['success', 'Project updated! ✓']);
  });
  await test('Edit: an unchanged number sends no number and moves nobody; a non-progress billing hides the box', async () => {
    const p = page(deLeon());
    p.edit('dec95');
    await p.save();
    eq(p.log.updates.filter(([t]) => t === 'projects'), [['projects', 'dec95', { month: 'December', year: 2026, fundingType: 'progress' }]]);
    const q = page(deLeon());
    q.edit('mob');
    eq([q.el('editProjectNumberWrap').hidden, q.el('editProjectNumberNote').style.display], [true, 'none']);
    await q.save();
    assert.equal('billingNumber' in q.log.updates.find(([t]) => t === 'projects')[2], false);
  });
  await test('Edit: switching a billing to Progress gives it the next number; reopening shows each its own', async () => {
    const p = page(deLeon());
    p.edit('mob');
    p.radios.editFundingType = 'progress'; p.ctx.onEditFundingTypeChange();
    eq([p.el('editProjectNumber').value, p.el('editProjectNumberNote').textContent], ['5', 'This will be Progress Billing #5']);
    await p.save();
    eq(p.log.updates.find(([t]) => t === 'projects')[2].billingNumber, 5);
    p.edit('nov95');
    assert.equal(p.el('editProjectNumber').value, '2');
  });
  await test('staff see the box too: a number is a name, not money', async () => {
    const p = page(deLeon(), { role: 'staff' });
    p.edit('n190');
    eq([p.el('editProjectNumberWrap').hidden, p.el('editProjectNumber').value], [false, '4']);
    p.type('editProject', '2');
    await p.save();
    eq(p.moved(), [['dec95', 4], ['nov95', 3]]);
    assert.doesNotMatch(p.el('editProjectNumberNote').textContent, /₱|\d{2},\d{3}/);
  });

  await test('both windows hold the box once, in step 2, as text (Add never shows a number spinner)', () => {
    for (const [mode, modal, end, note] of [['createProject', '<div id="createProjectModal"', '<!-- Delete Confirm -->', 'progressBillingHint'],
      ['editProject', '<div id="editProjectModal"', '<!-- Billing Period Detail Modal -->', 'editProjectNumberNote']]) {
      const win = cut(admin, modal, end), step2 = cut(win, '<!-- 2 · where the money came from -->', '<!-- 3 · how much -->');
      for (const id of [mode + 'NumberWrap', mode + 'Number', note]) assert.equal(admin.split('id="' + id + '"').length - 1, 1, id);
      assert.match(step2, new RegExp('<div class="epr-billno" id="' + mode + 'NumberWrap" hidden>'));
      assert.match(step2, new RegExp('type="text" inputmode="numeric" maxlength="3" autocomplete="off" id="' + mode + 'Number" oninput="bpNumberChanged\\(\'' + mode + '\'\\)"'));
      assert.match(step2, new RegExp('id="' + note + '" class="epr-hint" role="status"'));
    }
    assert.match(admin, /\.epr-scope \.epr-hint\.epr-hint--err\{/);
  });
  await test('the number stays out of the money code', () => {
    const portal = read('js/portal-app.compiled.js');
    for (const name of ['_projSpent', '_projEarned', '_projMargin', '_recognisedProfit']) {
      const m = portal.match(new RegExp('(?:function ' + name + '|const ' + name + ' =)[\\s\\S]*?\\n}'));
      if (m) assert.doesNotMatch(m[0], /pfPlaceProgressBilling|bpNumber/, name);
    }
    assert.doesNotMatch(cut(read('js/project-finance.js'), 'function pfPlaceProgressBilling', 'const api'), /monthlyBudget|pfCents|pfPeso/);
  });

  console.log('\nprogress-billing-number: ' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exit(1);
})();
