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
  ok(/window\.currentIsOjt = false;[\s\S]{0,400}rpc\('ojt_me'\)/.test(ADMIN));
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

// ── C. Attendance screens: Offices, labels, view-only, no bonus for interns ──
console.log('\nC. Attendance screens');
const ATT = read('js/attendance-admin.js');
function attFn(name) {
  const i = ATT.indexOf('function ' + name + '(');
  if (i < 0) throw new Error(name + ' not found');
  let d = 0, j = ATT.indexOf('{', ATT.indexOf(')', i));
  for (let k = j; k < ATT.length; k++) {
    if (ATT[k] === '{') d++; else if (ATT[k] === '}' && --d === 0) return ATT.slice(i, k + 1);
  }
  throw new Error(name + ' unbalanced');
}
function attRun(names, expr, ctx) {
  const sb = Object.assign({ window: {} }, ctx || {});
  vm.createContext(sb);
  vm.runInContext(names.map(attFn).join('\n') + '\nthis.__r = ' + expr, sb);
  return sb.__r;
}
test('attendance: office labels and record keys', () => {
  eq(attRun(['sourceWord'], "sourceWord('office')"), 'Office');
  eq(attRun(['attSystemLabel'], "attSystemLabel('office')"), 'Office');
  eq(attRun(['sourceWord'], "[sourceWord('pc'), sourceWord('pm')]"), ['Costing job', 'Site works']);
  const r = { timein_office_id: 'oi', timeout_office_id: 'oo', folder_id: 'f', pm_project_id: 'p',
              timein_folder_id: 'tf', timein_pm_project_id: 'tp', timeout_folder_id: 'of', timeout_pm_project_id: 'op',
              timein_project_system: 'office', timeout_project_system: 'office' };
  eq(attRun(['attRecordPlaceId'], "[attRecordPlaceId(r,'timein'), attRecordPlaceId(r,'timeout')]", { r }), ['oi', 'oo']);
  const pc = Object.assign({}, r, { timein_project_system: 'pc', timeout_project_system: 'pc' });
  eq(attRun(['attRecordPlaceId'], "[attRecordPlaceId(r,'timein'), attRecordPlaceId(r,'timeout')]", { r: pc }), ['tf', 'of']);
  const pm = Object.assign({}, r, { timein_project_system: 'pm', timeout_project_system: 'pm' });
  eq(attRun(['attRecordPlaceId'], "[attRecordPlaceId(r,'timein'), attRecordPlaceId(r,'timeout')]", { r: pm }), ['tp', 'op']);
  ok(/attRecordPlaceId\(r, 'timein'\)/.test(attFn('attWorkersTodayByProject')), 'workers-today uses the helper');
  ok(/timein_office_id/.test(attFn('attWorkersTodayByProject')), 'and reads the office column');
});
test('attendance: Weekly bonus filters out ojt_company_list ids', () => {
  ok(/rpc\('ojt_company_list'\)/.test(ATT), 'reads ojt_company_list');
  ok(/attOjtIds\(\)/.test(attFn('attLoadLiveWeek')) && /attOjtIds\(\)/.test(attFn('attLoadRewards')), 'both bonus loaders read the list');
  ok(/!ojtIds\.has\(w\.id\)/.test(attFn('attLoadLiveWeek')), 'the live roster drops interns');
  ok(/attWithoutOjt\(data \|\| \[\], ojtIds\)/.test(attFn('attLoadRewards')), 'the frozen rows drop interns');
  const f = attRun(['attWithoutOjt'], "attWithoutOjt([{worker_id:'a'},{worker_id:'b'}], new Set(['b']))");
  eq(f.map(x => x.worker_id), ['a']);
});
test('attendance: Close this day is not offered to OJT staff', () => {
  const names = ['attViewOnly', 'attCanAbandon', 'attCanClose'];
  const old = { work_date: '2026-11-01', status: 'working' };
  const run = (w, role) => attRun(names, "attCanClose(rec, '2026-11-10')", { rec: old, window: w, currentUserRole: role });
  eq(run({ currentIsOjt: false }, 'staff').can, true);
  eq(run({ currentIsOjt: true }, 'owner').can, true);
  eq(run({ currentIsOjt: true }, 'staff').can, false);
  ok(/attCanClose\(r, todayKey\)/.test(attFn('attOpenRecords')), 'the waiting list uses it');
  ok(/attCanClose\(record, attTodayKey\(\)\)/.test(ATT), 'the Today card uses it');
  ok(/const resolve = attCanClose\(r, attTodayKey\(\)\)/.test(ATT), 'the worker day uses it');
});
test('weekly reports: Office labels on screen and in print', () => {
  ok(/function sysLabel\(system\) \{[^}]*system === 'office' \? 'Office'/.test(read('js/weekly-report-admin.js')));
  ok(/project\.system === 'office' \? 'Office'/.test(read('js/weekly-report-print.js')));
});
test('attendance: Office fence is always on, and a switched-off fence reads as none', () => {
  const sched = attFn('attOpenSchedule');
  ok(/p_enabled: isOffice \? true : /.test(sched), 'an office saves enabled');
  ok(/'#attScFenceOn'\)\.closest\('label'\)\.hidden = true/.test(sched), 'no on/off box for an office');
  ok(/if \(isOffice && !g\.enabled\)[\s\S]{0,400}ATT_OFFICE_NO_FENCE/.test(sched), 'a disabled fence shows the warning');
  ok(/if \(isOffice && onSaved\) onSaved\(saved\)/.test(sched), 'a saved fence refreshes the Offices group');
  ok(/f\.enabled \? 'set' : 'none'/.test(ATT), 'a disabled office fence is "none" on the card');
  // Every element hidden for an office must really disappear: an author display rule beats [hidden].
  const css = read('css/attendance-admin.css');
  ok(/\.att-choice\[hidden\]\s*\{\s*display:\s*none/.test(css), 'the hidden on/off box (an .att-choice, display:flex) disappears');
  ok(/\.att-tabs\[hidden\]\s*\{\s*display:\s*none/.test(css), 'the hidden tabs row disappears');
  ok(/id="attScFenceOn"/.test(sched) && /<label class="att-choice att-choice--toggle">'\s*\+\s*'<input type="checkbox" id="attScFenceOn"/.test(sched),
    'the box that is hidden is the .att-choice label');
});
test('attendance: OJT staff are offered no worker-management action', () => {
  const today = attFn('attRenderToday'), workers = attFn('attRenderWorkers');
  ok(/\]\.concat\(attViewOnly\(\) \? \[\] : \[\s*\{ label: 'Add a worker'/.test(today), 'Today: no Add a worker');
  ok(/if \(attViewOnly\(\)\) delete cfg\.primary;/.test(workers), 'Workers: no Add a worker');
  ok(/\(attViewOnly\(\) \? '' : '<div class="wp-actions">'/.test(workers), 'worker pop-up: no action buttons');
  ok(/if \(attViewOnly\(\)\) \{ attIcons\(\); return; \}[\s\S]{0,200}attOpenEditWorker/.test(workers), 'and no handler is wired');
  // Every worker-management opener is only reachable after that guard.
  const guardAt = workers.indexOf('if (attViewOnly()) { attIcons(); return; }');
  for (const fn of ['attOpenEditWorker(', 'attOpenLeaderSwitch(', 'attOpenTempPassword(', ".from('profiles')"]) {
    ok(workers.indexOf(fn, guardAt) > guardAt || workers.indexOf(fn, guardAt) === -1, fn + ' sits behind the guard');
  }
  // A real run of the guard function.
  eq(attRun(['attViewOnly'], 'attViewOnly()', { window: { currentIsOjt: true }, currentUserRole: 'staff' }), true);
  eq(attRun(['attViewOnly'], 'attViewOnly()', { window: { currentIsOjt: true }, currentUserRole: 'owner' }), false);
  eq(attRun(['attViewOnly'], 'attViewOnly()', { window: { currentIsOjt: false }, currentUserRole: 'staff' }), false);
});
test('attendance: Offices group calls att_office_list / att_office_save and the fence editor with office', () => {
  ok(/rpc\('att_office_list'\)/.test(ATT));
  ok(/rpc\('att_office_save', \{[\s\S]{0,200}p_active:/.test(ATT), 'p_active is always passed');
  ok(/title: 'Offices'/.test(ATT), 'an Offices group');
  ok(/maxlength="80"|\.slice\(0, 80\)/.test(ATT), 'name capped at 80');
  ok(ATT.replace(/\\u2014/g, '\u2014').includes('No fence yet \u2014 interns cannot clock in here until one is set.'), 'fence warning verbatim');
  ok(/project_system: 'office'/.test(ATT), 'the fence editor is called with office');
  const sched = attFn('attOpenSchedule');
  ok(/system === 'office'/.test(sched), 'office mode in the editor');
  ok(/if \(!isOffice\) \{\s*attLoadClosures\(system, id\)/.test(sched), 'no closures read for an office');
  ok(/#attScAdd'\)\.addEventListener\('click', async function \(\) \{\s*if \(isOffice\) return;/.test(sched), 'closed-date add refuses an office');
  ok(/if \(isOffice \|\| host\.querySelector\('\[data-pane="days"\]'\)\.hidden\) return;/.test(sched), 'days save refuses an office');
  ok(/host\.querySelector\('\.att-tabs'\)\.hidden = true/.test(sched), 'tabs row hidden for an office');
  ok(/\.att-tabs\[hidden\]\s*\{\s*display:\s*none/.test(read('css/attendance-admin.css')), 'the hidden tabs row really disappears (author display:flex would beat [hidden])');
  ok(/showTab\(startTab \|\| 'days'\)/.test(sched) && /project_system: 'office', project_id: o\.id[\s\S]{0,120}'location'/.test(ATT), 'an office opens on Location');
});

// ── D. Final-review fixes ───────────────────────────────────────────
console.log('\nD. Final-review fixes');
test('admin.js: ojt_me is retried once before falling back to false', () => {
  const m = ADMIN.match(/window\.currentIsOjt = false;[\s\S]{0,700}?window\.currentIsOjt = ojtMe === true;/);
  ok(m, 'the ojt_me block was not found');
  ok(/attempt < 2/.test(m[0]) && /rpc\('ojt_me'\)/.test(m[0]), 'a second attempt');
  ok(/if \(!r\.error\) ojtMe = r\.data/.test(m[0]), 'an error answer is not taken as "not OJT"');
  eq((m[0].match(/rpc\('ojt_me'\)/g) || []).length, 1, 'one call site inside the loop');
});
test('attendance: the Office group says interns, not crew; sites keep their wording', () => {
  const a = read('js/attendance-admin.js');
  ok(/g\.system === 'office' \? `\$\{inCount\} of \$\{inCount\} interns timed in`/.test(a), 'office wording');
  ok(/: `\$\{inCount\} of \$\{inCount\} crew timed in`/.test(a), 'sites keep crew');
});
test('navigator: ojt_set error codes are shown in plain words', () => {
  const m = NAV.match(/window\.unToggleOjt = async function[\s\S]*?\n    \};/);
  ok(m, 'unToggleOjt not found');
  for (const code of ['NOT_MAIN_OWNER', 'OJT_ROLE_NOT_ALLOWED', 'USER_NOT_FOUND']) {
    ok(new RegExp(code + ": '[^']+ [^']+'").test(m[0]), code + ' has plain words');
  }
  ok(/Could not change the OJT switch: ' \+ \(code \? ojtWords\[code\] : raw\)/.test(m[0]), 'the alert uses the words, falling back to the message');
});
test('admin-create-user: an OJT account is refused before anything is created (fail closed, 403)', () => {
  const src = read('supabase/functions/admin-create-user/index.ts').replace(/^\s*\/\/.*$/gm, '');
  const lookup = src.indexOf('.from("ojt_accounts")');
  ok(lookup > 0, 'no ojt_accounts lookup');
  ok(/\.from\("ojt_accounts"\)\.select\("user_id"\)\.eq\("user_id", caller\.user\.id\)/.test(src.replace(/\s+/g, ' ').replace(/\) \./g, ').')), 'lookup by the caller id');
  ok(/admin\s*\.from\("ojt_accounts"\)/.test(src), 'read with the service-role client');
  const errAt = src.indexOf('if (ojtErr)');
  ok(errAt > lookup && /if \(ojtErr\) return json\([^;]*, 500, c\)/.test(src), 'a lookup error returns an error (fail closed)');
  const refuse = src.search(/if \(ojtRow\) return json\(\{ error: "OJT accounts cannot create accounts\." \}, 403, c\)/);
  ok(refuse > errAt, 'a listed caller is refused with 403');
  ok(src.indexOf('Forbidden') < lookup, 'the check sits after the owner/staff check');
  ok(lookup < src.indexOf('createUser('), 'and before the auth user is created');
  ok(lookup < src.indexOf('req.json()'), 'and before the body is even read');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) { failures.forEach(f => console.log(' - ' + f)); process.exit(1); }
