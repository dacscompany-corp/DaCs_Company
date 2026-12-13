'use strict';
// Project Management → Projects: sorted by last work day; filter buttons and a
// search box show Active, Not active or Completed (spec
// 2026-12-11-pm-projects-active-groups-design.md, redesign approved the same day).
//
// Last work day = the latest daily bill date (weekly_bills.week_ending_date,
// one row per day); a project with no bills counts from the day it was
// created. More than 30 days = Not active. Completed / terminated = Completed.
// Display only: nothing here writes to the database.
//
// These checks run the REAL js/pm-admin.js (tests/helpers/pm-admin-sandbox.js).
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { loadPmAdmin } = require('./helpers/pm-admin-sandbox.js');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'js', 'pm-admin.js'), 'utf8');

// Local 'YYYY-MM-DD' n days before today (the screen works in local days).
function daysAgo(n) {
  const d = new Date(); d.setDate(d.getDate() - n);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
// A created-at timestamp for local noon n days ago.
function createdDaysAgo(n) {
  const d = new Date(); d.setDate(d.getDate() - n); d.setHours(12, 0, 0, 0);
  return d.toISOString();
}

// Stand-in for window.sbClient: .from('weekly_bills').select(..).order(..).range(a, b)
function makeSb(rows, { fail = false } = {}) {
  const calls = [];
  return {
    calls,
    from(table) {
      const q = {
        select(cols) { calls.push({ table, cols }); return q; },
        order() { return q; },
        range(a, b) {
          calls[calls.length - 1].range = [a, b];
          if (fail) return Promise.resolve({ data: null, error: { message: 'bills down' } });
          return Promise.resolve({ data: rows.slice(a, b + 1), error: null });
        },
      };
      return q;
    },
  };
}

// Stand-in `db` for the projects read (and the empty side reads).
function makeDb(projects) {
  const writes = [];
  function q(p) {
    return {
      where: () => q(p), orderBy: () => q(p),
      doc: (id) => ({ collection: (sub) => q(p + '/' + id + '/' + sub),
                      set: () => writes.push(p), update: () => writes.push(p), delete: () => writes.push(p) }),
      onSnapshot: () => () => {},
      get: () => Promise.resolve({ docs: (p === 'constructionProjects' ? projects : []).map(r => ({ id: r.id, data: () => ({ ...r }) })) }),
      add: () => writes.push(p),
    };
  }
  return { db: { collection: (n) => q(n) }, writes };
}

function setup({ projects = [], bills = [], sb, store = {} } = {}) {
  const box = loadPmAdmin({ role: 'owner' });
  const m = makeDb(projects);
  box.ctx.db = m.db;
  box.ctx.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  box.ctx.switchView = () => {};
  if (sb !== null) box.ctx.sbClient = sb || makeSb(bills);
  return { box, ctx: box.ctx, writes: m.writes, store, grid: () => box.ctx.document.getElementById('pm-cards-grid').innerHTML };
}

const P = (id, extra = {}) => ({ id, clientName: 'Vincent Cruz', projectName: 'Project ' + id, budget: 1000,
                                 createdAt: createdDaysAgo(200), status: 'pending_agreement', ...extra });
const order = (list) => Array.from(list, p => p.id);   // a test-realm array (the vm's fail deepStrictEqual)

let passed = 0;
const pending = [];
function test(name, fn) { pending.push(async () => { await fn(); passed++; console.log('  ok  ' + name); }); }

console.log('\nA. Which group a project lands in');
test('30 days since the last work day = Active, 31 = Not active', () => {
  const { ctx, box } = setup();
  const a = P('a'); const b = P('b');
  const g = ctx._pmGroupProjects([a, b], '2026-12-11', { a: '2026-11-11', b: '2026-11-10' });
  assert.deepStrictEqual(order(g.active), ['a']);
  assert.deepStrictEqual(order(g.idle), ['b']);
  assert.strictEqual(box.run('PM_IDLE_DAYS'), 30);
});
test('no bills: the day it was created decides', () => {
  const { ctx } = setup();
  const fresh = P('fresh', { createdAt: '2026-11-14T04:00:00Z' });   // 14 Nov, Manila noon
  const old   = P('old',   { createdAt: '2026-10-01T04:00:00Z' });
  const g = ctx._pmGroupProjects([fresh, old], '2026-12-11', {});
  assert.deepStrictEqual(order(g.active), ['fresh']);
  assert.deepStrictEqual(order(g.idle), ['old']);
  assert.strictEqual(fresh._lastWork.fromBills, false);
});
test('completed and terminated are always Completed, even with a bill today', () => {
  const { ctx } = setup();
  const c = P('c', { status: 'completed' }); const t = P('t', { status: 'terminated' });
  const g = ctx._pmGroupProjects([c, t], '2026-12-11', { c: '2026-12-11', t: '2026-12-11' });
  assert.deepStrictEqual(order(g.done).sort(), ['c', 't']);
  assert.strictEqual(g.active.length + g.idle.length, 0);
});
test('a late-typed old bill does not revive a project (only the bill DATE counts)', () => {
  const { ctx } = setup();
  // Baliuag's case: its 9 Oct bill was typed in on 14 Nov. Only 9 Oct counts.
  const p = P('baliuag', { createdAt: '2026-09-26T04:00:00Z', updatedAt: '2026-11-14T04:00:00Z' });
  const g = ctx._pmGroupProjects([p], '2026-12-11', { baliuag: '2026-10-09' });
  assert.deepStrictEqual(order(g.idle), ['baliuag']);
});

console.log('\nB. Order inside each group');
test('Active: newest last work day first; ties by client then project name', () => {
  const { ctx } = setup();
  const list = [P('x', { clientName: 'Mark' }), P('y', { clientName: 'Julienne' }), P('z'), P('w', { clientName: 'Ana' })];
  const g = ctx._pmGroupProjects(list, '2026-12-11', { x: '2026-12-10', y: '2026-12-11', z: '2026-11-21', w: '2026-12-10' });
  assert.deepStrictEqual(order(g.active), ['y', 'w', 'x', 'z']);
});
test('Not active: newest last work day first', () => {
  const { ctx } = setup();
  const g = ctx._pmGroupProjects([P('o'), P('n')], '2026-12-11', { o: '2026-10-09', n: '2026-10-29' });
  assert.deepStrictEqual(order(g.idle), ['n', 'o']);
});
test('Completed: most recently closed first, then last work day', () => {
  const { ctx } = setup();
  const list = [
    P('aug1', { status: 'completed', terminatedAt: '2026-08-02T02:00:00Z' }),
    P('oct',  { status: 'completed', terminatedAt: '2026-10-21T02:00:00Z' }),
    P('aug2', { status: 'completed', terminatedAt: '2026-08-02T02:00:00Z' }),
    P('none', { status: 'terminated' }),
  ];
  const g = ctx._pmGroupProjects(list, '2026-12-11', { aug1: '2026-07-24', aug2: '2026-07-25', oct: '2026-10-30', none: '2026-12-01' });
  assert.deepStrictEqual(order(g.done), ['oct', 'aug2', 'aug1', 'none']);
});
test('a project with no day at all stays in Active, at the bottom', () => {
  const { ctx } = setup();
  const g = ctx._pmGroupProjects([P('nodate', { createdAt: null }), P('a')], '2026-12-11', { a: '2026-12-01' });
  assert.deepStrictEqual(order(g.active), ['a', 'nodate']);
  assert.strictEqual(g.idle.length, 0);
});
test('a bill dated in the future keeps the project Active', () => {
  const { ctx } = setup();
  const g = ctx._pmGroupProjects([P('f')], '2026-12-11', { f: '2026-12-20' });
  assert.deepStrictEqual(order(g.active), ['f']);
});

console.log('\nC. Reading the bill dates');
test('one narrow read of two columns, paged: 2,500 rows all counted', async () => {
  const rows = [];
  for (let i = 0; i < 2500; i++) rows.push({ project_id: i < 2499 ? 'p' + (i % 5) : 'p1', week_ending_date: i < 2499 ? '2026-06-0' + (1 + (i % 9)) : '2026-12-09' });
  const sb = makeSb(rows);
  const { ctx } = setup({ sb });
  const days = await ctx._pmLastWorkDays();
  assert.strictEqual(days.p1, '2026-12-09', 'the row on the third page wins');
  assert.strictEqual(days.p0, '2026-06-09');
  assert(sb.calls.length >= 3, 'pages read: ' + sb.calls.length);
  sb.calls.forEach(c => { assert.strictEqual(c.table, 'weekly_bills'); assert.strictEqual(c.cols.replace(/\s/g, ''), 'project_id,week_ending_date'); });
});
test('a malformed date is ignored', async () => {
  const { ctx } = setup({ bills: [{ project_id: 'a', week_ending_date: 'garbage' }, { project_id: 'a', week_ending_date: '2026-11-02' }] });
  const days = await ctx._pmLastWorkDays();
  assert.strictEqual(days.a, '2026-11-02');
});
test('a failed read gives no days, and the grid still shows every card', async () => {
  const t = setup({ projects: [P('a'), P('b', { createdAt: createdDaysAgo(3) })], sb: makeSb([], { fail: true }) });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(await t.ctx._pmLastWorkDays())), {});
  await t.ctx._pmLoadProjectsList();
  assert(t.grid().includes('Project a') && t.grid().includes('Project b'), t.grid());
  assert(!/Error loading projects/.test(t.grid()));
});
test('no sbClient at all: same fallback, no crash', async () => {
  const t = setup({ projects: [P('a', { createdAt: createdDaysAgo(2) })], sb: null });
  await t.ctx._pmLoadProjectsList();
  assert(t.grid().includes('Project a'));
});

