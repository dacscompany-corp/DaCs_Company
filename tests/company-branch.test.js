'use strict';
// Company branch projects (0152): our own jobs, costs only, no client billing.
// Spec: docs/superpowers/specs/2026-12-28-company-branch-projects-design.md
//
// Runs the REAL files on pretend pages with a pretend database. The database's own
// guard is tested in supabase/tests/company_branch.pglite.mjs.
process.env.TZ = 'Asia/Manila';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadPmAdmin } = require('./helpers/pm-admin-sandbox.js');
const { makeDb, makeSb, allBills } = require('./helpers/fake-db.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const HTML = read('admin.html');
const PM = read('js/pm-admin.js');

let passed = 0;
const failures = [], queue = [];
const section = (t) => queue.push([null, t]);
const test = (name, fn) => queue.push([name, fn]);
const eq = (a, b, m) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error((m ? m + ': ' : '') + 'got ' + x + ', wanted ' + y); };
const ok = (c, m) => { if (!c) throw new Error(m || 'expected true'); };
const has = (s, part) => ok(String(s).includes(part), JSON.stringify(part) + ' not in ' + String(s).slice(0, 900));
const hasNot = (s, part) => { const i = String(s).indexOf(part); ok(i < 0, JSON.stringify(part) + ' found: …' + String(s).slice(Math.max(0, i - 80), i + 80)); };
const tick = () => new Promise((r) => setTimeout(r, 0));
const words = (html) => String(html).replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&#8369;/g, '₱').replace(/&middot;/g, '·').replace(/\s+/g, ' ');

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return dayKey(d); };

// ── The frozen Crossroad case: ₱100,000 budget and ₱100,000 "paid", both placeholders; ₱198,667 of real cost.
const CROSSROAD = (over = {}) => ({ id: 'x1', clientName: 'Los Churreros', projectName: 'Crossroad', address: 'Mandaluyong', budget: 100000,
  managementFeePct: 0, clientEmail: 'one@x.test', partnerEmail: 'one@x.test', status: 'ready', partnerTerms: 'Old terms',
  createdAt: new Date(Date.now() - 40 * 864e5).toISOString(), isBranch: true, ...over });
const CROSSROAD_BILLS = () => [
  { id: 'xb1', weekEndingDate: daysAgo(3), labor: 110038, materials: 79000, overhead: 0, combined: 0, directCostTotal: 189038, managementFee: 0, grandTotal: 189038, status: 'Submitted',
    entries: [{ type: 'labor', details: 'Masons', amount: 110038, days: 5 }, { type: 'materials', details: 'Cement', amount: 79000, qty: 1, unit: 'lot' }] },
  { id: 'xb2', weekEndingDate: daysAgo(1), labor: 0, materials: 0, overhead: 9629, combined: 0, directCostTotal: 9629, managementFee: 0, grandTotal: 9629, status: 'Submitted',
    entries: [{ type: 'overhead', details: 'Permit', amount: 9629 }] },
];
const CROSSROAD_PAID = () => [{ id: 'xr1', constructionProjectId: 'x1', status: 'verified', amountPaid: 100000, totalAmount: 100000, weekEndingDate: daysAgo(5), createdAt: new Date().toISOString() }];
// A client job beside it, whose figures must never move.
const CLIENT = (over = {}) => ({ id: 'c1', clientName: 'Vincent Cruz', projectName: 'Sample House', address: 'Lipa', budget: 500000, managementFeePct: 15,
  clientEmail: 'vincent@x.test', partnerEmail: 'one@x.test', status: 'active', createdAt: new Date(Date.now() - 40 * 864e5).toISOString(), isBranch: false, ...over });
const CLIENT_BILLS = () => [{ id: 'cb1', weekEndingDate: daysAgo(2), labor: 60000, materials: 40000, overhead: 0, combined: 0, directCostTotal: 100000, managementFee: 15000, grandTotal: 115000, status: 'Submitted',
  entries: [{ type: 'labor', details: 'Carpenters', amount: 60000, days: 3 }, { type: 'materials', details: 'Lumber', amount: 40000, qty: 1, unit: 'lot' }] }];
const CLIENT_PAID = () => [{ id: 'cr1', constructionProjectId: 'c1', status: 'verified', amountPaid: 200000, totalAmount: 200000, weekEndingDate: daysAgo(4), createdAt: new Date().toISOString() }];
const seed = (projects = [CROSSROAD(), CLIENT()], more = {}) => ({
  constructionProjects: projects,
  'constructionProjects/x1/weeklyBills': CROSSROAD_BILLS(), 'constructionProjects/c1/weeklyBills': CLIENT_BILLS(),
  paymentRequests: [...CROSSROAD_PAID(), ...CLIENT_PAID()], ...more });

// js/pm-admin.js on a pretend page whose elements remember their classes and attributes.
function office({ role = 'owner', data = seed(), answer = true } = {}) {
  const box = loadPmAdmin({ role });
  const { ctx } = box;
  const fake = makeDb(data);
  const state = { asked: [], alerts: [], answer, views: [] };
  const real = ctx.document.getElementById;
  const gone = new Set(), dressed = new Set();
  const el = (id) => {
    const e = real(id);
    if (!dressed.has(id)) {
      dressed.add(id);
      e._cls = new Set(); e.attrs = {}; e.hidden = false;
      let v = String(e.value);   // like a real box: whatever is put in reads back as text
      Object.defineProperty(e, 'value', { get: () => v, set: (x) => { v = x == null ? '' : String(x); } });
      e.classList = { add: (c) => e._cls.add(c), remove: (c) => e._cls.delete(c), contains: (c) => e._cls.has(c),
        toggle: (c, on) => { const v = on === undefined ? !e._cls.has(c) : !!on; if (v) e._cls.add(c); else e._cls.delete(c); return v; } };
      e.setAttribute = (k, v) => { e.attrs[k] = String(v); };
      e.getAttribute = (k) => (k in e.attrs ? e.attrs[k] : null);
      e.removeAttribute = (k) => { delete e.attrs[k]; };
      e.remove = () => { gone.add(id); };
      e.scrollIntoView = () => {};
    }
    return e;
  };
  ctx.document.getElementById = (id) => (gone.has(id) ? null : el(id));
  ctx.db = fake.db;
  const sb = ctx.sbClient = makeSb(fake, { weekly_bills: allBills });
  ctx.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  ctx.confirm = (m) => { state.asked.push(m); return state.answer; };
  ctx.alert = (m) => { state.alerts.push(m); };
  ctx.switchView = (v) => { state.views.push(v); };
  ctx.firebase.auth = () => ({ currentUser: { uid: 'u1' } });
  ctx.WF = { reserveFor: async () => ({}) };
  const shareSaves = [];
  ctx.PMShare.load = async (ids) => ({ can_edit: true, projects: (ids || []).map((id) => ({ project_id: id, partner_pct: 50, is_default: true, version: 1 })), history: [], items: [] });
  ctx.PMShare.save = async (...a) => { shareSaves.push(a); };
  return { ...box, fake, sb, el, gone, state, shareSaves, val: (id) => el(id).value, set: (id, v) => { el(id).value = v; } };
}

section('A. What a branch is');
test('only the switch itself makes a branch: never a guess', () => {
  const { ctx } = office();
  const B = ctx.CompanyBranch;
  eq(B.is({ isBranch: true }), true);
  for (const p of [{ isBranch: false }, { isBranch: 'true' }, { isBranch: 1 }, { isBranch: null }, {}, null, undefined, { budget: 0, clientEmail: '' }]) eq(B.is(p), false, JSON.stringify(p));
  const list = [CROSSROAD(), CLIENT(), { id: 'n', budget: 0 }];
  eq(B.branches(list).map((p) => p.id), ['x1']);
  eq(B.clientJobs(list).map((p) => p.id), ['c1', 'n']);
  eq([B.branches(null).length, B.clientJobs(undefined).length], [0, 0]);
  eq([B.who(CROSSROAD()), B.who(CLIENT()), B.who(null)], ['Branch owner', 'Client', 'Client']);
});
test('the database refusals are said in plain words, anything else is left alone', () => {
  const B = office().ctx.CompanyBranch;
  eq(B.refusal('BRANCH_OWNER_ONLY'), 'Only an owner account can change Company branch.');
  eq(B.refusal('error: BRANCH_CLOSED'), 'This job is closed. Reopen it first, then change Company branch.');
  eq(B.refusal('some other error'), '');
});

section('B. The project form');
const openForm = async (o, p) => { o.run('_pmProjects = ' + JSON.stringify(o.fake.rows('constructionProjects'))); if (p) o.ctx.pmEditProject(o.run(`_pmProjects.find(x => x.id === ${JSON.stringify(p)})`)); else o.ctx.pmOpenProjectModal(); await tick(); };
const flip = (o, on) => { o.el('pmProjectIsBranch').checked = on; o.ctx.pmFormBranchChanged(); };
const branchLook = (o) => o.el('pmProjectModal').classList.contains('is-branch');
const lastSave = (o, id) => o.fake.log.filter((l) => l[0] === 'update' && l[1] === 'constructionProjects/' + id).map((l) => l[2])[0];

