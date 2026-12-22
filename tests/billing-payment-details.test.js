// ═════════════════════════════════════════════════
// PAYMENT DETAILS ON BILLING PERIODS (0142, bank 0143)
//   node tests/billing-payment-details.test.js
// Payment method, reference number and receipt photo in Add and Edit billing period. Runs the
// live save functions of js/expenses-module.js over a small stand-in page and database.
// Spec: docs/superpowers/specs/2026-12-20-billing-payment-details-design.md
// ═════════════════════════════════════════════════
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const admin = read('admin.html'), exp = read('js/expenses-module.js'), portal = read('js/portal-app.compiled.js');
const storage = read('js/receipt-storage.js'), migration = read('supabase/migrations/0143_billing_payment_bank.sql');
const cut = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); if (a < 0 || b < 0) throw new Error('SLICE NOT FOUND: ' + from); return src.slice(a, b); };

let passed = 0, failed = 0;
const eq = (a, b, m) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, m);
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e.stack || e)); }
}

const OWNER = '11111111-1111-4111-8111-111111111111';
const CODE = [
  cut(exp, 'function openEditProjectModal', '// ════════════════════════════════════════════════════════════\n// SELECT PROJECT'),
  cut(exp, 'function openCreateMonthModal', 'window.onFillFromPaymentRequest'),
  cut(exp, 'function onFundingTypeChange', '// ════════════════════════════════════════════════════════════\n// FOLDER CRUD'),
  cut(exp, 'function _pcFundingLabel', 'function _pcPrintFundingSummary'),
].join('\n');

