// ════════════════════════════════════════════════════════════════════
// PM PROFIT SHARING GROUPS — run with: node tests/pm-sharing-groups.test.js
// Spec: docs/superpowers/specs/2026-12-28-profit-sharing-groups-design.md
// A: the total. B: the list. C: saving. D: who. E: print, PDF, CSV.
// G: projects not completed yet. F: fences.
// Runs the REAL dashboard and Groups files in the pm-admin sandbox against a
// pretend server that follows 0151's rules (the real one is tested in
// supabase/tests/pm_sharing_groups.pglite.mjs).
// ════════════════════════════════════════════════════════════════════
'use strict';
process.env.TZ = 'Asia/Manila';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const { loadPmAdmin } = require('./helpers/pm-admin-sandbox.js');

let passed = 0, failed = 0;
const failures = [];
const queue = [];
function test(name, fn) { queue.push([name, fn]); }
function eq(a, b, label) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((label || 'value') + ': expected ' + JSON.stringify(b) + ', got ' + JSON.stringify(a));
}
function ok(c, label) { if (!c) throw new Error(label || 'expected truthy'); }

// ── made-up projects ─────────────────────────────────────────────────
// A +760,000 at 60/40 · B +475,000 at 50/50 · L −100,000 (a loss) · N not counted yet · O finished in 2025
const paidReq = (amt) => ({ status: 'verified', amountPaid: amt });
const cost = (amt) => ({ directCostTotal: amt });
const reserve = (amt, paid, spent) => ({ contributedAmount: amt, status: 'active', deleted: false, totalPaid: paid, directCost: spent });
const proj = (id, name, extra = {}) => ({ id, projectName: name, clientName: 'Client ' + id, partnerEmail: 'one@x.test', status: 'completed', terminatedAt: '2026-08-02T03:00:00Z', ...extra });
const dashData = () => ({
  read: { can_edit: true, history: [], partners: [], items: [],
          projects: ['A', 'B', 'L', 'N', 'O'].map(id => ({ project_id: id, partner_pct: id === 'A' ? 40 : 50, is_default: false, version: 1 })) },
  projects: [proj('A', 'Alpha'), proj('B', 'Beta', { partnerEmail: 'two@x.test' }), proj('L', 'Lima', { partnerEmail: '' }), proj('N', 'Nora'),
             proj('O', 'Old', { terminatedAt: '2025-05-02T03:00:00Z' })],
  perProject: { A: { bills: [], reqs: [paidReq(800000)] }, B: { bills: [], reqs: [paidReq(500000), { status: 'unpaid', totalAmount: 1000, amountPaid: 0 }] },
                L: { bills: [cost(100000)], reqs: [] }, N: { bills: [], reqs: [paidReq(1000)] }, O: { bills: [], reqs: [paidReq(200000)] } },
  reserves: { A: reserve(40000, 800000, 0), B: reserve(25000, 500000, 0), L: reserve(0, 0, 100000), O: reserve(10000, 200000, 0) },
});

// ── a pretend server that follows 0151's rules ───────────────────────
function fakeServer(groups = []) {
  const srv = { groups: groups.map(g => ({ version: 1, ...g })), calls: [], fail: null, lose: false };
  const bad = (m) => ({ data: null, error: { message: m, code: 'P0001' } });
  srv.rpc = async (name, args) => {
    srv.calls.push([name, JSON.parse(JSON.stringify(args === undefined ? null : args))]);
    if (srv.fail) { const e = srv.fail(name, args); if (e) return { data: null, error: e }; }
    const out = (g) => ({ id: g.id, name: g.name, project_ids: g.project_ids.slice(), version: g.version });
    if (name === 'pm_sg_list') return { data: srv.groups.map(out), error: null };
    const g = srv.groups.find(x => x.id === args.p_id);
    if (name === 'pm_sg_remove') {
      if (!g) return bad('NOT_FOUND');
      if (g.version !== args.p_expected_version) return bad('GROUP_CHANGED');
      srv.groups = srv.groups.filter(x => x !== g);
      return { data: { id: args.p_id, removed: true }, error: null };
    }
    if (name !== 'pm_sg_save') throw new Error('unexpected ' + name);
    const ids = Array.from(new Set(args.p_project_ids)).sort(), same = g && g.name === args.p_name && JSON.stringify(g.project_ids) === JSON.stringify(ids);
    let row = g;
    if (g && same && (g.version === args.p_expected_version || g.version === args.p_expected_version + 1)) { /* sent again */ }
    else if (g && g.version !== args.p_expected_version) return bad('GROUP_CHANGED');
    else if (!g && args.p_expected_version > 0) return bad('NOT_FOUND');
    else if (srv.groups.some(x => x !== g && x.name.toLowerCase() === args.p_name.toLowerCase())) return bad('NAME_TAKEN');
    else if (g) { g.name = args.p_name; g.project_ids = ids; g.version++; }
    else { row = { id: args.p_id, name: args.p_name, project_ids: ids, version: 1 }; srv.groups.push(row); }
    if (srv.lose) { srv.lose = false; return { data: null, error: { message: 'TypeError: Failed to fetch' } }; }   // saved, but the answer never came
    return { data: out(row), error: null };
  };
  srv.sent = (n) => srv.calls.filter(c => c[0] === n).map(c => c[1]);
  return srv;
}
async function open(opts = {}) {
  const sb = loadPmAdmin({ role: opts.role || 'owner' });
  if (opts.year) sb.ctx.YearView = opts.year;
  const srv = fakeServer(opts.groups);
  if (opts.fail) srv.fail = opts.fail;
  sb.ctx.sbClient = srv;
  let n = 0;
  sb.ctx.DacsReceipts = { newId: () => 'new-' + (++n) };
  const asked = [];
  sb.ctx.confirm = (m) => { asked.push(m); return opts.confirm !== undefined ? opts.confirm : true; };
  for (const f of ['js/pm-sharing-dashboard.js', 'js/pm-sharing-groups.js']) vm.runInContext(read(f), sb.ctx, { filename: f });
  const data = opts.data || dashData();
  sb.ctx.PMShareDash._setFetch(async () => (typeof data === 'function' ? data() : data));
  await sb.ctx.PMShareDash.load();
  const settle = () => new Promise(r => setTimeout(r, 0));
  if (opts.tab !== 'all') { sb.ctx.PMShareDash.showTab('groups'); await settle(); }
  const D = sb.ctx.PMShareDash, G = sb.ctx.PMShareGroups, el = (id) => sb.ctx.document.getElementById(id);
  return { sb, D, G, srv, asked, settle, el, html: (id) => el(id).innerHTML, P: sb.ctx.PMShare,
           results: () => D._state.results, row: (id) => D._state.results.find(r => r.id === id), confirm: (v) => { sb.ctx.confirm = (m) => { asked.push(m); return v; }; } };
}
const tick = (t, ...ids) => ids.forEach(id => t.G.toggle(id));
const yearView = (y) => ({ year: () => y, split: (list, keyOf) => { const shown = [], hidden = []; list.forEach(r => (String(keyOf(r)).slice(0, 4) === String(y) ? shown : hidden).push(r)); return { shown, hidden, see: 2025 }; },
                            note: (s) => (s.hidden.length ? s.hidden.length + ' more in other years' : '') });
