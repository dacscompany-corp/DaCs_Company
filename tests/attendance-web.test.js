// ════════════════════════════════════════════════════════════════════
// ATTENDANCE ON THE WEB (attendance.html):  node tests/attendance-web.test.js
//
// The iPhone page records the SAME attendance as WorkMate, so these checks
// pin it to WorkMate's rules. Zero dependencies.
//   A. The Terms: same text, same live fingerprint, same version.
//   B. Manila dates and the photo stamp.
//   C. Photo paths (exactly WorkMate's) and the Time Out rules.
//   D. The RPC arguments, the clock and the location.
//   E. Refusal words and who may use the page.
//   F. Fences: one file talks to the server, its own session, no money.
//   G. History and Profile: WorkMate's ranges, gaps, totals, password rules.
// ════════════════════════════════════════════════════════════════════
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8').replace(/\r\n/g, '\n');
const C = require('../js/attendance-web-core.js');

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

// ── A. The Terms ────────────────────────────────────────────────────
console.log('\nA. The Terms');
test('A1 the text hashes to the live WorkMate fingerprint (80bb9d44…, 14 Dec 2026)', () => {
  const h = crypto.createHash('sha256').update(C.termsText(), 'utf8').digest('hex');
  eq(h, '80bb9d44274b77de8a2d6e11609f1b07d6b73245a6366ed2807b9d981584fbd5');
  eq(C.TERMS.sha256, h, 'TERMS.sha256');
});
test('A2 version and title are WorkMate\'s', () => {
  eq(C.TERMS.version, '2026-09-v3');
  eq(C.TERMS.title, "DAC's Attendance -- Terms & Conditions");
  eq(C.TERMS.clauses.length, 7);
});
test('A3 the text starts with the title and version line, ends without trailing space', () => {
  const t = C.termsText();
  ok(t.startsWith("DAC's Attendance -- Terms & Conditions\nVersion: 2026-09-v3\n\n1. Recording attendance. "));
  ok(!/\s$/.test(t));
});
test('A4 accepting refuses a changed text and writes evidence before the flag', () => {
  const d = read('js/attendance-web-data.js');
  ok(/if \(hash !== C\(\)\.TERMS\.sha256\) throw/.test(d), 'hash check before insert');
  ok(d.indexOf("from('agreement_events').insert") < d.indexOf("from('attendance_terms_acceptances')\n            .insert"), 'evidence first');
  ok(/audience: 'worker'/.test(d) && /doc_type: 'attendance_terms'/.test(d));
});

// ── B. Manila dates ─────────────────────────────────────────────────
console.log('\nB. Manila dates and the stamp');
test('B1 the work date is the Manila date (UTC+8), at both edges of midnight', () => {
  eq(C.workDate(Date.parse('2026-12-13T15:59:59Z')), '2026-12-13');
  eq(C.workDate(Date.parse('2026-12-13T16:00:00Z')), '2026-12-14');
});
test('B2 days before, across a month', () => eq(C.workDateMinus(Date.parse('2026-12-01T01:00:00Z'), 1), '2026-11-30'));
test('B3 12-hour clock: midnight, noon, minutes padded', () => {
  eq(C.timeLabel(Date.parse('2026-12-13T16:05:00Z')), '12:05 AM');
  eq(C.timeLabel(Date.parse('2026-12-14T04:00:00Z')), '12:00 PM');
  eq(C.timeLabel(Date.parse('2026-12-14T09:07:00Z')), '5:07 PM');
});
test('B4 the stamp is WorkMate\'s "1 Sep 2026 · 3:00 PM"', () => eq(C.stamp(Date.parse('2026-09-01T07:00:00Z')), '1 Sep 2026 · 3:00 PM'));
test('B5 day label', () => { eq(C.dayLabel('2026-12-14'), 'Mon, 14 Dec'); eq(C.dayLabel('bad'), ''); });
test('B6 a long place name is cut at 32 characters with an ellipsis; a short one is kept', () => {
  eq(C.captionPlace('Sample Residence'), 'Sample Residence');
  const long = C.captionPlace('Barlin Residence Additional Works Phase Two');
  eq(Array.from(long).length <= 33, true);
  ok(long.endsWith('…'));
});
const code = (rel) => read(rel).split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
test('B7 no date key is built with toISOString().slice (comments aside)', () => ok(!/toISOString\(\)\.slice/.test(code('js/attendance-web-core.js') + code('js/attendance-web.js'))));