function page(opts = {}) {
  const els = {}, log = { writes: [], uploads: [], notes: [], deleted: [], open: null, closed: [] };
  const el = (id) => els[id] || (els[id] = { id, style: {}, value: '', textContent: '', hidden: false, checked: false, required: false,
    removeAttribute(k) { delete this[k]; }, reset() {}, focus() { log.focus = id; }, scrollIntoView() { log.scrolled = id; } });
  const radios = { fundingType: 'mobilization', editFundingType: 'mobilization' };
  const storageClass = class { static from() { return null; } };
  const ctx = { ...require('../js/project-finance.js'), console: { error() {}, log() {} }, storageClass, setTimeout, Number, String, parseInt, parseFloat, isNaN,
    URL: { createObjectURL: (f) => 'blob:' + f.name, revokeObjectURL() {} },
    _uid: () => OWNER, _pcIsOwner: () => ctx.window.currentUserRole === 'owner',
    expFolders: [{ id: 'f', name: 'De Leon Residence' }], expProjects: opts.projects || [], _pendingFolderId: null, _expandedFolders: new Set(),
    _bpPayMap: opts.saved || {}, _pcAllocationMap: {}, _pcEditAllocationState: {},
    _pcPrepareEditProjectAllocation() {}, pcRenderBillingPreview() {}, pcFolderPolicy: () => ({}), _pcInsertInitialAllocation: async () => {},
    pcSaveAllocationAdjustment: async () => {}, _pcAllocationChanged: () => false, selectProject() {},
    showExpLoading: (id, on) => { log.busy = on; }, showExpNotif: (t, k) => log.notes.push([k, t]),
    openExpModal: (id) => { log.open = id; }, closeExpModal: (id) => log.closed.push(id),
    firebase: { firestore: { FieldValue: { serverTimestamp: () => 'now' } } },
    document: { getElementById: (id) => (['pmPrSelectWrap', 'pmPrSelect'].includes(id) ? null : el(id)),
      querySelector(q) {
        const name = q.match(/name="(\w+)"/)[1], value = q.match(/value="(\w+)"/);
        return value ? { set checked(v) { if (v) radios[name] = value[1]; } } : { value: radios[name] };
      } },
    db: { collection: (t) => ({
      add: async (d) => { log.writes.push(['add', t, d]); return { id: 'new' }; },
      doc: (id) => ({
        set: async (d) => { if (opts.failSet) throw new Error(opts.failSet); log.writes.push(['set', t, id, d]); },
        update: async (d) => { log.writes.push(['update', t, id, d]); },
        delete: async () => { log.deleted.push([t, id]); } }) }) },
    window: { currentUserRole: opts.role || 'owner', pcReadPolicyInputs: () => ({ directPct: 70, indirectPct: 20, targetMarginPct: 10 }) } };
  const sb = { storage: { from: () => ({
    upload: async (p, b, o) => { log.uploads.push([p, b, o]); return { error: opts.failUpload && log.uploads.length <= opts.failUpload ? { message: 'offline' } : null }; },
    getPublicUrl: (p) => ({ data: { publicUrl: 'https://x.test/storage/v1/object/public/uploads/' + p } }) }) } };
  ctx.window.sbClient = sb;
  ctx.window.crypto = { randomUUID: () => '0f0e0d0c-0b0a-4908-8706-050403020100' };
  vm.createContext(ctx);
  vm.runInContext(storage, Object.assign(ctx, { root: ctx.window }));
  ctx.window.DacsReceipts.compressToBlob = async (f) => ({ jpeg: f.name });
  // The project list and Project Control's own inputs are the stand-in's; reset() clears them as a form does.
  vm.runInContext(CODE, ctx);
  el('createProjectForm').reset = () => { radios.fundingType = 'mobilization'; ['projMonth', 'projYear', 'projBudget'].forEach((i) => { el(i).value = ''; }); };
  const w = ctx.window;
  return { ctx, w, el, log, radios,
    pick(mode, k) { ['bank_transfer', 'gcash', 'cash', 'cheque'].forEach((x) => { el(mode + 'PayMethod-' + x).checked = x === k; }); w.bpPayMethodChanged(mode); },
    bank(mode, k) { ['BDO', 'BPI', 'Metrobank', 'other'].forEach((x) => { el(mode + 'PayBank-' + x).checked = x === k; }); w.bpPayBankChanged(mode, true); },
    photo(mode, name = 'slip.png', type = 'image/png') { w.bpPayPhotoChanged(mode, { files: [{ name, type }], value: 'x' }); },
    add() { el('projMonth').value = 'December'; el('projYear').value = '2026'; el('projBudget').value = '50,000'; return ctx.handleCreateProject({ preventDefault() {} }); },
    save() { return ctx.handleEditProject({ preventDefault() {} }); },
    budget() { const b = log.writes.filter((x) => x[1] === 'projectBudgets'); return b.length ? b[b.length - 1][3] : null; } };
}
const PERIOD = { id: 'p1', folderId: 'f', month: 'October', year: 2026, fundingType: 'mobilization', monthlyBudget: 50000 };
const PATH_RE = new RegExp('^billingReceipts/' + OWNER + '/\\d{4}-\\d{2}/[0-9a-f-]{36}\\.jpg$');
const SAVED = 'billingReceipts/' + OWNER + '/2026-10/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg';

