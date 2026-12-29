// Project Control › Labor (LaborDrill), redesigned 24 Dec 2026: what each figure
// adds up to, and which button does what. Staff rules: project-control-staff.test.js.
// Spec: docs/superpowers/specs/2026-12-24-labor-screen-redesign-design.md
'use strict';
const assert = require('node:assert/strict');
const { harness, nodes, text, button, choice } = require('./helpers/portal-harness.js');

const folder = { id: 'f1', name: 'Sample Residence', code: 'PC-1', revenue: 100000, labor: 27600 };
const months = [{ id: 'p1', folderId: 'f1', month: 'December', year: 2026, monthlyBudget: 50000 }];
let n = 0;
const pay = (contractId, name, date, amount, extra) => ({ id: 'pay' + (++n), projectId: 'p1', name, role: 'Carpenter', type: 'direct',
  contractId, date, dateTime: date, amount, payMilestone: '', pettyCashBy: null, hasPhoto: false, ...extra });
const job = (id, workerName, scope, agreedAmount, extra) => ({ id, folderId: 'f1', workerName, scope, agreedAmount, payType: 'pakyaw', category: 'labor', ...extra });

const contracts = [
  job('c1', 'Oscar Tiu', 'Tiling works', 60000),                      // 53,500 paid: 6,500 left
  job('c2', 'Ramon Santos', 'Drywall works', 18000),                  // 5,500 left
  job('c3', 'Ramon Santos', 'Ceiling works', 9000),                   // fully paid
  job('c4', 'Efren Sy', 'Plumbing works', 22000),                     // 2,000 over
  job('c5', 'Joel Cruz', 'Masonry works', 0, { payBasis: 'daily' }),  // no agreed price
  job('c6', 'Lito Go', 'Rough-in wiring', 15000),                     // fully paid
  job('c7', 'Bright Electrical', 'Main electrical works', 45000, { category: 'outsource' }) // 25,000 left
];
const payments = [
  pay('c1', 'Oscar Tiu', '2026-10-30', 40000.5, { payMilestone: 'advance' }),
  pay('c1', 'Oscar Tiu', '2026-12-12', 8000, { payMilestone: 'progress', pettyCashBy: 'u9' }),
  pay('c1', 'O. Tiu', '2026-11-28', 5499.5, { payMilestone: 'progress', hasPhoto: true }),   // another typed name, same contract
  pay('c2', 'Ramon Santos', '2026-12-19', 12500),
  pay('c3', 'Ramon Santos', '2026-12-01', 9000, { payMilestone: 'final' }),
  pay(null, 'Ramon Santos', '2026-12-05', 1120, { type: 'liability' }),
  pay('c4', 'Efren Sy', '2026-12-19', 24000),
  pay('c5', 'Joel Cruz', '2026-12-19', 12400),
  pay('gone', 'Nena Ramos', '2026-12-19', 3200),                      // its contract was deleted
  pay('c6', 'Lito Go', '2026-12-10', 15000),
  pay('c7', 'Bright Electrical', '2026-12-10', 20000)
];
const props = { project: folder, laborTx: payments, folderPayroll: payments, contracts, childMonths: months, activeFolder: folder,
  folderId: 'f1', pmPaidByContractId: {}, onBack() {} };
