'use strict';
// Project Management → Projects: how the cards load (11 Dec 2026).
//
// Opening the grid took ~3-5 s. Every card looked up its partner's account on
// its own, and all 12 live projects share one partner email, so the browser got
// the SAME request 12 times. Chrome runs identical requests one after another
// (measured: 12 identical = 2.5 s, 12 different = 0.23 s). The grid also read
// the projects twice and waited for the inbox counts before starting the cards.
//
// These checks run the REAL js/pm-admin.js (tests/helpers/pm-admin-sandbox.js)
// against a recording stand-in for the database.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const { loadPmAdmin } = require('./helpers/pm-admin-sandbox.js');

const flush = () => new Promise(r => setTimeout(r, 0));

// A stand-in `db` that records every read: its path and its filters.
// `hold` names collections whose reads wait until release(name) is called.
function makeDb({ projects = [], profiles = [], failProfiles = false, failProjects = false, hold = [] } = {}) {
  const reads = [];
  const held = {};
  const answer = (path, wheres) => {
    if (path === 'constructionProjects') { if (failProjects) throw new Error('projects down'); return projects; }
    if (path === 'expenseInbox') return [];
    if (path === 'constructionClientUsers') {
      if (failProfiles) throw new Error('profiles down');
      return profiles.filter(r => wheres.every(([f, op, v]) =>
        op === 'in' ? v.includes(r[f]) : r[f] === v));
    }
    return [];   // milestones, partnerAgreements
  };
  function q(path, wheres = []) {
    return {
      where: (f, op, v) => q(path, [...wheres, [f, op, v]]),
      orderBy: () => q(path, wheres),
      doc: (id) => ({ collection: (sub) => q(path + '/' + id + '/' + sub) }),
      onSnapshot: () => () => {},
      get() {
        reads.push({ path, wheres });
        const run = () => {
          const rows = answer(path, wheres);
          return { docs: rows.map(r => ({ id: r.id, data: () => ({ ...r }) })), empty: !rows.length };
        };
        if (!hold.includes(path)) return Promise.resolve().then(run);
        return new Promise((res, rej) => { (held[path] = held[path] || []).push(() => { try { res(run()); } catch (e) { rej(e); } }); });
      },
    };
  }
  const release = (path) => (held[path] || []).splice(0).forEach(fn => fn());
  return { db: { collection: (name) => q(name) }, reads, release };
}

function setup(dbOpts) {
  const sb = loadPmAdmin({ role: 'owner' });
  const m = makeDb(dbOpts);
  sb.ctx.db = m.db;
  sb.ctx.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  sb.ctx.switchView = () => {};
  return { ...m, sb, ctx: sb.ctx, grid: () => sb.ctx.document.getElementById('pm-cards-grid').innerHTML };
}
const readsOf = (reads, path) => reads.filter(r => r.path === path);

const ACCEPTED = { partnerAgreementAccepted: true, partnerAgreementAcceptedAt: '2026-07-02T08:00:00Z', partnerAgreementSignature: 'Pat Partner' };
const twelve = (email) => Array.from({ length: 12 }, (_, i) =>
  ({ id: 'p' + i, clientName: 'Client ' + i, projectName: 'House ' + i, partnerEmail: email, budget: 1000 }));

let passed = 0;
const pending = [];
function test(name, fn) { pending.push(async () => { await fn(); passed++; console.log('  ok  ' + name); }); }

console.log('\nA. One read where there used to be one per card');
test('12 cards that share a partner email look the partner up ONCE', async () => {
  const t = setup({ projects: twelve('partner@x.test'), profiles: [{ id: 'u1', email: 'partner@x.test', ...ACCEPTED }] });
  await t.ctx._pmLoadProjectsList();
  const look = readsOf(t.reads, 'constructionClientUsers');
  assert.strictEqual(look.length, 1, 'partner lookups: ' + look.length);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(look[0].wheres)), [['email', 'in', ['partner@x.test']]]);
  assert.strictEqual((t.grid().match(/Agreement signed /g) || []).length, 12, 'every card shows Agreement signed');
});
test('opening the Projects screen reads the projects once, not twice', async () => {
  const t = setup({ projects: twelve('partner@x.test') });
  await t.ctx.initPMModule('pmProjects');
  await flush();
  assert.strictEqual(readsOf(t.reads, 'constructionProjects').length, 1);
});
test('the cards do not wait for the inbox counts', async () => {
  const t = setup({ projects: twelve('partner@x.test'), hold: ['expenseInbox'] });
  const done = t.ctx._pmLoadProjectsList();
  for (let i = 0; i < 5; i++) await flush();
  const started = t.reads.filter(r => /\/milestones$/.test(r.path)).length;
  assert.strictEqual(started, 12, 'milestone reads started while the inbox read was still out: ' + started);
  t.release('expenseInbox');
  await done;
});