test('every billing box sits in a part that a branch hides', () => {
  const a = HTML.indexOf('<div id="pmProjectModal"'), form = HTML.slice(a, HTML.indexOf('<!-- Weekly Entry Modal -->', a));
  ok(form.indexOf('id="pmProjectIsBranch"') > 0 && form.indexOf('id="pmProjectIsBranch"') < form.indexOf('id="pmProjectClientName"'), 'the switch comes first');
  has(words(form), 'Our own branch. Costs only: no client billing, no budget and no profit sharing.');
  // Walk the tags: which boxes are inside a [data-pm-client-only] part?
  const hidden = new Set(), shown = new Set(), stack = [];
  for (const m of form.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>/gi)) {
    if (m[1]) { stack.pop(); continue; }
    const inside = stack.some(Boolean) || /data-pm-client-only/.test(m[3]);
    const id = /\bid="([^"]+)"/.exec(m[3]);
    if (id) (inside ? hidden : shown).add(id[1]);
    if (!/^(input|br|hr|img|path|i)$/i.test(m[2]) && !/\/$/.test(m[3])) stack.push(inside);
    else if (m[2] === 'i') stack.push(inside);
  }
  for (const id of ['pmProjectEmail', 'pmProjectBudget', 'pmProjectFeePct', 'pmShareSection', 'pmProjectPartnerTerms', 'pmProjectTermsPdfInput']) ok(hidden.has(id), id + ' must be hidden for a branch');
  for (const id of ['pmProjectClientName', 'pmProjectName', 'pmProjectPartnerEmail', 'pmProjectFolderId', 'pmProjectStatus', 'pmProjectStartDate', 'pmProjectAddress']) ok(shown.has(id), id + ' must stay');
  has(read('css/pm-admin.css'), '#pmProjectModal.is-branch [data-pm-client-only]');
});
test('turning it on changes the form, turning it off brings everything back', async () => {
  const o = office({ data: seed([CROSSROAD({ isBranch: false, status: 'pending_agreement' })]) });
  await openForm(o, 'x1');
  eq([branchLook(o), o.el('pmProjectNameLabel').textContent, o.val('pmProjectStatus')], [false, 'Client Name', 'pending_agreement']);
  flip(o, true);
  eq([branchLook(o), o.el('pmProjectNameLabel').textContent, o.val('pmProjectStatus'), o.el('pmProjectStatusPending').hidden, o.el('pmProjectStatusPending').disabled],
    [true, 'Branch owner', 'active', true, true]);
  eq([o.val('pmProjectBudget'), o.val('pmProjectEmail'), o.val('pmProjectPartnerTerms')], ['100000', 'one@x.test', 'Old terms'], 'nothing typed is wiped');
  flip(o, false);
  eq([branchLook(o), o.el('pmProjectNameLabel').textContent, o.val('pmProjectStatus'), o.el('pmProjectStatusPending').hidden, o.el('pmProjectStatusPending').disabled],
    [false, 'Client Name', 'pending_agreement', false, false]);
});
test('saving a job as a branch keeps the hidden values on file and saves the fee as 0', async () => {
  const o = office({ data: seed([CROSSROAD({ isBranch: false, status: 'pending_agreement', managementFeePct: 15 })]) });
  await openForm(o, 'x1'); flip(o, true);
  await o.ctx.pmSaveProject();
  const d = lastSave(o, 'x1');
  eq([d.isBranch, d.managementFeePct, d.status, d.clientName, d.partnerEmail], [true, 0, 'active', 'Los Churreros', 'one@x.test']);
  for (const k of ['budget', 'clientEmail', 'partnerTerms', 'partnerTermsPdfUrl', 'partnerTermsPdfName']) ok(!(k in d), k + ' must not be sent');
  eq(o.shareSaves, []);
  const row = o.fake.rows('constructionProjects')[0];
  eq([row.budget, row.clientEmail, row.partnerTerms], [100000, 'one@x.test', 'Old terms']);
});
test('the sharing boxes are not checked for a branch', async () => {
  const o = office({ data: seed([CROSSROAD({ isBranch: false })]) });
  await openForm(o, 'x1');
  o.set('pmShareOwnerPct', '80'); o.set('pmSharePartnerPct', '80');   // would be refused on a client job
  flip(o, true);
  await o.ctx.pmSaveProject();
  eq([lastSave(o, 'x1').isBranch, o.shareSaves.length], [true, 0]);
});
test('payments on record: it asks with the amount, and No saves nothing', async () => {
  const o = office({ data: seed([CROSSROAD({ isBranch: false })]), answer: false });
  await openForm(o, 'x1'); flip(o, true);
  await o.ctx.pmSaveProject();
  eq(o.state.asked, ['This project has ₱100,000 of payments on record. They stay on file but will not be counted while this is a company branch.']);
  eq(o.fake.writes(), []);
  o.state.answer = true;
  await o.ctx.pmSaveProject();
  eq(lastSave(o, 'x1').isBranch, true);
  eq(o.fake.writes().filter((l) => l[1].startsWith('paymentRequests')), [], 'the payment itself is never touched');
});
test('no payments: no question. Payments that cannot be read: nothing is saved', async () => {
  const o = office({ data: { ...seed([CROSSROAD({ isBranch: false })]), paymentRequests: CLIENT_PAID() } });
  await openForm(o, 'x1'); flip(o, true); await o.ctx.pmSaveProject();
  eq([o.state.asked.length, lastSave(o, 'x1').isBranch], [0, true]);
  const f = office({ data: seed([CROSSROAD({ isBranch: false })]) });
  f.fake.fail('paymentRequests');
  await openForm(f, 'x1'); flip(f, true); await f.ctx.pmSaveProject();
  eq(f.fake.writes(), []);
  has(f.toasts.map((t) => t[0]).join('|'), 'Could not check this project’s payments');
});
test('later saves of a branch do not ask again and do not send the switch', async () => {
  const o = office({ data: seed([CROSSROAD()]) });
  await openForm(o, 'x1');
  eq([branchLook(o), o.el('pmProjectIsBranch').checked], [true, true]);
  o.set('pmProjectAddress', 'New address');
  await o.ctx.pmSaveProject();
  const d = lastSave(o, 'x1');
  eq([o.state.asked.length, d.address, 'isBranch' in d, 'budget' in d, d.managementFeePct], [0, 'New address', false, false, 0]);
});
test('a client job is saved exactly as before, with no word about branches', async () => {
  const o = office({ data: seed([CLIENT()]) });
  await openForm(o, 'c1');
  eq(branchLook(o), false);
  await o.ctx.pmSaveProject();
  const d = lastSave(o, 'c1');
  eq(['isBranch' in d, d.budget, d.clientEmail, d.managementFeePct, d.partnerTerms, d.partnerTermsPdfUrl], [false, 500000, 'vincent@x.test', 15, '', '']);
});
test('a new branch: a budget typed or a PDF picked before the switch is not saved', async () => {
  const o = office({ data: seed([]) });
  await openForm(o, null);
  eq([o.el('pmProjectIsBranch').checked, branchLook(o)], [false, false], 'a new project starts as a client job');
  o.set('pmProjectClientName', 'Los Churreros'); o.set('pmProjectName', 'New Branch'); o.set('pmProjectBudget', '500000'); o.set('pmProjectEmail', 'a@x.test'); o.set('pmProjectPartnerTerms', 'x');
  o.run("_pmTermsPdfFile = { name: 'terms.pdf' }");
  let uploads = 0; o.ctx._pmUploadTermsPdf = async () => { uploads++; return { url: 'u', name: 'n' }; };
  flip(o, true);
  await o.ctx.pmSaveProject();
  const d = o.fake.log.find((l) => l[0] === 'add' && l[1] === 'constructionProjects')[2];
  eq([d.isBranch, d.budget, d.managementFeePct, d.clientEmail, d.partnerTerms, d.status, 'partnerTermsPdfUrl' in d, uploads], [true, 0, 0, '', '', 'active', false, 0]);
  eq(o.shareSaves, []);
});
test('the branch owner is still required', async () => {
  const o = office({ data: seed([]) });
  await openForm(o, null); flip(o, true); o.set('pmProjectName', 'New Branch');
  await o.ctx.pmSaveProject();
  has(o.el('err-pmProjectClientName').textContent + o.el('err-pmProjectClientName').innerHTML, 'Branch owner is required.');
  eq(o.fake.writes(), []);
});
test('staff have no switch, never send it, and a branch still hides its boxes from them', async () => {
  const o = office({ role: 'staff', data: seed([CROSSROAD(), CLIENT()]) });
  await openForm(o, 'x1');
  ok(o.gone.has('pmBranchRow'), 'the switch is taken off the page');
  eq(branchLook(o), true);
  await o.ctx.pmSaveProject();
  const d = lastSave(o, 'x1');
  eq(['isBranch' in d, 'budget' in d, 'clientEmail' in d, 'partnerTerms' in d, d.managementFeePct], [false, false, false, false, 0]);
  await openForm(o, 'c1'); eq(branchLook(o), false);
  await o.ctx.pmSaveProject();
  eq(['isBranch' in lastSave(o, 'c1'), lastSave(o, 'c1').budget], [false, 500000]);
});
test('a closed job: the switch is locked and says why', async () => {
  for (const status of ['completed', 'terminated']) for (const isBranch of [true, false]) {
    const o = office({ data: seed([CROSSROAD({ status, isBranch })]) });
    await openForm(o, 'x1');
    eq([o.el('pmProjectIsBranch').disabled, o.el('pmBranchLocked').hidden, branchLook(o)], [true, false, isBranch], status);
    flip(o, !isBranch);   // a locked box that is changed anyway changes nothing
    eq(branchLook(o), isBranch);
    await o.ctx.pmSaveProject();
    ok(!('isBranch' in lastSave(o, 'x1')), 'not sent');
  }
  const o = office({ data: seed([CLIENT()]) }); await openForm(o, 'c1');
  eq([o.el('pmProjectIsBranch').disabled, o.el('pmBranchLocked').hidden], [false, true], 'open jobs are not locked');
  has(HTML, 'Reopen this job first to change this.');
});
test('switched off again: it says so, and the saved budget and email are in their boxes', async () => {
  const o = office({ data: seed([CROSSROAD()]) });
  await openForm(o, 'x1'); flip(o, false);
  eq([o.val('pmProjectBudget'), o.val('pmProjectEmail'), String(o.val('pmProjectFeePct'))], ['100000', 'one@x.test', '0']);
  o.set('pmProjectFeePct', '15');
  await o.ctx.pmSaveProject();
  const d = lastSave(o, 'x1');
  eq([d.isBranch, d.budget, d.clientEmail, d.managementFeePct, o.state.asked.length], [false, 100000, 'one@x.test', 15, 0]);
});
test('the fee is taken off days not yet paid, and days marked paid are left alone', async () => {
  const bills = [{ ...CROSSROAD_BILLS()[0], managementFee: 28355.7, grandTotal: 217393.7 }, { ...CROSSROAD_BILLS()[1], managementFee: 1444.35, grandTotal: 11073.35, status: 'Paid' }];
  const o = office({ data: { ...seed([CROSSROAD({ isBranch: false, managementFeePct: 15 })]), 'constructionProjects/x1/weeklyBills': bills } });
  await openForm(o, 'x1'); flip(o, true); await o.ctx.pmSaveProject();
  const now = o.fake.rows('constructionProjects/x1/weeklyBills');
  eq([now[0].managementFee, now[0].grandTotal, now[1].managementFee, now[1].grandTotal], [0, 189038, 1444.35, 11073.35]);
});
test('a refusal from the database is said in plain words', async () => {
  const o = office({ data: seed([CLIENT()]) });
  await openForm(o, 'c1'); flip(o, true);
  const col = o.ctx.db.collection;
  o.ctx.db.collection = (n) => { const q = col(n); const doc = q.doc; q.doc = (id) => ({ ...doc(id), update: async () => { throw new Error('BRANCH_OWNER_ONLY'); } }); return q; };
  await o.ctx.pmSaveProject();
  has(o.toasts.map((t) => t[0]).join('|'), 'Only an owner account can change Company branch.');
});

section('C. The project list');
const TAG = '>Company branch</span>';
const grid = async (o) => { await o.ctx._pmLoadProjectsList(); return o.el('pm-cards-grid').innerHTML; };
const cardOf = (html, id) => { const a = html.indexOf('<article class="pmg-card'), all = html.slice(a).split('<article ').find((c) => c.includes('data-pm-id="' + id + '"')); ok(all, 'no card for ' + id); return all.split('</article>')[0]; };
const costReads = (o) => o.sb.calls.filter((c) => /labor/.test(c.cols));