// ── C. Photo paths and the Time Out rules ───────────────────────────
console.log('\nC. Photo paths and the Time Out rules');
const UID = '11111111-2222-4333-8444-555555555555', EV = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
test('C1 Time In / Time Out paths are WorkMate\'s <uid>/<date>/<in|out>-<event>.jpg', () => {
  eq(C.photoPath(UID, '2026-12-14', 'in', EV), UID + '/2026-12-14/in-' + EV + '.jpg');
  eq(C.photoPath(UID, '2026-12-14', 'out', EV), UID + '/2026-12-14/out-' + EV + '.jpg');
});
test('C2 extra work photos are numbered from 2', () => eq(C.workPhotoPath(UID, '2026-12-14', EV, 2), UID + '/2026-12-14/out-' + EV + '-2.jpg'));
test('C3 the send uploads main + extras (from 2), then calls the RPC', () => {
  const d = read('js/attendance-web-data.js');
  ok(/workPhotoPath\(job\.uid, job\.wd, job\.eventId, i \+ 2\)/.test(d));
  const up = d.indexOf('await upload(main'), rpc = d.indexOf('sb().rpc(fn, params)');
  ok(up > 0 && rpc > up, 'photos before the record');
  ok(/upsert: true, contentType: 'image\/jpeg'/.test(d), 'a retry overwrites, never duplicates');
});
test('C4 3 to 6 work photos, 15+ characters (the 0119 numbers)', () => {
  eq([C.MIN_WORK_PHOTOS, C.MAX_WORK_PHOTOS, C.MIN_NOTE_CHARS], [3, 6, 15]);
});
test('C5 the note is counted trimmed, by characters', () => {
  eq(C.noteMissing(''), 15);
  eq(C.noteMissing('   Laid blocks   '), 4);
  eq(C.noteMissing('🧱🧱🧱🧱🧱🧱🧱🧱🧱🧱🧱🧱🧱🧱🧱'), 0);
  eq(C.noteMissing('Laid hollow blocks'), 0);
});
test('C6 chips add without removing what was typed, and toggle off', () => {
  eq(C.toggleChip('north wall', 'Masonry'), 'north wall, Masonry');
  eq(C.toggleChip('north wall, masonry', 'Masonry'), 'north wall');
  ok(C.chipOn('Block A, Masonry', 'masonry'));
});
test('C7 an old photo is refused; a fresh one, or one with no file time, is not', () => {
  const now = Date.parse('2026-12-14T00:00:00Z');
  ok(C.freshShot(now - 30000, now));
  ok(!C.freshShot(now - 3 * 60000, now));
  ok(C.freshShot(0, now));
  ok(C.freshShot(undefined, now));
});