console.log('\nD. The grid (redesign approved 11 Dec 2026: filter buttons + search, summary, needs a look)');
const liveLike = () => ({
  projects: [
    P('gateway', { clientName: 'Julienne Camba', createdAt: createdDaysAgo(40) }),
    P('calamba', { clientName: 'Mark Peabo Santos', createdAt: createdDaysAgo(40) }),
    P('fence',   { createdAt: createdDaysAgo(27) }),
    P('smnorth'),
    P('baliuag'),
    P('sanrafael', { status: 'completed', terminatedAt: '2026-08-02T02:00:00Z' }),
    P('sysplus',   { status: 'completed', terminatedAt: '2026-10-21T02:00:00Z' }),
  ],
  bills: [
    { project_id: 'gateway', week_ending_date: daysAgo(0) },
    { project_id: 'calamba', week_ending_date: daysAgo(1) },
    { project_id: 'smnorth', week_ending_date: daysAgo(43) },
    { project_id: 'baliuag', week_ending_date: daysAgo(63) },
    { project_id: 'sanrafael', week_ending_date: daysAgo(140) },
    { project_id: 'sysplus', week_ending_date: daysAgo(42) },
  ],
});
const idx = (html, s) => { const i = html.indexOf(s); assert(i >= 0, 'missing: ' + s); return i; };
// The opening tag of one card.
const cardTag = (h, id) => { const s = idx(h, 'data-pm-id="' + id + '" data-pm-card'); return h.slice(h.lastIndexOf('<article', s), h.indexOf('>', s) + 1); };
const cardHtml = (h, id) => { const s = h.lastIndexOf('<article', idx(h, 'data-pm-id="' + id + '" data-pm-card')); return h.slice(s, h.indexOf('</article>', s)); };
const isHidden = (h, id) => / hidden>$/.test(cardTag(h, id));
const filterBtn = (h, key) => { const s = idx(h, 'data-pm-filter="' + key + '"'); return h.slice(h.lastIndexOf('<button', s), h.indexOf('</button>', s)); };