test('the card: a tag and what was spent, and nothing about budget or agreement', async () => {
  const o = office({ data: seed([CROSSROAD(), CLIENT()]) });
  const html = await grid(o), x = cardOf(html, 'x1'), c = cardOf(html, 'c1');
  has(x, TAG); has(words(x), 'Spent so far ₱198,667'); has(x, 'data-pm-branch="1"');
  for (const no of ['100,000', 'Project budget', 'Add budget', 'Not set', 'Agreement', 'Client']) hasNot(words(x), no);
  has(words(x), 'Open project'); has(words(x), 'Mandaluyong');
  hasNot(c, TAG); hasNot(c, 'data-pm-branch'); has(words(c), 'Project budget ₱500,000'); has(words(c), 'Agreement not signed yet');
});
test('several branches make ONE extra read, for the branches only', async () => {
  const o = office({ data: seed([CROSSROAD(), CROSSROAD({ id: 'x2', projectName: 'MCU' }), CLIENT()], { 'constructionProjects/x2/weeklyBills': [{ id: 'm1', weekEndingDate: daysAgo(2), labor: 1000, materials: 500 }, { id: 'm2', weekEndingDate: daysAgo(1), grandTotal: 300, managementFee: 0 }] }) });
  const html = await grid(o);
  eq(costReads(o).map((c) => c.in), [['project_id', ['x1', 'x2']]]);
  has(words(cardOf(html, 'x2')), 'Spent so far ₱1,800');
});
test('more than 1,000 days of costs are all counted', async () => {
  const many = Array.from({ length: 1500 }, (_, i) => ({ id: 'b' + i, weekEndingDate: daysAgo(1), directCostTotal: 1 }));
  const o = office({ data: { ...seed([CROSSROAD()]), 'constructionProjects/x1/weeklyBills': many } });
  has(words(cardOf(await grid(o), 'x1')), 'Spent so far ₱1,500');
  eq(costReads(o).length, 2);
});
test('no branches: no extra read. Staff: no extra read, the tag, and no peso figure', async () => {
  const none = office({ data: seed([CLIENT()]) });
  const html = await grid(none);
  eq(costReads(none).length, 0);
  for (const no of [TAG, 'data-pm-branch', 'data-pm-filter="branch"', 'Branches']) hasNot(html, no);
  const s = office({ role: 'staff', data: seed([CROSSROAD(), CLIENT()]) });
  const x = cardOf(await grid(s), 'x1');
  eq(costReads(s).length, 0); has(x, TAG);
  for (const no of ['₱', 'Spent so far', 'Project budget']) hasNot(x, no);
});
test('costs that could not be read say Not available, never ₱0', async () => {
  const o = office({ data: seed() });
  const from = o.sb.from; o.sb.from = (t) => { const q = from(t); const s = q.select; q.select = (c) => { if (/labor/.test(c)) o.sb.fail(t); return s(c); }; return q; };
  const x = words(cardOf(await grid(o), 'x1'));
  has(x, 'Spent so far Not available'); hasNot(x, '₱');
});
test('a branch with no costs yet reads ₱0', async () => {
  const o = office({ data: { ...seed([CROSSROAD()]), 'constructionProjects/x1/weeklyBills': [] } });
  has(words(cardOf(await grid(o), 'x1')), 'Spent so far ₱0');
});
test('the summary: budgets of client jobs only, and no "no budget yet" for a branch', async () => {
  const o = office({ data: seed([CROSSROAD(), CLIENT(), CLIENT({ id: 'c2', projectName: 'Fence', budget: 0, createdAt: new Date(Date.now() - 5 * 864e5).toISOString() })]) });
  const html = words((await grid(o)).split('pmg-cards')[0]);
  has(html, 'Active projects 3'); has(html, 'Budget of active projects ₱500,000 1 of 2 have a budget set');
  has(html, 'Fence has no budget yet'); hasNot(html, 'Crossroad has no budget yet');
  const b = office({ data: { ...seed([CROSSROAD({ budget: 0, createdAt: new Date(Date.now() - 5 * 864e5).toISOString() }), CLIENT()]), 'constructionProjects/x1/weeklyBills': [] } });
  const look = words((await grid(b)).split('pmg-cards')[0]);
  hasNot(look, 'Crossroad has no budget yet'); has(look, 'Crossroad has no work recorded');
});
test('the Branches button: there once there is a branch, and it lists every one of them', async () => {
  const o = office({ data: seed([CROSSROAD(), CLIENT()]) });
  const html = await grid(o);
  has(html, 'data-pm-filter="branch"'); has(words(html), 'Active 2 Branches 1 All 2');
  const all = office({ data: seed([CROSSROAD(), CROSSROAD({ id: 'x3', projectName: 'Old', status: 'completed', terminatedAt: new Date().toISOString() }), CROSSROAD({ id: 'x4', projectName: 'Quiet', createdAt: '2026-01-05T04:00:00Z' }), CLIENT()]) });
  all.run("_pmGridView = { filter: 'branch', q: '' }");
  const h = await grid(all);
  has(words(h), 'Branches 3'); has(words(h), 'Showing 3 company branches');
  eq(['x1', 'x3', 'x4', 'c1'].map((id) => / hidden>/.test(cardOf(h, id).split('\n')[0])), [false, false, false, true]);
  eq([all.ctx._pmGridResultText(1, { filter: 'branch', q: '' })], ['Showing 1 company branch']);
});
test('with no branch left, the page goes back to Active', async () => {
  const o = office({ data: seed([CLIENT()]) });
  o.run("_pmGridView = { filter: 'branch', q: '' }");
  const h = await grid(o);
  eq(o.run('_pmGridView.filter'), 'active'); has(words(h), 'Showing 1 active project');
  ok(!/ hidden>/.test(cardOf(h, 'c1').split('\n')[0]));
});
test('pressing a button shows and hides the same cards as drawing them', () => {
  const { ctx } = office();
  const view = (f, q = '') => ({ filter: f, q });
  eq([ctx._pmCardShown('idle', 'x', view('branch'), true), ctx._pmCardShown('active', 'x', view('branch'), false), ctx._pmCardShown('active', 'x', view('active'), true),
    ctx._pmCardShown('other', 'x', view('branch'), true), ctx._pmCardShown('done', 'mandaluyong', view('branch', 'manda'), false)], [true, false, true, false, true]);
  const card = (group, branch) => ({ hidden: null, getAttribute: (k) => ({ 'data-pm-group': group, 'data-pm-text': 't', 'data-pm-branch': branch })[k] || null });
  const cards = [card('active', '1'), card('active', null), card('done', '1')];
  ctx._pmApplyGridView.call(null, { querySelectorAll: (s) => (s === '[data-pm-card]' ? cards : []), querySelector: () => null });
  eq(cards.map((c) => c.hidden), [false, false, true], 'Active');
});
test('the project switcher marks a branch', () => {
  const o = office();
  o.run('_pmProjects = ' + JSON.stringify([CROSSROAD(), CLIENT()]));
  o.ctx._pmSwitchRender();
  const items = o.el('pm-ws-switch-list').innerHTML.split('<button').slice(1);
  has(items.find((i) => i.includes('x1')), TAG); hasNot(items.find((i) => i.includes('"c1"')), TAG);
});

section('D. Inside a branch');
// The workspace's tabs and panels, as real elements with classes.
const TABS = ['overview', 'week', 'contracts', 'materials', 'progress', 'money'];
function workspace(opts) {
  const o = office(opts);
  o.el('ws-project-loc').querySelector = () => ({});
  const sets = { '.pm-ws-tab': TABS.map((t) => 'pm-ws-tab-' + t), '.pm-mnav-item': TABS.map((t) => 'pm-mnav-' + t), '.pm-ws-panel': [...TABS, 'dataview'].map((t) => 'ws-panel-' + t) };
  for (const ids of Object.values(sets)) ids.forEach((id) => { o.el(id).id = id; });
  o.ctx.document.querySelectorAll = (sel) => sel.split(',').flatMap((s) => { const active = s.includes('.active'); return (sets[s.trim().replace('.active', '')] || []).map(o.el).filter((e) => !active || e._cls.has('active')); });
  const one = o.ctx.document.querySelector;
  o.ctx.document.querySelector = (sel) => (sets[sel.replace('.active', '')] ? o.ctx.document.querySelectorAll(sel)[0] || null : one(sel));
  o.ctx.switchView = (v) => { o.state.views.push(v); if (v === 'pmWorkspace') o.ctx._pmInitWorkspace(); };
  o.ctx.scrollTo = () => {};
  o.open = (id) => { o.run('_pmProjects = ' + JSON.stringify(o.fake.rows('constructionProjects'))); o.ctx.pmOpenProject({ id }); };
  o.shown = () => o.ctx.document.querySelectorAll('.pm-ws-panel.active').map((e) => e.id).concat(o.ctx.document.querySelectorAll('.pm-ws-tab.active').map((e) => e.id));
  o.isBranchPage = () => o.el('pmWorkspaceView')._cls.has('is-branch');
  return o;
}
const overview = async (o, id = 'x1') => { o.open(id); await o.ctx._pmLoadOverview(); return o.el('pm-ov-root').innerHTML; };
const NEVER = ['100,000', 'budget', 'cash receipt', 'warranty', 'sharing', 'payment', 'management fee', 'cost-plus', 'contract value'];

test('the header shows the tag on a branch only, and the Money tab goes away and comes back', () => {
  const o = workspace();
  o.open('x1'); has(o.el('ws-status-badge').innerHTML, TAG); eq(o.isBranchPage(), true);
  o.open('c1'); hasNot(o.el('ws-status-badge').innerHTML, TAG); eq(o.isBranchPage(), false);
  const page = HTML.slice(HTML.indexOf('<div id="pmWorkspaceView"'), HTML.indexOf('<!-- /pmWorkspaceView -->'));
  for (const id of ['pm-ws-tab-money', 'pm-mnav-money']) ok(new RegExp('<button[^>]*id="' + id + '"[^>]*data-pm-client-only').test(page), id + ' must be marked');
  has(read('css/pm-admin.css'), '#pmWorkspaceView.is-branch [data-pm-client-only]');
});
test('every way into Money lands on Overview for a branch, and still opens Money for a client', async () => {
  const wait = () => new Promise((r) => setTimeout(r, 120));
  const o = workspace();
  eq([await o.ctx.pmOpenProjectById('x1', 'money')], [true]); await wait();
  eq(o.shown(), ['ws-panel-overview', 'pm-ws-tab-overview'], 'an old link');
  await o.ctx.pmOpenProjectById('c1', 'money'); await wait();
  eq(o.shown(), ['ws-panel-money', 'pm-ws-tab-money'], 'a client job');
  o.ctx.pmWsSwitchTo('x1');
  eq(o.shown(), ['ws-panel-overview', 'pm-ws-tab-overview'], 'switched from a Money tab');
  eq(o.el('pm-mnav-overview')._cls.has('active'), true, 'the phone too');
  o.open('c1'); o.ctx.pmWsTab('money');
  o.run("_pmActiveProject = _pmProjects.find((p) => p.id === 'x1')"); o.ctx._pmInitWorkspace();
  eq(o.shown(), ['ws-panel-overview', 'pm-ws-tab-overview'], 'the page opened again with Money still open');
  o.ctx.pmWsTab('contracts'); eq(o.shown(), ['ws-panel-contracts', 'pm-ws-tab-contracts']);
});
test('the frozen Crossroad case: ₱198,667 of cost and no other story', async () => {
  const o = workspace();
  const t = words(await overview(o));
  has(t, 'Total cost so far ₱198,667.00'); has(t, 'Company branch'); has(t, 'Cost breakdown'); has(t, 'Cost trend'); has(t, 'Recent days');
  has(t, 'Total cost ₱198,667.00'); has(t, 'Labor 1 entry ₱110,038.00'); has(t, 'Milestones');
  for (const no of NEVER) hasNot(t.toLowerCase(), no);
  hasNot(o.el('pm-ov-root').innerHTML, "pmWsTab('money'");
});
test('the Overview of a branch asks for no payments and no sharing', async () => {
  const o = workspace(); let share = 0;
  const load = o.ctx.PMShare.load; o.ctx.PMShare.load = (...a) => { share++; return load(...a); };
  await overview(o);
  eq([o.fake.reads('paymentRequests').length, share], [0, 0]);
  await overview(o, 'c1');
  ok(o.fake.reads('paymentRequests').length > 0 && share > 0, 'a client job still does');
});
test('days that still carry a fee: the trend shows the cost, not the bill', async () => {
  const bills = CROSSROAD_BILLS(); Object.assign(bills[1], { managementFee: 1444.35, grandTotal: 11073.35, status: 'Paid' });
  const o = workspace({ data: { ...seed([CROSSROAD()]), 'constructionProjects/x1/weeklyBills': bills } });
  const html = await overview(o);
  hasNot(html, '11,073'); has(html, 'title="₱9,629.00"'); has(words(html), 'Total cost so far ₱198,667.00');
});
test('the date filter still works, and says which days it is counting', async () => {
  const o = workspace(); await overview(o);
  o.set('pm-ov-range', daysAgo(1)); o.ctx.pmOvApplyRange();
  eq([o.el('pm-ov-kpi-totalcost').textContent, o.el('pm-ov-branch-label').textContent, o.el('pm-ov-direct').textContent], ['₱9,629.00', 'Cost in this period', '₱9,629.00']);
  o.set('pm-ov-range', 'all'); o.ctx.pmOvApplyRange();
  eq([o.el('pm-ov-kpi-totalcost').textContent, o.el('pm-ov-branch-label').textContent], ['₱198,667.00', 'Total cost so far']);
});
test('the printed Overview matches the screen', async () => {
  const o = workspace(); await overview(o);
  o.ctx.pmOvPrintReport();
  const t = words(o.printed.join(''));
  has(t, 'Crossroad · Company branch'); has(t, 'Total Cost So Far ₱198,667'); has(t, 'Labor'); has(t, 'Received by');
  for (const no of [...NEVER, 'client', 'paid', 'billing']) hasNot(t.toLowerCase(), no);
});
test('switched off, Crossroad shows its budget, payment, reserve and sharing again', async () => {
  const o = workspace({ data: seed([CROSSROAD({ isBranch: false })]) });
  const t = words(await overview(o));
  for (const part of ['Total Project Cost', '₱100,000.00 budget', 'Remaining cash receipt −₱98,667.00', 'Warranty reserve', 'Payment status', 'Billing trend', 'Recent payment requests']) has(t, part);
  hasNot(t, 'Company branch');
  o.ctx.pmOvPrintReport();
  has(words(o.printed.join('')), 'Client / Partner');
});
test('the Project costs report is signed by the partner', async () => {
  const o = workspace(); await overview(o);
  o.ctx.pmDvPrint();
  const x = words(o.printed.join('')); has(x, 'Partner Received by'); hasNot(x, 'Client');
  await overview(o, 'c1'); o.printed.length = 0; o.ctx.pmDvPrint();
  has(words(o.printed.join('')), 'Client / Partner Received by');
});
test('Procurements: no "By client" box, and a saved item keeps its status', async () => {
  const at = HTML.indexOf('id="pm-proc-client"');
  ok(/<div class="pm-stat"[^>]*data-pm-client-only/.test(HTML.slice(at - 160, at)), 'the box is marked');
  const o = workspace({ data: seed([CROSSROAD()], { 'constructionProjects/x1/procurementList': [{ id: 'i1', item: 'Tiles', qty: '4 box', status: 'Bought by Client', boughtBy: 'client' }] }) });
  o.open('x1'); await o.ctx._pmLoadProcItems();
  has(o.el('pm-proc-tbody').innerHTML, 'Bought by Client');
  eq(o.fake.writes(), []);
});
test('progress reports say Branch owner, and the hidden client email is not copied in', async () => {
  const o = workspace(); o.open('x1');
  o.ctx.pmRpNew();
  eq([o.run('_pmRpDoc.ownerName'), o.run('_pmRpDoc.clientEmail')], ['Los Churreros', '']);
  const html = o.el('pm-rp-builder').innerHTML;
  has(words(html), 'Branch owner'); hasNot(words(html), 'Client'); hasNot(words(html), 'client'); hasNot(html, 'Copy the client'); hasNot(html, 'one@x.test');
  o.ctx.pmRpFillFromProject(); eq(o.run('_pmRpDoc.clientEmail'), '');
  hasNot(o.ctx._pmRpOptSub('amounts'), 'client');
  o.open('c1'); o.ctx.pmRpNew();
  eq(o.run('_pmRpDoc.clientEmail'), 'vincent@x.test'); has(words(o.el('pm-rp-builder').innerHTML), 'Client name');
  has(o.ctx._pmRpOptSub('amounts'), 'the client sees every rate');
});