// ── D. RPC arguments, the clock, location ───────────────────────────
console.log('\nD. RPC arguments, the clock and location');
const at = Date.parse('2026-12-14T00:30:00Z');
const base = { system: 'pc', placeId: 'f1', capturedAt: at, photoPath: 'p.jpg', eventId: EV, note: '  Masonry ', fix: { lat: 14.6, lng: 121, acc: 9 } };
test('D1 Time In arguments: the live signature, no work photos', () => {
  const p = C.rpcParams(base);
  eq(Object.keys(p).sort(), ['p_accuracy_m', 'p_captured_at', 'p_description', 'p_event_id', 'p_is_mock', 'p_lat', 'p_lng',
    'p_permission_denied', 'p_photo_path', 'p_project_id', 'p_project_system', 'p_trusted_at', 'p_was_offline']);
  eq(p.p_captured_at, '2026-12-14T00:30:00.000Z');
  eq(p.p_description, 'Masonry');
  eq([p.p_was_offline, p.p_is_mock, p.p_permission_denied], [false, false, false]);
});
test('D2 Time Out sends its extra paths; an empty note is null', () => {
  const p = C.rpcParams(Object.assign({}, base, { note: '  ', extraPaths: ['a', 'b'] }));
  eq(p.p_extra_photo_paths, ['a', 'b']);
  eq(p.p_description, null);
});
test('D3 location refused → p_permission_denied, no coordinates; no fix → nothing, not refused', () => {
  eq(C.locationArgs({ denied: true }), { p_lat: null, p_lng: null, p_accuracy_m: null, p_permission_denied: true });
  eq(C.locationArgs({ unavailable: true }), { p_lat: null, p_lng: null, p_accuracy_m: null, p_permission_denied: false });
});
test('D4 the page refuses locally when Safari refuses location, before any upload', () => {
  const a = read('js/attendance-web.js');
  const deny = a.indexOf("if (fix.denied) throw"), send = a.indexOf('await D().send(');
  ok(deny > 0 && send > deny);
});
test('D5 the server clock comes from a fresh token\'s iat', () => {
  const payload = Buffer.from(JSON.stringify({ iat: 1797184000 })).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  eq(C.tokenIat('h.' + payload + '.s'), 1797184000);
  eq(C.tokenIat('nonsense'), null);
  // phone 5 minutes slow: server minus phone ≈ +5 min
  const phone = 1797184000 * 1000 - 300000;
  eq(C.clockOffset(1797184000, phone - 100, phone + 100), 300500);
  eq(C.clockOffset(null, 1, 2), null);
});
test('D6 the photo time is taken on the server clock; Time Out uses the last photo', () => {
  const a = read('js/attendance-web.js');
  ok(/const at = nowMs\(\);/.test(a));
  ok(/out \? f\.photos\[f\.photos\.length - 1\]\.at : f\.selfie\.at/.test(a));
});
test('D7 event ids are version-4 UUIDs, also without randomUUID', () => {
  const fake = { getRandomValues: (b) => { for (let i = 0; i < b.length; i++) b[i] = (i * 37) & 255; return b; } };
  ok(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(C.newEventId(fake)));
});
test('D8 one event id per Time In / Time Out, kept across retries', () => {
  const a = read('js/attendance-web.js');
  eq((a.match(/newEventId\(/g) || []).length, 1, 'made once, when the flow starts');
});

// ── E. Words and who may use the page ───────────────────────────────
console.log('\nE. Refusal words and who may use the page');
test('E1 server codes map to themselves; work-photo codes to WORK_PROOF', () => {
  eq(C.failureCode({ message: 'OUTSIDE_RADIUS' }), 'OUTSIDE_RADIUS');
  eq(C.failureCode({ message: 'PROJECT_GEOFENCE_UNAVAILABLE' }), 'PROJECT_GEOFENCE_UNAVAILABLE');
  eq(C.failureCode({ message: 'PROJECT_UNAVAILABLE' }), 'PROJECT_UNAVAILABLE');
  eq(C.failureCode({ message: 'WORK_NOTE_REQUIRED' }), 'WORK_PROOF');
  eq(C.failureCode({ message: 'OFFICE_LOCATION_UNSURE' }), 'OFFICE_LOCATION_UNSURE');
  eq(C.failureCode({ message: 'TypeError: Failed to fetch' }), 'NO_CONNECTION');
  eq(C.failureCode({ attCode: 'NO_CONNECTION' }), 'NO_CONNECTION');
  eq(C.failureCode({ message: 'function attendance_time_out(...) does not exist' }), 'UNEXPECTED');
  eq(C.failureCode(new Error('boom')), 'UNEXPECTED');
});
test('E2 every code has English and Tagalog words', () => {
  Object.keys(C.ERRORS).forEach((k) => ok(C.ERRORS[k].length === 2 && C.ERRORS[k][0] && C.ERRORS[k][1], k));
});
test('E3 sign-in failures', () => {
  eq(C.signInCode({ message: 'Invalid login credentials' }), 'INVALID_CREDENTIALS');
  eq(C.signInCode({ message: 'captcha protection: request disallowed (timeout-or-duplicate)' }), 'CAPTCHA');
  eq(C.signInCode({ message: 'Request rate limit reached' }), 'TOO_MANY_ATTEMPTS');
});
test('E4 only active workers and team leaders', () => {
  eq(C.refusalFor({ role: 'worker', status: 'active' }), null);
  eq(C.refusalFor({ role: 'teamLeader' }), null);
  eq(C.refusalFor({ role: 'staff', status: 'active' }), 'NOT_A_WORKER');
  eq(C.refusalFor({ role: 'owner' }), 'NOT_A_WORKER');
  eq(C.refusalFor({ role: 'worker', status: 'inactive' }), 'ACCOUNT_INACTIVE');
  eq(C.refusalFor(null), 'NOT_A_WORKER');
});
test('E5 a day\'s state and hours', () => {
  eq(C.dayState(null), 'none');
  eq(C.dayState({ status: 'working' }), 'working');
  eq(C.dayState({ status: 'complete' }), 'complete');
  eq(C.dayState({ status: 'abandoned' }), 'abandoned');
  eq(C.hoursLabel(545), '9h 05m');
  eq(C.hoursLabel(null), '');
});
test('E6 only connection and location refusals offer Try again', () => {
  ok(C.canRetry('NO_CONNECTION') && C.canRetry('OUTSIDE_RADIUS') && C.canRetry('PERMISSION_DENIED'));
  ok(!C.canRetry('ALREADY_TIMED_IN') && !C.canRetry('ALREADY_COMPLETE') && !C.canRetry('WORK_PROOF'));
});

// ── F. Fences ───────────────────────────────────────────────────────
console.log('\nF. Fences');
const DATA = read('js/attendance-web-data.js');
const APP = read('js/attendance-web.js');
const HTML = read('attendance.html');
test('F1 only attendance-web-data.js names the Time In / Time Out RPCs among the web files', () => {
  const files = fs.readdirSync(path.join(__dirname, '..', 'js')).filter((f) => f.endsWith('.js')).map((f) => 'js/' + f)
    .concat(fs.readdirSync(path.join(__dirname, '..')).filter((f) => f.endsWith('.html')));
  const hits = files.filter((f) => /['"]attendance_time_(in|out)['"]/.test(read(f)));
  eq(hits, ['js/attendance-web-data.js']);
});
test('F2 the data file reads and writes only attendance tables (no money anywhere)', () => {
  const tables = Array.from(new Set((DATA.match(/\.from\('([a-z_]+)'\)/g) || []).map((s) => s.slice(7, -2)))).sort();
  eq(tables, ['agreement_events', 'attendance_records', 'attendance_terms_acceptances', 'client_errors', 'profiles']);
  ok(/const BUCKET = 'attendance';/.test(DATA) && /storage\.from\(BUCKET\)/.test(DATA), 'photos only in the attendance bucket');
  const rpcs = Array.from(new Set((DATA.match(/\.rpc\('([a-z_]+)'/g) || []).map((s) => s.slice(6, -1)))).sort();
  eq(rpcs, ['attendance_projects_for_worker']);
  ok(!/expenses|payroll|labor_contracts|folders'|pesos?|₱/.test(DATA + APP), 'no money words');
});
test('F3 its own session: own storage key, never supabase-config.js, sign-out only here', () => {
  ok(/storageKey: STORAGE_KEY/.test(DATA) && /const STORAGE_KEY = 'dacs-attendance-web';/.test(DATA));
  ok(!/supabase-config\.js/.test(HTML));
  ok(/signOut\(\{ scope: 'local' \}\)/.test(DATA));
});
test('F4 the screens never call the server directly', () => {
  ok(!/\.from\(|\.rpc\(|createClient|sbClient/.test(APP));
});
test('F5 own rows only: today and recent filter on worker_id', () => {
  eq((DATA.match(/\.eq\('worker_id', uid\)/g) || []).length, 4, 'today, recent, the Terms gate and the Terms date');
});
test('F6 the page loads core, data, screens in order; the captcha last, rendered by script', () => {
  const i = (s) => HTML.indexOf('src="' + s);
  ok(i('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2') > 0);
  ok(i('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2') < i('js/attendance-web-core.js') && i('js/attendance-web-core.js') < i('js/attendance-web-data.js') && i('js/attendance-web-data.js') < i('js/attendance-web.js'));
  ok(i('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=attTurnstileReady') > i('js/attendance-web.js'));
  ok(/root\.attTurnstileReady = function/.test(APP));
  ok(/'0x4AAAAAADgIAGT-ZrooN5eY'/.test(APP), 'the same site key as admin.html');
  ok(read('admin.html').indexOf('0x4AAAAAADgIAGT-ZrooN5eY') > 0);
});
test('F7 the page is not indexed and can be added to the Home Screen', () => {
  ok(/<meta name="robots" content="noindex, nofollow">/.test(HTML));
  ok(/rel="manifest" href="manifest-attendance.json"/.test(HTML));
  const m = JSON.parse(read('manifest-attendance.json'));
  eq([m.start_url, m.display], ['/attendance.html', 'standalone']);
});
test('F8 no fake-GPS claim and no offline record: p_is_mock and p_was_offline are always false', () => {
  ok(/p_was_offline: false,/.test(read('js/attendance-web-core.js')) && /p_is_mock: false,/.test(read('js/attendance-web-core.js')));
});
test('F9 every server string on screen goes through esc()', () => {
  ['display_name', 'timein_project_name', 'p.name', 'place.name'].forEach((k) => {
    const raw = new RegExp("'\\s*\\+\\s*(?:[a-z.]+\\.)?" + k.replace('.', '\\.') + "\\b(?!\\))").exec(APP);
    ok(!raw, k + ' is concatenated without esc(): ' + (raw && raw[0]));
  });
});

// ── G. History and Profile ───────────────────────────────────────────
console.log('\nG. History and Profile');
test('G1 week = Monday to today (Sunday belongs to the week before); month = the 1st to today', () => {
  eq(C.historyRange('week', '2026-12-17'), { from: '2026-12-14', to: '2026-12-17' });
  eq(C.historyRange('week', '2026-12-13'), { from: '2026-12-07', to: '2026-12-13' });
  eq(C.historyRange('week', '2026-12-14'), { from: '2026-12-14', to: '2026-12-14' });
  eq(C.historyRange('month', '2026-12-14'), { from: '2026-12-01', to: '2026-12-14' });
  eq(C.historyRange('week', '2027-01-02'), { from: '2026-12-28', to: '2027-01-02' });
});
test('G2 every day is listed, newest first, gaps included; the first session of a day wins', () => {
  const d = C.historyDays('2026-12-10', '2026-12-12', [
    { work_date: '2026-12-12', id: 'a' }, { work_date: '2026-12-12', id: 'b' }, { work_date: '2026-12-10', id: 'c' }]);
  eq(d.map((x) => x.wd + ':' + (x.rec ? x.rec.id : '-')), ['2026-12-12:a', '2026-12-11:-', '2026-12-10:c']);
  eq(C.historyDays('bad', '2026-12-12', []), []);
});
test('G3 the total: an open day counts as worked but adds no minutes', () => {
  const sum = C.historySummary([{ rec: { total_minutes: 565 } }, { rec: { total_minutes: null } }, { rec: null }]);
  eq(sum, { worked: 2, minutes: 565 });
  eq([C.daysWorkedLabel(1), C.daysWorkedLabel(3)], ['1 day worked', '3 days worked']);
});
test('G4 day heading, place line and short date', () => {
  eq(C.dayHeading('2026-12-14'), 'Monday, 14 Dec');
  eq(C.dayPlace({ timein_project_name: 'Sulit' }), 'Sulit');
  eq(C.dayPlace({ timein_project_name: 'Sulit', timeout_at: 'x', timeout_project_name: 'Sulit' }), 'Sulit');
  eq(C.dayPlace({ timein_project_name: 'Sulit', timeout_at: 'x', timeout_project_name: 'Prado' }), 'In: Sulit · Out: Prado');
  eq(C.dayPlace({ timein_project_name: 'Sulit', timeout_project_name: 'Prado' }), 'Sulit', 'no Time Out yet names no Out place');
  eq(C.shortDate(Date.parse('2026-12-03T16:30:00Z')), '4 Dec 2026');
});
test('G5 the week strip: Monday to Saturday, ticks on days with a Time In', () => {
  const cells = C.weekStrip('2026-12-16', [{ work_date: '2026-12-14', timein_at: 'x' }, { work_date: '2026-12-15' }]);
  eq(cells.map((c) => c.label), ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']);
  eq(cells.map((c) => (c.worked ? 'w' : '') + (c.isToday ? 't' : '') + (c.future ? 'f' : '')), ['w', '', 't', 'f', 'f', 'f']);
});
test('G6 Worker ID is W-0000 (profiles.worker_no is a number); initials', () => {
  eq([C.workerId(7), C.workerId('31'), C.workerId(null), C.workerId('W-0042')], ['W-0007', 'W-0031', '', 'W-0042']);
  eq([C.initials('Juan dela Cruz'), C.initials('Cher'), C.initials('', 'mason@x.com')], ['JD', 'C', 'M']);
});
test('G7 password rules are WorkMate\'s: 8+ characters, not blank, both boxes equal', () => {
  eq(C.MIN_PASSWORD, 8);
  eq([C.passwordCheck('short1', 'short1'), C.passwordCheck('        ', '        '), C.passwordCheck('longenough', 'longenougH'), C.passwordCheck('longenough', 'longenough')],
    ['PW_TOO_SHORT', 'PW_TOO_SHORT', 'PW_MISMATCH', null]);
});
test('G8 password refusals', () => {
  eq(C.passwordCode({ message: 'New password should be different from the old password.', code: 'same_password' }), 'PW_REUSED');
  eq(C.passwordCode({ message: 'Password update requires reauthentication', code: 'reauthentication_needed' }), 'PW_REAUTH');
  eq(C.passwordCode({ message: 'Password should be at least 8 characters', code: 'weak_password' }), 'PW_TOO_SHORT');
  eq(C.passwordCode({ message: 'TypeError: Failed to fetch' }), 'NO_CONNECTION');
  eq(C.passwordCode({ attCode: 'AUTH_REQUIRED' }), 'AUTH_REQUIRED');
  eq(C.passwordCode(new Error('boom')), 'UNEXPECTED');
  ['PW_TOO_SHORT', 'PW_MISMATCH', 'PW_REUSED', 'PW_REAUTH'].forEach((k) => ok(C.ERRORS[k] && C.ERRORS[k][1], k));
});
test('G9 the password changes only through auth.updateUser, from the data file, and never sits in the HTML', () => {
  ok(/sb\(\)\.auth\.updateUser\(\{ password: String\(newPassword\) \}\)/.test(DATA));
  ok(!/updateUser/.test(APP), 'the screens never call the server');
  ok(/<input id="awPwA" data-f="pw-a" type="password" autocomplete="new-password">/.test(APP), 'no value attribute');
  ok(/if \(a\) a\.value = S\.pw\.a;/.test(APP), 'filled from memory after drawing');
});
test('G10 photo links: own bucket, signed for an hour, asked for only when a day opens', () => {
  ok(/storage\.from\(BUCKET\)\.createSignedUrl\(path, PHOTO_LINK_SECONDS\)/.test(DATA));
  ok(/const PHOTO_LINK_SECONDS = 3600;/.test(DATA));
  ok(!/\.remove\(|\.move\(|\.getPublicUrl\(/.test(DATA), 'nothing is deleted, moved or made public');
  eq((APP.match(/D\(\)\.photoUrl\(/g) || []).length, 1, 'one call site, inside openDay');
  ok(APP.indexOf('D().photoUrl(') > APP.indexOf('function openDay('), 'inside openDay');
});
test('G11 three tabs, shown only on Today / History / Profile (never during a Time In or Time Out)', () => {
  ok(/const TABBED = \['home', 'history', 'profile'\];/.test(APP));
  ok(/\(tabbed \? tabsHTML\(\) : ''\)/.test(APP));
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) { console.log('\nFailures:\n  ' + failures.join('\n  ')); process.exit(1); }