const NORTH = { id: 'g1', name: 'North', project_ids: ['A', 'B'] };

// ══ A. The total ═════════════════════════════════════════════════════
test('A1 the page opens on All projects, unchanged, with two tabs', async () => {
  const t = await open({ tab: 'all' });
  const h = t.html('pmSharingRoot');
  ok(h.includes('>All projects</button>') && h.includes('>Groups</button>'), 'tabs');
  ok(h.includes('id="pmSharingSummary"') && h.includes('onclick="PMShareDash.print()"') && h.includes('Search project or client'), 'today\'s page');
  eq(t.srv.calls, [], 'nothing asked of the server for groups yet');
});
test('A2 nothing ticked: says so, no total, no name box, no print', async () => {
  const t = await open();
  const h = t.html('psgBody');
  ok(h.includes('No projects picked') && !h.includes('₱') && !h.includes('data-psg-act="print"'), h.slice(0, 120));
  eq([t.el('psgNameBox').hidden, t.el('psgBar').hidden], [true, true]);
});
test('A3 the total equals combine() of the same rows', async () => {
  const t = await open();
  tick(t, 'A', 'B', 'L');
  const c = t.P.combine(['A', 'B', 'L'].map(t.row)).totals, h = t.html('psgBody');
  eq([c.netCents, c.ownerAfterCents, c.partnerAfterCents], [113500000, 64350000, 49150000], 'the made-up figures');
  for (const cents of [c.netCents, c.ownerAfterCents, c.partnerAfterCents, c.paidCents, c.costCents, c.reserveCents]) ok(h.includes(t.P.pesos(cents)), t.P.pesos(cents));
  ok(h.includes('3 projects') && h.includes('Your share · 56.7%') && h.includes("Partners' share · 43.3%"), 'count and %');
});
test('A4 every project ticked = the All projects tab', async () => {
  const t = await open();
  t.G.tickShown(true);
  const page = t.D.buildModel(t.results(), t.D._state.filters).totals;
  eq(t.D.sheetModel(t.G.source()).t, page);
});
test('A5 a project not counted yet can be ticked: listed, said, and out of the total', async () => {
  const t = await open();
  tick(t, 'A', 'N');
  const h = t.html('psgBody');
  ok(h.includes('2 projects, 1 not counted yet') && h.includes('Not counted yet</span>') && h.includes('<b>Nora.</b>'), 'said');
  eq(t.D.sheetModel(t.G.source()).t.netCents, t.row('A').balanceCents, 'only Alpha is in the total');
});
test('A6 only a loss: a minus, no % and "No positive amount to share"', async () => {
  const t = await open();
  tick(t, 'L');
  const h = t.html('psgBody');
  ok(h.includes('−₱100,000.00') && h.includes('No positive amount to share') && !/share · /.test(h), 'loss shown');
  ok(h.includes('<b>Lima.</b> Lost ₱100,000.00'), 'note');
});
test('A7 personal items come off one person after the split', async () => {
  const d = dashData();
  d.read.items = [{ project_id: 'A', charged_to: 'partner', amount: 4000, status: 'active' }, { project_id: 'A', charged_to: 'owner', amount: 999, status: 'voided' }];
  const t = await open({ data: d });
  tick(t, 'A');
  const h = t.html('psgBody');
  ok(h.includes('₱456,000.00') && h.includes('₱300,000.00') && h.includes('after ₱4,000.00 items'), 'after items');
  ok(h.includes('₱760,000.00'), 'left to share is untouched');
});
test('A8 share by partner only when there is more than one; a client who still owes is noted', async () => {
  const t = await open();
  tick(t, 'A');
  ok(!t.html('psgBody').includes('Share by partner'), 'one partner');
  tick(t, 'B');
  const h = t.html('psgBody');
  ok(h.includes('Share by partner') && h.includes('one@x.test · 1 project') && h.includes('two@x.test · 1 project'), 'two');
  ok(h.includes('<b>Beta.</b> Client still owes ₱1,000.00'), 'note');
});
test('A9 ✕ takes one out', async () => {
  const t = await open();
  tick(t, 'A', 'B');
  ok(t.html('psgBody').includes('data-psg-drop="B"'), 'a button for each');
  t.G.toggle('B');
  ok(!t.html('psgBody').includes('Beta') && t.html('psgBody').includes('₱760,000.00'), 'out');
});