section('E. Daily Expenses of a branch');
const { weekWords, panel } = require('./helpers/week-page.js');
const TODAY = dayKey(new Date());
const xDay = (over = {}) => ({ id: 'd1', weekEndingDate: TODAY, labor: 2500, materials: 340, combined: 0, overhead: 0, directCostTotal: 2840, managementFee: 0, grandTotal: 2840, status: 'Submitted',
  entries: [{ type: 'labor', details: 'Yogen', amount: 2500, days: 1 }, { type: 'materials', details: 'Cement', amount: 340, qty: 1, unit: 'pcs' }], ...over });
// The tab open on one project. `id` x1 = the branch, c1 = the client job.
async function week({ id = 'x1', days = [], fail = false, answer = true, over = {} } = {}) {
  const o = workspace({ answer, data: seed([CROSSROAD(over), CLIENT()], { ['constructionProjects/' + id + '/weeklyBills']: days }) });
  if (fail) o.fake.fail('constructionProjects/' + id + '/weeklyBills');
  o.toasts = []; o.ctx._pmToast = (m, bad) => { o.toasts.push([m, !!bad]); };
  o.open(id); o.ctx._pmWsShowTab('week');
  o.run('_pmWeekDate = ' + JSON.stringify(TODAY));
  o.reload = async () => { await o.ctx._pmLoadWeekBuilder(); await tick(); };
  await o.reload();
  o.add = (cat, details, amount) => { o.ctx.pmWeekSetCat(cat); o.set('pm-week-details', details); o.set('pm-week-amount', amount); o.ctx.pmWeekAddEntry(); };
  o.read = () => weekWords(HTML, o.els, id === 'x1');
  o.text = (i) => o.el(i).textContent;
  o.look = () => [o.text('pmw-status-badge'), o.text('pmd-send-text'), o.text('pmd-send-note'), o.el('pm-week-save-btn').disabled];
  return o;
}
const CLIENT_WORDS = /client|\bsen[dt]\b|sending|\bbills?\b|statement of account|management fee|re-?bill/i;
const clean = (s, m) => { const hit = CLIENT_WORDS.exec(String(s)); ok(!hit, (m || '') + ': "' + (hit && hit[0]) + '" in …' + (hit && String(s).slice(Math.max(0, hit.index - 70), hit.index + 70))); };

test('the fixed words in admin.html are the client words, one by one', () => {
  const o = workspace(); const page = o.ctx._pmWeekWords(CLIENT()).page, src = panel(HTML);
  const ids = Object.keys(page); ok(ids.length >= 12, 'words listed: ' + ids.length);
  eq(ids, Object.keys(o.ctx._pmWeekWords(CROSSROAD()).page));
  ids.forEach((i) => { const m = new RegExp('id="' + i + '"[^>]*>([^<]*)<').exec(src); ok(m, i + ' is on the page'); eq(m[1].trim(), page[i], i); });
  eq(new RegExp('id="pmd-help-tip"[^>]*data-tip="([^"]*)"').exec(src)[1], o.ctx._pmWeekWords(CLIENT()).tip);
});
test('button, mark and note in each state', async () => {
  let o = await week();
  eq(o.look(), ['Not saved yet', 'Save a day with no costs', 'Nothing is saved for this day yet.', false]);
  o.add('labor', 'Masons', '5000');
  eq(o.look(), ['Not saved yet', "Save the day's costs", 'These costs are not saved yet.', false]);
  o = await week({ days: [xDay()] });
  eq(o.look(), ['Saved', 'Saved', 'These costs are saved. You can still change them and save again.', true]);
  o.add('overhead', 'Fuel', '160');
  eq(o.look(), ['Change not saved', 'Save the change', 'The saved total is still ₱2,840 until you save this.', false]);
  o = await week({ fail: true });
  eq(o.look(), ['Not loaded', "Save the day's costs", 'The saved days did not load.', true]);
});
test('one total, "Total for the day", and no fee line', async () => {
  const o = await week({ days: [xDay()] });
  const w = o.read();
  has(w, 'Total for the day ₱2,840'); hasNot(w, 'Costs ₱'); hasNot(w, 'fee');
  has(w, 'Costs for'); has(w, 'Saved this month ₱2,840'); has(w, 'Total so far: ₱2,840');
});
test('no word about a client, a bill or sending, in any state of the page', async () => {
  const seen = [];
  const look = (o, m) => { const w = o.read(); ok(w.length > 900, m + ': the page was read (' + w.length + ')'); clean(w, m); seen.push(m); };
  let o = await week(); look(o, 'empty day');
  o.set('pm-week-amount', '50'); o.ctx.pmWeekAmountChanged(); look(o, 'typing');
  o.add('materials', 'Cement', '500'); look(o, 'one cost');
  o.run('pmWeekEditEntry(_pmWeekEntries[0].id)'); look(o, 'changing a cost'); o.ctx.pmWeekCancelEdit();
  o.run('_pmWeekSaving = true; _pmWeekSyncBill()'); look(o, 'saving'); o.run('_pmWeekSaving = false');
  o.run('_pmWeekLoadedFor = null; _pmWeekSyncBill()'); look(o, 'loading');
  o = await week({ days: [xDay(), xDay({ id: 'd0', weekEndingDate: daysAgo(4), status: 'Paid' })] }); look(o, 'saved');
  o.ctx.pmWeekViewBill('d0'); look(o, 'a past day');
  o.ctx.pmCatView('labor'); clean(o.el('pmw-statement').innerHTML.replace(/<[^>]+>/g, ' '), 'the list of one kind');
  hasNot(o.el('pmw-statement').innerHTML, 'SOA-');
  o = await week({ fail: true }); look(o, 'not loaded');
  o = await week(); o.run('_pmActiveProject = null'); o.ctx._pmWeekSyncBill(); eq(o.text('pmw-status-badge'), 'No project');
  eq(seen.length, 9);
});
test('no such word in any question or message', async () => {
  const said = [];
  const take = (o) => { said.push(...o.state.asked, ...o.state.alerts, ...o.toasts.map((t) => t[0])); };
  // questions
  let o = await week({ answer: false }); o.add('labor', 'Masons', '5000');
  o.ctx.pmWeekShift(1); eq(o.state.asked.length, 1, 'leaving the day asks');
  o.ctx.innerWidth = 400; o.add('labor', 'Painters', '10');
  o.set('pm-week-amount', '9'); o.set('pm-week-details', 'x'); o.run('pmWeekEditEntry(_pmWeekEntries[0].id)'); eq(o.state.asked.length, 2, 'a half-typed cost asks');
  await o.ctx.pmWeekSave(); eq(o.state.asked.length, 3, 'saving with a half-typed cost asks');
  take(o);
  o = await week(); o.set('pm-week-amount', '9'); await o.ctx.pmWeekSave(); eq(o.state.alerts.length, 1); take(o);
  o = await week({ fail: true }); await o.ctx.pmWeekSave(); o.add('labor', 'A', '5'); eq([o.state.alerts.length, o.toasts.length], [1, 1]); take(o);
  o = await week(); o.run('_pmWeekLoadedFor = null'); o.add('labor', 'A', '5'); take(o);
  o = await week(); o.run('_pmWeekSaving = true'); o.add('labor', 'A', '5'); o.ctx.pmWeekShift(1); o.ctx.pmWsSwitchTo('c1'); eq(o.toasts.length, 3); take(o);
  // saves: new, a change, a failure, a photo that did not go up
  o = await week(); o.add('labor', 'Masons', '5000'); await o.ctx.pmWeekSave(); eq(o.toasts, [['Costs saved', false]]);
  o.add('labor', 'Painters', '10'); await o.ctx.pmWeekSave(); eq(o.toasts[1], ['Change saved', false]); take(o);
  o = await week(); o.add('labor', 'Masons', '5000'); o.ctx.db = { collection: () => { throw new Error('no net'); } }; await o.ctx.pmWeekSave();
  eq(o.toasts, [['The costs were not saved: no net', true]]); eq(o.look()[1], "Save the day's costs"); take(o);
  o = await week(); o.ctx.storage = { ref: () => ({ put: () => Promise.reject(new Error('x')) }) }; o.ctx.console = { ...console, warn() {} };
  o.add('labor', 'Masons', '5000'); o.run("_pmWeekEntries[0].receipts = [{ file: { name: 'a.jpg' }, url: '' }]");
  const p = o.ctx.pmWeekSave(); eq(o.text('pmd-send-text'), 'Saving photos…'); await p;
  has(o.toasts[0][0], 'Costs saved, but 1 photo did not upload.'); take(o);
  o = await week(); o.add('labor', 'Masons', '5000'); const q = o.ctx.pmWeekSave(); eq(o.text('pmd-send-text'), 'Saving…'); await q;
  ok(said.length >= 14, 'messages read: ' + said.length); said.forEach((s) => clean(s, 'message'));
});
test('a day marked paid that still carries a fee reads Saved, with its cost only', async () => {
  const old = xDay({ managementFee: 426, grandTotal: 3266, status: 'Paid' });
  const o = await week({ days: [old] });
  eq(o.look().slice(0, 2), ['Saved', 'Saved']); ok(o.look()[3], 'nothing to save');
  has(o.read(), 'Saved this month ₱2,840'); hasNot(o.read(), '3,266'); hasNot(o.el('pm-week-history').innerHTML, 'Paid');
  o.ctx.pmWeekViewBill('d1');
  const ro = words(o.el('pmw-readonly').innerHTML);
  has(ro, 'Costs for'); has(ro, 'Total for the day ₱2,840'); hasNot(ro, '426'); hasNot(ro, 'fee'); hasNot(ro, 'Paid'); has(ro, 'Print this day');
  eq(o.fake.writes(), []);
});
test('a branch never adds a fee, even when an old rate is still on the project', async () => {
  const o = await week({ over: { managementFeePct: 15 } }); o.add('labor', 'Masons', '1000');
  eq(o.text('pm-week-grand'), '₱1,000');
});
test('what is saved has the same fields and status as a client day, with no fee', async () => {
  const save = async (id) => { const o = await week({ id }); o.add('labor', 'Masons', '5000'); o.add('materials', 'Cement', '500'); await o.ctx.pmWeekSave(); return o.fake.writes()[0][2]; };
  const b = await save('x1'), c = await save('c1');
  eq(Object.keys(b), Object.keys(c)); eq(b.entries, c.entries);
  eq([b.status, b.directCostTotal, b.managementFee, b.grandTotal], ['Submitted', 5500, 0, 5500]);
  eq([c.status, c.directCostTotal, c.managementFee, c.grandTotal], ['Submitted', 5500, 825, 6325]);
});
test('a statement is a Cost statement for the branch owner, on paper and as a PDF', async () => {
  const o = await week({ days: [xDay()] });
  o.ctx.pmCatSOA('labor', '__all__');
  const doc = o.printed.pop();
  has(doc, 'COST STATEMENT'); has(doc, 'Branch owner'); has(doc, 'BRANCH OWNER'); has(doc, 'Los Churreros'); hasNot(doc, 'SOA-');
  clean(doc.replace(/<style[\s\S]*?<\/style>/g, '').replace(/\bD\.client\b|"client":/g, ''), 'the statement');   // D.client = a name in its script
  ['labor', 'materials', 'both'].forEach((t) => { const c = o.ctx._pmSOAPickCfg(t); clean(c.title + ' ' + c.desc + ' ' + c.aria, 'the picker'); });
  has(o.ctx._pmSOAPickCfg('labor').title, 'Labor cost statement');
});
test('opening a client job after a branch puts every client word back', async () => {
  const o = await week({ days: [xDay()] });
  o.open('c1'); await o.reload();
  const w = weekWords(HTML, o.els, false);
  ['Write down what you paid today, then send the bill to the client.', 'Bill for', 'Client pays', 'Past bills', 'Sent this month', 'in all bills', 'Bill so far:', "Management fee ( 15 %)", "press 'Send bill to client'"].forEach((s) => has(w, s));
  hasNot(w, 'Total for the day');
});