// State slots: 0 payments filter, 1 search, 2 statement list, 3 open workers, 4 open job per worker,
// 5 workers/outsource, 7 the payment whose buttons are open on a phone, 8 "show all", 9 Print and settings.
const draw = (state, over, role) => {
  const h = harness(role || 'owner'), calls = [];
  for (const f of ['lcOpenRaiseCap', 'lcOpenEdit', 'lcAddFile', 'lcViewFiles', 'lcDelete', 'lcOpenNew', 'lcOpenMerge', 'lcOpenAgrTemplate', 'invOpenSettings',
    'lcLedgerViewReceipt', 'printWorkerLaborSOA', 'printSinglePayrollInvoice', 'openEditPayrollModal', 'deletePayroll', 'lcOpenAgreement'])
    h.window[f] = (...a) => calls.push([f, ...a.filter(x => typeof x === 'string')]);
  h.window.lcWorkerContracts = c => contracts.filter(x => x.workerName === c.workerName);
  const tree = h.render('LaborDrill', { ...props, ...over }, state || {});
  return { h, tree, calls, out: text(tree).replace(/\s+/g, ' ').trim() };
};
const has = (tree, cls) => nodes(tree).filter(x => (' ' + (x.props.className || '') + ' ').includes(' ' + cls + ' '));
const groupsOf = tree => has(tree, 'lbr-group').map(g => [text(has(g, 'lbr-gtitle')).replace(/\s+/g, ' ').trim(), has(g, 'lbr-name').map(x => text(x).trim())]);
const card = (tree, name) => has(tree, 'lbr-card').find(x => text(has(x, 'lbr-name')).trim() === name);

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (error) { failed++; console.error('  FAIL ' + name + '\n       ' + error.message); }
}
(async () => {
  console.log('The totals');
  await test('Still to pay never subtracts an overpaid job; the parts add up to Paid so far', () => {
    const { out } = draw();
    assert(/Sample Residence\. The agreed price for 5 jobs is ₱124,000\. Labor is 27\.6% of the contract price\./.test(out), out);
    assert(/Still to pay ₱12,000 to 2 workers/.test(out), 'what is left: ' + out);             // 6,500 + 5,500, not 10,000
    assert(/₱112,000 of ₱124,000 agreed price is paid, for 5 jobs/.test(out), 'the bar in words: ' + out);
    assert(/Paid so far ₱130,720 to 6 workers/.test(out), 'the total: ' + out);
    assert(/Within the agreed price ₱112,000 Over the agreed price ₱2,000 Pay with no agreed price ₱16,720/.test(out), 'the parts: ' + out);
    assert.equal(112000 + 2000 + 16720, 130720);
  });
  await test('payments made in Project Management count, and say so on the job', () => {
    const { tree, out } = draw({ 3: { 'Oscar Tiu': true } }, { pmPaidByContractId: { c1: 1500 } });
    assert(/₱55,000 paid of ₱60,000/.test(out) && /₱5,000 left/.test(out), out);
    assert(/₱1,500 more was paid in Project Management/.test(out), out);
    assert.deepEqual(has(tree, 'lbr-left').map(x => text(x).replace(/\s+/g, ' ').trim()), ['₱5,000 left', '₱13,000 left', '₱18,499.50 left'], 'Left after starts below the price');
  });
  await test('no agreed price anywhere: no Still to pay box and no price sentence', () => {
    const { out, tree } = draw({}, { contracts: [contracts[4]], laborTx: [payments[7]], folderPayroll: [payments[7]] });
    assert(!/Still to pay|agreed price for|Everyone is fully paid/.test(out), out);
    assert.equal(has(tree, 'lbr-due').length, 0);
  });
  await test('a worker with a priced job AND a daily job: daily pay never comes off the price', () => {
    const daily = job('c8', 'Ramon Santos', 'Clean-up', 0, { payBasis: 'daily' }), p = pay('c8', 'Ramon Santos', '2026-12-20', 9999);
    const { out } = draw({}, { contracts: [contracts[1], daily], laborTx: [payments[3], p], folderPayroll: [payments[3], p] });
    assert(/₱12,500 paid of ₱18,000 ₱5,500 left/.test(out) && /Pay with no agreed price ₱9,999/.test(out) && !/\bover\b/i.test(out), out);
  });
  await test('everyone paid: the box says so', () => {
    assert(/Still to pay ₱0 Everyone is fully paid/.test(draw({}, { contracts: [contracts[5]], laborTx: [payments[9]], folderPayroll: [payments[9]] }).out));
  });

  console.log('\nThe list');
  await test('four groups, in order, A to Z inside each', () => {
    assert.deepEqual(groupsOf(draw().tree), [
      ['Still to pay 2 workers', ['Oscar Tiu', 'Ramon Santos']],
      ['Paid more than the agreed price 1 worker', ['Efren Sy']],
      ['No agreed price 2 workers', ['Joel Cruz', 'Nena Ramos']],
      ['Fully paid 1 worker', ['Lito Go']]]);
  });
  await test('a trade that is also the job name is written once', () => {
    const same = [{ ...contracts[0], role: 'Tiling Works' }];
    assert.equal(text(has(draw({}, { contracts: same }).tree, 'lbr-sub')[0]).trim(), 'Tiling Works');
  });
  await test('each row says it in words', () => {
    const { tree } = draw(), row = name => text(card(tree, name)).replace(/\s+/g, ' ').trim();
    assert.equal(row('Oscar Tiu'), 'Oscar Tiu Carpenter, Tiling works ₱53,500 paid of ₱60,000 ₱6,500 left Pay');
    assert.equal(row('Ramon Santos'), 'Ramon Santos Carpenter, 2 jobs ₱21,500 paid of ₱27,000 ₱5,500 left Pay');
    assert.equal(row('Efren Sy'), 'Efren Sy Carpenter, Plumbing works ₱24,000 paid of ₱22,000 ₱2,000 over Pay');
    assert.equal(row('Joel Cruz'), 'Joel Cruz Carpenter, Masonry works 1 payment ₱12,400 paid Pay');
    assert.equal(row('Nena Ramos'), 'Nena Ramos Carpenter, no contract job 1 payment ₱3,200 paid Pay');
    assert.equal(row('Lito Go'), 'Lito Go Carpenter, Rough-in wiring Agreed price ₱15,000 Fully paid Pay');
  });
  await test('a payment whose contract was deleted is still listed', () => {
    const { out } = draw({ 3: { 'Nena Ramos': true } });
    assert(/1 payment, not part of a contract job/.test(out) && /₱3,200/.test(out), out);
  });
  await test('Out Source shows the companies only', () => {
    const { tree, out } = draw({ 5: 'outsource' });
    assert.deepEqual(groupsOf(tree), [['Still to pay 1 company', ['Bright Electrical']]]);
    assert(/The agreed price for 1 job is ₱45,000\./.test(out) && /Still to pay ₱25,000 to 1 company/.test(out), out);
  });
  await test('search finds a worker or a job and keeps the payments', () => {
    const { tree, out } = draw({ 1: 'tiling', 3: { 'Oscar Tiu': true } });
    assert.deepEqual(groupsOf(tree), [['Still to pay 1 worker', ['Oscar Tiu']]]);
    assert.equal(has(tree, 'lbr-pay').length, 3, out);
    assert(/Paid so far ₱130,720/.test(out), 'searching never changes the totals');
    assert(/Nobody here matches/.test(draw({ 1: 'zzz' }).out));
  });
  await test('government contributions only', () => {
    const { tree, out } = draw({ 0: 'liability', 3: { 'Ramon Santos': true } });
    assert.deepEqual(groupsOf(tree), [['Government contributions 1 worker', ['Ramon Santos']]]);
    assert(/Government contribution/.test(out) && !/Drywall/.test(out), out);
    assert(!has(card(tree, 'Ramon Santos'), 'lbr-bar').length);
    assert(!/Government contribution(?!s only)/.test(draw({ 0: 'direct', 3: { 'Ramon Santos': true } }).out), 'and work pay only leaves them out');
  });
  await test('nobody yet: the screen says what to press', () => {
    assert(/No one is here yet/.test(draw({}, { contracts: [], laborTx: [], folderPayroll: [] }).out));
  });

  console.log('\nOpening a worker');
  await test('Left after counts down from the price, oldest first; newest is listed first', () => {
    const { tree, out } = draw({ 3: { 'Oscar Tiu': true } });
    const rows = has(tree, 'lbr-pay').map(x => text(x).replace(/\s+/g, ' ').trim());
    assert(/^Dec 12, 2026 Progress .* ₱8,000 ₱6,500 left Receipt Edit Delete$/.test(rows[0]), rows[0]);
    assert(/^Nov 28, 2026 Progress ₱5,499\.50 ₱14,500 left Photo Receipt Edit Delete$/.test(rows[1]), rows[1]);
    assert(/^Oct 30, 2026 Advance \(vale\) ₱40,000\.50 ₱19,999\.50 left Receipt Edit Delete$/.test(rows[2]), rows[2]);
    assert(/3 payments, pakyaw contract/.test(out), out);
  });
  await test('an overpaid job says by how much and offers to raise the price', () => {
    const { tree, out, calls } = draw({ 3: { 'Efren Sy': true } });
    assert(/₱2,000 more than the agreed price was paid\. If extra work was added, raise the agreed price to match\./.test(out), out);
    assert.equal(text(has(tree, 'lbr-left')).replace(/\s+/g, ' ').trim(), '₱2,000 over');
    button(tree, 'Raise the agreed price').props.onClick();
    assert.deepEqual(calls, [['lcOpenRaiseCap', 'c4']]);
  });
  await test('daily pay has no price to be left of, or to raise', () => {
    const { tree, out } = draw({ 3: { 'Joel Cruz': true } });
    assert(/1 payment, paid by the day with no agreed price/.test(out), out);
    assert.equal(text(has(tree, 'lbr-left')).trim(), '');
    assert(!choice(tree, 'Raise the agreed price') && choice(tree, 'Edit the contract'));
  });
  await test('several jobs: the first is open, one at a time, other pay last', () => {
    const jobs = tree => has(tree, 'lbr-job').map(x => [text(has(x, 'lbr-jtitle')).trim(), has(x, 'lbr-pay').length > 0]);
    assert.deepEqual(jobs(draw({ 3: { 'Ramon Santos': true } }).tree), [['Drywall works', true], ['Ceiling works', false], ['Other payments', false]]);
    assert.deepEqual(jobs(draw({ 3: { 'Ramon Santos': true }, 4: { 'Ramon Santos': 'c3' } }).tree), [['Drywall works', false], ['Ceiling works', true], ['Other payments', false]]);
    assert.deepEqual(jobs(draw({ 3: { 'Ramon Santos': true }, 4: { 'Ramon Santos': '' } }).tree).filter(j => j[1]), [], 'all shut');
  });
  await test('a long list shows five until asked, and Left after stays right', () => {
    const many = [1, 2, 3, 4, 5, 6, 7].map(d => pay('c1', 'Oscar Tiu', '2026-12-0' + d, 1000));
    const over = { contracts: [contracts[0]], laborTx: many, folderPayroll: many };
    const a = draw({ 3: { 'Oscar Tiu': true } }, over);
    assert.equal(has(a.tree, 'lbr-pay').length, 5); assert(button(a.tree, 'Show all 7 payments'));
    assert(/₱53,000 left/.test(text(has(a.tree, 'lbr-pay')[0]).replace(/\s+/g, ' ')));
    assert.equal(has(draw({ 3: { 'Oscar Tiu': true }, 8: { c1: true } }, over).tree, 'lbr-pay').length, 7);
  });
  await test('the date filter hides rows, never money: the job says how many are showing', () => {
    const { tree, out } = draw({ 3: { 'Oscar Tiu': true } }, { laborTx: [payments[1]] });
    assert.equal(has(tree, 'lbr-pay').length, 1);
    assert(/Showing 1 of 3 payments/.test(out) && /₱53,500 paid of ₱60,000/.test(out) && /₱6,500 left/.test(text(has(tree, 'lbr-pay')[0]).replace(/\s+/g, ' ')), out);
    assert(/Paid so far ₱130,720/.test(out), 'the totals cover every date');
  });
  await test('lumpsum works and an ended job are named', () => {
    const { out } = draw({ 3: { 'Oscar Tiu': true } }, { contracts: [{ ...contracts[0], works: ['Walls', 'Floor', 'Stairs'], endedAt: '2026-12-20' }] });
    assert(/One price for Walls, Floor and Stairs/.test(out) && /Ended/.test(out), out);
  });

  console.log('\nThe buttons');
  await test('every payment button goes to that payment', () => {
    const { tree, calls } = draw({ 3: { 'Oscar Tiu': true } }), row = has(tree, 'lbr-pay')[1];
    for (const label of ['Photo', 'Receipt', 'Edit', 'Delete']) button(row, label).props.onClick();
    const id = payments[2].id;
    assert.deepEqual(calls, [['lcLedgerViewReceipt', id], ['printSinglePayrollInvoice', id], ['openEditPayrollModal', id], ['deletePayroll', id]]);
    assert(nodes(row).filter(x => x.type === 'button').every(b => /Nov 28, 2026, ₱5,499\.50/.test(b.props['aria-label'])), 'each is named for a screen reader');
  });
  await test('the words over the icons are the buttons in the rows, and Photo needs a photo', () => {
    const heads = (over, role) => has(draw({ 3: { 'Oscar Tiu': true } }, over, role).tree, 'lbr-heads').map(x => text(x).replace(/\s+/g, ' ').trim());
    assert.deepEqual(heads(), ['Photo Receipt Edit Delete']);
    assert.deepEqual(heads({ laborTx: [payments[1]] }), ['Receipt Edit Delete'], 'no photo listed, no Photo column');
    assert.deepEqual(heads({}, 'staff'), ['Edit Delete']);
  });
  await test('on a phone one payment’s buttons open at a time', () => {
    const open = tree => has(tree, 'lbr-pay').map(x => / open /.test(' ' + x.props.className + ' '));
    const shut = draw({ 3: { 'Oscar Tiu': true } });
    assert.deepEqual(open(shut.tree), [false, false, false]);
    const dots = has(shut.tree, 'lbr-dots')[1];
    assert.equal(dots.props['aria-expanded'], false);
    assert.equal(dots.props['aria-label'], 'Options for the payment of Nov 28, 2026, ₱5,499.50');
    assert.deepEqual(open(draw({ 3: { 'Oscar Tiu': true }, 7: payments[2].id }).tree), [false, true, false]);
  });
  await test('every job button shows an icon and a short word, and says the rest on hover', () => {
    const { tree } = draw({ 3: { 'Oscar Tiu': true } }), tools = has(tree, 'lbr-tool');
    assert.deepEqual(tools.map(b => text(b.children[1]).trim()), ['Statement', 'Agreement', 'Raise price', 'Edit', 'Add file', 'Files', 'Delete']);
    for (const b of tools) {
      assert(nodes(b).some(x => x.type === 'path' && /^M/.test(x.props.d)), text(b) + ' has no icon');
      assert.equal(text(has(b, 'lbr-tip')).replace(/\s+/g, ' ').trim(), b.props['aria-label'] + ' ' + b.props['aria-description']);
    }
    assert.deepEqual(has(tree, 'lbr-tgroup').map(g => has(g, 'lbr-tool').length), [2, 4, 1], 'prints, the job, and Delete on its own');
  });
  await test('the job buttons reach that job; the prints are the worker’s', () => {
    const { tree, calls } = draw({ 3: { 'Ramon Santos': true }, 4: { 'Ramon Santos': 'c3' } });
    for (const label of ['Raise the agreed price', 'Edit the contract', 'Add a file', 'See files', 'Delete the contract', 'Print statement', 'Print agreement', 'Combine 2 jobs into one'])
      choice(tree, label).props.onClick({ currentTarget: null, stopPropagation() {} });
    assert.deepEqual(calls, [['lcOpenRaiseCap', 'c3'], ['lcOpenEdit', 'c3'], ['lcAddFile', 'c3'], ['lcViewFiles', 'c3'], ['lcDelete', 'c3'],
      ['printWorkerLaborSOA', 'Ramon Santos', 'f1', 'labor'], ['lcOpenAgreement', 'c2'], ['lcOpenMerge', 'c2']]);
  });
  await test('Print and settings: a statement, the blank form, business settings, the list', async () => {
    const { h, tree, calls } = draw({ 2: true, 9: true, 1: 'oscar' });
    choice(tree, 'Joel Cruz').props.onClick();
    choice(tree, 'Blank agreement form').props.onClick();
    choice(tree, 'Business settings').props.onClick();
    button(tree, 'New contract').props.onClick();
    assert.deepEqual(calls, [['printWorkerLaborSOA', 'Joel Cruz', 'f1', 'labor'], ['lcOpenAgrTemplate', 'labor'], ['invOpenSettings'], ['lcOpenNew', 'labor']]);
    choice(tree, 'Download the list').props.onClick();
    const csv = await h.downloads[0].text();
    assert.equal(csv.trim().split('\n').length, 4, 'the header and the three payments of the worker shown: ' + csv);
  });
  await test('linked accounts: the main owner may change it, another owner only reads it', () => {
    const c = { ...contracts[0], workerId: 'w1' };
    const people = { w1: { name: 'Oscar Tiu', no: 5 } };
    for (const main of [true, false]) {
      const h = harness('owner'), calls = [];
      h.window.LinkedLabor = { cardKey: x => x.workerId ? 'acct:' + x.workerId : x.workerName, isAccountKey: k => /^acct:/.test(k),
        labelOf: x => x.workerName + ' · W-0005', people: async () => {}, me: async () => {}, isMainOwnerNow: () => main,
        personOf: id => people[id], workerNo: no => 'W-000' + no, openLinkDialog: x => calls.push(['link', x.id]),
        confirmEnd: x => calls.push(['end', x.id]), confirmReopen() {}, openHistory: x => calls.push(['history', x.id]) };
      const tree = h.render('LaborDrill', { ...props, contracts: [c], laborTx: payments.slice(0, 3), folderPayroll: payments.slice(0, 3) }, { 3: { 'acct:w1': true } });
      const out = text(tree).replace(/\s+/g, ' ');
      assert(/Oscar Tiu · W-0005/.test(out), out);
      assert.equal(!!choice(tree, 'WorkMate account'), main);
      assert(/Oscar Tiu · W-0005 sees this job on their phone/.test(out), out);
      if (main) choice(tree, 'WorkMate account').props.onClick();
      choice(tree, 'End this job').props.onClick(); choice(tree, 'See changes').props.onClick();
      assert.deepEqual(calls, (main ? [['link', 'c1']] : []).concat([['end', 'c1'], ['history', 'c1']]));
    }
  });
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exitCode = failed ? 1 : 0;
})();