// ══ B. The list ══════════════════════════════════════════════════════
test('B1 search and partner change the list only: ticks and total stay', async () => {
  const t = await open();
  tick(t, 'A', 'B');
  const before = t.html('psgBody');
  t.G.setQuery('lima');
  ok(t.html('psgList').includes('Lima') && !t.html('psgList').includes('Alpha'), 'narrowed');
  t.G.setPartner('two@x.test'); t.G.setQuery('');
  eq(t.G.listed().rows.map(r => r.id), ['B']);
  t.G.setPartner('unassigned');
  eq(t.G.listed().rows.map(r => r.id), ['L']);
  eq(t.html('psgBody'), before, 'total untouched');
  eq(t.G.picked().map(r => r.id), ['A', 'B']);
});
test('B2 tick all shown ticks what is listed, and unticks only that', async () => {
  const t = await open();
  tick(t, 'A');
  t.G.setPartner('two@x.test');
  t.G.tickShown(true);
  eq(t.G.picked().map(r => r.id), ['A', 'B']);
  t.G.tickShown(false);
  eq(t.G.picked().map(r => r.id), ['A'], 'the one not listed stays');
});
test('B3 the year: this year plus every ticked project; the total ignores the year', async () => {
  const t = await open({ year: yearView(2026), groups: [{ id: 'g9', name: 'Both years', project_ids: ['A', 'O'] }] });
  eq(t.G.listed().rows.map(r => r.id), ['A', 'B', 'L', 'N']);
  ok(t.html('psgList').includes('1 more in other years'), 'note');
  t.G.openGroup('g9');
  eq(t.G.listed().rows.map(r => r.id), ['A', 'B', 'L', 'N', 'O'], 'the ticked one of 2025 is listed');
  ok(!t.html('psgList').includes('more in other years'), 'and is not counted as hidden');
  eq(t.D.sheetModel(t.G.source()).t.netCents, t.row('A').balanceCents + t.row('O').balanceCents);
});
test('B4 typing in the search does not rebuild the box', async () => {
  const t = await open();
  const shell = t.html('pmSharingGroups');
  t.G.setQuery('al');
  eq(t.html('pmSharingGroups'), shell);
});
test('B5 a partner who is gone after a refresh does not leave the list empty', async () => {
  const d = dashData(), t = await open({ data: () => d });
  t.G.setPartner('two@x.test');
  d.projects[1].partnerEmail = '';
  await t.D.load();
  eq(t.G._state.partner, 'all');
  eq(t.G.listed().rows.length, 5);
});