section('F. Project Management Reports');
// Fixed dates in one year, so the figures never move with the calendar.
const RPT_DAYS = (id) => ({
  c1: [{ id: 'c1a', weekEndingDate: '2026-03-10', labor: 60000, materials: 40000, combined: 5000, directCostTotal: 100000, managementFee: 15000, grandTotal: 115000, status: 'Paid',
    entries: [{ type: 'labor', details: 'Carpenters', amount: 60000, days: 3 }, { type: 'materials', details: 'Lumber', amount: 35000 }, { type: 'both', details: 'Tiles', amount: 5000 }] }],
  x1: [{ id: 'x1a', weekEndingDate: '2026-03-11', labor: 110038, materials: 79000, directCostTotal: 189038, managementFee: 28356, grandTotal: 217394, status: 'Paid',
    entries: [{ type: 'labor', details: 'Masons', amount: 110038, days: 5 }, { type: 'materials', details: 'Cement', amount: 79000 }] },
  { id: 'x1b', weekEndingDate: '2026-11-04', labor: 0, materials: 9629, directCostTotal: 9629, managementFee: 0, grandTotal: 9629, status: 'Submitted', entries: [{ type: 'materials', details: 'Permit papers', amount: 9629 }] },
  { id: 'x1c', weekEndingDate: '2025-11-04', labor: 700, materials: 0, directCostTotal: 700, managementFee: 0, grandTotal: 700, status: 'Submitted', entries: [{ type: 'labor', details: 'Old', amount: 700 }] }],
  x2: [{ id: 'x2a', weekEndingDate: '2026-03-12', labor: 1000, materials: 0, directCostTotal: 1000, managementFee: 0, grandTotal: 1000, status: 'Submitted', entries: [{ type: 'labor', details: 'Crew', amount: 1000 }] }],
}[id]);
const MCU = (over = {}) => CROSSROAD({ id: 'x2', clientName: 'DAC', projectName: 'MCU <1>', budget: 0, clientEmail: '', partnerEmail: '', ...over });
const PLAIN = () => CLIENT({ id: 'c1' });
async function reports({ projects = [CROSSROAD(), MCU(), PLAIN()], role = 'owner', pick = '', period = 'monthly', fail = [], year = 2026, days = {} } = {}) {
  const data = { constructionProjects: projects, paymentRequests: [...CROSSROAD_PAID(), ...CLIENT_PAID()] };
  ['c1', 'x1', 'x2'].forEach((id) => { data['constructionProjects/' + id + '/weeklyBills'] = days[id] || RPT_DAYS(id); });
  const o = office({ role, data });
  fail.forEach((id) => o.fake.fail('constructionProjects/' + id + '/weeklyBills'));
  o.charts = {}; o.ctx.Chart = class { constructor(c, cfg) { o.charts[c.id] = cfg; } destroy() {} };
  o.ctx.YearView = { year: () => year }; o.ctx.formatDate = (d) => d;
  o.shareAsked = []; const load = o.ctx.PMShare.load; o.ctx.PMShare.load = (ids) => { o.shareAsked.push(ids); return load(ids); };
  o.run('_pmProjects = ' + JSON.stringify(projects) + '; _pmRptState.period = ' + JSON.stringify(period) + '; _pmRptState.projectId = ' + JSON.stringify(pick));
  o.ctx.initPMReportsDashboard(); for (let i = 0; i < 12; i++) await tick();
  o.kpi = () => words(o.el('pmRptKpiRow').innerHTML); o.block = () => words(o.el('pmRptBranchBlock').innerHTML);
  o.hidden = (id) => o.el(id).style.display === 'none';
  o.print = () => { o.printed.splice(0); o.ctx.printPMReportsDashboard(); return words(o.printed[0] || ''); };
  return o;
}
const figures = (s) => (String(s).match(/[−+-]?₱[\d,.]+/g) || []);

test('All Projects: budget, spent, cash and sharing are the client job alone', async () => {
  const o = await reports(), alone = await reports({ projects: [PLAIN()] });
  eq(figures(o.kpi()), figures(alone.kpi())); ok(figures(alone.kpi()).length >= 9, 'figures compared: ' + figures(alone.kpi()).length);
  has(o.kpi(), '₱115,000'); hasNot(o.kpi(), '189,038'); has(o.kpi(), 'Client projects only'); hasNot(alone.kpi(), 'Client projects only');
  eq(o.shareAsked, [['c1']]); eq(o.fake.reads('paymentRequests').map((r) => r[2]), ['constructionProjectId==c1'], 'payments of a branch are not read');
  eq(o.charts.pmRptTrendChart.data, alone.charts.pmRptTrendChart.data); eq(o.charts.pmRptBvaChart.data, alone.charts.pmRptBvaChart.data); eq(o.charts.pmRptCategoryChart.data, alone.charts.pmRptCategoryChart.data);
  eq(o.text ? 0 : o.el('pmRptCompanySub').textContent, '1 client project · 2 company branches');
});
test('the Company branches block: one line each, no fee, and the total together', async () => {
  const o = await reports();
  eq(JSON.parse(o.run('JSON.stringify(_pmRptBranchModel())')), { total: 199667, rows: [{ id: 'x1', name: 'Crossroad', spent: 198667 }, { id: 'x2', name: 'MCU <1>', spent: 1000 }], together: 314667 });
  has(o.block(), 'Company branches'); has(o.block(), '₱199,667'); has(o.block(), 'Crossroad ₱198,667'); has(o.block(), 'Client projects and branches together ₱314,667');
  has(o.el('pmRptBranchBlock').innerHTML, 'MCU &lt;1&gt;');
});
test('the block follows the year and every "View by"', async () => {
  for (const period of ['weekly', 'monthly', 'quarterly', 'semi', 'annual']) eq((await reports({ period })).run('_pmRptBranchModel().total'), 199667, period);
  const o = await reports({ year: 2025 }); eq(o.run('_pmRptBranchModel().total'), 700); has(o.block(), '₱700');
  o.run("_pmRptState.year = 2026"); o.ctx.setPmRptPeriod('annual'); has(o.block(), '₱199,667');
});
test('the printed report: client figures as before, plus the branches', async () => {
  const p = (await reports()).print(), alone = (await reports({ projects: [PLAIN()] })).print();
  has(p, 'Client projects only'); has(p, 'Company branches'); has(p, 'Crossroad ₱198,667'); has(p, 'Client projects and branches together ₱314,667');
  eq(figures(p).filter((f) => !['₱198,667.00', '₱1,000.00', '₱199,667.00', '₱314,667.00'].includes(f)), figures(alone));
});
test('one branch picked: its costs, trend and lists, and nothing about money from a client', async () => {
  const o = await reports({ pick: 'x1' });
  has(o.kpi(), 'Total Cost'); has(o.kpi(), '₱198,667'); has(o.kpi(), '₱110,038'); has(o.kpi(), '₱88,629');
  const page = o.kpi() + ' ' + o.print() + ' ' + ['pmRptScopeChip', 'pmRptCompanySub', 'pmRptTrendSubtitle', 'pmRptCatSub'].map((i) => o.el(i).textContent).join(' ') + ' ' + ['pmRptTrendTip', 'pmRptCatTip'].map((i) => o.el(i).attrs['data-tip']).join(' ');
  for (const bad of ['budget', 'cash', 'warranty', 'sharing', 'client', 'mgmt', 'management fee', 'utilized', '100,000', '28,356', '217,394', 'paid']) hasNot(page.toLowerCase(), bad);
  eq([o.hidden('pmRptBvaCard'), o.charts.pmRptBvaChart, o.block()], [true, undefined, '']);
  eq(o.charts.pmRptCategoryChart.data.labels, ['Labor', 'Materials']);
  eq([o.fake.reads('paymentRequests').length, o.shareAsked.length], [0, 0]);
  has(words(o.el('pmRptExpDetailTbody').innerHTML), 'Permit papers'); has(words(o.el('pmRptLaborDetailTbody').innerHTML), 'Masons');
  eq(o.el('pmRptCompanySub').textContent, 'Company branch');
  o.el('pmRptProjectSel').value = ''; o.ctx.onPmRptProjectChange(); for (let i = 0; i < 12; i++) await tick();
  eq(o.hidden('pmRptBvaCard'), false, 'back to All Projects'); has(o.kpi(), 'Project Budget'); has(o.el('pmRptCatTip').attrs['data-tip'], 'Management Fee');
});
test('the picker lists branches under their own heading', async () => {
  const html = (await reports({ pick: 'c1' })).el('pmRptProjectSel').innerHTML;
  ok(html.indexOf('Sample House') < html.indexOf('<optgroup label="Company branches">') && html.indexOf('<optgroup label="Company branches">') < html.indexOf('Crossroad'), html);
  has(html, 'MCU &lt;1&gt;'); has(html, '<option value="c1" selected>');
  hasNot((await reports({ projects: [PLAIN()] })).el('pmRptProjectSel').innerHTML, 'optgroup');
});
test('only branches exist: the block shows, never "No Projects Yet"', async () => {
  const o = await reports({ projects: [CROSSROAD(), MCU()] });
  eq([o.el('pmRptEmptyState').style.display, o.el('pmRptContent').style.display], ['none', 'block']);
  has(o.block(), 'Crossroad ₱198,667'); hasNot(o.block(), 'together');
  eq([o.hidden('pmRptKpiRow'), o.hidden('pmRptBvaCard'), o.hidden('pmRptTrendCard'), o.hidden('pmRptCatCard')], [true, true, true, true]);
  const p = o.print(); has(p, 'Crossroad ₱198,667'); hasNot(p, 'Budget'); hasNot(p, 'Cash Receipt'); eq(o.state.alerts, []);
  const none = await reports({ projects: [] }); eq(none.el('pmRptEmptyState').style.display, 'flex');
});
test('costs of a branch that could not be read: it says so, never ₱0, and the client figures stay', async () => {
  let o = await reports({ fail: ['x1'] });
  has(o.block(), 'could not be loaded'); hasNot(o.block(), '₱'); has(o.kpi(), '₱115,000'); has(o.kpi(), 'Sharing Balance'); has(o.print(), 'could not be loaded');
  o = await reports({ fail: ['c1'] }); has(o.block(), '₱199,667'); hasNot(o.block(), 'together');
  o = await reports({ fail: ['x1'], pick: 'x1' }); has(o.kpi(), 'could not be loaded'); hasNot(o.kpi(), '₱'); o.print(); eq([o.printed.length, o.state.alerts.length], [0, 1]);
});
test('staff see no figure of a branch', async () => {
  let o = await reports({ role: 'staff' }); hasNot(o.block(), '₱'); ok(o.hidden('pmRptBranchBlock')); o.print(); eq(o.printed.length, 0);
  o = await reports({ role: 'staff', pick: 'x1' }); ok(o.hidden('pmRptKpiRow'));
});
test('no branch: the page and the print are as before', async () => {
  const o = await reports({ projects: [PLAIN()] });
  eq([o.block(), o.run('_pmRptBranchModel()'), o.el('pmRptCompanySub').textContent, o.hidden('pmRptBvaCard')], ['', null, '1 project', false]);
  hasNot(o.print(), 'branch');
});