console.log('\nB. The same partner found as before');
test('an exact email match wins; the lowercase one is used only when there is none', async () => {
  const projects = [
    { id: 'a', clientName: 'A', partnerEmail: 'Pat@X.test' },               // exact row exists
    { id: 'b', clientName: 'B', partnerEmail: 'Lee@X.test' },               // only the lowercase row
    { id: 'c', clientName: 'C', clientEmail: ' kim@x.test ' },              // no partnerEmail: clientEmail, trimmed
    { id: 'd', clientName: 'D' },                                          // no email: no lookup at all
  ];
  const profiles = [
    { id: 'u1', email: 'Pat@X.test', ...ACCEPTED, partnerAgreementSignature: 'exact' },
    { id: 'u2', email: 'pat@x.test', ...ACCEPTED, partnerAgreementSignature: 'lower' },
    { id: 'u3', email: 'lee@x.test', ...ACCEPTED, partnerAgreementSignature: 'lee' },
    { id: 'u4', email: 'kim@x.test', ...ACCEPTED, partnerAgreementSignature: 'kim' },
  ];
  const t = setup({ projects, profiles });
  await t.ctx._pmLoadProjectsList();
  const look = readsOf(t.reads, 'constructionClientUsers');
  assert.strictEqual(look.length, 1);
  assert.deepStrictEqual([...look[0].wheres[0][2]].sort(),
    ['Lee@X.test', 'Pat@X.test', 'kim@x.test', 'lee@x.test', 'pat@x.test'].sort());
  const sig = (id) => { const p = t.sb.run('_pmProjects').find(x => x.id === id); return p._partnerProfile && p._partnerProfile.partnerAgreementSignature; };
  assert.strictEqual(sig('a'), 'exact');
  assert.strictEqual(sig('b'), 'lee');
  assert.strictEqual(sig('c'), 'kim');
  assert.strictEqual(sig('d'), null);
});
test('an account that has not accepted the agreement still reads as pending', async () => {
  const t = setup({ projects: twelve('partner@x.test').slice(0, 2),
                    profiles: [{ id: 'u1', email: 'partner@x.test', partnerAgreementAccepted: false }] });
  await t.ctx._pmLoadProjectsList();
  assert.strictEqual((t.grid().match(/Agreement not signed yet/g) || []).length, 2);
});
test('a failed partner read leaves every card pending and the grid still shows', async () => {
  const t = setup({ projects: twelve('partner@x.test'), failProfiles: true });
  await t.ctx._pmLoadProjectsList();
  assert.strictEqual((t.grid().match(/Agreement not signed yet/g) || []).length, 12);
  assert(!/Error loading projects/.test(t.grid()));
});
test('one card on its own still finds its partner', async () => {
  const t = setup({ profiles: [{ id: 'u1', email: 'solo@x.test', ...ACCEPTED }] });
  const p = { id: 'solo', partnerEmail: 'solo@x.test' };
  await t.ctx._pmComputeProjectMetrics(p);
  assert.strictEqual(p._partnerProfile && p._partnerProfile.partnerAgreementSignature, 'Pat Partner');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(p._m)), { progressPct: 0 });
});

console.log('\nC. The DAC\'S loading screen while the cards load (spec 2026-12-11-pm-dacs-loader-design.md)');
// Loads the real js/dacs-loader.js beside pm-admin.js and records every mount.
function withLoader(t) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'dacs-loader.js'), 'utf8');
  vm.runInContext(src, t.ctx, { filename: 'dacs-loader.js' });
  const mounts = [];
  const real = t.ctx.DacsLoader.mount;
  t.ctx.DacsLoader.mount = (host, opts) => {
    const h = real(host, opts);
    const m = { opts, stops: 0 };
    mounts.push(m);
    return { stop() { m.stops++; h.stop(); } };
  };
  return mounts;
}
test('while the projects load, the grid shows the DAC\'S loader', async () => {
  const t = setup({ projects: twelve('partner@x.test'), hold: ['constructionProjects'] });
  const mounts = withLoader(t);
  const done = t.ctx._pmLoadProjectsList();
  await flush();
  assert(t.grid().includes('class="dacs-loader"'), 'loader in the grid');
  assert(t.grid().includes('Loading projects…') && t.grid().includes('Project Management'));
  assert.strictEqual(mounts.length, 1);
  assert.strictEqual(mounts[0].stops, 0, 'still running while loading');
  t.release('constructionProjects');
  await done;
  assert(!t.grid().includes('dacs-loader'), 'the cards replaced it');
  assert(t.grid().includes('Client 0'));
  assert.strictEqual(mounts[0].stops, 1, 'its animation stopped');
});
test('a failed load still says so, and the loader stops', async () => {
  const t = setup({ failProjects: true });
  const mounts = withLoader(t);
  await t.ctx._pmLoadProjectsList();
  assert(/Error loading projects: projects down/.test(t.grid()), t.grid());
  assert.strictEqual(mounts[0].stops, 1);
});
test('if the loader script is missing, the grid falls back to plain text', async () => {
  const t = setup({ projects: twelve('partner@x.test'), hold: ['constructionProjects'] });
  const done = t.ctx._pmLoadProjectsList();
  await flush();
  assert(/Loading projects…/.test(t.grid()), t.grid());
  t.release('constructionProjects');
  await done;
  assert(t.grid().includes('Client 0'));
});
test('admin.html loads the loader, and the old hourglass placeholder is gone', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
  assert(/<link rel="stylesheet" href="css\/dacs-loader\.css[^"]*">/.test(html), 'css link');
  assert(/<script src="js\/dacs-loader\.js[^"]*"><\/script>/.test(html), 'script tag');
  const grid = html.slice(html.indexOf('id="pm-cards-grid"'), html.indexOf('</div><!-- /pmProjectsView -->'));
  assert(!grid.includes('🏗️') && !grid.includes('Loading projects'), 'static placeholder still there');
  const pm = fs.readFileSync(path.join(__dirname, '..', 'js', 'pm-admin.js'), 'utf8');
  assert(!pm.includes('⏳'), 'the hourglass is still in pm-admin.js');
});

(async () => {
  let failed = 0;
  for (const run of pending) {
    try { await run(); } catch (e) { failed++; console.error('  FAIL ' + (e && e.message)); }
  }
  console.log(`\nPM projects load: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