// ══ C. Saving ════════════════════════════════════════════════════════
test('C1 a new group: name and project ids only, version 0; then it is a saved button', async () => {
  const t = await open();
  tick(t, 'B', 'A');
  eq([t.html('psgState'), t.el('psgSave').disabled], ['Not saved yet', false]);
  t.G.setName('  Bakery   branches ');
  await t.G.save();
  eq(t.srv.sent('pm_sg_save'), [{ p_id: 'new-1', p_expected_version: 0, p_name: 'Bakery branches', p_project_ids: ['A', 'B'] }]);
  ok(t.html('psgSaved').includes('>Bakery branches</span><span class="psg-chip-n">2</span>') && t.html('psgSaved').includes('aria-pressed="true" data-psg-open="new-1"'), 'button');
  eq([t.html('psgState'), t.el('psgSave').disabled, t.el('psgName').value], ['Saved', true, 'Bakery branches']);
  eq(t.sb.toasts, [['Group saved', false]]);
});
test('C2 a saved group opens with its projects; a change is saved over its version', async () => {
  const t = await open({ groups: [NORTH] });
  t.G.openGroup('g1');
  eq([t.G.picked().map(r => r.id), t.html('psgState'), t.el('psgName').value], [['A', 'B'], 'Saved', 'North']);
  t.G.toggle('L');
  eq(t.html('psgState'), 'Not saved yet');
  await t.G.save();
  eq(t.srv.sent('pm_sg_save'), [{ p_id: 'g1', p_expected_version: 1, p_name: 'North', p_project_ids: ['A', 'B', 'L'] }]);
  t.G.toggle('L'); t.G.toggle('L');
  eq(t.html('psgState'), 'Saved', 'ticked and unticked again is no change');
});
test('C3 no name or no projects: says so and sends nothing', async () => {
  const t = await open();
  tick(t, 'A');
  await t.G.save();
  ok(t.html('psgMsg').includes('Give the group a name.'), 'name');
  t.G.toggle('A'); t.G.setName('X');
  eq(t.el('psgSave').disabled, true);
  await t.G.save();
  ok(t.html('psgMsg').includes('Tick at least one project.'), 'projects');
  eq(t.srv.sent('pm_sg_save'), []);
});
test('C4 a name already used: plain words, nothing lost', async () => {
  const t = await open({ groups: [NORTH] });
  tick(t, 'L'); t.G.setName('north');
  await t.G.save();
  ok(t.html('psgMsg').includes('Another group already has this name.'), t.html('psgMsg'));
  eq([t.G.picked().map(r => r.id), t.html('psgState')], [['L'], 'Not saved yet']);
  t.G.setName('North 2');
  eq(t.html('psgMsg'), '', 'typing clears it');
  await t.G.save();
  eq(t.srv.groups.length, 2);
});
test('C5 the answer is lost and Save is pressed again: one group', async () => {
  const t = await open();
  tick(t, 'A'); t.G.setName('North');
  t.srv.lose = true;
  await t.G.save();
  ok(t.html('psgMsg').includes('Not saved') && t.html('psgMsg').includes('press Save again'), 'said');
  await t.G.save();
  eq([t.srv.groups.length, t.srv.groups[0].version, t.html('psgState'), t.html('psgMsg')], [1, 1, 'Saved', '']);
});
test('C6 the answer is lost, one more is ticked, Save again: the same group, not "someone else"', async () => {
  for (const groups of [[], [{ ...NORTH, project_ids: ['B'] }]]) {
    const t = await open({ groups });
    if (groups.length) t.G.openGroup('g1'); else t.G.setName('North');
    tick(t, 'A');
    t.srv.lose = true;
    await t.G.save();
    tick(t, 'L');
    await t.G.save();
    eq([t.srv.groups.length, t.srv.groups[0].project_ids.includes('L'), t.html('psgState'), t.html('psgMsg')], [1, true, 'Saved', '']);
  }
});
test('C7 someone else saved it first: nothing overwritten, the ticks stay, and the saved one can be opened', async () => {
  const t = await open({ groups: [NORTH] });
  t.G.openGroup('g1'); t.G.toggle('L');
  Object.assign(t.srv.groups[0], { name: 'South', project_ids: ['B'], version: 2 });
  await t.G.save();
  ok(t.html('psgMsg').includes('Someone else saved this group') && t.html('psgMsg').includes('data-psg-act="newest"'), t.html('psgMsg'));
  eq([t.srv.groups[0].name, t.G.picked().map(r => r.id)], ['South', ['A', 'B', 'L']]);
  await t.G.openNewest();
  eq([t.G.picked().map(r => r.id), t.el('psgName').value, t.html('psgState'), t.html('psgMsg')], [['B'], 'South', 'Saved', '']);
});
test('C8 removed on another computer while changes are open: kept, and Save adds it again', async () => {
  const t = await open({ groups: [NORTH] });
  t.G.openGroup('g1'); t.G.toggle('L');
  t.srv.groups = [];
  await t.G.save(); await t.settle();
  ok(t.html('psgMsg').includes('was removed on another computer. Press Save to add it again.'), t.html('psgMsg'));
  await t.G.save();
  eq([t.srv.groups.length, t.srv.groups[0].id, t.srv.groups[0].project_ids], [1, 'new-1', ['A', 'B', 'L']]);
});
test('C9 a refresh follows a group changed or removed elsewhere, but never drops what is being typed', async () => {
  const t = await open({ groups: [NORTH] });
  t.G.openGroup('g1');
  Object.assign(t.srv.groups[0], { project_ids: ['L'], version: 2 });
  await t.D.load(); await t.settle();
  eq(t.G.picked().map(r => r.id), ['L'], 'follows');
  t.G.setName('Half typed'); t.G.toggle('A');
  t.srv.groups[0].version = 3;
  await t.D.load(); await t.settle();
  eq([t.G.picked().map(r => r.id), t.G._state.form.name], [['A', 'L'], 'Half typed'], 'kept');
  ok(t.html('pmSharingGroups').includes('value="Half typed"'), 'still in the box');
  t.G.leaveOk();
  t.srv.groups = [];
  await t.D.load(); await t.settle();
  eq([t.G.picked(), t.sb.toasts.pop()], [[], ['"North" was removed on another computer.', true]]);
});
test('C10 a project no longer in the list: said, out of the total, and Save takes it out', async () => {
  const t = await open({ groups: [{ id: 'g1', name: 'North', project_ids: ['A', 'gone'] }] });
  t.G.openGroup('g1');
  ok(t.html('psgBody').includes('1 project in this group is no longer in the list. Saving the group takes it out.'), 'said');
  eq([t.html('psgState'), t.el('psgSave').disabled], ['Saved', false]);
  ok(t.html('psgBody').includes('₱760,000.00'), 'Alpha only');
  await t.G.save();
  eq(t.srv.groups[0].project_ids, ['A']);
  ok(!t.html('psgBody').includes('no longer in the list'), 'gone from the screen');
});
test('C11 every project of a group is gone: said, and Save stays off', async () => {
  const t = await open({ groups: [{ id: 'g1', name: 'North', project_ids: ['x', 'y'] }] });
  t.G.openGroup('g1');
  ok(t.html('psgBody').includes('2 projects in this group are no longer in the list. Tick other projects, or remove the group.'), t.html('psgBody'));
  eq(t.el('psgSave').disabled, true);
  await t.G.save();
  eq(t.srv.sent('pm_sg_save'), []);
});
test('C12 changes not saved: opening another, a new group, or leaving the tab asks first', async () => {
  const t = await open({ groups: [NORTH, { id: 'g2', name: 'South', project_ids: ['L'] }] });
  t.confirm(false);
  t.G.openGroup('g1');
  eq(t.asked, [], 'nothing to lose yet');
  t.G.toggle('L');
  t.G.openGroup('g2'); t.G.newGroup(); t.D.showTab('all');
  eq([t.asked.length, t.D._state.tab, t.G.picked().map(r => r.id)], [3, 'groups', ['A', 'B', 'L']], 'No = stay');
  ok(t.asked[0].startsWith('"North" has changes that are not saved.'), t.asked[0]);
  t.confirm(true);
  t.D.showTab('all');
  eq(t.D._state.tab, 'all');
  t.D.showTab('groups');
  eq(t.G.picked().map(r => r.id), ['A', 'B'], 'Yes = back to the saved group');
  t.G.newGroup(); t.G.setName('Typed only'); t.confirm(false); t.asked.length = 0;
  t.G.openGroup('g1');
  eq(t.asked.length, 1, 'a typed name alone asks');
});
test('C13 remove asks first, removes the group only, and starts empty', async () => {
  const t = await open({ groups: [NORTH] });
  t.G.openGroup('g1');
  t.confirm(false); await t.G.remove();
  eq(t.srv.sent('pm_sg_remove'), []);
  t.confirm(true); await t.G.remove();
  eq(t.srv.sent('pm_sg_remove'), [{ p_id: 'g1', p_expected_version: 1 }]);
  ok(t.asked[0].includes('Its projects stay as they are.'), t.asked[0]);
  ok(!t.html('psgSaved').includes('North') && t.html('psgBody').includes('No projects picked'), 'empty');
});
test('C14 the update (0151) is not in place: tick, total and print work; Save says why', async () => {
  const t = await open({ fail: () => ({ code: 'PGRST202', message: 'Could not find the function public.pm_sg_list' }) });
  ok(t.html('psgSaved').includes('Groups cannot be saved yet'), 'said');
  tick(t, 'A'); t.G.setName('North');
  ok(t.html('psgBody').includes('₱760,000.00'), 'total');
  await t.G.save();
  ok(t.html('psgMsg').includes('Groups cannot be saved yet'), 'save');
  eq(t.srv.sent('pm_sg_save'), []);
});
test('C15 the groups could not be loaded: an error with Retry, never an empty list', async () => {
  const t = await open({ groups: [NORTH], fail: () => ({ message: 'Failed to fetch' }) });
  const h = t.html('psgSaved');
  ok(h.includes('Could not load the saved groups') && h.includes('data-psg-act="retry"') && !h.includes('None yet'), h);
  t.srv.fail = null;
  await t.G.load();
  ok(t.html('psgSaved').includes('North') && !t.html('psgSaved').includes('Could not load'), 'retry works');
});
test('C16 two quick presses of Save send one save', async () => {
  const t = await open();
  tick(t, 'A'); t.G.setName('North');
  await Promise.all([t.G.save(), t.G.save()]);
  eq(t.srv.sent('pm_sg_save').length, 1);
});
test('C17 another group is opened while a save is on its way: the answer does not touch it', async () => {
  const t = await open({ groups: [NORTH, { id: 'g2', name: 'South', project_ids: ['L'] }] });
  t.G.openGroup('g1'); t.G.toggle('L');
  const going = t.G.save();
  t.G.openGroup('g2');
  await going;
  eq([t.G.picked().map(r => r.id), t.el('psgName').value, t.html('psgState')], [['L'], 'South', 'Saved']);
  eq(t.srv.groups[0].project_ids, ['A', 'B', 'L'], 'and it was saved');
});