section('G. Profit Sharing, closing, the Warranty Fund and the pick-lists');
const run = (o, f) => vm.runInContext(read(f), o.ctx, { filename: f });
const DONE = (p) => ({ ...p, status: 'completed', terminatedAt: new Date(Date.now() - 3 * 864e5).toISOString() });

test('Profit Sharing: a branch is in neither tab, is not read, and is never "Not linked to a company"', async () => {
  const o = office({ data: seed([DONE(CROSSROAD()), CROSSROAD({ id: 'x3', projectName: 'Open branch' }), DONE(CLIENT())]) });
  o.ctx.PMShare.load = async () => ({ can_edit: true, projects: ['x1', 'x3', 'c1'].map((id) => ({ project_id: id, partner_pct: 50, is_default: true, version: 1 })), history: [], items: [] });
  const reserves = []; o.ctx.WF = { reserveFor: async (ids) => { reserves.push(ids); return { c1: { status: 'active', retentionPct: 5, contributedAmount: 5000, totalPaid: 200000, directCost: 100000 } }; } };
  run(o, 'js/pm-sharing-dashboard.js'); await o.ctx.PMShareDash.load();
  const S = o.ctx.PMShareDash._state;
  eq([S.error, S.all.map((r) => r.id), S.results.map((r) => r.id), S.data.unmappedCompleted], [null, ['c1'], ['c1'], 0]);
  eq([reserves, o.fake.reads('constructionProjects/x1/weeklyBills').length, o.fake.reads('paymentRequests').map((r) => r[2])], [[['c1']], 0, ['constructionProjectId==c1']]);
  // not linked to a company: a finished client job is counted, a finished branch is not
  o.ctx.PMShare.load = async () => ({ can_edit: true, projects: [], history: [], items: [] }); await o.ctx.PMShareDash.load();
  eq(S.data.unmappedCompleted, 1);
});
test('a saved group that holds a branch says one project is no longer in the list', async () => {
  const o = office({ data: seed([DONE(CROSSROAD()), DONE(CLIENT())]) });
  o.ctx.sbClient = { rpc: async (n) => ({ data: n === 'pm_sg_list' ? [{ id: 'g1', name: 'North', project_ids: ['c1', 'x1'], version: 1 }] : null, error: null }) };
  o.ctx.DacsReceipts = { newId: () => 'n' };
  o.ctx.PMShare.load = async () => ({ can_edit: true, projects: ['x1', 'c1'].map((id) => ({ project_id: id, partner_pct: 50, is_default: true, version: 1 })), history: [], items: [] });
  run(o, 'js/pm-sharing-dashboard.js'); run(o, 'js/pm-sharing-groups.js');
  await o.ctx.PMShareDash.load(); o.ctx.PMShareDash.showTab('groups'); for (let i = 0; i < 6; i++) await tick();
  o.ctx.PMShareGroups.openGroup('g1');
  has(words(o.el('psgBody').innerHTML), '1 project in this group is no longer in the list.'); hasNot(o.el('psgBody').innerHTML, 'Crossroad');
});

// Closing: the real screen, with the invoice, warranty and message parts recorded.
async function closing(mode, projects, pick) {
  const o = office({ data: seed(projects, { constructionClientUsers: [{ id: 'u-one', email: 'one@x.test' }, { id: 'u-vin', email: 'vincent@x.test' }] }) });
  o.ctx.auth = { currentUser: { uid: 'u1', email: 'owner@x.test' } };
  o.calls = []; o.ctx.invGenerateFromCloseout = async (r) => { o.calls.push(['invoice', r.remainingBalance]); return 'inv1'; };
  o.ctx.wfRecordCloseout = async (r) => { o.calls.push(['warranty', r.totalPaid, r.directCost]); };
  run(o, 'js/termination-requests.js');
  o.ctx.trOpenCloseout(mode); for (let i = 0; i < 4; i++) await tick();
  o.card = () => words(o.el('tr-terminate-card').innerHTML);
  o.list = o.card();
  if (pick) await o.ctx.trPickProject(pick);
  return o;
}
test('closing a branch: the card shows its cost and nothing to collect', async () => {
  for (const mode of ['complete', 'terminate']) {
    const o = await closing(mode, [CROSSROAD(), CLIENT()], 'x1'), t = o.card();
    has(o.list, 'Company branch'); hasNot(o.list, '100,000');
    has(t, 'Close this branch. No final bill.'); has(t, 'Total cost ₱198,667.00'); has(t, 'Site overhead ₱9,629.00');
    for (const no of ['collect', 'client', 'paid', 'invoice', 'retention', 'budget', 'management fee', 'balance', 'refund', '100,000', 'one@x.test']) hasNot(t.toLowerCase(), no);
  }
});
test('closing the frozen Crossroad: one entry with its cost, nothing owed, no invoice, no reserve, no message', async () => {
  for (const [mode, status] of [['complete', 'completed'], ['terminate', 'terminated']]) {
    const bills = CROSSROAD_BILLS(); Object.assign(bills[1], { managementFee: 1444.35, grandTotal: 11073.35, status: 'Paid' });   // a fee left from before
    const o = await closing(mode, [CROSSROAD({ clientUid: 'u-one' }), CLIENT()], null); o.fake.store.set('constructionProjects/x1/weeklyBills', bills);
    await o.ctx.trPickProject('x1'); await o.ctx.trConfirmCloseout();
    const w = o.fake.writes();
    eq(w.map((x) => x[0] + ' ' + x[1]), ['add terminationRequests', 'update constructionProjects/x1'], mode);
    const r = w[0][2];
    eq([r.outcome, r.projectId, r.clientName, r.clientUid, r.clientEmail], [status, 'x1', 'Los Churreros', null, '']);
    eq([r.directCost, r.grandTotal, r.managementFee, r.totalPaid, r.remainingBalance], [198667, 198667, 0, 0, 0]);
    eq([w[1][2].status, w[1][2].terminatedAt, w[1][2].terminatedBy], [status, 'TS', 'owner@x.test']);
    eq(o.calls, []); eq(o.fake.reads('constructionClientUsers').length, 0, 'no client account lookup');
    eq(o.state.alerts, ['Branch ' + status + '. No final bill.']);
  }
});
test('a branch with every email blank still closes', async () => {
  const o = await closing('complete', [CROSSROAD({ clientEmail: '', partnerEmail: '' })], 'x1'); await o.ctx.trConfirmCloseout();
  eq([o.fake.rows('constructionProjects')[0].status, o.fake.writes()[0][2].clientUid], ['completed', null]);
});
test('a client job closes exactly as before: invoice, reserve and message', async () => {
  const o = await closing('complete', [CROSSROAD(), CLIENT({ budget: 90000 })], null); o.fake.store.set('paymentRequests', [{ id: 'p', constructionProjectId: 'c1', status: 'verified', amountPaid: 110000 }]);
  await o.ctx.trPickProject('c1');
  has(o.card(), 'Ready to close out this project?'); has(o.card(), 'Still to collect ₱5,000.00'); has(o.card(), 'Agreed budget ₱90,000.00'); has(o.card(), 'Management fee');
  await o.ctx.trConfirmCloseout();
  eq(o.calls, [['invoice', 5000], ['warranty', 110000, 100000]]);
  const w = o.fake.writes(); eq(w.map((x) => x[1]), ['terminationRequests', 'constructionProjects/c1', 'notifications/u-vin/items']);
  eq([w[0][2].clientUid, w[0][2].remainingBalance], ['u-vin', 5000]);
});
test('closing: going back and picking another job never leaves the first one\'s figures on it', async () => {
  const o = await closing('complete', [CROSSROAD(), CLIENT()], null);
  const db = o.ctx.db; let answer; const wait = new Promise((r) => { answer = r; });   // the branch's payments answer late
  o.ctx.db = { collection: (n) => (n !== 'paymentRequests' ? db.collection(n) : { where: () => ({ get: () => wait.then(() => ({ docs: [] })) }) }) };
  const slow = o.ctx.trPickProject('x1'); o.ctx.trBackToPicker(); o.ctx.db = db;
  await o.ctx.trPickProject('c1'); answer(); await slow;
  has(o.card(), 'Vincent Cruz'); hasNot(o.card(), '198,667'); await o.ctx.trConfirmCloseout();
  eq([o.fake.writes()[0][2].projectId, o.fake.writes()[0][2].directCost], ['c1', 100000]);
});
test('Warranty Fund, Check for new: a completed branch is not offered or counted', async () => {
  const wf = async (projects) => {
    const o = office({ data: seed(projects) });
    o.ctx.currentDataUserId = 'u1'; o.ctx.auth = { currentUser: { uid: 'u1', email: 'owner@x.test' } };
    o.valued = []; o.ctx.trComputeCloseout = async (id) => { o.valued.push(id); return { totalPaid: 200000, directCost: 100000 }; };
    run(o, 'js/warranty-fund.js'); await o.ctx.wfSyncCompleted(); return o;
  };
  let o = await wf([DONE(CROSSROAD()), DONE(CLIENT())]);
  eq(o.valued, ['c1']); has(o.state.asked[0], '1 completed project is missing');
  eq(o.fake.writes().filter((w) => /warranty/i.test(w[1])).map((w) => w[2].projectId), ['c1']);
  o = await wf([DONE(CROSSROAD()), CLIENT()]); eq([o.valued, o.state.asked, o.fake.writes()], [[], [], []]);
});
test('the labor invoice picker leaves branches out, and an old invoice keeps its project', async () => {
  const o = office(); const box = []; o.ctx.document.createElement = () => { const e = o.el('made' + box.length); box.push(e); return e; };
  run(o, 'js/labor-invoice-module.js'); o.ctx.initLaborInvoiceModule(); for (let i = 0; i < 8; i++) await tick();
  const picker = () => { const all = [...o.els.values()].map((e) => String(e.innerHTML)).find((h) => h.includes('id="labInvProjectSelect"')); ok(all, 'the form was drawn'); return /<select id="labInvProjectSelect"[\s\S]*?<\/select>/.exec(all)[0]; };
  await o.ctx.labInvShowForm(null); has(picker(), 'value="c1"'); hasNot(picker(), 'value="x1"');
  await o.ctx._labInvPreFill(CROSSROAD(), { id: 'b', grandTotal: 1 }); has(picker(), 'value="x1" selected');
});
test('a new client account cannot be linked to a branch; the list of a person\'s projects stays whole', async () => {
  const o = office(); const made = [];
  o.ctx.document.createElement = () => { const e = { value: '', textContent: '' }; made.push(e); return e; };
  run(o, 'js/user-navigator.js'); await o.ctx.caOpenCreateModal();
  eq(made.map((e) => e.value), ['c1']);
});