(async () => {
  console.log('\nPayment details on billing periods (0142)');

  await test('A1 Add saves the method, reference and photo beside the amount, the photo first', async () => {
    const p = page();
    p.ctx.openCreateMonthModal('f');
    assert.equal(p.el('createProjectPay').hidden, false);
    assert.equal(p.el('createProjectPayUpload').hidden, false);
    p.pick('createProject', 'bank_transfer'); p.bank('createProject', 'BDO');
    p.el('createProjectPayRef').value = '  REF-123  ';
    p.photo('createProject');
    assert.deepEqual([p.el('createProjectPayReceipt').hidden, p.el('createProjectPayUpload').hidden, p.el('createProjectPayReceiptName').textContent, p.el('createProjectPayReceiptImg').src],
      [false, true, 'slip.png', 'blob:slip.png']);
    await p.add();
    assert.equal(p.log.uploads.length, 1);
    assert.match(p.log.uploads[0][0], PATH_RE);
    eq(p.log.uploads[0][2], { upsert: false, contentType: 'image/jpeg' });
    eq(p.budget(), { userId: OWNER, monthlyBudget: 50000, paymentMethod: 'bank_transfer', paymentBank: 'BDO', paymentReference: 'REF-123', paymentReceiptPath: p.log.uploads[0][0] });
    // The staff-readable period row never holds them.
    assert.doesNotMatch(JSON.stringify(p.log.writes.find((x) => x[0] === 'add')), /payment|REF-123/);
    eq(p.log.closed, ['createProjectModal']);
  });
  await test('A2 Add without them saves exactly what it did before', async () => {
    const p = page();
    p.ctx.openCreateMonthModal('f');
    await p.add();
    eq(p.budget(), { userId: OWNER, monthlyBudget: 50000 });
    eq(p.log.uploads, []);
  });
  await test('A3 a Cover period saves no payment details, even if some were chosen first', async () => {
    const p = page();
    p.ctx.openCreateMonthModal('f');
    p.pick('createProject', 'cash'); p.photo('createProject');
    p.radios.fundingType = 'president'; p.ctx.onFundingTypeChange();
    assert.equal(p.el('projBudgetGroup').style.display, 'none');
    await p.add();
    eq(p.budget(), { userId: OWNER, monthlyBudget: 0 });
    eq(p.log.uploads, []);
  });
  await test('A4 a failed upload saves nothing and says why; saving again works and creates one period', async () => {
    const p = page({ failUpload: 1 });
    p.ctx.openCreateMonthModal('f');
    p.photo('createProject');
    await p.add();
    eq(p.log.writes, []);
    assert.deepEqual([p.el('createProjectPayErr').hidden, p.log.busy, p.log.closed.length], [false, false, 0]);
    assert.match(p.el('createProjectPayErr').textContent, /upload the receipt photo: offline/);
    await p.add();
    assert.equal(p.log.writes.filter((x) => x[0] === 'add').length, 1);
    assert.match(p.budget().paymentReceiptPath, PATH_RE);
  });
  await test('A5 a save that fails after the upload keeps the stored photo, and is undone', async () => {
    const opts = { failSet: "Could not find the 'payment_receipt_path' column of 'project_budgets' in the schema cache" };
    const p = page(opts);
    p.ctx.openCreateMonthModal('f');
    p.photo('createProject');
    await p.add();
    eq(p.log.deleted, [['projects', 'new']]);
    assert.match(p.log.notes[0][1], /database update 0143/);
    opts.failSet = null;
    await p.add();
    assert.equal(p.log.uploads.length, 1, 'the photo is not uploaded twice');
    assert.equal(p.budget().paymentReceiptPath, p.log.uploads[0][0]);
  });
  await test('A6 opening Add again starts empty', async () => {
    const p = page();
    p.ctx.openCreateMonthModal('f');
    p.pick('createProject', 'gcash'); p.el('createProjectPayRef').value = 'X'; p.photo('createProject');
    p.ctx.openCreateMonthModal('f');
    assert.deepEqual([p.el('createProjectPayMethod-gcash').checked, p.el('createProjectPayRef').value, p.el('createProjectPayReceipt').hidden, p.el('createProjectPayMethodClear').hidden],
      [false, '', true, true]);
    await p.add();
    eq(p.budget(), { userId: OWNER, monthlyBudget: 50000 });
  });

  const edit = (saved, extra = {}) => { const p = page({ projects: [{ ...PERIOD, ...extra }], saved: { p1: saved } }); p.ctx.openEditProjectModal('p1');
    p.ctx._pcAllocationMap.p1 = { directPct: 70, indirectPct: 20, targetMarginPct: 10 }; return p; };
  const full = { method: 'bank_transfer', bank: 'BDO', reference: 'REF-1', receiptPath: SAVED };
  await test('E1 Edit opens with what is saved, and saving untouched sends no payment field', async () => {
    const p = edit(full);
    assert.deepEqual([p.el('editProjectPayMethod-bank_transfer').checked && p.el('editProjectPayBank-BDO').checked && !p.el('editProjectPayBankBox').hidden, p.el('editProjectPayRef').value, p.el('editProjectPayReceiptName').textContent, p.el('editProjectPayReceiptLink').href],
      [true, 'REF-1', 'Receipt saved', 'https://x.test/storage/v1/object/public/uploads/' + SAVED]);
    await p.save();
    eq(p.budget(), { userId: OWNER, monthlyBudget: 50000 });
    eq(p.log.closed, ['editProjectModal']);
  });
  await test('E2 Edit sends only what changed', async () => {
    const p = edit(full);
    p.pick('editProject', 'cheque');
    await p.save();
    eq(p.budget(), { userId: OWNER, monthlyBudget: 50000, paymentMethod: 'cheque', paymentBank: null }, 'leaving Bank Transfer takes its bank away');
  });
  await test('E3 Replace stores a new photo under a new name; Remove, Clear and an empty reference save nothing recorded', async () => {
    const p = edit(full);
    p.photo('editProject', 'new.jpg', 'image/jpeg');
    await p.save();
    assert.notEqual(p.budget().paymentReceiptPath, SAVED);
    assert.match(p.budget().paymentReceiptPath, PATH_RE);
    const q = edit(full);
    q.w.bpPayRemovePhoto('editProject'); q.w.bpPayClearMethod('editProject'); q.el('editProjectPayRef').value = '  ';
    assert.deepEqual([q.el('editProjectPayReceipt').hidden, q.el('editProjectPayUpload').hidden], [true, false]);
    await q.save();
    eq(q.budget(), { userId: OWNER, monthlyBudget: 50000, paymentMethod: null, paymentBank: null, paymentReference: null, paymentReceiptPath: null });
    eq(q.log.uploads, []);
  });
  await test('E4 removing a photo just chosen brings the saved one back', async () => {
    const p = edit(full);
    p.photo('editProject');
    p.w.bpPayRemovePhoto('editProject');
    assert.equal(p.el('editProjectPayReceiptName').textContent, 'Receipt saved');
    await p.save();
    eq(p.budget(), { userId: OWNER, monthlyBudget: 50000 });
  });
  await test('E5 switching to Cover leaves the saved payment details alone', async () => {
    const p = edit(full);
    p.radios.editFundingType = 'president'; p.ctx.onEditFundingTypeChange();
    await p.save();
    eq(p.budget(), { userId: OWNER, monthlyBudget: 0 });
  });
  await test('E6 a failed upload in Edit changes nothing, not even the month', async () => {
    const p = page({ projects: [PERIOD], failUpload: 1 });
    p.ctx._pcAllocationMap.p1 = { directPct: 70, indirectPct: 20, targetMarginPct: 10 };
    p.ctx.openEditProjectModal('p1');
    p.photo('editProject');
    await p.save();
    eq(p.log.writes, []);
    assert.equal(p.el('editProjectPayErr').hidden, false);
  });
  await test('E7 only photos are accepted', async () => {
    const p = edit(null);
    p.photo('editProject', 'slip.pdf', 'application/pdf');
    assert.match(p.el('editProjectPayErr').textContent, /photo or screenshot/);
    assert.equal(p.el('editProjectPayReceipt').hidden, true);
  });

  await test('B1 the bank is asked only for Bank Transfer, and is needed before anything is saved', async () => {
    const p = page();
    p.ctx.openCreateMonthModal('f');
    assert.equal(p.el('createProjectPayBankBox').hidden, true);
    p.pick('createProject', 'bank_transfer'); p.photo('createProject');
    assert.deepEqual([p.el('createProjectPayBankBox').hidden, p.el('createProjectPayBankOther').hidden], [false, true]);
    await p.add();
    eq([p.log.writes, p.log.uploads], [[], []]);
    assert.deepEqual([p.el('createProjectPayBankErr').textContent, p.el('createProjectPayBankErr').hidden, p.el('createProjectPayErr').hidden, p.log.scrolled, p.log.busy],
      ['Choose which bank.', false, true, 'createProjectPayBankErr', false]);
    p.bank('createProject', 'other');
    assert.deepEqual([p.el('createProjectPayBankErr').hidden, p.el('createProjectPayBankOther').hidden, p.log.focus], [true, false, 'createProjectPayBankOther']);
    await p.add();
    assert.equal(p.el('createProjectPayBankErr').textContent, "Type the bank's name.");
    p.el('createProjectPayBankOther').value = '  Security Bank ';
    await p.add();
    assert.deepEqual([p.budget().paymentMethod, p.budget().paymentBank], ['bank_transfer', 'Security Bank']);
  });
  await test('B2 a bank picked and then left for GCash is not saved; a new window starts without it', async () => {
    const p = page();
    p.ctx.openCreateMonthModal('f');
    p.pick('createProject', 'bank_transfer'); p.bank('createProject', 'BPI'); p.pick('createProject', 'gcash');
    assert.equal(p.el('createProjectPayBankBox').hidden, true);
    await p.add();
    eq(p.budget(), { userId: OWNER, monthlyBudget: 50000, paymentMethod: 'gcash' });
    p.ctx.openCreateMonthModal('f');
    assert.equal(p.el('createProjectPayBank-BPI').checked, false);
  });
  await test('B3 Edit: a typed bank comes back in the name box; a changed bank travels with its method', async () => {
    const p = edit({ method: 'bank_transfer', bank: 'Security Bank', reference: '', receiptPath: '' });
    assert.deepEqual([p.el('editProjectPayBank-other').checked, p.el('editProjectPayBankOther').value, p.el('editProjectPayBankOther').hidden], [true, 'Security Bank', false]);
    await p.save();
    eq(p.budget(), { userId: OWNER, monthlyBudget: 50000 });
    const q = edit(full);
    q.bank('editProject', 'Metrobank');
    await q.save();
    eq(q.budget(), { userId: OWNER, monthlyBudget: 50000, paymentMethod: 'bank_transfer', paymentBank: 'Metrobank' });
  });
  await test('B4 the words on the card', () => {
    const { w } = page();
    eq([['bank_transfer', 'BDO'], ['bank_transfer', ''], ['gcash', ''], ['', '']].map((a) => w.bpPayMethodLabel(...a)), ['Bank Transfer (BDO)', 'Bank Transfer', 'GCash', '']);
    eq(w.bpPaymentOf({ paymentMethod: 'bank_transfer', paymentBank: 'BPI' }), { method: 'bank_transfer', bank: 'BPI', reference: '', receiptPath: '' });
    assert.equal(w.bpPaymentOf({ monthlyBudget: 5 }), null);
  });

  // The same bank reference twice in one project is one payment entered twice (owner, 21 Dec 2026:
  // it replaced "one progress billing a month", which stopped De Leon's real October re-entry).
  const OCT = { id: 'g1', folderId: 'f', month: 'October', year: 2026, fundingType: 'progress', billingNumber: 1, monthlyBudget: 190000 };
  const BPI = { method: 'bank_transfer', bank: 'BPI', reference: '1628110822153', receiptPath: SAVED };
  const TAKEN = 'This reference number is already on Progress Billing #1 (October 2026) of this project, so this payment is already recorded. To change it, edit that billing.';
  await test('R1 Add: a reference already on a billing of this project stops the save before the photo is stored', async () => {
    const p = page({ projects: [OCT], saved: { g1: BPI } });
    p.ctx.openCreateMonthModal('f');
    p.pick('createProject', 'bank_transfer'); p.bank('createProject', 'BPI');
    p.el('createProjectPayRef').value = ' 1628 1108 22153 '; p.photo('createProject');
    await p.add();
    eq([p.log.writes, p.log.uploads, p.log.closed], [[], [], []]);
    assert.deepEqual([p.el('createProjectPayErr').hidden, p.el('createProjectPayErr').textContent], [false, TAKEN], 'spaces and letter case do not hide it');
    p.el('createProjectPayRef').value = '1628110822999';
    await p.add();
    assert.equal(p.log.writes.filter((x) => x[0] === 'add').length, 1, 'a new reference saves');
  });
  await test('R2 another project\'s reference, a Cover period\'s, or a staff save are not stopped', async () => {
    const p = page({ projects: [{ ...OCT, folderId: 'other' }, { ...OCT, id: 'c1', fundingType: 'president' }], saved: { g1: BPI, c1: BPI } });
    p.ctx.openCreateMonthModal('f');
    p.el('createProjectPayRef').value = '1628110822153';
    await p.add();
    assert.equal(p.log.writes.filter((x) => x[0] === 'add').length, 1);
    const s = page({ role: 'staff', projects: [OCT], saved: { g1: BPI } });
    s.ctx.openCreateMonthModal('f');
    s.el('createProjectPayRef').value = '1628110822153';
    await s.add();
    assert.equal(s.log.writes.filter((x) => x[0] === 'add').length, 1);
  });
  await test('R3 Edit: typing another billing\'s reference stops it; a reference saved before still saves', async () => {
    const p = page({ projects: [PERIOD, OCT], saved: { p1: full, g1: BPI } });
    p.ctx._pcAllocationMap.p1 = { directPct: 70, indirectPct: 20, targetMarginPct: 10 };
    p.ctx.openEditProjectModal('p1');
    p.el('editProjectPayRef').value = '1628110822153';
    await p.save();
    eq(p.log.writes, []);
    assert.equal(p.el('editProjectPayErr').textContent, TAKEN);
    const q = page({ projects: [PERIOD, OCT], saved: { p1: BPI, g1: BPI } });
    q.ctx._pcAllocationMap.p1 = { directPct: 70, indirectPct: 20, targetMarginPct: 10 };
    q.ctx.openEditProjectModal('p1');
    await q.save();
    eq(q.budget(), { userId: OWNER, monthlyBudget: 50000 }, 'not typed here, so not checked');
  });

  await test('S1 staff never see the fields, and nothing they do sends one', async () => {
    const p = page({ role: 'staff', projects: [PERIOD] });
    p.ctx.openCreateMonthModal('f');
    assert.equal(p.el('createProjectPay').hidden, true);
    p.ctx.openEditProjectModal('p1');
    assert.equal(p.el('editProjectPay').hidden, true);
    p.pick('createProject', 'cash'); p.photo('createProject');
    await p.add();
    assert.equal(p.budget(), null);
    eq(p.log.uploads, []);
  });
  await test('S2 both windows hold the same owner-only fields, inside the amount step Cover hides', () => {
    for (const [mode, group] of [['createProject', 'projBudgetGroup'], ['editProject', 'editProjBudgetGroup']]) {
      const step = cut(admin, '<div class="epr-sec" id="' + group + '">', '<!-- 4 ·');
      assert.match(step, new RegExp('id="' + mode + 'Pay" data-pc-owner-only hidden'));
      eq([...step.matchAll(new RegExp('name="' + mode + 'PayMethod" id="' + mode + 'PayMethod-(\\w+)" value="(\\w+)"', 'g'))].map((m) => m[1] === m[2] && m[1]), ['bank_transfer', 'gcash', 'cash', 'cheque']);
      eq([...step.matchAll(new RegExp('name="' + mode + 'PayBank" id="' + mode + 'PayBank-(\\w+)" value="(\\w+)"', 'g'))].map((m) => m[1] === m[2] && m[1]), ['BDO', 'BPI', 'Metrobank', 'other']);
      for (const id of ['PayRef', 'PayPhoto', 'PayUpload', 'PayReceipt', 'PayReceiptLink', 'PayReceiptImg', 'PayReceiptName', 'PayMethodClear', 'PayErr', 'PayBankBox', 'PayBankOther', 'PayBankErr'])
        assert.equal(admin.split('id="' + mode + id + '"').length - 1, 1, mode + id);
      assert.match(step, /maxlength="100"/);
      assert.match(step, /type="file"[^>]*accept="image\/\*"/);
    }
  });
  await test('S3 the list is the server\'s, and the fields stay out of the money code', () => {
    const server = migration.match(/payment_method in \(([^)]*)\)/)[1].match(/\w+/g);
    eq([...cut(exp, 'const BP_PAY_METHODS', '];').matchAll(/\['(\w+)'/g)].map((m) => m[1]), server);
    for (const name of ['_projSpent', '_projEarned', '_projMargin', '_recognisedProfit']) {
      const m = portal.match(new RegExp('(?:function ' + name + '|const ' + name + ' =)[\\s\\S]*?\\n}'));
      if (m) assert.doesNotMatch(m[0], /payment(Method|Bank|Reference|ReceiptPath)|bpPay/, name);
    }
    for (const f of ['js/project-finance.js', 'js/billing-allocation.js', 'js/billing-receipts.js']) assert.doesNotMatch(read(f), /paymentReceiptPath|bpPay|billingReceipts\//, f);
  });

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exit(1);
})();
