// ════════════════════════════════════════════════════════════════════
// EASY REQUESTS SWITCH (0137), website side:  node tests/easy-requests-web.test.js
//
// Zero dependencies; source-level checks.
//   A. Users → Navigator: the Easy Requests switch (main owner only).
//   B. Migration 0137: security definer, search_path public, no allowed_modules.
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

console.log('\nA. Users -> Navigator Easy Requests switch');
const NAV = read('js/user-navigator.js');

test('navigator: the button calls req_easy_set with the uid and the new state', () => {
  ok(/rpc\('req_easy_set', \{ p_user: uid, p_on: !!on \}\)/.test(NAV));
});
test('navigator: the list loads only for the owner role, and a failure hides the switch', () => {
  ok(/currentUserRole === 'owner'[\s\S]{0,200}req_easy_company_list/.test(NAV));
  ok(/_easyLoaded = true;/.test(NAV));
  ok(/console\.warn\('UserNavigator: Easy Requests switch unavailable —'/.test(NAV));
  ok(/_easyLoaded && _easyRoles\.indexOf\(user\.role\)/.test(NAV));
});
test("navigator: the button shows only for _easyRoles = ['worker', 'teamLeader']", () => {
  const m = NAV.match(/_easyRoles\s*=\s*\[([^\]]*)\]/);
  ok(m, '_easyRoles list not found');
  eq(m[1].split(',').map(s => s.trim().replace(/['"]/g, '')), ['worker', 'teamLeader']);
  ok(/_easyRoles\.indexOf\(user\.role\)/.test(NAV));
});
test('navigator: button words and tooltips are verbatim', () => {
  ok(NAV.includes("Easy Requests: this worker's Requests tab uses the easy look. It changes the next time WorkMate opens. Click to turn off."));
  ok(NAV.includes('Click to give this worker the easy Requests look.'));
  ok(/Easy Requests: \$\{isEasy \? 'On' : 'Off'\}/.test(NAV));
});
test('navigator: each error code has its sentence', () => {
  ok(/window\.unToggleEasy = async function \(uid, on\)/.test(NAV));
  ok(/Could not change the Easy Requests switch: /.test(NAV));
  ok(NAV.includes("NOT_MAIN_OWNER: 'Only the main owner can change the Easy Requests switch.'"));
  ok(NAV.includes("EASY_ROLE_NOT_ALLOWED: 'Easy Requests is only for workers and team leaders.'"));
  ok(NAV.includes("USER_NOT_FOUND: 'That person was not found in your company.'"));
});

console.log('\nB. Migration 0137');
const SQL = read('supabase/migrations/0137_easy_requests_switch.sql');
test('0137: every function is security definer with search_path public; no allowed_modules', () => {
  const fns = SQL.match(/create or replace function [\s\S]*?\$\$/g) || [];
  eq(fns.length, 3, 'function count');
  fns.forEach(f => ok(/security definer set search_path = public/.test(f), 'not definer/search_path: ' + f.slice(0, 60)));
  const code = SQL.split('\n').filter(l => !/^\s*--/.test(l)).join('\n');
  ok(!/allowed_modules/.test(code), 'reads allowed_modules');
  ['req_easy_me', 'req_easy_set', 'req_easy_company_list'].forEach(n => ok(SQL.includes(n + '('), n + ' missing'));
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) { failures.forEach(f => console.log(' - ' + f)); process.exit(1); }