test('C18 a list asked for before a save, or a remove, and answered after it, does not undo it', async () => {
  const t = await open({ groups: [NORTH] });
  const real = t.srv.rpc, held = [];
  // the first list asked for from now on is read at once but answered only when let go
  const holdNext = () => { let used = false; t.srv.rpc = async (n, a) => {
    const out = await real(n, a);
    if (n === 'pm_sg_list' && !used) { used = true; await new Promise(r => held.push(r)); }
    return out;
  }; };
  holdNext();
  const slow = t.G.load();
  tick(t, 'L'); t.G.setName('South');
  await t.G.save();
  held.pop()(); await slow; await t.settle();
  eq([t.G.picked().map(r => r.id), t.html('psgState')], [['L'], 'Saved'], 'the new group stays open');
  ok(t.html('psgSaved').includes('South') && t.html('psgSaved').includes('North'), 'both are listed');
  ok(!t.sb.toasts.some(x => /removed on another/.test(x[0])), 'nothing said to be removed');
  holdNext();
  const slow2 = t.G.load();
  await t.G.remove();
  held.pop()(); await slow2; await t.settle();
  ok(!t.html('psgSaved').includes('South') && t.html('psgSaved').includes('North'), 'a removed one does not come back');
});

// ══ D. Who ═══════════════════════════════════════════════════════════
test('D1 an owner account that is not the main owner: tick, open, print; no Save, Remove or New group', async () => {
  const d = dashData(); d.read.can_edit = false;
  const t = await open({ data: d, groups: [NORTH] });
  t.G.openGroup('g1');
  ok(t.html('psgTitle').includes('North') && t.html('psgBody').includes('data-psg-act="print"'), 'opens');
  eq(t.el('psgNameBox').hidden, true);
  for (const s of ['Remove this group', '+ New group']) ok(!(t.html('psgBody') + t.html('psgSaved')).includes(s), s);
  t.G.toggle('L');
  t.D.showTab('all');
  eq(t.asked, [], 'nothing it could save, so nothing to ask');
  t.D.showTab('groups');
  await t.G.save(); await t.G.remove();
  eq([t.srv.sent('pm_sg_save'), t.srv.sent('pm_sg_remove')], [[], []]);
});
test('D2 staff: nothing drawn, nothing asked of the server', async () => {
  const t = await open({ role: 'staff', groups: [NORTH] });
  await t.G.load();
  eq([t.html('pmSharingRoot'), t.html('psgSaved'), t.srv.calls], ['', '', []]);
});