section('H. The partner and client portals');
const { loadPortal } = require('./helpers/client-portal.js');
const MONEY_WORDS = ['project contract', 'cash receipt', 'of budget', 'budget', 'cost variance', 'overdue', 'paid', 'submitted', 'billing', 'client', 'statement of account', 'statements of account', '100,000'];
const noMoneyWords = (t, where) => { const low = t.toLowerCase(); for (const no of MONEY_WORDS) ok(!low.includes(no), where + ': "' + no + '" in ' + t.slice(Math.max(0, low.indexOf(no) - 60), low.indexOf(no) + 60)); ok(!/\bdue\b/i.test(t), where + ': due'); };
const portal = async (mode, projects = [CROSSROAD({ clientEmail: '' })], id) => {
  const p = loadPortal({ mode, data: seed(projects) });
  await p.signIn(); if (id) await p.open(id);
  p.html = (x) => p.el(x).innerHTML; p.words = (x) => words(p.html(x));
  return p;
};
test('client portal: a branch is not listed, so an account with one other job opens it at once', async () => {
  const p = await portal('client', [CROSSROAD(), CLIENT({ clientEmail: 'one@x.test' })]);
  eq([p.run('cmProjects.map(p => p.id)'), p.run('cmProjectData.id')], [['c1'], 'c1']);
  eq(p.fake.reads('constructionProjects/x1/weeklyBills').length, 0);
});
test('client portal: the older whole-list search does not bring a branch back', async () => {
  const p = await portal('client', [CROSSROAD({ clientEmail: 'One@X.test' }), CLIENT({ clientEmail: 'ONE@x.test' })]);
  eq(p.run('cmProjects.map(p => p.id)'), ['c1']);
  const only = await portal('client', [CROSSROAD()]);
  eq([only.run('cmProjects.length'), only.run('cmProjectData')], [0, null]);
});
test('partner portal: the picker shows a branch with its tag and no budget', async () => {
  const p = await portal('partner', [CROSSROAD(), CLIENT()]);
  eq(p.run('cmProjects.map(p => p.id).sort()'), ['c1', 'x1']);
  const card = (id) => words(p.ctx.cmRenderPickerCard(p.run('cmProjects.find(p => p.id === "' + id + '")')));
  has(card('x1'), 'Crossroad'); has(card('x1'), 'Company branch'); hasNot(card('x1'), '₱'); hasNot(card('x1'), 'Budget');
  has(card('c1'), 'Project Budget ₱500,000.00'); hasNot(card('c1'), 'Company branch');
});
test('partner portal, frozen Crossroad: the overview shows its cost and no contract, cash or budget', async () => {
  const p = await portal('partner'); p.ctx.cmRenderOverview();
  const t = p.words('kpi-project-folder');
  for (const yes of ['Company branch', 'Total cost ₱198,667.00', 'Labor ₱110,038.00', 'Materials ₱79,000.00', 'Overhead ₱9,629.00', 'Recent entries']) has(t, yes);
  noMoneyWords(t, 'overview');
  for (const r of ['all', 'latest', 'month']) { p.el('cm-ov-range').value = r; p.ctx.cmOvApplyRange(); }
  eq([p.el('cm-ov-direct-bpct').textContent, p.el('cm-ov-labor-bpct').textContent], ['', '']);
  p.el('cm-ov-range').value = 'all'; p.ctx.cmOvApplyRange(); eq([p.el('cm-ov-overhead').textContent, p.el('cm-ov-overhead-cnt').textContent], ['₱9,629.00', '1 entry']);
});
test('partner portal: a branch\'s weeks show costs, overhead included, with no status', async () => {
  const p = await portal('partner'); p.run('cmWeeklyBills.forEach((b, i) => { b.weekEndingDate = i ? "2026-12-14" : "2026-12-16"; b.status = ["Paid", "Overdue"][i]; })');
  p.ctx.cmRenderWeekly(); const t = p.words('section-weekly-billing');
  for (const yes of ['Weekly cost statements', 'Direct total ₱198,667.00', 'Overhead ₱9,629.00', 'Recorded daily', 'Generate']) has(t, yes);
  noMoneyWords(t, 'weeks'); hasNot(t, 'Status');
  p.ctx.cmWeekSOA(p.run('cmWeekGroups()[0].key')); const raw = p.printed.pop(), paper = words(raw);
  for (const yes of ['COST STATEMENT', 'Branch owner Los Churreros', 'COST-WK-', 'Overhead · Permit 9,629', 'Total (PHP) 198,667']) has(paper, yes);
  noMoneyWords(paper, 'paper');
  const script = /var D = [\s\S]*?<\/script>/.exec(raw)[0];
  has(script, '"COST STATEMENT"'); has(script, '"BRANCH OWNER"'); hasNot(script, 'STATEMENT OF ACCOUNT'); hasNot(script, '"CLIENT"'); hasNot(script, 'client portal');
});
test('partner portal: a branch with no costs yet says so', async () => {
  const p = await portal('partner'); p.run('cmWeeklyBills = []'); p.ctx.cmRenderWeekly(); p.ctx.cmRenderOverview();
  has(p.words('section-weekly-billing'), 'No costs recorded yet'); noMoneyWords(p.words('section-weekly-billing'), 'empty weeks'); has(p.words('kpi-project-folder'), 'Total cost ₱0.00');
});
test('partner portal: the KPI cards leave out every budget figure for a branch', async () => {
  const p = await portal('partner'); eq([p.ctx.cmBudget(), p.ctx.cmBudget({ budget: '5' })], [0, 5]);
  p.ctx.cmRenderFinancialKPIs(); p.ctx.cmRenderKPIPerformance(); p.ctx.populateBilling();
  for (const id of ['pf-kpi-grid', 'kpi-perf-grid', 'kpi-perf-alerts']) noMoneyWords(p.words(id), id);
  has(p.words('pf-kpi-grid'), 'Overall Project Expenses'); has(p.words('kpi-perf-grid'), 'Project Completion Rate'); eq(p.el('bsum-total').textContent, '₱0.00');
});
test('an agreement paper never prints a branch\'s budget as a contract value; a client job\'s still does', async () => {
  const p = await portal('partner', [CROSSROAD(), CLIENT()]);
  const labels = (fn, pr) => p.ctx[fn]('A', pr, '').parties.map((x) => x.label);
  for (const fn of ['dacsPartnerAgreementDoc', 'dacsClientAgreementDoc']) { ok(!labels(fn, CROSSROAD()).includes('Contract Value'), fn); ok(labels(fn, CLIENT()).includes('Contract Value'), fn); }
});
test('both portal pages load the branch helper before the portal file', () => {
  for (const f of ['Client Management.html', 'Dacs Partnership.html']) { const h = read(f), a = h.indexOf('src="js/company-branch.js'), b = h.indexOf('src="js/client-management-app.js'); ok(a > 0 && a < b, f); }
});

