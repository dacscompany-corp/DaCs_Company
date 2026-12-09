// ════════════════════════════════════════════════════════════════════
// OJT OFFICE ATTENDANCE (0129), website side:  node tests/ojt-web.test.js
//
// Zero dependencies; source-level checks. Sections (later tasks add more):
//   A. Users → Navigator: the OJT switch (main owner only) and sign-in flag.
// ════════════════════════════════════════════════════════════════════
'use strict';
const fs = require('fs');
const path = require('path');
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8').replace(/\r\n/g, '\n');

let passed = 0, failed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function ok(c, m) { if (!c) throw new Error(m || 'assertion failed'); }
function eq(a, b, label) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error((label || '') + ' expected ' + y + ', got ' + x);
}

// ── A. Navigator switch + sign-in flag ──────────────────────────────
console.log('\nA. Users -> Navigator OJT switch');
const NAV = read('js/user-navigator.js');
const ADMIN = read('js/admin.js');

test('navigator: OJT button calls ojt_set with the uid and the new state', () => {
  ok(/rpc\('ojt_set', \{ p_user: uid, p_on: !!on \}\)/.test(NAV));
});
test('navigator: the OJT list is read with ojt_company_list, main owner only', () => {
  ok(/rpc\('ojt_company_list'\)/.test(NAV));
  ok(/currentUserRole === 'owner'[\s\S]{0,200}ojt_company_list/.test(NAV));
});
test('navigator: OJT button only for worker, teamLeader and staff rows', () => {
  const m = NAV.match(/_ojtRoles\s*=\s*\[([^\]]*)\]/);
  ok(m, '_ojtRoles list not found');
  eq(m[1].split(',').map(s => s.trim().replace(/['"]/g, '')).sort(), ['staff', 'teamLeader', 'worker']);
  ok(/_ojtRoles\.indexOf\(user\.role\)/.test(NAV) || /_ojtRoles\.includes\(user\.role\)/.test(NAV));
});
test('navigator: tooltip texts are verbatim', () => {
  ok(NAV.includes("OJT: clocks in only at the Office; sees only their own attendance on the phone (worker) or Attendance (view only) and Project Control Materials and Overhead (staff). Click to turn off."));
  ok(NAV.includes("Click to mark this account as an OJT intern."));
});
test('navigator: unToggleOjt exists, alerts on error and redraws like the Buyer switch', () => {
  ok(/window\.unToggleOjt = async function \(uid, on\)/.test(NAV));
  ok(/Could not change the OJT switch: /.test(NAV));
});
test('admin.js: currentIsOjt comes from ojt_me and defaults to false', () => {
  ok(/window\.currentIsOjt = false;[\s\S]{0,200}rpc\('ojt_me'\)/.test(ADMIN));
});

// ── B. Navigation: OJT staff see only their screens ─────────────────
console.log('\nB. OJT navigation and page guard');
const vm = require('vm');
const NAV_SLICE = ADMIN.slice(ADMIN.indexOf('const PRIMARY_NAV = ['), ADMIN.indexOf('function findPrimaryForView('));
function runNav({ role = 'staff', modules = null, ojt = false, on = false, buyer = false, tools = false } = {}) {
  const sb = { window: { currentIsOjt: ojt, currentCanBuy: buyer, currentStockOn: on, currentToolsOn: tools },
               currentUserRole: role, currentAllowedModules: modules };
  vm.createContext(sb);
  vm.runInContext(NAV_SLICE + '\nthis.__nav = _visibleNav(); this.__views = window.focusAllowedViews();' +
    ' this.__def = window.focusDefaultView(); this.__active = window.focusActive();', sb);
  const sections = {};
  sb.__nav.forEach(p => { sections[p.id] = p.modules.map(m => m.view); });
  return { ids: sb.__nav.map(p => p.id), sections, views: sb.__views, def: sb.__def, active: sb.__active,
           full: JSON.stringify(sb.__nav) };
}
test('ojt staff: nav is Project Control (Overview, Overhead) and Attendance (four views)', () => {
  const r = runNav({ role: 'staff', modules: null, ojt: true, on: true, buyer: true, tools: true });
  eq(r.ids, ['expenses', 'attendance']);
  eq(r.sections.expenses, ['dacsPortal', 'expOverhead']);
  eq(r.sections.attendance, ['attToday', 'attWorkers', 'attReports', 'attWeekly']);
});
test('ojt staff: guard sends hidden views to attToday', () => {
  const r = runNav({ role: 'staff', ojt: true });
  for (const v of ['attProjects', 'attRewards', 'attAppUpdates', 'reqStock', 'reqTools', 'boqBuilder',
                   'paymentRequests', 'invoices', 'expOverview', 'laborInvoices']) ok(!r.views.includes(v), v);
  ok(r.views.includes('attWorker')); eq(r.def, 'attToday'); eq(r.active, true);
  eq(r.views.length, 7);
});
test('plain staff, owner and focused accounts: nav unchanged by the OJT code', () => {
  const plain = runNav({ role: 'staff', ojt: false });
  ok(plain.ids.includes('attendance') && plain.ids.includes('pm') && plain.ids.length > 2, 'plain staff keep the full nav');
  ok(plain.sections.attendance.includes('attProjects') && plain.sections.expenses.includes('boqBuilder'));
  eq(plain.active, false); eq(plain.views, []); eq(plain.def, null);
  // The OJT flag means nothing for any other role.
  eq(runNav({ role: 'owner', ojt: true }).full, runNav({ role: 'owner', ojt: false }).full);
  const focused = runNav({ role: 'staff', modules: ['pm'], ojt: false });
  eq(focused.ids, ['pm']); eq(focused.def, 'pmProjects'); eq(focused.active, true);
});
test('admin.js: landing override uses focusActive()', () => {
  ok(/if \(window\.focusActive\(\)\) \{\s*const _fv = window\.focusDefaultView\(\);/.test(ADMIN));
});
test('admin.html: guard keys on window.focusActive()', () => {
  const html = read('admin.html');
  ok(/if \(window\.focusActive && window\.focusActive\(\)\s*&& typeof window\.focusAllowedViews === 'function'\)/.test(html));
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) { failures.forEach(f => console.log(' - ' + f)); process.exit(1); }