test('every card is in the page in order: Active (newest work first), then Not active, then Completed', async () => {
  const t = setup(liveLike());
  await t.ctx._pmLoadProjectsList();
  const h = t.grid();
  const at = id => idx(h, 'data-pm-id="' + id + '" data-pm-card');
  assert(at('gateway') < at('calamba') && at('calamba') < at('fence'));
  assert(at('fence') < at('smnorth') && at('smnorth') < at('baliuag'));
  assert(at('baliuag') < at('sysplus') && at('sysplus') < at('sanrafael'));
  for (const [id, g] of [['gateway', 'active'], ['smnorth', 'idle'], ['sysplus', 'done']]) {
    assert(cardTag(h, id).includes('data-pm-group="' + g + '"'), id + ' group');
  }
  assert(!h.includes('data-pm-fold'), 'the old folded bars are gone');
});
test('the page opens on Active: the other groups are hidden, and each filter button says how many', async () => {
  const t = setup(liveLike());
  await t.ctx._pmLoadProjectsList();
  const h = t.grid();
  for (const id of ['gateway', 'calamba', 'fence']) assert(!isHidden(h, id), id + ' should show');
  for (const id of ['smnorth', 'baliuag', 'sysplus', 'sanrafael']) assert(isHidden(h, id), id + ' should be hidden');
  for (const [key, label, n] of [['active', 'Active', 3], ['idle', 'No work in 30 days', 2], ['done', 'Completed', 2], ['all', 'All', 7]]) {
    const b = filterBtn(h, key);
    assert(b.includes('>' + label + '<'), key + ' label');
    assert(b.includes('<span class="pmg-filter-count">' + n + '</span>'), key + ' count');
  }
  assert(filterBtn(h, 'active').includes('aria-pressed="true"'));
  assert(filterBtn(h, 'done').includes('aria-pressed="false"'));
  assert(h.includes('Showing 3 active projects · most recent work first'));
});
test('picking a filter shows that group only', async () => {
  const t = setup(liveLike());
  await t.ctx._pmLoadProjectsList();
  t.box.run("_pmGridView = { filter: 'done', q: '' }");
  t.ctx._pmRenderProjectCards(t.box.run('_pmProjects'));
  const h = t.grid();
  assert(!isHidden(h, 'sysplus') && !isHidden(h, 'sanrafael'));
  assert(isHidden(h, 'gateway') && isHidden(h, 'smnorth'));
  assert(filterBtn(h, 'done').includes('aria-pressed="true"'));
  assert(h.includes('Showing 2 completed projects'));
  t.box.run("_pmGridView = { filter: 'all', q: '' }");
  t.ctx._pmRenderProjectCards(t.box.run('_pmProjects'));
  assert(['gateway', 'smnorth', 'sysplus'].every(id => !isHidden(t.grid(), id)), 'All shows everything');
});
test('search looks through ALL projects, whatever filter is picked', async () => {
  const t = setup(liveLike());
  await t.ctx._pmLoadProjectsList();
  t.box.run("_pmGridView = { filter: 'active', q: '  SysPlus ' }");
  t.ctx._pmRenderProjectCards(t.box.run('_pmProjects'));
  const h = t.grid();
  assert(!isHidden(h, 'sysplus'), 'a completed project is found');
  assert(isHidden(h, 'gateway'));
  assert(h.includes('1 project found for “SysPlus” in all projects'), h.slice(idx(h, 'data-pm-result'), idx(h, 'data-pm-result') + 120));
  assert(!/aria-pressed="true"/.test(h), 'no filter looks picked while searching');
  assert(/data-pm-empty hidden/.test(h), 'no empty box when something matches');
  // The client name and the place are searched too.
  assert.strictEqual(t.ctx._pmCardShown('done', t.ctx._pmSearchText({ projectName: 'Fence', clientName: 'Mark Peabo Santos', address: 'Calamba, Laguna' }), { filter: 'active', q: 'laguna' }), true);
});
test('a search with no match says so, with a Clear search button', async () => {
  const t = setup(liveLike());
  await t.ctx._pmLoadProjectsList();
  t.box.run("_pmGridView = { filter: 'active', q: 'zzz' }");
  t.ctx._pmRenderProjectCards(t.box.run('_pmProjects'));
  const h = t.grid();
  const box = h.slice(idx(h, 'data-pm-empty'));
  assert(!/^data-pm-empty hidden/.test(box), 'empty box shown');
  assert(box.includes('No project matches “zzz”'));
  assert(/data-pm-clear-search>/.test(box), 'Clear search shown');
  t.box.run("_pmGridView = { filter: 'active', q: '' }");
});
test('only Active projects: no filter buttons, just the search and the sorted cards', async () => {
  const t = setup({ projects: [P('a'), P('b')], bills: [{ project_id: 'a', week_ending_date: daysAgo(5) }, { project_id: 'b', week_ending_date: daysAgo(1) }] });
  await t.ctx._pmLoadProjectsList();
  const h = t.grid();
  assert(!h.includes('data-pm-filter='), 'no filter buttons');
  assert(h.includes('data-pm-search'), 'search box');
  assert(idx(h, 'Project b') < idx(h, 'Project a'));
});
test('a filter button shows the receipts waiting in its hidden group', async () => {
  const t = setup(liveLike());
  await t.ctx._pmLoadProjectsList();
  t.box.run('_pmProjects').find(p => p.id === 'smnorth')._inboxPending = 2;
  t.ctx._pmRenderProjectCards(t.box.run('_pmProjects'));
  const h = t.grid();
  const idle = filterBtn(h, 'idle');
  assert(/data-pm-filter-inbox="idle"[^>]*>/.test(idle) && !/data-pm-filter-inbox="idle"[^>]*hidden/.test(idle), 'badge shown');
  assert(idle.includes('2 to encode'));
  assert(/data-pm-filter-inbox="done"[^>]*hidden/.test(filterBtn(h, 'done')), 'no receipts → hidden');
  assert(!filterBtn(h, 'active').includes('data-pm-filter-inbox'), 'Active cards show their own marks');
});
test('each card says how its work stands, in plain words', async () => {
  const t = setup(liveLike());
  await t.ctx._pmLoadProjectsList();
  const h = t.grid();
  assert(cardHtml(h, 'gateway').includes('Working · last work today'), cardHtml(h, 'gateway'));
  assert(cardHtml(h, 'calamba').includes('Working · last work yesterday'));
  assert(/Not started · added /.test(cardHtml(h, 'fence')));
  assert(/No work since /.test(cardHtml(h, 'smnorth')));
  assert(/pmg-pill--done[^>]*>.*Completed · closed /.test(cardHtml(h, 'sysplus')));
  const st = (p, g) => t.ctx._pmCardStatus(p, g, '2026-12-11');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(st({ _lastWork: { day: '2026-11-27', fromBills: true } }, 'active'))), { tone: 'working', text: 'Working · last work 14 days ago' });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(st({ _lastWork: { day: '2026-11-26', fromBills: true } }, 'active'))), { tone: 'quiet', text: 'Quiet · last work 15 days ago' });
  assert.strictEqual(st({ status: 'terminated' }, 'done').text, 'Terminated');
  assert.strictEqual(t.box.run('PM_QUIET_DAYS'), 14);
});
test('the card leads with the project name; the client and place sit under it', async () => {
  const t = setup({ projects: [P('x', { projectName: 'Los Churreros', clientName: 'Mark Peabo Santos', address: 'Calamba, Laguna', budget: 778000 })], bills: [{ project_id: 'x', week_ending_date: daysAgo(1) }] });
  await t.ctx._pmLoadProjectsList();
  const c = cardHtml(t.grid(), 'x');
  assert(idx(c, '<h3 class="pmg-title">Los Churreros</h3>') < idx(c, 'Calamba, Laguna'));
  assert(idx(c, 'Calamba, Laguna') < idx(c, 'Mark Peabo Santos'));
  assert(c.includes('>MS<'), 'client initials');
  assert(c.includes('₱778,000<'), 'a whole budget shows without centavos');
  assert.strictEqual(t.ctx._pmPesoWhole(1234.5), '₱1,234.50');
});
test('Edit and Delete sit inside the ⋯ menu, which starts closed; no budget offers + Add budget', async () => {
  const t = setup({ projects: [P('nb', { budget: 0 })], bills: [{ project_id: 'nb', week_ending_date: daysAgo(2) }] });
  await t.ctx._pmLoadProjectsList();
  const c = cardHtml(t.grid(), 'nb');
  const m = c.slice(idx(c, '<div class="pmg-menu" hidden>'));
  assert(m.indexOf('data-pm-action="delete"') > 0 && m.indexOf('data-pm-action="delete"') < m.indexOf('</div>'), 'Delete is inside the closed menu');
  assert.strictEqual((c.match(/data-pm-action="delete"/g) || []).length, 1, 'no second Delete on the card face');
  assert(/aria-expanded="false" aria-label="More options for Project nb"/.test(c));
  assert(c.includes('data-pm-action="edit">+ Add budget<'));
});
test('summary row: Active count, this week, budget total, and how many things need a look', async () => {
  const t = setup(liveLike());
  await t.ctx._pmLoadProjectsList();
  const h = t.grid();
  const stats = h.slice(idx(h, 'class="pmg-stats"'), idx(h, 'class="pmg-toolbar"'));
  assert(/Active projects<\/span><span class="pmg-stat-value num">3</.test(stats), stats);
  assert(stats.includes('Budget of active projects'));
  assert(stats.includes('₱3,000<'), 'three active budgets of 1,000');
  assert(stats.includes('3 of 3 have a budget set'));
  assert(stats.includes('Since Monday, '));
  assert.strictEqual(t.ctx._pmWeekMonday('2026-12-11'), '2026-12-07');   // Friday
  assert.strictEqual(t.ctx._pmWeekMonday('2026-12-07'), '2026-12-07');   // Monday
  assert.strictEqual(t.ctx._pmWeekMonday('2026-12-13'), '2026-12-07');   // Sunday
});
test('staff see the summary without the budget total', async () => {
  const t = setup(liveLike());
  t.ctx.currentUserRole = 'staff';
  await t.ctx._pmLoadProjectsList();
  const h = t.grid();
  const stats = h.slice(idx(h, 'class="pmg-stats"'), idx(h, 'class="pmg-toolbar"'));
  assert(!stats.includes('Budget of active projects') && !stats.includes('₱'), stats);
  assert(stats.includes('Active projects'));
});
test('"Things that need a look": no budget, not started, and quiet Active projects', async () => {
  const { ctx } = setup();
  const proj = [
    P('nob', { projectName: 'Los Churreros MCU', budget: 0 }),
    P('new', { projectName: 'Don Enrique Fence', createdAt: '2026-11-14T04:00:00Z' }),
    P('q1',  { projectName: 'Crossroad' }),
    P('q2',  { projectName: 'Christmas Tree' }),
    P('ok',  { projectName: 'Gateway' }),
  ];
  const g = ctx._pmGroupProjects(proj, '2026-12-11', { nob: '2026-11-21', q1: '2026-11-26', q2: '2026-11-21', ok: '2026-12-11' });
  const rows = JSON.parse(JSON.stringify(ctx._pmNeedsALook(g, '2026-12-11')));
  assert.strictEqual(rows.length, 3, JSON.stringify(rows));
  assert.deepStrictEqual([rows[0].id, rows[0].action, rows[0].label], ['nob', 'edit', 'Add budget']);
  assert(rows[0].html.includes('<b>Los Churreros MCU</b> has no budget yet.'));
  assert.deepStrictEqual([rows[1].id, rows[1].action], ['new', 'open']);
  assert(rows[1].html.includes('since it was added on Nov 14'));
  assert(rows[2].html.includes('<b>3 projects</b> had no work in the last 2 weeks'), rows[2].html);
  assert(!rows[2].action, 'the group row has no button');
  // Two projects with the same name are told apart by the client.
  const twin = ctx._pmGroupProjects([P('t1', { projectName: 'Los Churreros', clientName: 'Mark', budget: 0 }), P('t2', { projectName: 'Los Churreros', clientName: 'Vincent', budget: 0 })], '2026-12-11', { t1: '2026-12-10', t2: '2026-12-10' });
  const tw = JSON.parse(JSON.stringify(ctx._pmNeedsALook(twin, '2026-12-11')));
  assert(tw[0].html.includes('Los Churreros (Mark)') && tw[1].html.includes('Los Churreros (Vincent)'));
});
test('"Things that need a look" starts closed: one line that says how many', async () => {
  const t = setup({ projects: [P('nob', { projectName: 'MCU', budget: 0 }), P('new', { createdAt: createdDaysAgo(3) })], bills: [{ project_id: 'nob', week_ending_date: daysAgo(1) }] });
  await t.ctx._pmLoadProjectsList();
  const h = t.grid();
  const box = h.slice(idx(h, '<details class="pmg-look"'), idx(h, '</details>'));
  assert(/^<details class="pmg-look">/.test(box), 'closed by default (no open attribute)');
  assert(/<summary class="pmg-look-title">[\s\S]*2 things need a look/.test(box), box);
  assert(box.includes('<b>MCU</b> has no budget yet.'), 'the rows are still inside');
  const one = setup({ projects: [P('nob', { budget: 0 })], bills: [{ project_id: 'nob', week_ending_date: daysAgo(1) }] });
  await one.ctx._pmLoadProjectsList();
  assert(one.grid().includes('1 thing needs a look'));
  const none = setup({ projects: [P('ok')], bills: [{ project_id: 'ok', week_ending_date: daysAgo(1) }] });
  await none.ctx._pmLoadProjectsList();
  assert(!none.grid().includes('pmg-look'), 'nothing to look at: no box at all');
});
test('names are escaped in the cards and in "Things that need a look"', async () => {
  const bad = '<img src=x onerror=alert(1)>';
  const t = setup({ projects: [P('x', { projectName: bad, clientName: "O'Brien", budget: 0 })], bills: [{ project_id: 'x', week_ending_date: daysAgo(1) }] });
  await t.ctx._pmLoadProjectsList();
  const h = t.grid();
  assert(!h.includes('<img src=x'), 'raw markup leaked');
  assert(h.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert(h.includes('O&#39;Brien'));
});
test('no projects at all: a plain empty message', () => {
  const { ctx, grid } = setup();
  ctx._pmRenderProjectCards([]);
  assert(grid().includes('No projects yet') && grid().includes('New project'));
});
test('the grouping code writes nothing', async () => {
  const t = setup(liveLike());
  await t.ctx._pmLoadProjectsList();
  assert.deepStrictEqual(t.writes, []);
  const s = SRC.indexOf('// ── Last work day & groups');
  const e = SRC.indexOf('// ── end Last work day & groups');
  if (s === -1 || e === -1) throw new Error('SLICE NOT FOUND: Last work day & groups block in pm-admin.js');
  const block = SRC.slice(s, e);
  assert(!/\.(set|update|insert|upsert|delete|add|rpc)\(/.test(block), 'a write in the grouping block');
  assert(!/toISOString\(\)\.slice\(0,\s*10\)/.test(block), 'UTC date key in the grouping block');
});
test('the grid reads the bill dates beside the other reads, not after them', () => {
  const s = SRC.indexOf('async function _pmLoadProjectsList');
  const body = SRC.slice(s, SRC.indexOf('\n}\n', s));
  assert(/Promise\.all\(\[[^\]]*_pmLastWorkDays|lastWork[\s\S]*Promise\.all/.test(body), 'not in the Promise.all');
});

(async () => {
  let failed = 0;
  for (const run of pending) {
    try { await run(); } catch (e) { failed++; console.error('  FAIL ' + (e && e.message)); }
  }
  console.log(`\nPM projects groups: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