// ══ E. Print, PDF, CSV ═══════════════════════════════════════════════
test('E1 print holds only the group: its name, its projects, its totals', async () => {
  const t = await open({ groups: [NORTH] });
  t.G.openGroup('g1');
  t.D.print(t.G.source());
  const h = t.sb.printed.join('');
  ok(h.includes('<span>Group</span><b>North</b>') && !h.includes('<span>Completed</span>') && !h.includes('<span>Partners</span><b>'), 'the name in place of the filters');
  ok(h.includes('Alpha') && h.includes('Beta') && !h.includes('Lima') && !h.includes('Nora'), 'only its projects');
  ok(h.includes(t.P.pesos(t.P.combine([t.row('A'), t.row('B')]).totals.netCents)), 'its total');
});
test('E2 the page\'s own print, CSV and file names are as they were', async () => {
  const t = await open({ tab: 'all' });
  t.D.print();
  const h = t.sb.printed.join('');
  ok(h.includes('<span>Completed</span><b>All dates</b><span>Partners</span><b>All partners</b></div>') && h.includes('Lima') && !h.includes('<span>Group</span>'), 'print');
  ok(t.D.metaLines().some(l => l.startsWith('Filters,')), 'CSV');
});
test('E3 a set that is not saved as shown prints as "Picked projects"', async () => {
  const t = await open({ groups: [NORTH] });
  tick(t, 'A');
  eq(t.G.source().name, 'Picked projects');
  t.G.setName('Typed'); eq(t.G.source().name, 'Picked projects');
  t.confirm(true); t.G.openGroup('g1'); eq(t.G.source().name, 'North');
  t.G.toggle('L');
  eq([t.G.source().name, t.G.source().rows.map(r => r.id)], ['Picked projects', ['A', 'B', 'L']], 'the ticks on the screen');
});
test('E4 the CSV holds only the group, and its totals', async () => {
  const t = await open({ groups: [NORTH] });
  t.G.openGroup('g1');
  let csv = '', file = '';
  t.sb.ctx.Blob = function (parts) { csv = parts.join(''); };
  const make = t.sb.ctx.document.createElement;
  t.sb.ctx.document.createElement = (n) => { const a = make(n); Object.defineProperty(a, 'download', { set(v) { file = v; } }); return a; };
  t.D.downloadCsv(t.G.source());
  ok(csv.includes('Group,North') && !csv.includes('Filters,'), 'name');
  ok(/\nAlpha,/.test(csv) && /\nBeta,/.test(csv) && !csv.includes('Lima'), 'rows');
  ok(/Totals \(confirmed\),.*,1235000,/.test(csv), 'totals');
  ok(/^profit-sharing-north-\d{4}-\d{2}-\d{2}\.csv$/.test(file), file);
});
test('E5 the PDF draws the same model and carries the name', async () => {
  const t = await open({ groups: [NORTH] });
  t.G.openGroup('g1');
  const texts = []; let saved = '';
  t.sb.ctx.jspdf = { jsPDF: class {
    setFont() {} setFontSize(s) { this.s = s; } setTextColor() {} setFillColor() {} setDrawColor() {} setLineWidth() {}
    getTextWidth(s) { return String(s).length * 1.5; } splitTextToSize(s) { return [String(s)]; }
    text(s) { texts.push([].concat(s).join(' ')); } rect() {} roundedRect() {} line() {} addImage() {} addPage() {} setPage() {}
    addFileToVFS() {} addFont() {} save(n) { saved = n; } } };
  t.sb.ctx.fetch = async () => { throw new Error('offline'); };
  t.sb.ctx.Image = function () { const img = this; Object.defineProperty(img, 'src', { set() { setTimeout(() => img.onerror()); } }); };
  await t.D.downloadPdf(t.G.source());
  const all = texts.join('\n');
  ok(all.includes('Group') && all.includes('North') && all.includes('Alpha') && !all.includes('Lima'), 'the group only');
  ok(all.includes('PHP 1,235,000.00'), 'total');
  ok(/^profit-sharing-north-\d{4}-\d{2}-\d{2}\.pdf$/.test(saved), saved);
});
test('E6 hostile names are safe on the screen, in print and in the CSV', async () => {
  const name = '=1+1, "x" <img src=x onerror=alert(1)>';
  const d = dashData(); d.projects[0].projectName = '<b>Alpha</b>'; d.projects[0].partnerEmail = '"><i>p@x.test';
  const t = await open({ data: d, groups: [{ id: 'g"1', name, project_ids: ['A'] }] });
  t.G.openGroup('g"1');
  await t.D.load(); await t.settle();
  t.D.print(t.G.source());
  const screen = ['pmSharingGroups', 'psgSaved', 'psgList', 'psgBody', 'psgMsg'].map(t.html).join('') + t.sb.printed.join('');
  ok(!screen.includes('<img src=x') && !screen.includes('<b>Alpha') && !screen.includes('"><i>') && !screen.includes('data-psg-open="g"1"'), 'escaped');
  ok(screen.includes('&lt;img src=x'), 'shown as text');
  const line = t.D.toCsv(t.D.sheetModel(t.G.source()).m, t.D.metaLines(t.G.source())).split('\r\n').find(l => l.startsWith('Group,'));
  eq(line, 'Group,"\'' + name.replace(/"/g, '""') + '"');
});
test('E7 a name with no plain letters still makes a file name', async () => {
  const t = await open({ groups: [{ id: 'g1', name: '★★', project_ids: ['A'] }] });
  t.G.openGroup('g1');
  let file = '';
  const make = t.sb.ctx.document.createElement;
  t.sb.ctx.document.createElement = (n) => { const a = make(n); Object.defineProperty(a, 'download', { set(v) { file = v; } }); return a; };
  t.D.downloadCsv(t.G.source());
  ok(file.startsWith('profit-sharing-group-'), file);
});

// ══ G. Projects not completed yet ════════════════════════════════════
// R +190,000 so far (300,000 paid − 100,000 costs − 5% estimate) · M −30,000 so far · T +57,000, terminated
const openData = () => {
  const d = dashData();
  d.projects.push(proj('R', 'Romeo', { status: 'ready', terminatedAt: null }), proj('M', 'Mike', { status: 'pending_agreement', terminatedAt: null, partnerEmail: 'two@x.test' }),
                  proj('T', 'Tango', { status: 'terminated', terminatedAt: '2026-09-10T03:00:00Z' }));
  ['R', 'M', 'T'].forEach(id => d.read.projects.push({ project_id: id, partner_pct: 50, is_default: true, version: 0 }));
  Object.assign(d.perProject, { R: { bills: [cost(100000)], reqs: [paidReq(300000)] }, M: { bills: [cost(80000)], reqs: [paidReq(50000)] }, T: { bills: [cost(40000)], reqs: [paidReq(100000)] } });
  return d;
};
const rowOf = (h, id) => { const at = h.indexOf('for="psgCk-' + id + '"'); return at < 0 ? '' : h.slice(at, h.indexOf('</label>', at)); };
test('G1 the Groups list holds every project; the All projects tab still only the completed ones', async () => {
  const t = await open({ data: openData() });
  const h = t.html('psgList');
  for (const id of ['A', 'B', 'L', 'N', 'O', 'R', 'M', 'T']) ok(rowOf(h, id), id + ' listed');
  eq(t.results().map(r => r.id), ['A', 'B', 'L', 'N', 'O'], 'the page\'s own projects');
  const before = await open({ tab: 'all' }), after = await open({ data: openData(), tab: 'all' });
  eq(after.html('pmSharingSummary') + after.html('pmSharingResults'), before.html('pmSharingSummary') + before.html('pmSharingResults'), 'All projects tab unchanged');
  eq(JSON.stringify(after.D.sheetModel()), JSON.stringify(before.D.sheetModel()), 'and what it prints');
});
test('G2 one not completed counts with its figures so far, and the total says so', async () => {
  const t = await open({ data: openData() });
  tick(t, 'A', 'R', 'M');
  const h = t.html('psgBody'), s = t.D.sheetModel(t.G.source());
  eq([s.t.netCents, s.t.reserveCents, s.t.reviewCount], [92000000, 5000000, 0], '760,000 + 190,000 − 30,000');
  ok(h.includes('₱920,000.00') && h.includes('3 projects, 2 not completed'), 'total and count');
  ok(/2 projects are not completed\. .*5%/.test(h), 'the note');
  ok(t.html('psgBarText').includes('3 projects, 2 not completed'), 'phone bar');
  tick(t, 'R', 'M');
  ok(!t.html('psgBody').includes('not completed'), 'nothing said for completed projects only');
});
test('G3 the row says not completed; a minus is not called a loss; terminated is named', async () => {
  const t = await open({ data: openData() });
  const h = t.html('psgList');
  ok(rowOf(h, 'R').includes('Not completed yet') && rowOf(h, 'R').includes('>Not completed</span>') && !rowOf(h, 'R').includes('Ready'), 'R');
  ok(rowOf(h, 'M').includes('>Minus so far</span>') && !rowOf(h, 'M').includes('Loss'), 'M');
  ok(rowOf(h, 'T').includes('Terminated Sep 10, 2026') && rowOf(h, 'T').includes('>Terminated</span>') && !rowOf(h, 'T').includes('Completed'), 'T');
  ok(rowOf(h, 'L').includes('>Loss</span>') && rowOf(h, 'A').includes('Completed Aug 2, 2026') && rowOf(h, 'A').includes('>Ready</span>'), 'completed ones as before');
});
test('G4 the status box lists completed or not completed only, and never unticks', async () => {
  const t = await open({ data: openData() });
  tick(t, 'A', 'R');
  t.G.setStatus('completed'); eq(t.G.listed().rows.map(r => r.id), ['A', 'B', 'L', 'N', 'O']);
  t.G.setStatus('open'); eq(t.G.listed().rows.map(r => r.id), ['R', 'M', 'T']);
  eq(t.G.picked().map(r => r.id), ['A', 'R'], 'ticks stay');
  t.G.tickShown(true); eq(t.G.picked().map(r => r.id), ['A', 'R', 'M', 'T'], 'tick all ticks what is shown');
  t.G.setQuery('zzz'); ok(t.html('psgList').includes('No project matches'), 'empty');
  t.G.setQuery(''); t.G.setStatus('all'); eq(t.G.listed().rows.length, 8);
});
test('G5 a group can be saved with one not completed, and stays whole when it completes', async () => {
  let d = openData();
  const t = await open({ data: () => d });
  tick(t, 'A', 'R'); t.G.setName('Mixed'); await t.G.save();
  eq(t.srv.sent('pm_sg_save')[0].p_project_ids, ['A', 'R']);
  d = openData(); d.projects.find(p => p.id === 'R').status = 'completed'; d.projects.find(p => p.id === 'R').terminatedAt = '2026-12-01T03:00:00Z';
  d.reserves.R = reserve(10000, 300000, 100000);
  await t.D.load(); await t.settle();
  eq(t.G.picked().map(r => r.id), ['A', 'R']);
  ok(!t.html('psgBody').includes('not completed') && !t.html('psgBody').includes('no longer in the list'), 'now a completed project');
});
test('G6 paper: "Paid so far" and "Net so far", never "Project Contract", for one not completed', async () => {
  const t = await open({ data: openData() });
  tick(t, 'A', 'R', 'M'); t.D.print(t.G.source());
  const h = t.sb.printed.join(''), block = (n) => { const at = h.indexOf('<div class="nm">' + n); return h.slice(at, h.indexOf('<div class="proj">', at + 1) > 0 ? h.indexOf('<div class="proj">', at + 1) : h.indexOf('totrow', at)); };
  ok(block('Romeo').includes('Paid so far') && block('Romeo').includes('Net so far') && block('Romeo').includes('Not completed yet') && !block('Romeo').includes('Project Contract'), 'Romeo');
  ok(block('Alpha').includes('Project Contract') && block('Alpha').includes('Net share') && block('Alpha').includes('Completed Aug 2, 2026'), 'Alpha as before');
  ok(h.includes('<span>Client paid</span>') && h.includes('Total paid') && !h.includes('Total contract') && h.includes('= Net so far'), 'the totals');
  ok(/<span>Not completed<\/span><b>2 of 3 projects\..*5%.*<\/b>/.test(h), 'said on the page');
  ok(!/ loss on/.test(h) && h.includes('Includes a ₱30,000.00 shortfall on 1 project.'), 'a minus is a shortfall, not a loss');
});
test('G6b two projects with one name: the one not completed is told apart in words', async () => {
  const d = openData(); d.projects.find(p => p.id === 'R').projectName = 'Alpha';
  const t = await open({ data: d });
  ok(rowOf(t.html('psgList'), 'R').includes('Alpha · not completed · R') && rowOf(t.html('psgList'), 'A').includes('Alpha · 2026-08-02 · A'), 'labels');
});
test('G7 paper of completed projects only is word for word as before', async () => {
  const words = async (data) => { const t = await open({ data }); tick(t, 'A', 'B', 'L', 'N'); t.D.print(t.G.source()); return t.sb.printed.join(''); };
  const h = await words(openData());
  ok(h.includes('Project Contract') && h.includes('Total contract') && h.includes('Includes a ₱100,000.00 loss on 1 project.') && !/so far|ot completed/.test(h), 'words');
  eq(h, await words(dashData()));
});
test('G8 the CSV marks it', async () => {
  const t = await open({ data: openData() });
  tick(t, 'A', 'R', 'T');
  const lines = t.D.toCsv(t.D.sheetModel(t.G.source()).m, t.D.metaLines(t.G.source())).split('\r\n');
  ok(lines[0].includes('completed and not completed projects'), lines[0]);
  ok(/^Romeo,.*,Not completed,.*,Estimate,190000,/.test(lines.find(l => l.startsWith('Romeo'))), 'Romeo');
  ok(/^Tango,.*,Terminated 2026-09-10,/.test(lines.find(l => l.startsWith('Tango'))), 'Tango');
  ok(/^Alpha,.*,2026-08-02,.*,Recorded at closeout,/.test(lines.find(l => l.startsWith('Alpha'))), 'Alpha');
});
test('G9 the PDF says the same as the print', async () => {
  const t = await open({ data: openData() });
  tick(t, 'A', 'R', 'M');
  const texts = [];
  t.sb.ctx.jspdf = { jsPDF: class {
    setFont() {} setFontSize() {} setTextColor() {} setFillColor() {} setDrawColor() {} setLineWidth() {}
    getTextWidth(s) { return String(s).length * 1.5; } splitTextToSize(s) { return [String(s)]; }
    text(s) { texts.push([].concat(s).join(' ')); } rect() {} roundedRect() {} line() {} addImage() {} addPage() {} setPage() {}
    addFileToVFS() {} addFont() {} save() {} } };
  t.sb.ctx.fetch = async () => { throw new Error('offline'); };
  t.sb.ctx.Image = function () { const img = this; Object.defineProperty(img, 'src', { set() { setTimeout(() => img.onerror()); } }); };
  await t.D.downloadPdf(t.G.source());
  const count = (w) => texts.filter(x => x === w).length;
  eq([count('Project Contract'), count('Paid so far'), count('Net so far'), count('Client paid'), count('Total paid'), count('Total contract')], [1, 2, 3, 1, 1, 0]);
  ok(texts.some(x => x.startsWith('2 of 3 projects.')) && texts.includes('Includes a PHP 30,000.00 shortfall on 1 project.'), 'said');
});
test('G10 the page asks for every linked project; one not linked is still counted as before', async () => {
  const t = await open({ data: openData() });
  const st = { a: 'completed', r: 'ready', x: 'completed', y: 'active' }, asked = [];
  const snap = (rows) => ({ docs: rows.map(([id, d]) => ({ id, data: () => d })) });
  t.sb.ctx.db = { collection: (n) => n === 'constructionProjects'
    ? { get: async () => snap(Object.keys(st).map(id => [id, { projectName: id, status: st[id] }])), doc: (id) => ({ collection: () => ({ get: async () => { asked.push(id); return snap([]); } }) }) }
    : { where: () => ({ get: async () => snap([]) }) } };
  t.P.load = async () => ({ can_edit: true, history: [], partners: [], items: [], projects: ['a', 'r'].map(id => ({ project_id: id, partner_pct: 50 })) });
  let reserves = null; t.sb.ctx.WF = { reserveFor: async (ids) => { reserves = ids; return {}; } };
  t.D._setFetch(null);
  await t.D.load();
  eq([asked, reserves, t.results().map(r => r.id), t.D._state.data.unmappedCompleted, t.D._state.error], [['a', 'r'], ['a', 'r'], ['a'], 1, null]);
  ok(rowOf(t.html('psgList'), 'r') && !rowOf(t.html('psgList'), 'y'), 'listed');
});

// ══ F. Fences ════════════════════════════════════════════════════════
test('F1 only js/pm-sharing-groups.js names the pm_sg_ functions', () => {
  const named = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js') && /pm_sg_|pm_sharing_groups/.test(read('js/' + f)));
  eq(named, ['pm-sharing-groups.js']);
});
test('F2 the Groups file adds nothing up and never sends an amount', () => {
  const src = read('js/pm-sharing-groups.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  ok(!/\.combine\(|\.reduce\(|toCents|[+-]=\s*\w+\.\w*[cC]ents/.test(src), 'a sum of its own');
  const save = src.slice(src.indexOf("rpc('pm_sg_save'"), src.indexOf('});', src.indexOf("rpc('pm_sg_save'")));
  eq((save.match(/p_\w+(?=:)/g) || []), ['p_id', 'p_expected_version', 'p_name', 'p_project_ids']);
});
test('F3 the page loads it after the dashboard; without it the page works as before', () => {
  const html = read('admin.html');
  ok(html.indexOf('js/pm-sharing-groups.js') > html.indexOf('js/pm-sharing-dashboard.js'), 'order');
  const sb = loadPmAdmin({ role: 'owner' });
  vm.runInContext(read('js/pm-sharing-dashboard.js'), sb.ctx);
  sb.ctx.PMShareDash._setFetch(async () => dashData());
  return sb.ctx.PMShareDash.load().then(() => {
    const h = sb.ctx.document.getElementById('pmSharingRoot').innerHTML;
    ok(!h.includes('pms-tab') && h.includes('id="pmSharingSummary"'), 'no tabs');
  });
});

(async () => {
  console.log('\nPM profit sharing groups');
  for (const [name, fn] of queue) {
    try { await fn(); passed++; console.log('  ok  ' + name); }
    catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) { console.log(failures.join('\n')); process.exit(1); }
})();