section('I. The nightly phone alert (cloudflare-worker-notify/worker.js)');
// The real worker with a pretend database; the push itself fails here, and the worker still names what it was sending.
async function nightly({ branch, row = true } = {}) {
  const os = require('os'), { pathToFileURL } = require('url');
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dacs-branch-')), 'worker.mjs');
  fs.writeFileSync(tmp, read('cloudflare-worker-notify/worker.js'));
  const worker = (await import(pathToFileURL(tmp).href)).default, real = globalThis.fetch;
  const today = new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 10);   // the worker's own Manila day
  const job = { client_name: 'Los Churreros', project_name: 'Crossroad', budget: 100000, ...(branch === undefined ? {} : { is_branch: branch }) };
  const answers = {
    push_subscriptions: ['admin', 'partner'].map((audience) => ({ id: audience, project_id: 'x1', audience, page: '/Dacs Partnership.html' })),
    construction_projects: [job], weekly_bills: [{ week_ending_date: '2026-12-01', direct_cost_total: 189038 }, { week_ending_date: today, direct_cost_total: 9629 }],
    payment_requests: [{ status: 'verified', amount_paid: 100000 }], milestones: [{ data: { status: 'completed', percentage: 40 } }],
    revolving_fund_requests: [{ amount: 5000, week_start: '2026-11-29' }] };
  globalThis.fetch = async (url) => {
    const table = String(url).split('/rest/v1/')[1].split('?')[0];
    return table === 'construction_projects' && !row ? { ok: false, status: 400 } : { ok: true, status: 200, json: async () => answers[table] };
  };
  try {
    const res = await worker.fetch({ url: 'https://w.test/run?key=k&debug=1' }, { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE: 's', TRIGGER_KEY: 'k' });
    const out = await res.json(), titles = (a) => out.sends.filter((s) => s.audience === a).map((s) => s.metric.replace(/[^A-Za-z' ]/g, '').trim());
    return { office: titles('admin'), partner: titles('partner'), last: out.messages };
  } finally { globalThis.fetch = real; }
}
test('a branch: the office and the partner get direct cost, progress and today\'s expenses only', async () => {
  const n = await nightly({ branch: true });
  eq([n.office, n.partner], [['Progress', 'Direct cost', "Today's expenses"], ['Direct cost', 'Progress', "Today's expenses"]]);
  eq(n.last.map((m) => m.body), ['Los Churreros · ₱198,667', 'Los Churreros · 40%', 'Los Churreros · ₱9,629']);
});
test('a client job gets the five and the four of before; so does one whose kind or whole row cannot be read', async () => {
  const five = ['Remaining cash receipt', 'Progress', 'Direct cost', "Today's expenses", 'Revolving balance'], four = ['Direct cost', 'Remaining cash receipt', 'Progress', "Today's expenses"];
  for (const how of [{ branch: false }, {}, { row: false }]) { const n = await nightly(how); eq([n.office, n.partner], [five, four], JSON.stringify(how)); }
});

section('J. Fences');
const code = (f) => read(f).replace(/^\s*(\/\/|\*|\/\*).*$/gm, '').replace(/\s\/\/ .*$/gm, '');
test('the money files know nothing of branches: a branch\'s cost stays an ordinary project cost', () => {
  for (const f of ['js/expenses-module.js', 'js/overhead-module.js', 'js/portal-app.compiled.js', 'js/pm-sharing.js']) ok(!/isBranch|is_branch|CompanyBranch/.test(read(f)), f);
});
test('only js/company-branch.js answers "is this a branch?"', () => {
  const asks = fs.readdirSync(path.join(ROOT, 'js')).filter((f) => f.endsWith('.js') && /\.isBranch\b(?!\s*=[^=])/.test(code('js/' + f)));
  eq(asks, ['company-branch.js']);
});
test('every page that uses the helper loads it first', () => {
  const users = fs.readdirSync(path.join(ROOT, 'js')).filter((f) => f.endsWith('.js') && f !== 'company-branch.js' && f !== 'print-utils.js' && /CompanyBranch\./.test(code('js/' + f)));
  ok(users.length >= 7, users.join());
  for (const page of fs.readdirSync(ROOT, { withFileTypes: true }).filter((d) => d.isFile() && d.name.endsWith('.html')).map((d) => d.name)) {
    const h = read(page), at = (f) => h.search(new RegExp('<script[^>]+src="js/' + f.replace(/[.]/g, '\\.') + '[?"]'));
    for (const f of users) if (at(f) >= 0) ok(at('company-branch.js') >= 0 && at('company-branch.js') < at(f), page + ' · ' + f);
  }
});

section('K. Papers, totals and old requests (found by the final review)');
// A progress report's sheet and PDF, from the real js/pm-report-print.js.
async function reportPapers(id) {
  const o = workspace(); o.open(id); o.ctx.pmRpNew(); run(o, 'js/pm-report-print.js');
  o.ctx.location.href = 'http://test/admin.html'; const doc = o.run('_pmRpDoc'); o.printed.splice(0); o.ctx.pmRpPrintSheet(doc);
  const said = [], pdf = new Proxy({}, { get: (_, k) => k === 'internal' ? { pageSize: { getWidth: () => 210, getHeight: () => 297 } } : k === 'lastAutoTable' ? { finalY: 40 }
    : k === 'text' ? (t) => { said.push(String(t)); return pdf; } : k === 'autoTable' ? (a) => { said.push(JSON.stringify(a.body || [])); return pdf; } : k === 'splitTextToSize' ? (t) => [t] : () => pdf });
  o.ctx.jspdf = { jsPDF: function () { return pdf; } };
  await o.ctx.pmRpExportPDF(doc);
  return { sheet: words(o.printed[0]), pdf: said.join(' | '), alerts: o.state.alerts };
}
test('a branch\'s progress report, on paper and as PDF, says Branch owner and never Client', async () => {
  const b = await reportPapers('x1');
  has(b.sheet, 'Branch owner Los Churreros'); has(b.sheet, 'Conforme — Branch owner'); ok(!/client/i.test(b.sheet), b.sheet);
  has(b.pdf, 'BRANCH OWNER'); has(b.pdf, 'Conforme — Branch owner'); ok(!/client/i.test(b.pdf), b.pdf); eq(b.alerts, []);
  const c = await reportPapers('c1');
  has(c.sheet, 'Client Vincent Cruz'); has(c.sheet, 'Conforme — Client'); has(c.pdf, '["CLIENT","Vincent Cruz"'); has(c.pdf, 'Conforme — Client');
});

// Days "View by" used to lose: Sundays, the first and last days of a year, and a day saved as totals only.
const ODD_DAYS = (y) => [
  { id: 'o1', weekEndingDate: y + '-01-01', labor: 30, materials: 0, directCostTotal: 30, entries: [{ type: 'labor', amount: 30 }] },
  { id: 'o2', weekEndingDate: y + '-01-03', labor: 7, materials: 0, directCostTotal: 7, entries: [{ type: 'labor', amount: 7 }] },
  { id: 'o3', weekEndingDate: y + '-12-31', labor: 70, materials: 0, directCostTotal: 70, entries: [{ type: 'labor', amount: 70 }] },
  ...[0, 1, 2, 3, 4, 5, 6].map((n) => ({ id: 'w' + n, weekEndingDate: y + '-03-' + (14 + n), labor: 100, materials: 0, directCostTotal: 100, entries: [{ type: 'labor', amount: 100 }] })),
  { id: 'o4', weekEndingDate: y + '-05-05', labor: 5000, materials: 2000, directCostTotal: 8000, managementFee: 1200, grandTotal: 9200 },
];
const VIEWS = ['weekly', 'monthly', 'quarterly', 'semi', 'annual'];
test('a branch costs the same in every view, and the same as on its card', async () => {
  for (const year of [2025, 2026, 2027, 2028]) for (const period of VIEWS) {
    const days = { x1: ODD_DAYS(year) }, at = year + ' ' + period;
    const all = await reports({ year, period, days }), one = await reports({ year, period, days, pick: 'x1' });
    eq(all.ctx.PMShare.directCost(ODD_DAYS(year)), 8807, at);
    eq(all.run('_pmRptBranchModel().rows.find(r => r.id === "x1").spent'), 8807, at + ', the block');
    has(one.kpi(), 'Total Cost ₱8,807'); has(one.kpi(), 'Labor'); has(one.kpi(), '₱5,807');
    eq(one.charts.pmRptTrendChart.data.datasets.flatMap((d) => d.data).reduce((s, v) => s + Number(v), 0), 8807, at + ', the chart');
    has(one.print(), '₱8,807');
  }
});
test('a client project counts every day in the Weekly view too: Sundays, 31 December and the first days of January', async () => {
  for (const year of [2025, 2026, 2027, 2028]) for (const period of VIEWS) {
    const days = { c1: ODD_DAYS(year).slice(0, -1).map((b) => ({ ...b, managementFee: 1 })) }, at = year + ' ' + period;
    for (const pick of ['', 'c1']) {
      const o = await reports({ projects: [PLAIN()], year, period, days, pick });
      has(o.kpi(), 'Total Spent ₱817'); has(o.kpi(), 'Management Fee'); has(o.print(), '₱817');
      eq(o.charts.pmRptTrendChart.data.datasets.flatMap((d) => d.data).reduce((s, v) => s + Number(v), 0), 807, at + ', the chart');
    }
  }
});
test('Weekly: each day is in one week, Monday to Sunday, and the first days of January 2027 have a row', async () => {
  const rows = async (year, ...dates) => (await reports({ projects: [PLAIN()], year, period: 'weekly', days: { c1: dates.map((d, i) => ({ id: 'd' + i, weekEndingDate: d, labor: 10 ** i, directCostTotal: 10 ** i, entries: [{ type: 'labor', amount: 10 ** i }] })) } }))
    .run('JSON.stringify(_pmRptComputePeriodGroups("weekly", _pmRptState.year, _pmRptState.projects, _pmRptState.bills).filter(g => g.totalSpent).map(g => [g.label, g.totalSpent]))');
  eq(await rows(2026, '2026-03-09', '2026-03-15', '2026-03-16'), '[["Wk 11 · Mar 9",11],["Wk 12 · Mar 16",100]]');
  eq(await rows(2027, '2027-01-01', '2027-01-03', '2027-01-04', '2026-12-31'), '[["Wk 53 · Jan 1",11],["Wk 1 · Jan 4",100]]');
  eq(await rows(2026, '2026-12-28', '2026-12-31', '2027-01-01'), '[["Wk 53 · Dec 28",11]]');
});
test('"Client projects and branches together" does not move with "View by"', async () => {
  const days = { x1: ODD_DAYS(2026), c1: [...RPT_DAYS('c1'), { id: 'cs', weekEndingDate: '2026-03-15', labor: 500, directCostTotal: 500, managementFee: 0, entries: [{ type: 'labor', amount: 500 }] }] };
  const seen = []; for (const period of VIEWS) seen.push((await reports({ period, days })).run('_pmRptBranchModel().together'));
  eq(seen, VIEWS.map(() => 8807 + 1000 + 115500));
});
test('picking a branch while All Projects is still loading never shows a client\'s money as its cost', async () => {
  const o = await reports(), db = o.ctx.db; let answer; const wait = new Promise((r) => { answer = r; });
  o.ctx.db = { ...db, collection: (n) => (n !== 'paymentRequests' ? db.collection(n) : { where: () => ({ get: () => wait.then(() => ({ docs: [] })) }) }) };
  const first = o.ctx.loadPMRptData();
  o.run("_pmRptState.projectId = 'x1'"); await o.ctx.loadPMRptData();
  has(o.kpi(), 'Total Cost ₱198,667'); answer(); await first;
  has(o.kpi(), 'Total Cost ₱198,667'); hasNot(o.kpi(), '115,000'); eq(o.run('[...new Set(_pmRptState.bills.map(b => b.projectId))].join()'), 'x1');
});
test('changing "View by" or exporting before a branch has loaded waits for it', async () => {
  const o = await reports(), db = o.ctx.db; let answer; const wait = new Promise((r) => { answer = r; });
  const slow = (ref) => ({ ...ref, collection: (sub) => { const q = ref.collection(sub); return sub !== 'weeklyBills' ? q : { ...q, get: () => wait.then(q.get) }; } });
  o.ctx.db = { ...db, collection: (n) => { const c = db.collection(n); return n !== 'constructionProjects' ? c : { ...c, doc: (id) => slow(c.doc(id)) }; } };
  o.run("_pmRptState.projectId = 'x1'"); const load = o.ctx.loadPMRptData();
  o.ctx.setPmRptPeriod('annual'); hasNot(o.kpi(), 'Total Cost ₱115,000'); o.print(); eq([o.printed.length, o.state.alerts.length], [0, 1]);
  answer(); await load; has(o.kpi(), 'Total Cost ₱198,667'); has(o.print(), '₱198,667');
});

// Project Closeout: the list and the details of what was closed, and a client's old request.
async function closed(request, projects) {
  const o = office({ data: seed(projects, { terminationRequests: [request] }) });
  o.ctx.auth = { currentUser: { uid: 'u1', email: 'owner@x.test' } }; o.calls = []; o.ctx.invGenerateFromCloseout = async (r) => { o.calls.push(['invoice', r.remainingBalance]); return 'inv1'; };
  run(o, 'js/termination-requests.js'); o.ctx.initTerminationRequests(); for (let i = 0; i < 6; i++) await tick();
  o.row = () => words(o.el('tr-tbody').innerHTML); o.detail = () => words(o.el('tr-detail-body').innerHTML);
  return o;
}
const REQ = (over = {}) => ({ id: 'q1', projectId: 'x1', projectName: 'Crossroad', clientName: 'Los Churreros', clientEmail: '', clientUid: null, status: 'approved', outcome: 'completed', initiatedBy: 'admin', requestedAt: new Date().toISOString(),
  totalLabor: 110038, totalMaterials: 79000, directCost: 198667, managementFee: 0, grandTotal: 198667, totalPaid: 0, remainingBalance: 0, ...over });
test('a closed branch reads as a branch in the list and its details: its cost, no ₱0 to collect', async () => {
  let o = await closed(REQ(), [DONE(CROSSROAD()), CLIENT()]);
  has(o.row(), 'Company branch'); has(o.row(), '₱198,667.00'); hasNot(o.row(), '₱0.00');
  o.ctx.trView('q1');
  has(o.detail(), 'Branch owner Los Churreros'); has(o.detail(), 'Total Cost ₱198,667.00'); has(o.detail(), 'Site Overhead &amp; Other ₱9,629.00');
  for (const no of ['Client', 'Management Fee', 'Already Paid', 'Balance', 'Grand Total', '₱0.00']) hasNot(o.detail(), no);
  const c = REQ({ projectId: 'c1', projectName: 'Sample House', clientName: 'Vincent Cruz', clientEmail: 'vincent@x.test', managementFee: 15000, totalPaid: 100000, remainingBalance: 15000 });
  o = await closed(c, [DONE(CROSSROAD()), DONE(CLIENT())]); o.ctx.trView('q1');
  has(o.row(), 'vincent@x.test'); has(o.row(), '₱15,000.00'); hasNot(o.row(), 'branch');
  for (const s of ['Client Vincent Cruz', 'Management Fee ₱15,000.00', 'Already Paid', 'Final Balance Due ₱15,000.00']) has(o.detail(), s);
});
test('a client\'s old request on a job that is now a branch ends it with no bill and no message', async () => {
  const old = (id) => REQ({ projectId: id, status: 'pending', outcome: undefined, initiatedBy: undefined, clientUid: 'u-one', remainingBalance: 98667 });
  let o = await closed(old('x1'), [CROSSROAD(), CLIENT()]); o.ctx.trApprove('q1'); for (let i = 0; i < 8; i++) await tick();
  eq([o.calls, o.fake.writes().map((w) => w[1])], [[], ['terminationRequests/q1', 'constructionProjects/x1']]);
  o = await closed(old('c1'), [CROSSROAD(), CLIENT()]); o.ctx.trApprove('q1'); for (let i = 0; i < 8; i++) await tick();
  eq([o.calls, o.fake.writes().map((w) => w[1]).slice(0, 3)], [[['invoice', 98667]], ['terminationRequests/q1', 'constructionProjects/c1', 'notifications/u-one/items']]);
  // turned down: a branch has nobody to tell, a client is told
  const no = async (id) => { const r = await closed(old(id), [CROSSROAD(), CLIENT()]); r.ctx.prompt = () => 'Not now'; r.ctx.trReject('q1'); for (let i = 0; i < 8; i++) await tick(); return r.fake.writes().map((w) => w[1]); };
  eq([await no('x1'), await no('c1')], [['terminationRequests/q1'], ['terminationRequests/q1', 'notifications/u-one/items']]);
  // what kind of job it is could not be read: nothing is changed, and it says so
  o = await closed(old('x1'), [CROSSROAD(), CLIENT()]); const db = o.ctx.db;
  o.ctx.db = { ...db, collection: (n) => (n !== 'constructionProjects' ? db.collection(n) : { doc: () => ({ get: async () => { throw new Error('no answer'); } }) }) };
  o.ctx.trApprove('q1'); for (let i = 0; i < 8; i++) await tick();
  eq([o.calls, o.fake.writes(), o.state.alerts.length], [[], [], 1]);
});

(async () => {
  for (const [name, fn] of queue) {
    if (name === null) { console.log('\n' + fn); continue; }
    try { await fn(); passed++; console.log('  ok  ' + name); }
    catch (e) { failures.push(name); console.log('  FAIL ' + name + '\n       ' + (e.stack || e).split('\n').slice(0, 3).join('\n       ')); }
  }
  console.log('\ncompany-branch: ' + passed + ' passed, ' + failures.length + ' failed');
  if (failures.length) process.exit(1);
})();
